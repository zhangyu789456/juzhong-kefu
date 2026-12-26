/// 其他杂项结果模型：登录响应、宏、通知、占用总览、版本更新、
/// 演示数据、质检报表、AI 建议等（API.md §3 各节返回对象）。
library;

import 'account.dart';
import 'call.dart';
import 'chat_transfer.dart';
import 'json_helpers.dart';
import 'transaction.dart';
import 'visitor.dart';

/// 登录响应（login / loginWithCode / quickLogin 共用 loginResponse）。
class LoginResult {
  final bool ok;

  /// 会话令牌；失败时为 ""。明文只在登录响应里给一次。
  final String sessionToken;
  final Account? user;
  final String message;

  /// 坐席满时普通客服 ok:false + seatFull:true，管理员仍可登录。
  final bool seatFull;

  /// 账号开启双重认证时第一步返回 true，须凭 twoFactorChallenge
  /// + 验证器 6 位码/恢复码调 verifyTwoFactorLogin 完成登录。
  final bool needsTwoFactor;
  final String twoFactorChallenge;

  const LoginResult({
    this.ok = false,
    this.sessionToken = '',
    this.user,
    this.message = '',
    this.seatFull = false,
    this.needsTwoFactor = false,
    this.twoFactorChallenge = '',
  });

  factory LoginResult.fromJson(Map<String, dynamic> json) {
    Account? user;
    final u = json['user'];
    if (u is Map) {
      user = Account.fromJson(Map<String, dynamic>.from(u));
    }
    return LoginResult(
      ok: asBool(json['ok']),
      sessionToken: asString(json['sessionToken']),
      user: user,
      message: asString(json['message']),
      seatFull: asBool(json['seatFull']),
      needsTwoFactor: asBool(json['needsTwoFactor']),
      twoFactorChallenge: asString(json['twoFactorChallenge']),
    );
  }
}

/// 登录页状态（authStatus 返回）。
class AuthStatus {
  final String brandName;

  /// 默认密码是否未改（默认管理员 admin/admin123456 仍有效时为 true）。
  final bool defaultPasswordActive;
  final bool smsConfigured;
  final bool emailConfigured;
  final bool wechatConfigured;
  final String wechatAppId;
  final String wechatRedirectUri;
  final bool quickLoginWechatEnabled;
  final bool quickLoginQqEnabled;
  final bool qqConfigured;
  final String qqAppId;
  final String qqRedirectUri;

  const AuthStatus({
    this.brandName = '聚众客服',
    this.defaultPasswordActive = false,
    this.smsConfigured = false,
    this.emailConfigured = false,
    this.wechatConfigured = false,
    this.wechatAppId = '',
    this.wechatRedirectUri = '',
    this.quickLoginWechatEnabled = true,
    this.quickLoginQqEnabled = true,
    this.qqConfigured = false,
    this.qqAppId = '',
    this.qqRedirectUri = '',
  });

  factory AuthStatus.fromJson(Map<String, dynamic> json) {
    return AuthStatus(
      brandName: asString(json['brandName'], '聚众客服'),
      defaultPasswordActive: asBool(json['defaultPasswordActive']),
      smsConfigured: asBool(json['smsConfigured']),
      emailConfigured: asBool(json['emailConfigured']),
      wechatConfigured: asBool(json['wechatConfigured']),
      wechatAppId: asString(json['wechatAppId']),
      wechatRedirectUri: asString(json['wechatRedirectUri']),
      quickLoginWechatEnabled: asBool(json['quickLoginWechatEnabled'], true),
      quickLoginQqEnabled: asBool(json['quickLoginQqEnabled'], true),
      qqConfigured: asBool(json['qqConfigured']),
      qqAppId: asString(json['qqAppId']),
      qqRedirectUri: asString(json['qqRedirectUri']),
    );
  }
}

/// 通用的 {ok, message} 结果（验证码发送、密码找回、双重认证等）。
class OkMessageResult {
  final bool ok;
  final String message;

  const OkMessageResult({this.ok = false, this.message = ''});

  factory OkMessageResult.fromJson(Map<String, dynamic> json) {
    return OkMessageResult(
      ok: asBool(json['ok']),
      message: asString(json['message']),
    );
  }
}

/// 仅 {ok} 的结果。
class OkResult {
  final bool ok;

  const OkResult({this.ok = false});

  factory OkResult.fromJson(Map<String, dynamic> json) {
    return OkResult(ok: asBool(json['ok']));
  }
}

/// 验证码发送结果（sendVerificationCode 返回）。
/// 未配置短信/邮箱服务时 ok:false、不假装发送成功（API.md 缺口 G14）。
class VerificationCodeResult {
  final bool ok;
  final bool configured;
  final String message;

  const VerificationCodeResult({
    this.ok = false,
    this.configured = false,
    this.message = '',
  });

  factory VerificationCodeResult.fromJson(Map<String, dynamic> json) {
    return VerificationCodeResult(
      ok: asBool(json['ok']),
      configured: asBool(json['configured']),
      message: asString(json['message']),
    );
  }
}

/// 宏（listMacros 返回项）。
/// addTags 为逗号分隔标签；assignee / setStatus 为空串表示不改。
class Macro {
  final int id;
  final String name;
  final String replyBody;
  final String addTags;
  final String assignee;

  /// 改状态目标："" / bot / waiting / active / closed / snoozed。
  final String setStatus;
  final DateTime? createdAt;

  const Macro({
    required this.id,
    this.name = '',
    this.replyBody = '',
    this.addTags = '',
    this.assignee = '',
    this.setStatus = '',
    this.createdAt,
  });

