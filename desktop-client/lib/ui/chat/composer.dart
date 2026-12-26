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

import '../../api/actions.dart';
import '../../api/api_client.dart';
import '../../models/models.dart';
import '../../state/call_state.dart';
import '../../state/conversation_state.dart';
import '../../theme/app_theme.dart';
import '../call/call.dart';
import '../export_import.dart';
import 'chat_format.dart';
import 'voice_message.dart';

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

  /// 回复译文预览请求中（previewReplyTranslation）。
  bool _previewTranslationBusy = false;
  SuggestReplyResult? _suggestions;

  /// 本会话定时消息（仅展示 pending / failed，见 _loadScheduled）。
  List<Map<String, dynamic>> _scheduled = const [];
  int? _scheduledForId;
  bool _scheduledLoading = false;
  String? _scheduledError;
  bool _scheduleBusy = false;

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
    _loadScheduled();
  }

  @override
  void didUpdateWidget(covariant ChatComposer oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.state.selectedId != widget.state.selectedId) {
      _restoreDraft();
      _scheduled = const [];
      _scheduledError = null;
      _loadScheduled();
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

  /// 当前输入拼上引用前缀后的待发送正文（发送与译文
  /// 预览共用，保证预览译的正是将要发送的内容）。
  String _composedBody(String text) {
    final quoted = widget.quotedMessage;
    if (quoted == null) return text;
    final q = quoted.body.replaceAll('\n', ' ');
    final truncated = q.length > 100 ? '${q.substring(0, 100)}…' : q;
    final who = quoted.sender == 'visitor'
        ? '访客'
        : quoted.sender == 'ai'
        ? 'AI'
        : '我';
    return '$who：$truncated\n$text';
  }

  Future<void> _send({
    bool confirmSensitive = false,
    String? bodyOverride,
    String? translationOriginalBody,
    String? translationSourceLocale,
    String? translationTargetLocale,
    bool? translationConfirmed,
  }) async {
    final text = _controller.text;
    final body = bodyOverride ?? _composedBody(text);
    if (body.trim().isEmpty || !widget.enabled) return;
    final outcome = await widget.state.sendText(
      body,
      confirmSensitive: confirmSensitive,
      translationOriginalBody: translationOriginalBody,
      translationSourceLocale: translationSourceLocale,
      translationTargetLocale: translationTargetLocale,
      translationConfirmed: translationConfirmed,
    );
    switch (outcome.kind) {
      case SendOutcomeKind.sent:
        _controller.clear();
        _suggestions = null;
        widget.onClearQuote?.call();
        setState(() => _draftSavedAt = null);
        _focusNode.requestFocus();
        // 实时互译结局如实提示（未配置/语言不确定/
        // 失败时服务端按原文发送，不冒充已译）。
        if (outcome.translationMessage.isNotEmpty) {
          _snack(outcome.translationMessage);
        } else if (outcome.translationStatus.isNotEmpty &&
            outcome.translationStatus != 'ok') {
          _snack(
            '实时互译未完成（${translationStatusLabel(outcome.translationStatus)}），已按原文发送',
          );
        }
      case SendOutcomeKind.needConfirm:
        _showSensitiveConfirm(
          text,
          outcome.hits,
          bodyOverride: bodyOverride,
          translationOriginalBody: translationOriginalBody,
          translationSourceLocale: translationSourceLocale,
          translationTargetLocale: translationTargetLocale,
          translationConfirmed: translationConfirmed,
        );
      case SendOutcomeKind.failed:
        _snack(outcome.message.isEmpty ? '发送失败' : outcome.message);
    }
  }

  Future<void> _showSensitiveConfirm(
    String text,
    List<String> hits, {
    String? bodyOverride,
    String? translationOriginalBody,
    String? translationSourceLocale,
    String? translationTargetLocale,
    bool? translationConfirmed,
  }) async {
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
      await _send(
        confirmSensitive: true,
        bodyOverride: bodyOverride,
        translationOriginalBody: translationOriginalBody,
        translationSourceLocale: translationSourceLocale,
        translationTargetLocale: translationTargetLocale,
        translationConfirmed: translationConfirmed,
      );
    }
  }

  /// 回复译文预览（服务端 v4.9.18
  /// previewReplyTranslation）：把当前回复译成访客
  /// 语言弹窗预览，可修改译文、改回发送原文、确认
  /// 发送译文（agentSend 带翻译元数据 +
  /// translationConfirmed=true），取消不发送、保留
  /// 输入。未配置实时互译/语言不确定/失败/限流/
  /// 同语言如实提示，只能发送原文；旧服务端无此
  /// action 时同样如实提示可发原文。
  Future<void> _previewReplyTranslation() async {
    final id = widget.state.selectedId;
    final original = _composedBody(_controller.text);
    if (id == null || original.trim().isEmpty || !widget.enabled) {
      _snack('请先输入要发送的回复内容');
      return;
    }
    setState(() => _previewTranslationBusy = true);
    PreviewReplyTranslationResult? result;
    String? error;
    try {
      result = await widget.state.api.previewReplyTranslation(
        conversationId: id,
        text: original,
      );
    } on ApiException catch (e) {
      error = e.message;
    } catch (e) {
      error = '$e';
    } finally {
      if (mounted) setState(() => _previewTranslationBusy = false);
    }
    if (!mounted) return;
    final choice = await showDialog<_TranslationPreviewChoice>(
      context: context,
      builder: (ctx) => _ReplyTranslationPreviewDialog(
        originalText: original,
        result: result,
        error: error,
      ),
    );
    if (choice == null || !mounted) return;
    switch (choice.kind) {
      case _TranslationPreviewChoiceKind.sendOriginal:
        await _send(bodyOverride: original);
      case _TranslationPreviewChoiceKind.sendTranslated:
        final r = result;
        if (r == null) return;
        await _send(
          bodyOverride: choice.translatedText,
          translationOriginalBody: r.originalText.isNotEmpty
              ? r.originalText
              : original,
          translationSourceLocale: r.sourceLocale.isEmpty
              ? null
              : r.sourceLocale,
          translationTargetLocale: r.targetLocale.isEmpty
              ? null
              : r.targetLocale,
          translationConfirmed: true,
        );
    }
  }

  // ---- 定时发送 ----

  /// 拉本会话定时消息，只留 pending / failed 展示
  /// （sent/cancelled 不占输入区；失败原因在面板里明示）。
  Future<void> _loadScheduled() async {
    final id = widget.state.selectedId;
    if (id == null) return;
    _scheduledForId = id;
    if (mounted) setState(() => _scheduledLoading = true);
    try {
      final r = await widget.state.api.listScheduledMessages(
        conversationId: id,
      );
      if (!mounted || _scheduledForId != id) return;
      final items = r['items'] is List
          ? (r['items'] as List)
                .whereType<Map>()
                .map((e) => Map<String, dynamic>.from(e))
                .where(
                  (e) => e['status'] == 'pending' || e['status'] == 'failed',
                )
                .toList()
          : <Map<String, dynamic>>[];
      setState(() {
        _scheduled = items;
        _scheduledError = null;
      });
    } on ApiException catch (e) {
      if (!mounted || _scheduledForId != id) return;
      setState(() => _scheduledError = e.message);
    } catch (e) {
      if (!mounted || _scheduledForId != id) return;
      setState(() => _scheduledError = '加载定时消息失败：$e');
    } finally {
      if (mounted && _scheduledForId == id) {
        setState(() => _scheduledLoading = false);
      }
    }
  }

  /// 敏感词二次确认（定时/改期共用）；返回是否确认继续。
  Future<bool> _confirmSensitiveHits(dynamic hits) async {
    final text = hits is List && hits.isNotEmpty
        ? hits.map((e) => '$e').join('、')
        : ('$hits'.isEmpty || hits == null ? '（未返回词表）' : '$hits');
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('检测到敏感词'),
        content: Text('消息命中敏感词：$text。\n仍要定时发送吗？'),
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
    return confirmed == true;
  }

  /// 用当前输入文本预约定时发送：弹窗选预设时刻
  /// （1 小时后 / 明早 9 点 / 3 天后）。
  Future<void> _scheduleCurrent() async {
    final id = widget.state.selectedId;
    final body = _controller.text.trim();
    if (id == null) return;
    if (body.isEmpty) {
      _snack('请先输入要定时发送的内容');
      unawaited(_loadScheduled());
      return;
    }
    final picked = await showDialog<_SchedulePick>(
      context: context,
      builder: (ctx) =>
          _ScheduleDialog(title: '定时发送', initialBody: body, editable: false),
    );
    if (picked == null || !mounted) return;
    await _doSchedule(id, picked.body, picked.sendAt);
  }

  Future<void> _doSchedule(
    int conversationId,
    String body,
    DateTime sendAt, {
    bool confirmSensitive = false,
  }) async {
    if (_scheduleBusy) return;
    setState(() => _scheduleBusy = true);
    try {
      final r = await widget.state.api.scheduleMessage(
        conversationId: conversationId,
        body: body,
        sendAt: sendAt.toUtc().toIso8601String(),
        confirmSensitive: confirmSensitive,
      );
      if (!mounted) return;
      if (r['needConfirm'] == true) {
        setState(() => _scheduleBusy = false);
        if (await _confirmSensitiveHits(r['hits']) && mounted) {
          await _doSchedule(
            conversationId,
            body,
            sendAt,
            confirmSensitive: true,
          );
        }
        return;
      }
      if (r['ok'] == false) {
        _snack('定时发送预约失败，请稍后重试');
        return;
      }
      _controller.clear();
      widget.onClearQuote?.call();
      _snack('已预约 ${_fmtScheduleTime(sendAt)} 发送');
      await _loadScheduled();
    } on ApiException catch (e) {
      _snack(e.message);
    } catch (e) {
      _snack('定时发送预约失败：$e');
    } finally {
      if (mounted) setState(() => _scheduleBusy = false);
    }
  }

  /// pending 取消定时。
  Future<void> _cancelScheduled(Map<String, dynamic> item) async {
    final id = widget.state.selectedId;
    final scheduledId = item['id'] is num ? (item['id'] as num).toInt() : 0;
    if (id == null || scheduledId <= 0) return;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('取消定时发送'),
        content: Text(
          '确定取消这条定时消息吗？\n「${'${item['body'] ?? ''}'.replaceAll('\n', ' ')}」',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('保留'),
          ),
          ElevatedButton(
            style: ElevatedButton.styleFrom(
              backgroundColor: AppColors.danger,
              foregroundColor: Colors.white,
            ),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('取消定时'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    try {
      await widget.state.api.cancelScheduledMessage(
        id: scheduledId,
        conversationId: id,
      );
      if (!mounted) return;
      _snack('定时消息已取消');
      await _loadScheduled();
    } on ApiException catch (e) {
      _snack(e.message);
    } catch (e) {
      _snack('取消定时失败：$e');
    }
  }

  /// pending 改期 / failed 改期重约：弹窗改文本 + 预设时刻。
  Future<void> _editScheduled(Map<String, dynamic> item) async {
    final id = widget.state.selectedId;
    final scheduledId = item['id'] is num ? (item['id'] as num).toInt() : 0;
    if (id == null || scheduledId <= 0) return;
    final failed = item['status'] == 'failed';
    final picked = await showDialog<_SchedulePick>(
      context: context,
      builder: (ctx) => _ScheduleDialog(
        title: failed ? '改期重约' : '改期编辑',
        initialBody: '${item['body'] ?? ''}',
        editable: true,
      ),
    );
    if (picked == null || !mounted) return;
    await _doUpdateScheduled(id, scheduledId, picked);
  }

  Future<void> _doUpdateScheduled(
    int conversationId,
    int scheduledId,
    _SchedulePick picked, {
    bool confirmSensitive = false,
  }) async {
    if (_scheduleBusy) return;
    setState(() => _scheduleBusy = true);
    try {
      final r = await widget.state.api.updateScheduledMessage(
        id: scheduledId,
        conversationId: conversationId,
        body: picked.body,
        sendAt: picked.sendAt.toUtc().toIso8601String(),
        confirmSensitive: confirmSensitive,
      );
      if (!mounted) return;
      if (r['needConfirm'] == true) {
        setState(() => _scheduleBusy = false);
        if (await _confirmSensitiveHits(r['hits']) && mounted) {
          await _doUpdateScheduled(
            conversationId,
            scheduledId,
            picked,
            confirmSensitive: true,
          );
        }
        return;
      }
      if (r['ok'] == false) {
        _snack('改期失败，请稍后重试');
        return;
      }
      _snack('已改期到 ${_fmtScheduleTime(picked.sendAt)} 发送');
      await _loadScheduled();
    } on ApiException catch (e) {
      _snack(e.message);
    } catch (e) {
      _snack('改期失败：$e');
    } finally {
      if (mounted) setState(() => _scheduleBusy = false);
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
      builder: (ctx) => _PhraseDialog(
        phrases: phrases,
        api: widget.state.api,
        isAdmin: widget.state.isAdmin,
      ),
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

  /// 文件：图片按图片发送；文档/表格/压缩包走文件消息
  /// （PDF/TXT/LOG/CSV/DOC/DOCX/XLS/XLSX/PPT/PPTX/ZIP，
  /// 单个不超过 5MB，服务端校验扩展名与文件头）。
  Future<void> _pickFile() async {
    final result = await FilePicker.platform.pickFiles(withData: true);
    if (result == null || result.files.isEmpty) return;
    final file = result.files.first;
    final bytes = file.bytes;
    if (bytes == null) {
      _snack('无法读取文件');
      return;
    }
    final mime = _mimeForExtension(file.extension);
    if (mime != null) {
      final outcome = await widget.state.sendImage(bytes, mime);
      if (outcome.kind == SendOutcomeKind.failed) {
        _snack(outcome.message.isEmpty ? '图片发送失败' : outcome.message);
      }
      return;
    }
    const fileExts = {
      'pdf',
      'txt',
      'log',
      'csv',
      'doc',
      'docx',
      'xls',
      'xlsx',
      'ppt',
      'pptx',
      'zip',
    };
    if (!fileExts.contains(file.extension?.toLowerCase())) {
      _snack('仅支持 PDF/TXT/LOG/CSV/DOC/DOCX/XLS/XLSX/PPT/PPTX/ZIP 文件或图片');
      return;
    }
    final outcome = await widget.state.sendFile(bytes, file.name);
    if (outcome.kind == SendOutcomeKind.failed) {
      _snack(outcome.message.isEmpty ? '文件发送失败' : outcome.message);
    }
  }

  /// 语音消息：录音对话框（开始/停止/试听/发送），
  /// 无麦克风权限或编码不支持时对话框内如实提示。
  Future<void> _recordVoice() async {
    final recording = await showVoiceRecordDialog(context);
    if (recording == null || !mounted) return;
    final outcome = await widget.state.sendVoice(
      recording.bytes,
      recording.mimeType,
      recording.durationSec,
    );
    if (outcome.kind == SendOutcomeKind.failed) {
      _snack(outcome.message.isEmpty ? '语音发送失败' : outcome.message);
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
          // 自动互译模式明示条（settings.
          // translationAutoReplyEnabled，管理员开启；
          // 普通客服只看状态）：回复将自动译成访客
          // 语言，未配置/语言不确定时按原文发送并提示。
          if (state.translationAutoReplyEnabled)
            Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              decoration: BoxDecoration(
                color: AppColors.primaryLightBg,
                borderRadius: BorderRadius.circular(8),
                border: Border.all(
                  color: AppColors.primary.withValues(alpha: 0.4),
                ),
              ),
              child: const Row(
                children: [
                  Icon(Icons.translate, size: 16, color: AppColors.primary),
                  SizedBox(width: 6),
                  Expanded(
                    child: Text(
                      '自动互译已开启，回复将自动译成访客语言'
                      '（未配置实时互译或语言不确定时按原文发送并提示）',
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                        color: AppColors.primary,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          // 定时消息待发/失败清单（有条目才显示；失败原因明示，
          // pending 可取消/改期，failed 可改期重约。清单拉取失败
          // 且无条目时不常驻报错面板占输入区，点「定时」会重试拉取）。
          if (_scheduled.isNotEmpty)
            _ScheduledPanel(
              items: _scheduled,
              error: _scheduledError,
              loading: _scheduledLoading,
              busy: _scheduleBusy,
              onRefresh: _loadScheduled,
              onCancel: _cancelScheduled,
              onEdit: _editScheduled,
            ),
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
                        icon: Icons.schedule_outlined,
                        label: '定时',
                        enabled: enabled && !_scheduleBusy,
                        onPressed: _scheduleCurrent,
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
                      _ToolButton(
                        icon: Icons.translate,
                        label: _previewTranslationBusy ? '翻译中…' : '译成访客语言',
                        enabled:
                            enabled && !_previewTranslationBusy && _hasText,
                        onPressed: _previewReplyTranslation,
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
                      _ToolButton(
                        icon: Icons.mic_outlined,
                        label: '语音',
                        enabled: enabled,
                        onPressed: _recordVoice,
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
                                  onPressed: () => controller.startOutgoingCall(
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
                                  onPressed: () => controller.startOutgoingCall(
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

/// 定时时刻展示：本地「M月d日 HH:mm」（今天只显示 HH:mm）。
String _fmtScheduleTime(DateTime dt) {
  final l = dt.toLocal();
  final now = DateTime.now();
  String two(int n) => n.toString().padLeft(2, '0');
  final hm = '${two(l.hour)}:${two(l.minute)}';
  if (l.year == now.year && l.month == now.month && l.day == now.day) {
    return '今天 $hm';
  }
  return '${l.month}月${l.day}日 $hm';
}

/// 定时预设时刻：1 小时后 / 明早 9 点 / 3 天后。
List<({String label, DateTime at})> _schedulePresets() {
  final now = DateTime.now();
  final tomorrow9 = DateTime(now.year, now.month, now.day + 1, 9);
  return [
    (label: '1 小时后', at: now.add(const Duration(hours: 1))),
    (label: '明早 9 点', at: tomorrow9),
    (label: '3 天后', at: now.add(const Duration(days: 3))),
  ];
}

/// 定时弹窗结果（正文 + 发送时刻）。
class _SchedulePick {
  const _SchedulePick({required this.body, required this.sendAt});

  final String body;
  final DateTime sendAt;
}

/// 定时发送/改期弹窗：正文（预约时只读展示当前输入，
/// 改期时可编辑）+ 预设时刻单选。
class _ScheduleDialog extends StatefulWidget {
  const _ScheduleDialog({
    required this.title,
    required this.initialBody,
    required this.editable,
  });

  final String title;
  final String initialBody;
  final bool editable;

  @override
  State<_ScheduleDialog> createState() => _ScheduleDialogState();
}

class _ScheduleDialogState extends State<_ScheduleDialog> {
  late final TextEditingController _bodyController;
  late final List<({String label, DateTime at})> _presets;
  int _presetIndex = 0;
  String? _error;

  @override
  void initState() {
    super.initState();
    _bodyController = TextEditingController(text: widget.initialBody);
    _presets = _schedulePresets();
  }

  @override
  void dispose() {
    _bodyController.dispose();
    super.dispose();
  }

  void _submit() {
    final body = _bodyController.text.trim();
    if (body.isEmpty) {
      setState(() => _error = '消息内容不能为空');
      return;
    }
    Navigator.of(
      context,
    ).pop(_SchedulePick(body: body, sendAt: _presets[_presetIndex].at));
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text(widget.title),
      content: SizedBox(
        width: 460,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (widget.editable)
              TextField(
                controller: _bodyController,
                maxLines: 4,
                decoration: const InputDecoration(labelText: '消息内容'),
              )
            else
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: AppColors.pageBg,
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: AppColors.border),
                ),
                child: Text(
                  widget.initialBody,
                  style: const TextStyle(fontSize: 14),
                ),
              ),
            const SizedBox(height: 16),
            const Text(
              '发送时刻',
              style: TextStyle(fontSize: 13, fontWeight: FontWeight.w500),
            ),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (var i = 0; i < _presets.length; i++)
                  ChoiceChip(
                    label: Text(
                      '${_presets[i].label}（${_fmtScheduleTime(_presets[i].at)}）',
                    ),
                    selected: _presetIndex == i,
                    onSelected: (_) => setState(() => _presetIndex = i),
                  ),
              ],
            ),
            if (_error != null)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Text(
                  _error!,
                  style: const TextStyle(fontSize: 13, color: AppColors.danger),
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
        ElevatedButton(onPressed: _submit, child: const Text('确认预约')),
      ],
    );
  }
}

/// 本会话定时消息面板：pending（待发）/ failed（失败，原因明示）。
class _ScheduledPanel extends StatelessWidget {
  const _ScheduledPanel({
    required this.items,
    required this.error,
    required this.loading,
    required this.busy,
    required this.onRefresh,
    required this.onCancel,
    required this.onEdit,
  });

  final List<Map<String, dynamic>> items;
  final String? error;
  final bool loading;
  final bool busy;
  final VoidCallback onRefresh;
  final void Function(Map<String, dynamic>) onCancel;
  final void Function(Map<String, dynamic>) onEdit;

  @override
  Widget build(BuildContext context) {
    final pendingCount = items.where((e) => e['status'] == 'pending').length;
    final failedCount = items.where((e) => e['status'] == 'failed').length;
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.fromLTRB(12, 8, 8, 8),
      decoration: BoxDecoration(
        color: AppColors.warningBg,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: AppColors.warning),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Row(
            children: [
              const Icon(
                Icons.schedule_outlined,
                size: 16,
                color: AppColors.warningText,
              ),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  '定时消息：待发 $pendingCount 条'
                  '${failedCount > 0 ? ' · 失败 $failedCount 条' : ''}',
                  style: const TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                    color: AppColors.warningText,
                  ),
                ),
              ),
              IconButton(
                icon: const Icon(Icons.refresh, size: 16),
                tooltip: '刷新定时清单',
                visualDensity: VisualDensity.compact,
                onPressed: loading ? null : onRefresh,
              ),
            ],
          ),
          if (error != null)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                error!,
                style: const TextStyle(fontSize: 12, color: AppColors.danger),
              ),
            ),
          ConstrainedBox(
            constraints: const BoxConstraints(maxHeight: 160),
            child: ListView.builder(
              shrinkWrap: true,
              itemCount: items.length,
              itemBuilder: (context, i) => _buildRow(items[i]),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildRow(Map<String, dynamic> item) {
    final failed = item['status'] == 'failed';
    final sendAt = DateTime.tryParse('${item['sendAt'] ?? ''}');
    final editCount = item['editCount'] is num
        ? (item['editCount'] as num).toInt()
        : 0;
    final failReason = '${item['failReason'] ?? ''}';
    final agentName = '${item['agentName'] ?? ''}';
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          StatusChip(
            kind: failed ? StatusKind.failed : StatusKind.pending,
            label: failed ? '发送失败' : '待发',
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '${item['body'] ?? ''}'.replaceAll('\n', ' '),
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 13),
                ),
                Text(
                  '${sendAt == null ? '${item['sendAt'] ?? ''}' : _fmtScheduleTime(sendAt)} 发送'
                  '${agentName.isEmpty ? '' : ' · $agentName 预约'}'
                  '${editCount > 0 ? ' · 已改期 $editCount 次' : ''}',
                  style: const TextStyle(
                    fontSize: 11,
                    color: AppColors.textHint,
                  ),
                ),
                if (failed)
                  Text(
                    '失败原因：${failReason.isEmpty ? '服务端未返回原因' : failReason}',
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.danger,
                    ),
                  ),
              ],
            ),
          ),
          TextButton(
            onPressed: busy ? null : () => onEdit(item),
            style: TextButton.styleFrom(
              padding: const EdgeInsets.symmetric(horizontal: 8),
              minimumSize: const Size(0, 28),
            ),
            child: Text(
              failed ? '改期重约' : '改期',
              style: const TextStyle(fontSize: 12),
            ),
          ),
          if (!failed)
            TextButton(
              onPressed: busy ? null : () => onCancel(item),
              style: TextButton.styleFrom(
                padding: const EdgeInsets.symmetric(horizontal: 8),
                minimumSize: const Size(0, 28),
                foregroundColor: AppColors.danger,
              ),
              child: const Text('取消', style: TextStyle(fontSize: 12)),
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
  const _PhraseDialog({
    required this.phrases,
    required this.api,
    required this.isAdmin,
  });

  final List<Phrase> phrases;
  final JuzhongApi api;
  final bool isAdmin;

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
        TextButton.icon(
          onPressed: _exportCsv,
          icon: const Icon(Icons.download_outlined, size: 16),
          label: const Text('导出 CSV'),
        ),
        TextButton.icon(
          onPressed: _importCsv,
          icon: const Icon(Icons.upload_outlined, size: 16),
          label: const Text('导入 CSV'),
        ),
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('取消'),
        ),
      ],
    );
  }

  /// 导出话术 CSV（按当前筛选范围；个人只导本人）。
  Future<void> _exportCsv() => runCsvExport(
    context,
    () => widget.api.exportPhrases(scope: _scope),
    fallbackName: 'phrases.csv',
  );

  /// 导入话术 CSV（范围按当前筛选：全部时导入为个人；
  /// 团队话术仅管理员，普通客服服务端拒绝原样提示；
  /// 单批 200 条自动分批顺序提交）。
  Future<void> _importCsv() async {
    final picked = await pickCsvText(context);
    if (picked == null || !mounted) return;
    final items = parsePhrasesCsv(picked.text);
    if (items.isEmpty) {
      exportImportSnack(context, '未解析出话术（需本系统导出的标题,分类,范围,内容格式）');
      return;
    }
    final scope = _scope == 'team' ? 'team' : 'personal';
    final ok = await confirmImport(
      context,
      title: '导入话术 CSV',
      body:
          '将把「${picked.name}」解析出的 ${items.length} 条话术导入为'
          '${scope == 'team' ? '团队话术（仅管理员）' : '个人话术'}，'
          '与已有相同的话术自动跳过。确认导入？',
    );
    if (!ok || !mounted) return;
    try {
      var added = 0;
      var skipped = 0;
      for (var i = 0; i < items.length; i += 200) {
        final end = i + 200 > items.length ? items.length : i + 200;
        final r = await widget.api.importPhrases(
          scope: scope,
          items: items.sublist(i, end),
        );
        added += r.added;
        skipped += r.skipped;
      }
      if (!mounted) return;
      exportImportSnack(context, '导入完成：新增 $added，跳过 $skipped（重新打开话术可见）');
    } catch (e) {
      if (mounted) exportImportSnack(context, '导入失败：$e');
    }
  }
}

