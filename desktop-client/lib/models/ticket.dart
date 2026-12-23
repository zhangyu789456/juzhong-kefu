/// 工单模型（API.md §3.10）。
///
/// 工单状态服务端强制单向流转，不可回退：
/// 待处理 → 处理中 → 已解决 → 已关闭。
library;

import 'json_helpers.dart';

/// 工单处理记录（ticket_events）。
class TicketEvent {
  final int id;

  /// 类型：create / claim / transfer / status / note。
  final String type;
  final String operator;
  final String detail;
  final DateTime? createdAt;

  const TicketEvent({
    required this.id,
    this.type = '',
    this.operator = '',
    this.detail = '',
    this.createdAt,
  });

  factory TicketEvent.fromJson(Map<String, dynamic> json) {
    return TicketEvent(
      id: asInt(json['id']),
      type: asString(json['type']),
      operator: asString(json['operator']),
      detail: asString(json['detail']),
      createdAt: asDateTime(json['createdAt']),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'type': type,
    'operator': operator,
    'detail': detail,
    'createdAt': dateTimeToJson(createdAt),
  };
}

/// 工单（listTickets 返回项，含 SLA 字段与处理记录时间线）。
class Ticket {
  final int id;
  final String title;
  final String description;
  final String contact;

  /// 优先级：低 / 普通 / 高 / 紧急。
  final String priority;

  /// 状态：待处理 / 处理中 / 已解决 / 已关闭（单向流转，不可回退）。
  final String status;
  final int? conversationId;

  /// 负责人（客服名）。
  final String owner;
  final bool isDemo;

  /// SLA 状态：normal 正常 / soon 24 小时内到期 / overdue 已逾期。
  final String sla;
  final DateTime? slaFirstResponseDueAt;
  final DateTime? slaResolveDueAt;
  final DateTime? slaFirstResponseAt;
  final DateTime? createdAt;
  final DateTime? updatedAt;

  /// 处理记录时间线。
  final List<TicketEvent> events;

  /// 工单关注人名单（v4.7.0 抄送协作者）与本人是否关注。
  final List<String> watchers;
  final bool watchedByMe;

  /// 工单满意度（v4.6.5，访客评价 1–5，null=未评价；
  /// satisfactionOwner 为评价时负责人快照）。客服不能代评。
  final int? satisfaction;
  final String satisfactionComment;
  final DateTime? satisfactionAt;
  final String satisfactionOwner;

  /// 访客催单次数与最近催单时刻（v4.7.5）。客服不能代催。
  final int urgeCount;
  final DateTime? lastUrgeAt;

  /// 待上门预约条数与最近一条摘要（v4.7.6，不带地址）。
  final int appointmentCount;
  final TicketNextAppointment? nextAppointment;

  /// 待审批摘要（v4.7.7，不带金额与理由；null=无待审批）。
  final TicketPendingApproval? pendingApproval;

  /// 工单自定义字段填写值（v4.7.1，listTickets 下发；
  /// 只含已填非空值，停用字段存量值仍下发展示）。
  final List<TicketFieldValue> fieldValues;

  /// 工单依赖计数（v4.7.9）：前置总数/未完成前置数/被依赖数。
  final int dependencyCount;
  final int openDependencyCount;
  final int dependentCount;

  /// 等待客户回复（v4.6.3）：非空=等待中、SLA 计时暂停；
  /// slaPausedTotalMs 为历次暂停累计毫秒。
  final DateTime? waitingCustomerSince;
  final int slaPausedTotalMs;

  /// 已合并到保留单（v4.5.0）：非空=本单只作历史留存。
  final int? mergedIntoId;
  final String mergedIntoTitle;

  /// 附件数与处理工时合计（v4.5.1/v4.6.4，全量计数）。
  final int attachmentCount;
  final int timeLogTotalMinutes;
  final int timeLogCount;

