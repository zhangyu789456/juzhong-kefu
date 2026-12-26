/// 聊天区：头部（会话信息与操作）、占用条、转人工摘要卡片、
/// 待接手交接卡片、消息流（本地 30 条/页向上翻页）、输入框。
///
/// 消息流用 reverse ListView：新消息贴底，向上滚动加载更早消息
/// 时可见内容不跳动（API.md §4.4 的翻页不跳动等价实现）。
library;

import 'package:flutter/material.dart';

import '../../api/api_client.dart';
import '../../models/models.dart';
import '../../state/call_state.dart';
import '../../state/conversation_state.dart';
import '../../theme/app_theme.dart';
import '../export_import.dart';
import 'ai_action_cards_section.dart';
import 'ai_decision_section.dart';
import 'chat_format.dart';
import 'composer.dart';
import 'message_bubble.dart';
import 'ticket_dialog.dart';
import 'transfer_dialog.dart';
import '../workbench_advanced.dart';

/// 置顶消息 id 集合（pinnedMessages 每项的 messageId）。
Set<int> _pinnedIds(Conversation conv) => {
  for (final p in conv.pinnedMessages)
    if (p['messageId'] is num) (p['messageId'] as num).toInt(),
};

class ChatView extends StatefulWidget {
  const ChatView({
    super.key,
    required this.state,
    required this.profileVisible,
    required this.onToggleProfile,
    this.callController,
  });

  final ConversationState state;
  final bool profileVisible;
  final VoidCallback onToggleProfile;

  /// 工作台持有的通话控制器（不传时输入框不显示通话按钮）。
  final CallController? callController;

  @override
  State<ChatView> createState() => _ChatViewState();
}

class _ChatViewState extends State<ChatView> {
  final _scrollController = ScrollController();
  int? _lastSelectedId;
  bool _loadingMore = false;

  /// 正在引用的消息（传给输入框，发送时以文本前缀附带）。
  Message? _quotedMessage;

  /// AI 摘要卡片是否折叠（默认展开）。
  bool _summaryCollapsed = false;

  /// 动作卡处理后递增，通知 AI 判定依据区刷新审计。
  int _aiAuditRefresh = 0;

  /// 图片重新提取后递增，通知动作卡区刷新（识别
  /// 可能新生成图片识别卡；与判定链信号分开，避免
  /// 动作卡确认后重复请求列表）。
  int _actionCardsRefresh = 0;

  ConversationState get _state => widget.state;

  @override
  void initState() {
    super.initState();
    _scrollController.addListener(_onScroll);
  }

  @override
  void dispose() {
    _scrollController.removeListener(_onScroll);
    _scrollController.dispose();
    super.dispose();
  }

  void _onScroll() {
    if (!_scrollController.hasClients) return;
    final pos = _scrollController.position;
    // reverse 列表：滚到顶部（maxScrollExtent 附近）即加载更早消息。
    if (pos.pixels >= pos.maxScrollExtent - 200 &&
        _state.hasMoreMessages &&
        !_loadingMore) {
      _loadingMore = true;
      _state.loadMoreMessages();
      // 下一帧后允许再次触发。
      WidgetsBinding.instance.addPostFrameCallback((_) {
        _loadingMore = false;
      });
    }
  }