  factory Macro.fromJson(Map<String, dynamic> json) {
    return Macro(
      id: asInt(json['id']),
      name: asString(json['name']),
      replyBody: asString(json['replyBody']),
      addTags: asString(json['addTags']),
      assignee: asString(json['assignee']),
      setStatus: asString(json['setStatus']),
      createdAt: asDateTime(json['createdAt']),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'name': name,
    'replyBody': replyBody,
    'addTags': addTags,
    'assignee': assignee,
    'setStatus': setStatus,
    'createdAt': dateTimeToJson(createdAt),
  };
}

/// 宏执行结果（executeMacro 返回）。
class MacroExecuteResult {
  final bool ok;
  final String summary;

  /// 已应用的步骤描述。
  final List<String> applied;

  const MacroExecuteResult({
    this.ok = false,
    this.summary = '',
    this.applied = const [],
  });

  factory MacroExecuteResult.fromJson(Map<String, dynamic> json) {
    return MacroExecuteResult(
      ok: asBool(json['ok']),
      summary: asString(json['summary']),
      applied: asStringList(json['applied']),
    );
  }
}

/// 系统通知（listNotifications 返回项，只返回未读通知；
/// 已读即从列表消失，durable 记录在会话事件里）。
class AppNotification {
  final int id;
  final String agentName;
  final int? conversationId;

  /// 类型：takeover 抢接 / released 占用释放。
  final String type;
  final String title;
  final String body;
  final bool isRead;
  final DateTime? createdAt;

  const AppNotification({
    required this.id,
    this.agentName = '',
    this.conversationId,
    this.type = '',
    this.title = '',
    this.body = '',
    this.isRead = false,
    this.createdAt,
  });

  factory AppNotification.fromJson(Map<String, dynamic> json) {
    return AppNotification(
      id: asInt(json['id']),
      agentName: asString(json['agentName']),
      conversationId: asNullableInt(json['conversationId']),
      type: asString(json['type']),
      title: asString(json['title']),
      body: asString(json['body']),
      isRead: asBool(json['isRead']),
      createdAt: asDateTime(json['createdAt']),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'agentName': agentName,
    'conversationId': conversationId,
    'type': type,
    'title': title,
    'body': body,
    'isRead': isRead,
    'createdAt': dateTimeToJson(createdAt),
  };
}

/// 占用总览项（listOccupancy 返回的 items 项，仅管理员可用）。
class OccupancyItem {
  final int conversationId;
  final String visitorName;
  final String channel;
  final String assignee;
  final DateTime? handledSince;
  final int handledMinutes;

  /// 占用客服在线状态：online / busy / offline。
  final String occupantPresence;
  final DateTime? lastActiveAt;
  final int? idleMinutes;

  const OccupancyItem({
    this.conversationId = 0,
    this.visitorName = '',
    this.channel = '',
    this.assignee = '',
    this.handledSince,
    this.handledMinutes = 0,
    this.occupantPresence = 'offline',
    this.lastActiveAt,
    this.idleMinutes,
  });

  factory OccupancyItem.fromJson(Map<String, dynamic> json) {
    return OccupancyItem(
      conversationId: asInt(json['conversationId']),
      visitorName: asString(json['visitorName']),
      channel: asString(json['channel']),
      assignee: asString(json['assignee']),
      handledSince: asDateTime(json['handledSince']),
      handledMinutes: asInt(json['handledMinutes']),
      occupantPresence: asString(json['occupantPresence'], 'offline'),
      lastActiveAt: asDateTime(json['lastActiveAt']),
      idleMinutes: asNullableInt(json['idleMinutes']),
    );
  }

  Map<String, dynamic> toJson() => {
    'conversationId': conversationId,
    'visitorName': visitorName,
    'channel': channel,
    'assignee': assignee,
    'handledSince': dateTimeToJson(handledSince),
    'handledMinutes': handledMinutes,
    'occupantPresence': occupantPresence,
    'lastActiveAt': dateTimeToJson(lastActiveAt),
    'idleMinutes': idleMinutes,
  };
}

/// 占用总览（listOccupancy 返回）。
class OccupancyOverview {
  final int timeoutMinutes;
  final List<OccupancyItem> items;

  const OccupancyOverview({this.timeoutMinutes = 10, this.items = const []});

  factory OccupancyOverview.fromJson(Map<String, dynamic> json) {
    return OccupancyOverview(
      timeoutMinutes: asInt(json['timeoutMinutes'], 10),
      items: asMapList(
        json['items'],
      ).map((m) => OccupancyItem.fromJson(m)).toList(),
    );
  }
}

/// 抢接结果（takeoverConversation 返回）。
/// 第一步 confirmed=false 时只返回当前占用人信息与 needsConfirm=true，
/// 不抢接；第二步 confirmed=true 时执行抢接。
class TakeoverResult {
  final bool needsConfirm;
  final String currentAssignee;
  final DateTime? handledSince;
  final int handledMinutes;
  final String message;

  const TakeoverResult({
    this.needsConfirm = false,
    this.currentAssignee = '',
    this.handledSince,
    this.handledMinutes = 0,
    this.message = '',
  });

  factory TakeoverResult.fromJson(Map<String, dynamic> json) {
    return TakeoverResult(
      needsConfirm: asBool(json['needsConfirm']),
      currentAssignee: asString(json['currentAssignee']),
      handledSince: asDateTime(json['handledSince']),
      handledMinutes: asInt(json['handledMinutes']),
      message: asString(json['message']),
    );
  }
}

/// 客服发送消息结果（agentSend 返回；服务端 v4.9.18
/// 新增 translationStatus/translationMessage 实时
/// 互译结局，旧服务端缺失按空串兼容）。
class AgentSendResult {
  final bool ok;
  final bool delivered;
  final String failureReason;