  const Ticket({
    required this.id,
    this.title = '',
    this.description = '',
    this.contact = '',
    this.priority = '普通',
    this.status = '待处理',
    this.conversationId,
    this.owner = '',
    this.isDemo = false,
    this.sla = 'normal',
    this.slaFirstResponseDueAt,
    this.slaResolveDueAt,
    this.slaFirstResponseAt,
    this.createdAt,
    this.updatedAt,
    this.events = const [],
    this.watchers = const [],
    this.watchedByMe = false,
    this.satisfaction,
    this.satisfactionComment = '',
    this.satisfactionAt,
    this.satisfactionOwner = '',
    this.urgeCount = 0,
    this.lastUrgeAt,
    this.appointmentCount = 0,
    this.nextAppointment,
    this.pendingApproval,
    this.fieldValues = const [],
    this.dependencyCount = 0,
    this.openDependencyCount = 0,
    this.dependentCount = 0,
    this.waitingCustomerSince,
    this.slaPausedTotalMs = 0,
    this.mergedIntoId,
    this.mergedIntoTitle = '',
    this.attachmentCount = 0,
    this.timeLogTotalMinutes = 0,
    this.timeLogCount = 0,
  });

  bool get isWaitingCustomer => waitingCustomerSince != null;
  bool get isMerged => mergedIntoId != null;

  /// 是否被未完成前置工单阻塞（不能办结）。
  bool get isBlocked => openDependencyCount > 0;

  /// 是否低分工单（满意度 1–2 分）。
  bool get isLowSatisfaction => satisfaction != null && satisfaction! <= 2;

  /// 是否未关闭（待处理/处理中/已解决均计入 mySummary.openTickets）。
  bool get isOpen => status != '已关闭';

  factory Ticket.fromJson(Map<String, dynamic> json) {
    return Ticket(
      id: asInt(json['id']),
      title: asString(json['title']),
      description: asString(json['description']),
      contact: asString(json['contact']),
      priority: asString(json['priority'], '普通'),
      status: asString(json['status'], '待处理'),
      conversationId: asNullableInt(json['conversationId']),
      owner: asString(json['owner']),
      isDemo: asBool(json['isDemo']),
      sla: asString(json['sla'], 'normal'),
      slaFirstResponseDueAt: asDateTime(json['slaFirstResponseDueAt']),
      slaResolveDueAt: asDateTime(json['slaResolveDueAt']),
      slaFirstResponseAt: asDateTime(json['slaFirstResponseAt']),
      createdAt: asDateTime(json['createdAt']),
      updatedAt: asDateTime(json['updatedAt']),
      events: asMapList(
        json['events'],
      ).map((m) => TicketEvent.fromJson(m)).toList(),
      watchers: (json['watchers'] is List)
          ? (json['watchers'] as List).map((e) => asString(e)).toList()
          : const [],
      watchedByMe: asBool(json['watchedByMe']),
      satisfaction: asNullableInt(json['satisfaction']),
      satisfactionComment: asString(json['satisfactionComment']),
      satisfactionAt: asDateTime(json['satisfactionAt']),
      satisfactionOwner: asString(json['satisfactionOwner']),
      urgeCount: asInt(json['urgeCount']),
      lastUrgeAt: asDateTime(json['lastUrgeAt']),
      appointmentCount: asInt(json['appointmentCount']),
      nextAppointment: json['nextAppointment'] is Map
          ? TicketNextAppointment.fromJson(
              Map<String, dynamic>.from(json['nextAppointment'] as Map),
            )
          : null,
      pendingApproval: json['pendingApproval'] is Map
          ? TicketPendingApproval.fromJson(
              Map<String, dynamic>.from(json['pendingApproval'] as Map),
            )
          : null,
      fieldValues: asMapList(
        json['fieldValues'],
      ).map((m) => TicketFieldValue.fromJson(m)).toList(),
      dependencyCount: asInt(json['dependencyCount']),
      openDependencyCount: asInt(json['openDependencyCount']),
      dependentCount: asInt(json['dependentCount']),
      waitingCustomerSince: asDateTime(json['waitingCustomerSince']),
      slaPausedTotalMs: asInt(json['slaPausedTotalMs']),
      mergedIntoId: asNullableInt(json['mergedIntoId']),
      mergedIntoTitle: asString(json['mergedIntoTitle']),
      attachmentCount: asInt(json['attachmentCount']),
      timeLogTotalMinutes: asInt(json['timeLogTotalMinutes']),
      timeLogCount: asInt(json['timeLogCount']),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'title': title,
    'description': description,
    'contact': contact,
    'priority': priority,
    'status': status,
    'conversationId': conversationId,
    'owner': owner,
    'isDemo': isDemo,
    'sla': sla,
    'slaFirstResponseDueAt': dateTimeToJson(slaFirstResponseDueAt),
    'slaResolveDueAt': dateTimeToJson(slaResolveDueAt),
    'slaFirstResponseAt': dateTimeToJson(slaFirstResponseAt),
    'createdAt': dateTimeToJson(createdAt),
    'updatedAt': dateTimeToJson(updatedAt),
    'events': events.map((e) => e.toJson()).toList(),
    'watchers': watchers,
    'watchedByMe': watchedByMe,
    'satisfaction': satisfaction,
    'satisfactionComment': satisfactionComment,
    'satisfactionAt': dateTimeToJson(satisfactionAt),
    'satisfactionOwner': satisfactionOwner,
    'urgeCount': urgeCount,
    'lastUrgeAt': dateTimeToJson(lastUrgeAt),
    'appointmentCount': appointmentCount,
    'nextAppointment': nextAppointment?.toJson(),
    'pendingApproval': pendingApproval?.toJson(),
    'fieldValues': fieldValues.map((e) => e.toJson()).toList(),
    'dependencyCount': dependencyCount,
    'openDependencyCount': openDependencyCount,
    'dependentCount': dependentCount,
    'waitingCustomerSince': dateTimeToJson(waitingCustomerSince),
    'slaPausedTotalMs': slaPausedTotalMs,
    'mergedIntoId': mergedIntoId,
    'mergedIntoTitle': mergedIntoTitle,
    'attachmentCount': attachmentCount,
    'timeLogTotalMinutes': timeLogTotalMinutes,
    'timeLogCount': timeLogCount,
  };
}

/// 工单列表下发的最近待上门预约摘要（不带地址，v4.7.6）。
class TicketNextAppointment {
  final int id;
  final String serviceType;
  final DateTime? startsAt;
  final DateTime? endsAt;
  final String assigneeName;

