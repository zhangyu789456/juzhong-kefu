/// 管理/合规台账模型（客户端 v0.13.0）：访客隐私同意台账
/// （服务端 v4.8.7）、开放 API 调用审计台账（v4.8.8）、
/// 数据保全锁定（v4.8.9）、访客个人数据副本导出台账
/// （v4.9.0）、事件通知通道与投递失败重试（v4.5.8/v4.9.8）。
///
/// 权限口径逐项核对服务端 v4.9.8：五组台账/通道维护均
/// 仅管理员（requireAuth admin:true），普通客服只在会话
/// 行/资料区见已保全标记与保全时刻（原因/保全人服务端
/// 对普通客服清空）、隐私同意版本与数据副本导出次数；
/// 访客侧写入口（exportMyData 本人导出）客服客户端不
/// 封装，只展示下发字段，管理员不能代导。
library;

import 'json_helpers.dart';

/// 台账 CSV 导出结果（四组台账同形：csv/filename/count/
/// truncated，上限 5000 条，超出 truncated 明示）。
class LedgerCsvExport {
  final String csv;
  final String filename;
  final int count;
  final bool truncated;

  const LedgerCsvExport({
    this.csv = '',
    this.filename = '',
    this.count = 0,
    this.truncated = false,
  });

  factory LedgerCsvExport.fromJson(Map<String, dynamic> json) =>
      LedgerCsvExport(
        csv: asString(json['csv']),
        filename: asString(json['filename']),
        count: asInt(json['count']),
        truncated: asBool(json['truncated']),
      );
}

/// 会话行下发的最近隐私同意（v4.8.7）：null=未留痕
/// （同意门关闭时建的会话/存量/演示），不冒充已同意。
class ConversationPrivacyConsent {
  final String version;
  final String agreedAt;
  final String source; // visitor_start / invite_accept

  const ConversationPrivacyConsent({
    this.version = '',
    this.agreedAt = '',
    this.source = '',
  });

  String get sourceLabel => source == 'invite_accept' ? '接受主动邀请' : '访客建会话';

  static ConversationPrivacyConsent? fromJson(dynamic v) {
    if (v is! Map) return null;
    final m = Map<String, dynamic>.from(v);
    return ConversationPrivacyConsent(
      version: asString(m['version']),
      agreedAt: asString(m['agreedAt']),
      source: asString(m['source']),
    );
  }

  Map<String, dynamic> toJson() => {
    'version': version,
    'agreedAt': agreedAt,
    'source': source,
  };
}

/// 会话行下发的数据保全锁定（v4.8.9）：null=未保全。
/// 普通客服只见 heldAt，heldBy/reason 服务端清空；
/// 访客模式恒 null。
class ConversationLegalHold {
  final String heldAt;
  final String heldBy;
  final String reason;

  const ConversationLegalHold({
    this.heldAt = '',
    this.heldBy = '',
    this.reason = '',
  });

  static ConversationLegalHold? fromJson(dynamic v) {
    if (v is! Map) return null;
    final m = Map<String, dynamic>.from(v);
    return ConversationLegalHold(
      heldAt: asString(m['heldAt']),
      heldBy: asString(m['heldBy']),
      reason: asString(m['reason']),
    );
  }

  Map<String, dynamic> toJson() => {
    'heldAt': heldAt,
    'heldBy': heldBy,
    'reason': reason,
  };
}

/// 会话行下发的个人数据副本导出状态（v4.9.0）：
/// null=从未导出；副本内容不随会话行下发。
class ConversationDataExport {
  final int count;
  final String lastAt;

  const ConversationDataExport({this.count = 0, this.lastAt = ''});

  static ConversationDataExport? fromJson(dynamic v) {
    if (v is! Map) return null;
    final m = Map<String, dynamic>.from(v);
    return ConversationDataExport(
      count: asInt(m['count']),
      lastAt: asString(m['lastAt']),
    );
  }

  Map<String, dynamic> toJson() => {'count': count, 'lastAt': lastAt};
}

/// 隐私同意台账一行（listVisitorConsents，仅管理员；
/// 联系方式服务端已脱敏，说明快照随行）。
class VisitorConsent {
  final int id;
  final int conversationId;
  final String visitorName;
  final String contact;
  final String policyVersion;
  final String policyText;
  final String policyUrl;
  final String locale;
  final String channel;
  final String source;
  final String createdAt;