  void _snack(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(message)));
  }

  Future<void> _run(Future<void> Function() fn, {String? success}) async {
    try {
      await fn();
      if (success != null) _snack(success);
    } on ApiException catch (e) {
      _snack(e.message);
    }
  }

  /// 抢接：两步确认（先预览占用人信息，再确认执行）。
  Future<void> _takeover() async {
    TakeoverResult preview;
    try {
      preview = await _state.takeoverPreview();
    } on ApiException catch (e) {
      _snack(e.message);
      return;
    }
    if (!mounted) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('抢接会话'),
        content: Text(
          '该会话正由 ${preview.currentAssignee.isEmpty ? '其他客服' : preview.currentAssignee}'
          ' 接待中，已处理 ${preview.handledMinutes} 分钟。\n'
          '抢接后原客服会收到通知，抢接事件记入会话时间线。确定抢接吗？',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('取消'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('确认抢接'),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    await _run(() => _state.takeoverConfirm(), success: '已抢接该会话');
  }

  /// 引用：默认取最新一条访客消息（工具条“引用”）。
  void _quoteLatest() {
    final messages = _state.visibleMessages;
    Message? latest;
    for (final m in messages.reversed) {
      if (m.sender == 'visitor') {
        latest = m;
        break;
      }
    }
    latest ??= () {
      for (final m in messages.reversed) {
        if (m.sender == 'ai') return m;
      }
      return null;
    }();
    if (latest == null) {
      _snack('暂无可引用的消息');
      return;
    }
    setState(() => _quotedMessage = latest);
  }

  /// 撤回最新一条已发送客服消息（服务端 recallMessage，
  /// 5 分钟内、原发送者/接待人/管理员；超窗或保全会话
  /// 服务端拒绝原样提示）。本地待发送见 _recallPending。
  Future<void> _recallLatest() async {
    Message? latest;
    for (final m in _state.visibleMessages.reversed) {
      if (m.sender == 'agent' && m.id > 0) {
        latest = m;
        break;
      }
    }
    if (latest == null) {
      _snack('暂无可撤回的已发送消息');
      return;
    }
    await _recallMessage(latest);
  }

  Future<void> _recallMessage(Message m) async {
    final conv = _state.selectedConversation;
    if (conv == null) return;
    try {
      await _state.api.recallMessage(conversationId: conv.id, messageId: m.id);
      await _state.refreshDetail(silent: true, forceFull: true);
      _snack('已撤回');
    } on ApiException catch (e) {
      _snack(e.message);
    } catch (e) {
      _snack('撤回失败：$e');
    }
  }

  /// 重新提取访客图片文字（服务端 extractImageText）：OCR
  /// 未启用/未配置如实提示不编造（未配置明示请人工
  /// 查看原图）；成功后刷新详情展示识别摘要，并刷新
  /// 动作卡区与判定链（识别可能新生成图片识别卡，
  /// 服务端 v4.9.17 响应带 ocrActionCardIds）。
  Future<void> _extractImageText(Message m) async {
    final conv = _state.selectedConversation;
    if (conv == null) return;
    try {
      final r = await _state.api.extractImageText(
        conversationId: conv.id,
        messageId: m.id,
      );
      await _state.refreshDetail(silent: true, forceFull: true);
      if (mounted) {
        setState(() {
          _aiAuditRefresh++;
          _actionCardsRefresh++;
        });
      }
      final cardsNote = r.ocrActionCardIds.isEmpty
          ? ''
          : '，已生成图片识别动作卡 ${r.ocrActionCardIds.length} 张'
                '（编号 ${r.ocrActionCardIds.join('、')}）';
      _snack(
        r.ocrText.isNotEmpty && r.status == 'done'
            ? '图片文字已提取$cardsNote'
            : '${r.message}$cardsNote',
      );
    } on ApiException catch (e) {
      _snack(e.message);
    } catch (e) {
      _snack('提取失败：$e');
    }
  }

  /// 撤回一条本地待发送消息（尚未落库）。
  void _recallPending(PendingMessage p) {
    if (_state.removePending(p.localId)) {
      _snack('已撤回本地待发送消息');
    }
  }

  /// 置顶/取消置顶一条消息，成功后全量刷新会话详情
  /// （置顶清单挂在 conversation.pinnedMessages 上，
  /// 增量刷新不保证带回，故 forceFull）。
  Future<void> _togglePin(Message m, bool pinned) async {
    final conv = _state.selectedConversation;
    if (conv == null) return;
    try {
      await _state.api.setMessagePinned(
        conversationId: conv.id,
        messageId: m.id,
        pinned: !pinned,
      );
      await _state.refreshDetail(silent: true, forceFull: true);
      _snack(pinned ? '已取消置顶' : '已置顶到聊天顶部');
    } on ApiException catch (e) {
      _snack(e.message);
    } catch (e) {
      _snack('置顶操作失败：$e');
    }
  }

  /// 从置顶条取消置顶（只有 messageId，没有完整 Message）。
  Future<void> _unpinById(int messageId) async {
    final conv = _state.selectedConversation;
    if (conv == null) return;
    try {
      await _state.api.setMessagePinned(
        conversationId: conv.id,
        messageId: messageId,
        pinned: false,
      );
      await _state.refreshDetail(silent: true, forceFull: true);
      _snack('已取消置顶');
    } on ApiException catch (e) {
      _snack(e.message);
    } catch (e) {
      _snack('取消置顶失败：$e');
    }
  }

  /// 编辑 AI 摘要（内联编辑，调 updateAiSummary）。
  Future<void> _editSummary(Conversation conv) async {
    final controller = TextEditingController(text: conv.aiSummary);
    final result = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('编辑 AI 摘要'),
        content: TextField(
          controller: controller,
          maxLines: 8,
          decoration: const InputDecoration(hintText: '摘要、要点、待办、情绪…'),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('取消'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.of(ctx).pop(controller.text.trim()),
            child: const Text('保存'),
          ),
        ],
      ),
    );
    if (result == null || result == conv.aiSummary) return;
    await _run(() => _state.updateAiSummary(result), success: 'AI 摘要已更新');
  }

  Future<void> _endConversation() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('结束会话'),
        content: const Text(
          '结束后访客将无法继续在该会话发言（再发消息会重新开启为待接入），'
          '服务端会尽力生成 AI 摘要与质检。确定结束吗？',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('取消'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('结束会话'),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    await _run(() => _state.closeConversation(), success: '会话已结束');
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: _state,
      builder: (context, _) {
        final conv = _state.selectedConversation;
        if (conv == null) {
          return _EmptyChat(onToggleProfile: widget.onToggleProfile);
        }
        // 切换会话后滚到底部（reverse 列表 offset 0 即最新），
        // 并清除上一个会话的引用。
        if (_lastSelectedId != conv.id) {
          _lastSelectedId = conv.id;
          _quotedMessage = null;
          WidgetsBinding.instance.addPostFrameCallback((_) {
            if (_scrollController.hasClients) {
              _scrollController.jumpTo(0);
            }
          });
        }
        return Column(
          children: [
            _Header(
              state: _state,
              conv: conv,
              profileVisible: widget.profileVisible,
              onToggleProfile: widget.onToggleProfile,
              onAccept: () =>
                  _run(() => _state.acceptConversation(), success: '已接入该会话'),
              onTakeover: _takeover,
              onTransfer: () async {
                final ok = await showTransferDialog(context, _state);
                if (ok == true) _snack('转接已发起，等待对方接手');
              },
              onSnooze: (until) => _run(
                () => _state.snooze(until),
                success: until == null ? '已取消暂停' : '已暂停',
              ),
              onCreateTicket: () async {
                final id = await showCreateTicketDialog(context, _state);
                if (id != null) _snack('工单已创建（#$id）');
              },
              onMacro: (macro) async {
                try {
                  final result = await _state.executeMacro(macro.id);
                  _snack(result.summary.isEmpty ? '宏已执行' : result.summary);
                } on ApiException catch (e) {
                  _snack(e.message);
                }
              },
              onPriority: (priority) => _run(
                () => _state.updatePriority(priority),
                success: '优先级已改为$priority',
              ),
              onEnd: _endConversation,
            ),
            if (_state.isOccupiedByOther)
              _OccupancyBar(state: _state, onTakeover: _takeover),
            // 置顶消息条：固定在聊天顶部，正文截断一行，
            // 每条可直接取消置顶。
            if (conv.pinnedMessages.isNotEmpty)
              _PinnedBar(conv: conv, onUnpin: _unpinById),
            // 办事动作卡区（服务端 v4.9.13，v4.9.14 含
            // 记客户信息卡）：待确认卡确认才执行/记入
            // 资料、拒绝不执行/不写入；处理后刷新审计
            // 与会话详情（标签/工单/客户资料随之更新）。
            AiActionCardsSection(
              key: ValueKey('ai-action-cards-${conv.id}'),
              api: _state.api,
              conversationId: conv.id,
              refreshSignal: _actionCardsRefresh,
              onChanged: () {
                setState(() => _aiAuditRefresh++);
                _state.refreshDetail(silent: true);
              },
            ),
            // AI 判定依据折叠区（服务端 v4.9.15 判定链
            // 时间线，含判定/动作卡/流程/自学候选/回收）：
            // 默认折叠，展开才请求；
            // 切换会话按 id 重置不串记录。
            AiDecisionSection(
              key: ValueKey('ai-decision-${conv.id}'),
              api: _state.api,
              conversationId: conv.id,
              refreshSignal: _aiAuditRefresh,
            ),
            // AI 转人工摘要卡片：固定在聊天区顶部，不随消息流滚动。
            if (conv.aiSummary.isNotEmpty)
              _AiSummaryCard(
                conv: conv,
                collapsed: _summaryCollapsed,
                onToggle: () =>
                    setState(() => _summaryCollapsed = !_summaryCollapsed),
                onEdit: () => _editSummary(conv),
              ),
            Expanded(
              child: _MessageList(
                state: _state,
                scrollController: _scrollController,
                onQuote: (m) => setState(() => _quotedMessage = m),
                onRecall: _recallMessage,
                onRecallPending: _recallPending,
                onTogglePin: _togglePin,
                onExtractImageText: _extractImageText,
                onRetryServer: (m) async {
                  final outcome = await _state.retryServerMessage(m);
                  if (outcome.kind == SendOutcomeKind.failed) {
                    _snack(outcome.message);
                  }
                },
                onRetryPending: (p) async {
                  final outcome = await _state.retryPending(p);
                  if (outcome.kind == SendOutcomeKind.failed) {
                    _snack(outcome.message);
                  }
                },
              ),
            ),
            ChatComposer(
              state: _state,
              enabled: _state.inputEnabled,
              quotedMessage: _quotedMessage,
              onClearQuote: () => setState(() => _quotedMessage = null),
              onQuoteLatest: _quoteLatest,
              onRecallLatest: _recallLatest,
              callController: widget.callController,
            ),
          ],
        );
      },
    );
  }
}

