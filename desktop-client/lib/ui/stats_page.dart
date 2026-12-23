/// 数据统计页（API.md §3.16 stats，§3.13.1 getAiInsights，§4.1）。
///
/// - 时间范围：近 7 天 / 近 30 天 / 全部；切换范围时保留上期数据
///   不闪白屏（keepPreviousData 等价行为）。
/// - 关键指标一屏（RESEARCH §1.5）：对话总量、首次回复、满意率、
///   AI 独立解决率放顶部一排，涨跌对比上一周期（沿用 comparisons 口径）。
///   满意率：服务端只提供满意度均分与评价数，未提供好评占比口径，
///   此处展示均分（/5）并在口径卡注明；人工与 AI 满意度分开统计：
///   服务端未提供该拆分口径，AI 侧质量信号见 AI 洞察的质检均分与
///   情绪分布，不编造拆分数字。
/// - 渠道 / 客服 / 来源平台拆开看：渠道即来源平台（网站/公众号/
///   小程序/APP/对话链接），见渠道分布；客服见客服排行；指标卡
///   本身为总体口径（stats 只支持时间范围筛选），不随渠道/客服
///   筛选变化，口径卡注明。
/// - 12 张指标卡含环比：comparisons 里的本期值、上期值、环比百分比
///   与绝对差值；上期为 0 时只显示绝对差值、不算百分比。
/// - 趋势 / 渠道分布 / 客服排行；SLA 达成率；AI 独立解决率；
///   会员统计；平均首次响应时长与转人工率。
/// - 口径在页内注明（见底部口径卡片）。
/// - 轮询 10 秒（stats 与 getAiInsights 均为 10 秒档）。
/// - 缺口 G11：stats 服务端读取上限为对话 2000 / 消息 10000 /
///   工单 1000，超量静默截断且无提示，页内注明数据口径与上限。
library;

import 'package:flutter/material.dart';

import '../api/actions.dart';
import '../api/api_client.dart';
import '../api/polling.dart';
import '../models/models.dart';
import '../theme/app_theme.dart';
import 'call/call.dart';
import 'reports_customers.dart';

String _fmtDateTime(DateTime dt) {
  final l = dt.toLocal();
  String two(int n) => n.toString().padLeft(2, '0');
  return '${l.year}-${two(l.month)}-${two(l.day)} ${two(l.hour)}:${two(l.minute)}';
}

/// 环比原始项（stats.comparisonsRaw 的值结构：
/// {current, previous, delta, deltaPct[, sample, prevSample]}）。
class _Comparison {
  final num? current;
  final num? previous;
  final num? delta;
  final num? deltaPct;

  const _Comparison({this.current, this.previous, this.delta, this.deltaPct});

  factory _Comparison.from(dynamic v) {
    num? asNum(dynamic x) {
      if (x is num) return x;
      if (x is String) return num.tryParse(x);
      return null;
    }

    if (v is Map) {
      return _Comparison(
        current: asNum(v['current']),
        previous: asNum(v['previous']),
        delta: asNum(v['delta']),
        deltaPct: asNum(v['deltaPct']),
      );
    }
    return const _Comparison();
  }
}

/// 指标值种类（决定格式化方式）。
enum _MetricKind { count, percent, seconds, score }

/// 把服务端比率换算成百分点数值。
///
/// 服务端口径不统一（实测）：v1.5.0 的 handoffRate 直接返回百分数
/// （2/3 → 66.7），API.md 记的口径是 0–1 比率。绝对值 > 1 时按
/// 已是百分数处理，≤ 1 时按比率 ×100；两种服务端都显示正确。
/// （百分数口径下 <1% 的极小比率会被误读为比率，属可接受取舍。）
double _asPercentPoints(num v) {
  final d = v.toDouble();
  return d.abs() > 1 ? d : d * 100;
}

String _fmtValue(num? v, _MetricKind kind) {
  if (v == null) return '—';
  return switch (kind) {
    _MetricKind.count => v.toInt().toString(),
    _MetricKind.percent => '${_asPercentPoints(v).toStringAsFixed(1)}%',
    _MetricKind.seconds => _fmtSeconds(v.toDouble()),
    _MetricKind.score => '${v.toDouble().toStringAsFixed(2)} / 5',
  };
}

/// 秒数格式化：不足 60 秒显示“X 秒”，否则“X 分 Y 秒”。
String _fmtSeconds(double seconds) {
  final s = seconds.round();
  if (s < 60) return '$s 秒';
  return '${s ~/ 60} 分 ${s % 60} 秒';
}