  const TicketNextAppointment({
    required this.id,
    this.serviceType = '',
    this.startsAt,
    this.endsAt,
    this.assigneeName = '',
  });

  factory TicketNextAppointment.fromJson(Map<String, dynamic> json) =>
      TicketNextAppointment(
        id: asInt(json['id']),
        serviceType: asString(json['serviceType']),
        startsAt: asDateTime(json['startsAt']),
        endsAt: asDateTime(json['endsAt']),
        assigneeName: asString(json['assigneeName']),
      );

  Map<String, dynamic> toJson() => {
    'id': id,
    'serviceType': serviceType,
    'startsAt': dateTimeToJson(startsAt),
    'endsAt': dateTimeToJson(endsAt),
    'assigneeName': assigneeName,
  };
}

/// 工单列表下发的待审批摘要（不带金额与理由，v4.7.7）。
class TicketPendingApproval {
  final int id;
  final String type;
  final String requesterName;
  final String approverName;
  final DateTime? createdAt;

  const TicketPendingApproval({
    required this.id,
    this.type = '',
    this.requesterName = '',
    this.approverName = '',
    this.createdAt,
  });

  factory TicketPendingApproval.fromJson(Map<String, dynamic> json) =>
      TicketPendingApproval(
        id: asInt(json['id']),
        type: asString(json['type']),
        requesterName: asString(json['requesterName']),
        approverName: asString(json['approverName']),
        createdAt: asDateTime(json['createdAt']),
      );

  Map<String, dynamic> toJson() => {
    'id': id,
    'type': type,
    'requesterName': requesterName,
    'approverName': approverName,
    'createdAt': dateTimeToJson(createdAt),
  };
}

/// 工单模板（v4.6.8）：全员可见可套用新建；普通客服只见启用
/// 模板，管理员另见停用模板。标题/描述支持 {日期}/{月份}/
/// {年份} 变量；模板绝不存客户联系方式。
class TicketTemplate {
  final int id;
  final String name;
  final String title;
  final String description;
  final String priority;
  final String defaultOwner;
  final bool enabled;
  final int useCount;
  final DateTime? lastUsedAt;
  final String createdBy;

