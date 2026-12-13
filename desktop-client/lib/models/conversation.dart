/// 会话模型（API.md §2.2 convOut / occupancyOut，§2.8 transferOut
/// 在 getConversation 的 latestTransfer 上附加 customerTags）。
library;

import 'json_helpers.dart';
import 'message.dart';
import 'transfer.dart';

/// 占用快照（occupancyOut）。
class Occupancy {
  /// 占用客服姓名。
  final String by;

  /// 占用开始时间（可空）。
  final DateTime? since;

  /// 已占用分钟数。
  final int minutes;

  /// 占用客服在线状态：online / busy / offline。
  final String presence;

  /// 是否仍在有效占用中。
  final bool active;

  /// 占用客服最后活跃时间（可空）。
  final DateTime? lastActiveAt;

  /// 空闲分钟数（可空）。
  final int? idleMinutes;

  const Occupancy({
    this.by = '',
    this.since,
    this.minutes = 0,
    this.presence = 'offline',
    this.active = false,
    this.lastActiveAt,
    this.idleMinutes,
  });

  factory Occupancy.fromJson(Map<String, dynamic> json) {
    return Occupancy(
      by: asString(json['by']),
      since: asDateTime(json['since']),
      minutes: asInt(json['minutes']),
      presence: asString(json['presence'], 'offline'),
      active: asBool(json['active']),
      lastActiveAt: asDateTime(json['lastActiveAt']),
      idleMinutes: asNullableInt(json['idleMinutes']),
    );
  }

  Map<String, dynamic> toJson() => {
    'by': by,
    'since': dateTimeToJson(since),
    'minutes': minutes,
    'presence': presence,
    'active': active,
    'lastActiveAt': dateTimeToJson(lastActiveAt),
    'idleMinutes': idleMinutes,
  };
}

/// 会话（convOut）。
class Conversation {
  final int id;
  final String visitorName;
  final String contact;

  /// 渠道：网站 / 公众号 / 小程序 / APP / 对话链接。
  final String channel;

  /// 状态：bot / waiting / active / closed / snoozed。
  final String status;

  /// 优先级：低 / 普通 / 高 / 紧急。
  final String priority;

  /// 接待客服姓名（空=未指派）。
  final String assignee;

  /// 未读数（客服侧口径；只在接入/回复时清零，点开预览不清零）。
  final int unread;

  /// 标签（逗号分隔的扁平字符串）。
  final String tags;

  /// 客户备注。
  final String note;

  /// 满意度 1–5，未评为 null。
  final int? satisfaction;

  /// 来源页面。
  final String sourcePage;

  /// 指定技能组名（独立字段，不再塞备注）。
  final String routingGroup;

  /// 会员标识（访客询前表单填写）。
  final String memberId;

  /// 是否演示数据（默认隐藏、不进统计）。
  final bool isDemo;

  /// 暂停回流时间（可空）。
  final DateTime? snoozedUntil;

  /// 转人工摘要：访客原问题。
  final String handoffQuestion;

  /// 转人工摘要：AI 已给答案（无实质答案为“未给出答案”）。
  final String handoffAiAnswer;

  /// 转人工摘要：转接原因。
  final String handoffReason;

  /// 转人工摘要：转接时间（可空）。
  final DateTime? handoffAt;

  /// AI 会话摘要（要点/待办/情绪三段文本）。
  final String aiSummary;

  /// AI 会话摘要更新时间（可空）。
  final DateTime? aiSummaryUpdatedAt;

  /// 当前接待客服接手时间（可空）。
  final DateTime? handledAt;

  /// 占用快照；无人占用时为 null。
  final Occupancy? occupancy;

  /// 最后一条消息正文。
  final String lastMessage;

  /// 最后一条消息的 AI 来源（如“知识库：退款政策”，无来源为空串）。
  final String lastMessageSourceRef;

  /// 供客户端本地关键词搜索的拼接文本（最近消息正文拼接，
  /// 上限约 4000 字符）。服务端无 searchText 参数，关键词/
  /// 渠道/演示开关筛选一律本地做（API.md 缺口 G1）。
  final String searchText;

