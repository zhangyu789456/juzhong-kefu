/// 工单页（API.md §3.10）。
///
/// - listTickets 无服务端筛选/分页（缺口 G1）：搜索、状态/优先级/
///   SLA 筛选、演示开关、分页全部本地做（见 lib/state/tickets_state.dart）；
///   服务端上限 300 条，触及上限时如实提示，不假装全量。
/// - 新建/编辑 saveTicket：状态单向流转 待处理→处理中→已解决→已关闭，
///   编辑时只提供当前状态与下一步状态，服务端再校验一次，不可回退。
/// - 认领 claimTicket：无人认领时可认领；已被他人认领时显示
///   “已被 XX 认领”，不提供认领按钮。
/// - 转交 transferTicket：只有负责人才可转交。
/// - 改状态 updateTicketStatus、备注 addTicketNote、删除 deleteTicket
///   （仅管理员，二次确认）。
/// - 详情时间线用工单自带的 events（create/claim/transfer/status/note）。
/// - SLA 胶囊：正常 / 临期（24 小时内到期）/ 逾期，附首次响应到期、
///   解决到期与首次响应时间。
/// - 待认领工单池：“只看待认领”筛选 + 顶部待认领计数。
/// - 关联对话：详情展示客户原话（getConversation 访客消息，最近 5 条）
///   与“打开对话”入口（由工作台注入 onOpenConversation 回调；未注入
///   时只显示会话编号，不伪造跳转）。对话入口“新建工单带对话上下文”
///   在工作台那边，工单新建时可填关联会话 id 接上。
/// - 主按钮（新建/认领/改为下一步/保存等）高度 48px（像素参考：
///   主按钮高 46–52px；主蓝用 DESIGN-SYSTEM 的 #2563eb）。
/// - 轮询 10 秒（API.md §4.1 工单固定档）。
library;

import 'package:flutter/material.dart';

import '../api/actions.dart';
import '../api/api_client.dart';
import '../api/polling.dart';
import '../models/models.dart';
import '../state/tickets_state.dart';
import '../theme/app_theme.dart';

String _fmtDateTime(DateTime? dt) {
  if (dt == null) return '—';
  final l = dt.toLocal();
  String two(int n) => n.toString().padLeft(2, '0');
  return '${l.year}-${two(l.month)}-${two(l.day)} ${two(l.hour)}:${two(l.minute)}';
}

Future<bool> _confirm(
  BuildContext context, {
  required String title,
  required String content,
  String confirmLabel = '确定',
  bool danger = false,
}) async {
  final ok = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: Text(title),
      content: Text(content),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(ctx).pop(false),
          child: const Text('取消'),
        ),
        ElevatedButton(
          onPressed: () => Navigator.of(ctx).pop(true),
          style: danger
              ? ElevatedButton.styleFrom(
                  backgroundColor: AppColors.danger,
                  foregroundColor: Colors.white,
                )
              : null,
          child: Text(confirmLabel),
        ),
      ],
    ),
  );
  return ok ?? false;
}

void _snack(BuildContext context, String message) {
  ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(message)));
}

/// 主按钮样式：像素参考主按钮高 46–52px，取 48px（DESIGN-SYSTEM
/// 的按钮默认 36px 只适用于次要按钮；ElevatedButton 均为主要操作）。
ButtonStyle _primaryButtonStyle() =>
    ElevatedButton.styleFrom(minimumSize: const Size(0, 48));

StatusKind _statusKind(String status) => switch (status) {
  '处理中' => StatusKind.inProgress,
  '已解决' => StatusKind.success,
  '已关闭' => StatusKind.failed,
  _ => StatusKind.pending,
};

StatusKind _priorityKind(String priority) => switch (priority) {
  '紧急' => StatusKind.failed,
  '高' => StatusKind.pending,
  _ => StatusKind.draft,
};

StatusKind _slaKind(String sla) => switch (sla) {
  'soon' => StatusKind.pending,
  'overdue' => StatusKind.failed,
  _ => StatusKind.success,
};

class TicketsPage extends StatefulWidget {
  const TicketsPage({
    super.key,
    required this.api,
    required this.agentName,
    required this.isAdmin,
    this.onOpenConversation,
    this.focusTicketId,
  });

