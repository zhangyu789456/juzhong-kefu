/// 报表与客户组模型（客户端 v0.19.0）：客服绩效报表与月度
/// 目标（服务端 v4.3.4/v4.7.4）、每日运营简报订阅/预览
/// （v4.7.2）、服务评分质检报表（管理员+aiQa 档位）、客户
/// 组织（v4.5.7）、客户数据擦除预览/执行计数、跟进提醒
/// （v4.2.9）、预约回访（v4.5.6）。
///
/// 权限口径逐项核对服务端 v4.9.8：绩效/目标/简报登录客服
/// 可用，管理员看全员、普通客服只看自己（scope 明示）；
/// 目标设定/删除仅管理员；质检报表仅管理员且过 aiQa 档位；
/// 组织清单全员可读、维护与归属仅管理员；擦除预览/执行
/// 仅管理员且不可撤销；提醒只认本人；回访认领全员可，
/// 释放/完成认领人或管理员，取消待认领仅管理员、已认领
/// 认领人或管理员。无样本指标服务端回 null，界面显示
/// 「暂无样本」不拿 0 冒充、未设目标不判未达标。
library;

import 'json_helpers.dart';

List<Map<String, dynamic>> _maps(dynamic v) => v is List
    ? v.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList()
    : <Map<String, dynamic>>[];

/// 客服绩效明细行（agentPerformanceRowSchema）。
class AgentPerformanceRow {
  final String name;
  final bool isUnassigned;
  final bool isCurrentAgent;
  final int conversations;
  final int closed;
  final double? closedRate;
  final int active;
  final int pending;
  final int messages;
  final double? avgFirstResponseSeconds;
  final int firstResponseCount;
  final double? satisfactionAvg;
  final int satisfactionCount;
  final int tickets;
  final int ticketsOpen;
  final int ticketsResolved;
  final double? slaResolveRate;
  final int slaResolvedCount;
  final int ticketTimeMinutes;
  final int ticketTimeLogCount;
  final double? ticketSatisfactionAvg;
  final int ticketSatisfactionCount;

  const AgentPerformanceRow({
    this.name = '',
    this.isUnassigned = false,
    this.isCurrentAgent = false,
    this.conversations = 0,
    this.closed = 0,
    this.closedRate,
    this.active = 0,
    this.pending = 0,
    this.messages = 0,
    this.avgFirstResponseSeconds,
    this.firstResponseCount = 0,
    this.satisfactionAvg,
    this.satisfactionCount = 0,
    this.tickets = 0,
    this.ticketsOpen = 0,
    this.ticketsResolved = 0,
    this.slaResolveRate,
    this.slaResolvedCount = 0,
    this.ticketTimeMinutes = 0,
    this.ticketTimeLogCount = 0,
    this.ticketSatisfactionAvg,
    this.ticketSatisfactionCount = 0,
  });

  factory AgentPerformanceRow.fromJson(Map<String, dynamic> j) =>
      AgentPerformanceRow(
        name: asString(j['name']),
        isUnassigned: asBool(j['isUnassigned']),
        isCurrentAgent: asBool(j['isCurrentAgent']),
        conversations: asInt(j['conversations']),
        closed: asInt(j['closed']),
        closedRate: asNullableDouble(j['closedRate']),
        active: asInt(j['active']),
        pending: asInt(j['pending']),
        messages: asInt(j['messages']),
        avgFirstResponseSeconds: asNullableDouble(j['avgFirstResponseSeconds']),
        firstResponseCount: asInt(j['firstResponseCount']),
        satisfactionAvg: asNullableDouble(j['satisfactionAvg']),
        satisfactionCount: asInt(j['satisfactionCount']),
        tickets: asInt(j['tickets']),
        ticketsOpen: asInt(j['ticketsOpen']),
        ticketsResolved: asInt(j['ticketsResolved']),
        slaResolveRate: asNullableDouble(j['slaResolveRate']),
        slaResolvedCount: asInt(j['slaResolvedCount']),
        ticketTimeMinutes: asInt(j['ticketTimeMinutes']),
        ticketTimeLogCount: asInt(j['ticketTimeLogCount']),
        ticketSatisfactionAvg: asNullableDouble(j['ticketSatisfactionAvg']),
        ticketSatisfactionCount: asInt(j['ticketSatisfactionCount']),
      );
}