  const TicketTemplate({
    required this.id,
    this.name = '',
    this.title = '',
    this.description = '',
    this.priority = '普通',
    this.defaultOwner = '',
    this.enabled = true,
    this.useCount = 0,
    this.lastUsedAt,
    this.createdBy = '',
  });

  factory TicketTemplate.fromJson(Map<String, dynamic> json) => TicketTemplate(
    id: asInt(json['id']),
    name: asString(json['name']),
    title: asString(json['title']),
    description: asString(json['description']),
    priority: asString(json['priority'], '普通'),
    defaultOwner: asString(json['defaultOwner']),
    enabled: asBool(json['enabled'], true),
    useCount: asInt(json['useCount']),
    lastUsedAt: asDateTime(json['lastUsedAt']),
    createdBy: asString(json['createdBy']),
  );
}

/// 工单上门服务预约（v4.7.6）。地址与内部备注只对管理员/
/// 负责人/未认领工单查看者/上门人本人下发，其余客服
/// addressHidden=true 且地址为空。
class TicketAppointment {
  final int id;
  final int ticketId;
  final String serviceType;
  final DateTime? startsAt;
  final DateTime? endsAt;
  final String address;
  final String note;
  final bool addressHidden;
  final String assigneeName;

  /// scheduled 待上门 / completed 已完成 / cancelled 已取消 /
  /// no_show 未上门。
  final String status;
  final String createdBy;
  final String updatedBy;

  const TicketAppointment({
    required this.id,
    this.ticketId = 0,
    this.serviceType = '',
    this.startsAt,
    this.endsAt,
    this.address = '',
    this.note = '',
    this.addressHidden = false,
    this.assigneeName = '',
    this.status = 'scheduled',
    this.createdBy = '',
    this.updatedBy = '',
  });

  factory TicketAppointment.fromJson(Map<String, dynamic> json) =>
      TicketAppointment(
        id: asInt(json['id']),
        ticketId: asInt(json['ticketId']),
        serviceType: asString(json['serviceType']),
        startsAt: asDateTime(json['startsAt']),
        endsAt: asDateTime(json['endsAt']),
        address: asString(json['address']),
        note: asString(json['note']),
        addressHidden: asBool(json['addressHidden']),
        assigneeName: asString(json['assigneeName']),
        status: asString(json['status'], 'scheduled'),
        createdBy: asString(json['createdBy']),
        updatedBy: asString(json['updatedBy']),
      );
}

/// 工单审批记录（v4.7.7）。金额/理由/批复意见只对管理员/
/// 负责人/未认领工单查看者/申请人/审批人/批复人下发，其余
/// 客服 detailHidden=true。批准只代表内部同意方案，未配置
/// 在线支付、退款打款仍走商家原渠道。
class TicketApproval {
  final int id;
  final int ticketId;
  final String type;
  final double? amount;
  final String reason;
  final bool detailHidden;
  final String requesterName;
  final String approverName;

  /// pending 待审批 / approved 已批准 / rejected 已驳回 /
  /// cancelled 已撤销。
  final String status;
  final String decidedBy;
  final String decisionNote;
  final DateTime? decidedAt;
  final DateTime? createdAt;

  const TicketApproval({
    required this.id,
    this.ticketId = 0,
    this.type = '',
    this.amount,
    this.reason = '',
    this.detailHidden = false,
    this.requesterName = '',
    this.approverName = '',
    this.status = 'pending',
    this.decidedBy = '',
    this.decisionNote = '',
    this.decidedAt,
    this.createdAt,
  });