  /// 命中敏感词需确认时为 true，本次未发送。
  final bool needConfirm;

  /// 命中的敏感词。
  final List<String> hits;

  /// 实时互译结局（服务端 v4.9.18）：ok 已译发送 /
  /// disabled 未开启 / not_configured 未配置实时互译 /
  /// failed 翻译失败 / uncertain 语言不确定 /
  /// same_locale 同语言等；非 ok 时按原文发送，
  /// 界面如实提示。未涉及互译/旧服务端为空串。
  final String translationStatus;

  /// 互译结局说明（服务端原话，空串表示无提示）。
  final String translationMessage;

  const AgentSendResult({
    this.ok = false,
    this.delivered = false,
    this.failureReason = '',
    this.needConfirm = false,
    this.hits = const [],
    this.translationStatus = '',
    this.translationMessage = '',
  });

  factory AgentSendResult.fromJson(Map<String, dynamic> json) {
    return AgentSendResult(
      ok: asBool(json['ok']),
      delivered: asBool(json['delivered']),
      failureReason: asString(json['failureReason']),
      needConfirm: asBool(json['needConfirm']),
      hits: asStringList(json['hits']),
      translationStatus: asString(json['translationStatus']),
      translationMessage: asString(json['translationMessage']),
    );
  }
}

/// 重发消息结果（retryMessage 返回）。
class RetryMessageResult {
  final bool ok;
  final bool delivered;
  final String failureReason;

  const RetryMessageResult({
    this.ok = false,
    this.delivered = false,
    this.failureReason = '',
  });

  factory RetryMessageResult.fromJson(Map<String, dynamic> json) {
    return RetryMessageResult(
      ok: asBool(json['ok']),
      delivered: asBool(json['delivered']),
      failureReason: asString(json['failureReason']),
    );
  }
}

/// 图片/表情消息发送结果（sendImageMessage 返回）。
/// 客户端 v0.33.0 候选对齐服务端 v4.9.17 候选：
/// ocrStatus 枚举 skipped|disabled|not_configured|
/// pending|failed（新增 failed，如识别限流/调用
/// 失败）；旧服务端缺失按空串兼容。
class SendImageResult {
  final bool ok;
  final int messageId;

  /// 图片地址：blobs 可访问地址，或表情 "sticker:<表情名>"。
  final String imageUrl;

  /// 图片识别状态（访客真实图片按 OCR 配置登记，
  /// 客服图/表情 skipped，未配置如实标注）。
  final String ocrStatus;

  const SendImageResult({
    this.ok = false,
    this.messageId = 0,
    this.imageUrl = '',
    this.ocrStatus = '',
  });

  factory SendImageResult.fromJson(Map<String, dynamic> json) {
    return SendImageResult(
      ok: asBool(json['ok']),
      messageId: asInt(json['messageId']),
      imageUrl: asString(json['imageUrl']),
      ocrStatus: asString(json['ocrStatus']),
    );
  }

  /// 识别状态中文：未启用/未配置/识别中/失败/不提取；
  /// 未知原值照单展示，空串（旧服务端）为空。
  String get ocrStatusLabel => switch (ocrStatus) {
    'disabled' => '图片识别未启用',
    'not_configured' => '未配置图片识别，请人工查看原图',
    'pending' => '图片识别中…',
    'failed' => '图片识别失败，可重新提取',
    'skipped' => '不提取图片文字',
    _ => ocrStatus,
  };
}

/// AI 回复建议项（suggestReply 返回的 suggestions 项）。
class ReplySuggestion {
  final String text;

  /// 建议依据（如“知识库：退款政策”）。
  final String sourceRef;

  const ReplySuggestion({this.text = '', this.sourceRef = ''});

  factory ReplySuggestion.fromJson(Map<String, dynamic> json) {
    return ReplySuggestion(
      text: asString(json['text']),
      sourceRef: asString(json['sourceRef']),
    );
  }

  Map<String, dynamic> toJson() => {'text': text, 'sourceRef': sourceRef};
}

/// AI 回复建议结果（suggestReply 返回）。
/// 模型失败退化为匹配话术/知识答案并标记 aiGenerated=false；
/// 点选填入、永不自动发送。
class SuggestReplyResult {
  final List<ReplySuggestion> suggestions;
  final bool aiGenerated;

  const SuggestReplyResult({
    this.suggestions = const [],
    this.aiGenerated = false,
  });

  factory SuggestReplyResult.fromJson(Map<String, dynamic> json) {
    return SuggestReplyResult(
      suggestions: asMapList(
        json['suggestions'],
      ).map((m) => ReplySuggestion.fromJson(m)).toList(),
      aiGenerated: asBool(json['aiGenerated']),
    );
  }
}

/// 润色结果（polishReply 返回）。模型失败原样返回 polished=false。
class PolishReplyResult {
  final String text;
  final bool polished;

  const PolishReplyResult({this.text = '', this.polished = false});

  factory PolishReplyResult.fromJson(Map<String, dynamic> json) {
    return PolishReplyResult(
      text: asString(json['text']),
      polished: asBool(json['polished']),
    );
  }
}

/// 版本信息（getVersionInfo 返回）。
class VersionInfo {
  final String currentVersion;

