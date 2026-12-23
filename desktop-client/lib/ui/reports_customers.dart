/// 报表与客户组界面（v0.19.0）：绩效报表/月度目标/运营
/// 简报/质检报表（统计页入口），客户组织/预约回访/跟进
/// 提醒（客户页入口），客户数据擦除（客户详情管理员入口）。
///
/// 权限与服务端一致：绩效/目标/简报普通客服只看自己，
/// 目标设定删除、组织维护归属、擦除仅管理员（界面按
/// isAdmin 收起写入口，服务端仍拦截）；质检报表仅管理员
/// 且过 aiQa 档位，标准版服务端拒绝原样展示。无样本
/// 指标显示「暂无样本」，未设目标不判未达标。擦除走
/// 预览→拦截/保账明示→输入姓名→二次确认，禁止自动重试。
library;

import 'package:flutter/material.dart';

import '../api/actions.dart';
import '../models/models.dart';
import '../theme/app_theme.dart';
import 'export_import.dart';

String _fmtTime(String? iso) {
  if (iso == null || iso.isEmpty) return '—';
  final t = DateTime.tryParse(iso)?.toLocal();
  if (t == null) return iso;
  String p(int n) => n.toString().padLeft(2, '0');
  return '${t.year}-${p(t.month)}-${p(t.day)} ${p(t.hour)}:${p(t.minute)}';
}

String _num(double? v, {String suffix = '', int digits = 1}) =>
    v == null ? '暂无样本' : '${v.toStringAsFixed(digits)}$suffix';

void _snack(BuildContext context, String msg) {
  if (!context.mounted) return;
  ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
}

Widget _dialogShell({
  required String title,
  required Widget child,
  List<Widget> actions = const [],
}) {
  return AlertDialog(
    title: Text(title),
    content: SizedBox(width: 760, child: child),
    actions: actions,
  );
}

Widget _errorBox(String error, VoidCallback onRetry) => Column(
  mainAxisSize: MainAxisSize.min,
  children: [
    Text('加载失败：$error', style: const TextStyle(color: AppColors.danger)),
    const SizedBox(height: 8),
    OutlinedButton(onPressed: onRetry, child: const Text('重试')),
  ],
);

const _hintStyle = TextStyle(fontSize: 12, color: AppColors.textHint);
const _subStyle = TextStyle(fontSize: 12, color: AppColors.textSecondary);

// ================= 客服绩效报表 =================

Future<void> showPerformanceDialog(BuildContext context, JuzhongApi api) =>
    showDialog<void>(
      context: context,
      builder: (_) => _PerformanceDialog(api: api),
    );

class _PerformanceDialog extends StatefulWidget {
  const _PerformanceDialog({required this.api});
  final JuzhongApi api;
  @override
  State<_PerformanceDialog> createState() => _PerformanceDialogState();
}

class _PerformanceDialogState extends State<_PerformanceDialog> {
  String _range = '7d';
  AgentPerformanceReport? _report;
  String? _error;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final r = await widget.api.agentPerformanceReport(range: _range);
      if (!mounted) return;
      setState(() {
        _report = r;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = '$e';
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final report = _report;
    return _dialogShell(
      title: '客服绩效报表',
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('关闭'),
        ),
      ],
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Wrap(
            spacing: 8,
            runSpacing: 8,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              SegmentedButton<String>(
                segments: const [
                  ButtonSegment(value: '7d', label: Text('近 7 天')),
                  ButtonSegment(value: '30d', label: Text('近 30 天')),
                  ButtonSegment(value: 'all', label: Text('全部')),
                ],
                selected: {_range},
                showSelectedIcon: false,
                onSelectionChanged: (s) {
                  setState(() => _range = s.first);
                  _load();
                },
              ),
              OutlinedButton.icon(
                onPressed: () => runCsvExport(
                  context,
                  () => widget.api.exportAgentPerformanceCsv(range: _range),
                  fallbackName: 'agent-performance.csv',
                ),
                icon: const Icon(Icons.download_outlined, size: 16),
                label: const Text('导出 CSV'),
              ),
              if (report != null)
                Text(
                  report.scope == 'all' ? '管理员看全员' : '只看你自己一行',
                  style: _hintStyle,
                ),
            ],
          ),
          const SizedBox(height: 12),
          if (_loading)
            const Padding(
              padding: EdgeInsets.all(24),
              child: Center(child: CircularProgressIndicator()),
            )
          else if (_error != null)
            _errorBox(_error!, _load)
          else if (report == null || report.rows.isEmpty)
            const Text('暂无绩效数据', style: _hintStyle)
          else
            Flexible(
              child: ListView.separated(
                shrinkWrap: true,
                itemCount: report.rows.length,
                separatorBuilder: (_, _) => const Divider(height: 1),
                itemBuilder: (_, i) {
                  final r = report.rows[i];
                  return ListTile(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    title: Text(
                      '${r.name}${r.isCurrentAgent ? '' : '（非现任坐席）'}',
                      style: const TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    subtitle: Text(
                      '接待 ${r.conversations}（已结束 ${r.closed}，'
                      '结束率 ${_num(r.closedRate, suffix: '%')}，'
                      '接待中 ${r.active}，待处理 ${r.pending}）· '
                      '消息 ${r.messages} · '
                      '平均首响 ${_num(r.avgFirstResponseSeconds, suffix: ' 秒')}'
                      '（样本 ${r.firstResponseCount}）· '
                      '满意度 ${_num(r.satisfactionAvg)}'
                      '（${r.satisfactionCount} 评）\n'
                      '工单 ${r.tickets}（未结 ${r.ticketsOpen}，'
                      '已解决 ${r.ticketsResolved}，'
                      'SLA 达成 ${_num(r.slaResolveRate, suffix: '%')}'
                      ' 样本 ${r.slaResolvedCount}）· '
                      '工时 ${r.ticketTimeMinutes} 分钟'
                      '（${r.ticketTimeLogCount} 条）· '
                      '工单满意度 ${_num(r.ticketSatisfactionAvg)}'
                      '（${r.ticketSatisfactionCount} 评）',
                      style: _subStyle,
                    ),
                  );
                },
              ),
            ),
          const SizedBox(height: 8),
          const Text('演示数据不计入；无样本指标显示暂无样本，不拿 0 冒充。', style: _hintStyle),
        ],
      ),
    );
  }
}