  factory TicketApproval.fromJson(Map<String, dynamic> json) => TicketApproval(
    id: asInt(json['id']),
    ticketId: asInt(json['ticketId']),
    type: asString(json['type']),
    amount: asNullableDouble(json['amount']),
    reason: asString(json['reason']),
    detailHidden: asBool(json['detailHidden']),
    requesterName: asString(json['requesterName']),
    approverName: asString(json['approverName']),
    status: asString(json['status'], 'pending'),
    decidedBy: asString(json['decidedBy']),
    decisionNote: asString(json['decisionNote']),
    decidedAt: asDateTime(json['decidedAt']),
    createdAt: asDateTime(json['createdAt']),
  );
}

/// 工单前置依赖（v4.7.9）：本单须等前置工单已解决/已关闭
/// 后才能办结。
class TicketDependency {
  final int id;
  final int ticketId;
  final int dependsOnTicketId;
  final String dependsOnTitle;
  final String dependsOnStatus;
  final String dependsOnOwner;
  final bool satisfied;
  final String createdBy;

  const TicketDependency({
    required this.id,
    this.ticketId = 0,
    this.dependsOnTicketId = 0,
    this.dependsOnTitle = '',
    this.dependsOnStatus = '',
    this.dependsOnOwner = '',
    this.satisfied = false,
    this.createdBy = '',
  });

  factory TicketDependency.fromJson(Map<String, dynamic> json) =>
      TicketDependency(
        id: asInt(json['id']),
        ticketId: asInt(json['ticketId']),
        dependsOnTicketId: asInt(json['dependsOnTicketId']),
        dependsOnTitle: asString(json['dependsOnTitle']),
        dependsOnStatus: asString(json['dependsOnStatus']),
        dependsOnOwner: asString(json['dependsOnOwner']),
        satisfied: asBool(json['satisfied']),
        createdBy: asString(json['createdBy']),
      );
}

/// 等待本单完成的后置工单（v4.7.9）。
class TicketDependent {
  final int id;
  final int ticketId;
  final String title;
  final String status;
  final String owner;
  final String createdBy;

  const TicketDependent({
    required this.id,
    this.ticketId = 0,
    this.title = '',
    this.status = '',
    this.owner = '',
    this.createdBy = '',
  });

  factory TicketDependent.fromJson(Map<String, dynamic> json) =>
      TicketDependent(
        id: asInt(json['id']),
        ticketId: asInt(json['ticketId']),
        title: asString(json['title']),
        status: asString(json['status']),
        owner: asString(json['owner']),
        createdBy: asString(json['createdBy']),
      );
}

/// 工单自定义字段定义（v4.7.1）：管理员定义文本/单选/数字
/// 字段，可必填、可停用；全员可读，维护仅管理员。全档位
/// 可用（客户自定义字段仍为专业版记人、工单字段记事）。
class TicketFieldDef {
  final int id;
  final String name;

  /// text 文本 / select 单选 / number 数字。
  final String type;
  final List<String> options;
  final bool required;
  final bool enabled;
  final int sortOrder;

  /// 已填该字段的工单数（删除前明示连带删除量）。
  final int valueCount;

  const TicketFieldDef({
    required this.id,
    this.name = '',
    this.type = 'text',
    this.options = const [],
    this.required = false,
    this.enabled = true,
    this.sortOrder = 0,
    this.valueCount = 0,
  });

  String get typeLabel => switch (type) {
    'select' => '单选',
    'number' => '数字',
    _ => '文本',
  };

  factory TicketFieldDef.fromJson(Map<String, dynamic> json) => TicketFieldDef(
    id: asInt(json['id']),
    name: asString(json['name']),
    type: asString(json['type'], 'text'),
    options: asStringList(json['options']),
    required: asBool(json['required']),
    enabled: asBool(json['enabled'], true),
    sortOrder: asInt(json['sortOrder']),
    valueCount: asInt(json['valueCount']),
  );
}

/// 一张工单的某个自定义字段填写值（v4.7.1）。
class TicketFieldValue {
  final int fieldId;
  final String name;
  final String type;
  final String value;

  const TicketFieldValue({
    required this.fieldId,
    this.name = '',
    this.type = 'text',
    this.value = '',
  });

  factory TicketFieldValue.fromJson(Map<String, dynamic> json) =>
      TicketFieldValue(
        fieldId: asInt(json['fieldId']),
        name: asString(json['name']),
        type: asString(json['type'], 'text'),
        value: asString(json['value']),
      );

