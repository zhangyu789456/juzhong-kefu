/// 管理类模型（客户端 v0.10.0 补齐）：质检申诉复议、客服请假
/// 与代班、每日运营简报订阅、客服月度绩效目标、成员邀请链接。
///
/// 字段口径逐项核对服务端 v4.9.8 actions.ts 的 zod 响应：
/// - 质检申诉 qaAppealOutSchema / listMyQualityReviews（v4.6.6，
///   专业版 AI 质检口径，普通客服只看本人、管理员裁定）；
/// - 请假 listAgentLeaves（v4.6.7，理由只对本人与管理员下发）；
/// - 简报 getReportDigestSubscription / previewReportDigest
///   （v4.7.2，站内通知，不发邮件/短信）；
/// - 绩效目标 listAgentGoals（v4.7.4，管理员全员、普通客服
///   只看自己一行，无样本达成率回 null 不写 0）；
/// - 成员邀请 memberInviteOut（v4.9.3，仅管理员，令牌明文只在
///   创建响应给一次，清单永不下发令牌）。
library;

import 'json_helpers.dart';

/// 质检申诉（qaAppealOutSchema）。
class QaAppeal {
  /// pending 待裁定 / upheld 维持原判 / adjusted 改判。
  final String status;
  final String appellant;
  final String reason;
  final int originalScore;
  final DateTime? createdAt;
  final String adjudicator;
  final String adjudicationComment;
  final int? adjudicatedScore;
  final DateTime? adjudicatedAt;

  const QaAppeal({
    this.status = 'pending',
    this.appellant = '',
    this.reason = '',
    this.originalScore = 0,
    this.createdAt,
    this.adjudicator = '',
    this.adjudicationComment = '',
    this.adjudicatedScore,
    this.adjudicatedAt,
  });

  bool get isPending => status == 'pending';

  String get statusLabel => switch (status) {
    'upheld' => '已维持原判',
    'adjusted' => '已改判',
    _ => '待裁定',
  };

  factory QaAppeal.fromJson(Map<String, dynamic> json) => QaAppeal(
    status: asString(json['status'], 'pending'),
    appellant: asString(json['appellant']),
    reason: asString(json['reason']),
    originalScore: asInt(json['originalScore']),
    createdAt: asDateTime(json['createdAt']),
    adjudicator: asString(json['adjudicator']),
    adjudicationComment: asString(json['adjudicationComment']),
    adjudicatedScore: asNullableInt(json['adjudicatedScore']),
    adjudicatedAt: asDateTime(json['adjudicatedAt']),
  );
}

/// 本人质检记录（listMyQualityReviews 的 items 项）。
class MyQualityReview {
  final int conversationId;
  final String visitorName;
  final String convStatus;
  final int? qualityScore;
  final bool? resolved;

  /// pending_review 待复核 / reviewed 已复核。
  final String reviewStatus;
  final int? finalScore;
  final bool? finalResolved;
  final String reviewer;
  final String reviewComment;
  final DateTime? reviewedAt;
  final DateTime? createdAt;
  final QaAppeal? appeal;

  /// 本人现在可否申诉（服务端按 7 天窗口/一次/非复核人判定）。
  final bool appealable;
  final DateTime? appealDeadline;

  const MyQualityReview({
    required this.conversationId,
    this.visitorName = '',
    this.convStatus = '',
    this.qualityScore,
    this.resolved,
    this.reviewStatus = 'pending_review',
    this.finalScore,
    this.finalResolved,
    this.reviewer = '',
    this.reviewComment = '',
    this.reviewedAt,
    this.createdAt,
    this.appeal,
    this.appealable = false,
    this.appealDeadline,
  });

  int? get effectiveScore => finalScore ?? qualityScore;

