/// 工单详情协作区块（客户端 v0.9.0 补齐，对照服务端
/// v4.6.5–v4.7.9）：关注人、满意度与催单展示、上门预约、
/// 工单审批、工单依赖。
///
/// 口径（逐项核对服务端 action 与权限，不凭标题猜接口）：
/// - 关注人 setTicketWatcher：本人可关注/取消，抄送/移除他人
///   仅管理员/负责人（未认领须先认领）；负责人不兼任关注人；
///   演示工单不能关注。
/// - 满意度 rateTicket / 催单 urgeTicket 都是访客凭关联会话
///   令牌提交，客服不能代评/代催——客户端只展示结果与次数，
///   不提供代操作按钮。
/// - 上门预约 saveTicketAppointment / listTicketAppointments /
///   setTicketAppointmentStatus：新建/改期权限同工单负责人
///   权限（管理员/负责人/未认领）；地址只对管理员/负责人/
///   未认领查看者/上门人下发，其余 addressHidden 如实标注。
/// - 工单审批 requestTicketApproval / listTicketApprovals /
///   decideTicketApproval：禁止自批，驳回须写意见，撤销认
///   申请人或管理员；金额/理由 detailHidden 时如实标注；
///   批准只代表内部同意方案，未配置在线支付、退款打款仍走
///   商家原渠道。
/// - 工单依赖 setTicketDependency / listTicketDependencies：
///   前置未完成时本单不能办结；成环与自依赖服务端拒绝。
library;

import 'package:flutter/material.dart';

import '../api/actions.dart';
import '../api/api_client.dart';
import '../models/models.dart';
import '../theme/app_theme.dart';

const ticketAppointmentTypes = ['上门维修', '安装调试', '现场检测', '取件送件', '其他上门'];
const ticketApprovalTypes = ['退款审批', '补偿审批', '优惠审批', '换货审批', '其他审批'];
const ticketApprovalAmountTypes = {'退款审批', '补偿审批', '优惠审批'};

String appointmentStatusLabel(String s) => switch (s) {
  'completed' => '已完成',
  'cancelled' => '已取消',
  'no_show' => '未上门',
  _ => '待上门',
};

String approvalStatusLabel(String s) => switch (s) {
  'approved' => '已批准',
  'rejected' => '已驳回',
  'cancelled' => '已撤销',
  _ => '待审批',
};

String _fmt(DateTime? dt) {
  if (dt == null) return '—';
  final l = dt.toLocal();
  String two(int n) => n.toString().padLeft(2, '0');
  return '${l.year}-${two(l.month)}-${two(l.day)} ${two(l.hour)}:${two(l.minute)}';
}

void _snack(BuildContext context, String message) {
  ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(message)));
}

class TicketCollabSections extends StatefulWidget {
  const TicketCollabSections({
    super.key,
    required this.api,
    required this.ticket,
    required this.agentName,
    required this.isAdmin,
    required this.onChanged,
  });

  final JuzhongApi api;
  final Ticket ticket;
  final String agentName;
  final bool isAdmin;

  /// 写操作成功后通知工单页刷新列表（关注人/计数等随列表下发）。
  final VoidCallback onChanged;

  @override
  State<TicketCollabSections> createState() => _TicketCollabSectionsState();
}

class _TicketCollabSectionsState extends State<TicketCollabSections> {
  List<TicketAppointment> _appointments = const [];
  List<TicketApproval> _approvals = const [];
  List<TicketDependency> _dependencies = const [];
  List<TicketDependent> _dependents = const [];
  bool _loading = false;
  String? _error;
  int? _loadedFor;

