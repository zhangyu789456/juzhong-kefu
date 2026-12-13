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
  });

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
  };
}