  factory MyQualityReview.fromJson(Map<String, dynamic> json) {
    bool? boolOrNull(dynamic v) => v == null ? null : asBool(v);
    final appealRaw = json['appeal'];
    return MyQualityReview(
      conversationId: asInt(json['conversationId']),
      visitorName: asString(json['visitorName']),
      convStatus: asString(json['convStatus']),
      qualityScore: asNullableInt(json['qualityScore']),
      resolved: boolOrNull(json['resolved']),
      reviewStatus: asString(json['reviewStatus'], 'pending_review'),
      finalScore: asNullableInt(json['finalScore']),
      finalResolved: boolOrNull(json['finalResolved']),
      reviewer: asString(json['reviewer']),
      reviewComment: asString(json['reviewComment']),
      reviewedAt: asDateTime(json['reviewedAt']),
      createdAt: asDateTime(json['createdAt']),
      appeal: appealRaw is Map
          ? QaAppeal.fromJson(Map<String, dynamic>.from(appealRaw))
          : null,
      appealable: asBool(json['appealable']),
      appealDeadline: asDateTime(json['appealDeadline']),
    );
  }
}

/// 本人质检清单结果（listMyQualityReviews 返回）。
class MyQualityReviewsResult {
  final int total;
  final int reviewed;
  final int appealsPending;
  final List<MyQualityReview> items;

  const MyQualityReviewsResult({
    this.total = 0,
    this.reviewed = 0,
    this.appealsPending = 0,
    this.items = const [],
  });

  factory MyQualityReviewsResult.fromJson(Map<String, dynamic> json) {
    final counts = asMap(json['counts']);
    return MyQualityReviewsResult(
      total: asInt(counts['total']),
      reviewed: asInt(counts['reviewed']),
      appealsPending: asInt(counts['appealsPending']),
      items: asMapList(json['items']).map(MyQualityReview.fromJson).toList(),
    );
  }
}

/// 客服请假登记（listAgentLeaves 的 items 项）。
class AgentLeave {
  final int id;
  final String agentName;
  final String delegateName;

  /// 请假理由：只对本人与管理员下发，同事看到的是空串。
  final String reason;
  final DateTime? startsAt;
  final DateTime? endsAt;

  /// upcoming 即将开始 / active 请假中 / ended 已结束 /
  /// cancelled 已取消。
  final String status;
  final bool mine;
  final String createdBy;
  final String cancelledBy;

  const AgentLeave({
    required this.id,
    this.agentName = '',
    this.delegateName = '',
    this.reason = '',
    this.startsAt,
    this.endsAt,
    this.status = 'upcoming',
    this.mine = false,
    this.createdBy = '',
    this.cancelledBy = '',
  });

  String get statusLabel => switch (status) {
    'active' => '请假中',
    'ended' => '已结束',
    'cancelled' => '已取消',
    _ => '即将开始',
  };

  /// 未结束（即将开始/请假中）才可取消。
  bool get cancellable => status == 'upcoming' || status == 'active';

  factory AgentLeave.fromJson(Map<String, dynamic> json) => AgentLeave(
    id: asInt(json['id']),
    agentName: asString(json['agentName']),
    delegateName: asString(json['delegateName']),
    reason: asString(json['reason']),
    startsAt: asDateTime(json['startsAt']),
    endsAt: asDateTime(json['endsAt']),
    status: asString(json['status'], 'upcoming'),
    mine: asBool(json['mine']),
    createdBy: asString(json['createdBy']),
    cancelledBy: asString(json['cancelledBy']),
  );
}

/// 请假清单结果（listAgentLeaves 返回，带截断明示）。
class AgentLeavesResult {
  final List<AgentLeave> items;
  final int total;
  final bool truncated;
  final int limit;

  const AgentLeavesResult({
    this.items = const [],
    this.total = 0,
    this.truncated = false,
    this.limit = 0,
  });

  factory AgentLeavesResult.fromJson(Map<String, dynamic> json) =>
      AgentLeavesResult(
        items: asMapList(json['items']).map(AgentLeave.fromJson).toList(),
        total: asInt(json['total']),
        truncated: asBool(json['truncated']),
        limit: asInt(json['limit']),
      );
}

/// 每日运营简报订阅（getReportDigestSubscription 返回）。
class ReportDigestSubscription {
  final bool enabled;

  /// 每日发送时刻 HH:MM（认工作时间时区）。
  final String sendTime;
  final String lastDigestDate;
  final DateTime? lastDigestAt;
  final String timezone;

  /// team 管理员团队口径 / mine 普通客服本人待办口径。
  final String scope;