  /// 更新时间（如 2026-12-10）。
  final String updatedAt;
  final bool updateServerConfigured;
  final List<VersionHistoryEntry> history;

  const VersionInfo({
    this.currentVersion = '',
    this.updatedAt = '',
    this.updateServerConfigured = false,
    this.history = const [],
  });

  factory VersionInfo.fromJson(Map<String, dynamic> json) {
    return VersionInfo(
      currentVersion: asString(json['currentVersion']),
      updatedAt: asString(json['updatedAt']),
      updateServerConfigured: asBool(json['updateServerConfigured']),
      history: asMapList(
        json['history'],
      ).map((m) => VersionHistoryEntry.fromJson(m)).toList(),
    );
  }
}

/// 历史版本记录（getVersionInfo.history 项）。
class VersionHistoryEntry {
  final String version;
  final String date;
  final List<String> notes;

  const VersionHistoryEntry({
    this.version = '',
    this.date = '',
    this.notes = const [],
  });

  factory VersionHistoryEntry.fromJson(Map<String, dynamic> json) {
    return VersionHistoryEntry(
      version: asString(json['version']),
      date: asString(json['date']),
      notes: asStringList(json['notes']),
    );
  }

  Map<String, dynamic> toJson() => {
    'version': version,
    'date': date,
    'notes': notes,
  };
}

/// 检查更新结果（checkUpdate 返回）。
///
/// 注意：该接口只针对服务端部署包（product=server），Flutter 桌面
/// 客户端自身的版本更新没有服务端接口（API.md 缺口 G6），本期
/// 不做假更新——见 actions.dart 中 checkUpdate 封装旁的注释。
class CheckUpdateResult {
  /// 状态：not_configured / up_to_date / update_available / error。
  final String status;
  final String currentVersion;
  final String latestVersion;
  final List<String> notes;
  final String message;

  /// 强制更新时为 true，须 prominently 提示且不提供“忽略”按钮。
  final bool forced;
  final String downloadUrl;
  final String sha256;
  final int? size;
  final String signature;

  const CheckUpdateResult({
    this.status = 'error',
    this.currentVersion = '',
    this.latestVersion = '',
    this.notes = const [],
    this.message = '',
    this.forced = false,
    this.downloadUrl = '',
    this.sha256 = '',
    this.size,
    this.signature = '',
  });

  factory CheckUpdateResult.fromJson(Map<String, dynamic> json) {
    return CheckUpdateResult(
      status: asString(json['status'], 'error'),
      currentVersion: asString(json['currentVersion']),
      latestVersion: asString(json['latestVersion']),
      notes: asStringList(json['notes']),
      message: asString(json['message']),
      forced: asBool(json['forced']),
      downloadUrl: asString(json['downloadUrl']),
      sha256: asString(json['sha256']),
      size: asNullableInt(json['size']),
      signature: asString(json['signature']),
    );
  }
}

/// 演示数据各类条数（demoSummary 返回）。
class DemoSummary {
  final int conversations;
  final int tickets;
  final int knowledge;
  final int phrases;
  final int total;

  const DemoSummary({
    this.conversations = 0,
    this.tickets = 0,
    this.knowledge = 0,
    this.phrases = 0,
    this.total = 0,
  });

  factory DemoSummary.fromJson(Map<String, dynamic> json) {
    return DemoSummary(
      conversations: asInt(json['conversations']),
      tickets: asInt(json['tickets']),
      knowledge: asInt(json['knowledge']),
      phrases: asInt(json['phrases']),
      total: asInt(json['total']),
    );
  }
}

/// 清除演示数据结果（clearDemo 返回）。
/// 只删带 isDemo 标记的行及其消息/工单处理记录。
class ClearDemoResult {
  final bool ok;
  final int conversations;
  final int messages;
  final int tickets;
  final int knowledge;
  final int phrases;
  final int total;

  const ClearDemoResult({
    this.ok = false,
    this.conversations = 0,
    this.messages = 0,
    this.tickets = 0,
    this.knowledge = 0,
    this.phrases = 0,
    this.total = 0,
  });

  factory ClearDemoResult.fromJson(Map<String, dynamic> json) {
    return ClearDemoResult(
      ok: asBool(json['ok']),
      conversations: asInt(json['conversations']),
      messages: asInt(json['messages']),
      tickets: asInt(json['tickets']),
      knowledge: asInt(json['knowledge']),
      phrases: asInt(json['phrases']),
      total: asInt(json['total']),
    );
  }
}

/// 质检报表（getQualityReport 返回）。
/// overall / byAgent 的结构相同（见 QualityReportSection），
/// 本模型只建客户端展示用的字段；distribution 为 {1–5: count}。
class QualityReportSection {
  final int total;
  final int reviewed;
  final int pending;
  final double? avgScore;
  final double? resolvedRate;
  final int resolvedCount;
  final int resolvedTotal;
  final int sensitiveHitCount;

  /// 评分分布 {1: n, 2: n, ...}（键为字符串形式的分数）。
  final Map<String, int> distribution;

  /// byAgent 项附加：客服名。
  final String name;

  const QualityReportSection({
    this.total = 0,
    this.reviewed = 0,
    this.pending = 0,
    this.avgScore,
    this.resolvedRate,
    this.resolvedCount = 0,
    this.resolvedTotal = 0,
    this.sensitiveHitCount = 0,
    this.distribution = const {},
    this.name = '',
  });

