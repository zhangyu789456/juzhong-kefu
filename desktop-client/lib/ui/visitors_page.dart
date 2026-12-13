/// 实时访客监控页：在线访客列表（当前页面、停留、来源、设备）、
/// 详情抽屉（历史访问记录）、主动邀请（120 秒过期）。
///
/// 桌面端是客服侧：只轮询 listVisitors + inviteVisitor，
/// 不上报 visitorHeartbeat（API.md §4.2：心跳由访客端 SDK 发）。
library;

import 'package:flutter/material.dart';

import '../api/actions.dart';
import '../api/api_client.dart';
import '../api/polling.dart';
import '../models/models.dart';
import '../state/conversation_state.dart';
import '../theme/app_theme.dart';
import 'chat/chat_format.dart';

class VisitorsPage extends StatefulWidget {
  const VisitorsPage({super.key, required this.api, this.state});

  final JuzhongApi api;

  /// 工作台会话状态（可选）：每次刷新后把在线访客数上报给它，
  /// 供左侧导航“实时访客”角标使用。不传则不影响本页功能。
  final ConversationState? state;

  @override
  State<VisitorsPage> createState() => _VisitorsPageState();
}

class _VisitorsPageState extends State<VisitorsPage> {
  List<VisitorSession> _visitors = [];
  int _onlineCount = 0;
  int _unchattedCount = 0;
  bool _loading = true;
  String? _error;
  VisitorSession? _selected;
  VisitorHistory? _history;
  bool _historyLoading = false;
  bool _inviting = false;

  late final PollingTimer _timer = PollingTimer(
    onTick: _refresh,
    foregroundInterval: const Duration(seconds: 3),
    backgroundInterval: const Duration(seconds: 12),
  );

  @override
  void initState() {
    super.initState();
    _refresh();
    _timer.startAdaptive();
  }

  @override
  void dispose() {
    _timer.dispose();
    super.dispose();
  }