  Ticket get t => widget.ticket;
  bool get _mine => t.owner == widget.agentName;
  bool get _canManage => widget.isAdmin || _mine || t.owner.isEmpty;
  bool get _closed => t.status == '已解决' || t.status == '已关闭';

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(covariant TicketCollabSections oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.ticket.id != widget.ticket.id ||
        oldWidget.ticket.updatedAt != widget.ticket.updatedAt) {
      _load();
    }
  }

  Future<void> _load() async {
    final id = t.id;
    if (_loading && _loadedFor == id) return;
    setState(() {
      _loading = true;
      _loadedFor = id;
    });
    try {
      final appts = await widget.api.listTicketAppointments(ticketId: id);
      final approvals = await widget.api.listTicketApprovals(ticketId: id);
      final deps = await widget.api.listTicketDependencies(ticketId: id);
      if (!mounted || _loadedFor != id) return;
      setState(() {
        _appointments = appts;
        _approvals = approvals;
        _dependencies = deps.dependencies;
        _dependents = deps.dependents;
        _error = null;
        _loading = false;
      });
    } on ApiException catch (e) {
      if (!mounted || _loadedFor != id) return;
      setState(() {
        _error = e.message;
        _loading = false;
      });
    } catch (e) {
      if (!mounted || _loadedFor != id) return;
      setState(() {
        _error = '加载工单协作信息失败：$e';
        _loading = false;
      });
    }
  }

  Future<void> _run(Future<void> Function() task, String ok) async {
    try {
      await task();
      if (!mounted) return;
      if (ok.isNotEmpty) _snack(context, ok);
      await _load();
      widget.onChanged();
    } on ApiException catch (e) {
      if (!mounted) return;
      _snack(context, e.message);
    } catch (e) {
      if (!mounted) return;
      _snack(context, '操作失败：$e');
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _watcherSection(),
        if (t.satisfaction != null || t.urgeCount > 0) _visitorSection(),
        if (_error != null) ...[
          const SizedBox(height: 12),
          Text(
            _error!,
            style: const TextStyle(fontSize: 14, color: AppColors.danger),
          ),
          TextButton(onPressed: _load, child: const Text('重试加载协作信息')),
        ] else if (_loading &&
            _appointments.isEmpty &&
            _approvals.isEmpty &&
            _dependencies.isEmpty) ...[
          const SizedBox(height: 12),
          const Text(
            '正在加载预约/审批/依赖…',
            style: TextStyle(fontSize: 14, color: AppColors.textHint),
          ),
        ] else ...[
          _appointmentSection(),
          _approvalSection(),
          _dependencySection(),
        ],
      ],
    );
  }

  Widget _sectionTitle(String title, [Widget? trailing]) {
    return Padding(
      padding: const EdgeInsets.only(top: 20, bottom: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            title,
            style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
          ),
          if (trailing != null) ...[const SizedBox(height: 6), trailing],
        ],
      ),
    );
  }

  // ---------- 关注人 ----------

  Widget _watcherSection() {
    final canCopyOthers = widget.isAdmin || _mine;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _sectionTitle(
          '关注人（抄送协作者）',
          Wrap(
            spacing: 8,
            children: [
              if (!t.isDemo && !_mine)
                OutlinedButton.icon(
                  onPressed: () => _run(
                    () async => widget.api.setTicketWatcher(
                      ticketId: t.id,
                      watching: !t.watchedByMe,
                    ),
                    t.watchedByMe ? '已取消关注' : '已关注本工单，进展将通知你',
                  ),
                  icon: Icon(
                    t.watchedByMe
                        ? Icons.visibility_off_outlined
                        : Icons.visibility_outlined,
                    size: 16,
                  ),
                  label: Text(t.watchedByMe ? '取消关注' : '关注本工单'),
                ),
              if (!t.isDemo && canCopyOthers)
                OutlinedButton.icon(
                  onPressed: _askCopyWatcher,
                  icon: const Icon(Icons.person_add_alt_outlined, size: 16),
                  label: const Text('抄送同事'),
                ),
            ],
          ),
        ),
        if (t.isDemo)
          const Text(
            '演示工单不能关注（关注会产生真实通知）。',
            style: TextStyle(fontSize: 14, color: AppColors.textHint),
          )
        else if (t.watchers.isEmpty)
          const Text(
            '暂无关注人。认领/转交/状态变更/处理记录等进展会站内通知关注人。',
            style: TextStyle(fontSize: 14, color: AppColors.textHint),
          )
        else
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              for (final name in t.watchers)
                Chip(
                  label: Text(name),
                  onDeleted: (name == widget.agentName || canCopyOthers)
                      ? () => _run(
                          () async => widget.api.setTicketWatcher(
                            ticketId: t.id,
                            agentName: name == widget.agentName ? '' : name,
                            watching: false,
                          ),
                          '已移除关注人 $name',
                        )
                      : null,
                ),
            ],
          ),
        if (_mine)
          const Padding(
            padding: EdgeInsets.only(top: 4),
            child: Text(
              '你是负责人，收转交/SLA 通知，不用再加自己为关注人。',
              style: TextStyle(fontSize: 12, color: AppColors.textHint),
            ),
          ),
      ],
    );
  }

  Future<void> _askCopyWatcher() async {
    final controller = TextEditingController();
    final name = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('抄送同事关注'),
        content: TextField(
          controller: controller,
          decoration: const InputDecoration(
            labelText: '同事姓名（团队成员）',
            hintText: '进展将站内通知对方',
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
            child: const Text('抄送'),
          ),
        ],
      ),
    );
    controller.dispose();
    if (name == null || name.isEmpty) return;
    await _run(
      () async => widget.api.setTicketWatcher(
        ticketId: t.id,
        agentName: name,
        watching: true,
      ),
      '已抄送 $name 关注本工单',
    );
  }

  // ---------- 满意度 / 催单（访客提交，客服只看） ----------

  Widget _visitorSection() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _sectionTitle('访客反馈'),
        if (t.satisfaction != null)
          Text(
            '工单满意度 ${t.satisfaction}/5 分'
            '${t.isLowSatisfaction ? '（低分，请回访）' : ''}'
            '${t.satisfactionComment.isEmpty ? '' : '，留言：「${t.satisfactionComment}」'}'
            '${t.satisfactionOwner.isEmpty ? '' : ' · 评价时负责人 ${t.satisfactionOwner}'}'
            ' · ${_fmt(t.satisfactionAt)}',
            style: TextStyle(
              fontSize: 14,
              color: t.isLowSatisfaction ? AppColors.danger : null,
            ),
          ),
        if (t.urgeCount > 0)
          Padding(
            padding: const EdgeInsets.only(top: 4),
            child: Text(
              '访客已催单 ${t.urgeCount} 次，最近催单 ${_fmt(t.lastUrgeAt)}。'
              '催单由访客提交，客服不能代催；催单不自动抬优先级、不改 SLA 到期。',
              style: const TextStyle(fontSize: 14),
            ),
          ),
      ],
    );
  }

  // ---------- 上门预约 ----------

  Widget _appointmentSection() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _sectionTitle(
          '上门服务预约',
          (_canManage && !_closed && !t.isDemo)
              ? OutlinedButton.icon(
                  onPressed: () => _askAppointment(),
                  icon: const Icon(Icons.event_outlined, size: 16),
                  label: const Text('新建预约'),
                )
              : null,
        ),
        if (_appointments.isEmpty)
          const Text(
            '暂无上门预约。',
            style: TextStyle(fontSize: 14, color: AppColors.textHint),
          )
        else
          for (final a in _appointments)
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
                    '${a.serviceType} · ${appointmentStatusLabel(a.status)} · '
                    '${_fmt(a.startsAt)} – ${_fmt(a.endsAt)}',
                    style: const TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    '上门人：${a.assigneeName.isEmpty ? '—' : a.assigneeName}'
                    '${a.addressHidden ? ' · 地址对你隐藏（仅管理员/负责人/上门人可见）' : ' · 地址：${a.address}'}'
                    '${a.note.isEmpty ? '' : ' · 备注：${a.note}'}',
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.textHint,
                    ),
                  ),
                  if (a.status == 'scheduled') ...[
                    const SizedBox(height: 6),
                    Wrap(
                      spacing: 6,
                      children: [
                        if (_canManage && !_closed)
                          TextButton(
                            onPressed: () => _askAppointment(existing: a),
                            child: const Text('改期'),
                          ),
                        TextButton(
                          onPressed: () => _run(
                            () async => widget.api.setTicketAppointmentStatus(
                              id: a.id,
                              status: 'completed',
                            ),
                            '预约已标记已完成',
                          ),
                          child: const Text('已完成'),
                        ),
                        TextButton(
                          onPressed: () => _run(
                            () async => widget.api.setTicketAppointmentStatus(
                              id: a.id,
                              status: 'no_show',
                            ),
                            '预约已标记未上门',
                          ),
                          child: const Text('未上门'),
                        ),
                        TextButton(
                          onPressed: () => _run(
                            () async => widget.api.setTicketAppointmentStatus(
                              id: a.id,
                              status: 'cancelled',
                            ),
                            '预约已取消',
                          ),
                          child: const Text('取消预约'),
                        ),
                      ],
                    ),
                  ] else if (!_closed)
                    TextButton(
                      onPressed: () => _run(
                        () async => widget.api.setTicketAppointmentStatus(
                          id: a.id,
                          status: 'scheduled',
                        ),
                        '预约已恢复待上门',
                      ),
                      child: const Text('恢复待上门'),
                    ),
                ],
              ),
            ),
      ],
    );
  }

  Future<void> _askAppointment({TicketAppointment? existing}) async {
    final result = await showDialog<_AppointmentInput>(
      context: context,
      builder: (ctx) => _AppointmentDialog(existing: existing),
    );
    if (result == null) return;
    await _run(
      () async => widget.api.saveTicketAppointment(
        ticketId: t.id,
        id: existing?.id,
        serviceType: result.serviceType,
        startsAt: result.startsAt,
        endsAt: result.endsAt,
        address: result.address,
        note: result.note,
        assigneeName: result.assigneeName,
      ),
      existing == null ? '上门预约已创建' : '上门预约已改期',
    );
  }

  // ---------- 工单审批 ----------

  Widget _approvalSection() {
    final hasPending = _approvals.any((a) => a.status == 'pending');
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _sectionTitle(
          '工单审批',
          (_canManage && !_closed && !t.isDemo && !hasPending)
              ? OutlinedButton.icon(
                  onPressed: _askApproval,
                  icon: const Icon(Icons.fact_check_outlined, size: 16),
                  label: const Text('申请审批'),
                )
              : null,
        ),
        if (_approvals.isEmpty)
          const Text(
            '暂无审批记录。退款/补偿/优惠/换货等方案先申请后执行，禁止自批。',
            style: TextStyle(fontSize: 14, color: AppColors.textHint),
          )
        else
          for (final a in _approvals)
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
                    '${a.type} · ${approvalStatusLabel(a.status)} · '
                    '${a.requesterName} 申请 → ${a.approverName} 审批 · ${_fmt(a.createdAt)}',
                    style: const TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                  const SizedBox(height: 2),
                  if (a.detailHidden)
                    const Text(
                      '金额与理由对你隐藏（仅管理员/负责人/申请人/审批人可见）。',
                      style: TextStyle(fontSize: 12, color: AppColors.textHint),
                    )
                  else
                    Text(
                      '${a.amount == null ? '' : '金额 ${a.amount!.toStringAsFixed(2)} 元 · '}'
                      '理由：${a.reason}'
                      '${a.decidedBy.isEmpty ? '' : ' · ${a.decidedBy} 批复'}'
                      '${a.decisionNote.isEmpty ? '' : '，意见：「${a.decisionNote}」'}',
                      style: const TextStyle(
                        fontSize: 12,
                        color: AppColors.textHint,
                      ),
                    ),
                  if (a.status == 'pending') ...[
                    const SizedBox(height: 6),
                    Wrap(
                      spacing: 6,
                      children: [
                        if (a.approverName == widget.agentName) ...[
                          ElevatedButton(
                            onPressed: () => _askDecide(a, 'approved'),
                            child: const Text('批准'),
                          ),
                          OutlinedButton(
                            onPressed: () => _askDecide(a, 'rejected'),
                            child: const Text('驳回'),
                          ),
                        ],
                        if (a.requesterName == widget.agentName ||
                            widget.isAdmin)
                          TextButton(
                            onPressed: () => _askDecide(a, 'cancelled'),
                            child: const Text('撤销申请'),
                          ),
                        if (a.approverName != widget.agentName &&
                            a.requesterName != widget.agentName &&
                            !widget.isAdmin)
                          const Text(
                            '等待指定审批人批复（禁止自批）。',
                            style: TextStyle(
                              fontSize: 12,
                              color: AppColors.textHint,
                            ),
                          ),
                      ],
                    ),
                  ],
                ],
              ),
            ),
        const Text(
          '批准只代表内部同意方案；未配置在线支付，退款打款仍走商家原渠道。',
          style: TextStyle(fontSize: 12, color: AppColors.textHint),
        ),
      ],
    );
  }

  Future<void> _askApproval() async {
    final result = await showDialog<_ApprovalInput>(
      context: context,
      builder: (ctx) => const _ApprovalDialog(),
    );
    if (result == null) return;
    await _run(
      () async => widget.api.requestTicketApproval(
        ticketId: t.id,
        type: result.type,
        amount: result.amount,
        reason: result.reason,
        approverName: result.approverName,
      ),
      '审批申请已提交，等待 ${result.approverName} 批复',
    );
  }

  Future<void> _askDecide(TicketApproval a, String status) async {
    final controller = TextEditingController();
    final label = approvalStatusLabel(status);
    final note = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('$label审批'),
        content: TextField(
          controller: controller,
          decoration: InputDecoration(
            labelText: status == 'rejected' ? '驳回意见（必填）' : '批复意见（选填）',
          ),
          maxLines: 3,
          maxLength: 500,
          autofocus: true,
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('取消'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.of(ctx).pop(controller.text.trim()),
            child: Text(label),
          ),
        ],
      ),
    );
    controller.dispose();
    if (note == null) return;
    if (status == 'rejected' && note.isEmpty) {
      if (mounted) _snack(context, '驳回须填写意见');
      return;
    }
    await _run(
      () async =>
          widget.api.decideTicketApproval(id: a.id, status: status, note: note),
      '审批已$label',
    );
  }

  // ---------- 工单依赖 ----------

  Widget _dependencySection() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _sectionTitle(
          '工单依赖',
          (_canManage && !_closed)
              ? OutlinedButton.icon(
                  onPressed: _askDependency,
                  icon: const Icon(Icons.account_tree_outlined, size: 16),
                  label: const Text('添加前置工单'),
                )
              : null,
        ),
        if (t.isBlocked)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Text(
              '本单被 ${t.openDependencyCount} 张未完成前置工单阻塞，前置全部已解决/已关闭后才能办结。',
              style: const TextStyle(fontSize: 14, color: AppColors.danger),
            ),
          ),
        if (_dependencies.isEmpty && _dependents.isEmpty)
          const Text(
            '暂无依赖关系。本单须等前置工单完成才能办结时在此设置。',
            style: TextStyle(fontSize: 14, color: AppColors.textHint),
          ),
        for (final d in _dependencies)
          ListTile(
            dense: true,
            contentPadding: EdgeInsets.zero,
            leading: Icon(
              d.satisfied ? Icons.check_circle_outline : Icons.hourglass_empty,
              size: 18,
              color: d.satisfied ? AppColors.success : AppColors.danger,
            ),
            title: Text(
              '前置 #${d.dependsOnTicketId}「${d.dependsOnTitle}」· ${d.dependsOnStatus}'
              '${d.dependsOnOwner.isEmpty ? '' : ' · 负责人 ${d.dependsOnOwner}'}'
              '${d.satisfied ? ' · 已满足' : ' · 未完成'}',
              style: const TextStyle(fontSize: 14),
            ),
            trailing: _canManage
                ? TextButton(
                    onPressed: () => _run(
                      () async => widget.api.setTicketDependency(
                        ticketId: t.id,
                        dependsOnTicketId: d.dependsOnTicketId,
                        blocked: false,
                      ),
                      '已解除依赖',
                    ),
                    child: const Text('解除'),
                  )
                : null,
          ),
        for (final d in _dependents)
          ListTile(
            dense: true,
            contentPadding: EdgeInsets.zero,
            leading: const Icon(Icons.subdirectory_arrow_right, size: 18),
            title: Text(
              '后置 #${d.ticketId}「${d.title}」· ${d.status} 在等待本单完成',
              style: const TextStyle(fontSize: 14),
            ),
          ),
      ],
    );
  }

  Future<void> _askDependency() async {
    final controller = TextEditingController();
    final text = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('添加前置工单'),
        content: TextField(
          controller: controller,
          decoration: const InputDecoration(
            labelText: '前置工单编号',
            hintText: '本单须等该工单已解决/已关闭后才能办结',
          ),
          keyboardType: TextInputType.number,
          autofocus: true,
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('取消'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.of(ctx).pop(controller.text.trim()),
            child: const Text('添加'),
          ),
        ],
      ),
    );
    controller.dispose();
    final id = int.tryParse(text ?? '');
    if (id == null || id <= 0) {
      if (text != null && mounted) _snack(context, '请填写前置工单编号（数字）');
      return;
    }
    await _run(
      () async => widget.api.setTicketDependency(
        ticketId: t.id,
        dependsOnTicketId: id,
        blocked: true,
      ),
      '已添加前置工单 #$id',
    );
  }
}