/// 未选会话的空状态（小聚形象可用场景，DESIGN-SYSTEM.md §7）。
class _EmptyChat extends StatelessWidget {
  const _EmptyChat({required this.onToggleProfile});

  final VoidCallback onToggleProfile;

  @override
  Widget build(BuildContext context) {
    return Container(
      color: AppColors.pageBg,
      child: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Image.asset(
              'assets/images/mascot-main.png',
              width: 120,
              height: 120,
            ),
            const SizedBox(height: 16),
            const Text(
              '从左侧选择一个会话开始接待',
              style: TextStyle(fontSize: 14, color: AppColors.textSecondary),
            ),
          ],
        ),
      ),
    );
  }
}

/// 聊天区头部：访客、渠道、状态、接待人、优先级 + 操作按钮。
class _Header extends StatelessWidget {
  const _Header({
    required this.state,
    required this.conv,
    required this.profileVisible,
    required this.onToggleProfile,
    required this.onAccept,
    required this.onTakeover,
    required this.onTransfer,
    required this.onSnooze,
    required this.onCreateTicket,
    required this.onMacro,
    required this.onPriority,
    required this.onEnd,
  });

  final ConversationState state;
  final Conversation conv;
  final bool profileVisible;
  final VoidCallback onToggleProfile;
  final VoidCallback onAccept;
  final VoidCallback onTakeover;
  final VoidCallback onTransfer;
  final void Function(DateTime?) onSnooze;
  final VoidCallback onCreateTicket;
  final void Function(Macro) onMacro;
  final void Function(String) onPriority;
  final VoidCallback onEnd;