  Future<void> _refresh() async {
    try {
      final result = await widget.api.listVisitors();
      if (!mounted) return;
      setState(() {
        _visitors = result.visitors;
        _onlineCount = result.onlineCount;
        _unchattedCount = result.unchattedCount;
        _loading = false;
        _error = null;
      });
      widget.state?.updateVisitorCount(result.onlineCount);
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = e.message;
      });
    }
  }

  Future<void> _select(VisitorSession visitor) async {
    setState(() {
      _selected = visitor;
      _history = null;
      _historyLoading = true;
    });
    try {
      final history = await widget.api.getVisitorHistory(
        visitorId: visitor.visitorId,
      );
      if (!mounted) return;
      setState(() => _history = history);
    } on ApiException {
      // 历史拉取失败不阻塞详情展示（列表字段已足够）。
    } finally {
      if (mounted) setState(() => _historyLoading = false);
    }
  }

  Future<void> _invite(VisitorSession visitor) async {
    setState(() => _inviting = true);
    try {
      final result = await widget.api.inviteVisitor(
        visitorId: visitor.visitorId,
      );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            result.alreadyInvited
                ? '该访客已有待处理的邀请（120 秒内有效）'
                : '邀请已发送，120 秒内未回应视为过期',
          ),
        ),
      );
      await _refresh();
    } on ApiException catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(e.message)));
    } finally {
      if (mounted) setState(() => _inviting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Container(
                height: 56,
                padding: const EdgeInsets.symmetric(horizontal: 16),
                decoration: const BoxDecoration(
                  color: AppColors.cardBg,
                  border: Border(bottom: BorderSide(color: AppColors.border)),
                ),
                child: Row(
                  children: [
                    const Text(
                      '实时访客',
                      style: TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(width: 12),
                    StatusChip(
                      kind: StatusKind.success,
                      label: '在线 $_onlineCount 人',
                    ),
                    const SizedBox(width: 6),
                    StatusChip(
                      kind: StatusKind.pending,
                      label: '未发起对话 $_unchattedCount 人',
                    ),
                    const Spacer(),
                    IconButton(
                      icon: const Icon(Icons.refresh, size: 20),
                      tooltip: '立即刷新',
                      onPressed: _refresh,
                    ),
                  ],
                ),
              ),
              Expanded(child: _buildList()),
            ],
          ),
        ),
        if (_selected != null)
          _VisitorDetail(
            visitor: _selected!,
            history: _history,
            historyLoading: _historyLoading,
            inviting: _inviting,
            onClose: () => setState(() => _selected = null),
            onInvite: () => _invite(_selected!),
          ),
      ],
    );
  }

  Widget _buildList() {
    if (_loading) {
      return const Center(child: CircularProgressIndicator());
    }
    if (_error != null && _visitors.isEmpty) {
      return Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(_error!, style: const TextStyle(color: AppColors.danger)),
            const SizedBox(height: 12),
            OutlinedButton(onPressed: _refresh, child: const Text('重试')),
          ],
        ),
      );
    }
    if (_visitors.isEmpty) {
      return Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Image.asset('assets/images/mascot-main.png', width: 96, height: 96),
            const SizedBox(height: 12),
            const Text(
              '当前没有在线访客',
              style: TextStyle(fontSize: 14, color: AppColors.textSecondary),
            ),
            const SizedBox(height: 4),
            const Text(
              '访客打开网站后会在这里出现（3 分钟无心跳视为离开）',
              style: TextStyle(fontSize: 12, color: AppColors.textHint),
            ),
          ],
        ),
      );
    }
    return ListView.builder(
      itemCount: _visitors.length,
      itemBuilder: (context, i) {
        final v = _visitors[i];
        final selected = _selected?.visitorId == v.visitorId;
        final hasPendingInvite = v.pendingInvite != null;
        return InkWell(
          onTap: () => _select(v),
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
            decoration: BoxDecoration(
              color: selected ? AppColors.primaryLightBg : null,
              border: const Border(bottom: BorderSide(color: AppColors.border)),
            ),
            child: Row(
              children: [
                CircleAvatar(
                  radius: 18,
                  backgroundColor: AppColors.primaryLightBg,
                  child: Icon(
                    v.device == 'mobile' ? Icons.smartphone : Icons.computer,
                    size: 18,
                    color: AppColors.primary,
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Flexible(
                            child: Text(
                              v.name.isEmpty ? '匿名访客' : v.name,
                              style: const TextStyle(
                                fontSize: 14,
                                fontWeight: FontWeight.w500,
                              ),
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                          if (v.hasConversation) ...[
                            const SizedBox(width: 6),
                            const StatusChip(
                              kind: StatusKind.inProgress,
                              label: '已发起对话',
                            ),
                          ],
                          if (hasPendingInvite) ...[
                            const SizedBox(width: 6),
                            const StatusChip(
                              kind: StatusKind.pending,
                              label: '已邀请',
                            ),
                          ],
                        ],
                      ),
                      const SizedBox(height: 2),
                      Text(
                        v.currentTitle.isEmpty
                            ? v.currentUrl
                            : '${v.currentTitle} · ${v.currentUrl}',
                        style: const TextStyle(
                          fontSize: 12,
                          color: AppColors.textSecondary,
                        ),
                        overflow: TextOverflow.ellipsis,
                      ),
                      const SizedBox(height: 2),
                      Text(
                        [
                          if (v.referrerDomain.isNotEmpty)
                            '来源：${v.referrerDomain}',
                          '本页停留 ${formatDuration(v.staySeconds)}',
                          '总计 ${formatDuration(v.totalSeconds)}',
                          if (v.region.isNotEmpty) v.region,
                          v.browser,
                        ].join(' · '),
                        style: const TextStyle(
                          fontSize: 12,
                          color: AppColors.textHint,
                        ),
                        overflow: TextOverflow.ellipsis,
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 8),
                OutlinedButton(
                  onPressed: hasPendingInvite || _inviting
                      ? null
                      : () => _invite(v),
                  child: Text(hasPendingInvite ? '已邀请' : '邀请对话'),
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}

/// 访客详情抽屉：基本信息 + 历史访问记录。
class _VisitorDetail extends StatelessWidget {
  const _VisitorDetail({
    required this.visitor,
    required this.history,
    required this.historyLoading,
    required this.inviting,
    required this.onClose,
    required this.onInvite,
  });

  final VisitorSession visitor;
  final VisitorHistory? history;
  final bool historyLoading;
  final bool inviting;
  final VoidCallback onClose;
  final VoidCallback onInvite;

  @override
  Widget build(BuildContext context) {
    String sourceLabel(String t) => switch (t) {
      'direct' => '直接访问',
      'search' => '搜索',
      'external' => '外链',
      _ => t.isEmpty ? '未知' : t,
    };
    String eventLabel(String t) => switch (t) {
      'page_view' => '浏览页面',
      'invite_sent' => '发出邀请',
      'invite_accepted' => '接受邀请',
      'invite_declined' => '拒绝邀请',
      'invite_ignored' => '忽略邀请',
      'invite_expired' => '邀请过期',
      'conversation_started' => '发起对话',
      'left' => '离开',
      _ => t,
    };
    return Container(
      width: 320,
      decoration: const BoxDecoration(
        color: AppColors.cardBg,
        border: Border(left: BorderSide(color: AppColors.border)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 8, 12),
            child: Row(
              children: [
                const Text(
                  '访客详情',
                  style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
                ),
                const Spacer(),
                IconButton(
                  icon: const Icon(Icons.close, size: 18),
                  onPressed: onClose,
                ),
              ],
            ),
          ),
          const Divider(height: 1),
          Expanded(
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                _DetailRow(
                  label: '访客',
                  value: visitor.name.isEmpty ? '匿名访客' : visitor.name,
                ),
                _DetailRow(
                  label: '当前页面',
                  value: visitor.currentTitle.isEmpty
                      ? visitor.currentUrl
                      : '${visitor.currentTitle}\n${visitor.currentUrl}',
                ),
                _DetailRow(
                  label: '来源',
                  value: [
                    sourceLabel(visitor.sourceType),
                    if (visitor.referrerDomain.isNotEmpty)
                      visitor.referrerDomain,
                  ].join(' · '),
                ),
                _DetailRow(
                  label: '设备',
                  value:
                      '${visitor.device == 'mobile' ? '手机' : '桌面'} · ${visitor.browser}',
                ),
                if (visitor.region.isNotEmpty)
                  _DetailRow(label: '地区', value: visitor.region),
                _DetailRow(
                  label: '本页停留',
                  value: formatDuration(visitor.staySeconds),
                ),
                _DetailRow(
                  label: '本次访问',
                  value: formatDuration(visitor.totalSeconds),
                ),
                _DetailRow(
                  label: '首次出现',
                  value: visitor.firstSeenAt == null
                      ? ''
                      : formatDayLabel(visitor.firstSeenAt!),
                ),
                if (history != null)
                  _DetailRow(label: '历史访问', value: '${history!.visitCount} 次'),
                const SizedBox(height: 12),
                ElevatedButton.icon(
                  onPressed: visitor.pendingInvite != null || inviting
                      ? null
                      : onInvite,
                  icon: const Icon(Icons.chat_bubble_outline, size: 16),
                  label: Text(
                    visitor.pendingInvite != null ? '已邀请（120 秒内有效）' : '主动邀请对话',
                  ),
                ),
                if (visitor.pendingInvite != null)
                  Padding(
                    padding: const EdgeInsets.only(top: 8),
                    child: Text(
                      '由 ${visitor.pendingInvite!.agentName} 发出，'
                      '${visitor.pendingInvite!.createdAt == null ? '' : formatDayLabel(visitor.pendingInvite!.createdAt!)}',
                      style: const TextStyle(
                        fontSize: 12,
                        color: AppColors.textHint,
                      ),
                    ),
                  ),
                const SizedBox(height: 16),
                const Text(
                  '历史访问记录',
                  style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
                ),
                const SizedBox(height: 8),
                if (historyLoading)
                  const Center(child: CircularProgressIndicator())
                else if (history == null || history!.events.isEmpty)
                  const Text(
                    '暂无历史记录',
                    style: TextStyle(fontSize: 13, color: AppColors.textHint),
                  )
                else
                  for (final event in history!.events)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Container(
                            width: 8,
                            height: 8,
                            margin: const EdgeInsets.only(top: 5),
                            decoration: const BoxDecoration(
                              color: AppColors.primary,
                              shape: BoxShape.circle,
                            ),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  '${eventLabel(event.type)}${event.detail.isEmpty ? '' : '：${event.detail}'}',
                                  style: const TextStyle(fontSize: 13),
                                ),
                                Text(
                                  event.createdAt == null
                                      ? ''
                                      : formatDayLabel(event.createdAt!),
                                  style: const TextStyle(
                                    fontSize: 11,
                                    color: AppColors.textHint,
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
          ),
        ],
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
    if (value.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 72,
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