  /// 服务端动作封装（由工作台注入）。
  final JuzhongApi api;

  /// 当前客服坐席名（认领/转交/改状态/备注时作为 agentName 上报）。
  final String agentName;

  /// 是否为管理员（仅管理员可删除工单）。
  final bool isAdmin;

  /// 打开对话入口：工单详情“打开对话”按钮的回调，由工作台注入
  /// （切到对应会话）；未注入时详情只显示会话编号，不伪造跳转。
  final ValueChanged<int>? onOpenConversation;

  /// 全文检索直达：进入页面后定位选中的工单 id（工作台注入）。
  final int? focusTicketId;

  @override
  State<TicketsPage> createState() => _TicketsPageState();
}

class _TicketsPageState extends State<TicketsPage> {
  late final TicketsState _state;
  late final PollingTimer _polling;
  late final TextEditingController _searchController;

  @override
  void initState() {
    super.initState();
    _state = TicketsState(api: widget.api, agentName: widget.agentName);
    _searchController = TextEditingController();
    _polling = PollingTimer(onTick: _state.refresh);
    _state.refresh().then((_) {
      final focusId = widget.focusTicketId;
      if (mounted && focusId != null) _state.focusTicket(focusId);
    });
    _polling.startTenSeconds();
  }

  @override
  void didUpdateWidget(TicketsPage oldWidget) {
    super.didUpdateWidget(oldWidget);
    final focusId = widget.focusTicketId;
    if (focusId != null && focusId != oldWidget.focusTicketId) {
      _state.focusTicket(focusId);
    }
  }

  @override
  void dispose() {
    _polling.dispose();
    _searchController.dispose();
    _state.dispose();
    super.dispose();
  }

  Future<void> _run(Future<void> Function() task, String okMessage) async {
    try {
      await task();
      if (!mounted) return;
      if (okMessage.isNotEmpty) _snack(context, okMessage);
    } on ApiException catch (e) {
      if (!mounted) return;
      _snack(context, e.message);
    } catch (e) {
      if (!mounted) return;
      _snack(context, '操作失败：$e');
    }
  }

  void _openEditor({Ticket? ticket}) {
    showDialog<void>(
      context: context,
      builder: (ctx) => _TicketEditorDialog(
        state: _state,
        ticket: ticket,
        onSaved: () => _snack(context, ticket == null ? '工单已创建' : '工单已保存'),
        onError: (msg) => _snack(context, msg),
      ),
    );
  }