// ================= 月度绩效目标 =================

Future<void> showGoalsDialog(
  BuildContext context,
  JuzhongApi api, {
  required bool isAdmin,
}) => showDialog<void>(
  context: context,
  builder: (_) => _GoalsDialog(api: api, isAdmin: isAdmin),
);

class _GoalsDialog extends StatefulWidget {
  const _GoalsDialog({required this.api, required this.isAdmin});
  final JuzhongApi api;
  final bool isAdmin;
  @override
  State<_GoalsDialog> createState() => _GoalsDialogState();
}

class _GoalsDialogState extends State<_GoalsDialog> {
  final _month = TextEditingController();
  AgentGoalsResult? _report;
  String? _error;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _month.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final r = await widget.api.listAgentGoals(month: _month.text.trim());
      if (!mounted) return;
      setState(() {
        _report = r;
        if (_month.text.trim().isEmpty) _month.text = r.month;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = '$e';
        _loading = false;
      });
    }
  }

  String _metric(String label, AgentGoalMetric m, String unit) {
    if (m.target == null) {
      return '$label 未设目标（实际 ${_num(m.actual, suffix: unit)}）';
    }
    final met = m.met == null ? '暂无样本未判定' : (m.met! ? '已达标' : '未达标');
    return '$label 目标 ${_num(m.target, suffix: unit)} / '
        '实际 ${_num(m.actual, suffix: unit)} / '
        '达成 ${_num(m.attainment, suffix: '%')}（$met，样本 ${m.sampleCount}）';
  }

  Future<void> _edit(AgentGoalRow row) async {
    final conv = TextEditingController(
      text: row.conversations.target?.toInt().toString() ?? '',
    );
    final sat = TextEditingController(
      text: row.satisfaction.target?.toString() ?? '',
    );
    final first = TextEditingController(
      text: row.firstResponse.target?.toInt().toString() ?? '',
    );
    final sla = TextEditingController(text: row.sla.target?.toString() ?? '');
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('设定 ${row.name} ${_report?.month ?? ''} 目标'),
        content: SizedBox(
          width: 420,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Text('留空项不设目标，至少设一项；保存后站内通知本人。', style: _hintStyle),
              const SizedBox(height: 12),
              TextField(
                controller: conv,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(
                  labelText: '接待量目标（条）',
                  isDense: true,
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: sat,
                keyboardType: const TextInputType.numberWithOptions(
                  decimal: true,
                ),
                decoration: const InputDecoration(
                  labelText: '满意度目标（1–5）',
                  isDense: true,
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: first,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(
                  labelText: '平均首响目标（秒，越低越好）',
                  isDense: true,
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: sla,
                keyboardType: const TextInputType.numberWithOptions(
                  decimal: true,
                ),
                decoration: const InputDecoration(
                  labelText: '工单 SLA 达成率目标（%）',
                  isDense: true,
                ),
              ),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('取消'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('保存目标'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    int? parseInt(TextEditingController c) =>
        c.text.trim().isEmpty ? null : int.tryParse(c.text.trim());
    double? parseDouble(TextEditingController c) =>
        c.text.trim().isEmpty ? null : double.tryParse(c.text.trim());
    try {
      await widget.api.saveAgentGoal(
        agentName: row.name,
        month: _report?.month ?? _month.text.trim(),
        targetConversations: parseInt(conv),
        targetSatisfaction: parseDouble(sat),
        targetFirstResponseSeconds: parseInt(first),
        targetSlaRate: parseDouble(sla),
      );
      if (!mounted) return;
      _snack(context, '已保存 ${row.name} 的月度目标');
      await _load();
    } catch (e) {
      if (mounted) _snack(context, '保存目标失败：$e');
    }
  }

  Future<void> _delete(AgentGoalRow row) async {
    if (row.goalId == null) return;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('删除月度目标'),
        content: Text(
          '删除 ${row.name} ${_report?.month ?? ''} 的整行目标？删除后回到未设目标，并站内通知本人。',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('取消'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('确认删除'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    try {
      await widget.api.deleteAgentGoal(id: row.goalId!);
      if (!mounted) return;
      _snack(context, '已删除 ${row.name} 的月度目标');
      await _load();
    } catch (e) {
      if (mounted) _snack(context, '删除目标失败：$e');
    }
  }

  @override
  Widget build(BuildContext context) {
    final report = _report;
    return _dialogShell(
      title: '客服月度绩效目标',
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('关闭'),
        ),
      ],
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Wrap(
            spacing: 8,
            runSpacing: 8,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              SizedBox(
                width: 130,
                child: TextField(
                  controller: _month,
                  decoration: const InputDecoration(
                    labelText: '月份 YYYY-MM',
                    isDense: true,
                  ),
                  onSubmitted: (_) => _load(),
                ),
              ),
              OutlinedButton(onPressed: _load, child: const Text('查询')),
              OutlinedButton.icon(
                onPressed: () => runCsvExport(
                  context,
                  () =>
                      widget.api.exportAgentGoalsCsv(month: _month.text.trim()),
                  fallbackName: 'agent-goals.csv',
                ),
                icon: const Icon(Icons.download_outlined, size: 16),
                label: const Text('导出 CSV'),
              ),
              if (report != null)
                Text(
                  report.scope == 'all' ? '管理员看全员' : '只看你自己一行',
                  style: _hintStyle,
                ),
            ],
          ),
          const SizedBox(height: 12),
          if (_loading)
            const Padding(
              padding: EdgeInsets.all(24),
              child: Center(child: CircularProgressIndicator()),
            )
          else if (_error != null)
            _errorBox(_error!, _load)
          else if (report == null || report.rows.isEmpty)
            const Text('暂无目标数据', style: _hintStyle)
          else
            Flexible(
              child: ListView.separated(
                shrinkWrap: true,
                itemCount: report.rows.length,
                separatorBuilder: (_, _) => const Divider(height: 1),
                itemBuilder: (_, i) {
                  final r = report.rows[i];
                  return ListTile(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    title: Text(
                      '${r.name}${r.goalId == null ? '（未设目标）' : ''}',
                      style: const TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    subtitle: Text(
                      '${_metric('接待量', r.conversations, ' 条')}\n'
                      '${_metric('满意度', r.satisfaction, ' 分')} · '
                      '${_metric('平均首响', r.firstResponse, ' 秒')}\n'
                      '${_metric('工单 SLA', r.sla, '%')}'
                      '${r.createdBy.isEmpty ? '' : ' · 设定人 ${r.createdBy}'}',
                      style: _subStyle,
                    ),
                    trailing: widget.isAdmin
                        ? Wrap(
                            spacing: 4,
                            children: [
                              TextButton(
                                onPressed: () => _edit(r),
                                child: const Text('设定'),
                              ),
                              if (r.goalId != null)
                                TextButton(
                                  onPressed: () => _delete(r),
                                  child: const Text('删除'),
                                ),
                            ],
                          )
                        : null,
                  );
                },
              ),
            ),
        ],
      ),
    );
  }
}

// ================= 每日运营简报 =================

Future<void> showDigestDialog(BuildContext context, JuzhongApi api) =>
    showDialog<void>(
      context: context,
      builder: (_) => _DigestDialog(api: api),
    );

class _DigestDialog extends StatefulWidget {
  const _DigestDialog({required this.api});
  final JuzhongApi api;
  @override
  State<_DigestDialog> createState() => _DigestDialogState();
}

class _DigestDialogState extends State<_DigestDialog> {
  ReportDigestSubscription? _sub;
  ReportDigestPreview? _preview;
  final _sendTime = TextEditingController(text: '09:00');
  bool _enabled = false;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _sendTime.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final sub = await widget.api.getReportDigestSubscription();
      final preview = await widget.api.previewReportDigest();
      if (!mounted) return;
      setState(() {
        _sub = sub;
        _preview = preview;
        _enabled = sub.enabled;
        _sendTime.text = sub.sendTime;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = '$e';
        _loading = false;
      });
    }
  }

  Future<void> _save() async {
    try {
      final sub = await widget.api.saveReportDigestSubscription(
        enabled: _enabled,
        sendTime: _sendTime.text.trim(),
      );
      if (!mounted) return;
      setState(() => _sub = sub);
      _snack(context, _enabled ? '已开启每日运营简报（站内通知）' : '已取消简报订阅');
    } catch (e) {
      if (mounted) _snack(context, '保存订阅失败：$e');
    }
  }

  @override
  Widget build(BuildContext context) {
    final sub = _sub;
    final preview = _preview;
    return _dialogShell(
      title: '每日运营简报',
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('关闭'),
        ),
        ElevatedButton(
          onPressed: _loading ? null : _save,
          child: const Text('保存订阅'),
        ),
      ],
      child: _loading
          ? const Padding(
              padding: EdgeInsets.all(24),
              child: Center(child: CircularProgressIndicator()),
            )
          : _error != null
          ? _errorBox(_error!, _load)
          : Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  sub?.scope == 'team' ? '管理员团队口径' : '本人待办口径',
                  style: _subStyle,
                ),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('开启每日简报（站内通知）'),
                  subtitle: const Text(
                    '到点由通知轮询生成，不发邮件/短信；停机多日不补历史',
                    style: _hintStyle,
                  ),
                  value: _enabled,
                  onChanged: (v) => setState(() => _enabled = v),
                ),
                Row(
                  children: [
                    SizedBox(
                      width: 150,
                      child: TextField(
                        controller: _sendTime,
                        decoration: const InputDecoration(
                          labelText: '发送时刻 HH:MM',
                          isDense: true,
                        ),
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Text(
                        '时区 ${sub?.timezone ?? 'Asia/Shanghai'}'
                        '${(sub?.lastDigestDate ?? '').isEmpty ? '' : ' · 上次生成 ${sub!.lastDigestDate}'}',
                        style: _hintStyle,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 16),
                const Text(
                  '今日预览（只读，不发送）',
                  style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
                ),
                const SizedBox(height: 6),
                if (preview != null)
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: AppColors.draftBg,
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(
                      '${preview.title} · ${preview.date}\n${preview.body}',
                      style: _subStyle,
                    ),
                  ),
              ],
            ),
    );
  }
}