  Map<String, dynamic> toJson() => {
    'fieldId': fieldId,
    'name': name,
    'type': type,
    'value': value,
  };
}

/// 未接来电回拨待办（v4.8.5）：访客来电被拒接/响铃超时/
/// 挂断未接通自动生成，同会话合并累计未接次数。联系方式
/// 只对管理员、接待快照本人与会话当前接待人下发原文，
/// 其余普通客服服务端已脱敏，客户端照单展示不还原。
class MissedCallCallback {
  final int id;
  final int callId;
  final int lastCallId;
  final int conversationId;

  /// voice 语音 / video 视频。
  final String callType;

  /// rejected 被拒接 / missed 未接通 / expired 响铃超时。
  final String reason;

  /// pending 待回拨 / done 已回拨 / dismissed 无需回拨。
  final String status;
  final int repeatCount;

  /// 指派回拨的接待客服快照（空=公共池，任一客服可认领）。
  final String assigneeName;
  final String handledBy;
  final DateTime? handledAt;
  final String note;
  final String visitorName;
  final String contact;
  final String conversationStatus;
  final String conversationAssignee;
  final bool overdue;
  final int waitingMinutes;
  final DateTime? createdAt;
  final DateTime? updatedAt;

  const MissedCallCallback({
    required this.id,
    this.callId = 0,
    this.lastCallId = 0,
    this.conversationId = 0,
    this.callType = 'voice',
    this.reason = 'missed',
    this.status = 'pending',
    this.repeatCount = 1,
    this.assigneeName = '',
    this.handledBy = '',
    this.handledAt,
    this.note = '',
    this.visitorName = '',
    this.contact = '',
    this.conversationStatus = '',
    this.conversationAssignee = '',
    this.overdue = false,
    this.waitingMinutes = 0,
    this.createdAt,
    this.updatedAt,
  });

  String get callTypeLabel => callType == 'video' ? '视频' : '语音';

  String get reasonLabel => switch (reason) {
    'rejected' => '被拒接',
    'expired' => '响铃超时',
    _ => '未接通',
  };

  String get statusLabel => switch (status) {
    'done' => '已回拨',
    'dismissed' => '无需回拨',
    _ => '待回拨',
  };

  factory MissedCallCallback.fromJson(Map<String, dynamic> json) =>
      MissedCallCallback(
        id: asInt(json['id']),
        callId: asInt(json['callId']),
        lastCallId: asInt(json['lastCallId']),
        conversationId: asInt(json['conversationId']),
        callType: asString(json['callType'], 'voice'),
        reason: asString(json['reason'], 'missed'),
        status: asString(json['status'], 'pending'),
        repeatCount: asInt(json['repeatCount'], 1),
        assigneeName: asString(json['assigneeName']),
        handledBy: asString(json['handledBy']),
        handledAt: asDateTime(json['handledAt']),
        note: asString(json['note']),
        visitorName: asString(json['visitorName']),
        contact: asString(json['contact']),
        conversationStatus: asString(json['conversationStatus']),
        conversationAssignee: asString(json['conversationAssignee']),
        overdue: asBool(json['overdue']),
        waitingMinutes: asInt(json['waitingMinutes']),
        createdAt: asDateTime(json['createdAt']),
        updatedAt: asDateTime(json['updatedAt']),
      );
}

/// 未接来电回拨清单结果（v4.8.5，含精确计数）。
class MissedCallCallbacksResult {
  final List<MissedCallCallback> items;
  final int total;
  final bool truncated;
  final int limit;
  final int pendingCount;
  final int overdueCount;
  final int doneCount;
  final int dismissedCount;
  final int mineCount;

  const MissedCallCallbacksResult({
    this.items = const [],
    this.total = 0,
    this.truncated = false,
    this.limit = 100,
    this.pendingCount = 0,
    this.overdueCount = 0,
    this.doneCount = 0,
    this.dismissedCount = 0,
    this.mineCount = 0,
  });

