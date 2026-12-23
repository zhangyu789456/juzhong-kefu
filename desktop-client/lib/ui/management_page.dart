/// 管理页（客户端 v0.10.0 管理类补齐，v0.13.0 增合规台账
/// 五页签见 compliance_tabs.dart）：质检申诉复议、客服
/// 请假与代班、每日运营简报订阅、客服月度绩效目标、成员
/// 邀请链接。动作名与权限逐项核对服务端 v4.9.8：
/// - 质检申诉（v4.6.6，专业版 AI 质检）：本人看自己接待的
///   质检并在 7 天内申诉一次；管理员看申诉队列并裁定
///   （维持原判/改判，禁止自裁由服务端校验）。
/// - 请假代班（v4.6.7，全档位）：本人登记/取消自己的，
///   管理员可代登记/取消全员；理由只对本人与管理员下发。
/// - 运营简报（v4.7.2，全档位）：每人订阅自己的，站内
///   通知送达，不发邮件/短信，不冒充外部送达。
/// - 绩效目标（v4.7.4，全档位）：管理员逐人设定/删除，
///   普通客服只看自己一行；无样本显示暂无样本不写 0。
/// - 成员邀请（v4.9.3，仅管理员）：生成一次性限时链接，
///   令牌明文只显示一次，复制后私下转交；系统不自动发
///   邮件/短信。受邀人打开链接自设密码开通，日常登录
///   仍只输账号密码。
///
/// 微信/QQ 登录与在线支付未配置状态不变，本页不涉及。
library;

import 'dart:convert';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../api/actions.dart';
import '../api/api_client.dart';
import '../models/models.dart';
import '../theme/app_theme.dart';
import 'admin_ops_tabs.dart';
import 'compliance_tabs.dart';
import 'workbench_advanced.dart';

String _fmt(DateTime? dt) {
  if (dt == null) return '—';
  final l = dt.toLocal();
  String two(int n) => n.toString().padLeft(2, '0');
  return '${l.year}-${two(l.month)}-${two(l.day)} '
      '${two(l.hour)}:${two(l.minute)}';
}

void _snack(BuildContext context, String message) {
  ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(message)));
}

String _errText(Object e) => e is ApiException ? e.message : '操作失败：$e';

Future<bool> _confirm(
  BuildContext context, {
  required String title,
  required String content,
  String confirmLabel = '确定',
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
          child: Text(confirmLabel),
        ),
      ],
    ),
  );
  return ok ?? false;
}

class _ErrorStrip extends StatelessWidget {
  const _ErrorStrip({required this.message, required this.onRetry});

  final String message;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(
        color: AppColors.dangerBg,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: AppColors.danger),
      ),
      child: Row(
        children: [
          const Icon(Icons.error_outline, size: 16, color: AppColors.danger),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              message,
              style: const TextStyle(fontSize: 14, color: AppColors.danger),
            ),
          ),
          TextButton(onPressed: onRetry, child: const Text('重试')),
        ],
      ),
    );
  }
}

class _Chip extends StatelessWidget {
  const _Chip(this.label, {this.color = AppColors.infoGrayBlue});

  final String label;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: color.withValues(alpha: 0.5)),
      ),
      child: Text(label, style: TextStyle(fontSize: 12, color: color)),
    );
  }
}

class ManagementPage extends StatefulWidget {
  const ManagementPage({
    super.key,
    required this.api,
    required this.isAdmin,
    required this.agentName,
  });

  final JuzhongApi api;
  final bool isAdmin;
  final String agentName;

  @override
  State<ManagementPage> createState() => _ManagementPageState();
}