  @override
  Widget build(BuildContext context) {
    final canAccept =
        (conv.status == 'waiting' || conv.status == 'bot') &&
        conv.assignee != state.myAgentName;
    final closed = conv.status == 'closed';
    final snoozed = conv.status == 'snoozed';
    return Container(
      height: 56,
      padding: const EdgeInsets.symmetric(horizontal: 16),
      decoration: const BoxDecoration(
        color: AppColors.cardBg,
        border: Border(bottom: BorderSide(color: AppColors.border)),
      ),
      // 窄聊天区（右侧档案栏打开 / 1280 窗口按像素比例分栏时常见）
      // 操作按钮收进“操作”菜单，避免 Row 溢出。
      child: LayoutBuilder(
        builder: (context, constraints) {
          final wide = constraints.maxWidth >= 720;
          return Row(
            children: [
              AvatarCircle(
                name: conv.visitorName,
                imageUrl: state.avatarUrlOf(conv.visitorName),
                isMascot: true,
                size: 32,
              ),
              const SizedBox(width: 10),
              Flexible(
                child: Text(
                  conv.visitorName.isEmpty ? '访客' : conv.visitorName,
                  style: const TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w600,
                  ),
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              const SizedBox(width: 8),
              if (wide && conv.channel.isNotEmpty)
                StatusChip(kind: StatusKind.draft, label: conv.channel),
              if (wide && conv.channel.isNotEmpty) const SizedBox(width: 6),
              StatusChip(
                kind: switch (conv.status) {
                  'active' => StatusKind.inProgress,
                  'waiting' || 'bot' => StatusKind.pending,
                  'closed' => StatusKind.failed,
                  'snoozed' => StatusKind.draft,
                  _ => StatusKind.draft,
                },
                label: switch (conv.status) {
                  'active' => '接待中',
                  'waiting' => '待接入',
                  'bot' => '机器人接待',
                  'closed' => '已结束',
                  'snoozed' => '已暂停',
                  _ => conv.status,
                },
              ),
              if (wide && (conv.priority == '高' || conv.priority == '紧急')) ...[
                const SizedBox(width: 6),
                StatusChip(
                  kind: StatusKind.failed,
                  label: '${conv.priority}优先级',
                ),
              ],
              if (wide && conv.assignee.isNotEmpty) ...[
                const SizedBox(width: 8),
                Text(
                  '接待：${conv.assignee}',
                  style: const TextStyle(
                    fontSize: 12,
                    color: AppColors.textHint,
                  ),
                ),
              ],
              const Spacer(),
              if (canAccept)
                Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ElevatedButton(
                    onPressed: onAccept,
                    child: const Text('接入'),
                  ),
                ),
              if (state.isOccupiedByOther)
                Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: OutlinedButton(
                    onPressed: onTakeover,
                    child: const Text('抢接'),
                  ),
                ),
              if (!closed)
                if (wide)
                  ..._wideActions(context, snoozed)
                else
                  _narrowMenu(context, snoozed),
              const SizedBox(width: 8),
              IconButton(
                icon: Icon(
                  profileVisible
                      ? Icons.account_box
                      : Icons.account_box_outlined,
                  color: profileVisible
                      ? AppColors.primary
                      : AppColors.infoGrayBlue,
                ),
                tooltip: profileVisible ? '收起客户档案' : '展开客户档案',
                onPressed: onToggleProfile,
              ),
            ],
          );
        },
      ),
    );
  }

  /// 宽屏操作按钮组：转接 / 暂停 / 建工单 / 宏 / 更多。
  List<Widget> _wideActions(BuildContext context, bool snoozed) {
    return [
      OutlinedButton.icon(
        onPressed: onTransfer,
        icon: const Icon(Icons.swap_horiz, size: 16),
        label: const Text('转接'),
      ),
      const SizedBox(width: 8),
      PopupMenuButton<String>(
        tooltip: '暂停',
        onSelected: _onSnoozeSelected,
        itemBuilder: (ctx) => _snoozeItems(snoozed),
        child: const _HeaderButton(icon: Icons.pause_outlined, label: '暂停'),
      ),
      const SizedBox(width: 8),
      OutlinedButton.icon(
        onPressed: onCreateTicket,
        icon: const Icon(Icons.confirmation_number_outlined, size: 16),
        label: const Text('建工单'),
      ),
      const SizedBox(width: 8),
      PopupMenuButton<Macro>(
        tooltip: '执行宏',
        onSelected: onMacro,
        itemBuilder: (ctx) => _macroItems(),
        child: const _HeaderButton(icon: Icons.bolt_outlined, label: '宏'),
      ),
      const SizedBox(width: 8),
      PopupMenuButton<String>(
        tooltip: '更多',
        onSelected: (v) => _onMoreSelected(context, v),
        itemBuilder: (ctx) => _moreItems(),
        child: const _HeaderButton(icon: Icons.more_horiz, label: '更多'),
      ),
    ];
  }

  /// 窄屏操作菜单：全部操作收进一个菜单。
  Widget _narrowMenu(BuildContext context, bool snoozed) {
    return PopupMenuButton<String>(
      tooltip: '会话操作',
      onSelected: (value) {
        if (value == 'transfer') {
          onTransfer();
        } else if (value == 'ticket') {
          onCreateTicket();
        } else if (value.startsWith('macro:')) {
          final id = int.tryParse(value.substring('macro:'.length));
          final macro = state.macros.where((m) => m.id == id).firstOrNull;
          if (macro != null) onMacro(macro);
        } else if (value.startsWith('priority:') ||
            value == 'end' ||
            value == 'transcript' ||
            value == 'handoff' ||
            value == 'merge') {
          _onMoreSelected(context, value);
        } else {
          _onSnoozeSelected(value);
        }
      },
      itemBuilder: (ctx) => [
        const PopupMenuItem(value: 'transfer', child: Text('转接会话')),
        ..._snoozeItems(snoozed),
        const PopupMenuItem(value: 'ticket', child: Text('新建工单')),
        const PopupMenuItem<String>(enabled: false, child: Text('执行宏')),
        if (state.macros.isEmpty)
          const PopupMenuItem<String>(enabled: false, child: Text('暂无可用宏')),
        for (final m in state.macros)
          PopupMenuItem<String>(value: 'macro:${m.id}', child: Text(m.name)),
        const PopupMenuDivider(),
        ..._moreItems(),
      ],
      child: const _HeaderButton(icon: Icons.more_horiz, label: '操作'),
    );
  }

  List<PopupMenuEntry<String>> _snoozeItems(bool snoozed) {
    return [
      const PopupMenuItem(value: '15m', child: Text('暂停 15 分钟')),
      const PopupMenuItem(value: '1h', child: Text('暂停 1 小时')),
      const PopupMenuItem(value: 'tomorrow9', child: Text('暂停到明天上午 9 点')),
      if (snoozed) const PopupMenuItem(value: 'cancel', child: Text('取消暂停')),
    ];
  }

  void _onSnoozeSelected(String value) {
    switch (value) {
      case 'cancel':
        onSnooze(null);
      case '15m':
        onSnooze(DateTime.now().add(const Duration(minutes: 15)));
      case '1h':
        onSnooze(DateTime.now().add(const Duration(hours: 1)));
      case 'tomorrow9':
        final now = DateTime.now();
        onSnooze(DateTime(now.year, now.month, now.day + 1, 9));
    }
  }

  List<PopupMenuEntry<Macro>> _macroItems() {
    if (state.macros.isEmpty) {
      return const [PopupMenuItem<Macro>(enabled: false, child: Text('暂无可用宏'))];
    }
    return [
      for (final m in state.macros)
        PopupMenuItem<Macro>(value: m, child: Text(m.name)),
    ];
  }

  List<PopupMenuEntry<String>> _moreItems() {
    return [
      const PopupMenuItem<String>(enabled: false, child: Text('设置优先级')),
      for (final p in ['低', '普通', '高', '紧急'])
        PopupMenuItem<String>(
          value: 'priority:$p',
          child: Text(p == conv.priority ? '$p（当前）' : p),
        ),
      const PopupMenuDivider(),
      if (conv.handoffSummary != null || conv.handoffReason.isNotEmpty)
        const PopupMenuItem<String>(value: 'handoff', child: Text('编辑交接摘要')),
      if (!conv.isDemo)
        const PopupMenuItem<String>(value: 'merge', child: Text('合并重复会话')),
      const PopupMenuItem<String>(value: 'transcript', child: Text('导出聊天记录')),
      const PopupMenuItem<String>(value: 'end', child: Text('结束会话')),
    ];
  }

  void _onMoreSelected(BuildContext context, String value) {
    if (value.startsWith('priority:')) {
      onPriority(value.substring('priority:'.length));
    } else if (value == 'transcript') {
      _exportTranscript(context);
    } else if (value == 'handoff') {
      _editHandoff(context);
    } else if (value == 'merge') {
      _mergeConversation(context);
    } else if (value == 'end') {
      onEnd();
    }
  }

  /// 导出单会话完整聊天记录 txt（客服版含联系方式等，
  /// 内部备注不含；演示会话服务端拒绝原样提示）。
  Future<void> _exportTranscript(BuildContext context) async {
    try {
      final r = await state.api.exportConversationTranscript(id: conv.id);
      if (!context.mounted) return;
      await saveTextExport(
        context,
        text: r.text,
        filename: r.filename,
        count: r.count,
        total: r.total,
        truncated: r.truncated,
      );
    } on ApiException catch (e) {
      if (context.mounted) exportImportSnack(context, e.message);
    } catch (e) {
      if (context.mounted) exportImportSnack(context, '导出失败：$e');
    }
  }

  /// 编辑并确认交接摘要（权限服务端校验，拒绝原样提示）。
  Future<void> _editHandoff(BuildContext context) async {
    final ok = await showHandoffSummaryDialog(
      context,
      state: state,
      conversation: conv,
    );
    if (ok) await state.refreshDetail();
  }

  /// 合并重复会话到保留会话（不可撤销，弹窗二次确认）。
  Future<void> _mergeConversation(BuildContext context) async {
    final ok = await showMergeConversationDialog(
      context,
      state: state,
      source: conv,
    );
    if (ok) {
      await state.refreshList();
      await state.refreshDetail();
    }
  }
}

