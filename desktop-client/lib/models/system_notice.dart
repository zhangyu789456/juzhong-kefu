/// 系统通知模型（服务端 v2.8.5 发布/派生 + v4.8.3 已读回执与催读）。
library;

import 'json_helpers.dart';

/// 系统通知（listSystemNotices 返回项）。
class SystemNotice {
  final int id;

  /// manual 人工发布 / derived 状态派生（授权/AI 额度等，
  /// 不做回执不催读）。
  final String kind;

  /// info / warn / critical。
  final String severity;
  final String title;
  final String body;

  /// all 全体客服 / admin 仅管理员。
  final String audience;
  final String createdBy;

  /// 本人是否已读（服务端按人记，跨设备生效）。
  final bool isRead;
  final DateTime? createdAt;
  final DateTime? expiresAt;

  const SystemNotice({
    required this.id,
    this.kind = 'manual',
    this.severity = 'info',
    this.title = '',
    this.body = '',
    this.audience = 'all',
    this.createdBy = '',
    this.isRead = false,
    this.createdAt,
    this.expiresAt,
  });

  bool get isManual => kind == 'manual';

  factory SystemNotice.fromJson(Map<String, dynamic> json) {
    return SystemNotice(
      id: asInt(json['id']),
      kind: asString(json['kind'], 'manual'),
      severity: asString(json['severity'], 'info'),
      title: asString(json['title']),
      body: asString(json['body']),
      audience: asString(json['audience'], 'all'),
      createdBy: asString(json['createdBy']),
      isRead: asBool(json['isRead']),
      createdAt: asDateTime(json['createdAt']),
      expiresAt: asDateTime(json['expiresAt']),
    );
  }
}

/// 系统通知清单（listSystemNotices 返回）。
class SystemNoticeListResult {
  final List<SystemNotice> items;
  final int unreadCount;
  final int total;
  final bool truncated;

  const SystemNoticeListResult({
    this.items = const [],
    this.unreadCount = 0,
    this.total = 0,
    this.truncated = false,
  });

  factory SystemNoticeListResult.fromJson(Map<String, dynamic> json) {
    return SystemNoticeListResult(
      items: asMapList(
        json['items'],
      ).map((m) => SystemNotice.fromJson(m)).toList(),
      unreadCount: asInt(json['unreadCount']),
      total: asInt(json['total']),
      truncated: asBool(json['truncated']),
    );
  }
}

/// 回执名单成员（已读带已读时刻，未读无时刻）。
class SystemNoticePerson {
  final String name;

  /// admin / agent。
  final String role;
  final DateTime? readAt;

  const SystemNoticePerson({this.name = '', this.role = 'agent', this.readAt});

  factory SystemNoticePerson.fromJson(Map<String, dynamic> json) {
    return SystemNoticePerson(
      name: asString(json['name']),
      role: asString(json['role'], 'agent'),
      readAt: asDateTime(json['readAt']),
    );
  }
}

/// 已读回执（getSystemNoticeReceipts 返回，仅管理员）。
///
/// 应读认当前启用成员（全体/仅管理员按受众，发布人本人不计入），
/// 已读认本人标记已读记录；已下线/已过期人工通知仍可查历史回执，
/// 派生通知服务端拒绝。已读不等于已理解或已执行。
class SystemNoticeReceipts {
  final int id;
  final String title;
  final String audience;
  final String createdBy;
  final DateTime? createdAt;
  final DateTime? expiresAt;
  final bool isActive;
  final int eligibleCount;
  final int readCount;
  final int unreadCount;

  /// 已读率百分比（一位小数），应读为 0 时为 null 不拿 0 冒充。
  final double? readRate;
  final List<SystemNoticePerson> readers;
  final List<SystemNoticePerson> unread;
  final int remindCount;
  final DateTime? lastRemindedAt;