class _AppointmentInput {
  final String serviceType;
  final DateTime startsAt;
  final DateTime endsAt;
  final String address;
  final String note;
  final String assigneeName;
  const _AppointmentInput({
    required this.serviceType,
    required this.startsAt,
    required this.endsAt,
    required this.address,
    required this.note,
    required this.assigneeName,
  });
}

class _AppointmentDialog extends StatefulWidget {
  const _AppointmentDialog({this.existing});
  final TicketAppointment? existing;
  @override
  State<_AppointmentDialog> createState() => _AppointmentDialogState();
}

class _AppointmentDialogState extends State<_AppointmentDialog> {
  late String _type;
  late final TextEditingController _start;
  late final TextEditingController _end;
  late final TextEditingController _address;
  late final TextEditingController _note;
  late final TextEditingController _assignee;
  String? _error;

  static String _input(DateTime dt) {
    final l = dt.toLocal();
    String two(int n) => n.toString().padLeft(2, '0');
    return '${l.year}-${two(l.month)}-${two(l.day)} ${two(l.hour)}:${two(l.minute)}';
  }

  @override
  void initState() {
    super.initState();
    final e = widget.existing;
    _type = e?.serviceType ?? ticketAppointmentTypes.first;
    final start = e?.startsAt ?? DateTime.now().add(const Duration(hours: 2));
    final end = e?.endsAt ?? start.add(const Duration(hours: 1));
    _start = TextEditingController(text: _input(start));
    _end = TextEditingController(text: _input(end));
    _address = TextEditingController(text: e?.address ?? '');
    _note = TextEditingController(text: e?.note ?? '');
    _assignee = TextEditingController(text: e?.assigneeName ?? '');
  }