  final DateTime? createdAt;
  final DateTime? updatedAt;

  const Conversation({
    required this.id,
    this.visitorName = '',
    this.contact = '',
    this.channel = '',
    this.status = '',
    this.priority = '普通',
    this.assignee = '',
    this.unread = 0,
    this.tags = '',
    this.note = '',
    this.satisfaction,
    this.sourcePage = '',
    this.routingGroup = '',
    this.memberId = '',
    this.isDemo = false,
    this.snoozedUntil,
    this.handoffQuestion = '',
    this.handoffAiAnswer = '',
    this.handoffReason = '',
    this.handoffAt,
    this.aiSummary = '',
    this.aiSummaryUpdatedAt,
    this.handledAt,
    this.occupancy,
    this.lastMessage = '',
    this.lastMessageSourceRef = '',
    this.searchText = '',
    this.createdAt,
    this.updatedAt,
  });

  /// 标签列表（tags 逗号分隔拆开，去空）。
  List<String> get tagList =>
      tags.split(',').map((t) => t.trim()).where((t) => t.isNotEmpty).toList();

  /// 是否进行中（bot / waiting / active）。
  bool get isOngoing =>
      status == 'bot' || status == 'waiting' || status == 'active';

  /// 是否被他人占用（占用有效且占用人不是本人时由调用方结合
  /// 当前账号名判断；此处只判断占用快照是否存在且 active）。
  bool get isOccupied => occupancy != null && occupancy!.active;

  /// 只替换 searchText 的副本（增量同步时增量行不带 searchText，
  /// 本地保留旧值拼接，见 lib/api/incremental_sync.dart）。
  Conversation withSearchText(String value) => Conversation(
    id: id,
    visitorName: visitorName,
    contact: contact,
    channel: channel,
    status: status,
    priority: priority,
    assignee: assignee,
    unread: unread,
    tags: tags,
    note: note,
    satisfaction: satisfaction,
    sourcePage: sourcePage,
    routingGroup: routingGroup,
    memberId: memberId,
    isDemo: isDemo,
    snoozedUntil: snoozedUntil,
    handoffQuestion: handoffQuestion,
    handoffAiAnswer: handoffAiAnswer,
    handoffReason: handoffReason,
    handoffAt: handoffAt,
    aiSummary: aiSummary,
    aiSummaryUpdatedAt: aiSummaryUpdatedAt,
    handledAt: handledAt,
    occupancy: occupancy,
    lastMessage: lastMessage,
    lastMessageSourceRef: lastMessageSourceRef,
    searchText: value,
    createdAt: createdAt,
    updatedAt: updatedAt,
  );

