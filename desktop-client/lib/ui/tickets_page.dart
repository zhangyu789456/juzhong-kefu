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
/// - 工单自定义字段（v4.7.1）：顶部「工单字段」管理定义
///   （管理员维护、全员可读），新建/编辑表单按定义填写，
///   列表胶囊与详情展示填写值，搜索认字段名与值。
/// - 未接来电回拨待办（v4.8.5）：顶部「未接来电」入口
///   带待回拨计数，清单内标记已回拨/无需回拨。
/// - 轮询 10 秒（API.md §4.1 工单固定档）。
library;

import 'package:flutter/material.dart';

import '../api/actions.dart';
import '../api/api_client.dart';
import '../api/polling.dart';
import '../models/models.dart';
import '../state/tickets_state.dart';
import '../theme/app_theme.dart';
import 'export_import.dart';
import 'ticket_advanced.dart';
import 'ticket_collab.dart';
import 'ticket_fields_callbacks.dart';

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

/// 顶部菜单按钮外观（与 OutlinedButton 同高，避免 Wrap 换行
/// 挤压列表可视区）。
class _HeaderChip extends StatelessWidget {
  const _HeaderChip({required this.icon, required this.label});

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
          Icon(icon, size: 16),
          const SizedBox(width: 6),
          Text(label, style: const TextStyle(fontSize: 14)),
        ],
      ),
    );
  }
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

  /// 未接来电待回拨数（v4.8.5，顶部入口角标；加载失败
  /// 保持 null 不显示假数）。
  int? _missedPending;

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
    _loadMissedPending();
  }

  Future<void> _loadMissedPending() async {
    try {
      final r = await widget.api.listMissedCallCallbacks(limit: 1);
      if (mounted) setState(() => _missedPending = r.pendingCount);
    } catch (_) {
      // 旧服务端无此接口时不显示角标，不报错打扰工单页。
    }
  }

  /// 导出工单 CSV（仅管理员，按当前状态/搜索筛选同口径）。
  Future<void> _exportCsv() {
    final f = _state.filters;
    return runCsvExport(
      context,
      () => widget.api.exportTicketsCsv(
        status: f.status == '全部' ? null : f.status,
        search: _searchController.text.trim(),
      ),
      fallbackName: 'tickets.csv',
    );
  }

  /// 导入工单 CSV（仅管理员；全字段相同自动跳过不重复建单）。
  Future<void> _importCsv() async {
    final picked = await pickCsvText(context);
    if (picked == null || !mounted) return;
    final ok = await confirmImport(
      context,
      title: '导入工单 CSV',
      body:
          '将导入「${picked.name}」：与已有工单全字段相同的自动跳过，'
          '负责人不在团队成员中的导入为未认领，子工单关系不随 CSV '
          '迁移。确认导入？',
    );
    if (!ok || !mounted) return;
    try {
      final r = await widget.api.importTicketsCsv(csv: picked.text);
      if (!mounted) return;
      _snack(
        context,
        '导入完成：共 ${r.total} 张，新增 ${r.imported}，跳过 '
        '${r.skipped}，无效 ${r.invalid}，负责人清空 ${r.ownerCleared}',
      );
      await _state.refresh();
    } catch (e) {
      if (mounted) _snack(context, '导入失败：$e');
    }
  }

  void _openTicketFields() {
    showDialog<void>(
      context: context,
      builder: (ctx) =>
          TicketFieldDefsDialog(api: widget.api, isAdmin: widget.isAdmin),
    ).then((_) => _state.refresh());
  }

  void _openMissedCallbacks() {
    showDialog<void>(
      context: context,
      builder: (ctx) => MissedCallCallbacksDialog(
        api: widget.api,
        onOpenConversation: widget.onOpenConversation,
      ),
    ).then((_) => _loadMissedPending());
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

  void _openTemplates() {
    showDialog<void>(
      context: context,
      builder: (ctx) => _TicketTemplatesDialog(
        api: widget.api,
        isAdmin: widget.isAdmin,
        onApply: (template) {
          Navigator.of(ctx).pop();
          showDialog<void>(
            context: context,
            builder: (ctx2) => _TicketEditorDialog(
              state: _state,
              ticket: null,
              template: template,
              onSaved: () => _snack(context, '已按模板「${template.name}」创建工单'),
              onError: (msg) => _snack(context, msg),
            ),
          );
        },
        onError: (msg) => _snack(context, msg),
      ),
    );
  }

  void _openRecurring() {
    showDialog<void>(
      context: context,
      builder: (ctx) => RecurringTicketsDialog(
        api: widget.api,
        isAdmin: widget.isAdmin,
        onChanged: _state.refresh,
      ),
    ).then((_) => _state.refresh());
  }

  void _openBatch() {
    showDialog<void>(
      context: context,
      builder: (ctx) => BatchTicketsDialog(
        api: widget.api,
        tickets: _state.filtered,
        onChanged: _state.refresh,
      ),
    ).then((_) => _state.refresh());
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
              // 窄窗时页头/筛选换行变高：顶部区可滚动收缩，
              // 不挤压下方列表（审计回归：760x560 错误状态溢出）。
              Flexible(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxHeight: 240),
                  child: SingleChildScrollView(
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
                      ],
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 16),
              Expanded(
                child: LayoutBuilder(
                  builder: (context, constraints) => Row(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      SizedBox(
                        width: constraints.maxWidth < 640
                            ? constraints.maxWidth * 0.45
                            : 460,
                        child: _buildList(),
                      ),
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
                                onClaim: () => _run(
                                  () => _state.claim(selected),
                                  '已认领该工单',
                                ),
                                onTransfer: () => _askTransfer(selected),
                                onAdvance: () {
                                  final next = nextTicketStatus(
                                    selected.status,
                                  );
                                  if (next == null) return;
                                  _run(
                                    () => _state.updateStatus(selected, next),
                                    '工单状态已改为$next',
                                  );
                                },
                                onEdit: () => _openEditor(ticket: selected),
                                onNote: () => _askNote(selected),
                                onDelete: () => _askDelete(selected),
                                onCollabChanged: _state.refresh,
                                allTickets: _state.filtered,
                              ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        );
      },
    );
  }

  Widget _buildHeader() {
    return Wrap(
      spacing: 8,
      runSpacing: 8,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: [
        const Text(
          '工单',
          style: TextStyle(fontSize: 20, fontWeight: FontWeight.w600),
        ),
        Text(
          '共 ${_state.filtered.length} 条'
          ' · 待认领 ${_state.unclaimedCount} 单'
          '${_state.hitServerLimit ? '（服务端上限 300 条，仅显示前 300 条）' : ''}',
          style: const TextStyle(fontSize: 12, color: AppColors.textHint),
          overflow: TextOverflow.ellipsis,
        ),
        OutlinedButton.icon(
          onPressed: _openMissedCallbacks,
          icon: const Icon(Icons.phone_missed_outlined, size: 16),
          label: Text(
            _missedPending == null || _missedPending == 0
                ? '未接来电'
                : '未接来电 $_missedPending',
          ),
        ),
        const SizedBox(width: 8),
        OutlinedButton.icon(
          onPressed: _openTicketFields,
          icon: const Icon(Icons.view_list_outlined, size: 16),
          label: const Text('工单字段'),
        ),
        const SizedBox(width: 8),
        OutlinedButton.icon(
          onPressed: _openTemplates,
          icon: const Icon(Icons.content_copy_outlined, size: 16),
          label: const Text('工单模板'),
        ),
        const SizedBox(width: 8),
        OutlinedButton.icon(
          onPressed: _openRecurring,
          icon: const Icon(Icons.repeat_outlined, size: 16),
          label: const Text('周期工单'),
        ),
        const SizedBox(width: 8),
        OutlinedButton.icon(
          onPressed: _openBatch,
          icon: const Icon(Icons.checklist_outlined, size: 16),
          label: const Text('批量处理'),
        ),
        const SizedBox(width: 8),
        if (widget.isAdmin)
          PopupMenuButton<String>(
            tooltip: '工单 CSV 导出导入（仅管理员）',
            onSelected: (v) => v == 'export' ? _exportCsv() : _importCsv(),
            itemBuilder: (ctx) => const [
              PopupMenuItem(value: 'export', child: Text('导出 CSV')),
              PopupMenuItem(value: 'import', child: Text('导入 CSV')),
            ],
            child: const _HeaderChip(
              icon: Icons.swap_vert_outlined,
              label: '导出/导入',
            ),
          ),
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
              hintText: '搜索标题 / 描述 / 联系方式 / 负责人 / 工单字段',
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
        _filterCheck(
          '我关注的',
          f.onlyWatched,
          (v) => _state.setFilters(f.copyWith(onlyWatched: v)),
        ),
        _filterCheck(
          '被催单',
          f.onlyUrged,
          (v) => _state.setFilters(f.copyWith(onlyUrged: v)),
        ),
        _filterCheck(
          '有上门预约',
          f.onlyAppointment,
          (v) => _state.setFilters(f.copyWith(onlyAppointment: v)),
        ),
        _filterCheck(
          '待审批',
          f.onlyApproval,
          (v) => _state.setFilters(f.copyWith(onlyApproval: v)),
        ),
        _filterCheck(
          '被阻塞',
          f.onlyBlocked,
          (v) => _state.setFilters(f.copyWith(onlyBlocked: v)),
        ),
        _filterCheck(
          '低分工单',
          f.onlyLowSatisfaction,
          (v) => _state.setFilters(f.copyWith(onlyLowSatisfaction: v)),
        ),
      ],
    );
  }

  Widget _filterCheck(String label, bool value, ValueChanged<bool> onChanged) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Checkbox(value: value, onChanged: (v) => onChanged(v ?? false)),
        Text(label, style: const TextStyle(fontSize: 14)),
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
                        // 窄列表时标签自动换行，不溢出（审计回归）。
                        Wrap(
                          spacing: 6,
                          runSpacing: 6,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: [
                            StatusChip(
                              kind: _priorityKind(t.priority),
                              label: t.priority,
                            ),
                            StatusChip(
                              kind: _slaKind(t.sla),
                              label: 'SLA ${slaLabel(t.sla)}',
                            ),
                            if (t.urgeCount > 0) ...[
                              StatusChip(
                                kind: StatusKind.pending,
                                label: '催单 ${t.urgeCount}',
                              ),
                            ],
                            if (t.watchedByMe) ...[
                              const StatusChip(
                                kind: StatusKind.draft,
                                label: '我关注',
                              ),
                            ],
                            if (t.pendingApproval != null) ...[
                              const StatusChip(
                                kind: StatusKind.pending,
                                label: '待审批',
                              ),
                            ],
                            if (t.isBlocked) ...[
                              const StatusChip(
                                kind: StatusKind.failed,
                                label: '被阻塞',
                              ),
                            ],
                            if (t.isLowSatisfaction) ...[
                              StatusChip(
                                kind: StatusKind.failed,
                                label: '低分 ${t.satisfaction}/5',
                              ),
                            ],
                            for (final fv in t.fieldValues) ...[
                              StatusChip(
                                kind: StatusKind.draft,
                                label: '${fv.name}：${fv.value}',
                              ),
                            ],
                            ConstrainedBox(
                              constraints: const BoxConstraints(maxWidth: 150),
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
    this.onCollabChanged,
    this.allTickets = const [],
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

  /// 关注人/预约/审批/依赖写操作后刷新工单列表。
  final VoidCallback? onCollabChanged;

  /// 合并目标候选（当前列表）。
  final List<Ticket> allTickets;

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
                if (t.isWaitingCustomer)
                  const StatusChip(
                    kind: StatusKind.pending,
                    label: '等待客户回复 · SLA 已暂停',
                  ),
                if (t.isMerged)
                  StatusChip(
                    kind: StatusKind.draft,
                    label: '已合并到 #${t.mergedIntoId}',
                  ),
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
            for (final fv in t.fieldValues)
              _DetailRow(label: fv.name, value: fv.value),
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
            TicketCollabSections(
              api: widget.api,
              ticket: t,
              agentName: widget.agentName,
              isAdmin: widget.isAdmin,
              onChanged: widget.onCollabChanged ?? () {},
            ),
            TicketAdvancedSections(
              api: widget.api,
              ticket: t,
              agentName: widget.agentName,
              isAdmin: widget.isAdmin,
              onChanged: widget.onCollabChanged ?? () {},
              allTickets: widget.allTickets,
            ),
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
    this.template,
  });

  final TicketsState state;
  final Ticket? ticket;

  /// 套用的工单模板（v4.6.8，仅新建）：标题/描述/优先级预填
  /// 模板值可改，保存带 templateId，显式填写优先于模板。
  final TicketTemplate? template;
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

  /// 工单自定义字段定义（v4.7.1，打开表单时加载；加载
  /// 失败保持空表，保存不带 fieldValues 不改存量值，
  /// 必填校验交服务端明示拒绝，不假装已填）。
  List<TicketFieldDef> _fieldDefs = const [];
  final Map<int, TextEditingController> _fieldControllers = {};
  final Map<int, String> _fieldSelectValues = {};

  @override
  void initState() {
    super.initState();
    final t = widget.ticket;
    _title = TextEditingController(
      text: t?.title ?? widget.template?.title ?? '',
    );
    _description = TextEditingController(
      text: t?.description ?? widget.template?.description ?? '',
    );
    _contact = TextEditingController(text: t?.contact ?? '');
    _conversationId = TextEditingController(
      text: t?.conversationId?.toString() ?? '',
    );
    _priority = t?.priority ?? widget.template?.priority ?? '普通';
    _status = t?.status ?? '待处理';
    _loadFieldDefs();
  }

  Future<void> _loadFieldDefs() async {
    try {
      final defs = await widget.state.api.listTicketFieldDefs();
      if (!mounted) return;
      final existing = {
        for (final v
            in widget.ticket?.fieldValues ?? const <TicketFieldValue>[])
          v.fieldId: v.value,
      };
      setState(() {
        _fieldDefs = defs.where((d) => d.enabled).toList();
        for (final d in _fieldDefs) {
          if (d.type == 'select') {
            _fieldSelectValues[d.id] = existing[d.id] ?? '';
          } else {
            _fieldControllers[d.id] = TextEditingController(
              text: existing[d.id] ?? '',
            );
          }
        }
      });
    } catch (_) {
      // 旧服务端无字段接口：表单照常可用，不带字段值保存。
    }
  }

  List<({int fieldId, String value})>? get _fieldValues {
    if (_fieldDefs.isEmpty) return null;
    return [
      for (final d in _fieldDefs)
        (
          fieldId: d.id,
          value: d.type == 'select'
              ? (_fieldSelectValues[d.id] ?? '')
              : (_fieldControllers[d.id]?.text.trim() ?? ''),
        ),
    ];
  }

  @override
  void dispose() {
    _title.dispose();
    _description.dispose();
    _contact.dispose();
    _conversationId.dispose();
    for (final c in _fieldControllers.values) {
      c.dispose();
    }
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
    // 必填字段本地先拦（服务端再校验一次）；数字字段须为数字。
    for (final d in _fieldDefs) {
      final v = d.type == 'select'
          ? (_fieldSelectValues[d.id] ?? '')
          : (_fieldControllers[d.id]?.text.trim() ?? '');
      if (d.required && v.isEmpty) {
        widget.onError('工单字段「${d.name}」为必填，请填写后再保存');
        return;
      }
      if (d.type == 'number' && v.isNotEmpty && num.tryParse(v) == null) {
        widget.onError('工单字段「${d.name}」须填写数字');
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
        templateId: widget.template?.id,
        fieldValues: _fieldValues,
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
      title: Text(
        isNew
            ? (widget.template == null
                  ? '新建工单'
                  : '按模板新建：${widget.template!.name}')
            : '编辑工单',
      ),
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
              for (final d in _fieldDefs) ...[
                const SizedBox(height: 8),
                if (d.type == 'select')
                  DropdownButtonFormField<String>(
                    key: ValueKey('field-${d.id}-${_fieldSelectValues[d.id]}'),
                    initialValue: (_fieldSelectValues[d.id] ?? '').isEmpty
                        ? null
                        : _fieldSelectValues[d.id],
                    decoration: InputDecoration(
                      labelText: '${d.name}${d.required ? ' *' : ''}',
                    ),
                    items: [
                      if (!d.required)
                        const DropdownMenuItem(value: '', child: Text('（不填）')),
                      for (final o in d.options)
                        DropdownMenuItem(value: o, child: Text(o)),
                    ],
                    onChanged: (v) =>
                        setState(() => _fieldSelectValues[d.id] = v ?? ''),
                  )
                else
                  TextField(
                    controller: _fieldControllers[d.id],
                    decoration: InputDecoration(
                      labelText: '${d.name}${d.required ? ' *' : ''}',
                    ),
                    keyboardType: d.type == 'number'
                        ? const TextInputType.numberWithOptions(decimal: true)
                        : TextInputType.text,
                    maxLength: 500,
                  ),
              ],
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

/// 工单模板列表（v4.6.8）：全员可套用新建；管理员可新建/
/// 编辑/删除/停用（普通客服只见启用模板，服务端过滤）。
/// 模板标题/描述支持 {日期}/{月份}/{年份} 变量，绝不存
/// 客户联系方式。
class _TicketTemplatesDialog extends StatefulWidget {
  const _TicketTemplatesDialog({
    required this.api,
    required this.isAdmin,
    required this.onApply,
    required this.onError,
  });

  final JuzhongApi api;
  final bool isAdmin;
  final ValueChanged<TicketTemplate> onApply;
  final ValueChanged<String> onError;

  @override
  State<_TicketTemplatesDialog> createState() => _TicketTemplatesDialogState();
}

class _TicketTemplatesDialogState extends State<_TicketTemplatesDialog> {
  List<TicketTemplate> _items = const [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final items = await widget.api.listTicketTemplates();
      if (!mounted) return;
      setState(() {
        _items = items;
        _error = null;
        _loading = false;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.message;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = '加载工单模板失败：$e';
        _loading = false;
      });
    }
  }

  Future<void> _edit({TicketTemplate? template}) async {
    final saved = await showDialog<bool>(
      context: context,
      builder: (ctx) => _TicketTemplateEditorDialog(
        api: widget.api,
        template: template,
        onError: widget.onError,
      ),
    );
    if (saved == true) await _load();
  }

  Future<void> _delete(TicketTemplate template) async {
    final ok = await _confirm(
      context,
      title: '删除工单模板',
      content: '确定删除模板「${template.name}」吗？只删模板，已按模板建的工单保留继续处理。',
      confirmLabel: '删除',
      danger: true,
    );
    if (!ok) return;
    try {
      await widget.api.deleteTicketTemplate(id: template.id);
      await _load();
    } on ApiException catch (e) {
      widget.onError(e.message);
    } catch (e) {
      widget.onError('删除模板失败：$e');
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('工单模板'),
      content: SizedBox(
        width: 560,
        child: _loading
            ? const Padding(
                padding: EdgeInsets.all(24),
                child: Center(child: CircularProgressIndicator()),
              )
            : _error != null
            ? Text(_error!, style: const TextStyle(color: AppColors.danger))
            : _items.isEmpty
            ? const Text(
                '暂无工单模板。管理员可新建退货退款/发票重开等高频模板，全员套用新建工单。',
                style: TextStyle(fontSize: 14, color: AppColors.textHint),
              )
            : SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    for (final tpl in _items)
                      ListTile(
                        contentPadding: EdgeInsets.zero,
                        title: Text('${tpl.name}${tpl.enabled ? '' : '（已停用）'}'),
                        subtitle: Text(
                          '标题：${tpl.title} · 优先级 ${tpl.priority}'
                          '${tpl.defaultOwner.isEmpty ? ' · 默认未认领' : ' · 默认负责人 ${tpl.defaultOwner}'}'
                          ' · 已套用 ${tpl.useCount} 次',
                        ),
                        trailing: Wrap(
                          spacing: 4,
                          children: [
                            if (tpl.enabled)
                              ElevatedButton(
                                onPressed: () => widget.onApply(tpl),
                                child: const Text('套用新建'),
                              ),
                            if (widget.isAdmin) ...[
                              IconButton(
                                icon: const Icon(Icons.edit_outlined, size: 18),
                                tooltip: '编辑模板',
                                onPressed: () => _edit(template: tpl),
                              ),
                              IconButton(
                                icon: const Icon(
                                  Icons.delete_outline,
                                  size: 18,
                                ),
                                tooltip: '删除模板',
                                onPressed: () => _delete(tpl),
                              ),
                            ],
                          ],
                        ),
                      ),
                  ],
                ),
              ),
      ),
      actions: [
        if (widget.isAdmin)
          OutlinedButton.icon(
            onPressed: () => _edit(),
            icon: const Icon(Icons.add, size: 16),
            label: const Text('新建模板'),
          ),
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('关闭'),
        ),
      ],
    );
  }
}