  factory QualityReportSection.fromJson(Map<String, dynamic> json) {
    final dist = <String, int>{};
    final raw = json['distribution'];
    if (raw is Map) {
      raw.forEach((k, v) => dist[k.toString()] = asInt(v));
    }
    return QualityReportSection(
      total: asInt(json['total']),
      reviewed: asInt(json['reviewed']),
      pending: asInt(json['pending']),
      avgScore: asNullableDouble(json['avgScore']),
      resolvedRate: asNullableDouble(json['resolvedRate']),
      resolvedCount: asInt(json['resolvedCount']),
      resolvedTotal: asInt(json['resolvedTotal']),
      sensitiveHitCount: asInt(json['sensitiveHitCount']),
      distribution: dist,
      name: asString(json['name']),
    );
  }
}

/// 服务评分报表（getQualityReport 返回）。
class QualityReport {
  final QualityReportSection overall;
  final List<QualityReportSection> byAgent;
  final List<QualityReportSection> byGroup;

  const QualityReport({
    this.overall = const QualityReportSection(),
    this.byAgent = const [],
    this.byGroup = const [],
  });

  factory QualityReport.fromJson(Map<String, dynamic> json) {
    final overall = asMap(json['overall']);
    return QualityReport(
      overall: QualityReportSection.fromJson(overall),
      byAgent: asMapList(
        json['byAgent'],
      ).map((m) => QualityReportSection.fromJson(m)).toList(),
      byGroup: asMapList(
        json['byGroup'],
      ).map((m) => QualityReportSection.fromJson(m)).toList(),
    );
  }
}

/// CSV 导出结果（exportQualityReportCsv / exportLedgerCsv 返回）。
/// Flutter 端自行保存为文件；文件名由服务端给；csv 带 BOM。
class CsvExportResult {
  final String csv;
  final String filename;
  final int count;

  /// 服务端上限截断标记（导出组各接口回 truncated）。
  final bool truncated;

  /// 知识库导出带图条数（图片不进 CSV，须另行迁移）。
  final int imageCount;

  const CsvExportResult({
    this.csv = '',
    this.filename = '',
    this.count = 0,
    this.truncated = false,
    this.imageCount = 0,
  });

  factory CsvExportResult.fromJson(Map<String, dynamic> json) {
    return CsvExportResult(
      csv: asString(json['csv']),
      filename: asString(json['filename']),
      count: asInt(json['count']),
      truncated: asBool(json['truncated']),
      imageCount: asInt(json['imageCount']),
    );
  }
}

/// 微信登录换取用户信息结果（wechatLoginExchange 返回）。
/// 只换用户信息、不建会话（建会话走 quickLogin）。
class WechatExchangeResult {
  final bool ok;
  final bool configured;
  final String error;
  final String openid;
  final String unionid;
  final String nickname;
  final String headimgurl;

  const WechatExchangeResult({
    this.ok = false,
    this.configured = false,
    this.error = '',
    this.openid = '',
    this.unionid = '',
    this.nickname = '',
    this.headimgurl = '',
  });

  factory WechatExchangeResult.fromJson(Map<String, dynamic> json) {
    return WechatExchangeResult(
      ok: asBool(json['ok']),
      configured: asBool(json['configured']),
      error: asString(json['error']),
      openid: asString(json['openid']),
      unionid: asString(json['unionid']),
      nickname: asString(json['nickname']),
      headimgurl: asString(json['headimgurl']),
    );
  }
}

/// 成员列表结果（listAccounts 返回）。
/// 顶部“坐席已用 n/m”即 onlineSeats/seatLimit。
class AccountListResult {
  final List<AccountMember> items;
  final int onlineSeats;
  final int seatLimit;

  const AccountListResult({
    this.items = const [],
    this.onlineSeats = 0,
    this.seatLimit = 0,
  });

  factory AccountListResult.fromJson(Map<String, dynamic> json) {
    return AccountListResult(
      items: asMapList(
        json['items'],
      ).map((m) => AccountMember.fromJson(m)).toList(),
      onlineSeats: asInt(json['onlineSeats']),
      seatLimit: asInt(json['seatLimit']),
    );
  }
}

/// 验证当前密码结果（verifyAccountPassword 返回）。
/// 未设密码时 hasPassword=false，首次引导设置。
class VerifyPasswordResult {
  final bool ok;
  final bool hasPassword;

  const VerifyPasswordResult({this.ok = false, this.hasPassword = false});

  factory VerifyPasswordResult.fromJson(Map<String, dynamic> json) {
    return VerifyPasswordResult(
      ok: asBool(json['ok']),
      hasPassword: asBool(json['hasPassword']),
    );
  }
}

/// 双重认证开关结果（setTwoFactorEnabled 返回）。
/// 短信/邮箱验证码未配置时开启会被明确拒绝、开关保持关闭。
class TwoFactorResult {
  final bool ok;
  final bool twoFactorEnabled;
  final String message;

  const TwoFactorResult({
    this.ok = false,
    this.twoFactorEnabled = false,
    this.message = '',
  });

  factory TwoFactorResult.fromJson(Map<String, dynamic> json) {
    return TwoFactorResult(
      ok: asBool(json['ok']),
      twoFactorEnabled: asBool(json['twoFactorEnabled']),
      message: asString(json['message']),
    );
  }
}

/// 快捷登录渠道开关结果（setQuickLoginEnabled 返回）。
class QuickLoginToggleResult {
  final bool ok;
  final String provider;
  final bool enabled;
  final String message;

  const QuickLoginToggleResult({
    this.ok = false,
    this.provider = '',
    this.enabled = false,
    this.message = '',
  });