  factory Conversation.fromJson(Map<String, dynamic> json) {
    return Conversation(
      id: asInt(json['id']),
      visitorName: asString(json['visitorName']),
      contact: asString(json['contact']),
      channel: asString(json['channel']),
      status: asString(json['status']),
      priority: asString(json['priority'], '普通'),
      assignee: asString(json['assignee']),
      unread: asInt(json['unread']),
      tags: asString(json['tags']),
      note: asString(json['note']),
      satisfaction: asNullableInt(json['satisfaction']),
      sourcePage: asString(json['sourcePage']),
      routingGroup: asString(json['routingGroup']),
      memberId: asString(json['memberId']),
      isDemo: asBool(json['isDemo']),
      snoozedUntil: asDateTime(json['snoozedUntil']),
      handoffQuestion: asString(json['handoffQuestion']),
      handoffAiAnswer: asString(json['handoffAiAnswer']),
      handoffReason: asString(json['handoffReason']),
      handoffAt: asDateTime(json['handoffAt']),
      aiSummary: asString(json['aiSummary']),
      aiSummaryUpdatedAt: asDateTime(json['aiSummaryUpdatedAt']),
      handledAt: asDateTime(json['handledAt']),
      occupancy: json['occupancy'] is Map
          ? Occupancy.fromJson(
              Map<String, dynamic>.from(json['occupancy'] as Map),
            )
          : null,
      lastMessage: asString(json['lastMessage']),
      lastMessageSourceRef: asString(json['lastMessageSourceRef']),
      searchText: asString(json['searchText']),
      createdAt: asDateTime(json['createdAt']),
      updatedAt: asDateTime(json['updatedAt']),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'visitorName': visitorName,
    'contact': contact,
    'channel': channel,
    'status': status,
    'priority': priority,
    'assignee': assignee,
    'unread': unread,
    'tags': tags,
    'note': note,
    'satisfaction': satisfaction,
    'sourcePage': sourcePage,
    'routingGroup': routingGroup,
    'memberId': memberId,
    'isDemo': isDemo,
    'snoozedUntil': dateTimeToJson(snoozedUntil),
    'handoffQuestion': handoffQuestion,
    'handoffAiAnswer': handoffAiAnswer,
    'handoffReason': handoffReason,
    'handoffAt': dateTimeToJson(handoffAt),
    'aiSummary': aiSummary,
    'aiSummaryUpdatedAt': dateTimeToJson(aiSummaryUpdatedAt),
    'handledAt': dateTimeToJson(handledAt),
    'occupancy': occupancy?.toJson(),
    'lastMessage': lastMessage,
    'lastMessageSourceRef': lastMessageSourceRef,
    'searchText': searchText,
    'createdAt': dateTimeToJson(createdAt),
    'updatedAt': dateTimeToJson(updatedAt),
  };
}

/// 会话占用/抢接事件（conversationEventOut，API.md §2.9）。
class ConversationEvent {
  final int id;
  final int conversationId;

  /// 类型：accept 接入 / takeover 抢接 / release 占用释放。
  final String type;
  final String operator;
  final String fromAgent;
  final String toAgent;
  final String detail;
  final DateTime? createdAt;

  const ConversationEvent({
    required this.id,
    required this.conversationId,
    this.type = '',
    this.operator = '',
    this.fromAgent = '',
    this.toAgent = '',
    this.detail = '',
    this.createdAt,
  });

  factory ConversationEvent.fromJson(Map<String, dynamic> json) {
    return ConversationEvent(
      id: asInt(json['id']),
      conversationId: asInt(json['conversationId']),
      type: asString(json['type']),
      operator: asString(json['operator']),
      fromAgent: asString(json['fromAgent']),
      toAgent: asString(json['toAgent']),
      detail: asString(json['detail']),
      createdAt: asDateTime(json['createdAt']),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'conversationId': conversationId,
    'type': type,
    'operator': operator,
    'fromAgent': fromAgent,
    'toAgent': toAgent,
    'detail': detail,
    'createdAt': dateTimeToJson(createdAt),
  };
}

/// listConversations 的增量同步游标（服务端 v1.8.0+ 的 sync 字段）。
/// 老服务端不返回该字段时为 null，客户端据此降级全量轮询。
class ConversationListSync {
  /// 服务端取数时刻（毫秒）；下一轮增量以它为 sinceUpdatedAt。
  final int serverTime;

  /// 本次是否为全量响应（sinceUpdatedAt=0）。
  final bool full;

  /// 增量变更超过 200 行被截断：客户端必须强制全量重拉。
  final bool truncated;

  const ConversationListSync({
    required this.serverTime,
    this.full = false,
    this.truncated = false,
  });

  static ConversationListSync? fromJson(dynamic json) {
    if (json is! Map) return null;
    final m = Map<String, dynamic>.from(json);
    return ConversationListSync(
      serverTime: asInt(m['serverTime']),
      full: asBool(m['full']),
      truncated: asBool(m['truncated']),
    );
  }
}

/// listConversations 完整返回（含增量同步字段）。
class ConversationListResult {
  final List<Conversation> conversations;

  /// 增量模式下已移出当前筛选（bucket/tag）的会话 id，本地须移除。
  final List<int> removedIds;

  /// 增量游标；老服务端为 null。
  final ConversationListSync? sync;

  const ConversationListResult({
    this.conversations = const [],
    this.removedIds = const [],
    this.sync,
  });