class _HeaderButton extends StatelessWidget {
  const _HeaderButton({required this.icon, required this.label});

  final IconData icon;
  final String label;

  @override
  Widget build(BuildContext context) {
    return Container(
      height: 36,
      padding: const EdgeInsets.symmetric(horizontal: 12),
      decoration: BoxDecoration(
        border: Border.all(color: AppColors.border),
        borderRadius: BorderRadius.circular(8),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 16, color: AppColors.textPrimary),
          const SizedBox(width: 4),
          Text(label, style: const TextStyle(fontSize: 14)),
        ],
      ),
    );
  }
}

/// 占用条：他人接待中时显示，并提示输入框已锁定（管理员除外）。
class _OccupancyBar extends StatelessWidget {
  const _OccupancyBar({required this.state, required this.onTakeover});

  final ConversationState state;
  final VoidCallback onTakeover;

  @override
  Widget build(BuildContext context) {
    final occ = state.selectedConversation?.occupancy;
    final by = occ?.by ?? '';
    final minutes = occ?.minutes ?? 0;
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
      color: AppColors.warningBg,
      child: Row(
        children: [
          const Icon(
            Icons.lock_outline,
            size: 16,
            color: AppColors.warningText,
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              '该会话由 $by 接待中（已处理 $minutes 分钟）'
              '${state.isAdmin ? '，管理员可直接回复' : '，输入框已锁定'}',
              style: const TextStyle(
                fontSize: 13,
                color: AppColors.warningText,
              ),
            ),
          ),
          TextButton(onPressed: onTakeover, child: const Text('抢接')),
        ],
      ),
    );
  }
}

/// 消息流：转人工摘要卡片 + 待接手交接卡片 + 消息列表。
class _MessageList extends StatelessWidget {
  const _MessageList({
    required this.state,
    required this.scrollController,
    required this.onRetryServer,
    required this.onRetryPending,
    required this.onQuote,
    required this.onRecall,
    required this.onRecallPending,
    required this.onTogglePin,
    required this.onExtractImageText,
  });

  final ConversationState state;
  final ScrollController scrollController;
  final void Function(Message) onRetryServer;
  final void Function(PendingMessage) onRetryPending;
  final void Function(Message) onQuote;
  final void Function(Message) onRecall;
  final void Function(PendingMessage) onRecallPending;

  /// 置顶/取消置顶（第二参为当前是否已置顶）。
  final void Function(Message, bool) onTogglePin;

  /// 重新提取访客图片文字。
  final void Function(Message) onExtractImageText;