  @override
  void dispose() {
    _start.dispose();
    _end.dispose();
    _address.dispose();
    _note.dispose();
    _assignee.dispose();
    super.dispose();
  }

  void _submit() {
    final start = DateTime.tryParse(_start.text.trim().replaceFirst(' ', 'T'));
    final end = DateTime.tryParse(_end.text.trim().replaceFirst(' ', 'T'));
    if (start == null || end == null) {
      setState(() => _error = '时段请按 2026-12-23 10:00 格式填写');
      return;
    }
    if (_address.text.trim().length < 4) {
      setState(() => _error = '上门地址必填（至少 4 个字）');
      return;
    }
    Navigator.of(context).pop(
      _AppointmentInput(
        serviceType: _type,
        startsAt: start,
        endsAt: end,
        address: _address.text.trim(),
        note: _note.text.trim(),
        assigneeName: _assignee.text.trim(),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text(widget.existing == null ? '新建上门预约' : '上门预约改期'),
      content: SizedBox(
        width: 460,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              DropdownButtonFormField<String>(
                key: ValueKey(_type),
                initialValue: _type,
                decoration: const InputDecoration(labelText: '服务类型'),
                items: ticketAppointmentTypes
                    .map((v) => DropdownMenuItem(value: v, child: Text(v)))
                    .toList(),
                onChanged: (v) {
                  if (v != null) setState(() => _type = v);
                },
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _start,
                decoration: const InputDecoration(labelText: '开始时间（年-月-日 时:分）'),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _end,
                decoration: const InputDecoration(
                  labelText: '结束时间（年-月-日 时:分）',
                  hintText: '时段 15 分钟–8 小时',
                ),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _address,
                decoration: const InputDecoration(labelText: '上门地址 *'),
                maxLength: 200,
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _assignee,
                decoration: const InputDecoration(labelText: '上门人（留空认工单负责人）'),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _note,
                decoration: const InputDecoration(labelText: '内部备注（选填）'),
                maxLines: 2,
                maxLength: 500,
              ),
              if (_error != null)
                Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: Text(
                    _error!,
                    style: const TextStyle(color: AppColors.danger),
                  ),
                ),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('取消'),
        ),
        ElevatedButton(onPressed: _submit, child: const Text('保存预约')),
      ],
    );
  }
}