// ================= 服务评分质检报表 =================

Future<void> showQualityDialog(BuildContext context, JuzhongApi api) =>
    showDialog<void>(
      context: context,
      builder: (_) => _QualityDialog(api: api),
    );

class _QualityDialog extends StatefulWidget {
  const _QualityDialog({required this.api});
  final JuzhongApi api;
  @override
  State<_QualityDialog> createState() => _QualityDialogState();
}

class _QualityDialogState extends State<_QualityDialog> {
  final _agent = TextEditingController();
  final _group = TextEditingController();
  final _from = TextEditingController();
  final _to = TextEditingController();
  QualityReport? _report;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _agent.dispose();
    _group.dispose();
    _from.dispose();
    _to.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final r = await widget.api.getQualityReport(
        agent: _agent.text.trim(),
        group: _group.text.trim(),
        from: _from.text.trim(),
        to: _to.text.trim(),
      );
      if (!mounted) return;
      setState(() {
        _report = r;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = '$e';
        _loading = false;
      });
    }
  }

  String _rowText(QualityReportSection r) =>
      '总数 ${r.total}（已复核 ${r.reviewed}，待复核 ${r.pending}）· '
      '均分 ${_num(r.avgScore)} · '
      '解决率 ${_num(r.resolvedRate, suffix: '%')}'
      '（${r.resolvedCount}/${r.resolvedTotal}）· '
      '敏感词命中 ${r.sensitiveHitCount} · '
      '分布 ${[for (var i = 1; i <= 5; i++) '$i分 ${r.distribution['$i'] ?? 0}'].join(' ')}';

  @override
  Widget build(BuildContext context) {
    final report = _report;
    return _dialogShell(
      title: '服务评分质检报表',
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('关闭'),
        ),
      ],
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text(
            '仅管理员且需专业版质检档位；客服/技能组精确匹配，日期可填 YYYY-MM-DD，空为不限。',
            style: _hintStyle,
          ),
          const SizedBox(height: 10),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              SizedBox(
                width: 150,
                child: TextField(
                  controller: _agent,
                  decoration: const InputDecoration(
                    labelText: '客服（精确）',
                    isDense: true,
                  ),
                ),
              ),
              SizedBox(
                width: 150,
                child: TextField(
                  controller: _group,
                  decoration: const InputDecoration(
                    labelText: '技能组（精确）',
                    isDense: true,
                  ),
                ),
              ),
              SizedBox(
                width: 150,
                child: TextField(
                  controller: _from,
                  decoration: const InputDecoration(
                    labelText: '开始日期',
                    isDense: true,
                  ),
                ),
              ),
              SizedBox(
                width: 150,
                child: TextField(
                  controller: _to,
                  decoration: const InputDecoration(
                    labelText: '结束日期',
                    isDense: true,
                  ),
                ),
              ),
              OutlinedButton(onPressed: _load, child: const Text('查询')),
              OutlinedButton.icon(
                onPressed: () => runCsvExport(
                  context,
                  () => widget.api.exportQualityReportCsv(
                    agent: _agent.text.trim(),
                    group: _group.text.trim(),
                    from: _from.text.trim(),
                    to: _to.text.trim(),
                  ),
                  fallbackName: 'quality-report.csv',
                  extraNote: '（含访客名与评语，请妥善保管）',
                ),
                icon: const Icon(Icons.download_outlined, size: 16),
                label: const Text('导出明细 CSV'),
              ),
            ],
          ),
          const SizedBox(height: 12),
          if (_loading)
            const Padding(
              padding: EdgeInsets.all(24),
              child: Center(child: CircularProgressIndicator()),
            )
          else if (_error != null)
            _errorBox(_error!, _load)
          else if (report != null)
            Flexible(
              child: ListView(
                shrinkWrap: true,
                children: [
                  Text(
                    '总体：${_rowText(report.overall)}',
                    style: const TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 12),
                  const Text(
                    '按客服',
                    style: TextStyle(fontWeight: FontWeight.w600),
                  ),
                  if (report.byAgent.isEmpty)
                    const Text('暂无数据', style: _hintStyle),
                  for (final r in report.byAgent)
                    ListTile(
                      dense: true,
                      contentPadding: EdgeInsets.zero,
                      title: Text(r.name, style: const TextStyle(fontSize: 13)),
                      subtitle: Text(_rowText(r), style: _subStyle),
                    ),
                  const SizedBox(height: 8),
                  const Text(
                    '按技能组',
                    style: TextStyle(fontWeight: FontWeight.w600),
                  ),
                  if (report.byGroup.isEmpty)
                    const Text('暂无数据', style: _hintStyle),
                  for (final r in report.byGroup)
                    ListTile(
                      dense: true,
                      contentPadding: EdgeInsets.zero,
                      title: Text(r.name, style: const TextStyle(fontSize: 13)),
                      subtitle: Text(_rowText(r), style: _subStyle),
                    ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}

// ================= 客户组织 =================

/// 返回筛选组织 id：null=不改筛选，0=全部，-1=未归属，
/// 正数=指定组织。
Future<int?> showOrganizationsDialog(
  BuildContext context,
  JuzhongApi api, {
  required bool isAdmin,
}) => showDialog<int>(
  context: context,
  builder: (_) => _OrganizationsDialog(api: api, isAdmin: isAdmin),
);

class _OrganizationsDialog extends StatefulWidget {
  const _OrganizationsDialog({required this.api, required this.isAdmin});
  final JuzhongApi api;
  final bool isAdmin;
  @override
  State<_OrganizationsDialog> createState() => _OrganizationsDialogState();
}

class _OrganizationsDialogState extends State<_OrganizationsDialog> {
  final _search = TextEditingController();
  CustomerOrganizationsResult? _result;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final r = await widget.api.listCustomerOrganizations(
        search: _search.text.trim(),
      );
      if (!mounted) return;
      setState(() {
        _result = r;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = '$e';
        _loading = false;
      });
    }
  }

  Future<void> _edit([CustomerOrganization? org]) async {
    final name = TextEditingController(text: org?.name ?? '');
    final note = TextEditingController(text: org?.note ?? '');
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(org == null ? '新建客户组织' : '编辑客户组织'),
        content: SizedBox(
          width: 420,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: name,
                decoration: const InputDecoration(
                  labelText: '组织（公司）名称',
                  isDense: true,
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: note,
                maxLines: 3,
                decoration: const InputDecoration(
                  labelText: '备注',
                  isDense: true,
                ),
              ),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('取消'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('保存'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    try {
      await widget.api.saveCustomerOrganization(
        id: org?.id,
        name: name.text.trim(),
        note: note.text.trim(),
      );
      if (!mounted) return;
      _snack(context, '客户组织已保存');
      await _load();
    } catch (e) {
      if (mounted) _snack(context, '保存组织失败：$e');
    }
  }

  Future<void> _delete(CustomerOrganization org) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('删除客户组织'),
        content: Text(
          '删除组织「${org.name}」？只解除 ${org.memberCount} 位客户的归属，'
          '不删客户、会话或工单任何数据。',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('取消'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('确认删除'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    try {
      final r = await widget.api.deleteCustomerOrganization(id: org.id);
      if (!mounted) return;
      _snack(context, '已删除组织，解除 ${r.removedMembers} 位客户归属');
      await _load();
    } catch (e) {
      if (mounted) _snack(context, '删除组织失败：$e');
    }
  }

  @override
  Widget build(BuildContext context) {
    final result = _result;
    return _dialogShell(
      title: '客户组织（公司）',
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('关闭'),
        ),
      ],
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Wrap(
            spacing: 8,
            runSpacing: 8,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              SizedBox(
                width: 240,
                child: TextField(
                  controller: _search,
                  decoration: const InputDecoration(
                    hintText: '搜索组织名 / 备注',
                    prefixIcon: Icon(Icons.search, size: 18),
                    isDense: true,
                  ),
                  onSubmitted: (_) => _load(),
                ),
              ),
              OutlinedButton(onPressed: _load, child: const Text('查询')),
              if (widget.isAdmin)
                ElevatedButton.icon(
                  onPressed: () => _edit(),
                  icon: const Icon(Icons.add, size: 16),
                  label: const Text('新建组织'),
                ),
              TextButton(
                onPressed: () => Navigator.pop(context, 0),
                child: const Text('筛选：全部客户'),
              ),
              TextButton(
                onPressed: () => Navigator.pop(context, -1),
                child: Text(
                  '筛选：未归属${result == null ? '' : '（${result.unassignedCount}）'}',
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          if (result != null)
            Text(
              '共 ${result.total} 个组织 · 客户总数 ${result.customerTotal} · '
              '未归属 ${result.unassignedCount}'
              '${result.truncated ? ' · 组织超过 500 个，只显示前 500' : ''}'
              '${widget.isAdmin ? '' : ' · 维护与归属仅管理员'}',
              style: _hintStyle,
            ),
          const SizedBox(height: 8),
          if (_loading)
            const Padding(
              padding: EdgeInsets.all(24),
              child: Center(child: CircularProgressIndicator()),
            )
          else if (_error != null)
            _errorBox(_error!, _load)
          else if (result == null || result.items.isEmpty)
            const Text('暂无客户组织（管理员新建后在客户详情归入）', style: _hintStyle)
          else
            Flexible(
              child: ListView.separated(
                shrinkWrap: true,
                itemCount: result.items.length,
                separatorBuilder: (_, _) => const Divider(height: 1),
                itemBuilder: (_, i) {
                  final o = result.items[i];
                  return ListTile(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    title: Text(
                      o.name,
                      style: const TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    subtitle: Text(
                      '联系人 ${o.memberCount} · 会话 ${o.conversationCount}'
                      '（进行中 ${o.openCount}，未读 ${o.unread}）· '
                      '满意度 ${_num(o.avgSatisfaction)}'
                      '（${o.satisfactionCount} 评）· '
                      '最近活跃 ${_fmtTime(o.lastActiveAt)}'
                      '${o.note.isEmpty ? '' : '\n${o.note}'}',
                      style: _subStyle,
                    ),
                    trailing: Wrap(
                      spacing: 4,
                      children: [
                        TextButton(
                          onPressed: () => Navigator.pop(context, o.id),
                          child: const Text('按此筛选'),
                        ),
                        if (widget.isAdmin) ...[
                          TextButton(
                            onPressed: () => _edit(o),
                            child: const Text('编辑'),
                          ),
                          TextButton(
                            onPressed: () => _delete(o),
                            child: const Text('删除'),
                          ),
                        ],
                      ],
                    ),
                  );
                },
              ),
            ),
        ],
      ),
    );
  }
}

// ================= 预约回访 =================

Future<void> showCallbackRequestsDialog(
  BuildContext context,
  JuzhongApi api, {
  required bool isAdmin,
  required String agentName,
  ValueChanged<int>? onOpenConversation,
}) => showDialog<void>(
  context: context,
  builder: (_) => _CallbackRequestsDialog(
    api: api,
    isAdmin: isAdmin,
    agentName: agentName,
    onOpenConversation: onOpenConversation,
  ),
);

class _CallbackRequestsDialog extends StatefulWidget {
  const _CallbackRequestsDialog({
    required this.api,
    required this.isAdmin,
    required this.agentName,
    this.onOpenConversation,
  });
  final JuzhongApi api;
  final bool isAdmin;
  final String agentName;
  final ValueChanged<int>? onOpenConversation;
  @override
  State<_CallbackRequestsDialog> createState() =>
      _CallbackRequestsDialogState();
}

class _CallbackRequestsDialogState extends State<_CallbackRequestsDialog> {
  String _status = 'active';
  bool _mineOnly = false;
  final _search = TextEditingController();
  CallbackRequestsResult? _result;
  bool _loading = true;
  String? _error;

  static const _statusLabels = {
    'active': '待处理',
    'pending': '待认领',
    'claimed': '已认领',
    'done': '已完成',
    'cancelled': '已取消',
    'all': '全部',
  };

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final r = await widget.api.listCallbackRequests(
        status: _status,
        mineOnly: _mineOnly,
        search: _search.text.trim(),
      );
      if (!mounted) return;
      setState(() {
        _result = r;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = '$e';
        _loading = false;
      });
    }
  }

  Future<void> _act(String label, Future<dynamic> Function() fn) async {
    try {
      await fn();
      if (!mounted) return;
      _snack(context, label);
      await _load();
    } catch (e) {
      if (mounted) _snack(context, '操作失败：$e');
    }
  }

  Future<void> _complete(CallbackRequest item) async {
    final outcome = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('完成预约回访'),
        content: SizedBox(
          width: 420,
          child: TextField(
            controller: outcome,
            maxLines: 3,
            decoration: const InputDecoration(
              labelText: '回访结果（选填）',
              hintText: '如：已电话沟通报价',
              isDense: true,
            ),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('取消'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('标记完成'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    await _act(
      '已完成回访',
      () => widget.api.completeCallbackRequest(
        id: item.id,
        outcome: outcome.text.trim(),
      ),
    );
  }

  Future<void> _cancel(CallbackRequest item) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('取消预约回访'),
        content: Text('取消 ${item.visitorName} 的预约回访？取消后聊天里会留系统消息告知访客。'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('不取消'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('确认取消'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    await _act(
      '已取消预约回访',
      () => widget.api.cancelCallbackRequest(
        conversationId: item.conversationId,
        id: item.id,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final result = _result;
    return _dialogShell(
      title: '预约回访',
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('关闭'),
        ),
      ],
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Wrap(
            spacing: 8,
            runSpacing: 8,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              DropdownButton<String>(
                value: _status,
                underline: const SizedBox.shrink(),
                items: [
                  for (final e in _statusLabels.entries)
                    DropdownMenuItem(value: e.key, child: Text(e.value)),
                ],
                onChanged: (v) {
                  setState(() => _status = v ?? 'active');
                  _load();
                },
              ),
              FilterChip(
                label: const Text('只看我认领的'),
                selected: _mineOnly,
                onSelected: (v) {
                  setState(() => _mineOnly = v);
                  _load();
                },
              ),
              SizedBox(
                width: 220,
                child: TextField(
                  controller: _search,
                  decoration: const InputDecoration(
                    hintText: '搜索访客 / 联系方式 / 主题 / 认领人',
                    isDense: true,
                  ),
                  onSubmitted: (_) => _load(),
                ),
              ),
              OutlinedButton(onPressed: _load, child: const Text('查询')),
            ],
          ),
          const SizedBox(height: 8),
          if (result != null)
            Text(
              '待认领 ${result.pending} · 已认领 ${result.claimed} · '
              '逾期 ${result.overdue} · 我认领 ${result.mine} · '
              '当前筛选共 ${result.total} 条'
              '${result.truncated ? '（只显示前 100 条）' : ''}。'
              '待认领联系方式全员可见，认领后对非认领客服脱敏。',
              style: _hintStyle,
            ),
          const SizedBox(height: 8),
          if (_loading)
            const Padding(
              padding: EdgeInsets.all(24),
              child: Center(child: CircularProgressIndicator()),
            )
          else if (_error != null)
            _errorBox(_error!, _load)
          else if (result == null || result.items.isEmpty)
            const Text('暂无预约回访', style: _hintStyle)
          else
            Flexible(
              child: ListView.separated(
                shrinkWrap: true,
                itemCount: result.items.length,
                separatorBuilder: (_, _) => const Divider(height: 1),
                itemBuilder: (_, i) {
                  final item = result.items[i];
                  final mine =
                      item.claimedBy == widget.agentName &&
                      widget.agentName.isNotEmpty;
                  final canHandle = mine || widget.isAdmin;
                  return ListTile(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    title: Text(
                      '${item.visitorName} · ${_statusLabels[item.status] ?? item.status}'
                      '${item.overdue ? ' · 已逾期' : ''}',
                      style: TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                        color: item.overdue ? AppColors.danger : null,
                      ),
                    ),
                    subtitle: Text(
                      '期望 ${_fmtTime(item.preferredAt)} · '
                      '联系方式 ${item.contact.isEmpty ? '—' : item.contact}'
                      '${item.topic.isEmpty ? '' : ' · ${item.topic}'}'
                      '${item.claimedBy.isEmpty ? '' : ' · 认领人 ${item.claimedBy}'}'
                      '${item.outcome.isEmpty ? '' : '\n结果：${item.outcome}'}',
                      style: _subStyle,
                    ),
                    trailing: Wrap(
                      spacing: 4,
                      children: [
                        if (widget.onOpenConversation != null)
                          TextButton(
                            onPressed: () {
                              Navigator.pop(context);
                              widget.onOpenConversation!(item.conversationId);
                            },
                            child: const Text('打开会话'),
                          ),
                        if (item.status == 'pending') ...[
                          TextButton(
                            onPressed: () => _act(
                              '已认领回访',
                              () =>
                                  widget.api.claimCallbackRequest(id: item.id),
                            ),
                            child: const Text('认领'),
                          ),
                          if (widget.isAdmin)
                            TextButton(
                              onPressed: () => _cancel(item),
                              child: const Text('取消'),
                            ),
                        ],
                        if (item.status == 'claimed' && canHandle) ...[
                          TextButton(
                            onPressed: () => _complete(item),
                            child: const Text('完成'),
                          ),
                          TextButton(
                            onPressed: () => _act(
                              '已释放回待认领池',
                              () => widget.api.releaseCallbackRequest(
                                id: item.id,
                              ),
                            ),
                            child: const Text('释放'),
                          ),
                          TextButton(
                            onPressed: () => _cancel(item),
                            child: const Text('取消'),
                          ),
                        ],
                      ],
                    ),
                  );
                },
              ),
            ),
        ],
      ),
    );
  }
}

// ================= 跟进提醒 =================

Future<void> showRemindersDialog(
  BuildContext context,
  JuzhongApi api, {
  ValueChanged<int>? onOpenConversation,
}) => showDialog<void>(
  context: context,
  builder: (_) =>
      _RemindersDialog(api: api, onOpenConversation: onOpenConversation),
);

class _RemindersDialog extends StatefulWidget {
  const _RemindersDialog({required this.api, this.onOpenConversation});
  final JuzhongApi api;
  final ValueChanged<int>? onOpenConversation;
  @override
  State<_RemindersDialog> createState() => _RemindersDialogState();
}

class _RemindersDialogState extends State<_RemindersDialog> {
  MyRemindersResult? _result;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final r = await widget.api.listMyReminders();
      if (!mounted) return;
      setState(() {
        _result = r;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = '$e';
        _loading = false;
      });
    }
  }

  Future<void> _setReminder() async {
    final convId = TextEditingController();
    final note = TextEditingController();
    var hours = 24;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          title: const Text('新建跟进提醒'),
          content: SizedBox(
            width: 420,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: convId,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(
                    labelText: '会话编号',
                    hintText: '在会话列表/客户历史会话里看 #编号',
                    isDense: true,
                  ),
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<int>(
                  initialValue: hours,
                  decoration: const InputDecoration(
                    labelText: '提醒时间',
                    isDense: true,
                  ),
                  items: const [
                    DropdownMenuItem(value: 1, child: Text('1 小时后')),
                    DropdownMenuItem(value: 4, child: Text('4 小时后')),
                    DropdownMenuItem(value: 24, child: Text('明天此时')),
                    DropdownMenuItem(value: 72, child: Text('3 天后')),
                    DropdownMenuItem(value: 168, child: Text('7 天后')),
                  ],
                  onChanged: (v) => setLocal(() => hours = v ?? 24),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: note,
                  maxLines: 2,
                  decoration: const InputDecoration(
                    labelText: '提醒备注（选填）',
                    isDense: true,
                  ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('取消'),
            ),
            ElevatedButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('设置提醒'),
            ),
          ],
        ),
      ),
    );
    if (ok != true || !mounted) return;
    final id = int.tryParse(convId.text.trim()) ?? 0;
    if (id <= 0) {
      _snack(context, '请填写正确的会话编号');
      return;
    }
    try {
      await widget.api.setConversationReminder(
        conversationId: id,
        remindAt: DateTime.now()
            .add(Duration(hours: hours))
            .toUtc()
            .toIso8601String(),
        note: note.text.trim(),
      );
      if (!mounted) return;
      _snack(context, '跟进提醒已设置');
      await _load();
    } catch (e) {
      if (mounted) _snack(context, '设置提醒失败：$e');
    }
  }

  Future<void> _completeReminder(ConversationReminder item) async {
    try {
      await widget.api.completeConversationReminder(id: item.id);
      if (!mounted) return;
      _snack(context, '提醒已完成');
      await _load();
    } catch (e) {
      if (mounted) _snack(context, '操作失败：$e');
    }
  }

  Future<void> _cancelReminder(ConversationReminder item) async {
    try {
      await widget.api.cancelConversationReminder(
        conversationId: item.conversationId,
      );
      if (!mounted) return;
      _snack(context, '提醒已取消');
      await _load();
    } catch (e) {
      if (mounted) _snack(context, '操作失败：$e');
    }
  }

  @override
  Widget build(BuildContext context) {
    final result = _result;
    return _dialogShell(
      title: '我的跟进提醒',
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('关闭'),
        ),
      ],
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Wrap(
            spacing: 8,
            runSpacing: 8,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              ElevatedButton.icon(
                onPressed: _setReminder,
                icon: const Icon(Icons.add_alert_outlined, size: 16),
                label: const Text('新建提醒'),
              ),
              if (result != null)
                Text(
                  '未完成 ${result.total} 条 · 已到期 ${result.dueCount} 条'
                  '${result.truncated ? ' · 只显示前 100 条' : ''}。'
                  '只看自己的提醒，到期站内通知本人。',
                  style: _hintStyle,
                ),
            ],
          ),
          const SizedBox(height: 8),
          if (_loading)
            const Padding(
              padding: EdgeInsets.all(24),
              child: Center(child: CircularProgressIndicator()),
            )
          else if (_error != null)
            _errorBox(_error!, _load)
          else if (result == null || result.items.isEmpty)
            const Text('暂无未完成提醒', style: _hintStyle)
          else
            Flexible(
              child: ListView.separated(
                shrinkWrap: true,
                itemCount: result.items.length,
                separatorBuilder: (_, _) => const Divider(height: 1),
                itemBuilder: (_, i) {
                  final item = result.items[i];
                  return ListTile(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    title: Text(
                      '#${item.conversationId} ${item.visitorName}'
                      '${item.due ? ' · 已到期' : ''}',
                      style: TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                        color: item.due ? AppColors.danger : null,
                      ),
                    ),
                    subtitle: Text(
                      '提醒 ${_fmtTime(item.remindAt)} · 会话状态 '
                      '${item.conversationStatus}'
                      '${item.note.isEmpty ? '' : '\n${item.note}'}',
                      style: _subStyle,
                    ),
                    trailing: Wrap(
                      spacing: 4,
                      children: [
                        if (widget.onOpenConversation != null)
                          TextButton(
                            onPressed: () {
                              Navigator.pop(context);
                              widget.onOpenConversation!(item.conversationId);
                            },
                            child: const Text('打开会话'),
                          ),
                        TextButton(
                          onPressed: () => _completeReminder(item),
                          child: const Text('完成'),
                        ),
                        TextButton(
                          onPressed: () => _cancelReminder(item),
                          child: const Text('取消'),
                        ),
                      ],
                    ),
                  );
                },
              ),
            ),
        ],
      ),
    );
  }
}