String _fmtDelta(num? delta, num? deltaPct, _MetricKind kind) {
  if (delta == null) return '暂无上期对比';
  final sign = delta > 0 ? '+' : '';
  final deltaText = switch (kind) {
    _MetricKind.percent =>
      '$sign${_asPercentPoints(delta).toStringAsFixed(1)} 个百分点',
    _MetricKind.seconds => '$sign${_fmtSeconds(delta.toDouble())}',
    _MetricKind.score => '$sign${delta.toDouble().toStringAsFixed(2)}',
    _MetricKind.count => '$sign${delta.toInt()}',
  };
  if (deltaPct == null) return '较上期 $deltaText（上期为 0，未算百分比）';
  final pctSign = deltaPct > 0 ? '+' : '';
  return '较上期 $deltaText（$pctSign${(deltaPct.toDouble() * 100).toStringAsFixed(1)}%）';
}

class StatsPage extends StatefulWidget {
  const StatsPage({super.key, required this.api, this.isAdmin = false});

  /// 服务端动作封装（由工作台注入）。
  final JuzhongApi api;

  /// 是否管理员（质检报表入口门控，服务端仍拦截）。
  final bool isAdmin;

  @override
  State<StatsPage> createState() => _StatsPageState();
}

class _StatsPageState extends State<StatsPage> {
  String _range = '7d';
  Stats? _stats;
  AiInsights? _insights;
  bool _loading = false;
  String? _error;

  /// AI 洞察单独的失败原因（旧服务端无 getAiInsights 时只降级洞察卡片，
  /// 不拖垮整个统计页；v1.5.0 服务端实测）。
  String? _insightsError;

  /// 结单小结统计（getWrapupStats，服务端 v4.7.3）：独立加载，
  /// 旧服务端无此动作时只降级小结卡，不拖垮统计页。
  WrapupStats? _wrapup;
  String? _wrapupError;
  DateTime? _updatedAt;
  late final PollingTimer _polling;

  static const _rangeLabels = {'7d': '近 7 天', '30d': '近 30 天', 'all': '全部'};

  @override
  void initState() {
    super.initState();
    _polling = PollingTimer(onTick: _refreshQuiet);
    _refresh();
    _polling.startTenSeconds();
  }

  @override
  void dispose() {
    _polling.dispose();
    super.dispose();
  }

  Future<void> _refresh() async {
    await _load(showLoading: true);
  }

  /// 轮询刷新：失败时不弹 SnackBar（避免每 10 秒打扰），只记错误条。
  Future<void> _refreshQuiet() async {
    await _load(showLoading: false);
  }