class _ApprovalInput {
  final String type;
  final double? amount;
  final String reason;
  final String approverName;
  const _ApprovalInput({
    required this.type,
    required this.amount,
    required this.reason,
    required this.approverName,
  });
}

class _ApprovalDialog extends StatefulWidget {
  const _ApprovalDialog();
  @override
  State<_ApprovalDialog> createState() => _ApprovalDialogState();
}

class _ApprovalDialogState extends State<_ApprovalDialog> {
  String _type = ticketApprovalTypes.first;
  final _amount = TextEditingController();
  final _reason = TextEditingController();
  final _approver = TextEditingController();
  String? _error;

  @override
  void dispose() {
    _amount.dispose();
    _reason.dispose();
    _approver.dispose();
    super.dispose();
  }

  void _submit() {
    final needAmount = ticketApprovalAmountTypes.contains(_type);
    final amount = double.tryParse(_amount.text.trim());
    if (needAmount && (amount == null || amount < 0.01 || amount > 1000000)) {
      setState(() => _error = '$_type须填金额（0.01–100 万元）');
      return;
    }
    if (_reason.text.trim().length < 2) {
      setState(() => _error = '理由必填（至少 2 个字）');
      return;
    }
    if (_approver.text.trim().isEmpty) {
      setState(() => _error = '审批人必填，且不能是自己（禁止自批）');
      return;
    }
    Navigator.of(context).pop(
      _ApprovalInput(
        type: _type,
        amount: needAmount ? amount : null,
        reason: _reason.text.trim(),
        approverName: _approver.text.trim(),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final needAmount = ticketApprovalAmountTypes.contains(_type);
    return AlertDialog(
      title: const Text('申请工单审批'),
      content: SizedBox(
        width: 460,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              DropdownButtonFormField<String>(
                key: ValueKey(_type),
                initialValue: _type,
                decoration: const InputDecoration(labelText: '审批类型'),
                items: ticketApprovalTypes
                    .map((v) => DropdownMenuItem(value: v, child: Text(v)))
                    .toList(),
                onChanged: (v) {
                  if (v != null) setState(() => _type = v);
                },
              ),
              if (needAmount) ...[
                const SizedBox(height: 8),
                TextField(
                  controller: _amount,
                  decoration: const InputDecoration(labelText: '金额（元）*'),
                  keyboardType: const TextInputType.numberWithOptions(
                    decimal: true,
                  ),
                ),
              ],
              const SizedBox(height: 8),
              TextField(
                controller: _reason,
                decoration: const InputDecoration(labelText: '理由 *'),
                maxLines: 3,
                maxLength: 500,
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _approver,
                decoration: const InputDecoration(
                  labelText: '审批人（另一位同事）*',
                  hintText: '禁止自批，管理员同样不例外',
                ),
              ),
              if (_error != null)
                Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: Text(
                    _error!,
                    style: const TextStyle(color: AppColors.danger),
                  ),
                ),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('取消'),
        ),
        ElevatedButton(onPressed: _submit, child: const Text('提交申请')),
      ],
    );
  }
}