  factory QuickLoginToggleResult.fromJson(Map<String, dynamic> json) {
    return QuickLoginToggleResult(
      ok: asBool(json['ok']),
      provider: asString(json['provider']),
      enabled: asBool(json['enabled']),
      message: asString(json['message']),
    );
  }
}

/// 本人在线状态设置结果（setMyPresence 返回）。
class PresenceResult {
  final bool ok;
  final String presence;

  const PresenceResult({this.ok = false, this.presence = ''});

  factory PresenceResult.fromJson(Map<String, dynamic> json) {
    return PresenceResult(
      ok: asBool(json['ok']),
      presence: asString(json['presence']),
    );
  }
}

/// 自动指派结果（autoAssign 返回）。
class AutoAssignResult {
  final String assigned;
  final String message;

  const AutoAssignResult({this.assigned = '', this.message = ''});

  factory AutoAssignResult.fromJson(Map<String, dynamic> json) {
    return AutoAssignResult(
      assigned: asString(json['assigned']),
      message: asString(json['message']),
    );
  }
}

/// 在线访客列表结果（listVisitors 返回）。
class ListVisitorsResult {
  final List<VisitorSession> visitors;
  final int onlineCount;

  /// 未发起对话的在线访客数。
  final int unchattedCount;

  const ListVisitorsResult({
    this.visitors = const [],
    this.onlineCount = 0,
    this.unchattedCount = 0,
  });

  factory ListVisitorsResult.fromJson(Map<String, dynamic> json) {
    return ListVisitorsResult(
      visitors: asMapList(
        json['visitors'],
      ).map((m) => VisitorSession.fromJson(m)).toList(),
      onlineCount: asInt(json['onlineCount']),
      unchattedCount: asInt(json['unchattedCount']),
    );
  }
}

/// 主动邀请结果（inviteVisitor 返回）。
class InviteVisitorResult {
  final int inviteId;
  final bool alreadyInvited;

  const InviteVisitorResult({this.inviteId = 0, this.alreadyInvited = false});

  factory InviteVisitorResult.fromJson(Map<String, dynamic> json) {
    return InviteVisitorResult(
      inviteId: asInt(json['inviteId']),
      alreadyInvited: asBool(json['alreadyInvited']),
    );
  }
}

/// 工单认领/转交结果（claimTicket / transferTicket 返回）。
class TicketOwnerResult {
  final bool ok;
  final String owner;

  const TicketOwnerResult({this.ok = false, this.owner = ''});

  factory TicketOwnerResult.fromJson(Map<String, dynamic> json) {
    return TicketOwnerResult(
      ok: asBool(json['ok']),
      owner: asString(json['owner']),
    );
  }
}

/// 工单状态变更结果（updateTicketStatus 返回）。
class TicketStatusResult {
  final bool ok;
  final String status;

  const TicketStatusResult({this.ok = false, this.status = ''});

  factory TicketStatusResult.fromJson(Map<String, dynamic> json) {
    return TicketStatusResult(
      ok: asBool(json['ok']),
      status: asString(json['status']),
    );
  }
}

/// 标记通知已读结果（markNotificationsRead 返回）。
class MarkNotificationsReadResult {
  final bool ok;
  final int readCount;

  const MarkNotificationsReadResult({this.ok = false, this.readCount = 0});

  factory MarkNotificationsReadResult.fromJson(Map<String, dynamic> json) {
    return MarkNotificationsReadResult(
      ok: asBool(json['ok']),
      readCount: asInt(json['readCount']),
    );
  }
}

/// 清空触发器日志结果（clearTriggerLogs 返回）。
class ClearTriggerLogsResult {
  final int deleted;

  const ClearTriggerLogsResult({this.deleted = 0});

  factory ClearTriggerLogsResult.fromJson(Map<String, dynamic> json) {
    return ClearTriggerLogsResult(deleted: asInt(json['deleted']));
  }
}

/// 手动单条抽检结果（sampleConversation 返回）。
class SampleConversationResult {
  final bool already;
  final int conversationId;

  const SampleConversationResult({
    this.already = false,
    this.conversationId = 0,
  });

  factory SampleConversationResult.fromJson(Map<String, dynamic> json) {
    return SampleConversationResult(
      already: asBool(json['already']),
      conversationId: asInt(json['conversationId']),
    );
  }
}

/// AI 会话摘要手动编辑结果（updateAiSummary 返回）。
class UpdateAiSummaryResult {
  final bool ok;
  final String aiSummary;
  final DateTime? aiSummaryUpdatedAt;

  const UpdateAiSummaryResult({
    this.ok = false,
    this.aiSummary = '',
    this.aiSummaryUpdatedAt,
  });

  factory UpdateAiSummaryResult.fromJson(Map<String, dynamic> json) {
    return UpdateAiSummaryResult(
      ok: asBool(json['ok']),
      aiSummary: asString(json['aiSummary']),
      aiSummaryUpdatedAt: asDateTime(json['aiSummaryUpdatedAt']),
    );
  }
}

/// 载入常用模板结果（loadStarter 返回）。
class LoadStarterResult {
  final bool ok;
  final int knowledgeAdded;
  final int phrasesAdded;

  const LoadStarterResult({
    this.ok = false,
    this.knowledgeAdded = 0,
    this.phrasesAdded = 0,
  });

  factory LoadStarterResult.fromJson(Map<String, dynamic> json) {
    return LoadStarterResult(
      ok: asBool(json['ok']),
      knowledgeAdded: asInt(json['knowledgeAdded']),
      phrasesAdded: asInt(json['phrasesAdded']),
    );
  }
}

/// 支付渠道状态（getPayStatus 返回）。
/// 只回是否配置与渠道名，不回商户号与密钥。
class PayStatusResult {
  final bool configured;

