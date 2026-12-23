/// 统计模型（API.md §3.16 stats，§3.13.1 getAiInsights，§3.1 mySummary）。
///
/// Stats 只写客户端用得到的字段，不必 1:1 全量，但缺字段已在本文件头
/// 注释写明：
/// - 缺字段：comparisons 的完整环比结构只保留原始 Map（comparisonsRaw），
///   其中 ticketOpen 为 {current, previous, delta, deltaPct, sample,
///   prevSample} 对象，未单独建模；调用方按需从 comparisonsRaw 取。
/// - 其余 stats 顶层字段已全量建模（range / total / todayCount /
///   bot / waiting / active / closed / aiResolvedRate / satisfactionAvg /
///   satisfactionCount / avgFirstResponseSeconds / firstResponseCount /
///   handoffCount / handoffRate / messageTotal / ticketOpen / callsTotal /
///   callsMissed / slaResolveRate / slaResolvedCount / slaOverdueOpen /
///   memberStats / byChannel / trend / byAgent）。
/// - 口径：按对话创建时间筛选（7d/30d/all）；趋势 7/30 天按日、全部按
///   跨度日/周/月分桶；avgFirstResponseSeconds = 访客首条消息 → 首次
///   客服/AI 回复（欢迎语不算），无样本为 null；演示数据排除；
///   普通客服只看自己的数据。服务端读取上限对话 2000 / 消息 10000 /
///   工单 1000，超量静默截断（API.md 缺口 G11）。
library;

import 'json_helpers.dart';

/// 渠道/客服分布项（byChannel / byAgent 项：{name, value}）。
class NameValue {
  final String name;
  final int value;

  const NameValue({this.name = '', this.value = 0});

  factory NameValue.fromJson(Map<String, dynamic> json) {
    return NameValue(name: asString(json['name']), value: asInt(json['value']));
  }

  Map<String, dynamic> toJson() => {'name': name, 'value': value};
}

/// 趋势点（trend 项：{day, count}）。
class TrendPoint {
  final String day;
  final int count;

  const TrendPoint({this.day = '', this.count = 0});

  factory TrendPoint.fromJson(Map<String, dynamic> json) {
    return TrendPoint(day: asString(json['day']), count: asInt(json['count']));
  }

  Map<String, dynamic> toJson() => {'day': day, 'count': count};
}

/// 会员等级分布项（memberStats.byLevel 项：{level, name, count}）。
class MemberLevelStat {
  final int level;
  final String name;
  final int count;

  const MemberLevelStat({this.level = 0, this.name = '', this.count = 0});

  factory MemberLevelStat.fromJson(Map<String, dynamic> json) {
    return MemberLevelStat(
      level: asInt(json['level']),
      name: asString(json['name']),
      count: asInt(json['count']),
    );
  }

  Map<String, dynamic> toJson() => {
    'level': level,
    'name': name,
    'count': count,
  };
}

/// 会员统计（stats.memberStats）。
class MemberStats {
  final int totalMembers;
  final List<MemberLevelStat> byLevel;

  /// 有会员标识的对话数。
  final int memberConvs;

  /// 会员对话占比。
  final double memberConvRate;

  const MemberStats({
    this.totalMembers = 0,
    this.byLevel = const [],
    this.memberConvs = 0,
    this.memberConvRate = 0,
  });

  factory MemberStats.fromJson(Map<String, dynamic> json) {
    return MemberStats(
      totalMembers: asInt(json['totalMembers']),
      byLevel: asMapList(
        json['byLevel'],
      ).map((m) => MemberLevelStat.fromJson(m)).toList(),
      memberConvs: asInt(json['memberConvs']),
      memberConvRate: asDouble(json['memberConvRate']),
    );
  }

  Map<String, dynamic> toJson() => {
    'totalMembers': totalMembers,
    'byLevel': byLevel.map((b) => b.toJson()).toList(),
    'memberConvs': memberConvs,
    'memberConvRate': memberConvRate,
  };
}

/// 客服数据统计（stats 返回，客户端用得到的字段）。
class Stats {
  /// 范围：7d / 30d / all。
  final String range;
  final int total;
  final int todayCount;
  final int bot;
  final int waiting;
  final int active;
  final int closed;

  /// AI 独立解决率（0–1）。
  final double aiResolvedRate;
  final double? satisfactionAvg;
  final int satisfactionCount;

