/// 通话记录（资料区）与统计页通话卡片。
///
/// 集成说明：
/// - 资料区：会话详情右侧客户信息栏放 [CallHistorySection]，
///   传入当前会话 id 与 [JuzhongApi]，它自己调 listCallHistory；
/// - 统计页：通话卡片放 [CallStatsCard]，传入 `stats` 动作返回的
///   [Stats]（callsTotal / callsMissed 字段），统计同事接入时直接嵌。
library;

import 'package:flutter/material.dart';

import '../../api/actions.dart';
import '../../models/call.dart';
import '../../models/stats.dart';
import '../../theme/app_theme.dart';
import 'transfer_helpers.dart';

/// 资料区“通话记录”区块：按会话拉取并展示通话记录。
class CallHistorySection extends StatefulWidget {
  const CallHistorySection({
    super.key,
    required this.api,
    required this.conversationId,
  });

  final JuzhongApi api;
  final int conversationId;

  @override
  State<CallHistorySection> createState() => _CallHistorySectionState();
}

class _CallHistorySectionState extends State<CallHistorySection> {
  List<CallSession>? _items;
  String? _error;
  bool _loading = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(covariant CallHistorySection oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.conversationId != widget.conversationId) _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final items = await widget.api.listCallHistory(
        conversationId: widget.conversationId,
      );
      if (!mounted) return;
      setState(() => _items = items);
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            const Text(
              '通话记录',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
            ),
            const Spacer(),
            IconButton(
              icon: const Icon(Icons.refresh_outlined, size: 18),
              color: AppColors.infoGrayBlue,
              tooltip: '刷新通话记录',
              onPressed: _loading ? null : _load,
            ),
          ],
        ),
        const SizedBox(height: 8),
        if (_loading)
          const Center(
            child: Padding(
              padding: EdgeInsets.all(16),
              child: CircularProgressIndicator(),
            ),
          )
        else if (_error != null)
          Text(
            '加载失败：$_error',
            style: const TextStyle(fontSize: 12, color: AppColors.danger),
          )
        else
          CallHistoryList(items: _items ?? const []),
      ],
    );
  }
}

/// 通话记录列表（纯展示，可直接用于资料区）。
class CallHistoryList extends StatelessWidget {
  const CallHistoryList({super.key, required this.items});

  final List<CallSession> items;

  @override
  Widget build(BuildContext context) {
    if (items.isEmpty) {
      return Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Image.asset(
            'assets/images/mascot-main.png',
            width: 72,
            height: 72,
            errorBuilder: (_, _, _) => const SizedBox(height: 72),
          ),
          const SizedBox(height: 8),
          const Text(
            '暂无通话记录',
            style: TextStyle(fontSize: 12, color: AppColors.textHint),
          ),
        ],
      );
    }
    return Column(
      children: items
          .map(
            (call) => Container(
              padding: const EdgeInsets.symmetric(vertical: 8),
              decoration: const BoxDecoration(
                border: Border(bottom: BorderSide(color: AppColors.border)),
              ),
              child: Row(
                children: [
                  CircleAvatar(
                    radius: 16,
                    backgroundColor: AppColors.primaryLightBg,
                    child: Icon(
                      call.type == 'video'
                          ? Icons.videocam_outlined
                          : Icons.phone_outlined,
                      size: 16,
                      color: AppColors.primary,
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          call.callerRole == 'agent'
                              ? '我发起了${call.type == 'video' ? '视频' : '语音'}通话'
                              : '访客发起了${call.type == 'video' ? '视频' : '语音'}通话',
                          style: const TextStyle(fontSize: 14),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          [
                            formatDateTime(call.createdAt),
                            if (call.isActive || call.status == 'ended')
                              '时长 ${formatCallDuration(Duration(seconds: call.durationSeconds))}',
                          ].where((s) => s.isNotEmpty).join(' · '),
                          style: const TextStyle(
                            fontSize: 12,
                            color: AppColors.textHint,
                          ),
                        ),
                      ],
                    ),
                  ),
                  StatusChip(
                    kind: callStatusKind(call.status),
                    label: callStatusLabel(call.status),
                  ),
                ],
              ),
            ),
          )
          .toList(),
    );
  }
}

/// 统计页通话卡片：通话总数 / 未接来电 / 接通率。
/// 口径与 stats 动作一致：按对话创建时间筛选（range 决定 7d/30d/all），
/// 演示数据排除；服务端读取上限对话 2000（API.md 缺口 G11），
/// 卡片下方如实注明口径。
class CallStatsCard extends StatelessWidget {
  const CallStatsCard({super.key, required this.stats});

  final Stats stats;

  @override
  Widget build(BuildContext context) {
    final total = stats.callsTotal;
    final missed = stats.callsMissed;
    final answered = total - missed < 0 ? 0 : total - missed;
    final rate = total > 0 ? answered / total : null;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              '通话',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: _StatNumber(label: '通话总数', value: '$total'),
                ),
                Expanded(
                  child: _StatNumber(label: '未接来电', value: '$missed'),
                ),
                Expanded(
                  child: _StatNumber(
                    label: '接通率',
                    value: rate == null
                        ? '—'
                        : '${(rate * 100).toStringAsFixed(1)}%',
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            const Text(
              '口径：按对话创建时间筛选，演示数据已排除；数据量大时服务端上限为 2000 条对话。',
              style: TextStyle(fontSize: 12, color: AppColors.textHint),
            ),
          ],
        ),
      ),
    );
  }
}

class _StatNumber extends StatelessWidget {
  const _StatNumber({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          value,
          style: const TextStyle(
            fontSize: 24,
            height: 32 / 24,
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: 2),
        Text(
          label,
          style: const TextStyle(fontSize: 12, color: AppColors.textHint),
        ),
      ],
    );
  }
}