  factory MissedCallCallbacksResult.fromJson(Map<String, dynamic> json) {
    final counts = json['counts'] is Map
        ? Map<String, dynamic>.from(json['counts'] as Map)
        : const <String, dynamic>{};
    return MissedCallCallbacksResult(
      items: asMapList(
        json['items'],
      ).map((m) => MissedCallCallback.fromJson(m)).toList(),
      total: asInt(json['total']),
      truncated: asBool(json['truncated']),
      limit: asInt(json['limit'], 100),
      pendingCount: asInt(counts['pending']),
      overdueCount: asInt(counts['overdue']),
      doneCount: asInt(counts['done']),
      dismissedCount: asInt(counts['dismissed']),
      mineCount: asInt(counts['mine']),
    );
  }
}

/// 周期工单计划（v4.4.9，专业版自动化）：全员可见，
/// 新建/更新/删除仅管理员；标准版/试用到期计划保留可看
/// 不生成（proFeatures=false 明示）。
class RecurringTicketPlan {
  final int id;
  final String title;
  final String description;
  final String contact;
  final String priority;
  final String owner;

  /// daily / weekly / monthly。
  final String cadence;
  final int intervalCount;
  final String cadenceText;
  final DateTime? nextRunAt;
  final DateTime? lastRunAt;
  final int? lastTicketId;
  final int runCount;
  final bool enabled;
  final String createdBy;
  final DateTime? createdAt;
  final DateTime? updatedAt;

  const RecurringTicketPlan({
    required this.id,
    this.title = '',
    this.description = '',
    this.contact = '',
    this.priority = '普通',
    this.owner = '',
    this.cadence = 'monthly',
    this.intervalCount = 1,
    this.cadenceText = '',
    this.nextRunAt,
    this.lastRunAt,
    this.lastTicketId,
    this.runCount = 0,
    this.enabled = true,
    this.createdBy = '',
    this.createdAt,
    this.updatedAt,
  });

  factory RecurringTicketPlan.fromJson(Map<String, dynamic> json) =>
      RecurringTicketPlan(
        id: asInt(json['id']),
        title: asString(json['title']),
        description: asString(json['description']),
        contact: asString(json['contact']),
        priority: asString(json['priority'], '普通'),
        owner: asString(json['owner']),
        cadence: asString(json['cadence'], 'monthly'),
        intervalCount: asInt(json['intervalCount'], 1),
        cadenceText: asString(json['cadenceText']),
        nextRunAt: asDateTime(json['nextRunAt']),
        lastRunAt: asDateTime(json['lastRunAt']),
        lastTicketId: asNullableInt(json['lastTicketId']),
        runCount: asInt(json['runCount']),
        enabled: asBool(json['enabled'], true),
        createdBy: asString(json['createdBy']),
        createdAt: asDateTime(json['createdAt']),
        updatedAt: asDateTime(json['updatedAt']),
      );
}

/// 工单附件（v4.5.1）：fileUrl 为签名下载地址，文件缺失
/// 时为空串，界面按不可下载明示。
class TicketAttachment {
  final int id;
  final int ticketId;
  final String fileName;
  final int fileSize;
  final String uploadedBy;
  final DateTime? createdAt;
  final String fileUrl;

  const TicketAttachment({
    required this.id,
    this.ticketId = 0,
    this.fileName = '',
    this.fileSize = 0,
    this.uploadedBy = '',
    this.createdAt,
    this.fileUrl = '',
  });

  factory TicketAttachment.fromJson(Map<String, dynamic> json) =>
      TicketAttachment(
        id: asInt(json['id']),
        ticketId: asInt(json['ticketId']),
        fileName: asString(json['fileName']),
        fileSize: asInt(json['fileSize']),
        uploadedBy: asString(json['uploadedBy']),
        createdAt: asDateTime(json['createdAt']),
        fileUrl: asString(json['fileUrl']),
      );
}

/// 工单处理工时登记（v4.6.4）：登记人服务端认登录身份。
class TicketTimeLog {
  final int id;
  final int ticketId;
  final String agentName;
  final int minutes;
  final String note;
  final DateTime? workedAt;
  final DateTime? createdAt;

  const TicketTimeLog({
    required this.id,
    this.ticketId = 0,
    this.agentName = '',
    this.minutes = 0,
    this.note = '',
    this.workedAt,
    this.createdAt,
  });