  @override
  Widget build(BuildContext context) {
    final conv = state.selectedConversation!;
    final detail = state.detail;
    if (state.detailLoading && detail == null) {
      return const Center(child: CircularProgressIndicator());
    }
    if (state.detailError != null && detail == null) {
      return Center(
        child: Text(
          state.detailError!,
          style: const TextStyle(color: AppColors.danger),
        ),
      );
    }
    final messages = state.visibleMessages;
    final pending = state.pendingMessages;
    // 按时间顺序拼分隔 + 气泡，再整体倒序给 reverse 列表。
    final chronological = <Widget>[];
    DateTime? prev;
    for (final m in messages) {
      final t = m.createdAt;
      if (t != null && showTimeSeparator(prev, t)) {
        chronological.add(TimeSeparator(time: t));
      }
      if (t != null) prev = t;
      chronological.add(_bubbleFor(m, context));
    }
    for (final p in pending) {
      chronological.add(
        PendingMessageBubble(
          pending: p,
          avatarName: state.myAgentName,
          avatarUrl: state.avatarUrlOf(state.myAgentName),
          onRetry: p.status == 'failed' ? () => onRetryPending(p) : null,
          onRecall: () => onRecallPending(p),
        ),
      );
    }
    final items = chronological.reversed.toList();
    return Container(
      color: AppColors.pageBg,
      child: Column(
        children: [
          if (conv.handoffQuestion.isNotEmpty ||
              conv.handoffReason.isNotEmpty ||
              conv.handoffSummary != null)
            _HandoffCard(conv: conv),
          if (detail?.latestTransfer?.isPending == true)
            _TransferCard(
              transfer: detail!.latestTransfer!,
              customerTags: detail.customerTags,
              state: state,
            ),
          if (state.hasMoreMessages)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: TextButton(
                onPressed: state.loadMoreMessages,
                child: const Text('加载更早的消息'),
              ),
            ),
          Expanded(
            child: messages.isEmpty && pending.isEmpty
                ? const Center(
                    child: Text(
                      '暂无消息',
                      style: TextStyle(color: AppColors.textHint),
                    ),
                  )
                : ListView.builder(
                    controller: scrollController,
                    reverse: true,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 16,
                      vertical: 8,
                    ),
                    itemCount: items.length,
                    itemBuilder: (context, i) => items[i],
                  ),
          ),
        ],
      ),
    );
  }

  Widget _bubbleFor(Message m, BuildContext context) {
    final isMine = m.sender == 'agent';
    final isAi = m.sender == 'ai';
    final isVisitor = m.sender == 'visitor';
    final conv = state.selectedConversation!;
    return MessageBubble(
      key: ValueKey('msg-${m.id}'),
      message: m,
      isMine: isMine,
      avatarName: isAi
          ? (state.settings?.aiName ?? 'AI 客服')
          : isVisitor
          ? conv.visitorName
          : conv.assignee.isEmpty
          ? state.myAgentName
          : conv.assignee,
      avatarUrl: isMine
          ? state.avatarUrlOf(
              conv.assignee.isEmpty ? state.myAgentName : conv.assignee,
            )
          : null,
      isMascotAvatar: isAi || isVisitor,
      triggerRuleName: state.triggerRuleNameFor(m),
      displayImageUrl: state.resolveImageUrl(m.imageUrl),
      displayFileUrl: state.resolveImageUrl(m.fileUrl),
      showReceipt: state.showReceipts,
      onRetry: m.isFailed ? () => onRetryServer(m) : null,
      onQuote: () => onQuote(m),
      onRecall: isMine ? () => onRecall(m) : null,
      // 系统消息走居中胶囊、不进气泡悬停菜单；未送达（failed）
      // 消息不给置顶入口。现有 Message 模型无“已撤回”字段，
      // 以 sender/deliveryStatus 判断（见汇报说明）。
      isPinned: _pinnedIds(conv).contains(m.id),
      onTogglePin: (m.sender == 'system' || m.isFailed)
          ? null
          : () => onTogglePin(m, _pinnedIds(conv).contains(m.id)),
      // 翻译只给文本消息（未送达/系统消息服务端拒绝，不给入口）。
      onLinkPreview: (m.kind == 'text' && m.sender != 'system' && !m.isFailed)
          ? (url) => state.api.getLinkPreview(url: url)
          : null,
      onTranslate:
          (m.kind == 'text' &&
              m.sender != 'system' &&
              !m.isFailed &&
              m.body.trim().isNotEmpty)
          ? () => showTranslateDialog(
              context,
              api: state.api,
              conversationId: conv.id,
              message: m,
            )
          : null,
      // 提取文字只给访客真实图片（表情/客服图片服务端拒绝）。
      onExtractImageText:
          (m.kind == 'image' && isVisitor && !m.isSticker && !m.isFailed)
          ? () => onExtractImageText(m)
          : null,
    );
  }
}

/// 置顶消息条：固定在聊天区顶部（头部下方），逐条展示正文
/// （截断一行）与置顶人，每条带「取消置顶」按钮；
/// 条数多时限高滚动，不挤占消息流。
class _PinnedBar extends StatelessWidget {
  const _PinnedBar({required this.conv, required this.onUnpin});

  final Conversation conv;
  final void Function(int messageId) onUnpin;