  /// 平均首次响应秒数，无样本为 null。
  final double? avgFirstResponseSeconds;
  final int firstResponseCount;
  final int handoffCount;

  /// 转人工率（0–1）。
  final double handoffRate;
  final int messageTotal;

  /// 未关闭工单数。
  final int ticketOpen;
  final int callsTotal;
  final int callsMissed;

  /// SLA 按期解决率，无样本为 null。
  final double? slaResolveRate;
  final int slaResolvedCount;
  final int slaOverdueOpen;
  final MemberStats memberStats;
  final List<NameValue> byChannel;
  final List<TrendPoint> trend;
  final List<NameValue> byAgent;

  /// 环比原始对象（未单独建模，见文件头注释）。
  final Map<String, dynamic> comparisonsRaw;

  const Stats({
    this.range = '7d',
    this.total = 0,
    this.todayCount = 0,
    this.bot = 0,
    this.waiting = 0,
    this.active = 0,
    this.closed = 0,
    this.aiResolvedRate = 0,
    this.satisfactionAvg,
    this.satisfactionCount = 0,
    this.avgFirstResponseSeconds,
    this.firstResponseCount = 0,
    this.handoffCount = 0,
    this.handoffRate = 0,
    this.messageTotal = 0,
    this.ticketOpen = 0,
    this.callsTotal = 0,
    this.callsMissed = 0,
    this.slaResolveRate,
    this.slaResolvedCount = 0,
    this.slaOverdueOpen = 0,
    this.memberStats = const MemberStats(),
    this.byChannel = const [],
    this.trend = const [],
    this.byAgent = const [],
    this.comparisonsRaw = const {},
  });

  factory Stats.fromJson(Map<String, dynamic> json) {
    return Stats(
      range: asString(json['range'], '7d'),
      total: asInt(json['total']),
      todayCount: asInt(json['todayCount']),
      bot: asInt(json['bot']),
      waiting: asInt(json['waiting']),
      active: asInt(json['active']),
      closed: asInt(json['closed']),
      aiResolvedRate: asDouble(json['aiResolvedRate']),
      satisfactionAvg: asNullableDouble(json['satisfactionAvg']),
      satisfactionCount: asInt(json['satisfactionCount']),
      avgFirstResponseSeconds: asNullableDouble(
        json['avgFirstResponseSeconds'],
      ),
      firstResponseCount: asInt(json['firstResponseCount']),
      handoffCount: asInt(json['handoffCount']),
      handoffRate: asDouble(json['handoffRate']),
      messageTotal: asInt(json['messageTotal']),
      ticketOpen: asInt(json['ticketOpen']),
      callsTotal: asInt(json['callsTotal']),
      callsMissed: asInt(json['callsMissed']),
      slaResolveRate: asNullableDouble(json['slaResolveRate']),
      slaResolvedCount: asInt(json['slaResolvedCount']),
      slaOverdueOpen: asInt(json['slaOverdueOpen']),
      memberStats: json['memberStats'] is Map
          ? MemberStats.fromJson(
              Map<String, dynamic>.from(json['memberStats'] as Map),
            )
          : const MemberStats(),
      byChannel: asMapList(
        json['byChannel'],
      ).map((m) => NameValue.fromJson(m)).toList(),
      trend: asMapList(
        json['trend'],
      ).map((m) => TrendPoint.fromJson(m)).toList(),
      byAgent: asMapList(
        json['byAgent'],
      ).map((m) => NameValue.fromJson(m)).toList(),
      comparisonsRaw: asMap(json['comparisons']),
    );
  }
}

/// “我的”今日数据（mySummary 返回）。
class MySummary {
  /// 今日接待数（按当天客服发消息/接入记录计）。
  final int todayHandled;

  /// 未关闭真实工单（含已解决）。
  final int openTickets;

  const MySummary({this.todayHandled = 0, this.openTickets = 0});

  factory MySummary.fromJson(Map<String, dynamic> json) {
    return MySummary(
      todayHandled: asInt(json['todayHandled']),
      openTickets: asInt(json['openTickets']),
    );
  }

  Map<String, dynamic> toJson() => {
    'todayHandled': todayHandled,
    'openTickets': openTickets,
  };
}

/// 高频问题（getAiInsights.topQuestions 项）。
class TopQuestion {
  final int id;
  final String question;
  final String category;
  final int hits;