  Future<void> _askTransfer(Ticket ticket) async {
    final controller = TextEditingController();
    final toAgent = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('转交工单'),
        content: TextField(
          controller: controller,
          decoration: const InputDecoration(
            labelText: '转交给（团队成员姓名）',
            hintText: '请输入接收客服的姓名',
          ),
          autofocus: true,
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('取消'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.of(ctx).pop(controller.text.trim()),
            style: _primaryButtonStyle(),
            child: const Text('转交'),
          ),
        ],
      ),
    );
    controller.dispose();
    if (toAgent == null || toAgent.isEmpty) return;
    await _run(() => _state.transfer(ticket, toAgent), '工单已转交给 $toAgent');
  }

  Future<void> _askNote(Ticket ticket) async {
    final controller = TextEditingController();
    final body = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('添加备注'),
        content: TextField(
          controller: controller,
          decoration: const InputDecoration(
            labelText: '备注内容',
            hintText: '备注将记入工单时间线',
          ),
          maxLines: 4,
          maxLength: 1000,
          autofocus: true,
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('取消'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.of(ctx).pop(controller.text.trim()),
            style: _primaryButtonStyle(),
            child: const Text('添加'),
          ),
        ],
      ),
    );
    controller.dispose();
    if (body == null || body.isEmpty) return;
    await _run(() => _state.addNote(ticket, body), '备注已添加');
  }

  Future<void> _askDelete(Ticket ticket) async {
    final ok = await _confirm(
      context,
      title: '删除工单',
      content: '确定删除工单「${ticket.title}」吗？删除后不可恢复。',
      confirmLabel: '删除',
      danger: true,
    );
    if (!ok) return;
    await _run(() => _state.delete(ticket), '工单已删除');
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: _state,
      builder: (context, _) {
        final selected = _state.selected;
        return Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              _buildHeader(),
              const SizedBox(height: 16),
              _buildFilters(),
              if (_state.error != null) ...[
                const SizedBox(height: 12),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 10,
                  ),
                  decoration: BoxDecoration(
                    color: AppColors.dangerBg,
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: AppColors.danger),
                  ),
                  child: Row(
                    children: [
                      const Icon(
                        Icons.error_outline,
                        size: 16,
                        color: AppColors.danger,
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          _state.error!,
                          style: const TextStyle(
                            fontSize: 14,
                            color: AppColors.danger,
                          ),
                        ),
                      ),
                      TextButton(
                        onPressed: _state.refresh,
                        child: const Text('重试'),
                      ),
                    ],
                  ),
                ),
              ],
              const SizedBox(height: 16),
              Expanded(
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    SizedBox(width: 460, child: _buildList()),
                    const SizedBox(width: 16),
                    Expanded(
                      child: selected == null
                          ? _buildEmptyDetail()
                          : _TicketDetail(
                              api: widget.api,
                              ticket: selected,
                              agentName: widget.agentName,
                              isAdmin: widget.isAdmin,
                              onOpenConversation: widget.onOpenConversation,
                              onClaim: () =>
                                  _run(() => _state.claim(selected), '已认领该工单'),
                              onTransfer: () => _askTransfer(selected),
                              onAdvance: () {
                                final next = nextTicketStatus(selected.status);
                                if (next == null) return;
                                _run(
                                  () => _state.updateStatus(selected, next),
                                  '工单状态已改为$next',
                                );
                              },
                              onEdit: () => _openEditor(ticket: selected),
                              onNote: () => _askNote(selected),
                              onDelete: () => _askDelete(selected),
                            ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        );
      },
    );
  }

  Widget _buildHeader() {
    return Row(
      children: [
        const Text(
          '工单',
          style: TextStyle(fontSize: 20, fontWeight: FontWeight.w600),
        ),
        const SizedBox(width: 12),
        Text(
          '共 ${_state.filtered.length} 条'
          ' · 待认领 ${_state.unclaimedCount} 单'
          '${_state.hitServerLimit ? '（服务端上限 300 条，仅显示前 300 条）' : ''}',
          style: const TextStyle(fontSize: 12, color: AppColors.textHint),
        ),
        const Spacer(),
        OutlinedButton.icon(
          onPressed: _state.refresh,
          icon: const Icon(Icons.refresh, size: 16),
          label: const Text('刷新'),
        ),
        const SizedBox(width: 8),
        ElevatedButton.icon(
          onPressed: () => _openEditor(),
          style: _primaryButtonStyle(),
          icon: const Icon(Icons.add, size: 16),
          label: const Text('新建工单'),
        ),
      ],
    );
  }

  Widget _buildFilters() {
    final f = _state.filters;
    return Wrap(
      spacing: 12,
      runSpacing: 12,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: [
        SizedBox(
          width: 240,
          child: TextField(
            controller: _searchController,
            decoration: const InputDecoration(
              hintText: '搜索标题 / 描述 / 联系方式 / 负责人',
              prefixIcon: Icon(Icons.search, size: 18),
            ),
            onChanged: (v) => _state.setFilters(f.copyWith(query: v)),
          ),
        ),
        _FilterDropdown(
          label: '状态',
          value: f.status,
          items: const ['全部', ...ticketStatusOrder],
          onChanged: (v) => _state.setFilters(f.copyWith(status: v)),
        ),
        _FilterDropdown(
          label: '优先级',
          value: f.priority,
          items: const ['全部', ...ticketPriorities],
          onChanged: (v) => _state.setFilters(f.copyWith(priority: v)),
        ),
        _FilterDropdown(
          label: 'SLA',
          value: f.sla,
          items: const ['全部', 'normal', 'soon', 'overdue'],
          itemLabel: (v) => switch (v) {
            '全部' => '全部',
            'soon' => '临期',
            'overdue' => '逾期',
            _ => '正常',
          },
          onChanged: (v) => _state.setFilters(f.copyWith(sla: v)),
        ),
        Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Checkbox(
              value: f.onlyMine,
              onChanged: (v) =>
                  _state.setFilters(f.copyWith(onlyMine: v ?? false)),
            ),
            const Text('只看我负责', style: TextStyle(fontSize: 14)),
          ],
        ),
        Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Checkbox(
              value: f.showDemo,
              onChanged: (v) =>
                  _state.setFilters(f.copyWith(showDemo: v ?? false)),
            ),
            const Text('显示演示工单', style: TextStyle(fontSize: 14)),
            const SizedBox(width: 4),
            const Tooltip(
              message: '演示工单默认隐藏；勾选后显示（isDemo 标记）。',
              child: Icon(
                Icons.info_outline,
                size: 16,
                color: AppColors.textHint,
              ),
            ),
          ],
        ),
        Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Checkbox(
              value: f.onlyUnclaimed,
              onChanged: (v) =>
                  _state.setFilters(f.copyWith(onlyUnclaimed: v ?? false)),
            ),
            const Text('只看待认领', style: TextStyle(fontSize: 14)),
            const SizedBox(width: 4),
            const Tooltip(
              message: '待认领工单池：只显示负责人为空的工单。',
              child: Icon(
                Icons.info_outline,
                size: 16,
                color: AppColors.textHint,
              ),
            ),
          ],
        ),
      ],
    );
  }

  Widget _buildList() {
    if (_state.loading && _state.totalCount == 0) {
      return const Card(child: Center(child: CircularProgressIndicator()));
    }
    final items = _state.pageItems;
    if (items.isEmpty) {
      return Card(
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
                '暂无符合条件的工单',
                style: TextStyle(fontSize: 14, color: AppColors.textSecondary),
              ),
            ],
          ),
        ),
      );
    }
    return Card(
      child: Column(
        children: [
          Expanded(
            child: ListView.separated(
              itemCount: items.length,
              separatorBuilder: (_, _) =>
                  const Divider(height: 1, indent: 16, endIndent: 16),
              itemBuilder: (context, i) {
                final t = items[i];
                final selected = _state.selectedId == t.id;
                return InkWell(
                  onTap: () => _state.select(t.id),
                  child: Container(
                    color: selected ? AppColors.primaryLightBg : null,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 16,
                      vertical: 12,
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Expanded(
                              child: Text(
                                t.title,
                                style: const TextStyle(
                                  fontSize: 14,
                                  fontWeight: FontWeight.w500,
                                ),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                            if (t.isDemo)
                              const Padding(
                                padding: EdgeInsets.only(right: 6),
                                child: StatusChip(
                                  kind: StatusKind.draft,
                                  label: '演示',
                                ),
                              ),
                            StatusChip(
                              kind: _statusKind(t.status),
                              label: t.status,
                            ),
                          ],
                        ),
                        const SizedBox(height: 8),
                        Row(
                          children: [
                            StatusChip(
                              kind: _priorityKind(t.priority),
                              label: t.priority,
                            ),
                            const SizedBox(width: 6),
                            StatusChip(
                              kind: _slaKind(t.sla),
                              label: 'SLA ${slaLabel(t.sla)}',
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Text(
                                t.owner.isEmpty ? '未认领' : '负责人：${t.owner}',
                                style: const TextStyle(
                                  fontSize: 12,
                                  color: AppColors.textHint,
                                ),
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                            Text(
                              _fmtDateTime(t.updatedAt),
                              style: const TextStyle(
                                fontSize: 12,
                                color: AppColors.textHint,
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                );
              },
            ),
          ),
          const Divider(height: 1),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                IconButton(
                  icon: const Icon(Icons.chevron_left, size: 20),
                  onPressed: _state.page > 1
                      ? () => _state.setPage(_state.page - 1)
                      : null,
                  tooltip: '上一页',
                ),
                Text(
                  '第 ${_state.page} / ${_state.pageCount} 页',
                  style: const TextStyle(
                    fontSize: 12,
                    color: AppColors.textSecondary,
                  ),
                ),
                IconButton(
                  icon: const Icon(Icons.chevron_right, size: 20),
                  onPressed: _state.page < _state.pageCount
                      ? () => _state.setPage(_state.page + 1)
                      : null,
                  tooltip: '下一页',
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildEmptyDetail() {
    return const Card(
      child: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(
              Icons.confirmation_number_outlined,
              size: 48,
              color: AppColors.disabled,
            ),
            SizedBox(height: 12),
            Text(
              '从左侧选择一个工单查看详情',
              style: TextStyle(fontSize: 14, color: AppColors.textSecondary),
            ),
          ],
        ),
      ),
    );
  }
}

class _FilterDropdown extends StatelessWidget {
  const _FilterDropdown({
    required this.label,
    required this.value,
    required this.items,
    required this.onChanged,
    this.itemLabel,
  });

  final String label;
  final String value;
  final List<String> items;
  final ValueChanged<String> onChanged;
  final String Function(String)? itemLabel;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: 132,
      child: DropdownButtonFormField<String>(
        key: ValueKey(value),
        initialValue: value,
        decoration: InputDecoration(labelText: label),
        items: items
            .map(
              (v) => DropdownMenuItem(
                value: v,
                child: Text(itemLabel?.call(v) ?? v),
              ),
            )
            .toList(),
        onChanged: (v) {
          if (v != null) onChanged(v);
        },
      ),
    );
  }
}

/// 工单详情：基本信息 + SLA + 操作（置顶）+ 客户原话 + 处理记录时间线。
///
/// 操作按钮放在标题下方、详情上方，保证在小窗口里无需滚动即可看到；
/// 被他人认领时仍保留“改为下一步 / 编辑 / 备注”（改状态与备注不限制
/// 负责人），只隐藏认领（已有人认领）与转交（仅负责人）。
/// 关联会话时拉取 getConversation 展示客户原话（访客消息，最近 5 条）
/// 与“打开对话”入口（回调由工作台注入；未注入时只显示会话编号）。
class _TicketDetail extends StatefulWidget {
  const _TicketDetail({
    required this.api,
    required this.ticket,
    required this.agentName,
    required this.isAdmin,
    required this.onClaim,
    required this.onTransfer,
    required this.onAdvance,
    required this.onEdit,
    required this.onNote,
    required this.onDelete,
    this.onOpenConversation,
  });

  final JuzhongApi api;
  final Ticket ticket;
  final String agentName;
  final bool isAdmin;
  final VoidCallback onClaim;
  final VoidCallback onTransfer;
  final VoidCallback onAdvance;
  final VoidCallback onEdit;
  final VoidCallback onNote;
  final VoidCallback onDelete;
  final ValueChanged<int>? onOpenConversation;

  @override
  State<_TicketDetail> createState() => _TicketDetailState();
}

class _TicketDetailState extends State<_TicketDetail> {
  /// 最近一次加载客户原话的会话 id（避免重复拉取）。
  int? _loadedFor;
  bool _convLoading = false;
  String? _convError;
  List<Message> _visitorMessages = const [];

  @override
  void initState() {
    super.initState();
    _maybeLoadContext();
  }

  @override
  void didUpdateWidget(covariant _TicketDetail oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.ticket.id != widget.ticket.id ||
        oldWidget.ticket.conversationId != widget.ticket.conversationId) {
      _maybeLoadContext();
    }
  }

  Future<void> _maybeLoadContext() async {
    final convId = widget.ticket.conversationId;
    if (convId == null) {
      _loadedFor = null;
      _convLoading = false;
      _convError = null;
      _visitorMessages = const [];
      return;
    }
    if (_loadedFor == convId) return;
    setState(() {
      _loadedFor = convId;
      _convLoading = true;
      _convError = null;
      _visitorMessages = const [];
    });
    try {
      final detail = await widget.api.getConversation(id: convId);
      if (!mounted || _loadedFor != convId) return;
      final visitors = detail.messages
          .where((m) => m.sender == 'visitor')
          .toList();
      setState(() {
        _convLoading = false;
        _convError = detail.conversation == null ? '该对话不存在或已被删除' : null;
        _visitorMessages = visitors.length > 5
            ? visitors.sublist(visitors.length - 5)
            : visitors;
      });
    } on ApiException catch (e) {
      if (!mounted || _loadedFor != convId) return;
      setState(() {
        _convLoading = false;
        _convError = e.message;
      });
    } catch (e) {
      if (!mounted || _loadedFor != convId) return;
      setState(() {
        _convLoading = false;
        _convError = '加载对话失败：$e';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.ticket;
    final next = nextTicketStatus(t.status);
    final claimedByOther = t.owner.isNotEmpty && t.owner != widget.agentName;
    final mine = t.owner == widget.agentName;
    return Card(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Text(
                    t.title,
                    style: const TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
                StatusChip(kind: _statusKind(t.status), label: t.status),
              ],
            ),
            const SizedBox(height: 12),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                StatusChip(
                  kind: _priorityKind(t.priority),
                  label: '优先级：${t.priority}',
                ),
                StatusChip(
                  kind: _slaKind(t.sla),
                  label: 'SLA：${slaLabel(t.sla)}',
                ),
                if (t.isDemo)
                  const StatusChip(kind: StatusKind.draft, label: '演示工单'),
              ],
            ),
            if (claimedByOther) ...[
              const SizedBox(height: 12),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.symmetric(
                  horizontal: 12,
                  vertical: 10,
                ),
                decoration: BoxDecoration(
                  color: AppColors.warningBg,
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: AppColors.warning),
                ),
                child: Text(
                  '已被 ${t.owner} 认领',
                  style: const TextStyle(
                    fontSize: 14,
                    color: AppColors.warningText,
                  ),
                ),
              ),
            ],
            const SizedBox(height: 12),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                if (t.owner.isEmpty)
                  ElevatedButton.icon(
                    onPressed: widget.onClaim,
                    style: _primaryButtonStyle(),
                    icon: const Icon(Icons.person_add_outlined, size: 16),
                    label: const Text('认领'),
                  ),
                if (mine)
                  OutlinedButton.icon(
                    onPressed: widget.onTransfer,
                    icon: const Icon(Icons.swap_horiz, size: 16),
                    label: const Text('转交'),
                  ),
                if (next != null)
                  ElevatedButton.icon(
                    onPressed: widget.onAdvance,
                    style: _primaryButtonStyle(),
                    icon: const Icon(Icons.arrow_forward, size: 16),
                    label: Text('改为$next'),
                  ),
                OutlinedButton.icon(
                  onPressed: widget.onEdit,
                  icon: const Icon(Icons.edit_outlined, size: 16),
                  label: const Text('编辑'),
                ),
                OutlinedButton.icon(
                  onPressed: widget.onNote,
                  icon: const Icon(Icons.note_add_outlined, size: 16),
                  label: const Text('备注'),
                ),
                if (widget.isAdmin)
                  OutlinedButton.icon(
                    onPressed: widget.onDelete,
                    icon: const Icon(Icons.delete_outline, size: 16),
                    label: const Text('删除'),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: AppColors.danger,
                      side: const BorderSide(color: AppColors.danger),
                    ),
                  ),
              ],
            ),
            if (mine) ...[
              const SizedBox(height: 8),
              const Text(
                '你是负责人，可转交该工单。',
                style: TextStyle(fontSize: 12, color: AppColors.textHint),
              ),
            ],
            const SizedBox(height: 16),
            _DetailRow(
              label: '联系方式',
              value: t.contact.isEmpty ? '—' : t.contact,
            ),
            _DetailRow(
              label: '关联会话',
              value: t.conversationId == null ? '—' : '#${t.conversationId}',
            ),
            _DetailRow(label: '负责人', value: t.owner.isEmpty ? '未认领' : t.owner),
            _DetailRow(label: '创建时间', value: _fmtDateTime(t.createdAt)),
            _DetailRow(label: '更新时间', value: _fmtDateTime(t.updatedAt)),
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: AppColors.pageBg,
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: AppColors.border),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'SLA 时限',
                    style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
                  ),
                  const SizedBox(height: 8),
                  _DetailRow(
                    label: '首次响应到期',
                    value: _fmtDateTime(t.slaFirstResponseDueAt),
                  ),
                  _DetailRow(
                    label: '解决到期',
                    value: _fmtDateTime(t.slaResolveDueAt),
                  ),
                  _DetailRow(
                    label: '首次响应时间',
                    value: _fmtDateTime(t.slaFirstResponseAt),
                  ),
                  const Text(
                    '临期指 24 小时内到期；时限按优先级与设置中的 SLA 配置计算。',
                    style: TextStyle(fontSize: 12, color: AppColors.textHint),
                  ),
                ],
              ),
            ),
            if (t.description.isNotEmpty) ...[
              const SizedBox(height: 12),
              const Text(
                '描述',
                style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
              ),
              const SizedBox(height: 4),
              Text(t.description, style: const TextStyle(fontSize: 14)),
            ],
            if (t.conversationId != null) ...[
              const SizedBox(height: 20),
              Row(
                children: [
                  const Expanded(
                    child: Text(
                      '客户原话（关联会话）',
                      style: TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                  if (widget.onOpenConversation != null)
                    OutlinedButton.icon(
                      onPressed: () =>
                          widget.onOpenConversation!(t.conversationId!),
                      icon: const Icon(Icons.open_in_new, size: 16),
                      label: const Text('打开对话'),
                    ),
                ],
              ),
              const SizedBox(height: 8),
              if (_convLoading)
                const Row(
                  children: [
                    SizedBox(
                      width: 16,
                      height: 16,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    ),
                    SizedBox(width: 8),
                    Text(
                      '正在加载对话…',
                      style: TextStyle(fontSize: 14, color: AppColors.textHint),
                    ),
                  ],
                )
              else if (_convError != null)
                Text(
                  _convError!,
                  style: const TextStyle(fontSize: 14, color: AppColors.danger),
                )
              else if (_visitorMessages.isEmpty)
                const Text(
                  '该对话暂无访客消息',
                  style: TextStyle(fontSize: 14, color: AppColors.textHint),
                )
              else
                for (final m in _visitorMessages)
                  Container(
                    width: double.infinity,
                    margin: const EdgeInsets.only(bottom: 8),
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: AppColors.pageBg,
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(color: AppColors.border),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          m.body.isEmpty ? '—' : m.body,
                          style: const TextStyle(fontSize: 14),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          _fmtDateTime(m.createdAt),
                          style: const TextStyle(
                            fontSize: 12,
                            color: AppColors.textHint,
                          ),
                        ),
                      ],
                    ),
                  ),
            ],
            const SizedBox(height: 20),
            const Text(
              '处理记录',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 8),
            if (t.events.isEmpty)
              const Text(
                '暂无处理记录',
                style: TextStyle(fontSize: 14, color: AppColors.textHint),
              )
            else
              for (final e in t.events)
                _TimelineRow(
                  type: e.type,
                  operator: e.operator,
                  detail: e.detail,
                  at: e.createdAt,
                ),
          ],
        ),
      ),
    );
  }
}