class _TicketTemplateEditorDialog extends StatefulWidget {
  const _TicketTemplateEditorDialog({
    required this.api,
    required this.template,
    required this.onError,
  });

  final JuzhongApi api;
  final TicketTemplate? template;
  final ValueChanged<String> onError;

  @override
  State<_TicketTemplateEditorDialog> createState() =>
      _TicketTemplateEditorDialogState();
}

class _TicketTemplateEditorDialogState
    extends State<_TicketTemplateEditorDialog> {
  late final TextEditingController _name;
  late final TextEditingController _title;
  late final TextEditingController _description;
  late final TextEditingController _defaultOwner;
  late String _priority;
  late bool _enabled;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    final t = widget.template;
    _name = TextEditingController(text: t?.name ?? '');
    _title = TextEditingController(text: t?.title ?? '');
    _description = TextEditingController(text: t?.description ?? '');
    _defaultOwner = TextEditingController(text: t?.defaultOwner ?? '');
    _priority = t?.priority ?? '普通';
    _enabled = t?.enabled ?? true;
  }

  @override
  void dispose() {
    _name.dispose();
    _title.dispose();
    _description.dispose();
    _defaultOwner.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (_name.text.trim().isEmpty || _title.text.trim().isEmpty) {
      widget.onError('模板名与工单标题不能为空');
      return;
    }
    setState(() => _saving = true);
    try {
      await widget.api.saveTicketTemplate(
        id: widget.template?.id,
        name: _name.text.trim(),
        title: _title.text.trim(),
        description: _description.text.trim(),
        priority: _priority,
        defaultOwner: _defaultOwner.text.trim(),
        enabled: _enabled,
      );
      if (!mounted) return;
      Navigator.of(context).pop(true);
    } on ApiException catch (e) {
      widget.onError(e.message);
    } catch (e) {
      widget.onError('保存模板失败：$e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text(widget.template == null ? '新建工单模板' : '编辑工单模板'),
      content: SizedBox(
        width: 480,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: _name,
                decoration: const InputDecoration(labelText: '模板名 *'),
                maxLength: 40,
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _title,
                decoration: const InputDecoration(
                  labelText: '工单标题 *',
                  hintText: '支持 {日期}/{月份}/{年份} 变量',
                ),
                maxLength: 200,
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _description,
                decoration: const InputDecoration(
                  labelText: '工单描述',
                  hintText: '支持 {日期}/{月份}/{年份} 变量；不要存客户联系方式',
                ),
                maxLines: 4,
                maxLength: 3000,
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
                    child: TextField(
                      controller: _defaultOwner,
                      decoration: const InputDecoration(
                        labelText: '默认负责人（留空进公共池）',
                      ),
                    ),
                  ),
                ],
              ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('启用模板'),
                subtitle: const Text('停用后不可套用，管理员仍可见可再启用'),
                value: _enabled,
                onChanged: (v) => setState(() => _enabled = v),
              ),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: _saving ? null : () => Navigator.of(context).pop(false),
          child: const Text('取消'),
        ),
        ElevatedButton(
          onPressed: _saving ? null : _save,
          style: _primaryButtonStyle(),
          child: const Text('保存模板'),
        ),
      ],
    );
  }
}
