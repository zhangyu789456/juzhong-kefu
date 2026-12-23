/// 系统通知面板（服务端 v2.8.5 发布/派生 + v4.8.3 已读回执与催读）。
///
/// - 全员：看通知清单（人工+派生）、逐条/全部标已读。
/// - 管理员：发布人工通知、下线、展开已读回执（应读/已读/
///   未读名单与已读率）、催读未读成员（4 小时冷却）。
/// - 派生通知（授权/AI 额度等）不做回执不催读，界面明示；
///   已读不等于已理解或已执行，重要口径仍需主管抽查。
library;

import 'package:flutter/material.dart';

import '../api/actions.dart';
import '../api/api_client.dart';
import '../models/models.dart';
import '../theme/app_theme.dart';
import 'call/transfer_helpers.dart' show formatDateTime;

/// 打开系统通知面板。
Future<void> showSystemNoticesDialog(
  BuildContext context, {
  required JuzhongApi api,
  required bool isAdmin,
}) {
  return showDialog<void>(
    context: context,
    builder: (ctx) => Dialog(
      child: SizedBox(
        width: 640,
        height: 560,
        child: SystemNoticesPanel(api: api, isAdmin: isAdmin),
      ),
    ),
  );
}

class SystemNoticesPanel extends StatefulWidget {
  const SystemNoticesPanel({
    super.key,
    required this.api,
    required this.isAdmin,
  });

  final JuzhongApi api;
  final bool isAdmin;

  @override
  State<SystemNoticesPanel> createState() => _SystemNoticesPanelState();
}

class _SystemNoticesPanelState extends State<SystemNoticesPanel> {
  SystemNoticeListResult _result = const SystemNoticeListResult();
  bool _loading = true;
  bool _busy = false;
  String? _error;

  /// 已展开回执的通知 id → 回执（管理员）。
  final Map<int, SystemNoticeReceipts> _receipts = {};
  final Set<int> _receiptsLoading = {};

  @override
  void initState() {
    super.initState();
    _load();
  }

