/// 聊天输入框：两排工具条 + 引用栏 + 文字输入。
///
/// 工具条按 RESEARCH.md §八建议 5“效率优先”排布：
/// - 第一排：快捷回复、截图粘贴发送、引用回复、消息撤回、
/// AI 建议、润色、送达回执开关；
/// - 第二排：表情与贴纸、图片、文件、转账/红包（转账红包按钮组
/// 由通话与资金同事提供，见 lib/ui/call/chat_transfer.dart）。
///
/// 约束与诚实说明（服务端缺口）：
/// - 引用回复：服务端无 reply-to 字段，引用以文本形式附在消息前
/// （访客：原文），对方看到的是带引用前缀的文本。
/// - 消息撤回：服务端无删除消息接口（API.md 缺口 G7），已发送的
/// 消息无法撤回；仅本地待发送（发送失败/发送中）消息可撤回，
/// 其余情况如实提示。
/// - 已读回执：服务端只有 deliveryStatus（sent/failed），没有访客
/// 已读回执接口；开关控制的是己方气泡下“已送达”回执的显示。
/// - 截图粘贴：Flutter 框架剪贴板只支持文本，图片走系统工具读取
/// （X11 用 xclip，Wayland 用 wl-paste）；工具缺失或剪贴板无图
/// 时如实提示，改用图片按钮选文件。
/// - 文件：服务端只支持图片消息，非图片文件暂不支持发送。
/// - 发送键：读 SharedPreferences 的 'juzhong-send-key-mode'
/// （'enter' | 'ctrlEnter'，默认 enter）；设置页同事写入同一 key。
library;

import 'dart:async';
import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../api/api_client.dart';
import '../../models/models.dart';
import '../../state/call_state.dart';
import '../../state/conversation_state.dart';
import '../../theme/app_theme.dart';
import '../call/call.dart';
import 'chat_format.dart';

/// 发送键模式的本地存储 key（与设置页同事共用）。
const String kSendKeyModeKey = 'juzhong-send-key-mode';

class ChatComposer extends StatefulWidget {
  const ChatComposer({
    super.key,
    required this.state,
    required this.enabled,
    this.quotedMessage,
    this.onClearQuote,
    this.onQuoteLatest,
    this.onRecallLatest,
    this.callController,
  });

  /// 工作台会话状态（话术/AI/发送/草稿都走它）。
  final ConversationState state;

  /// 输入框是否可用（他人占用或会话已关闭时置灰）。
  final bool enabled;

  /// 正在引用的消息（null 表示无引用）。
  final Message? quotedMessage;

  /// 清除引用。
  final VoidCallback? onClearQuote;

  /// 工具条“引用”：引用最新一条对方消息。
  final VoidCallback? onQuoteLatest;

  /// 工具条“撤回”：撤回我最新一条消息（仅本地待发送可撤回）。
  final VoidCallback? onRecallLatest;

  /// 工作台持有的通话控制器（不传时第二排不显示通话按钮）。
  final CallController? callController;

  @override
  State<ChatComposer> createState() => _ChatComposerState();
}

class _ChatComposerState extends State<ChatComposer> {
  final _controller = TextEditingController();
  final _focusNode = FocusNode();
  bool _hasText = false;
  bool _suggestLoading = false;
  bool _polishLoading = false;
  SuggestReplyResult? _suggestions;

  /// 发送键模式：enter（Enter 发送）/ ctrlEnter（Ctrl+Enter 发送）。
  String _sendKeyMode = 'enter';
  int? _draftLoadedFor;
  Timer? _draftTimer;
  DateTime? _draftSavedAt;

  @override
  void initState() {
    super.initState();
    _controller.addListener(_onTextChanged);
    _loadSendKeyMode();
    _restoreDraft();
  }