  const ReportDigestSubscription({
    this.enabled = false,
    this.sendTime = '09:00',
    this.lastDigestDate = '',
    this.lastDigestAt,
    this.timezone = 'Asia/Shanghai',
    this.scope = 'mine',
  });

  factory ReportDigestSubscription.fromJson(Map<String, dynamic> json) =>
      ReportDigestSubscription(
        enabled: asBool(json['enabled']),
        sendTime: asString(json['sendTime'], '09:00'),
        lastDigestDate: asString(json['lastDigestDate']),
        lastDigestAt: asDateTime(json['lastDigestAt']),
        timezone: asString(json['timezone'], 'Asia/Shanghai'),
        scope: asString(json['scope'], 'mine'),
      );
}

/// 每日运营简报预览（previewReportDigest 返回，只读零副作用）。
class ReportDigestPreview {
  final String scope;
  final String date;
  final String yesterday;
  final String timezone;
  final String title;
  final String body;
  final Map<String, dynamic> metrics;

  const ReportDigestPreview({
    this.scope = 'mine',
    this.date = '',
    this.yesterday = '',
    this.timezone = 'Asia/Shanghai',
    this.title = '',
    this.body = '',
    this.metrics = const {},
  });

  factory ReportDigestPreview.fromJson(Map<String, dynamic> json) =>
      ReportDigestPreview(
        scope: asString(json['scope'], 'mine'),
        date: asString(json['date']),
        yesterday: asString(json['yesterday']),
        timezone: asString(json['timezone'], 'Asia/Shanghai'),
        title: asString(json['title']),
        body: asString(json['body']),
        metrics: asMap(json['metrics']),
      );
}

/// 绩效目标单项（agentGoalMetricSchema）。
/// 无样本时 attainment/met 回 null，显示“暂无样本”，不写 0。
class AgentGoalMetric {
  final double? target;
  final double? actual;

  /// 达成率（百分比数值，如 85.5 表示 85.5%）。
  final double? attainment;
  final bool? met;
  final int sampleCount;

  const AgentGoalMetric({
    this.target,
    this.actual,
    this.attainment,
    this.met,
    this.sampleCount = 0,
  });

  factory AgentGoalMetric.fromJson(Map<String, dynamic> json) =>
      AgentGoalMetric(
        target: asNullableDouble(json['target']),
        actual: asNullableDouble(json['actual']),
        attainment: asNullableDouble(json['attainment']),
        met: json['met'] == null ? null : asBool(json['met']),
        sampleCount: asInt(json['sampleCount']),
      );
}

/// 客服月度绩效目标行（agentGoalRowSchema）。
class AgentGoalRow {
  final String name;
  final int? goalId;
  final String month;
  final AgentGoalMetric conversations;
  final AgentGoalMetric satisfaction;
  final AgentGoalMetric firstResponse;
  final AgentGoalMetric sla;
  final String createdBy;
  final DateTime? updatedAt;

  const AgentGoalRow({
    this.name = '',
    this.goalId,
    this.month = '',
    this.conversations = const AgentGoalMetric(),
    this.satisfaction = const AgentGoalMetric(),
    this.firstResponse = const AgentGoalMetric(),
    this.sla = const AgentGoalMetric(),
    this.createdBy = '',
    this.updatedAt,
  });

  factory AgentGoalRow.fromJson(Map<String, dynamic> json) => AgentGoalRow(
    name: asString(json['name']),
    goalId: asNullableInt(json['goalId']),
    month: asString(json['month']),
    conversations: AgentGoalMetric.fromJson(asMap(json['conversations'])),
    satisfaction: AgentGoalMetric.fromJson(asMap(json['satisfaction'])),
    firstResponse: AgentGoalMetric.fromJson(asMap(json['firstResponse'])),
    sla: AgentGoalMetric.fromJson(asMap(json['sla'])),
    createdBy: asString(json['createdBy']),
    updatedAt: asDateTime(json['updatedAt']),
  );
}

/// 月度绩效目标清单结果（listAgentGoals 返回）。
class AgentGoalsResult {
  final String month;

  /// all 管理员全员 / own 普通客服只看自己。
  final String scope;
  final List<AgentGoalRow> rows;