class AgentPerformanceReport {
  final String range;
  final String scope; // all / own
  final List<AgentPerformanceRow> rows;
  const AgentPerformanceReport({
    this.range = '7d',
    this.scope = 'own',
    this.rows = const [],
  });
  factory AgentPerformanceReport.fromJson(Map<String, dynamic> j) =>
      AgentPerformanceReport(
        range: asString(j['range'], '7d'),
        scope: asString(j['scope'], 'own'),
        rows: _maps(j['rows']).map(AgentPerformanceRow.fromJson).toList(),
      );
}

/// 客户组织（公司）行。
class CustomerOrganization {
  final int id;
  final String name;
  final String note;
  final int memberCount;
  final int conversationCount;
  final int openCount;
  final int unread;
  final double? avgSatisfaction;
  final int satisfactionCount;
  final String? lastActiveAt;
  final String createdBy;
  final String updatedAt;
  const CustomerOrganization({
    this.id = 0,
    this.name = '',
    this.note = '',
    this.memberCount = 0,
    this.conversationCount = 0,
    this.openCount = 0,
    this.unread = 0,
    this.avgSatisfaction,
    this.satisfactionCount = 0,
    this.lastActiveAt,
    this.createdBy = '',
    this.updatedAt = '',
  });
  factory CustomerOrganization.fromJson(Map<String, dynamic> j) =>
      CustomerOrganization(
        id: asInt(j['id']),
        name: asString(j['name']),
        note: asString(j['note']),
        memberCount: asInt(j['memberCount']),
        conversationCount: asInt(j['conversationCount']),
        openCount: asInt(j['openCount']),
        unread: asInt(j['unread']),
        avgSatisfaction: asNullableDouble(j['avgSatisfaction']),
        satisfactionCount: asInt(j['satisfactionCount']),
        lastActiveAt: asNullableString(j['lastActiveAt']),
        createdBy: asString(j['createdBy']),
        updatedAt: asString(j['updatedAt']),
      );
}

class CustomerOrganizationsResult {
  final List<CustomerOrganization> items;
  final int total;
  final bool truncated;
  final int unassignedCount;
  final int customerTotal;
  const CustomerOrganizationsResult({
    this.items = const [],
    this.total = 0,
    this.truncated = false,
    this.unassignedCount = 0,
    this.customerTotal = 0,
  });
  factory CustomerOrganizationsResult.fromJson(Map<String, dynamic> j) =>
      CustomerOrganizationsResult(
        items: _maps(j['items']).map(CustomerOrganization.fromJson).toList(),
        total: asInt(j['total']),
        truncated: asBool(j['truncated']),
        unassignedCount: asInt(j['unassignedCount']),
        customerTotal: asInt(j['customerTotal']),
      );
}

/// 客户数据擦除预览/执行计数（customerErasureOut）。
/// ok 恒 true 不能判可执行，必须看 blockers。
class CustomerErasure {
  final String name;
  final Map<String, int> counts;
  final List<String> blockers;
  final int financeRetained;
  final int blocklistRetained;
  const CustomerErasure({
    this.name = '',
    this.counts = const {},
    this.blockers = const [],
    this.financeRetained = 0,
    this.blocklistRetained = 0,
  });

  static const countLabels = <String, String>{
    'conversations': '会话',
    'openConversations': '其中未关闭会话',
    'messages': '消息',
    'tickets': '关联工单',
    'notes': '内部备注',
    'fieldValues': '客户字段值',
    'memberLevelEntries': '会员等级条目',
    'visitorSessions': '访客监控会话',
    'derivedQuestions': '派生未匹配/FAQ',
    'calls': '通话',
    'recurringTickets': '周期工单计划',
    'ticketAttachments': '工单附件',
    'ticketTimeLogs': '工单工时登记',
    'ticketAppointments': '上门预约',
    'ticketApprovals': '工单审批',
    'ticketDependencies': '工单依赖',
    'callbackRequests': '预约回访',
    'missedCallCallbacks': '未接来电待回拨',
    'pinnedMessages': '置顶消息',
    'visitorConsents': '隐私同意台账',
    'legalHolds': '数据保全锁定',
    'visitorDataExports': '数据副本导出台账',
    'organizationMemberships': '组织归属',
    'inboundEmails': '入站邮件',
    'eventWebhookDeliveries': '事件通知投递记录',
  };

  factory CustomerErasure.fromJson(Map<String, dynamic> j) => CustomerErasure(
    name: asString(j['name']),
    counts: {for (final k in countLabels.keys) k: asInt(j[k])},
    blockers: j['blockers'] is List
        ? (j['blockers'] as List).map(asString).toList()
        : const [],
    financeRetained: asInt(j['financeRetained']),
    blocklistRetained: asInt(j['blocklistRetained']),
  );
}