  @override
  void didUpdateWidget(covariant ChatComposer oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.state.selectedId != widget.state.selectedId) {
      _restoreDraft();
    }
  }

  @override
  void dispose() {
    _draftTimer?.cancel();
    // 退出时立即存一次草稿（不等待防抖）。
    final id = widget.state.selectedId;
    if (id != null) {
      unawaited(widget.state.saveDraft(id, _controller.text));
    }
    _controller.removeListener(_onTextChanged);
    _controller.dispose();
    _focusNode.dispose();
    super.dispose();
  }

  Future<void> _loadSendKeyMode() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final mode = prefs.getString(kSendKeyModeKey);
      if (mounted && (mode == 'enter' || mode == 'ctrlEnter')) {
        setState(() => _sendKeyMode = mode!);
      }
    } catch (_) {}
  }

  void _onTextChanged() {
    final has = _controller.text.trim().isNotEmpty;
    if (has != _hasText) setState(() => _hasText = has);
    // 草稿自动保存（500ms 防抖）。
    final id = widget.state.selectedId;
    if (id == null) return;
    _draftTimer?.cancel();
    _draftTimer = Timer(const Duration(milliseconds: 500), () {
      unawaited(
        widget.state.saveDraft(id, _controller.text).then((_) {
          if (mounted) setState(() => _draftSavedAt = DateTime.now());
        }),
      );
    });
  }

  /// 切换会话时恢复该会话的草稿。
  void _restoreDraft() {
    final id = widget.state.selectedId;
    if (id == null || _draftLoadedFor == id) return;
    _draftLoadedFor = id;
    final draft = widget.state.draftOf(id);
    if (draft.isNotEmpty && _controller.text != draft) {
      _controller.text = draft;
      _controller.selection = TextSelection.collapsed(offset: draft.length);
      _draftSavedAt = DateTime.now();
    }
  }

  void _snack(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(message)));
  }

  KeyEventResult _onKeyEvent(FocusNode node, KeyEvent event) {
    if (event is! KeyDownEvent) return KeyEventResult.ignored;
    final isEnter = event.logicalKey == LogicalKeyboardKey.enter;
    final ctrl = HardwareKeyboard.instance.isControlPressed;
    if (_sendKeyMode == 'ctrlEnter') {
      // Ctrl+Enter 发送；单独 Enter 换行（默认行为）。
      if (isEnter && ctrl) {
        _send();
        return KeyEventResult.handled;
      }
      return KeyEventResult.ignored;
    }
    // Enter 发送；Ctrl+Enter 换行。
    if (isEnter) {
      if (ctrl) {
        final text = _controller.text;
        final sel = _controller.selection;
        final offset = sel.baseOffset < 0 ? text.length : sel.baseOffset;
        _controller.text =
            '${text.substring(0, offset)}\n${text.substring(offset)}';
        _controller.selection = TextSelection.collapsed(offset: offset + 1);
        return KeyEventResult.handled;
      }
      _send();
      return KeyEventResult.handled;
    }
    return KeyEventResult.ignored;
  }

  Future<void> _send({bool confirmSensitive = false}) async {
    final text = _controller.text;
    if (text.trim().isEmpty || !widget.enabled) return;
    final quoted = widget.quotedMessage;
    var body = text;
    if (quoted != null) {
      final q = quoted.body.replaceAll('\n', ' ');
      final truncated = q.length > 100 ? '${q.substring(0, 100)}…' : q;
      final who = quoted.sender == 'visitor'
          ? '访客'
          : quoted.sender == 'ai'
          ? 'AI'
          : '我';
      body = '$who：$truncated\n$text';
    }
    final outcome = await widget.state.sendText(
      body,
      confirmSensitive: confirmSensitive,
    );
    switch (outcome.kind) {
      case SendOutcomeKind.sent:
        _controller.clear();
        _suggestions = null;
        widget.onClearQuote?.call();
        setState(() => _draftSavedAt = null);
        _focusNode.requestFocus();
      case SendOutcomeKind.needConfirm:
        _showSensitiveConfirm(text, outcome.hits);
      case SendOutcomeKind.failed:
        _snack(outcome.message.isEmpty ? '发送失败' : outcome.message);
    }
  }

  Future<void> _showSensitiveConfirm(String text, List<String> hits) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('检测到敏感词'),
        content: Text(
          '消息命中敏感词：${hits.isEmpty ? '（未返回词表）' : hits.join('、')}。\n仍要发送吗？',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('取消'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('仍要发送'),
          ),
        ],
      ),
    );
    if (confirmed == true) {
      await _send(confirmSensitive: true);
    }
  }

  Future<void> _pickPhrase() async {
    final phrases = widget.state.phrases;
    if (phrases.isEmpty) {
      _snack('暂无快捷回复（话术为空）');
      return;
    }
    final picked = await showDialog<Phrase>(
      context: context,
      builder: (ctx) => _PhraseDialog(phrases: phrases),
    );
    if (picked != null) {
      _controller.text = picked.body;
      _controller.selection = TextSelection.collapsed(
        offset: picked.body.length,
      );
      _focusNode.requestFocus();
    }
  }

  Future<void> _loadSuggestions() async {
    setState(() {
      _suggestLoading = true;
      _suggestions = null;
    });
    try {
      final result = await widget.state.suggestReply(
        draft: _controller.text.trim().isEmpty ? null : _controller.text.trim(),
      );
      if (!mounted) return;
      setState(() {
        _suggestions = result;
        if (result.suggestions.isEmpty) _snack('暂无 AI 回复建议');
      });
    } on ApiException catch (e) {
      _snack(e.message);
    } finally {
      if (mounted) setState(() => _suggestLoading = false);
    }
  }

  Future<void> _polish() async {
    final text = _controller.text.trim();
    if (text.isEmpty) {
      _snack('请先输入要润色的内容');
      return;
    }
    setState(() => _polishLoading = true);
    try {
      final result = await widget.state.polishReply(text);
      if (!mounted) return;
      if (result.polished && result.text.isNotEmpty) {
        _controller.text = result.text;
        _controller.selection = TextSelection.collapsed(
          offset: result.text.length,
        );
      } else {
        _snack('润色暂不可用，已保留原文');
      }
    } on ApiException catch (e) {
      _snack(e.message);
    } finally {
      if (mounted) setState(() => _polishLoading = false);
    }
  }

  Future<void> _pickSticker() async {
    final picked = await showDialog<String>(
      context: context,
      builder: (ctx) => SimpleDialog(
        title: const Text('小聚表情'),
        children: [
          SizedBox(
            width: 360,
            child: GridView.builder(
              shrinkWrap: true,
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
              gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                crossAxisCount: 4,
                mainAxisSpacing: 8,
                crossAxisSpacing: 8,
                childAspectRatio: 0.9,
              ),
              itemCount: kStickers.length,
              itemBuilder: (context, i) {
                final (name, label) = kStickers[i];
                return InkWell(
                  onTap: () => Navigator.of(ctx).pop(name),
                  borderRadius: BorderRadius.circular(8),
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Image.asset(
                        stickerAsset(name),
                        width: 40,
                        height: 40,
                        errorBuilder: (_, _, _) => const Icon(
                          Icons.emoji_emotions_outlined,
                          size: 32,
                          color: AppColors.textHint,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        label,
                        style: const TextStyle(
                          fontSize: 12,
                          color: AppColors.textSecondary,
                        ),
                      ),
                    ],
                  ),
                );
              },
            ),
          ),
          const Padding(
            padding: EdgeInsets.fromLTRB(24, 0, 24, 16),
            child: Text(
              '点一个表情发送给访客（小聚表情图已打包进客户端）。',
              style: TextStyle(fontSize: 12, color: AppColors.textHint),
            ),
          ),
        ],
      ),
    );
    if (picked == null) return;
    final outcome = await widget.state.sendSticker(picked);
    if (outcome.kind == SendOutcomeKind.failed) {
      _snack(outcome.message.isEmpty ? '表情发送失败' : outcome.message);
    }
  }

  Future<void> _pickImage() async {
    final result = await FilePicker.platform.pickFiles(
      type: FileType.image,
      withData: true,
    );
    if (result == null || result.files.isEmpty) return;
    final file = result.files.first;
    final bytes = file.bytes;
    if (bytes == null) {
      _snack('无法读取图片文件');
      return;
    }
    final mime = _mimeForExtension(file.extension);
    if (mime == null) {
      _snack('仅支持 JPG / PNG / WebP / GIF 图片');
      return;
    }
    final outcome = await widget.state.sendImage(bytes, mime);
    if (outcome.kind == SendOutcomeKind.failed) {
      _snack(outcome.message.isEmpty ? '图片发送失败' : outcome.message);
    }
  }

  /// 文件：服务端只支持图片消息；选到图片按图片发送，
  /// 非图片文件如实提示暂不支持。
  Future<void> _pickFile() async {
    final result = await FilePicker.platform.pickFiles(withData: true);
    if (result == null || result.files.isEmpty) return;
    final file = result.files.first;
    final mime = _mimeForExtension(file.extension);
    if (mime == null) {
      _snack('服务端暂不支持发送非图片文件，仅支持 JPG / PNG / WebP / GIF');
      return;
    }
    final bytes = file.bytes;
    if (bytes == null) {
      _snack('无法读取文件');
      return;
    }
    final outcome = await widget.state.sendImage(bytes, mime);
    if (outcome.kind == SendOutcomeKind.failed) {
      _snack(outcome.message.isEmpty ? '图片发送失败' : outcome.message);
    }
  }

  static String? _mimeForExtension(String? ext) {
    return switch (ext?.toLowerCase()) {
      'jpg' || 'jpeg' => 'image/jpeg',
      'png' => 'image/png',
      'webp' => 'image/webp',
      'gif' => 'image/gif',
      _ => null,
    };
  }

  /// 截图粘贴发送：从系统剪贴板读图片（X11 用 xclip，Wayland 用
  /// wl-paste）；无图或工具缺失时如实提示，不伪造。
  Future<void> _pasteImage() async {
    final bytes = await _readClipboardImage();
    if (bytes == null) {
      _snack('剪贴板中没有图片（请先截图复制，或使用图片按钮选择文件）');
      return;
    }
    final outcome = await widget.state.sendImage(bytes, 'image/png');
    if (outcome.kind == SendOutcomeKind.failed) {
      _snack(outcome.message.isEmpty ? '图片发送失败' : outcome.message);
    }
  }

  /// 读剪贴板图片字节；读不到返回 null（并区分不了“无图”与
  /// “工具缺失”，调用方统一提示）。
  Future<List<int>?> _readClipboardImage() async {
    const attempts = [
      ['xclip', '-selection', 'clipboard', '-t', 'image/png', '-o'],
      ['wl-paste', '--type', 'image/png'],
    ];
    for (final cmd in attempts) {
      try {
        final process = await Process.start(cmd.first, cmd.sublist(1));
        final bytesFuture = process.stdout.fold<List<int>>(
          <int>[],
          (acc, chunk) => acc..addAll(chunk),
        );
        final exitCode = await process.exitCode.timeout(
          const Duration(seconds: 5),
        );
        final bytes = await bytesFuture;
        if (exitCode == 0 && bytes.isNotEmpty) return bytes;
      } catch (_) {
        // 工具不存在/超时：试下一个。
        continue;
      }
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final enabled = widget.enabled;
    final state = widget.state;
    final quoted = widget.quotedMessage;
    return Container(
      decoration: const BoxDecoration(
        color: AppColors.cardBg,
        border: Border(top: BorderSide(color: AppColors.border)),
      ),
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (_suggestions != null)
            _SuggestionPanel(
              result: _suggestions!,
              onPick: (text) {
                _controller.text = text;
                _controller.selection = TextSelection.collapsed(
                  offset: text.length,
                );
                setState(() => _suggestions = null);
                _focusNode.requestFocus();
              },
              onClose: () => setState(() => _suggestions = null),
            ),
          if (quoted != null)
            _QuoteBar(message: quoted, onClear: widget.onClearQuote),
          // 第一排：快捷回复 / 粘贴图片 / 引用 / 撤回 / AI 建议 /
          // 润色 / 送达回执开关 / 草稿状态。
          // 窄聊天区时按钮组横向滚动，不溢出。
          Row(
            children: [
              Expanded(
                child: SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: [
                      _ToolButton(
                        icon: Icons.flash_on_outlined,
                        label: '快捷回复',
                        enabled: enabled,
                        onPressed: _pickPhrase,
                      ),
                      _ToolButton(
                        icon: Icons.content_paste_outlined,
                        label: '粘贴图片',
                        enabled: enabled,
                        onPressed: _pasteImage,
                      ),
                      _ToolButton(
                        icon: Icons.format_quote_outlined,
                        label: '引用',
                        enabled: enabled,
                        onPressed: widget.onQuoteLatest,
                      ),
                      _ToolButton(
                        icon: Icons.undo_outlined,
                        label: '撤回',
                        enabled: enabled,
                        onPressed: widget.onRecallLatest,
                      ),
                      _ToolButton(
                        icon: Icons.auto_awesome_outlined,
                        label: _suggestLoading ? '思考中…' : 'AI 建议',
                        enabled: enabled && !_suggestLoading,
                        onPressed: _loadSuggestions,
                      ),
                      _ToolButton(
                        icon: Icons.tune_outlined,
                        label: _polishLoading ? '润色中…' : '润色',
                        enabled: enabled && !_polishLoading && _hasText,
                        onPressed: _polish,
                      ),
                      IconButton(
                        icon: Icon(
                          Icons.done_all,
                          size: 18,
                          color: state.showReceipts
                              ? AppColors.primary
                              : AppColors.textHint,
                        ),
                        tooltip: state.showReceipts
                            ? '送达回执：显示中（点按隐藏）'
                            : '送达回执：已隐藏（点按显示）',
                        onPressed: enabled
                            ? () => state.setShowReceipts(!state.showReceipts)
                            : null,
                      ),
                    ],
                  ),
                ),
              ),
              if (_draftSavedAt != null && _controller.text.isNotEmpty)
                Text(
                  '草稿已保存 ${_draftSavedAt!.hour.toString().padLeft(2, '0')}'
                  ':${_draftSavedAt!.minute.toString().padLeft(2, '0')}',
                  style: const TextStyle(
                    fontSize: 11,
                    color: AppColors.textHint,
                  ),
                )
              else if (!enabled)
                const Text(
                  '当前会话不可回复',
                  style: TextStyle(fontSize: 12, color: AppColors.textHint),
                ),
            ],
          ),
          // 第二排：表情 / 图片 / 文件 / 转账红包（不挤占输入框）。
          // 窄聊天区时按钮组横向滚动，不溢出。
          Row(
            children: [
              Expanded(
                child: SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: [
                      _ToolButton(
                        icon: Icons.emoji_emotions_outlined,
                        label: '表情',
                        enabled: enabled,
                        onPressed: _pickSticker,
                      ),
                      _ToolButton(
                        icon: Icons.image_outlined,
                        label: '图片',
                        enabled: enabled,
                        onPressed: _pickImage,
                      ),
                      _ToolButton(
                        icon: Icons.attach_file_outlined,
                        label: '文件',
                        enabled: enabled,
                        onPressed: _pickFile,
                      ),
                      // 通话入口（第二排独立按钮，工作台传入控制器时才显示；
                      // 未选会话或已有通话时置灰）。
                      if (widget.callController != null &&
                          state.selectedId != null)
                        ListenableBuilder(
                          listenable: widget.callController!,
                          builder: (context, _) {
                            final controller = widget.callController!;
                            final inCall = controller.isInCall;
                            return Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                VoiceCallButton(
                                  compact: true,
                                  enabled: enabled && !inCall,
                                  disabledReason: inCall
                                      ? '已有进行中的通话，请先挂断'
                                      : '当前会话不可回复',
                                  onPressed: () =>
                                      controller.startOutgoingCall(
                                        conversationId: state.selectedId!,
                                        type: 'voice',
                                      ),
                                ),
                                VideoCallButton(
                                  compact: true,
                                  enabled: enabled && !inCall,
                                  disabledReason: inCall
                                      ? '已有进行中的通话，请先挂断'
                                      : '当前会话不可回复',
                                  onPressed: () =>
                                      controller.startOutgoingCall(
                                        conversationId: state.selectedId!,
                                        type: 'video',
                                      ),
                                ),
                              ],
                            );
                          },
                        ),
                      if (state.selectedId != null)
                        TransferEntryButtons(
                          payConfigured: state.payConfigured ?? false,
                          onSend: (kind) async {
                            final id = state.selectedId;
                            if (id == null) return;
                            final ok = await showTransferSendSheet(
                              context: context,
                              api: state.api,
                              conversationId: id,
                              kind: kind,
                              payConfigured: state.payConfigured ?? false,
                            );
                            if (ok && mounted) {
                              _snack(kind == 'redpacket' ? '红包已发送' : '转账已发送');
                              unawaited(state.refreshDetail(silent: true));
                            }
                          },
                        ),
                    ],
                  ),
                ),
              ),
              Text(
                _sendKeyMode == 'ctrlEnter' ? 'Ctrl+Enter 发送' : 'Enter 发送',
                style: const TextStyle(fontSize: 11, color: AppColors.textHint),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Expanded(
                child: Focus(
                  onKeyEvent: _onKeyEvent,
                  child: TextField(
                    controller: _controller,
                    focusNode: _focusNode,
                    enabled: enabled,
                    maxLines: 5,
                    minLines: 1,
                    textInputAction: _sendKeyMode == 'ctrlEnter'
                        ? TextInputAction.newline
                        : TextInputAction.send,
                    decoration: InputDecoration(
                      hintText: enabled
                          ? (_sendKeyMode == 'ctrlEnter'
                                ? '输入消息，Ctrl+Enter 发送…'
                                : '输入消息，Enter 发送…')
                          : '当前会话不可回复',
                      filled: true,
                      fillColor: enabled ? AppColors.cardBg : AppColors.draftBg,
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 8),
              ElevatedButton(
                onPressed: enabled && _hasText ? () => _send() : null,
                child: const Text('发送'),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _ToolButton extends StatelessWidget {
  const _ToolButton({
    required this.icon,
    required this.label,
    required this.enabled,
    required this.onPressed,
  });

  final IconData icon;
  final String label;
  final bool enabled;
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) {
    return TextButton.icon(
      onPressed: enabled ? onPressed : null,
      icon: Icon(icon, size: 16),
      label: Text(label, style: const TextStyle(fontSize: 13)),
      style: TextButton.styleFrom(
        padding: const EdgeInsets.symmetric(horizontal: 8),
        minimumSize: const Size(0, 32),
        foregroundColor: AppColors.textSecondary,
      ),
    );
  }
}

/// 引用栏：显示正在引用的消息（发送时以文本前缀附带）。
class _QuoteBar extends StatelessWidget {
  const _QuoteBar({required this.message, this.onClear});

  final Message message;
  final VoidCallback? onClear;

  @override
  Widget build(BuildContext context) {
    final who = switch (message.sender) {
      'visitor' => '访客',
      'ai' => 'AI',
      'agent' => '我',
      _ => '',
    };
    final body = message.body.replaceAll('\n', ' ');
    final truncated = body.length > 80 ? '${body.substring(0, 80)}…' : body;
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(
        color: AppColors.pageBg,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: AppColors.border),
      ),
      child: Row(
        children: [
          const Icon(Icons.format_quote, size: 16, color: AppColors.textHint),
          const SizedBox(width: 6),
          Expanded(
            child: Text(
              '引用 $who：$truncated',
              style: const TextStyle(
                fontSize: 12,
                color: AppColors.textSecondary,
              ),
              overflow: TextOverflow.ellipsis,
            ),
          ),
          InkWell(
            onTap: onClear,
            child: const Icon(Icons.close, size: 16, color: AppColors.textHint),
          ),
        ],
      ),
    );
  }
}

/// AI 建议浮层：2–3 条候选，点选填入输入框，永不自动发送。
class _SuggestionPanel extends StatelessWidget {
  const _SuggestionPanel({
    required this.result,
    required this.onPick,
    required this.onClose,
  });

  final SuggestReplyResult result;
  final ValueChanged<String> onPick;
  final VoidCallback onClose;

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppColors.primaryLightBg,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFDBEAFE)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Icon(
                Icons.auto_awesome,
                size: 16,
                color: AppColors.primary,
              ),
              const SizedBox(width: 6),
              Text(
                result.aiGenerated ? 'AI 回复建议' : '回复建议（知识库匹配）',
                style: const TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                  color: AppColors.primary,
                ),
              ),
              const Spacer(),
              InkWell(
                onTap: onClose,
                child: const Icon(
                  Icons.close,
                  size: 16,
                  color: AppColors.textHint,
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          for (final s in result.suggestions)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: InkWell(
                onTap: () => onPick(s.text),
                borderRadius: BorderRadius.circular(8),
                child: Container(
                  width: double.infinity,
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 8,
                  ),
                  decoration: BoxDecoration(
                    color: AppColors.cardBg,
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: AppColors.border),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        s.text,
                        style: const TextStyle(
                          fontSize: 13,
                          color: AppColors.textPrimary,
                        ),
                      ),
                      if (s.sourceRef.isNotEmpty)
                        Padding(
                          padding: const EdgeInsets.only(top: 2),
                          child: Text(
                            '依据：${s.sourceRef}',
                            style: const TextStyle(
                              fontSize: 11,
                              color: AppColors.textHint,
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
              ),
            ),
          const Text(
            '点选填入输入框，不会自动发送。',
            style: TextStyle(fontSize: 11, color: AppColors.textHint),
          ),
        ],
      ),
    );
  }
}