/// 回复译文预览弹窗的选择：发送原文 / 确认发送译文
/// （取消返回 null，不发送、保留输入）。
enum _TranslationPreviewChoiceKind { sendOriginal, sendTranslated }

class _TranslationPreviewChoice {
  const _TranslationPreviewChoice(this.kind, [this.translatedText = '']);

  final _TranslationPreviewChoiceKind kind;

  /// 确认发送的译文（客服可在弹窗内修改后发送）。
  final String translatedText;
}

/// 回复译文预览弹窗（服务端 v4.9.18
/// previewReplyTranslation）：原文与译文（机器翻译，
/// 可修改）对照，确认发送译文/改回发送原文/取消；
/// 未配置实时互译、语言不确定、失败、限流、同语言
/// 或旧服务端无此接口时如实提示，只能发送原文。
class _ReplyTranslationPreviewDialog extends StatefulWidget {
  const _ReplyTranslationPreviewDialog({
    required this.originalText,
    required this.result,
    required this.error,
  });

  final String originalText;
  final PreviewReplyTranslationResult? result;
  final String? error;

  @override
  State<_ReplyTranslationPreviewDialog> createState() =>
      _ReplyTranslationPreviewDialogState();
}

class _ReplyTranslationPreviewDialogState
    extends State<_ReplyTranslationPreviewDialog> {
  late final TextEditingController _translatedController;

  @override
  void initState() {
    super.initState();
    _translatedController = TextEditingController(
      text: widget.result?.translatedText ?? '',
    );
    _translatedController.addListener(_onChanged);
  }

  void _onChanged() => setState(() {});

  @override
  void dispose() {
    _translatedController.removeListener(_onChanged);
    _translatedController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final r = widget.result;
    final canSendTranslated =
        r != null &&
        r.canSendTranslated &&
        _translatedController.text.trim().isNotEmpty;
    final localeLine = r == null
        ? ''
        : [
            if (r.sourceLocaleLabel.isNotEmpty &&
                r.targetLocaleLabel.isNotEmpty)
              '${r.sourceLocaleLabel} → ${r.targetLocaleLabel}',
            if (r.localeSourceLabel.isNotEmpty) '判定：${r.localeSourceLabel}',
          ].join(' · ');
    return AlertDialog(
      title: const Text('译成访客语言预览'),
      content: SizedBox(
        width: 520,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (r != null && r.autoReplyEnabled) ...[
              const Text(
                '自动互译已开启，回复将自动译成访客语言；'
                '本次也可预览确认后发送。',
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: AppColors.primary,
                ),
              ),
              const SizedBox(height: 12),
            ],
            const Text(
              '原文',
              style: TextStyle(fontSize: 12, color: AppColors.textHint),
            ),
            const SizedBox(height: 4),
            SelectableText(widget.originalText),
            const SizedBox(height: 12),
            if (r != null && r.isOk) ...[
              Text(
                '译文（机器翻译${localeLine.isEmpty ? '' : ' · $localeLine'}）',
                style: const TextStyle(fontSize: 12, color: AppColors.textHint),
              ),
              const SizedBox(height: 4),
              TextField(
                controller: _translatedController,
                maxLines: 5,
                minLines: 1,
                decoration: const InputDecoration(hintText: '译文（可修改，或改回发送原文）'),
              ),
            ] else
              Text(
                widget.error != null
                    ? '译文预览失败：${widget.error}，可发送原文'
                    : '${r!.noticeText}'
                          '${localeLine.isEmpty ? '' : '（$localeLine）'}',
                style: const TextStyle(color: AppColors.warningText),
              ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('取消'),
        ),
        OutlinedButton(
          onPressed: () => Navigator.of(context).pop(
            const _TranslationPreviewChoice(
              _TranslationPreviewChoiceKind.sendOriginal,
            ),
          ),
          child: const Text('发送原文'),
        ),
        if (r != null && r.isOk)
          FilledButton(
            onPressed: canSendTranslated
                ? () => Navigator.of(context).pop(
                    _TranslationPreviewChoice(
                      _TranslationPreviewChoiceKind.sendTranslated,
                      _translatedController.text.trim(),
                    ),
                  )
                : null,
            child: const Text('确认发送译文'),
          ),
      ],
    );
  }
}