  const VisitorConsent({
    this.id = 0,
    this.conversationId = 0,
    this.visitorName = '',
    this.contact = '',
    this.policyVersion = '',
    this.policyText = '',
    this.policyUrl = '',
    this.locale = '',
    this.channel = '',
    this.source = '',
    this.createdAt = '',
  });

  String get sourceLabel => source == 'invite_accept' ? '接受主动邀请' : '访客建会话';

  factory VisitorConsent.fromJson(Map<String, dynamic> json) => VisitorConsent(
    id: asInt(json['id']),
    conversationId: asInt(json['conversationId']),
    visitorName: asString(json['visitorName']),
    contact: asString(json['contact']),
    policyVersion: asString(json['policyVersion']),
    policyText: asString(json['policyText']),
    policyUrl: asString(json['policyUrl']),
    locale: asString(json['locale']),
    channel: asString(json['channel']),
    source: asString(json['source']),
    createdAt: asString(json['createdAt']),
  );
}

class VisitorConsentListResult {
  final int total;
  final bool truncated;
  final int limit;
  final List<VisitorConsent> items;

  const VisitorConsentListResult({
    this.total = 0,
    this.truncated = false,
    this.limit = 100,
    this.items = const [],
  });

  factory VisitorConsentListResult.fromJson(Map<String, dynamic> json) =>
      VisitorConsentListResult(
        total: asInt(json['total']),
        truncated: asBool(json['truncated']),
        limit: asInt(json['limit'], 100),
        items: asMapList(
          json['items'],
        ).map((m) => VisitorConsent.fromJson(m)).toList(),
      );
}

/// 开放 API 密钥（listApiKeys，仅管理员；明文/哈希永不
/// 回读，usage* 为 v4.8.8 台账聚合，认保留窗口）。
class ApiKeyInfo {
  final int id;
  final String name;
  final String keyPrefix;
  final List<String> scopes;
  final String createdBy;
  final String? expiresAt;
  final String? lastUsedAt;
  final String? revokedAt;
  final String createdAt;
  final String status; // active / expired / revoked
  final int usageTotal;
  final int usageDenied;
  final String? lastUsageAt;

  const ApiKeyInfo({
    this.id = 0,
    this.name = '',
    this.keyPrefix = '',
    this.scopes = const [],
    this.createdBy = '',
    this.expiresAt,
    this.lastUsedAt,
    this.revokedAt,
    this.createdAt = '',
    this.status = 'active',
    this.usageTotal = 0,
    this.usageDenied = 0,
    this.lastUsageAt,
  });

  String get statusLabel => switch (status) {
    'revoked' => '已吊销',
    'expired' => '已过期',
    _ => '有效',
  };

  factory ApiKeyInfo.fromJson(Map<String, dynamic> json) => ApiKeyInfo(
    id: asInt(json['id']),
    name: asString(json['name']),
    keyPrefix: asString(json['keyPrefix']),
    scopes: asStringList(json['scopes']),
    createdBy: asString(json['createdBy']),
    expiresAt: asNullableString(json['expiresAt']),
    lastUsedAt: asNullableString(json['lastUsedAt']),
    revokedAt: asNullableString(json['revokedAt']),
    createdAt: asString(json['createdAt']),
    status: asString(json['status'], 'active'),
    usageTotal: asInt(json['usageTotal']),
    usageDenied: asInt(json['usageDenied']),
    lastUsageAt: asNullableString(json['lastUsageAt']),
  );
}

/// 开放 API 调用审计一行（listApiKeyUsage，仅管理员）。
/// outcome 九类：success/invalid_key/revoked/expired/
/// scope_denied/rate_limited/bad_request/not_found/
/// method_not_allowed；被拒只认中间五类（服务端汇总）。
class ApiKeyUsageItem {
  final int id;
  final int? apiKeyId;
  final String keyName;
  final String keyPrefix;
  final String endpoint;
  final String scope;
  final int statusCode;
  final String outcome;
  final String outcomeLabel;
  final int? itemCount;
  final String ip;
  final String userAgent;
  final String createdAt;