// ================= 客户数据擦除（高风险） =================

/// 管理员擦除客户数据：先预览计数/拦截/保账，再输入客户
/// 姓名二次确认。返回 true 表示已擦除。禁止自动重试。
Future<bool> showEraseCustomerDialog(
  BuildContext context,
  JuzhongApi api, {
  required String customerKey,
}) async {
  final erased = await showDialog<bool>(
    context: context,
    barrierDismissible: false,
    builder: (_) => _EraseCustomerDialog(api: api, customerKey: customerKey),
  );
  return erased ?? false;
}

class _EraseCustomerDialog extends StatefulWidget {
  const _EraseCustomerDialog({required this.api, required this.customerKey});
  final JuzhongApi api;
  final String customerKey;
  @override
  State<_EraseCustomerDialog> createState() => _EraseCustomerDialogState();
}

class _EraseCustomerDialogState extends State<_EraseCustomerDialog> {
  CustomerErasure? _preview;
  final _confirmName = TextEditingController();
  bool _loading = true;
  bool _erasing = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _confirmName.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final p = await widget.api.previewCustomerErasure(
        customerKey: widget.customerKey,
      );
      if (!mounted) return;
      setState(() {
        _preview = p;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = '$e';
        _loading = false;
      });
    }
  }

  Future<void> _erase() async {
    final preview = _preview;
    if (preview == null || preview.blockers.isNotEmpty) return;
    final ok = await showDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (ctx) => AlertDialog(
        title: const Text('最后确认：擦除客户数据'),
        content: Text(
          '将永久擦除客户「${preview.name}」的会话、消息、工单等数据，'
          '不可撤销。已结清财务记录与黑名单按保账/防滥用保留，'
          '既有备份不回写、随保留轮换过期。确认擦除？',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('不擦除'),
          ),
          ElevatedButton(
            style: ElevatedButton.styleFrom(
              backgroundColor: AppColors.danger,
              foregroundColor: Colors.white,
            ),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('确认擦除'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    setState(() => _erasing = true);
    try {
      final result = await widget.api.eraseCustomerData(
        customerKey: widget.customerKey,
        confirmName: _confirmName.text.trim(),
      );
      if (!mounted) return;
      _snack(
        context,
        '已擦除客户数据：会话 ${result.counts['conversations'] ?? 0}、'
        '消息 ${result.counts['messages'] ?? 0}、'
        '工单 ${result.counts['tickets'] ?? 0}',
      );
      Navigator.pop(context, true);
    } catch (e) {
      if (!mounted) return;
      setState(() => _erasing = false);
      _snack(context, '擦除失败，未自动重试：$e');
    }
  }

  @override
  Widget build(BuildContext context) {
    final preview = _preview;
    return _dialogShell(
      title: '擦除客户数据（不可撤销）',
      actions: [
        TextButton(
          onPressed: _erasing ? null : () => Navigator.pop(context, false),
          child: const Text('取消'),
        ),
        ElevatedButton(
          style: ElevatedButton.styleFrom(
            backgroundColor: AppColors.danger,
            foregroundColor: Colors.white,
          ),
          onPressed:
              preview == null ||
                  preview.blockers.isNotEmpty ||
                  _confirmName.text.trim().isEmpty ||
                  _erasing
              ? null
              : _erase,
          child: Text(_erasing ? '擦除中…' : '擦除客户数据'),
        ),
      ],
      child: _loading
          ? const Padding(
              padding: EdgeInsets.all(24),
              child: Center(child: CircularProgressIndicator()),
            )
          : _error != null
          ? _errorBox(_error!, _load)
          : preview == null
          ? const Text('暂无预览', style: _hintStyle)
          : SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    '客户：${preview.name}。以下为将删除范围（只读预览，尚未删除）：',
                    style: const TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    children: [
                      for (final e in CustomerErasure.countLabels.entries)
                        if ((preview.counts[e.key] ?? 0) > 0)
                          Chip(
                            label: Text(
                              '${e.value} ${preview.counts[e.key]}',
                              style: const TextStyle(fontSize: 12),
                            ),
                            visualDensity: VisualDensity.compact,
                          ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  if (preview.blockers.isNotEmpty)
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: AppColors.dangerBg,
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(color: AppColors.danger),
                      ),
                      child: Text(
                        '暂不能擦除：${preview.blockers.join('；')}。'
                        '处理完拦截项后重新预览。',
                        style: const TextStyle(
                          fontSize: 12,
                          color: AppColors.danger,
                        ),
                      ),
                    ),
                  const SizedBox(height: 8),
                  Text(
                    '保留不删：已结清财务记录 ${preview.financeRetained} 条、'
                    '黑名单 ${preview.blocklistRetained} 条。'
                    '既有备份不回写，随保留轮换过期；恢复旧备份可能带回数据。',
                    style: _subStyle,
                  ),
                  const SizedBox(height: 14),
                  TextField(
                    controller: _confirmName,
                    enabled: preview.blockers.isEmpty && !_erasing,
                    decoration: InputDecoration(
                      labelText: '输入客户姓名确认（${preview.name}）',
                      isDense: true,
                    ),
                    onChanged: (_) => setState(() {}),
                  ),
                ],
              ),
            ),
    );
  }
}