  @override
  Widget build(BuildContext context) {
    final pinned = conv.pinnedMessages;
    return Container(
      decoration: const BoxDecoration(
        color: AppColors.primaryLightBg,
        border: Border(bottom: BorderSide(color: AppColors.border)),
      ),
      padding: const EdgeInsets.fromLTRB(16, 8, 8, 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Row(
            children: [
              const Icon(Icons.push_pin, size: 14, color: AppColors.primary),
              const SizedBox(width: 6),
              Text(
                '置顶消息（${conv.pinnedMessageCount > 0 ? conv.pinnedMessageCount : pinned.length}）',
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: AppColors.primary,
                ),
              ),
            ],
          ),
          const SizedBox(height: 4),
          ConstrainedBox(
            constraints: const BoxConstraints(maxHeight: 108),
            child: ListView.builder(
              shrinkWrap: true,
              itemCount: pinned.length,
              itemBuilder: (context, i) {
                final p = pinned[i];
                final messageId = p['messageId'] is num
                    ? (p['messageId'] as num).toInt()
                    : 0;
                final body = '${p['body'] ?? ''}'.replaceAll('\n', ' ');
                final who = '${p['agentName'] ?? ''}'.isNotEmpty
                    ? '${p['agentName']}'
                    : '${p['sender'] ?? ''}';
                final pinnedBy = '${p['pinnedBy'] ?? ''}';
                return Row(
                  children: [
                    Expanded(
                      child: Text(
                        body.isEmpty ? '（无正文）' : body,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 13,
                          color: AppColors.textPrimary,
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Text(
                      [
                        if (who.isNotEmpty) who,
                        if (pinnedBy.isNotEmpty) '$pinnedBy 置顶',
                      ].join(' · '),
                      style: const TextStyle(
                        fontSize: 11,
                        color: AppColors.textHint,
                      ),
                    ),
                    TextButton(
                      onPressed: messageId > 0
                          ? () => onUnpin(messageId)
                          : null,
                      style: TextButton.styleFrom(
                        padding: const EdgeInsets.symmetric(horizontal: 8),
                        minimumSize: const Size(0, 28),
                      ),
                      child: const Text('取消置顶', style: TextStyle(fontSize: 12)),
                    ),
                  ],
                );
              },
            ),
          ),
        ],
      ),
    );
  }
}

/// AI 摘要卡片：固定在聊天区顶部（不随消息流滚动），可折叠、可编辑。
/// 内容来自服务端 AI 摘要（parseAiSummary 按要点/待办/情绪切分，
/// 切不出来时整段作为“摘要”展示）。
class _AiSummaryCard extends StatelessWidget {
  const _AiSummaryCard({
    required this.conv,
    required this.collapsed,
    required this.onToggle,
    required this.onEdit,
  });

  final Conversation conv;
  final bool collapsed;
  final VoidCallback onToggle;
  final VoidCallback onEdit;

  @override
  Widget build(BuildContext context) {
    final sections = parseAiSummary(conv.aiSummary);
    final order = ['摘要', '要点', '待办', '情绪'];
    final ordered = [
      for (final k in order)
        if (sections.containsKey(k)) MapEntry(k, sections[k]!),
      for (final e in sections.entries)
        if (!order.contains(e.key)) e,
    ];
    return Container(
      width: double.infinity,
      decoration: const BoxDecoration(
        color: AppColors.cardBg,
        border: Border(bottom: BorderSide(color: AppColors.border)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          InkWell(
            onTap: onToggle,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 10, 16, 8),
              child: Row(
                children: [
                  const Icon(
                    Icons.auto_awesome,
                    size: 16,
                    color: AppColors.primary,
                  ),
                  const SizedBox(width: 6),
                  const Text(
                    'AI 会话摘要',
                    style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
                  ),
                  if (conv.aiSummaryUpdatedAt != null) ...[
                    const SizedBox(width: 8),
                    Text(
                      '更新于 ${formatListTime(conv.aiSummaryUpdatedAt!)}',
                      style: const TextStyle(
                        fontSize: 11,
                        color: AppColors.textHint,
                      ),
                    ),
                  ],
                  const Spacer(),
                  IconButton(
                    icon: const Icon(Icons.edit_outlined, size: 16),
                    tooltip: '编辑摘要',
                    onPressed: onEdit,
                    padding: EdgeInsets.zero,
                    constraints: const BoxConstraints(),
                  ),
                  const SizedBox(width: 8),
                  Icon(
                    collapsed ? Icons.expand_more : Icons.expand_less,
                    size: 18,
                    color: AppColors.textHint,
                  ),
                ],
              ),
            ),
          ),
          if (!collapsed)
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 10),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  for (final e in ordered)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 4),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          SizedBox(
                            width: 40,
                            child: Text(
                              e.key,
                              style: const TextStyle(
                                fontSize: 13,
                                color: AppColors.textHint,
                              ),
                            ),
                          ),
                          Expanded(
                            child: Text(
                              e.value,
                              style: const TextStyle(fontSize: 13),
                            ),
                          ),
                        ],
                      ),
                    ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}

/// 转人工摘要卡片：原问题 / AI 答案 / 原因 / 技能组。
class _HandoffCard extends StatelessWidget {
  const _HandoffCard({required this.conv});

  final Conversation conv;

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.fromLTRB(16, 12, 16, 0),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppColors.cardBg,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Row(
            children: [
              Icon(
                Icons.assignment_outlined,
                size: 16,
                color: AppColors.primary,
              ),
              SizedBox(width: 6),
              Text(
                '转人工摘要',
                style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
              ),
            ],
          ),
          const SizedBox(height: 8),
          if (conv.handoffQuestion.isNotEmpty)
            _HandoffRow(label: '原问题', value: conv.handoffQuestion),
          if (conv.handoffAiAnswer.isNotEmpty)
            _HandoffRow(label: 'AI 答案', value: conv.handoffAiAnswer),
          if (conv.handoffReason.isNotEmpty)
            _HandoffRow(label: '转接原因', value: conv.handoffReason),
          if (conv.handoffSummary != null) ...[
            if (conv.handoffSummary!.demand.isNotEmpty)
              _HandoffRow(label: '客户诉求', value: conv.handoffSummary!.demand),
            if (conv.handoffSummary!.attempted.isNotEmpty)
              _HandoffRow(label: '已尝试', value: conv.handoffSummary!.attempted),
            if (conv.handoffSummary!.emotionIntent.isNotEmpty)
              _HandoffRow(
                label: '情绪意图',
                value: conv.handoffSummary!.emotionIntent,
              ),
            if (conv.handoffSummary!.keyInfo.isNotEmpty)
              _HandoffRow(label: '关键信息', value: conv.handoffSummary!.keyInfo),
            if (conv.handoffSummary!.todo.isNotEmpty)
              _HandoffRow(label: '待办', value: conv.handoffSummary!.todo),
            if (conv.handoffSummaryConfirmedBy.isNotEmpty)
              _HandoffRow(
                label: '确认',
                value:
                    '${conv.handoffSummaryConfirmedBy}'
                    '${conv.handoffSummarySource.isNotEmpty ? '（${conv.handoffSummarySource}）' : ''}',
              ),
          ],
          if (conv.routingGroup.isNotEmpty)
            _HandoffRow(label: '技能组', value: conv.routingGroup),
          if (conv.handoffAt != null)
            _HandoffRow(label: '转接时间', value: formatDayLabel(conv.handoffAt!)),
        ],
      ),
    );
  }
}