  const ApiKeyUsageItem({
    this.id = 0,
    this.apiKeyId,
    this.keyName = '',
    this.keyPrefix = '',
    this.endpoint = '',
    this.scope = '',
    this.statusCode = 0,
    this.outcome = '',
    this.outcomeLabel = '',
    this.itemCount,
    this.ip = '',
    this.userAgent = '',
    this.createdAt = '',
  });

  bool get isDenied => const {
    'invalid_key',
    'revoked',
    'expired',
    'scope_denied',
    'rate_limited',
  }.contains(outcome);

  factory ApiKeyUsageItem.fromJson(Map<String, dynamic> json) =>
      ApiKeyUsageItem(
        id: asInt(json['id']),
        apiKeyId: json['apiKeyId'] == null ? null : asInt(json['apiKeyId']),
        keyName: asString(json['keyName']),
        keyPrefix: asString(json['keyPrefix']),
        endpoint: asString(json['endpoint']),
        scope: asString(json['scope']),
        statusCode: asInt(json['statusCode']),
        outcome: asString(json['outcome']),
        outcomeLabel: asString(json['outcomeLabel']),
        itemCount: json['itemCount'] == null ? null : asInt(json['itemCount']),
        ip: asString(json['ip']),
        userAgent: asString(json['userAgent']),
        createdAt: asString(json['createdAt']),
      );
}

class ApiKeyUsageResult {
  final int total;
  final int limit;
  final int offset;
  final bool truncated;

  /// 汇总认密钥+搜索筛选，不认结果筛选（服务端口径）。
  final int summaryTotal;
  final int summarySuccess;
  final int summaryDenied;
  final int summaryLast24h;
  final List<ApiKeyUsageItem> items;

  const ApiKeyUsageResult({
    this.total = 0,
    this.limit = 100,
    this.offset = 0,
    this.truncated = false,
    this.summaryTotal = 0,
    this.summarySuccess = 0,
    this.summaryDenied = 0,
    this.summaryLast24h = 0,
    this.items = const [],
  });

  factory ApiKeyUsageResult.fromJson(Map<String, dynamic> json) {
    final s = json['summary'] is Map
        ? Map<String, dynamic>.from(json['summary'] as Map)
        : const <String, dynamic>{};
    return ApiKeyUsageResult(
      total: asInt(json['total']),
      limit: asInt(json['limit'], 100),
      offset: asInt(json['offset']),
      truncated: asBool(json['truncated']),
      summaryTotal: asInt(s['total']),
      summarySuccess: asInt(s['success']),
      summaryDenied: asInt(s['denied']),
      summaryLast24h: asInt(s['last24h']),
      items: asMapList(
        json['items'],
      ).map((m) => ApiKeyUsageItem.fromJson(m)).toList(),
    );
  }
}

/// 数据保全台账一行（listLegalHolds，仅管理员；
/// 联系方式脱敏，保全中按保全时刻升序）。
class LegalHoldItem {
  final int id;
  final int conversationId;
  final String visitorName;
  final String contact;
  final String channel;
  final String conversationStatus;
  final String assignee;
  final String status; // active / released
  final String reason;
  final String heldBy;
  final String heldAt;
  final String releasedBy;
  final String? releasedAt;
  final String releaseReason;

  const LegalHoldItem({
    this.id = 0,
    this.conversationId = 0,
    this.visitorName = '',
    this.contact = '',
    this.channel = '',
    this.conversationStatus = '',
    this.assignee = '',
    this.status = 'active',
    this.reason = '',
    this.heldBy = '',
    this.heldAt = '',
    this.releasedBy = '',
    this.releasedAt,
    this.releaseReason = '',
  });

  bool get isActive => status == 'active';

  factory LegalHoldItem.fromJson(Map<String, dynamic> json) => LegalHoldItem(
    id: asInt(json['id']),
    conversationId: asInt(json['conversationId']),
    visitorName: asString(json['visitorName']),
    contact: asString(json['contact']),
    channel: asString(json['channel']),
    conversationStatus: asString(json['conversationStatus']),
    assignee: asString(json['assignee']),
    status: asString(json['status'], 'active'),
    reason: asString(json['reason']),
    heldBy: asString(json['heldBy']),
    heldAt: asString(json['heldAt']),
    releasedBy: asString(json['releasedBy']),
    releasedAt: asNullableString(json['releasedAt']),
    releaseReason: asString(json['releaseReason']),
  );
}