/// 本人跟进提醒行。
class ConversationReminder {
  final int id;
  final int conversationId;
  final String visitorName;
  final String conversationStatus;
  final String note;
  final String remindAt;
  final bool due;
  final String createdAt;
  const ConversationReminder({
    this.id = 0,
    this.conversationId = 0,
    this.visitorName = '',
    this.conversationStatus = '',
    this.note = '',
    this.remindAt = '',
    this.due = false,
    this.createdAt = '',
  });
  factory ConversationReminder.fromJson(Map<String, dynamic> j) =>
      ConversationReminder(
        id: asInt(j['id']),
        conversationId: asInt(j['conversationId']),
        visitorName: asString(j['visitorName']),
        conversationStatus: asString(j['conversationStatus']),
        note: asString(j['note']),
        remindAt: asString(j['remindAt']),
        due: asBool(j['due']),
        createdAt: asString(j['createdAt']),
      );
}

class MyRemindersResult {
  final int total;
  final int dueCount;
  final bool truncated;
  final List<ConversationReminder> items;
  const MyRemindersResult({
    this.total = 0,
    this.dueCount = 0,
    this.truncated = false,
    this.items = const [],
  });
  factory MyRemindersResult.fromJson(Map<String, dynamic> j) =>
      MyRemindersResult(
        total: asInt(j['total']),
        dueCount: asInt(j['dueCount']),
        truncated: asBool(j['truncated']),
        items: _maps(j['items']).map(ConversationReminder.fromJson).toList(),
      );
}

/// 预约回访行（contact 可能为服务端脱敏值，照单展示、
/// 不缓存原文冒充）。
class CallbackRequest {
  final int id;
  final int conversationId;
  final String visitorName;
  final String contact;
  final String topic;
  final String preferredAt;
  final String status; // pending/claimed/done/cancelled
  final String claimedBy;
  final String? claimedAt;
  final String? doneAt;
  final String outcome;
  final bool overdue;
  final String conversationStatus;
  final String createdAt;
  final String updatedAt;
  const CallbackRequest({
    this.id = 0,
    this.conversationId = 0,
    this.visitorName = '',
    this.contact = '',
    this.topic = '',
    this.preferredAt = '',
    this.status = 'pending',
    this.claimedBy = '',
    this.claimedAt,
    this.doneAt,
    this.outcome = '',
    this.overdue = false,
    this.conversationStatus = '',
    this.createdAt = '',
    this.updatedAt = '',
  });
  factory CallbackRequest.fromJson(Map<String, dynamic> j) => CallbackRequest(
    id: asInt(j['id']),
    conversationId: asInt(j['conversationId']),
    visitorName: asString(j['visitorName']),
    contact: asString(j['contact']),
    topic: asString(j['topic']),
    preferredAt: asString(j['preferredAt']),
    status: asString(j['status'], 'pending'),
    claimedBy: asString(j['claimedBy']),
    claimedAt: asNullableString(j['claimedAt']),
    doneAt: asNullableString(j['doneAt']),
    outcome: asString(j['outcome']),
    overdue: asBool(j['overdue']),
    conversationStatus: asString(j['conversationStatus']),
    createdAt: asString(j['createdAt']),
    updatedAt: asString(j['updatedAt']),
  );
}

class CallbackRequestsResult {
  final int total;
  final bool truncated;
  final int pending;
  final int claimed;
  final int overdue;
  final int mine;
  final List<CallbackRequest> items;
  const CallbackRequestsResult({
    this.total = 0,
    this.truncated = false,
    this.pending = 0,
    this.claimed = 0,
    this.overdue = 0,
    this.mine = 0,
    this.items = const [],
  });
  factory CallbackRequestsResult.fromJson(Map<String, dynamic> j) {
    final c = j['counts'] is Map
        ? Map<String, dynamic>.from(j['counts'] as Map)
        : <String, dynamic>{};
    return CallbackRequestsResult(
      total: asInt(j['total']),
      truncated: asBool(j['truncated']),
      pending: asInt(c['pending']),
      claimed: asInt(c['claimed']),
      overdue: asInt(c['overdue']),
      mine: asInt(c['mine']),
      items: _maps(j['items']).map(CallbackRequest.fromJson).toList(),
    );
  }
}