  Future<void> _load({required bool showLoading}) async {
    if (_loading) return;
    if (showLoading && _stats == null) {
      setState(() => _loading = true);
    }
    try {
      final stats = await widget.api.stats(range: _range);
      if (!mounted) return;
      setState(() {
        _stats = stats;
        _error = null;
        _updatedAt = DateTime.now();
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
        _error = '加载统计失败：$e';
        _loading = false;
      });
    }
    // AI 洞察独立加载：服务端没有 getAiInsights（如 v1.5.0）时只让
    // 洞察卡片显示不可用，统计主体照常展示，不整页报错。
    try {
      final insights = await widget.api.getAiInsights();
      if (!mounted) return;
      setState(() {
        _insights = insights;
        _insightsError = null;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _insightsError = e.message);
    } catch (_) {
      if (!mounted) return;
      setState(() => _insightsError = 'AI 洞察加载失败');
    }
    // 结单小结分布独立加载（同当前范围；管理员团队、普通客服
    // 只看自己接待，服务端按作用域返回）。
    try {
      final wrapup = await widget.api.getWrapupStats(range: _range);
      if (!mounted) return;
      setState(() {
        _wrapup = wrapup;
        _wrapupError = null;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _wrapupError = e.message);
    } catch (_) {
      if (!mounted) return;
      setState(() => _wrapupError = '结单小结统计加载失败');
    }
  }

  void _setRange(String range) {
    if (range == _range) return;
    setState(() => _range = range);
    // 切换范围时保留旧数据（不清空 _stats），新数据回来再替换。
    _load(showLoading: false);
  }

  @override
  Widget build(BuildContext context) {
    final stats = _stats;
    return SingleChildScrollView(
      padding: const EdgeInsets.all(24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _buildHeader(),
          const SizedBox(height: 12),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              OutlinedButton.icon(
                onPressed: () => showPerformanceDialog(context, widget.api),
                icon: const Icon(Icons.badge_outlined, size: 16),
                label: const Text('客服绩效报表'),
              ),
              OutlinedButton.icon(
                onPressed: () => showGoalsDialog(
                  context,
                  widget.api,
                  isAdmin: widget.isAdmin,
                ),
                icon: const Icon(Icons.flag_outlined, size: 16),
                label: const Text('月度绩效目标'),
              ),
              OutlinedButton.icon(
                onPressed: () => showDigestDialog(context, widget.api),
                icon: const Icon(Icons.newspaper_outlined, size: 16),
                label: const Text('每日运营简报'),
              ),
              if (widget.isAdmin)
                OutlinedButton.icon(
                  onPressed: () => showQualityDialog(context, widget.api),
                  icon: const Icon(Icons.fact_check_outlined, size: 16),
                  label: const Text('服务评分质检报表'),
                ),
            ],
          ),
          if (_error != null) ...[
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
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
                      _error!,
                      style: const TextStyle(
                        fontSize: 14,
                        color: AppColors.danger,
                      ),
                    ),
                  ),
                  TextButton(onPressed: _refresh, child: const Text('重试')),
                ],
              ),
            ),
          ],
          if (_loading && stats == null) ...[
            const SizedBox(height: 48),
            const Center(child: CircularProgressIndicator()),
          ] else if (stats != null) ...[
            const SizedBox(height: 16),
            _buildKeyMetrics(stats),
            const SizedBox(height: 16),
            const Text(
              '全部指标',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 8),
            _buildMetricGrid(stats),
            const SizedBox(height: 16),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(flex: 2, child: _buildTrendCard(stats)),
                const SizedBox(width: 16),
                Expanded(flex: 1, child: _buildChannelCard(stats)),
              ],
            ),
            const SizedBox(height: 16),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(child: _buildAgentCard(stats)),
                const SizedBox(width: 16),
                Expanded(child: _buildSlaCard(stats)),
                const SizedBox(width: 16),
                Expanded(child: _buildMemberCard(stats)),
              ],
            ),
            const SizedBox(height: 16),
            _buildAiInsightsCard(),
            const SizedBox(height: 16),
            _buildWrapupCard(),
            const SizedBox(height: 16),
            CallStatsCard(stats: stats),
            const SizedBox(height: 16),
            _buildCaliberCard(),
          ],
        ],
      ),
    );
  }

  Widget _buildHeader() {
    return Row(
      children: [
        const Text(
          '数据统计',
          style: TextStyle(fontSize: 20, fontWeight: FontWeight.w600),
        ),
        const SizedBox(width: 12),
        if (_updatedAt != null)
          Flexible(
            child: Text(
              '更新于 ${_fmtDateTime(_updatedAt!)} · 每 10 秒自动刷新',
              style: const TextStyle(fontSize: 12, color: AppColors.textHint),
              overflow: TextOverflow.ellipsis,
            ),
          ),
        const Spacer(),
        SegmentedButton<String>(
          segments: _rangeLabels.entries
              .map(
                (e) =>
                    ButtonSegment<String>(value: e.key, label: Text(e.value)),
              )
              .toList(),
          selected: {_range},
          onSelectionChanged: (s) => _setRange(s.first),
          showSelectedIcon: false,
          style: ButtonStyle(
            visualDensity: VisualDensity.compact,
            tapTargetSize: MaterialTapTargetSize.shrinkWrap,
          ),
        ),
        const SizedBox(width: 8),
        OutlinedButton.icon(
          onPressed: _refresh,
          icon: const Icon(Icons.refresh, size: 16),
          label: const Text('刷新'),
        ),
      ],
    );
  }

  /// 关键指标一屏（RESEARCH §1.5）：对话总量、首次回复、满意率、
  /// AI 独立解决率，涨跌对比上一周期（comparisons 口径，与下方
  /// 全部指标的对应卡片同口径；标签用调研措辞，与下方卡片略有区别）。
  /// 满意率此处为满意度均分（/5）：服务端只提供均分与评价数，
  /// 未提供好评占比口径，见口径卡说明。
  Widget _buildKeyMetrics(Stats stats) {
    final c = stats.comparisonsRaw;
    _Comparison comp(String key) => _Comparison.from(c[key]);
    final cards = <_MetricCardData>[
      _MetricCardData(
        label: '对话总量',
        value: _fmtValue(
          comp('total').current ?? stats.total,
          _MetricKind.count,
        ),
        previous: comp('total').previous,
        delta: comp('total').delta,
        deltaPct: comp('total').deltaPct,
        kind: _MetricKind.count,
        hint: '本期对话总数',
      ),
      _MetricCardData(
        label: '首次回复',
        value: _fmtValue(
          comp('avgFirstResponseSeconds').current ??
              stats.avgFirstResponseSeconds,
          _MetricKind.seconds,
        ),
        previous: comp('avgFirstResponseSeconds').previous,
        delta: comp('avgFirstResponseSeconds').delta,
        deltaPct: comp('avgFirstResponseSeconds').deltaPct,
        kind: _MetricKind.seconds,
        hint: '访客首条消息 → 首次客服/AI 回复（欢迎语不算）',
      ),
      _MetricCardData(
        label: '满意率',
        value: stats.satisfactionAvg == null
            ? '无评价'
            : _fmtValue(
                comp('satisfactionAvg').current ?? stats.satisfactionAvg,
                _MetricKind.score,
              ),
        previous: comp('satisfactionAvg').previous,
        delta: comp('satisfactionAvg').delta,
        deltaPct: comp('satisfactionAvg').deltaPct,
        kind: _MetricKind.score,
        hint: '满意度均分（共 ${stats.satisfactionCount} 条评价）；服务端未提供好评占比口径',
      ),
      _MetricCardData(
        label: 'AI 独立解决率',
        value: _fmtValue(
          comp('aiResolvedRate').current ?? stats.aiResolvedRate,
          _MetricKind.percent,
        ),
        previous: comp('aiResolvedRate').previous,
        delta: comp('aiResolvedRate').delta,
        deltaPct: comp('aiResolvedRate').deltaPct,
        kind: _MetricKind.percent,
        hint: 'AI 独立解决的对话占比',
      ),
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Text(
          '关键指标',
          style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
        ),
        const SizedBox(height: 4),
        const Text(
          '一屏看核心：对话总量、首次回复、满意率、AI 独立解决率；涨跌对比上一周期',
          style: TextStyle(fontSize: 12, color: AppColors.textHint),
        ),
        const SizedBox(height: 8),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            for (final card in cards) ...[
              Expanded(child: _MetricCard(data: card)),
              if (card != cards.last) const SizedBox(width: 16),
            ],
          ],
        ),
      ],
    );
  }

  /// 12 张指标卡（comparisons 的 12 个键一一对应）。
  ///
  /// 不用 GridView + 固定高：卡片内容高度随环比文案换行而变
  /// （窄屏下可达约 200px），固定 childAspectRatio/mainAxisExtent
  /// 会在窄屏溢出；改用 Column + Row 按内容自适应高度（12 张卡
  /// 数量小，无需 GridView 的懒加载）。
  Widget _buildMetricGrid(Stats stats) {
    final c = stats.comparisonsRaw;
    _Comparison comp(String key) => _Comparison.from(c[key]);
    final cards = <_MetricCardData>[
      _MetricCardData(
        label: '今日对话',
        value: _fmtValue(
          comp('todayCount').current ?? stats.todayCount,
          _MetricKind.count,
        ),
        previous: comp('todayCount').previous,
        delta: comp('todayCount').delta,
        deltaPct: comp('todayCount').deltaPct,
        kind: _MetricKind.count,
        hint: '今日新增对话数，与昨日比',
      ),
      _MetricCardData(
        label: '对话总数',
        value: _fmtValue(
          comp('total').current ?? stats.total,
          _MetricKind.count,
        ),
        previous: comp('total').previous,
        delta: comp('total').delta,
        deltaPct: comp('total').deltaPct,
        kind: _MetricKind.count,
        hint: '本期对话总数',
      ),
      _MetricCardData(
        label: '机器人接待',
        value: _fmtValue(comp('bot').current ?? stats.bot, _MetricKind.count),
        previous: comp('bot').previous,
        delta: comp('bot').delta,
        deltaPct: comp('bot').deltaPct,
        kind: _MetricKind.count,
      ),
      _MetricCardData(
        label: '待接入',
        value: _fmtValue(
          comp('waiting').current ?? stats.waiting,
          _MetricKind.count,
        ),
        previous: comp('waiting').previous,
        delta: comp('waiting').delta,
        deltaPct: comp('waiting').deltaPct,
        kind: _MetricKind.count,
      ),
      _MetricCardData(
        label: '接待中',
        value: _fmtValue(
          comp('active').current ?? stats.active,
          _MetricKind.count,
        ),
        previous: comp('active').previous,
        delta: comp('active').delta,
        deltaPct: comp('active').deltaPct,
        kind: _MetricKind.count,
      ),
      _MetricCardData(
        label: '已结束',
        value: _fmtValue(
          comp('closed').current ?? stats.closed,
          _MetricKind.count,
        ),
        previous: comp('closed').previous,
        delta: comp('closed').delta,
        deltaPct: comp('closed').deltaPct,
        kind: _MetricKind.count,
      ),
      _MetricCardData(
        label: '消息总数',
        value: _fmtValue(
          comp('messageTotal').current ?? stats.messageTotal,
          _MetricKind.count,
        ),
        previous: comp('messageTotal').previous,
        delta: comp('messageTotal').delta,
        deltaPct: comp('messageTotal').deltaPct,
        kind: _MetricKind.count,
      ),
      _MetricCardData(
        label: '平均首次响应',
        value: _fmtValue(
          comp('avgFirstResponseSeconds').current ??
              stats.avgFirstResponseSeconds,
          _MetricKind.seconds,
        ),
        previous: comp('avgFirstResponseSeconds').previous,
        delta: comp('avgFirstResponseSeconds').delta,
        deltaPct: comp('avgFirstResponseSeconds').deltaPct,
        kind: _MetricKind.seconds,
        hint: '访客首条消息 → 首次客服/AI 回复（欢迎语不算），无样本为空',
      ),
      _MetricCardData(
        label: '转人工率',
        value: _fmtValue(
          comp('handoffRate').current ?? stats.handoffRate,
          _MetricKind.percent,
        ),
        previous: comp('handoffRate').previous,
        delta: comp('handoffRate').delta,
        deltaPct: comp('handoffRate').deltaPct,
        kind: _MetricKind.percent,
        hint: '转人工对话数 ÷ 对话总数',
      ),
      _MetricCardData(
        label: 'AI 独立解决率',
        value: _fmtValue(
          comp('aiResolvedRate').current ?? stats.aiResolvedRate,
          _MetricKind.percent,
        ),
        previous: comp('aiResolvedRate').previous,
        delta: comp('aiResolvedRate').delta,
        deltaPct: comp('aiResolvedRate').deltaPct,
        kind: _MetricKind.percent,
        hint: 'AI 独立解决的对话占比',
      ),
      _MetricCardData(
        label: '满意度均分',
        value: stats.satisfactionAvg == null
            ? '无评价'
            : _fmtValue(
                comp('satisfactionAvg').current ?? stats.satisfactionAvg,
                _MetricKind.score,
              ),
        previous: comp('satisfactionAvg').previous,
        delta: comp('satisfactionAvg').delta,
        deltaPct: comp('satisfactionAvg').deltaPct,
        kind: _MetricKind.score,
        hint: '共 ${stats.satisfactionCount} 条评价',
      ),
      _MetricCardData(
        label: '未关闭工单',
        value: _fmtValue(
          comp('ticketOpen').current ?? stats.ticketOpen,
          _MetricKind.count,
        ),
        previous: comp('ticketOpen').previous,
        delta: comp('ticketOpen').delta,
        deltaPct: comp('ticketOpen').deltaPct,
        kind: _MetricKind.count,
      ),
    ];
    final rows = <Widget>[];
    for (var i = 0; i < cards.length; i += 4) {
      final rowCards = cards.sublist(i, (i + 4).clamp(0, cards.length));
      rows.add(
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            for (var j = 0; j < rowCards.length; j++) ...[
              Expanded(child: _MetricCard(data: rowCards[j])),
              if (j < rowCards.length - 1) const SizedBox(width: 16),
            ],
          ],
        ),
      );
      if (i + 4 < cards.length) rows.add(const SizedBox(height: 16));
    }
    return Column(children: rows);
  }

  Widget _buildTrendCard(Stats stats) {
    final trend = stats.trend;
    final max = trend.fold<int>(0, (m, p) => p.count > m ? p.count : m);
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              '对话趋势',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 4),
            const Text(
              '7/30 天按日分桶，全部范围按跨度日/周/月分桶',
              style: TextStyle(fontSize: 12, color: AppColors.textHint),
            ),
            const SizedBox(height: 16),
            if (trend.isEmpty)
              const Text(
                '暂无趋势数据',
                style: TextStyle(fontSize: 14, color: AppColors.textHint),
              )
            else
              SizedBox(
                height: 160,
                child: SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: trend.map((p) {
                      // 柱最高 104：列总高 = 数字约 19 + 4 + 柱 + 4 + 日期约 19 ≤ 150 < 160 容器。
                      final h = max == 0 ? 4.0 : (p.count / max) * 104;
                      return Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 4),
                        child: Column(
                          mainAxisAlignment: MainAxisAlignment.end,
                          children: [
                            Text(
                              p.count.toString(),
                              style: const TextStyle(
                                fontSize: 12,
                                color: AppColors.textSecondary,
                              ),
                            ),
                            const SizedBox(height: 4),
                            Container(
                              width: 24,
                              height: h.clamp(4.0, 104.0),
                              decoration: BoxDecoration(
                                color: AppColors.primary,
                                borderRadius: BorderRadius.circular(4),
                              ),
                            ),
                            const SizedBox(height: 4),
                            SizedBox(
                              width: 56,
                              child: Text(
                                p.day,
                                style: const TextStyle(
                                  fontSize: 12,
                                  color: AppColors.textHint,
                                ),
                                textAlign: TextAlign.center,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                          ],
                        ),
                      );
                    }).toList(),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }

  Widget _buildChannelCard(Stats stats) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              '渠道 / 来源平台分布',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 4),
            const Text(
              '渠道即来源平台（网站 / 公众号 / 小程序 / APP / 对话链接）',
              style: TextStyle(fontSize: 12, color: AppColors.textHint),
            ),
            const SizedBox(height: 16),
            if (stats.byChannel.isEmpty)
              const Text(
                '暂无渠道数据',
                style: TextStyle(fontSize: 14, color: AppColors.textHint),
              )
            else
              for (final item in stats.byChannel)
                _BarRow(
                  label: item.name,
                  value: item.value,
                  max: _maxValue(stats.byChannel),
                ),
          ],
        ),
      ),
    );
  }

  Widget _buildAgentCard(Stats stats) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              '客服排行',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 4),
            const Text(
              '按对话量排序',
              style: TextStyle(fontSize: 12, color: AppColors.textHint),
            ),
            const SizedBox(height: 16),
            if (stats.byAgent.isEmpty)
              const Text(
                '暂无客服数据',
                style: TextStyle(fontSize: 14, color: AppColors.textHint),
              )
            else
              for (final item in stats.byAgent)
                _BarRow(
                  label: item.name,
                  value: item.value,
                  max: _maxValue(stats.byAgent),
                ),
          ],
        ),
      ),
    );
  }

  Widget _buildSlaCard(Stats stats) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'SLA 达成率',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 16),
            Text(
              stats.slaResolveRate == null
                  ? '无样本'
                  : '${_asPercentPoints(stats.slaResolveRate!).toStringAsFixed(1)}%',
              style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: 8),
            Text(
              '按期解决 ${stats.slaResolvedCount} 单',
              style: const TextStyle(fontSize: 14),
            ),
            Text(
              '逾期未关闭 ${stats.slaOverdueOpen} 单',
              style: TextStyle(
                fontSize: 14,
                color: stats.slaOverdueOpen > 0
                    ? AppColors.danger
                    : AppColors.textSecondary,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildMemberCard(Stats stats) {
    final m = stats.memberStats;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              '会员统计',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 16),
            Text(
              '${m.totalMembers} 位会员',
              style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: 8),
            if (m.byLevel.isEmpty)
              const Text(
                '暂无会员等级分布',
                style: TextStyle(fontSize: 14, color: AppColors.textHint),
              )
            else
              for (final lv in m.byLevel)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 2),
                  child: Row(
                    children: [
                      SizedBox(
                        width: 72,
                        child: Text(
                          lv.name,
                          style: const TextStyle(fontSize: 14),
                        ),
                      ),
                      Expanded(
                        child: Text(
                          '${lv.count} 位',
                          style: const TextStyle(
                            fontSize: 14,
                            color: AppColors.textSecondary,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
            const SizedBox(height: 8),
            Text(
              '会员对话 ${m.memberConvs} 条 · 占比 ${_asPercentPoints(m.memberConvRate).toStringAsFixed(1)}%',
              style: const TextStyle(
                fontSize: 14,
                color: AppColors.textSecondary,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildAiInsightsCard() {
    final ins = _insights;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'AI 洞察',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 16),
            if (ins == null && _insightsError != null)
              Text(
                'AI 洞察暂不可用：$_insightsError（当前服务端可能不支持此功能）',
                style: const TextStyle(fontSize: 14, color: AppColors.textHint),
              )
            else if (ins == null)
              const Text(
                '加载中…',
                style: TextStyle(fontSize: 14, color: AppColors.textHint),
              )
            else ...[
              Wrap(
                spacing: 24,
                runSpacing: 8,
                children: [
                  _InsightStat(
                    label: 'AI 独立解决',
                    value:
                        '${_asPercentPoints(ins.aiResolvedRate).toStringAsFixed(1)}%',
                  ),
                  _InsightStat(
                    label: 'AI 解决对话',
                    value: '${ins.aiResolvedCount} 条',
                  ),
                  _InsightStat(label: '已结束对话', value: '${ins.closedCount} 条'),
                  _InsightStat(
                    label: '质检均分',
                    value: ins.qualityCount == 0
                        ? '无样本'
                        : '${ins.avgQualityScore.toStringAsFixed(2)} / 5（${ins.qualityCount} 条）',
                  ),
                  _InsightStat(
                    label: '情绪分布',
                    value:
                        '积极 ${ins.sentimentDistribution['positive'] ?? 0} · '
                        '中性 ${ins.sentimentDistribution['neutral'] ?? 0} · '
                        '消极 ${ins.sentimentDistribution['negative'] ?? 0}',
                  ),
                ],
              ),
              const SizedBox(height: 16),
              const Text(
                '满意度拆分：服务端未提供人工 / AI 满意度分开统计的口径，此处不编造拆分数字；总体满意度见上方关键指标，AI 侧质量信号见上方的质检均分与情绪分布。',
                style: TextStyle(fontSize: 12, color: AppColors.textHint),
              ),
              const SizedBox(height: 16),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          '高频问题',
                          style: TextStyle(
                            fontSize: 14,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        const SizedBox(height: 8),
                        if (ins.topQuestions.isEmpty)
                          const Text(
                            '暂无数据',
                            style: TextStyle(
                              fontSize: 14,
                              color: AppColors.textHint,
                            ),
                          )
                        else
                          for (final q in ins.topQuestions)
                            Padding(
                              padding: const EdgeInsets.symmetric(vertical: 2),
                              child: Text(
                                '${q.question}（${q.hits} 次）',
                                style: const TextStyle(fontSize: 14),
                              ),
                            ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 24),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          '知识缺口',
                          style: TextStyle(
                            fontSize: 14,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        const SizedBox(height: 8),
                        if (ins.knowledgeGaps.isEmpty)
                          const Text(
                            '暂无数据',
                            style: TextStyle(
                              fontSize: 14,
                              color: AppColors.textHint,
                            ),
                          )
                        else
                          for (final g in ins.knowledgeGaps)
                            Padding(
                              padding: const EdgeInsets.symmetric(vertical: 2),
                              child: Text(
                                '${g.question}（${g.count} 次未答上来）',
                                style: const TextStyle(fontSize: 14),
                              ),
                            ),
                      ],
                    ),
                  ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }

  /// 结单小结统计分布卡（v4.7.3）：已结束/已填/未填、填写
  /// 覆盖率、解决率（无样本明示暂无不写 0）、分类与结果分布条。
  Widget _buildWrapupCard() {
    final w = _wrapup;
    Widget body;
    if (_wrapupError != null) {
      body = Text(
        '结单小结统计不可用：$_wrapupError',
        style: const TextStyle(fontSize: 14, color: AppColors.textHint),
      );
    } else if (w == null) {
      body = const Text(
        '正在加载结单小结统计…',
        style: TextStyle(fontSize: 14, color: AppColors.textHint),
      );
    } else if (w.closedTotal == 0) {
      body = const Text(
        '本期暂无已结束会话，结单小结分布暂无样本。',
        style: TextStyle(fontSize: 14, color: AppColors.textHint),
      );
    } else {
      String pct(double? r) =>
          r == null ? '暂无样本' : '${(r * 100).toStringAsFixed(1)}%';
      Widget dist(String title, List<NameValue> items) {
        if (items.isEmpty) {
          return Text(
            '$title：暂无已填小结',
            style: const TextStyle(fontSize: 14, color: AppColors.textHint),
          );
        }
        final maxV = items.map((e) => e.value).reduce((a, b) => a > b ? a : b);
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              title,
              style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 6),
            for (final e in items)
              Padding(
                padding: const EdgeInsets.only(bottom: 6),
                child: Row(
                  children: [
                    SizedBox(
                      width: 110,
                      child: Text(
                        e.name,
                        style: const TextStyle(fontSize: 13),
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                    Expanded(
                      child: LinearProgressIndicator(
                        value: maxV == 0 ? 0 : e.value / maxV,
                        minHeight: 8,
                      ),
                    ),
                    const SizedBox(width: 8),
                    Text('${e.value}', style: const TextStyle(fontSize: 13)),
                  ],
                ),
              ),
          ],
        );
      }

      body = Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            spacing: 20,
            runSpacing: 8,
            children: [
              Text(
                '已结束 ${w.closedTotal}',
                style: const TextStyle(fontSize: 14),
              ),
              Text('已填小结 ${w.wrapped}', style: const TextStyle(fontSize: 14)),
              Text('未填 ${w.unwrapped}', style: const TextStyle(fontSize: 14)),
              Text(
                '填写覆盖率 ${pct(w.coverageRate)}',
                style: const TextStyle(fontSize: 14),
              ),
              Text(
                '解决率 ${pct(w.resolvedRate)}',
                style: const TextStyle(fontSize: 14),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(child: dist('咨询分类分布', w.byCategory)),
              const SizedBox(width: 24),
              Expanded(child: dist('处理结果分布', w.byOutcome)),
            ],
          ),
        ],
      );
    }
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const Expanded(
                  child: Text(
                    '结单小结统计',
                    style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
                  ),
                ),
                if (w != null)
                  Text(
                    w.scope == 'team' ? '团队口径' : '只看我接待的',
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.textHint,
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 12),
            body,
          ],
        ),
      ),
    );
  }

  Widget _buildCaliberCard() {
    return Card(
      child: const Padding(
        padding: EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              '数据口径',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
            ),
            SizedBox(height: 8),
            Text(
              '· 按对话创建时间筛选（近 7 天 / 近 30 天 / 全部）；趋势 7/30 天按日、全部范围按跨度日/周/月分桶。\n'
              '· 平均首次响应时长 = 访客首条消息 → 首次客服/AI 回复（欢迎语不算），无样本时为空。\n'
              '· 转人工率 = 转人工对话数 ÷ 对话总数；AI 独立解决率与 AI 洞察同口径。\n'
              '· 满意率：服务端只提供满意度均分（1–5 分）与评价数，未提供好评占比口径，关键指标中的“满意率”展示的是均分（/5）；人工 / AI 满意度分开统计服务端未提供，AI 侧质量信号见 AI 洞察的质检均分与情绪分布。\n'
              '· 渠道 / 客服拆开看：渠道即来源平台（网站/公众号/小程序/APP/对话链接），见“渠道 / 来源平台分布”；客服见“客服排行”。指标卡为总体口径（stats 只支持时间范围筛选），不随渠道/客服筛选变化。\n'
              '· 环比为本期与上一等长周期对比；今日对话与昨日比；全部范围除今日对话外无上期；上期为 0 时只显示绝对差值、不算百分比。\n'
              '· 演示数据排除；普通客服只看自己的数据（对话负责人、工单负责人为本人）。\n'
              '· 服务端读取上限：对话 2000 条 / 消息 10000 条 / 工单 1000 条，超量数据会被静默截断且无提示，数据量大的部署上统计可能不完整。',
              style: TextStyle(fontSize: 14, color: AppColors.textSecondary),
            ),
          ],
        ),
      ),
    );
  }

  int _maxValue(List<NameValue> items) {
    var max = 0;
    for (final i in items) {
      if (i.value > max) max = i.value;
    }
    return max;
  }
}

