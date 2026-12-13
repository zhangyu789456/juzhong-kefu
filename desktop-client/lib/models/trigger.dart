/// 触发器模型（API.md §2.9 triggerRuleOut / triggerLogOut，§3.12）。
library;

import 'json_helpers.dart';

/// 触发器事件：message_received / conversation_created / handoff / wait_timeout。
class TriggerEvent {
  static const messageReceived = 'message_received';
  static const conversationCreated = 'conversation_created';
  static const handoff = 'handoff';
  static const waitTimeout = 'wait_timeout';
}

/// 触发器条件（triggerConditionSchema，判别联合 {type, …}）。
/// 各 type 对应的有效字段：
/// - keyword: keywords（消息含关键词）
/// - channel: channels（渠道）
/// - tag: tags（客户标签）
/// - customer_type: value first/returning（首次/老客户）
/// - wait_minutes: minutes（等待超过 N 分钟）
/// - status: statuses（会话状态）
/// - source_page: contains（来源页面含文字）
class TriggerCondition {
  final String type;
  final List<String> keywords;
  final List<String> channels;
  final List<String> tags;
  final String value;
  final int? minutes;
  final List<String> statuses;
  final String contains;

  const TriggerCondition({
    required this.type,
    this.keywords = const [],
    this.channels = const [],
    this.tags = const [],
    this.value = '',
    this.minutes,
    this.statuses = const [],
    this.contains = '',
  });

  factory TriggerCondition.keyword(List<String> keywords) =>
      TriggerCondition(type: 'keyword', keywords: keywords);

  factory TriggerCondition.channel(List<String> channels) =>
      TriggerCondition(type: 'channel', channels: channels);

  factory TriggerCondition.tag(List<String> tags) =>
      TriggerCondition(type: 'tag', tags: tags);

  factory TriggerCondition.customerType(String value) =>
      TriggerCondition(type: 'customer_type', value: value);

  factory TriggerCondition.waitMinutes(int minutes) =>
      TriggerCondition(type: 'wait_minutes', minutes: minutes);

  factory TriggerCondition.status(List<String> statuses) =>
      TriggerCondition(type: 'status', statuses: statuses);

  factory TriggerCondition.sourcePage(String contains) =>
      TriggerCondition(type: 'source_page', contains: contains);

  factory TriggerCondition.fromJson(Map<String, dynamic> json) {
    return TriggerCondition(
      type: asString(json['type']),
      keywords: asStringList(json['keywords']),
      channels: asStringList(json['channels']),
      tags: asStringList(json['tags']),
      value: asString(json['value']),
      minutes: asNullableInt(json['minutes']),
      statuses: asStringList(json['statuses']),
      contains: asString(json['contains']),
    );
  }

  Map<String, dynamic> toJson() {
    final m = <String, dynamic>{'type': type};
    if (keywords.isNotEmpty) m['keywords'] = keywords;
    if (channels.isNotEmpty) m['channels'] = channels;
    if (tags.isNotEmpty) m['tags'] = tags;
    if (value.isNotEmpty) m['value'] = value;
    if (minutes != null) m['minutes'] = minutes;
    if (statuses.isNotEmpty) m['statuses'] = statuses;
    if (contains.isNotEmpty) m['contains'] = contains;
    return m;
  }
}

/// 触发器动作（triggerActionSchema）。
/// - auto_reply: body（自动回复）
/// - add_tags: tags（打标签）
/// - assign_agent: agent（指派客服）
/// - assign_group: group（指派技能组）
/// - transfer_group: group（转组，建转接记录走接手流程）
/// - create_ticket: title / priority / description（建工单）
/// - set_priority: priority（设会话优先级）
/// - internal_note: text（发内部提醒，记会话备注）
class TriggerAction {
  final String type;
  final String body;
  final List<String> tags;
  final String agent;
  final String group;
  final String title;
  final String priority;
  final String description;
  final String text;

  const TriggerAction({
    required this.type,
    this.body = '',
    this.tags = const [],
    this.agent = '',
    this.group = '',
    this.title = '',
    this.priority = '普通',
    this.description = '',
    this.text = '',
  });

  factory TriggerAction.autoReply(String body) =>
      TriggerAction(type: 'auto_reply', body: body);

  factory TriggerAction.addTags(List<String> tags) =>
      TriggerAction(type: 'add_tags', tags: tags);

  factory TriggerAction.assignAgent(String agent) =>
      TriggerAction(type: 'assign_agent', agent: agent);

  factory TriggerAction.assignGroup(String group) =>
      TriggerAction(type: 'assign_group', group: group);

  factory TriggerAction.transferGroup(String group) =>
      TriggerAction(type: 'transfer_group', group: group);

  factory TriggerAction.createTicket({
    required String title,
    String priority = '普通',
    String description = '',
  }) => TriggerAction(
    type: 'create_ticket',
    title: title,
    priority: priority,
    description: description,
  );

  factory TriggerAction.setPriority(String priority) =>
      TriggerAction(type: 'set_priority', priority: priority);

  factory TriggerAction.internalNote(String text) =>
      TriggerAction(type: 'internal_note', text: text);