class LegalHoldListResult {
  final int total;
  final bool truncated;
  final int limit;
  final int activeCount;
  final int releasedCount;
  final int grandTotal;
  final List<LegalHoldItem> items;

  const LegalHoldListResult({
    this.total = 0,
    this.truncated = false,
    this.limit = 100,
    this.activeCount = 0,
    this.releasedCount = 0,
    this.grandTotal = 0,
    this.items = const [],
  });

  factory LegalHoldListResult.fromJson(Map<String, dynamic> json) =>
      LegalHoldListResult(
        total: asInt(json['total']),
        truncated: asBool(json['truncated']),
        limit: asInt(json['limit'], 100),
        activeCount: asInt(json['activeCount']),
        releasedCount: asInt(json['releasedCount']),
        grandTotal: asInt(json['grandTotal']),
        items: asMapList(
          json['items'],
        ).map((m) => LegalHoldItem.fromJson(m)).toList(),
      );
}

/// 个人数据副本导出台账一行（listVisitorDataExports，
/// 仅管理员；访客本人导出留痕，客服不能代导）。
class VisitorDataExportItem {
  final int id;
  final int conversationId;
  final String visitorName;
  final String contact;
  final String memberId;
  final int messageCount;
  final int ticketCount;
  final int consentCount;
  final int callbackCount;
  final bool truncated;
  final String createdAt;

  const VisitorDataExportItem({
    this.id = 0,
    this.conversationId = 0,
    this.visitorName = '',
    this.contact = '',
    this.memberId = '',
    this.messageCount = 0,
    this.ticketCount = 0,
    this.consentCount = 0,
    this.callbackCount = 0,
    this.truncated = false,
    this.createdAt = '',
  });

  factory VisitorDataExportItem.fromJson(Map<String, dynamic> json) =>
      VisitorDataExportItem(
        id: asInt(json['id']),
        conversationId: asInt(json['conversationId']),
        visitorName: asString(json['visitorName']),
        contact: asString(json['contact']),
        memberId: asString(json['memberId']),
        messageCount: asInt(json['messageCount']),
        ticketCount: asInt(json['ticketCount']),
        consentCount: asInt(json['consentCount']),
        callbackCount: asInt(json['callbackCount']),
        truncated: asBool(json['truncated']),
        createdAt: asString(json['createdAt']),
      );
}

class VisitorDataExportListResult {
  final int total;
  final bool truncated;
  final int limit;
  final List<VisitorDataExportItem> items;

  const VisitorDataExportListResult({
    this.total = 0,
    this.truncated = false,
    this.limit = 100,
    this.items = const [],
  });

  factory VisitorDataExportListResult.fromJson(Map<String, dynamic> json) =>
      VisitorDataExportListResult(
        total: asInt(json['total']),
        truncated: asBool(json['truncated']),
        limit: asInt(json['limit'], 100),
        items: asMapList(
          json['items'],
        ).map((m) => VisitorDataExportItem.fromJson(m)).toList(),
      );
}

/// 事件通知通道（listEventWebhooks，仅管理员；地址只回
/// 脱敏主机名、签名密钥永不回读）。
class EventWebhookChannel {
  final int id;
  final String name;
  final String platform; // generic/dingtalk/wecom/feishu
  final String urlMasked;
  final bool hasSecret;
  final List<String> events;
  final bool enabled;
  final String createdBy;
  final bool? lastOk;
  final int? lastHttpStatus;
  final String lastMessage;
  final String? lastSentAt;
  final String createdAt;
  final String updatedAt;

  const EventWebhookChannel({
    this.id = 0,
    this.name = '',
    this.platform = 'generic',
    this.urlMasked = '',
    this.hasSecret = false,
    this.events = const [],
    this.enabled = true,
    this.createdBy = '',
    this.lastOk,
    this.lastHttpStatus,
    this.lastMessage = '',
    this.lastSentAt,
    this.createdAt = '',
    this.updatedAt = '',
  });