  const AgentGoalsResult({
    this.month = '',
    this.scope = 'own',
    this.rows = const [],
  });

  factory AgentGoalsResult.fromJson(Map<String, dynamic> json) =>
      AgentGoalsResult(
        month: asString(json['month']),
        scope: asString(json['scope'], 'own'),
        rows: asMapList(json['rows']).map(AgentGoalRow.fromJson).toList(),
      );
}

/// 成员邀请（memberInviteOut；清单不下发令牌）。
class MemberInvite {
  final int id;
  final String account;
  final String name;

  /// admin / agent。
  final String role;

  /// pending 待接受 / accepted 已开通 / revoked 已撤销 /
  /// expired 已过期。
  final String status;
  final String createdByName;
  final DateTime? expiresAt;
  final DateTime? acceptedAt;
  final DateTime? createdAt;

  const MemberInvite({
    required this.id,
    this.account = '',
    this.name = '',
    this.role = 'agent',
    this.status = 'pending',
    this.createdByName = '',
    this.expiresAt,
    this.acceptedAt,
    this.createdAt,
  });

  String get statusLabel => switch (status) {
    'accepted' => '已开通',
    'revoked' => '已撤销',
    'expired' => '已过期',
    _ => '待接受',
  };

  factory MemberInvite.fromJson(Map<String, dynamic> json) => MemberInvite(
    id: asInt(json['id']),
    account: asString(json['account']),
    name: asString(json['name']),
    role: asString(json['role'], 'agent'),
    status: asString(json['status'], 'pending'),
    createdByName: asString(json['createdByName']),
    expiresAt: asDateTime(json['expiresAt']),
    acceptedAt: asDateTime(json['acceptedAt']),
    createdAt: asDateTime(json['createdAt']),
  );
}

/// 创建成员邀请结果（createMemberInvite 返回）。
/// token 明文只在此响应给一次，须立即复制转交，清单里查不到。
class CreateMemberInviteResult {
  final bool ok;
  final MemberInvite invite;
  final String token;

  /// 被本次新邀请自动作废的旧待接受邀请数。
  final int superseded;
  final String message;

  const CreateMemberInviteResult({
    this.ok = false,
    this.invite = const MemberInvite(id: 0),
    this.token = '',
    this.superseded = 0,
    this.message = '',
  });

  factory CreateMemberInviteResult.fromJson(Map<String, dynamic> json) =>
      CreateMemberInviteResult(
        ok: asBool(json['ok']),
        invite: MemberInvite.fromJson(asMap(json['invite'])),
        token: asString(json['token']),
        superseded: asInt(json['superseded']),
        message: asString(json['message']),
      );
}

/// 成员邀请清单结果（listMemberInvites 返回）。
class MemberInvitesResult {
  final List<MemberInvite> items;
  final int total;
  final int pendingCount;

  const MemberInvitesResult({
    this.items = const [],
    this.total = 0,
    this.pendingCount = 0,
  });

  factory MemberInvitesResult.fromJson(Map<String, dynamic> json) =>
      MemberInvitesResult(
        items: asMapList(json['items']).map(MemberInvite.fromJson).toList(),
        total: asInt(json['total']),
        pendingCount: asInt(json['pendingCount']),
      );
}

/// 邀请链接预览（getMemberInvite 返回，只下发脱敏账号）。
class MemberInvitePreview {
  final bool ok;
  final String name;
  final String role;
  final String accountMasked;
  final String createdByName;
  final DateTime? expiresAt;
  final String message;

  const MemberInvitePreview({
    this.ok = false,
    this.name = '',
    this.role = 'agent',
    this.accountMasked = '',
    this.createdByName = '',
    this.expiresAt,
    this.message = '',
  });

  factory MemberInvitePreview.fromJson(Map<String, dynamic> json) =>
      MemberInvitePreview(
        ok: asBool(json['ok']),
        name: asString(json['name']),
        role: asString(json['role'], 'agent'),
        accountMasked: asString(json['accountMasked']),
        createdByName: asString(json['createdByName']),
        expiresAt: asDateTime(json['expiresAt']),
        message: asString(json['message']),
      );
}