class _MetricCardData {
  final String label;
  final String value;
  final num? previous;
  final num? delta;
  final num? deltaPct;
  final _MetricKind kind;
  final String? hint;

  const _MetricCardData({
    required this.label,
    required this.value,
    required this.previous,
    required this.delta,
    required this.deltaPct,
    required this.kind,
    this.hint,
  });
}

class _MetricCard extends StatelessWidget {
  const _MetricCard({required this.data});

  final _MetricCardData data;

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    data.label,
                    style: const TextStyle(
                      fontSize: 14,
                      color: AppColors.textSecondary,
                    ),
                  ),
                ),
                if (data.hint != null)
                  Tooltip(
                    message: data.hint!,
                    child: const Icon(
                      Icons.info_outline,
                      size: 14,
                      color: AppColors.textHint,
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 8),
            Text(
              data.value,
              style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: 4),
            Text(
              data.previous == null
                  ? '上期 —'
                  : '上期 ${_fmtValue(data.previous, data.kind)}',
              style: const TextStyle(fontSize: 12, color: AppColors.textHint),
            ),
            Text(
              _fmtDelta(data.delta, data.deltaPct, data.kind),
              style: const TextStyle(
                fontSize: 12,
                color: AppColors.textSecondary,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _BarRow extends StatelessWidget {
  const _BarRow({required this.label, required this.value, required this.max});

  final String label;
  final int value;
  final int max;

  @override
  Widget build(BuildContext context) {
    final ratio = max == 0 ? 0.0 : value / max;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(
        children: [
          SizedBox(
            width: 88,
            child: Text(
              label,
              style: const TextStyle(fontSize: 14),
              overflow: TextOverflow.ellipsis,
            ),
          ),
          Expanded(
            child: Container(
              height: 12,
              decoration: BoxDecoration(
                color: AppColors.draftBg,
                borderRadius: BorderRadius.circular(6),
              ),
              alignment: Alignment.centerLeft,
              child: FractionallySizedBox(
                widthFactor: ratio.clamp(0.02, 1.0),
                child: Container(
                  decoration: BoxDecoration(
                    color: AppColors.primary,
                    borderRadius: BorderRadius.circular(6),
                  ),
                ),
              ),
            ),
          ),
          const SizedBox(width: 8),
          SizedBox(
            width: 40,
            child: Text(
              value.toString(),
              style: const TextStyle(fontSize: 14),
              textAlign: TextAlign.right,
            ),
          ),
        ],
      ),
    );
  }
}

class _InsightStat extends StatelessWidget {
  const _InsightStat({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: const TextStyle(fontSize: 12, color: AppColors.textHint),
        ),
        const SizedBox(height: 2),
        Text(
          value,
          style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w500),
        ),
      ],
    );
  }
}