class _DetailRow extends StatelessWidget {
  const _DetailRow({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 96,
            child: Text(
              label,
              style: const TextStyle(
                fontSize: 14,
                color: AppColors.textSecondary,
              ),
            ),
          ),
          Expanded(child: Text(value, style: const TextStyle(fontSize: 14))),
        ],
      ),
    );
  }
}

String _eventLabel(String type) => switch (type) {
  'create' => '创建',
  'claim' => '认领',
  'transfer' => '转交',
  'status' => '状态变更',
  'note' => '备注',
  _ => type,
};

class _TimelineRow extends StatelessWidget {
  const _TimelineRow({
    required this.type,
    required this.operator,
    required this.detail,
    required this.at,
  });

  final String type;
  final String operator;
  final String detail;
  final DateTime? at;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 8),
      decoration: const BoxDecoration(
        border: Border(bottom: BorderSide(color: AppColors.border)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          StatusChip(
            kind: type == 'note' ? StatusKind.draft : StatusKind.inProgress,
            label: _eventLabel(type),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  detail.isEmpty ? '—' : detail,
                  style: const TextStyle(fontSize: 14),
                ),
                const SizedBox(height: 2),
                Text(
                  '${operator.isEmpty ? '系统' : operator} · ${_fmtDateTime(at)}',
                  style: const TextStyle(
                    fontSize: 12,
                    color: AppColors.textHint,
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

/// 新建 / 编辑工单弹窗。
class _TicketEditorDialog extends StatefulWidget {
  const _TicketEditorDialog({
    required this.state,
    required this.ticket,
    required this.onSaved,
    required this.onError,
  });

  final TicketsState state;
  final Ticket? ticket;
  final VoidCallback onSaved;
  final ValueChanged<String> onError;

  @override
  State<_TicketEditorDialog> createState() => _TicketEditorDialogState();
}

class _TicketEditorDialogState extends State<_TicketEditorDialog> {
  late final TextEditingController _title;
  late final TextEditingController _description;
  late final TextEditingController _contact;
  late final TextEditingController _conversationId;
  late String _priority;
  late String _status;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    final t = widget.ticket;
    _title = TextEditingController(text: t?.title ?? '');
    _description = TextEditingController(text: t?.description ?? '');
    _contact = TextEditingController(text: t?.contact ?? '');
    _conversationId = TextEditingController(
      text: t?.conversationId?.toString() ?? '',
    );
    _priority = t?.priority ?? '普通';
    _status = t?.status ?? '待处理';
  }

  @override
  void dispose() {
    _title.dispose();
    _description.dispose();
    _contact.dispose();
    _conversationId.dispose();
    super.dispose();
  }

  /// 编辑时状态只允许“当前”与“下一步”（单向流转，不可回退）。
  List<String> get _statusOptions {
    final t = widget.ticket;
    if (t == null) return ['待处理'];
    final next = nextTicketStatus(t.status);
    return next == null ? [t.status] : [t.status, next];
  }

  Future<void> _save() async {
    final title = _title.text.trim();
    if (title.isEmpty) {
      widget.onError('标题不能为空');
      return;
    }
    int? conversationId;
    final convText = _conversationId.text.trim();
    if (convText.isNotEmpty) {
      conversationId = int.tryParse(convText);
      if (conversationId == null) {
        widget.onError('关联会话请填写数字 id');
        return;
      }
    }
    setState(() => _saving = true);
    try {
      await widget.state.save(
        id: widget.ticket?.id,
        title: title,
        description: _description.text.trim(),
        contact: _contact.text.trim(),
        priority: _priority,
        status: _status,
        conversationId: conversationId,
        clearConversationId: widget.ticket != null && convText.isEmpty,
      );
      if (!mounted) return;
      Navigator.of(context).pop();
      widget.onSaved();
    } on ApiException catch (e) {
      if (!mounted) return;
      widget.onError(e.message);
    } catch (e) {
      if (!mounted) return;
      widget.onError('保存失败：$e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isNew = widget.ticket == null;
    return AlertDialog(
      title: Text(isNew ? '新建工单' : '编辑工单'),
      content: SizedBox(
        width: 480,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: _title,
                decoration: const InputDecoration(labelText: '标题 *'),
                maxLength: 200,
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _description,
                decoration: const InputDecoration(labelText: '描述'),
                maxLines: 4,
                maxLength: 3000,
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _contact,
                decoration: const InputDecoration(labelText: '联系方式'),
                maxLength: 80,
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  Expanded(
                    child: DropdownButtonFormField<String>(
                      key: ValueKey(_priority),
                      initialValue: _priority,
                      decoration: const InputDecoration(labelText: '优先级'),
                      items: ticketPriorities
                          .map(
                            (p) => DropdownMenuItem(value: p, child: Text(p)),
                          )
                          .toList(),
                      onChanged: (v) {
                        if (v != null) setState(() => _priority = v);
                      },
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: DropdownButtonFormField<String>(
                      key: ValueKey(_status),
                      initialValue: _status,
                      decoration: const InputDecoration(labelText: '状态'),
                      items: _statusOptions
                          .map(
                            (s) => DropdownMenuItem(value: s, child: Text(s)),
                          )
                          .toList(),
                      onChanged: (v) {
                        if (v != null) setState(() => _status = v);
                      },
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _conversationId,
                decoration: const InputDecoration(
                  labelText: '关联会话 id（可选）',
                  hintText: '留空表示不关联；编辑时清空表示解除关联',
                ),
                keyboardType: TextInputType.number,
              ),
              if (!isNew)
                const Padding(
                  padding: EdgeInsets.only(top: 8),
                  child: Text(
                    '状态只能单向流转（待处理→处理中→已解决→已关闭），不可回退；服务端会再次校验。',
                    style: TextStyle(fontSize: 12, color: AppColors.textHint),
                  ),
                ),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: _saving ? null : () => Navigator.of(context).pop(),
          child: const Text('取消'),
        ),
        ElevatedButton(
          onPressed: _saving ? null : _save,
          style: _primaryButtonStyle(),
          child: _saving
              ? const SizedBox(
                  width: 16,
                  height: 16,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : const Text('保存'),
        ),
      ],
    );
  }
}
