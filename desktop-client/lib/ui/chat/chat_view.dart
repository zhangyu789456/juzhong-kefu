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
import 'chat_format.dart';
import 'composer.dart';
import 'message_bubble.dart';
import 'ticket_dialog.dart';
import 'transfer_dialog.dart';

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

  /// 撤回：服务端无删除消息接口（API.md 缺口 G7），已发送的消息
  /// 无法撤回，如实提示；仅本地待发送消息可撤回（见 _recallPending）。
  void _recallLatest() {
    Message? latest;
    for (final m in _state.visibleMessages.reversed) {
      if (m.sender == 'agent') {
        latest = m;
        break;
      }
    }
    if (latest == null) {
      _snack('暂无可撤回的已发送消息');
      return;
    }
    _snack(
      '服务端暂不支持撤回已发送的消息（无删除消息接口）；'
      '仅发送失败的本地消息可撤回',
    );
  }

  /// 撤回一条本地待发送消息（尚未落库）。
  void _recallPending(PendingMessage p) {
    if (_state.removePending(p.localId)) {
      _snack('已撤回本地待发送消息');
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
                onRecall: (_) => _recallLatest(),
                onRecallPending: _recallPending,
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
                if (wide) ..._wideActions(snoozed) else _narrowMenu(snoozed),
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
  List<Widget> _wideActions(bool snoozed) {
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
        onSelected: _onMoreSelected,
        itemBuilder: (ctx) => _moreItems(),
        child: const _HeaderButton(icon: Icons.more_horiz, label: '更多'),
      ),
    ];
  }

  /// 窄屏操作菜单：全部操作收进一个菜单。
  Widget _narrowMenu(bool snoozed) {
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
        } else if (value.startsWith('priority:') || value == 'end') {
          _onMoreSelected(value);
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
      const PopupMenuItem<String>(value: 'end', child: Text('结束会话')),
    ];
  }

  void _onMoreSelected(String value) {
    if (value.startsWith('priority:')) {
      onPriority(value.substring('priority:'.length));
    } else if (value == 'end') {
      onEnd();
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
  });

  final ConversationState state;
  final ScrollController scrollController;
  final void Function(Message) onRetryServer;
  final void Function(PendingMessage) onRetryPending;
  final void Function(Message) onQuote;
  final void Function(Message) onRecall;
  final void Function(PendingMessage) onRecallPending;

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
      chronological.add(_bubbleFor(m));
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
          if (conv.handoffQuestion.isNotEmpty || conv.handoffReason.isNotEmpty)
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

  Widget _bubbleFor(Message m) {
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
      showReceipt: state.showReceipts,
      onRetry: m.isFailed ? () => onRetryServer(m) : null,
      onQuote: () => onQuote(m),
      onRecall: isMine ? () => onRecall(m) : null,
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

/// 待接手交接卡片：转接人 / 目标 / 原因 / 摘要 / 待办 + 接手/拒绝。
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