  factory TicketTimeLog.fromJson(Map<String, dynamic> json) => TicketTimeLog(
    id: asInt(json['id']),
    ticketId: asInt(json['ticketId']),
    agentName: asString(json['agentName']),
    minutes: asInt(json['minutes']),
    note: asString(json['note']),
    workedAt: asDateTime(json['workedAt']),
    createdAt: asDateTime(json['createdAt']),
  );
}

/// 工单批量处理结果（v4.2.5）：逐条成功/失败，不整批回滚。
class TicketBatchResult {
  final List<int> succeeded;
  final List<({int id, String reason})> failed;

  const TicketBatchResult({this.succeeded = const [], this.failed = const []});

  factory TicketBatchResult.fromJson(Map<String, dynamic> json) =>
      TicketBatchResult(
        succeeded: (json['succeeded'] is List)
            ? (json['succeeded'] as List).map(asInt).toList()
            : const [],
        failed: asMapList(json['failed'])
            .map((m) => (id: asInt(m['id']), reason: asString(m['reason'])))
            .toList(),
      );
}

/// 重复工单合并结果（v4.5.0）：合并不可撤销。
class TicketMergeResult {
  final int sourceId;
  final int targetId;
  final int movedEvents;
  final int movedChildren;
  final int movedAttachments;
  final int movedTimeLogs;
  final int movedWatchers;
  final int movedFieldValues;
  final int movedAppointments;
  final int movedApprovals;
  final int movedDependencies;
  final String owner;
  final String message;

  const TicketMergeResult({
    this.sourceId = 0,
    this.targetId = 0,
    this.movedEvents = 0,
    this.movedChildren = 0,
    this.movedAttachments = 0,
    this.movedTimeLogs = 0,
    this.movedWatchers = 0,
    this.movedFieldValues = 0,
    this.movedAppointments = 0,
    this.movedApprovals = 0,
    this.movedDependencies = 0,
    this.owner = '',
    this.message = '',
  });

  factory TicketMergeResult.fromJson(Map<String, dynamic> json) =>
      TicketMergeResult(
        sourceId: asInt(json['sourceId']),
        targetId: asInt(json['targetId']),
        movedEvents: asInt(json['movedEvents']),
        movedChildren: asInt(json['movedChildren']),
        movedAttachments: asInt(json['movedAttachments']),
        movedTimeLogs: asInt(json['movedTimeLogs']),
        movedWatchers: asInt(json['movedWatchers']),
        movedFieldValues: asInt(json['movedFieldValues']),
        movedAppointments: asInt(json['movedAppointments']),
        movedApprovals: asInt(json['movedApprovals']),
        movedDependencies: asInt(json['movedDependencies']),
        owner: asString(json['owner']),
        message: asString(json['message']),
      );
}

/// SLA 到期试算结果（v4.4.8，只读零副作用）。
class SlaPreview {
  final String priority;
  final DateTime? from;
  final bool businessHoursOnly;
  final bool workHoursEnabled;
  final String timezone;
  final double firstResponseHours;
  final double resolveHours;
  final DateTime? slaFirstResponseDueAt;
  final DateTime? slaResolveDueAt;

  const SlaPreview({
    this.priority = '普通',
    this.from,
    this.businessHoursOnly = false,
    this.workHoursEnabled = false,
    this.timezone = '',
    this.firstResponseHours = 0,
    this.resolveHours = 0,
    this.slaFirstResponseDueAt,
    this.slaResolveDueAt,
  });

  factory SlaPreview.fromJson(Map<String, dynamic> json) => SlaPreview(
    priority: asString(json['priority'], '普通'),
    from: asDateTime(json['from']),
    businessHoursOnly: asBool(json['businessHoursOnly']),
    workHoursEnabled: asBool(json['workHoursEnabled']),
    timezone: asString(json['timezone']),
    firstResponseHours: asDouble(json['firstResponseHours']),
    resolveHours: asDouble(json['resolveHours']),
    slaFirstResponseDueAt: asDateTime(json['slaFirstResponseDueAt']),
    slaResolveDueAt: asDateTime(json['slaResolveDueAt']),
  );
}