class _ManagementPageState extends State<ManagementPage>
    with SingleTickerProviderStateMixin {
  late final TabController _tabs;

  @override
  void initState() {
    super.initState();
    _tabs = TabController(length: 15, vsync: this);
  }

  @override
  void dispose() {
    _tabs.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.all(24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text(
            '管理',
            style: TextStyle(fontSize: 20, fontWeight: FontWeight.w600),
          ),
          const SizedBox(height: 16),
          TabBar(
            controller: _tabs,
            isScrollable: true,
            tabAlignment: TabAlignment.start,
            labelColor: AppColors.primary,
            unselectedLabelColor: AppColors.textSecondary,
            indicatorColor: AppColors.primary,
            tabs: const [
              Tab(text: '质检申诉'),
              Tab(text: '请假与代班'),
              Tab(text: '每日运营简报'),
              Tab(text: '月度绩效目标'),
              Tab(text: '成员邀请'),
              Tab(text: '隐私同意台账'),
              Tab(text: 'API 调用审计'),
              Tab(text: '数据保全'),
              Tab(text: '数据副本台账'),
              Tab(text: '事件通知重试'),
              Tab(text: '操作审计日志'),
              Tab(text: 'AI 额度'),
              Tab(text: '设置迁移包'),
              Tab(text: '标签治理'),
              Tab(text: '账号状态'),
            ],
          ),
          const SizedBox(height: 16),
          Expanded(
            child: TabBarView(
              controller: _tabs,
              children: [
                _QaAppealTab(api: widget.api, isAdmin: widget.isAdmin),
                _LeaveTab(api: widget.api, isAdmin: widget.isAdmin),
                _DigestTab(api: widget.api),
                _GoalsTab(api: widget.api),
                _InviteTab(api: widget.api, isAdmin: widget.isAdmin),
                PrivacyConsentsTab(api: widget.api, isAdmin: widget.isAdmin),
                ApiKeyUsageTab(api: widget.api, isAdmin: widget.isAdmin),
                LegalHoldsTab(api: widget.api, isAdmin: widget.isAdmin),
                VisitorDataExportsTab(api: widget.api, isAdmin: widget.isAdmin),
                EventWebhooksTab(api: widget.api, isAdmin: widget.isAdmin),
                AuditLogTab(api: widget.api, isAdmin: widget.isAdmin),
                AiQuotaTab(api: widget.api, isAdmin: widget.isAdmin),
                SettingsBundleTab(api: widget.api, isAdmin: widget.isAdmin),
                TagGovernanceTab(api: widget.api, isAdmin: widget.isAdmin),
                AccountStatusTab(api: widget.api),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

// ==================== 质检申诉复议 ====================

class _QaAppealTab extends StatefulWidget {
  const _QaAppealTab({required this.api, required this.isAdmin});

  final JuzhongApi api;
  final bool isAdmin;

  @override
  State<_QaAppealTab> createState() => _QaAppealTabState();
}

class _QaAppealTabState extends State<_QaAppealTab> {
  MyQualityReviewsResult? _mine;
  QaQueueResult? _queue;
  bool _loading = false;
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
      final mine = await widget.api.listMyQualityReviews();
      QaQueueResult? queue;
      if (widget.isAdmin) {
        queue = await widget.api.listQaQueue(appealOnly: true);
      }
      if (!mounted) return;
      setState(() {
        _mine = mine;
        _queue = queue;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = _errText(e);
        _loading = false;
      });
    }
  }

  Future<void> _appeal(MyQualityReview item) async {
    final controller = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('申诉质检分'),
        content: SizedBox(
          width: 420,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                '会话 #${item.conversationId}，当前最终分 '
                '${item.effectiveScore ?? '—'} 分。申诉后管理员裁定前'
                '最终分不变，每条质检只能申诉一次。',
                style: const TextStyle(
                  fontSize: 13,
                  color: AppColors.textSecondary,
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: controller,
                maxLines: 4,
                maxLength: 500,
                decoration: const InputDecoration(
                  labelText: '申诉理由（必填）',
                  border: OutlineInputBorder(),
                ),
              ),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('取消'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('提交申诉'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    final reason = controller.text.trim();
    if (reason.isEmpty) {
      _snack(context, '申诉理由必填');
      return;
    }
    try {
      await widget.api.appealQuality(
        conversationId: item.conversationId,
        reason: reason,
      );
      if (!mounted) return;
      _snack(context, '申诉已提交，等待管理员裁定');
      await _load();
    } catch (e) {
      if (!mounted) return;
      _snack(context, _errText(e));
    }
  }

  Future<void> _adjudicate(QaSample item) async {
    final appeal = item.appeal!;
    var decision = 'uphold';
    int? score = item.effectiveScore;
    bool? resolved = item.effectiveResolved;
    final commentController = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          title: const Text('裁定质检申诉'),
          content: SizedBox(
            width: 460,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '会话 #${item.conversationId}，申诉人 ${appeal.appellant}，'
                  '原最终分 ${appeal.originalScore} 分。',
                  style: const TextStyle(fontSize: 13),
                ),
                const SizedBox(height: 8),
                Text(
                  '申诉理由：${appeal.reason}',
                  style: const TextStyle(
                    fontSize: 13,
                    color: AppColors.textSecondary,
                  ),
                ),
                const SizedBox(height: 12),
                SegmentedButton<String>(
                  segments: const [
                    ButtonSegment(value: 'uphold', label: Text('维持原判')),
                    ButtonSegment(value: 'adjust', label: Text('改判')),
                  ],
                  selected: {decision},
                  onSelectionChanged: (s) => setLocal(() => decision = s.first),
                  showSelectedIcon: false,
                ),
                if (decision == 'adjust') ...[
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      const Text('新最终分：'),
                      DropdownButton<int>(
                        value: score,
                        items: [
                          for (var i = 1; i <= 5; i++)
                            DropdownMenuItem(value: i, child: Text('$i 分')),
                        ],
                        onChanged: (v) => setLocal(() => score = v),
                      ),
                      const SizedBox(width: 16),
                      const Text('是否解决：'),
                      DropdownButton<bool?>(
                        value: resolved,
                        items: const [
                          DropdownMenuItem(value: true, child: Text('已解决')),
                          DropdownMenuItem(value: false, child: Text('未解决')),
                          DropdownMenuItem(value: null, child: Text('不修正')),
                        ],
                        onChanged: (v) => setLocal(() => resolved = v),
                      ),
                    ],
                  ),
                ],
                const SizedBox(height: 12),
                TextField(
                  controller: commentController,
                  maxLines: 3,
                  maxLength: 500,
                  decoration: const InputDecoration(
                    labelText: '裁定评语（必填）',
                    border: OutlineInputBorder(),
                  ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: const Text('取消'),
            ),
            ElevatedButton(
              onPressed: () => Navigator.of(ctx).pop(true),
              child: const Text('提交裁定'),
            ),
          ],
        ),
      ),
    );
    if (ok != true || !mounted) return;
    final comment = commentController.text.trim();
    if (comment.isEmpty) {
      _snack(context, '裁定评语必填');
      return;
    }
    try {
      await widget.api.adjudicateQualityAppeal(
        conversationId: item.conversationId,
        decision: decision,
        finalScore: decision == 'adjust' ? score : null,
        finalResolved: decision == 'adjust' ? resolved : null,
        comment: comment,
      );
      if (!mounted) return;
      _snack(context, '裁定已提交');
      await _load();
    } catch (e) {
      if (!mounted) return;
      _snack(context, _errText(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading && _mine == null) {
      return const Center(child: CircularProgressIndicator());
    }
    final mine = _mine;
    return SingleChildScrollView(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (_error != null) ...[
            _ErrorStrip(message: _error!, onRetry: _load),
            const SizedBox(height: 12),
          ],
          Row(
            children: [
              const Text(
                '我的质检',
                style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
              ),
              const SizedBox(width: 12),
              if (mine != null)
                Text(
                  '共 ${mine.total} 条，已复核 ${mine.reviewed} 条，'
                  '我的申诉待裁定 ${mine.appealsPending} 条',
                  style: const TextStyle(
                    fontSize: 13,
                    color: AppColors.textSecondary,
                  ),
                ),
              const Spacer(),
              OutlinedButton.icon(
                onPressed: _loading ? null : _load,
                icon: const Icon(Icons.refresh, size: 16),
                label: const Text('刷新'),
              ),
            ],
          ),
          const SizedBox(height: 8),
          const Text(
            '复核定稿后 7 天内可申诉一次；裁定前最终分不变，'
            '裁定即最终结论。质检为专业版功能，标准版服务端会拦截。',
            style: TextStyle(fontSize: 13, color: AppColors.textHint),
          ),
          const SizedBox(height: 12),
          if (mine == null || mine.items.isEmpty)
            const Card(
              child: Padding(
                padding: EdgeInsets.all(24),
                child: Text('暂无本人质检记录。'),
              ),
            )
          else
            for (final item in mine.items) _myReviewCard(item),
          if (widget.isAdmin) ...[
            const SizedBox(height: 24),
            Row(
              children: [
                const Text(
                  '申诉裁定队列（管理员）',
                  style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
                ),
                const SizedBox(width: 12),
                if (_queue != null)
                  _Chip(
                    '待裁定 ${_queue!.appealsPending}',
                    color: AppColors.warningText,
                  ),
              ],
            ),
            const SizedBox(height: 12),
            if (_queue == null || _queue!.items.isEmpty)
              const Card(
                child: Padding(
                  padding: EdgeInsets.all(24),
                  child: Text('暂无质检申诉记录。'),
                ),
              )
            else
              for (final item in _queue!.items) _queueCard(item),
          ],
        ],
      ),
    );
  }

  Widget _myReviewCard(MyQualityReview item) {
    final appeal = item.appeal;
    return Card(
      margin: const EdgeInsets.only(bottom: 8),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Text(
                  '会话 #${item.conversationId} · ${item.visitorName}',
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
                const SizedBox(width: 8),
                _Chip(item.reviewStatus == 'reviewed' ? '已复核' : '待复核'),
                if (appeal != null) ...[
                  const SizedBox(width: 8),
                  _Chip(
                    '申诉${appeal.statusLabel}',
                    color: appeal.isPending
                        ? AppColors.warningText
                        : AppColors.success,
                  ),
                ],
                const Spacer(),
                Text(
                  '最终分 ${item.effectiveScore ?? '—'}',
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              '复核人 ${item.reviewer.isEmpty ? '—' : item.reviewer}'
              ' · 复核于 ${_fmt(item.reviewedAt)}'
              '${item.reviewComment.isEmpty ? '' : ' · 评语：${item.reviewComment}'}',
              style: const TextStyle(
                fontSize: 13,
                color: AppColors.textSecondary,
              ),
            ),
            if (appeal != null) ...[
              const SizedBox(height: 6),
              Text(
                '申诉理由：${appeal.reason}'
                '${appeal.adjudicationComment.isEmpty ? '' : '\n裁定评语：${appeal.adjudicationComment}（${appeal.adjudicator}）'}',
                style: const TextStyle(fontSize: 13),
              ),
            ],
            if (item.appealable) ...[
              const SizedBox(height: 8),
              Row(
                children: [
                  Text(
                    '可申诉至 ${_fmt(item.appealDeadline)}',
                    style: const TextStyle(
                      fontSize: 13,
                      color: AppColors.textHint,
                    ),
                  ),
                  const Spacer(),
                  OutlinedButton(
                    onPressed: () => _appeal(item),
                    child: const Text('申诉'),
                  ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _queueCard(QaSample item) {
    final appeal = item.appeal;
    return Card(
      margin: const EdgeInsets.only(bottom: 8),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Text(
                  '会话 #${item.conversationId} · 接待 ${item.assignee}',
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
                const SizedBox(width: 8),
                if (appeal != null)
                  _Chip(
                    appeal.statusLabel,
                    color: appeal.isPending
                        ? AppColors.warningText
                        : AppColors.success,
                  ),
                const Spacer(),
                Text('最终分 ${item.effectiveScore ?? '—'}'),
              ],
            ),
            if (appeal != null) ...[
              const SizedBox(height: 6),
              Text(
                '申诉人 ${appeal.appellant} · 原分 ${appeal.originalScore}'
                ' · ${_fmt(appeal.createdAt)}\n理由：${appeal.reason}'
                '${appeal.adjudicationComment.isEmpty ? '' : '\n裁定：${appeal.adjudicationComment}（${appeal.adjudicator}）'}',
                style: const TextStyle(
                  fontSize: 13,
                  color: AppColors.textSecondary,
                ),
              ),
              if (appeal.isPending) ...[
                const SizedBox(height: 8),
                Align(
                  alignment: Alignment.centerRight,
                  child: ElevatedButton(
                    onPressed: () => _adjudicate(item),
                    child: const Text('裁定'),
                  ),
                ),
              ],
            ],
          ],
        ),
      ),
    );
  }
}

// ==================== 请假与代班 ====================

class _LeaveTab extends StatefulWidget {
  const _LeaveTab({required this.api, required this.isAdmin});

  final JuzhongApi api;
  final bool isAdmin;

  @override
  State<_LeaveTab> createState() => _LeaveTabState();
}

class _LeaveTabState extends State<_LeaveTab> {
  AgentLeavesResult? _result;
  bool _loading = false;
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
      final result = await widget.api.listAgentLeaves();
      if (!mounted) return;
      setState(() {
        _result = result;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = _errText(e);
        _loading = false;
      });
    }
  }

  Future<DateTime?> _pickDateTime(DateTime initial) async {
    final date = await showDatePicker(
      context: context,
      initialDate: initial,
      firstDate: DateTime.now().subtract(const Duration(days: 1)),
      lastDate: DateTime.now().add(const Duration(days: 365)),
    );
    if (date == null || !mounted) return null;
    final time = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.fromDateTime(initial),
    );
    if (time == null) return null;
    return DateTime(date.year, date.month, date.day, time.hour, time.minute);
  }

  Future<void> _create() async {
    final agentController = TextEditingController();
    final delegateController = TextEditingController();
    final reasonController = TextEditingController();
    var startsAt = DateTime.now().add(const Duration(days: 1));
    startsAt = DateTime(startsAt.year, startsAt.month, startsAt.day, 9);
    var endsAt = startsAt.add(const Duration(hours: 9));
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          title: const Text('登记请假'),
          content: SizedBox(
            width: 460,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  '请假期间不派新对话、工单不转交，工单提醒改发代班人'
                  '（无代班发管理员）；登记即生效的请假会立即置离线，'
                  '在接待会话请先交接。',
                  style: TextStyle(
                    fontSize: 13,
                    color: AppColors.textSecondary,
                  ),
                ),
                if (widget.isAdmin) ...[
                  const SizedBox(height: 12),
                  TextField(
                    controller: agentController,
                    decoration: const InputDecoration(
                      labelText: '请假客服（留空=本人，管理员可代登记）',
                      border: OutlineInputBorder(),
                    ),
                  ),
                ],
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(child: Text('开始：${_fmt(startsAt)}')),
                    TextButton(
                      onPressed: () async {
                        final picked = await _pickDateTime(startsAt);
                        if (picked != null) {
                          setLocal(() {
                            startsAt = picked;
                            if (!endsAt.isAfter(startsAt)) {
                              endsAt = startsAt.add(const Duration(hours: 9));
                            }
                          });
                        }
                      },
                      child: const Text('选择'),
                    ),
                  ],
                ),
                Row(
                  children: [
                    Expanded(child: Text('结束：${_fmt(endsAt)}')),
                    TextButton(
                      onPressed: () async {
                        final picked = await _pickDateTime(endsAt);
                        if (picked != null) {
                          setLocal(() => endsAt = picked);
                        }
                      },
                      child: const Text('选择'),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: delegateController,
                  decoration: const InputDecoration(
                    labelText: '代班人（可选，填客服姓名）',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: reasonController,
                  maxLength: 200,
                  decoration: const InputDecoration(
                    labelText: '请假理由（可选，只对本人与管理员可见）',
                    border: OutlineInputBorder(),
                  ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: const Text('取消'),
            ),
            ElevatedButton(
              onPressed: () => Navigator.of(ctx).pop(true),
              child: const Text('登记'),
            ),
          ],
        ),
      ),
    );
    if (ok != true || !mounted) return;
    try {
      await widget.api.saveAgentLeave(
        agentName: agentController.text.trim(),
        startsAt: startsAt.toUtc().toIso8601String(),
        endsAt: endsAt.toUtc().toIso8601String(),
        delegateName: delegateController.text.trim(),
        reason: reasonController.text.trim(),
      );
      if (!mounted) return;
      _snack(context, '请假已登记');
      await _load();
    } catch (e) {
      if (!mounted) return;
      _snack(context, _errText(e));
    }
  }

  Future<void> _cancel(AgentLeave item) async {
    final ok = await _confirm(
      context,
      title: '取消请假',
      content:
          '取消 ${item.agentName} ${_fmt(item.startsAt)} 至 '
          '${_fmt(item.endsAt)} 的请假？取消后不自动上线，需手动上线。',
      confirmLabel: '取消请假',
    );
    if (!ok || !mounted) return;
    try {
      await widget.api.cancelAgentLeave(id: item.id);
      if (!mounted) return;
      _snack(context, '请假已取消');
      await _load();
    } catch (e) {
      if (!mounted) return;
      _snack(context, _errText(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading && _result == null) {
      return const Center(child: CircularProgressIndicator());
    }
    final result = _result;
    return SingleChildScrollView(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (_error != null) ...[
            _ErrorStrip(message: _error!, onRetry: _load),
            const SizedBox(height: 12),
          ],
          Row(
            children: [
              const Text(
                '请假与代班',
                style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
              ),
              const SizedBox(width: 12),
              if (result != null)
                Text(
                  result.truncated
                      ? '共 ${result.total} 条，仅显示前 ${result.limit} 条'
                      : '共 ${result.total} 条',
                  style: const TextStyle(
                    fontSize: 13,
                    color: AppColors.textSecondary,
                  ),
                ),
              const Spacer(),
              OutlinedButton.icon(
                onPressed: _loading ? null : _load,
                icon: const Icon(Icons.refresh, size: 16),
                label: const Text('刷新'),
              ),
              const SizedBox(width: 8),
              ElevatedButton.icon(
                onPressed: _create,
                icon: const Icon(Icons.event_busy_outlined, size: 16),
                label: const Text('登记请假'),
              ),
            ],
          ),
          const SizedBox(height: 12),
          if (result == null || result.items.isEmpty)
            const Card(
              child: Padding(
                padding: EdgeInsets.all(24),
                child: Text('暂无请假登记。'),
              ),
            )
          else
            for (final item in result.items)
              Card(
                margin: const EdgeInsets.only(bottom: 8),
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Text(
                                  item.agentName,
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                                const SizedBox(width: 8),
                                _Chip(
                                  item.statusLabel,
                                  color: item.status == 'active'
                                      ? AppColors.warningText
                                      : AppColors.infoGrayBlue,
                                ),
                                if (item.mine) ...[
                                  const SizedBox(width: 8),
                                  const _Chip('本人', color: AppColors.primary),
                                ],
                              ],
                            ),
                            const SizedBox(height: 6),
                            Text(
                              '${_fmt(item.startsAt)} 至 ${_fmt(item.endsAt)}'
                              '${item.delegateName.isEmpty ? ' · 无代班（提醒发管理员）' : ' · 代班：${item.delegateName}'}'
                              '${item.reason.isEmpty ? '' : '\n理由：${item.reason}'}',
                              style: const TextStyle(
                                fontSize: 13,
                                color: AppColors.textSecondary,
                              ),
                            ),
                          ],
                        ),
                      ),
                      if (item.cancellable && (item.mine || widget.isAdmin))
                        OutlinedButton(
                          onPressed: () => _cancel(item),
                          child: const Text('取消请假'),
                        ),
                    ],
                  ),
                ),
              ),
        ],
      ),
    );
  }
}