  /// 渠道：none / wechat / alipay。
  final String provider;

  const PayStatusResult({this.configured = false, this.provider = 'none'});

  factory PayStatusResult.fromJson(Map<String, dynamic> json) {
    return PayStatusResult(
      configured: asBool(json['configured']),
      provider: asString(json['provider'], 'none'),
    );
  }
}

/// HTTP 工具测试结果（testHttpTool 返回）。
class TestHttpToolResult {
  final bool ok;
  final int status;
  final String body;

  /// 响应 >3000 字符时截断为 true。
  final bool truncated;
  final String error;

  const TestHttpToolResult({
    this.ok = false,
    this.status = 0,
    this.body = '',
    this.truncated = false,
    this.error = '',
  });

  factory TestHttpToolResult.fromJson(Map<String, dynamic> json) {
    return TestHttpToolResult(
      ok: asBool(json['ok']),
      status: asInt(json['status']),
      body: asString(json['body']),
      truncated: asBool(json['truncated']),
      error: asString(json['error']),
    );
  }
}

class VisitorStartResult {
  final int id;
  final String visitorToken;

  const VisitorStartResult({this.id = 0, this.visitorToken = ''});

  factory VisitorStartResult.fromJson(Map<String, dynamic> json) {
    return VisitorStartResult(
      id: asInt(json['id']),
      visitorToken: asString(json['visitorToken']),
    );
  }
}

/// 访客心跳结果（visitorHeartbeat 返回）。
class VisitorHeartbeatResult {
  final String visitorId;
  final VisitorInviteInfo? pendingInvite;

  const VisitorHeartbeatResult({this.visitorId = '', this.pendingInvite});

  factory VisitorHeartbeatResult.fromJson(Map<String, dynamic> json) {
    VisitorInviteInfo? invite;
    final p = json['pendingInvite'];
    if (p is Map) {
      invite = VisitorInviteInfo.fromJson(Map<String, dynamic>.from(p));
    }
    return VisitorHeartbeatResult(
      visitorId: asString(json['visitorId']),
      pendingInvite: invite,
    );
  }
}

/// 待处理邀请摘要（visitorHeartbeat.pendingInvite）。
class VisitorInviteInfo {
  final int id;
  final String agentName;
  final DateTime? createdAt;

  const VisitorInviteInfo({this.id = 0, this.agentName = '', this.createdAt});

  factory VisitorInviteInfo.fromJson(Map<String, dynamic> json) {
    return VisitorInviteInfo(
      id: asInt(json['id']),
      agentName: asString(json['agentName']),
      createdAt: asDateTime(json['createdAt']),
    );
  }
}

/// 访客回应邀请结果（respondInvite 返回）。
class RespondInviteResult {
  final bool ok;
  final int? conversationId;
  final String? visitorToken;

  const RespondInviteResult({
    this.ok = false,
    this.conversationId,
    this.visitorToken,
  });

  factory RespondInviteResult.fromJson(Map<String, dynamic> json) {
    return RespondInviteResult(
      ok: asBool(json['ok']),
      conversationId: asNullableInt(json['conversationId']),
      visitorToken: asNullableString(json['visitorToken']),
    );
  }
}

/// 抽检入队结果（runQaSampling 返回）。
class QaSamplingResult {
  final List<int> sampled;
  final int skipped;
  final int matched;
  final String message;

  const QaSamplingResult({
    this.sampled = const [],
    this.skipped = 0,
    this.matched = 0,
    this.message = '',
  });

  factory QaSamplingResult.fromJson(Map<String, dynamic> json) {
    final sampled = <int>[];
    final raw = json['sampled'];
    if (raw is List) {
      for (final v in raw) {
        sampled.add(asInt(v));
      }
    }
    return QaSamplingResult(
      sampled: sampled,
      skipped: asInt(json['skipped']),
      matched: asInt(json['matched']),
      message: asString(json['message']),
    );
  }
}

/// 复核评分结果（reviewQuality 返回）。
class ReviewQualityResult {
  final bool ok;
  final int? finalScore;
  final bool? finalResolved;

  const ReviewQualityResult({
    this.ok = false,
    this.finalScore,
    this.finalResolved,
  });

  factory ReviewQualityResult.fromJson(Map<String, dynamic> json) {
    bool? asBoolOrNull(dynamic v) {
      if (v == null) return null;
      if (v is bool) return v;
      if (v is num) return v != 0;
      return null;
    }

    return ReviewQualityResult(
      ok: asBool(json['ok']),
      finalScore: asNullableInt(json['finalScore']),
      finalResolved: asBoolOrNull(json['finalResolved']),
    );
  }
}

/// 售后新建结果（createAfterSale 返回）。
/// >1000 元且 confirmed=false 时返回 {ok:false, needConfirm:true,
/// afterSale:null} 做二次确认，前端确认后带 confirmed=true 再调一次。
class CreateAfterSaleResult {
  final bool ok;
  final bool needConfirm;
  final AfterSale? afterSale;
  final String message;

  const CreateAfterSaleResult({
    this.ok = false,
    this.needConfirm = false,
    this.afterSale,
    this.message = '',
  });