class _HandoffRow extends StatelessWidget {
  const _HandoffRow({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 4),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 64,
            child: Text(
              label,
              style: const TextStyle(fontSize: 13, color: AppColors.textHint),
            ),
          ),
          Expanded(child: Text(value, style: const TextStyle(fontSize: 13))),
        ],
      ),
    );
  }
}

/// 待接手交接卡片：转接人 / 目标 / 原因 / 摘要 / 待办 + 接手/拒绝；
/// 发起人本人或管理员另有「撤回转接」（v4.9.5）。
class _TransferCard extends StatelessWidget {
  const _TransferCard({
    required this.transfer,
    required this.customerTags,
    required this.state,
  });

  final Transfer transfer;
  final String customerTags;
  final ConversationState state;

  /// 拒绝转接：先问拒绝原因（必填），再调 rejectTransfer。
  Future<void> _reject(BuildContext context) async {
    final controller = TextEditingController();
    final reason = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('拒绝转接'),
        content: TextField(
          controller: controller,
          maxLength: 200,
          decoration: const InputDecoration(
            labelText: '拒绝原因（必填）',
            hintText: '拒绝后会话自动回落原客服',
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('取消'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.of(ctx).pop(controller.text.trim()),
            child: const Text('确认拒绝'),
          ),
        ],
      ),
    );
    if (reason == null || reason.isEmpty || !context.mounted) return;
    try {
      await state.rejectTransfer(transfer.id, reason);
      if (context.mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(const SnackBar(content: Text('已拒绝转接，会话回落原客服')));
      }
    } on ApiException catch (e) {
      if (context.mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(e.message)));
      }
    }
  }

  /// 撤回转接（v4.9.5）：仅发起人本人或管理员；原因选填。
  Future<void> _cancel(BuildContext context) async {
    final controller = TextEditingController();
    final reason = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('撤回转接'),
        content: TextField(
          controller: controller,
          maxLength: 200,
          decoration: const InputDecoration(
            labelText: '撤回原因（可选）',
            hintText: '转错人、对方请假或长期不接手时撤回；会话回落你继续处理或等待队列',
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('取消'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.of(ctx).pop(controller.text.trim()),
            child: const Text('确认撤回'),
          ),
        ],
      ),
    );
    if (reason == null || !context.mounted) return;
    try {
      final fallback = await state.cancelTransfer(transfer.id, reason);
      if (context.mounted) {
        final text = switch (fallback) {
          'agent' => '转接已撤回，会话回落发起人继续处理',
          'kept' => '转接已撤回，会话已由他人接待',
          _ => '转接已撤回，会话回等待队列',
        };
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(text)));
      }
    } on ApiException catch (e) {
      if (context.mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(e.message)));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final target = [
      if (transfer.toGroup.isNotEmpty) '技能组 ${transfer.toGroup}',
      if (transfer.toAgent.isNotEmpty) transfer.toAgent,
    ].join(' · ');
    return Container(
      margin: const EdgeInsets.fromLTRB(16, 12, 16, 0),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppColors.warningBg,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: AppColors.warning.withValues(alpha: 0.5)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Icon(
                Icons.swap_horiz,
                size: 16,
                color: AppColors.warningText,
              ),
              const SizedBox(width: 6),
              const Text(
                '待接手交接',
                style: TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                  color: AppColors.warningText,
                ),
              ),
              const Spacer(),
              StatusChip(kind: StatusKind.pending, label: '待接手'),
            ],
          ),
          const SizedBox(height: 8),
          _HandoffRow(
            label: '转接人',
            value: transfer.fromAgent.isEmpty ? '—' : transfer.fromAgent,
          ),
          _HandoffRow(label: '目标', value: target.isEmpty ? '公共池' : target),
          _HandoffRow(label: '原因', value: transfer.reason),
          _HandoffRow(label: '摘要', value: transfer.summary),
          if (transfer.todo.isNotEmpty)
            _HandoffRow(label: '待办', value: transfer.todo),
          if (customerTags.isNotEmpty)
            _HandoffRow(label: '客户标签', value: customerTags),
          const SizedBox(height: 8),
          Row(
            mainAxisAlignment: MainAxisAlignment.end,
            children: [
              if (state.isAdmin ||
                  (transfer.fromAgent.isNotEmpty &&
                      transfer.fromAgent == state.myAgentName)) ...[
                OutlinedButton(
                  onPressed: () => _cancel(context),
                  child: const Text('撤回转接'),
                ),
                const SizedBox(width: 8),
              ],
              OutlinedButton(
                onPressed: () => _reject(context),
                child: const Text('拒绝'),
              ),
              const SizedBox(width: 8),
              ElevatedButton(
                onPressed: () async {
                  try {
                    await state.acceptTransfer(transfer.id);
                    if (context.mounted) {
                      ScaffoldMessenger.of(
                        context,
                      ).showSnackBar(const SnackBar(content: Text('已接手该会话')));
                    }
                  } on ApiException catch (e) {
                    if (context.mounted) {
                      ScaffoldMessenger.of(
                        context,
                      ).showSnackBar(SnackBar(content: Text(e.message)));
                    }
                  }
                },
                child: const Text('接手'),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