  String get platformLabel => switch (platform) {
    'dingtalk' => '钉钉',
    'wecom' => '企业微信',
    'feishu' => '飞书',
    _ => '通用 Webhook',
  };

  factory EventWebhookChannel.fromJson(Map<String, dynamic> json) =>
      EventWebhookChannel(
        id: asInt(json['id']),
        name: asString(json['name']),
        platform: asString(json['platform'], 'generic'),
        urlMasked: asString(json['urlMasked']),
        hasSecret: asBool(json['hasSecret']),
        events: asStringList(json['events']),
        enabled: asBool(json['enabled'], true),
        createdBy: asString(json['createdBy']),
        lastOk: json['lastOk'] == null ? null : asBool(json['lastOk']),
        lastHttpStatus: json['lastHttpStatus'] == null
            ? null
            : asInt(json['lastHttpStatus']),
        lastMessage: asString(json['lastMessage']),
        lastSentAt: asNullableString(json['lastSentAt']),
        createdAt: asString(json['createdAt']),
        updatedAt: asString(json['updatedAt']),
      );
}

/// 事件通知投递记录（v4.9.8 带尝试次数/重试状态）。
/// status：delivered 已送达 / pending_retry 待自动重试 /
/// exhausted 次数用尽 / failed 失败无重试（测试失败、
/// 已放弃、存量无正文）。
class EventWebhookDelivery {
  final int id;
  final int webhookId;
  final String event;
  final bool ok;
  final int httpStatus;
  final String message;
  final int attempts;
  final String status;
  final String? nextRetryAt;
  final String? lastAttemptAt;
  final String refType;
  final int refId;
  final String createdAt;

  const EventWebhookDelivery({
    this.id = 0,
    this.webhookId = 0,
    this.event = '',
    this.ok = false,
    this.httpStatus = 0,
    this.message = '',
    this.attempts = 0,
    this.status = 'failed',
    this.nextRetryAt,
    this.lastAttemptAt,
    this.refType = '',
    this.refId = 0,
    this.createdAt = '',
  });

  bool get canRetry => status == 'pending_retry' || status == 'exhausted';

  String get statusLabel => switch (status) {
    'delivered' => '已送达',
    'pending_retry' => '待自动重试',
    'exhausted' => '重试次数用尽',
    _ => '投递失败',
  };

  String get eventLabel => switch (event) {
    'new_conversation' => '新访客咨询',
    'ticket_created' => '新工单',
    'callback_requested' => '预约回访',
    'low_rating' => '低分评价',
    'test' => '测试消息',
    _ => event,
  };

  factory EventWebhookDelivery.fromJson(Map<String, dynamic> json) =>
      EventWebhookDelivery(
        id: asInt(json['id']),
        webhookId: asInt(json['webhookId']),
        event: asString(json['event']),
        ok: asBool(json['ok']),
        httpStatus: asInt(json['httpStatus']),
        message: asString(json['message']),
        attempts: asInt(json['attempts']),
        status: asString(json['status'], 'failed'),
        nextRetryAt: asNullableString(json['nextRetryAt']),
        lastAttemptAt: asNullableString(json['lastAttemptAt']),
        refType: asString(json['refType']),
        refId: asInt(json['refId']),
        createdAt: asString(json['createdAt']),
      );
}

class EventWebhookListResult {
  final List<EventWebhookChannel> items;
  final int total;
  final int limit;
  final int retryPending;
  final int retryExhausted;
  final List<EventWebhookDelivery> deliveries;

  const EventWebhookListResult({
    this.items = const [],
    this.total = 0,
    this.limit = 20,
    this.retryPending = 0,
    this.retryExhausted = 0,
    this.deliveries = const [],
  });

  factory EventWebhookListResult.fromJson(Map<String, dynamic> json) =>
      EventWebhookListResult(
        items: asMapList(
          json['items'],
        ).map((m) => EventWebhookChannel.fromJson(m)).toList(),
        total: asInt(json['total']),
        limit: asInt(json['limit'], 20),
        retryPending: asInt(json['retryPending']),
        retryExhausted: asInt(json['retryExhausted']),
        deliveries: asMapList(
          json['deliveries'],
        ).map((m) => EventWebhookDelivery.fromJson(m)).toList(),
      );
}