  factory CreateAfterSaleResult.fromJson(Map<String, dynamic> json) {
    AfterSale? sale;
    final a = json['afterSale'];
    if (a is Map) {
      sale = AfterSale.fromJson(Map<String, dynamic>.from(a));
    }
    return CreateAfterSaleResult(
      ok: asBool(json['ok']),
      needConfirm: asBool(json['needConfirm']),
      afterSale: sale,
      message: asString(json['message']),
    );
  }
}

/// 增量拉取信令结果（getCallSignals 返回）。
/// 客户端维护 afterId 游标（已收到的最大信令 id），只拉新信令；
/// 同时用返回的 call.status 同步接听/拒绝/结束/未接听。
class GetCallSignalsResult {
  final CallSession? call;
  final List<CallSignal> signals;

  const GetCallSignalsResult({this.call, this.signals = const []});

  factory GetCallSignalsResult.fromJson(Map<String, dynamic> json) {
    CallSession? call;
    final c = json['call'];
    if (c is Map) {
      call = CallSession.fromJson(Map<String, dynamic>.from(c));
    }
    return GetCallSignalsResult(
      call: call,
      signals: asMapList(
        json['signals'],
      ).map((m) => CallSignal.fromJson(m)).toList(),
    );
  }
}

/// 执行聊天转账/红包打款结果（executeTransferPayout 返回）。
class ExecuteTransferPayoutResult {
  final bool ok;
  final ChatTransfer? transfer;
  final String message;

  const ExecuteTransferPayoutResult({
    this.ok = false,
    this.transfer,
    this.message = '',
  });

  factory ExecuteTransferPayoutResult.fromJson(Map<String, dynamic> json) {
    ChatTransfer? transfer;
    final t = json['transfer'];
    if (t is Map) {
      transfer = ChatTransfer.fromJson(Map<String, dynamic>.from(t));
    }
    return ExecuteTransferPayoutResult(
      ok: asBool(json['ok']),
      transfer: transfer,
      message: asString(json['message']),
    );
  }
}

/// 执行售后打款结果（executeAfterSalePayout 返回）。
class ExecuteAfterSalePayoutResult {
  final bool ok;
  final AfterSale? afterSale;
  final String message;

  const ExecuteAfterSalePayoutResult({
    this.ok = false,
    this.afterSale,
    this.message = '',
  });

  factory ExecuteAfterSalePayoutResult.fromJson(Map<String, dynamic> json) {
    AfterSale? sale;
    final a = json['afterSale'];
    if (a is Map) {
      sale = AfterSale.fromJson(Map<String, dynamic>.from(a));
    }
    return ExecuteAfterSalePayoutResult(
      ok: asBool(json['ok']),
      afterSale: sale,
      message: asString(json['message']),
    );
  }
}

/// 开始绑定双重认证（beginTwoFactorSetup 返回）。
/// secret/otpauthUrl 只回本人一次，不落盘不记日志。
class TwoFactorSetupResult {
  final bool ok;
  final String secret;
  final String otpauthUrl;
  final String expiresAt;
  final String message;
  const TwoFactorSetupResult({
    this.ok = false,
    this.secret = '',
    this.otpauthUrl = '',
    this.expiresAt = '',
    this.message = '',
  });
  factory TwoFactorSetupResult.fromJson(Map<String, dynamic> json) =>
      TwoFactorSetupResult(
        ok: asBool(json['ok']),
        secret: asString(json['secret']),
        otpauthUrl: asString(json['otpauthUrl']),
        expiresAt: asString(json['expiresAt']),
        message: asString(json['message']),
      );
}

/// 确认开启/重生恢复码结果。recoveryCodes 明文只显示一次。
class TwoFactorRecoveryResult {
  final bool ok;
  final bool twoFactorEnabled;
  final List<String> recoveryCodes;
  final String message;
  const TwoFactorRecoveryResult({
    this.ok = false,
    this.twoFactorEnabled = false,
    this.recoveryCodes = const [],
    this.message = '',
  });
  factory TwoFactorRecoveryResult.fromJson(Map<String, dynamic> json) =>
      TwoFactorRecoveryResult(
        ok: asBool(json['ok']),
        twoFactorEnabled: asBool(json['twoFactorEnabled']),
        recoveryCodes: [
          for (final c in (json['recoveryCodes'] as List? ?? const []))
            c.toString(),
        ],
        message: asString(json['message']),
      );
}

/// 文件消息发送结果（sendFileMessage 返回）。
class SendFileResult {
  final bool ok;
  final int messageId;
  final String fileName;
  final int fileSize;
  final String fileUrl;
  const SendFileResult({
    this.ok = false,
    this.messageId = 0,
    this.fileName = '',
    this.fileSize = 0,
    this.fileUrl = '',
  });
  factory SendFileResult.fromJson(Map<String, dynamic> json) => SendFileResult(
    ok: asBool(json['ok']),
    messageId: asInt(json['messageId']),
    fileName: asString(json['fileName']),
    fileSize: asInt(json['fileSize']),
    fileUrl: asString(json['fileUrl']),
  );
}

/// sendVoiceMessage 结果（语音消息，含时长）。
class SendVoiceResult {
  final bool ok;
  final int messageId;
  final String fileName;
  final int fileSize;
  final String fileUrl;
  final int voiceDurationSec;
  const SendVoiceResult({
    this.ok = false,
    this.messageId = 0,
    this.fileName = '',
    this.fileSize = 0,
    this.fileUrl = '',
    this.voiceDurationSec = 0,
  });
  factory SendVoiceResult.fromJson(Map<String, dynamic> json) =>
      SendVoiceResult(
        ok: asBool(json['ok']),
        messageId: asInt(json['messageId']),
        fileName: asString(json['fileName']),
        fileSize: asInt(json['fileSize']),
        fileUrl: asString(json['fileUrl']),
        voiceDurationSec: asInt(json['voiceDurationSec']),
      );
}