  void _snack(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(message)));
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final result = await widget.api.listSystemNotices();
      if (!mounted) return;
      setState(() {
        _result = result;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = e is ApiException ? e.message : '加载失败：$e';
      });
    }
  }

  Future<void> _markRead(SystemNotice notice) async {
    try {
      await widget.api.markSystemNoticesRead(ids: [notice.id]);
      await _load();
    } catch (e) {
      _snack(e is ApiException ? e.message : '标记已读失败：$e');
    }
  }

  Future<void> _markAllRead() async {
    try {
      final n = await widget.api.markSystemNoticesRead();
      _snack(n > 0 ? '已标记 $n 条为已读' : '没有未读系统通知');
      await _load();
    } catch (e) {
      _snack(e is ApiException ? e.message : '标记已读失败：$e');
    }
  }

  Future<void> _toggleReceipts(SystemNotice notice) async {
    if (_receipts.containsKey(notice.id)) {
      setState(() => _receipts.remove(notice.id));
      return;
    }
    setState(() => _receiptsLoading.add(notice.id));
    try {
      final receipts = await widget.api.getSystemNoticeReceipts(id: notice.id);
      if (!mounted) return;
      setState(() => _receipts[notice.id] = receipts);
    } catch (e) {
      _snack(e is ApiException ? e.message : '读取回执失败：$e');
    } finally {
      if (mounted) setState(() => _receiptsLoading.remove(notice.id));
    }
  }

  Future<void> _remind(SystemNotice notice) async {
    setState(() => _busy = true);
    try {
      final r = await widget.api.remindSystemNoticeUnread(id: notice.id);
      _snack('已催读 ${r.remindedCount} 位未读成员（站内通知）');
      // 刷新回执里的催读状态。
      _receipts.remove(notice.id);
      await _toggleReceipts(notice);
    } catch (e) {
      _snack(e is ApiException ? e.message : '催读失败：$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _deactivate(SystemNotice notice) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('下线系统通知'),
        content: Text('确认下线「${notice.title}」？下线后成员不再看到，历史回执仍可查。'),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('取消'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('确认下线'),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    try {
      await widget.api.deactivateSystemNotice(id: notice.id);
      _snack('通知已下线');
      await _load();
    } catch (e) {
      _snack(e is ApiException ? e.message : '下线失败：$e');
    }
  }

  Future<void> _publish() async {
    final draft = await showDialog<_NoticeDraft>(
      context: context,
      builder: (ctx) => const _PublishNoticeDialog(),
    );
    if (draft == null) return;
    setState(() => _busy = true);
    try {
      await widget.api.publishSystemNotice(
        title: draft.title,
        body: draft.body,
        severity: draft.severity,
        audience: draft.audience,
        expiresDays: draft.expiresDays,
      );
      _snack('系统通知已发布');
      await _load();
    } catch (e) {
      _snack(e is ApiException ? e.message : '发布失败：$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  String _severityLabel(String severity) => switch (severity) {
    'warn' => '提醒',
    'critical' => '重要',
    _ => '通知',
  };

  Widget _receiptsView(SystemNoticeReceipts r) {
    String personLine(SystemNoticePerson p, {bool withTime = false}) {
      final role = p.role == 'admin' ? '管理员' : '客服';
      final time = withTime && p.readAt != null
          ? ' · ${formatDateTime(p.readAt)}'
          : '';
      return '${p.name}（$role）$time';
    }

    return Container(
      margin: const EdgeInsets.only(top: 8),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppColors.primaryLightBg,
        borderRadius: BorderRadius.circular(8),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            '应读 ${r.eligibleCount} 人 · 已读 ${r.readCount} 人 · '
            '未读 ${r.unreadCount} 人'
            '${r.readRate == null ? '' : ' · 已读率 ${r.readRate}%'}'
            '${r.isActive ? '' : ' · 已下线（历史回执）'}',
            style: const TextStyle(fontWeight: FontWeight.w600),
          ),
          const SizedBox(height: 4),
          const Text(
            '应读认当前启用成员（发布人不计入）；已读认本人标记，'
            '不等于已理解或已执行。',
            style: TextStyle(fontSize: 12, color: AppColors.textHint),
          ),
          if (r.readers.isNotEmpty) ...[
            const SizedBox(height: 8),
            Text(
              '已读：${r.readers.map((p) => personLine(p, withTime: true)).join('、')}',
            ),
          ],
          if (r.unread.isNotEmpty) ...[
            const SizedBox(height: 8),
            Text('未读：${r.unread.map(personLine).join('、')}'),
          ],
          if (r.remindCount > 0) ...[
            const SizedBox(height: 8),
            Text(
              '已催读 ${r.remindCount} 次'
              '${r.lastRemindedAt == null ? '' : '，最近 ${formatDateTime(r.lastRemindedAt)}'}'
              '${r.inRemindCooldown ? '，冷却至 ${formatDateTime(r.remindCooldownUntil)}' : ''}',
              style: const TextStyle(fontSize: 12, color: AppColors.textHint),
            ),
          ],
          if (r.isActive && r.unreadCount > 0) ...[
            const SizedBox(height: 8),
            OutlinedButton.icon(
              onPressed: (_busy || r.inRemindCooldown)
                  ? null
                  : () => _remind(SystemNotice(id: r.id, title: r.title)),
              icon: const Icon(Icons.campaign_outlined, size: 16),
              label: Text(r.inRemindCooldown ? '催读冷却中（4 小时）' : '催读未读成员'),
            ),
          ],
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 16, 12, 8),
          child: Row(
            children: [
              const Expanded(
                child: Text(
                  '系统通知',
                  style: TextStyle(fontSize: 18, fontWeight: FontWeight.w600),
                ),
              ),
              if (_result.unreadCount > 0)
                TextButton(
                  onPressed: _busy ? null : _markAllRead,
                  child: Text('全部标为已读（${_result.unreadCount}）'),
                ),
              if (widget.isAdmin)
                FilledButton.icon(
                  onPressed: _busy ? null : _publish,
                  icon: const Icon(Icons.add, size: 16),
                  label: const Text('发布通知'),
                ),
              IconButton(
                icon: const Icon(Icons.close),
                tooltip: '关闭',
                onPressed: () => Navigator.of(context).pop(),
              ),
            ],
          ),
        ),
        const Divider(height: 1),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : _error != null
              ? Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        _error!,
                        style: const TextStyle(color: AppColors.danger),
                      ),
                      const SizedBox(height: 12),
                      OutlinedButton(onPressed: _load, child: const Text('重试')),
                    ],
                  ),
                )
              : _result.items.isEmpty
              ? const Center(
                  child: Text(
                    '暂无系统通知',
                    style: TextStyle(color: AppColors.textHint),
                  ),
                )
              : ListView.builder(
                  padding: const EdgeInsets.all(16),
                  itemCount: _result.items.length,
                  itemBuilder: (context, i) {
                    final n = _result.items[i];
                    final receipts = _receipts[n.id];
                    return Card(
                      child: Padding(
                        padding: const EdgeInsets.all(14),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Expanded(
                                  child: Text(
                                    n.title,
                                    style: TextStyle(
                                      fontWeight: n.isRead
                                          ? FontWeight.w500
                                          : FontWeight.w700,
                                    ),
                                  ),
                                ),
                                StatusChip(
                                  kind: n.severity == 'critical'
                                      ? StatusKind.failed
                                      : n.severity == 'warn'
                                      ? StatusKind.pending
                                      : StatusKind.draft,
                                  label: _severityLabel(n.severity),
                                ),
                                const SizedBox(width: 6),
                                StatusChip(
                                  kind: n.isRead
                                      ? StatusKind.draft
                                      : StatusKind.inProgress,
                                  label: n.isRead ? '已读' : '未读',
                                ),
                              ],
                            ),
                            if (n.body.isNotEmpty) ...[
                              const SizedBox(height: 6),
                              Text(n.body),
                            ],
                            const SizedBox(height: 6),
                            Text(
                              '${n.isManual ? '人工发布' : '状态派生'}'
                              '${n.createdBy.isEmpty ? '' : ' · ${n.createdBy}'}'
                              ' · ${n.audience == 'admin' ? '仅管理员' : '全体客服'}'
                              ' · ${formatDateTime(n.createdAt)}'
                              '${n.expiresAt == null ? '' : ' · 有效至 ${formatDateTime(n.expiresAt)}'}',
                              style: const TextStyle(
                                fontSize: 12,
                                color: AppColors.textHint,
                              ),
                            ),
                            const SizedBox(height: 8),
                            Wrap(
                              spacing: 8,
                              children: [
                                if (!n.isRead)
                                  OutlinedButton(
                                    onPressed: () => _markRead(n),
                                    child: const Text('标记已读'),
                                  ),
                                if (widget.isAdmin && n.isManual)
                                  OutlinedButton(
                                    onPressed: _receiptsLoading.contains(n.id)
                                        ? null
                                        : () => _toggleReceipts(n),
                                    child: Text(
                                      _receiptsLoading.contains(n.id)
                                          ? '读取回执中…'
                                          : receipts != null
                                          ? '收起回执'
                                          : '已读回执',
                                    ),
                                  ),
                                if (widget.isAdmin && n.isManual)
                                  TextButton(
                                    onPressed: () => _deactivate(n),
                                    child: const Text('下线'),
                                  ),
                                if (!n.isManual)
                                  const Text(
                                    '状态派生通知不做回执、不催读',
                                    style: TextStyle(
                                      fontSize: 12,
                                      color: AppColors.textHint,
                                    ),
                                  ),
                              ],
                            ),
                            if (receipts != null) _receiptsView(receipts),
                          ],
                        ),
                      ),
                    );
                  },
                ),
        ),
        if (_result.truncated)
          const Padding(
            padding: EdgeInsets.all(8),
            child: Text(
              '通知较多，仅显示最近 100 条（未读优先）。',
              style: TextStyle(fontSize: 12, color: AppColors.textHint),
            ),
          ),
      ],
    );
  }
}