// ==================== 每日运营简报 ====================

class _DigestTab extends StatefulWidget {
  const _DigestTab({required this.api});

  final JuzhongApi api;

  @override
  State<_DigestTab> createState() => _DigestTabState();
}

class _DigestTabState extends State<_DigestTab> {
  ReportDigestSubscription? _sub;
  ReportDigestPreview? _preview;
  bool _loading = false;
  bool _saving = false;
  String? _error;
  bool _enabled = false;
  String _sendTime = '09:00';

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
      final sub = await widget.api.getReportDigestSubscription();
      if (!mounted) return;
      setState(() {
        _sub = sub;
        _enabled = sub.enabled;
        _sendTime = sub.sendTime;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = _errText(e);
        _loading = false;
      });
    }
  }

  Future<void> _save() async {
    setState(() => _saving = true);
    try {
      await widget.api.saveReportDigestSubscription(
        enabled: _enabled,
        sendTime: _sendTime,
      );
      if (!mounted) return;
      _snack(context, _enabled ? '简报订阅已开启' : '简报订阅已关闭');
      await _load();
    } catch (e) {
      if (!mounted) return;
      _snack(context, _errText(e));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _loadPreview() async {
    try {
      final preview = await widget.api.previewReportDigest();
      if (!mounted) return;
      setState(() => _preview = preview);
    } catch (e) {
      if (!mounted) return;
      _snack(context, _errText(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading && _sub == null) {
      return const Center(child: CircularProgressIndicator());
    }
    final sub = _sub;
    final preview = _preview;
    return SingleChildScrollView(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (_error != null) ...[
            _ErrorStrip(message: _error!, onRetry: _load),
            const SizedBox(height: 12),
          ],
          const Text(
            '每日运营简报',
            style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
          ),
          const SizedBox(height: 8),
          Text(
            '每天到点生成一条站内通知：'
            '${sub?.scope == 'team' ? '管理员看团队昨日数据与当前积压' : '普通客服看本人昨日待办与当前积压'}。'
            '简报只发站内通知，不发邮件/短信；没人打开工作台时'
            '下次打开补发当日一份。发送时刻认工作时间时区'
            '（${sub?.timezone ?? 'Asia/Shanghai'}）。',
            style: const TextStyle(
              fontSize: 13,
              color: AppColors.textSecondary,
            ),
          ),
          const SizedBox(height: 16),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('订阅每日简报'),
                    subtitle: Text(
                      sub == null || sub.lastDigestDate.isEmpty
                          ? '尚未生成过简报'
                          : '上次生成：${sub.lastDigestDate}'
                                '（${_fmt(sub.lastDigestAt)}）',
                    ),
                    value: _enabled,
                    onChanged: (v) => setState(() => _enabled = v),
                  ),
                  Row(
                    children: [
                      Text('每日发送时刻：$_sendTime'),
                      const SizedBox(width: 12),
                      OutlinedButton(
                        onPressed: () async {
                          final parts = _sendTime.split(':');
                          final picked = await showTimePicker(
                            context: context,
                            initialTime: TimeOfDay(
                              hour: int.tryParse(parts.first) ?? 9,
                              minute: parts.length > 1
                                  ? int.tryParse(parts[1]) ?? 0
                                  : 0,
                            ),
                          );
                          if (picked != null && mounted) {
                            setState(
                              () => _sendTime =
                                  '${picked.hour.toString().padLeft(2, '0')}:'
                                  '${picked.minute.toString().padLeft(2, '0')}',
                            );
                          }
                        },
                        child: const Text('选择时刻'),
                      ),
                      const Spacer(),
                      ElevatedButton(
                        onPressed: _saving ? null : _save,
                        child: const Text('保存订阅'),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 16),
          Row(
            children: [
              const Text(
                '今日预览',
                style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
              ),
              const Spacer(),
              OutlinedButton.icon(
                onPressed: _loadPreview,
                icon: const Icon(Icons.preview_outlined, size: 16),
                label: const Text('预览今日简报'),
              ),
            ],
          ),
          const SizedBox(height: 8),
          const Text(
            '预览只读，不发送通知、不标记今日已生成。',
            style: TextStyle(fontSize: 13, color: AppColors.textHint),
          ),
          const SizedBox(height: 12),
          if (preview == null)
            const Card(
              child: Padding(
                padding: EdgeInsets.all(24),
                child: Text('点「预览今日简报」查看按当前数据生成的内容。'),
              ),
            )
          else
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      preview.title,
                      style: const TextStyle(fontWeight: FontWeight.w600),
                    ),
                    const SizedBox(height: 8),
                    SelectableText(
                      preview.body,
                      style: const TextStyle(fontSize: 14, height: 1.5),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}

// ==================== 月度绩效目标 ====================

class _GoalsTab extends StatefulWidget {
  const _GoalsTab({required this.api});

  final JuzhongApi api;

  @override
  State<_GoalsTab> createState() => _GoalsTabState();
}

class _GoalsTabState extends State<_GoalsTab> {
  AgentGoalsResult? _result;
  bool _loading = false;
  String? _error;
  late DateTime _monthDate;

  String get _month =>
      '${_monthDate.year}-${_monthDate.month.toString().padLeft(2, '0')}';

  @override
  void initState() {
    super.initState();
    final now = DateTime.now();
    _monthDate = DateTime(now.year, now.month);
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final result = await widget.api.listAgentGoals(month: _month);
      if (!mounted) return;
      setState(() {
        _result = result;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = _errText(e);
        _loading = false;
      });
    }
  }

  void _shiftMonth(int delta) {
    setState(
      () => _monthDate = DateTime(_monthDate.year, _monthDate.month + delta),
    );
    _load();
  }

  String _metricText(
    AgentGoalMetric m, {
    required String unit,
    int digits = 0,
  }) {
    String num(double? v) =>
        v == null ? '—' : '${v.toStringAsFixed(digits)}$unit';
    final attainment = m.attainment == null
        ? '暂无样本'
        : '达成 ${m.attainment!.toStringAsFixed(1)}%'
              '${m.met == true
                  ? ' · 已达标'
                  : m.met == false
                  ? ' · 未达标'
                  : ''}';
    return '目标 ${num(m.target)} / 实际 ${num(m.actual)} · $attainment';
  }

  Future<void> _edit(AgentGoalRow row) async {
    final conv = TextEditingController(
      text: row.conversations.target?.toStringAsFixed(0) ?? '',
    );
    final sat = TextEditingController(
      text: row.satisfaction.target?.toString() ?? '',
    );
    final first = TextEditingController(
      text: row.firstResponse.target?.toStringAsFixed(0) ?? '',
    );
    final sla = TextEditingController(text: row.sla.target?.toString() ?? '');
    Widget field(TextEditingController c, String label) => Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: TextField(
        controller: c,
        keyboardType: const TextInputType.numberWithOptions(decimal: true),
        decoration: InputDecoration(
          labelText: label,
          border: const OutlineInputBorder(),
        ),
      ),
    );
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('设定 $_month 绩效目标 · ${row.name}'),
        content: SizedBox(
          width: 420,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Text(
                '至少设一项，留空项不设目标。平均首响越低越好，'
                '其余越高越好。保存后站内通知该客服。',
                style: TextStyle(fontSize: 13, color: AppColors.textSecondary),
              ),
              const SizedBox(height: 12),
              field(conv, '接待量目标（次）'),
              field(sat, '满意度目标（1–5 分）'),
              field(first, '平均首响目标（秒，越低越好）'),
              field(sla, '工单 SLA 达成率目标（0–100%）'),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('取消'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.of(ctx).pop(true),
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
        month: _month,
        targetConversations: parseInt(conv),
        targetSatisfaction: parseDouble(sat),
        targetFirstResponseSeconds: parseInt(first),
        targetSlaRate: parseDouble(sla),
      );
      if (!mounted) return;
      _snack(context, '绩效目标已保存');
      await _load();
    } catch (e) {
      if (!mounted) return;
      _snack(context, _errText(e));
    }
  }

  Future<void> _delete(AgentGoalRow row) async {
    if (row.goalId == null) return;
    final ok = await _confirm(
      context,
      title: '删除绩效目标',
      content: '删除 ${row.name} $_month 的整行目标？该客服本月回到未设目标。',
      confirmLabel: '删除',
    );
    if (!ok || !mounted) return;
    try {
      await widget.api.deleteAgentGoal(id: row.goalId!);
      if (!mounted) return;
      _snack(context, '绩效目标已删除');
      await _load();
    } catch (e) {
      if (!mounted) return;
      _snack(context, _errText(e));
    }
  }

  Future<void> _exportCsv() async {
    try {
      final result = await widget.api.exportAgentGoalsCsv(month: _month);
      final filename = result.filename.isEmpty
          ? 'agent-goals-$_month.csv'
          : result.filename;
      final path = await FilePicker.platform.saveFile(
        dialogTitle: '保存绩效目标 CSV',
        fileName: filename,
        bytes: utf8.encode(result.csv),
      );
      if (!mounted) return;
      _snack(context, path == null ? '已取消导出' : '已导出 ${result.count} 行到 $path');
    } catch (e) {
      if (!mounted) return;
      _snack(context, _errText(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading && _result == null) {
      return const Center(child: CircularProgressIndicator());
    }
    final result = _result;
    final isAdminScope = result?.scope == 'all';
    return SingleChildScrollView(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (_error != null) ...[
            _ErrorStrip(message: _error!, onRetry: _load),
            const SizedBox(height: 12),
          ],
          Row(
            children: [
              const Text(
                '月度绩效目标',
                style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
              ),
              const SizedBox(width: 16),
              IconButton(
                onPressed: () => _shiftMonth(-1),
                icon: const Icon(Icons.chevron_left),
                tooltip: '上个月',
              ),
              Text(_month, style: const TextStyle(fontWeight: FontWeight.w600)),
              IconButton(
                onPressed: () => _shiftMonth(1),
                icon: const Icon(Icons.chevron_right),
                tooltip: '下个月',
              ),
              const Spacer(),
              OutlinedButton.icon(
                onPressed: _exportCsv,
                icon: const Icon(Icons.download_outlined, size: 16),
                label: const Text('导出 CSV'),
              ),
              const SizedBox(width: 8),
              OutlinedButton.icon(
                onPressed: _loading ? null : _load,
                icon: const Icon(Icons.refresh, size: 16),
                label: const Text('刷新'),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Text(
            isAdminScope
                ? '管理员逐人设定目标，实际值与达成进度同屏对照；'
                      '无评价/首响/SLA 样本时显示暂无样本，不写 0。'
                : '普通客服只看自己一行；目标由管理员设定。'
                      '无样本指标显示暂无样本，不冒充未达标。',
            style: const TextStyle(
              fontSize: 13,
              color: AppColors.textSecondary,
            ),
          ),
          const SizedBox(height: 12),
          if (result == null || result.rows.isEmpty)
            const Card(
              child: Padding(
                padding: EdgeInsets.all(24),
                child: Text('本月暂无绩效目标行。'),
              ),
            )
          else
            for (final row in result.rows)
              Card(
                margin: const EdgeInsets.only(bottom: 8),
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Text(
                            row.name,
                            style: const TextStyle(fontWeight: FontWeight.w600),
                          ),
                          const SizedBox(width: 8),
                          _Chip(row.goalId == null ? '未设目标' : '已设目标'),
                          const Spacer(),
                          if (isAdminScope) ...[
                            OutlinedButton(
                              onPressed: () => _edit(row),
                              child: Text(row.goalId == null ? '设定目标' : '修改目标'),
                            ),
                            if (row.goalId != null) ...[
                              const SizedBox(width: 8),
                              OutlinedButton(
                                onPressed: () => _delete(row),
                                child: const Text('删除'),
                              ),
                            ],
                          ],
                        ],
                      ),
                      const SizedBox(height: 8),
                      Text(
                        '接待量：${_metricText(row.conversations, unit: ' 次')}\n'
                        '满意度：${_metricText(row.satisfaction, unit: ' 分', digits: 2)}\n'
                        '平均首响：${_metricText(row.firstResponse, unit: ' 秒')}\n'
                        '工单 SLA：${_metricText(row.sla, unit: '%', digits: 1)}',
                        style: const TextStyle(fontSize: 13, height: 1.6),
                      ),
                    ],
                  ),
                ),
              ),
        ],
      ),
    );
  }
}

// ==================== 成员邀请链接 ====================

class _InviteTab extends StatefulWidget {
  const _InviteTab({required this.api, required this.isAdmin});

  final JuzhongApi api;
  final bool isAdmin;

  @override
  State<_InviteTab> createState() => _InviteTabState();
}

class _InviteTabState extends State<_InviteTab> {
  MemberInvitesResult? _result;
  bool _loading = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    if (widget.isAdmin) _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final result = await widget.api.listMemberInvites();
      if (!mounted) return;
      setState(() {
        _result = result;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = _errText(e);
        _loading = false;
      });
    }
  }

  String _inviteLink(String token) =>
      '${widget.api.client.baseUrl}/?juzhong-invite=$token';

  Future<void> _create() async {
    final accountController = TextEditingController();
    final nameController = TextEditingController();
    var role = 'agent';
    var days = 3;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          title: const Text('邀请成员'),
          content: SizedBox(
            width: 440,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  '预设登录账号/姓名/角色生成一次性限时链接，'
                  '受邀人打开链接自设密码开通，不再代设初始密码转交。'
                  '同账号或同姓名的旧待接受邀请会自动作废。',
                  style: TextStyle(
                    fontSize: 13,
                    color: AppColors.textSecondary,
                  ),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: accountController,
                  decoration: const InputDecoration(
                    labelText: '登录账号（手机号或邮箱）',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: nameController,
                  decoration: const InputDecoration(
                    labelText: '姓名',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    const Text('角色：'),
                    DropdownButton<String>(
                      value: role,
                      items: const [
                        DropdownMenuItem(value: 'agent', child: Text('客服')),
                        DropdownMenuItem(value: 'admin', child: Text('管理员')),
                      ],
                      onChanged: (v) => setLocal(() => role = v ?? 'agent'),
                    ),
                    const SizedBox(width: 16),
                    const Text('有效期：'),
                    DropdownButton<int>(
                      value: days,
                      items: const [
                        DropdownMenuItem(value: 1, child: Text('1 天')),
                        DropdownMenuItem(value: 3, child: Text('3 天')),
                        DropdownMenuItem(value: 7, child: Text('7 天')),
                      ],
                      onChanged: (v) => setLocal(() => days = v ?? 3),
                    ),
                  ],
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: const Text('取消'),
            ),
            ElevatedButton(
              onPressed: () => Navigator.of(ctx).pop(true),
              child: const Text('生成邀请链接'),
            ),
          ],
        ),
      ),
    );
    if (ok != true || !mounted) return;
    try {
      final result = await widget.api.createMemberInvite(
        account: accountController.text.trim(),
        name: nameController.text.trim(),
        role: role,
        expiresInDays: days,
      );
      if (!mounted) return;
      final link = _inviteLink(result.token);
      await showDialog<void>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('邀请链接已生成'),
          content: SizedBox(
            width: 480,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '${result.message}\n链接只显示这一次，请复制后私下转交'
                  '受邀人，勿发群；链接被转发者可开通预设身份。'
                  '系统不自动发邮件/短信。',
                  style: const TextStyle(fontSize: 13),
                ),
                const SizedBox(height: 12),
                SelectableText(link, style: const TextStyle(fontSize: 13)),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(),
              child: const Text('关闭'),
            ),
            ElevatedButton.icon(
              onPressed: () async {
                await Clipboard.setData(ClipboardData(text: link));
                if (ctx.mounted) Navigator.of(ctx).pop();
              },
              icon: const Icon(Icons.copy, size: 16),
              label: const Text('复制链接'),
            ),
          ],
        ),
      );
      if (!mounted) return;
      await _load();
    } catch (e) {
      if (!mounted) return;
      _snack(context, _errText(e));
    }
  }

  Future<void> _revoke(MemberInvite item) async {
    final ok = await _confirm(
      context,
      title: '撤销邀请',
      content:
          '撤销对 ${item.name}（${item.account}）的邀请？'
          '链接立即作废，不能再开通。',
      confirmLabel: '撤销邀请',
    );
    if (!ok || !mounted) return;
    try {
      final result = await widget.api.revokeMemberInvite(id: item.id);
      if (!mounted) return;
      _snack(context, result['message']?.toString() ?? '邀请已撤销');
      await _load();
    } catch (e) {
      if (!mounted) return;
      _snack(context, _errText(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    if (!widget.isAdmin) {
      return const Card(
        child: Padding(
          padding: EdgeInsets.all(24),
          child: Text(
            '成员邀请仅管理员可生成与撤销。'
            '受邀人凭管理员转交的链接自设密码开通，'
            '日常登录只输账号密码。',
          ),
        ),
      );
    }
    if (_loading && _result == null) {
      return const Center(child: CircularProgressIndicator());
    }
    final result = _result;
    return SingleChildScrollView(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (_error != null) ...[
            _ErrorStrip(message: _error!, onRetry: _load),
            const SizedBox(height: 12),
          ],
          Row(
            children: [
              const Text(
                '成员邀请',
                style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
              ),
              const SizedBox(width: 12),
              if (result != null)
                Text(
                  '待接受 ${result.pendingCount} 条 · 共 ${result.total} 条',
                  style: const TextStyle(
                    fontSize: 13,
                    color: AppColors.textSecondary,
                  ),
                ),
              const Spacer(),
              OutlinedButton.icon(
                onPressed: _loading ? null : _load,
                icon: const Icon(Icons.refresh, size: 16),
                label: const Text('刷新'),
              ),
              const SizedBox(width: 8),
              ElevatedButton.icon(
                onPressed: _create,
                icon: const Icon(Icons.person_add_outlined, size: 16),
                label: const Text('邀请成员'),
              ),
            ],
          ),
          const SizedBox(height: 8),
          const Text(
            '链接丢失只能撤销后重新生成，清单不保存令牌。',
            style: TextStyle(fontSize: 13, color: AppColors.textHint),
          ),
          const SizedBox(height: 12),
          if (result == null || result.items.isEmpty)
            const Card(
              child: Padding(
                padding: EdgeInsets.all(24),
                child: Text('暂无成员邀请。'),
              ),
            )
          else
            for (final item in result.items)
              Card(
                margin: const EdgeInsets.only(bottom: 8),
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Text(
                                  '${item.name} · ${item.account}',
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                                const SizedBox(width: 8),
                                _Chip(
                                  item.statusLabel,
                                  color: item.status == 'pending'
                                      ? AppColors.warningText
                                      : AppColors.infoGrayBlue,
                                ),
                                const SizedBox(width: 8),
                                _Chip(item.role == 'admin' ? '管理员' : '客服'),
                              ],
                            ),
                            const SizedBox(height: 6),
                            Text(
                              '邀请人 ${item.createdByName} · '
                              '到期 ${_fmt(item.expiresAt)}'
                              '${item.acceptedAt == null ? '' : ' · 开通于 ${_fmt(item.acceptedAt)}'}',
                              style: const TextStyle(
                                fontSize: 13,
                                color: AppColors.textSecondary,
                              ),
                            ),
                          ],
                        ),
                      ),
                      if (item.status == 'pending')
                        OutlinedButton(
                          onPressed: () => _revoke(item),
                          child: const Text('撤销'),
                        ),
                    ],
                  ),
                ),
              ),
        ],
      ),
    );
  }
}