  factory ConversationListResult.fromJson(Map<String, dynamic> json) {
    final removed = json['removedIds'];
    return ConversationListResult(
      conversations: asMapList(
        json['conversations'],
      ).map((m) => Conversation.fromJson(m)).toList(),
      removedIds: removed is List
          ? removed.map(asInt).where((i) => i > 0).toList()
          : const [],
      sync: ConversationListSync.fromJson(json['sync']),
    );
  }
}

/// getConversation 的增量同步游标（服务端 v1.8.0+ 的 sync 字段）。
class ConversationDetailSync {
  /// 当前最大消息 id；下一轮增量以它为 sinceMessageId。
  final int lastMessageId;

  /// 当前最大事件 id；下一轮增量以它为 sinceEventId。
  final int lastEventId;

  /// 本次是否为全量响应（sinceMessageId=0）。
  final bool full;

  const ConversationDetailSync({
    this.lastMessageId = 0,
    this.lastEventId = 0,
    this.full = false,
  });

  static ConversationDetailSync? fromJson(dynamic json) {
    if (json is! Map) return null;
    final m = Map<String, dynamic>.from(json);
    return ConversationDetailSync(
      lastMessageId: asInt(m['lastMessageId']),
      lastEventId: asInt(m['lastEventId']),
      full: asBool(m['full']),
    );
  }
}

/// getConversation 返回：单个对话及全部消息、待接手交接卡片、事件。
/// 注意：服务端无消息分页参数，一次返回全部消息上限 500 条（正序），
/// 客户端本地按 30 条/页展示（API.md §4.4，缺口 G1）。
/// v1.8.0+ 增量模式下 messages/events 只含游标之后的新行，
/// 由 lib/api/incremental_sync.dart 与本地缓存合并后再交给 UI。
class ConversationDetail {
  final Conversation? conversation;
  final List<Message> messages;

  /// 待接手交接卡片（transferOut + customerTags），无时为 null。
  final Transfer? latestTransfer;

  /// 该会话的客户标签（latestTransfer 附加字段）。
  final String customerTags;
  final List<ConversationEvent> events;

  /// 增量游标；老服务端为 null。
  final ConversationDetailSync? sync;

  const ConversationDetail({
    this.conversation,
    this.messages = const [],
    this.latestTransfer,
    this.customerTags = '',
    this.events = const [],
    this.sync,
  });

  factory ConversationDetail.fromJson(Map<String, dynamic> json) {
    Transfer? transfer;
    String tags = '';
    final lt = json['latestTransfer'];
    if (lt is Map) {
      final m = Map<String, dynamic>.from(lt);
      tags = asString(m['customerTags']);
      transfer = Transfer.fromJson(m);
    }
    return ConversationDetail(
      conversation: json['conversation'] is Map
          ? Conversation.fromJson(
              Map<String, dynamic>.from(json['conversation'] as Map),
            )
          : null,
      messages: asMapList(
        json['messages'],
      ).map((m) => Message.fromJson(m)).toList(),
      latestTransfer: transfer,
      customerTags: tags,
      events: asMapList(
        json['events'],
      ).map((m) => ConversationEvent.fromJson(m)).toList(),
      sync: ConversationDetailSync.fromJson(json['sync']),
    );
  }
}

/// 客户时间线事件（getCustomerTimeline 返回，API.md §3.4）。
class TimelineEvent {
  final DateTime? at;
  final String type;
  final String summary;
  final int? conversationId;
  final int? ticketId;

  const TimelineEvent({
    this.at,
    this.type = '',
    this.summary = '',
    this.conversationId,
    this.ticketId,
  });

  factory TimelineEvent.fromJson(Map<String, dynamic> json) {
    return TimelineEvent(
      at: asDateTime(json['at']),
      type: asString(json['type']),
      summary: asString(json['summary']),
      conversationId: asNullableInt(json['conversationId']),
      ticketId: asNullableInt(json['ticketId']),
    );
  }

  Map<String, dynamic> toJson() => {
    'at': dateTimeToJson(at),
    'type': type,
    'summary': summary,
    'conversationId': conversationId,
    'ticketId': ticketId,
  };
}