  /// 催读冷却结束时刻（4 小时冷却），不在冷却为 null。
  final DateTime? remindCooldownUntil;

  const SystemNoticeReceipts({
    required this.id,
    this.title = '',
    this.audience = 'all',
    this.createdBy = '',
    this.createdAt,
    this.expiresAt,
    this.isActive = true,
    this.eligibleCount = 0,
    this.readCount = 0,
    this.unreadCount = 0,
    this.readRate,
    this.readers = const [],
    this.unread = const [],
    this.remindCount = 0,
    this.lastRemindedAt,
    this.remindCooldownUntil,
  });

  bool get inRemindCooldown =>
      remindCooldownUntil != null &&
      remindCooldownUntil!.isAfter(DateTime.now());

  factory SystemNoticeReceipts.fromJson(Map<String, dynamic> json) {
    final rate = json['readRate'];
    return SystemNoticeReceipts(
      id: asInt(json['id']),
      title: asString(json['title']),
      audience: asString(json['audience'], 'all'),
      createdBy: asString(json['createdBy']),
      createdAt: asDateTime(json['createdAt']),
      expiresAt: asDateTime(json['expiresAt']),
      isActive: asBool(json['isActive'], true),
      eligibleCount: asInt(json['eligibleCount']),
      readCount: asInt(json['readCount']),
      unreadCount: asInt(json['unreadCount']),
      readRate: rate is num ? rate.toDouble() : null,
      readers: asMapList(
        json['readers'],
      ).map((m) => SystemNoticePerson.fromJson(m)).toList(),
      unread: asMapList(
        json['unread'],
      ).map((m) => SystemNoticePerson.fromJson(m)).toList(),
      remindCount: asInt(json['remindCount']),
      lastRemindedAt: asDateTime(json['lastRemindedAt']),
      remindCooldownUntil: asDateTime(json['remindCooldownUntil']),
    );
  }
}

/// 催读结果（remindSystemNoticeUnread 返回）。
class RemindSystemNoticeResult {
  final bool ok;

  /// 本次催读人数（当前未读启用成员数）。
  final int remindedCount;

  /// 累计催读次数。
  final int remindCount;
  final DateTime? lastRemindedAt;
  final DateTime? remindCooldownUntil;

  const RemindSystemNoticeResult({
    this.ok = false,
    this.remindedCount = 0,
    this.remindCount = 0,
    this.lastRemindedAt,
    this.remindCooldownUntil,
  });

  factory RemindSystemNoticeResult.fromJson(Map<String, dynamic> json) {
    return RemindSystemNoticeResult(
      ok: asBool(json['ok']),
      remindedCount: asInt(json['remindedCount']),
      remindCount: asInt(json['remindCount']),
      lastRemindedAt: asDateTime(json['lastRemindedAt']),
      remindCooldownUntil: asDateTime(json['remindCooldownUntil']),
    );
  }
}

/// 历史敏感号码补打结果（maskHistoricalPii 返回，只回计数不回原文）。
class MaskHistoricalPiiResult {
  final bool ok;

  /// 本轮扫描行数（单轮上限 50000）。
  final int scanned;

  /// 被打码行数。
  final int maskedRows;
  final int idCards;
  final int bankCards;

  /// 超上限截断：还有存量未扫，需再执行继续。
  final bool truncated;

  const MaskHistoricalPiiResult({
    this.ok = false,
    this.scanned = 0,
    this.maskedRows = 0,
    this.idCards = 0,
    this.bankCards = 0,
    this.truncated = false,
  });

  factory MaskHistoricalPiiResult.fromJson(Map<String, dynamic> json) {
    return MaskHistoricalPiiResult(
      ok: asBool(json['ok']),
      scanned: asInt(json['scanned']),
      maskedRows: asInt(json['maskedRows']),
      idCards: asInt(json['idCards']),
      bankCards: asInt(json['bankCards']),
      truncated: asBool(json['truncated']),
    );
  }
}