  const TopQuestion({
    this.id = 0,
    this.question = '',
    this.category = '',
    this.hits = 0,
  });

  factory TopQuestion.fromJson(Map<String, dynamic> json) {
    return TopQuestion(
      id: asInt(json['id']),
      question: asString(json['question']),
      category: asString(json['category']),
      hits: asInt(json['hits']),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'question': question,
    'category': category,
    'hits': hits,
  };
}

/// 知识缺口（getAiInsights.knowledgeGaps 项）。
class KnowledgeGap {
  final String question;
  final int count;

  const KnowledgeGap({this.question = '', this.count = 0});

  factory KnowledgeGap.fromJson(Map<String, dynamic> json) {
    return KnowledgeGap(
      question: asString(json['question']),
      count: asInt(json['count']),
    );
  }

  Map<String, dynamic> toJson() => {'question': question, 'count': count};
}

/// AI 洞察（getAiInsights 返回）。
class AiInsights {
  final List<TopQuestion> topQuestions;
  final List<KnowledgeGap> knowledgeGaps;
  final double aiResolvedRate;
  final int aiResolvedCount;
  final int closedCount;
  final double avgQualityScore;
  final int qualityCount;

  /// 情绪分布 {positive, neutral, negative}。
  final Map<String, int> sentimentDistribution;

  const AiInsights({
    this.topQuestions = const [],
    this.knowledgeGaps = const [],
    this.aiResolvedRate = 0,
    this.aiResolvedCount = 0,
    this.closedCount = 0,
    this.avgQualityScore = 0,
    this.qualityCount = 0,
    this.sentimentDistribution = const {},
  });

  factory AiInsights.fromJson(Map<String, dynamic> json) {
    final dist = <String, int>{};
    final raw = json['sentimentDistribution'];
    if (raw is Map) {
      raw.forEach((k, v) => dist[k.toString()] = asInt(v));
    }
    return AiInsights(
      topQuestions: asMapList(
        json['topQuestions'],
      ).map((m) => TopQuestion.fromJson(m)).toList(),
      knowledgeGaps: asMapList(
        json['knowledgeGaps'],
      ).map((m) => KnowledgeGap.fromJson(m)).toList(),
      aiResolvedRate: asDouble(json['aiResolvedRate']),
      aiResolvedCount: asInt(json['aiResolvedCount']),
      closedCount: asInt(json['closedCount']),
      avgQualityScore: asDouble(json['avgQualityScore']),
      qualityCount: asInt(json['qualityCount']),
      sentimentDistribution: dist,
    );
  }
}

/// 会话结单小结统计（getWrapupStats，服务端 v4.7.3）。
///
/// 同统计页范围（7d/30d/all，按会话创建时间归期）与同作用域
/// （管理员团队 team、普通客服只看自己接待 mine）。解决率
/// = 已解决÷已填小结，无样本为 null（不写 0）；填写覆盖率
/// 无已结束会话时为 null。演示/已合并会话不计。
class WrapupStats {
  final String range;
  final String scope;
  final int closedTotal;
  final int wrapped;
  final int unwrapped;
  final double? coverageRate;
  final double? resolvedRate;
  final List<NameValue> byCategory;
  final List<NameValue> byOutcome;
  final List<String> categories;
  final List<String> outcomes;

  const WrapupStats({
    this.range = '7d',
    this.scope = 'mine',
    this.closedTotal = 0,
    this.wrapped = 0,
    this.unwrapped = 0,
    this.coverageRate,
    this.resolvedRate,
    this.byCategory = const [],
    this.byOutcome = const [],
    this.categories = const [],
    this.outcomes = const [],
  });

  factory WrapupStats.fromJson(Map<String, dynamic> json) {
    List<NameValue> nv(dynamic v) =>
        asMapList(v).map((m) => NameValue.fromJson(m)).toList();
    return WrapupStats(
      range: asString(json['range'], '7d'),
      scope: asString(json['scope'], 'mine'),
      closedTotal: asInt(json['closedTotal']),
      wrapped: asInt(json['wrapped']),
      unwrapped: asInt(json['unwrapped']),
      coverageRate: asNullableDouble(json['coverageRate']),
      resolvedRate: asNullableDouble(json['resolvedRate']),
      byCategory: nv(json['byCategory']),
      byOutcome: nv(json['byOutcome']),
      categories: asStringList(json['categories']),
      outcomes: asStringList(json['outcomes']),
    );
  }
}