class _NoticeDraft {
  const _NoticeDraft({
    required this.title,
    required this.body,
    required this.severity,
    required this.audience,
    required this.expiresDays,
  });

  final String title;
  final String body;
  final String severity;
  final String audience;
  final int expiresDays;
}

class _PublishNoticeDialog extends StatefulWidget {
  const _PublishNoticeDialog();

  @override
  State<_PublishNoticeDialog> createState() => _PublishNoticeDialogState();
}

class _PublishNoticeDialogState extends State<_PublishNoticeDialog> {
  final _titleController = TextEditingController();
  final _bodyController = TextEditingController();
  final _daysController = TextEditingController(text: '0');
  String _severity = 'info';
  String _audience = 'all';
  String _error = '';

  @override
  void dispose() {
    _titleController.dispose();
    _bodyController.dispose();
    _daysController.dispose();
    super.dispose();
  }

  void _submit() {
    final title = _titleController.text.trim();
    if (title.isEmpty || title.length > 80) {
      setState(() => _error = '标题须为 1–80 字');
      return;
    }
    if (_bodyController.text.trim().length > 1000) {
      setState(() => _error = '正文最多 1000 字');
      return;
    }
    final days = int.tryParse(_daysController.text.trim());
    if (days == null || days < 0 || days > 365) {
      setState(() => _error = '有效天数须为 0–365（0=长期）');
      return;
    }
    Navigator.of(context).pop(
      _NoticeDraft(
        title: title,
        body: _bodyController.text.trim(),
        severity: _severity,
        audience: _audience,
        expiresDays: days,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('发布系统通知'),
      content: SizedBox(
        width: 440,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: _titleController,
              decoration: const InputDecoration(labelText: '标题（1–80 字）'),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _bodyController,
              maxLines: 4,
              decoration: const InputDecoration(labelText: '正文（最多 1000 字）'),
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: DropdownButtonFormField<String>(
                    initialValue: _severity,
                    decoration: const InputDecoration(labelText: '级别'),
                    items: const [
                      DropdownMenuItem(value: 'info', child: Text('通知')),
                      DropdownMenuItem(value: 'warn', child: Text('提醒')),
                      DropdownMenuItem(value: 'critical', child: Text('重要')),
                    ],
                    onChanged: (v) {
                      if (v != null) setState(() => _severity = v);
                    },
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: DropdownButtonFormField<String>(
                    initialValue: _audience,
                    decoration: const InputDecoration(labelText: '可见范围'),
                    items: const [
                      DropdownMenuItem(value: 'all', child: Text('全体客服')),
                      DropdownMenuItem(value: 'admin', child: Text('仅管理员')),
                    ],
                    onChanged: (v) {
                      if (v != null) setState(() => _audience = v);
                    },
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _daysController,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(labelText: '有效天数（0=长期）'),
            ),
            if (_error.isNotEmpty) ...[
              const SizedBox(height: 8),
              Text(_error, style: const TextStyle(color: AppColors.danger)),
            ],
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('取消'),
        ),
        FilledButton(onPressed: _submit, child: const Text('发布')),
      ],
    );
  }
}
