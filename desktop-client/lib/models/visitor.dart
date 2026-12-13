/// 在线访客模型（API.md §2.4 visitorOut，§3.5）。
library;

import 'json_helpers.dart';

/// 待处理邀请摘要（visitorOut.pendingInvite / lastInvite）。
class VisitorInvite {
  final int id;
  final String agentName;
  final DateTime? createdAt;

  /// lastInvite 附加：邀请状态。
  final String status;

  const VisitorInvite({
    required this.id,
    this.agentName = '',
    this.createdAt,
    this.status = '',
  });

  factory VisitorInvite.fromJson(Map<String, dynamic> json) {
    return VisitorInvite(
      id: asInt(json['id']),
      agentName: asString(json['agentName']),
      createdAt: asDateTime(json['createdAt']),
      status: asString(json['status']),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'agentName': agentName,
    'createdAt': dateTimeToJson(createdAt),
    'status': status,
  };
}

/// 在线访客（visitorOut）。
class VisitorSession {
  final String visitorId;
  final String name;
  final String currentUrl;
  final String currentTitle;

  /// 来源域名。
  final String referrerDomain;

  /// 来源类型：direct / search / external。
  final String sourceType;

  /// 设备：desktop / mobile。
  final String device;
  final String browser;

  /// 地区（无可信来源时为空串，绝不编造）。
  final String region;
  final DateTime? firstSeenAt;
  final DateTime? lastSeenAt;
  final DateTime? pageEnteredAt;

  /// 本页停留秒。
  final int staySeconds;

  /// 本次访问总秒。
  final int totalSeconds;
  final bool hasConversation;
  final int? conversationId;
  final VisitorInvite? pendingInvite;
  final VisitorInvite? lastInvite;

  const VisitorSession({
    this.visitorId = '',
    this.name = '',
    this.currentUrl = '',
    this.currentTitle = '',
    this.referrerDomain = '',
    this.sourceType = '',
    this.device = 'desktop',
    this.browser = '',
    this.region = '',
    this.firstSeenAt,
    this.lastSeenAt,
    this.pageEnteredAt,
    this.staySeconds = 0,
    this.totalSeconds = 0,
    this.hasConversation = false,
    this.conversationId,
    this.pendingInvite,
    this.lastInvite,
  });

  factory VisitorSession.fromJson(Map<String, dynamic> json) {
    VisitorInvite? pending;
    final p = json['pendingInvite'];
    if (p is Map) {
      pending = VisitorInvite.fromJson(Map<String, dynamic>.from(p));
    }
    VisitorInvite? last;
    final l = json['lastInvite'];
    if (l is Map) {
      last = VisitorInvite.fromJson(Map<String, dynamic>.from(l));
    }
    return VisitorSession(
      visitorId: asString(json['visitorId']),
      name: asString(json['name']),
      currentUrl: asString(json['currentUrl']),
      currentTitle: asString(json['currentTitle']),
      referrerDomain: asString(json['referrerDomain']),
      sourceType: asString(json['sourceType']),
      device: asString(json['device'], 'desktop'),
      browser: asString(json['browser']),
      region: asString(json['region']),
      firstSeenAt: asDateTime(json['firstSeenAt']),
      lastSeenAt: asDateTime(json['lastSeenAt']),
      pageEnteredAt: asDateTime(json['pageEnteredAt']),
      staySeconds: asInt(json['staySeconds']),
      totalSeconds: asInt(json['totalSeconds']),
      hasConversation: asBool(json['hasConversation']),
      conversationId: asNullableInt(json['conversationId']),
      pendingInvite: pending,
      lastInvite: last,
    );
  }

  Map<String, dynamic> toJson() => {
    'visitorId': visitorId,
    'name': name,
    'currentUrl': currentUrl,
    'currentTitle': currentTitle,
    'referrerDomain': referrerDomain,
    'sourceType': sourceType,
    'device': device,
    'browser': browser,
    'region': region,
    'firstSeenAt': dateTimeToJson(firstSeenAt),
    'lastSeenAt': dateTimeToJson(lastSeenAt),
    'pageEnteredAt': dateTimeToJson(pageEnteredAt),
    'staySeconds': staySeconds,
    'totalSeconds': totalSeconds,
    'hasConversation': hasConversation,
    'conversationId': conversationId,
    'pendingInvite': pendingInvite?.toJson(),
    'lastInvite': lastInvite?.toJson(),
  };
}

/// 访客历史访问事件（getVisitorHistory 返回的 events 项）。
class VisitorHistoryEvent {
  final int id;
  final String type;
  final String detail;
  final DateTime? createdAt;

  const VisitorHistoryEvent({
    required this.id,
    this.type = '',
    this.detail = '',
    this.createdAt,
  });

  factory VisitorHistoryEvent.fromJson(Map<String, dynamic> json) {
    return VisitorHistoryEvent(
      id: asInt(json['id']),
      type: asString(json['type']),
      detail: asString(json['detail']),
      createdAt: asDateTime(json['createdAt']),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'type': type,
    'detail': detail,
    'createdAt': dateTimeToJson(createdAt),
  };
}

/// 访客历史访问记录（getVisitorHistory 返回）。
class VisitorHistory {
  final String visitorId;
  final String name;
  final DateTime? firstSeenAt;
  final DateTime? lastSeenAt;
  final int visitCount;
  final bool online;
  final List<VisitorHistoryEvent> events;

  const VisitorHistory({
    this.visitorId = '',
    this.name = '',
    this.firstSeenAt,
    this.lastSeenAt,
    this.visitCount = 0,
    this.online = false,
    this.events = const [],
  });

  factory VisitorHistory.fromJson(Map<String, dynamic> json) {
    final v = asMap(json['visitor']);
    return VisitorHistory(
      visitorId: asString(v['visitorId']),
      name: asString(v['name']),
      firstSeenAt: asDateTime(v['firstSeenAt']),
      lastSeenAt: asDateTime(v['lastSeenAt']),
      visitCount: asInt(v['visitCount']),
      online: asBool(v['online']),
      events: asMapList(
        json['events'],
      ).map((m) => VisitorHistoryEvent.fromJson(m)).toList(),
    );
  }
}