/// 快捷回复选择弹窗：团队/个人筛选 + 关键词搜索，点选填入。
class _PhraseDialog extends StatefulWidget {
  const _PhraseDialog({required this.phrases});

  final List<Phrase> phrases;

  @override
  State<_PhraseDialog> createState() => _PhraseDialogState();
}

class _PhraseDialogState extends State<_PhraseDialog> {
  String _scope = 'all'; // all / team / personal
  String _keyword = '';

  @override
  Widget build(BuildContext context) {
    final filtered = widget.phrases.where((p) {
      if (_scope == 'team' && p.scope != 'team') return false;
      if (_scope == 'personal' && p.scope != 'personal') return false;
      if (_keyword.isEmpty) return true;
      return p.title.contains(_keyword) || p.body.contains(_keyword);
    }).toList();
    return AlertDialog(
      title: const Text('快捷回复'),
      content: SizedBox(
        width: 480,
        height: 420,
        child: Column(
          children: [
            TextField(
              decoration: const InputDecoration(
                hintText: '搜索话术标题或内容',
                prefixIcon: Icon(Icons.search),
              ),
              onChanged: (v) => setState(() => _keyword = v.trim()),
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                for (final (value, label) in [
                  ('all', '全部'),
                  ('team', '团队'),
                  ('personal', '个人'),
                ])
                  Padding(
                    padding: const EdgeInsets.only(right: 8),
                    child: ChoiceChip(
                      label: Text(label),
                      selected: _scope == value,
                      onSelected: (_) => setState(() => _scope = value),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 8),
            Expanded(
              child: filtered.isEmpty
                  ? const Center(
                      child: Text(
                        '没有匹配的话术',
                        style: TextStyle(color: AppColors.textHint),
                      ),
                    )
                  : ListView.builder(
                      itemCount: filtered.length,
                      itemBuilder: (context, i) {
                        final p = filtered[i];
                        return ListTile(
                          title: Text(p.title),
                          subtitle: Text(
                            p.body,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                          ),
                          trailing: StatusChip(
                            kind: p.isPersonal
                                ? StatusKind.pending
                                : StatusKind.inProgress,
                            label: p.isPersonal ? '个人' : '团队',
                          ),
                          onTap: () => Navigator.of(context).pop(p),
                        );
                      },
                    ),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('取消'),
        ),
      ],
    );
  }
}