  factory TriggerAction.fromJson(Map<String, dynamic> json) {
    return TriggerAction(
      type: asString(json['type']),
      body: asString(json['body']),
      tags: asStringList(json['tags']),
      agent: asString(json['agent']),
      group: asString(json['group']),
      title: asString(json['title']),
      priority: asString(json['priority'], '普通'),
      description: asString(json['description']),
      text: asString(json['text']),
    );
  }

  Map<String, dynamic> toJson() {
    final m = <String, dynamic>{'type': type};
    if (body.isNotEmpty) m['body'] = body;
    if (tags.isNotEmpty) m['tags'] = tags;
    if (agent.isNotEmpty) m['agent'] = agent;
    if (group.isNotEmpty) m['group'] = group;
    if (title.isNotEmpty) m['title'] = title;
    if (type == 'set_priority' || type == 'create_ticket') {
      m['priority'] = priority;
    }
    if (description.isNotEmpty) m['description'] = description;
    if (text.isNotEmpty) m['text'] = text;
    return m;
  }
}

/// 触发器规则（triggerRuleOut）。
class TriggerRule {
  final int id;
  final String name;
  final bool enabled;

  /// 匹配模式：all 全部满足 / any 任一满足。
  final String matchMode;
  final List<String> events;
  final List<TriggerCondition> conditions;
  final List<TriggerAction> actions;
  final int sortOrder;
  final DateTime? createdAt;
  final DateTime? updatedAt;

  const TriggerRule({
    required this.id,
    this.name = '',
    this.enabled = true,
    this.matchMode = 'all',
    this.events = const [],
    this.conditions = const [],
    this.actions = const [],
    this.sortOrder = 0,
    this.createdAt,
    this.updatedAt,
  });

  factory TriggerRule.fromJson(Map<String, dynamic> json) {
    return TriggerRule(
      id: asInt(json['id']),
      name: asString(json['name']),
      enabled: asBool(json['enabled'], true),
      matchMode: asString(json['matchMode'], 'all'),
      events: asStringList(json['events']),
      conditions: asMapList(
        json['conditions'],
      ).map((m) => TriggerCondition.fromJson(m)).toList(),
      actions: asMapList(
        json['actions'],
      ).map((m) => TriggerAction.fromJson(m)).toList(),
      sortOrder: asInt(json['sortOrder']),
      createdAt: asDateTime(json['createdAt']),
      updatedAt: asDateTime(json['updatedAt']),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'name': name,
    'enabled': enabled,
    'matchMode': matchMode,
    'events': events,
    'conditions': conditions.map((c) => c.toJson()).toList(),
    'actions': actions.map((a) => a.toJson()).toList(),
    'sortOrder': sortOrder,
    'createdAt': dateTimeToJson(createdAt),
    'updatedAt': dateTimeToJson(updatedAt),
  };
}

/// 单个触发动作的执行结果（triggerLogOut.actions 项）。
class TriggerActionResult {
  final String type;
  final bool ok;
  final String detail;

  const TriggerActionResult({
    this.type = '',
    this.ok = false,
    this.detail = '',
  });

  factory TriggerActionResult.fromJson(Map<String, dynamic> json) {
    return TriggerActionResult(
      type: asString(json['type']),
      ok: asBool(json['ok']),
      detail: asString(json['detail']),
    );
  }

  Map<String, dynamic> toJson() => {'type': type, 'ok': ok, 'detail': detail};
}

/// 触发器执行日志（triggerLogOut）。
class TriggerLog {
  final int id;
  final int ruleId;
  final String ruleName;
  final int conversationId;
  final String event;
  final String eventLabel;

  /// 命中的条件描述（字符串）。
  final String matchedConditions;
  final List<TriggerActionResult> actions;

  /// 状态：success / partial / failed。
  final String status;
  final DateTime? createdAt;

  const TriggerLog({
    required this.id,
    this.ruleId = 0,
    this.ruleName = '',
    this.conversationId = 0,
    this.event = '',
    this.eventLabel = '',
    this.matchedConditions = '',
    this.actions = const [],
    this.status = '',
    this.createdAt,
  });

  factory TriggerLog.fromJson(Map<String, dynamic> json) {
    return TriggerLog(
      id: asInt(json['id']),
      ruleId: asInt(json['ruleId']),
      ruleName: asString(json['ruleName']),
      conversationId: asInt(json['conversationId']),
      event: asString(json['event']),
      eventLabel: asString(json['eventLabel']),
      matchedConditions: asString(json['matchedConditions']),
      actions: asMapList(
        json['actions'],
      ).map((m) => TriggerActionResult.fromJson(m)).toList(),
      status: asString(json['status']),
      createdAt: asDateTime(json['createdAt']),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'ruleId': ruleId,
    'ruleName': ruleName,
    'conversationId': conversationId,
    'event': event,
    'eventLabel': eventLabel,
    'matchedConditions': matchedConditions,
    'actions': actions.map((a) => a.toJson()).toList(),
    'status': status,
    'createdAt': dateTimeToJson(createdAt),
  };
}
