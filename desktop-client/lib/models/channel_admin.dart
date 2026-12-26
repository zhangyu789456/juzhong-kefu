/// 渠道状态与管理员杂项组模型（客户端 v0.22.0）：微信客服
/// 渠道状态/连接测试、应用集成状态（离线推送回调/图片文字
/// 提取）、推送回调测试、图片文字重新提取、MCP 服务器测试、
/// 清理过期数据、移除授权、邮件转工单配置、资金汇总与本地
/// 对账。未配置渠道一律如实显示服务端状态，不假装接通。
library;

import 'json_helpers.dart';

/// getWechatKfStatus 结果：disabled/unconfigured/configured。
class WechatKfStatus {
  final String status;
  final bool configured;
  final List<String> missing;
  final String message;
  final String callbackPath;

  const WechatKfStatus({
    this.status = 'disabled',
    this.configured = false,
    this.missing = const [],
    this.message = '',
    this.callbackPath = '',
  });

  String get statusLabel => switch (status) {
    'configured' => '已配置（未验证连通）',
    'unconfigured' => '未配置',
    _ => '未启用',
  };

  factory WechatKfStatus.fromJson(Map<String, dynamic> j) => WechatKfStatus(
    status: asString(j['status'], 'disabled'),
    configured: asBool(j['configured']),
    missing: asStringList(j['missing']),
    message: asString(j['message']),
    callbackPath: asString(j['callbackPath']),
  );
}

/// testWechatKfConnection / testPushCallback 结果。
class ChannelTestResult {
  final bool ok;
  final String status;
  final String message;

  const ChannelTestResult({
    this.ok = false,
    this.status = '',
    this.message = '',
  });

  factory ChannelTestResult.fromJson(Map<String, dynamic> j) =>
      ChannelTestResult(
        ok: asBool(j['ok']),
        status: asString(j['status']),
        message: asString(j['message']),
      );
}

/// 应用集成单项状态（推送回调 / 图片文字提取）。
class IntegrationItemStatus {
  final String status;
  final bool configured;
  final String message;

  const IntegrationItemStatus({
    this.status = 'disabled',
    this.configured = false,
    this.message = '',
  });

  String get statusLabel => switch (status) {
    'configured' => '已配置（地址已填）',
    'not_configured' => '未配置',
    _ => '未启用',
  };

  factory IntegrationItemStatus.fromJson(Map<String, dynamic> j) =>
      IntegrationItemStatus(
        status: asString(j['status'], 'disabled'),
        configured: asBool(j['configured']),
        message: asString(j['message']),
      );
}

/// getAppIntegrationStatus 结果。
class AppIntegrationStatus {
  final IntegrationItemStatus push;
  final IntegrationItemStatus ocr;

  const AppIntegrationStatus({
    this.push = const IntegrationItemStatus(),
    this.ocr = const IntegrationItemStatus(),
  });

  factory AppIntegrationStatus.fromJson(
    Map<String, dynamic> j,
  ) => AppIntegrationStatus(
    push: IntegrationItemStatus.fromJson(
      j['push'] is Map ? Map<String, dynamic>.from(j['push'] as Map) : const {},
    ),
    ocr: IntegrationItemStatus.fromJson(
      j['ocr'] is Map ? Map<String, dynamic>.from(j['ocr'] as Map) : const {},
    ),
  );
}

/// extractImageText 结果：disabled/not_configured/done/failed。
/// 客户端 v0.33.0 候选对齐服务端 v4.9.17 候选：响应
/// 新增识别摘要下发字段（与 getConversation 消息字段
/// 同口径）ocrSummary 脱敏要点/未配置/失败文案、
/// ocrSourceLabel「OCR Webhook」|「未配置」| 空串、
/// ocrHighlights 脱敏高亮、ocrActionCardIds 关联
/// 图片识别动作卡编号；旧服务端缺失按空字符串/
/// 空数组兼容。未配置文案含「未配置图片识别，请
/// 人工查看原图」，不编造识别结果。
class ExtractImageTextResult {
  final String status;
  final String ocrText;
  final String message;
  final String ocrSummary;
  final String ocrSourceLabel;
  final List<String> ocrHighlights;
  final List<int> ocrActionCardIds;

  const ExtractImageTextResult({
    this.status = '',
    this.ocrText = '',
    this.message = '',
    this.ocrSummary = '',
    this.ocrSourceLabel = '',
    this.ocrHighlights = const [],
    this.ocrActionCardIds = const [],
  });

  factory ExtractImageTextResult.fromJson(Map<String, dynamic> j) =>
      ExtractImageTextResult(
        status: asString(j['status']),
        ocrText: asString(j['ocrText']),
        message: asString(j['message']),
        ocrSummary: asString(j['ocrSummary']),
        ocrSourceLabel: asString(j['ocrSourceLabel']),
        ocrHighlights: asStringList(j['ocrHighlights']),
        ocrActionCardIds: j['ocrActionCardIds'] is List
            ? (j['ocrActionCardIds'] as List).map(asInt).toList()
            : const [],
      );
}

/// MCP 服务器配置（settings.mcpServers 一项；authValue 回读
/// 只给 hasAuth，保存时留空保留服务端原凭据）。
class McpServerConfig {
  final String id;
  final String name;
  final String description;
  final String url;
  final String authType;
  final String authValue;
  final bool hasAuth;
  final bool enabled;

  const McpServerConfig({
    this.id = '',
    this.name = '',
    this.description = '',
    this.url = '',
    this.authType = 'none',
    this.authValue = '',
    this.hasAuth = false,
    this.enabled = true,
  });

  factory McpServerConfig.fromJson(Map<String, dynamic> j) => McpServerConfig(
    id: asString(j['id']),
    name: asString(j['name']),
    description: asString(j['description']),
    url: asString(j['url']),
    authType: asString(j['authType'], 'none'),
    authValue: asString(j['authValue']),
    hasAuth: asBool(j['hasAuth']),
    enabled: asBool(j['enabled'], true),
  );

  Map<String, dynamic> toJson() => {
    'id': id,
    'name': name,
    'description': description,
    'url': url,
    'authType': authType,
    'authValue': authValue,
    'hasAuth': hasAuth,
    'enabled': enabled,
  };

  McpServerConfig copyWith({
    String? name,
    String? description,
    String? url,
    String? authType,
    String? authValue,
    bool? enabled,
  }) => McpServerConfig(
    id: id,
    name: name ?? this.name,
    description: description ?? this.description,
    url: url ?? this.url,
    authType: authType ?? this.authType,
    authValue: authValue ?? this.authValue,
    hasAuth: hasAuth,
    enabled: enabled ?? this.enabled,
  );
}

class McpToolInfo {
  final String name;
  final String description;
  final List<String> paramNames;

  const McpToolInfo({
    this.name = '',
    this.description = '',
    this.paramNames = const [],
  });

  factory McpToolInfo.fromJson(Map<String, dynamic> j) => McpToolInfo(
    name: asString(j['name']),
    description: asString(j['description']),
    paramNames: asMapList(j['params']).map((p) => asString(p['name'])).toList(),
  );
}

/// testMcpServer 结果：未配置/连接失败如实返回，不假装接入。
class McpTestResult {
  final bool ok;
  final bool configured;
  final String error;
  final List<McpToolInfo> tools;

  const McpTestResult({
    this.ok = false,
    this.configured = false,
    this.error = '',
    this.tools = const [],
  });

  factory McpTestResult.fromJson(Map<String, dynamic> j) => McpTestResult(
    ok: asBool(j['ok']),
    configured: asBool(j['configured']),
    error: asString(j['error']),
    tools: asMapList(j['tools']).map(McpToolInfo.fromJson).toList(),
  );
}

/// cleanupExpiredData 结果（管理员按保留设置立即清理）。
class CleanupExpiredResult {
  final bool ok;
  final int attachmentsRemoved;
  final int conversationsRemoved;
  final int conversationsSkipped;
  final int legalHoldSkipped;
  final int attachmentsLegalHoldSkipped;
  final int conversationRetentionDays;
  final int attachmentRetentionDays;

  const CleanupExpiredResult({
    this.ok = false,
    this.attachmentsRemoved = 0,
    this.conversationsRemoved = 0,
    this.conversationsSkipped = 0,
    this.legalHoldSkipped = 0,
    this.attachmentsLegalHoldSkipped = 0,
    this.conversationRetentionDays = 0,
    this.attachmentRetentionDays = 0,
  });

  factory CleanupExpiredResult.fromJson(Map<String, dynamic> j) =>
      CleanupExpiredResult(
        ok: asBool(j['ok']),
        attachmentsRemoved: asInt(j['attachmentsRemoved']),
        conversationsRemoved: asInt(j['conversationsRemoved']),
        conversationsSkipped: asInt(j['conversationsSkipped']),
        legalHoldSkipped: asInt(j['legalHoldSkipped']),
        attachmentsLegalHoldSkipped: asInt(j['attachmentsLegalHoldSkipped']),
        conversationRetentionDays: asInt(j['conversationRetentionDays']),
        attachmentRetentionDays: asInt(j['attachmentRetentionDays']),
      );
}

/// removeLicence 结果：回到试用/标准版范围，数据不受影响。
class RemoveLicenceResult {
  final bool ok;
  final String message;
  final Map<String, dynamic> licence;

  const RemoveLicenceResult({
    this.ok = false,
    this.message = '',
    this.licence = const {},
  });

  factory RemoveLicenceResult.fromJson(Map<String, dynamic> j) =>
      RemoveLicenceResult(
        ok: asBool(j['ok']),
        message: asString(j['message']),
        licence: j['licence'] is Map
            ? Map<String, dynamic>.from(j['licence'] as Map)
            : const {},
      );
}

class InboundEmailRecord {
  final int id;
  final int? ticketId;
  final String fromAddr;
  final String fromName;
  final String subject;
  final String status;
  final String createdAt;

  const InboundEmailRecord({
    this.id = 0,
    this.ticketId,
    this.fromAddr = '',
    this.fromName = '',
    this.subject = '',
    this.status = '',
    this.createdAt = '',
  });

  factory InboundEmailRecord.fromJson(Map<String, dynamic> j) =>
      InboundEmailRecord(
        id: asInt(j['id']),
        ticketId: asNullableInt(j['ticketId']),
        fromAddr: asString(j['fromAddr']),
        fromName: asString(j['fromName']),
        subject: asString(j['subject']),
        status: asString(j['status']),
        createdAt: asString(j['createdAt']),
      );
}

/// getInboundEmailConfig 结果（密钥永不回读，只给 hasSecret）。
class InboundEmailConfig {
  final bool enabled;
  final bool hasSecret;
  final String defaultOwner;
  final String defaultPriority;
  final String updatedBy;
  final String updatedAt;
  final List<InboundEmailRecord> recent;
  final int total;

  const InboundEmailConfig({
    this.enabled = false,
    this.hasSecret = false,
    this.defaultOwner = '',
    this.defaultPriority = '普通',
    this.updatedBy = '',
    this.updatedAt = '',
    this.recent = const [],
    this.total = 0,
  });

  factory InboundEmailConfig.fromJson(Map<String, dynamic> j) =>
      InboundEmailConfig(
        enabled: asBool(j['enabled']),
        hasSecret: asBool(j['hasSecret']),
        defaultOwner: asString(j['defaultOwner']),
        defaultPriority: asString(j['defaultPriority'], '普通'),
        updatedBy: asString(j['updatedBy']),
        updatedAt: asString(j['updatedAt']),
        recent: asMapList(
          j['recent'],
        ).map(InboundEmailRecord.fromJson).toList(),
        total: asInt(j['total']),
      );
}

/// saveInboundEmailConfig 结果：generatedSecret 只回一次。
class SaveInboundEmailResult {
  final bool ok;
  final String generatedSecret;
  final InboundEmailConfig config;

  const SaveInboundEmailResult({
    this.ok = false,
    this.generatedSecret = '',
    this.config = const InboundEmailConfig(),
  });

  factory SaveInboundEmailResult.fromJson(Map<String, dynamic> j) =>
      SaveInboundEmailResult(
        ok: asBool(j['ok']),
        generatedSecret: asString(j['generatedSecret']),
        config: InboundEmailConfig.fromJson(
          j['config'] is Map
              ? Map<String, dynamic>.from(j['config'] as Map)
              : const {},
        ),
      );
}

/// 资金汇总分组行（getFundsSummary）。
class FundsSummaryRow {
  final String dim1;
  final String dim2;
  final String dim3;
  final int count;
  final int amountCents;

  const FundsSummaryRow({
    this.dim1 = '',
    this.dim2 = '',
    this.dim3 = '',
    this.count = 0,
    this.amountCents = 0,
  });
}

class FundsSummary {
  final List<FundsSummaryRow> transactions;
  final List<FundsSummaryRow> afterSales;
  final List<FundsSummaryRow> ledger;
  final List<FundsSummaryRow> chatTransfers;
  final int transactionCount;
  final int transactionAmountCents;
  final int afterSaleCompletedCents;
  final int ledgerInCompletedCents;
  final int ledgerOutCompletedCents;
  final int chatTransferPaidCents;

  const FundsSummary({
    this.transactions = const [],
    this.afterSales = const [],
    this.ledger = const [],
    this.chatTransfers = const [],
    this.transactionCount = 0,
    this.transactionAmountCents = 0,
    this.afterSaleCompletedCents = 0,
    this.ledgerInCompletedCents = 0,
    this.ledgerOutCompletedCents = 0,
    this.chatTransferPaidCents = 0,
  });

  factory FundsSummary.fromJson(Map<String, dynamic> j) {
    FundsSummaryRow row(Map<String, dynamic> r, List<String> keys) =>
        FundsSummaryRow(
          dim1: keys.isNotEmpty ? asString(r[keys[0]]) : '',
          dim2: keys.length > 1 ? asString(r[keys[1]]) : '',
          dim3: keys.length > 2 ? asString(r[keys[2]]) : '',
          count: asInt(r['count']),
          amountCents: asInt(r['amountCents']),
        );
    final totals = j['totals'] is Map
        ? Map<String, dynamic>.from(j['totals'] as Map)
        : const <String, dynamic>{};
    return FundsSummary(
      transactions: asMapList(
        j['transactions'],
      ).map((r) => row(r, ['status'])).toList(),
      afterSales: asMapList(
        j['afterSales'],
      ).map((r) => row(r, ['type', 'status'])).toList(),
      ledger: asMapList(
        j['ledger'],
      ).map((r) => row(r, ['refType', 'direction', 'status'])).toList(),
      chatTransfers: asMapList(
        j['chatTransfers'],
      ).map((r) => row(r, ['kind', 'status'])).toList(),
      transactionCount: asInt(totals['transactionCount']),
      transactionAmountCents: asInt(totals['transactionAmountCents']),
      afterSaleCompletedCents: asInt(totals['afterSaleCompletedCents']),
      ledgerInCompletedCents: asInt(totals['ledgerInCompletedCents']),
      ledgerOutCompletedCents: asInt(totals['ledgerOutCompletedCents']),
      chatTransferPaidCents: asInt(totals['chatTransferPaidCents']),
    );
  }
}

class ReconcileIssue {
  final String kind;
  final String severity;
  final String message;
  final String refType;
  final int refId;
  final int amountCents;

  const ReconcileIssue({
    this.kind = '',
    this.severity = 'warn',
    this.message = '',
    this.refType = '',
    this.refId = 0,
    this.amountCents = 0,
  });

  factory ReconcileIssue.fromJson(Map<String, dynamic> j) => ReconcileIssue(
    kind: asString(j['kind']),
    severity: asString(j['severity'], 'warn'),
    message: asString(j['message']),
    refType: asString(j['refType']),
    refId: asInt(j['refId']),
    amountCents: asInt(j['amountCents']),
  );
}

/// reconcileFunds 结果：只查本系统数据，渠道账单对账需商户
/// 资质，未配置不伪造（note 原样展示）。
class ReconcileFundsResult {
  final bool ok;
  final String checkedAt;
  final int issueCount;
  final bool truncated;
  final int transactionCount;
  final int afterSaleCount;
  final int ledgerCount;
  final int chatTransferCount;
  final List<ReconcileIssue> issues;
  final String note;

  const ReconcileFundsResult({
    this.ok = false,
    this.checkedAt = '',
    this.issueCount = 0,
    this.truncated = false,
    this.transactionCount = 0,
    this.afterSaleCount = 0,
    this.ledgerCount = 0,
    this.chatTransferCount = 0,
    this.issues = const [],
    this.note = '',
  });

  factory ReconcileFundsResult.fromJson(Map<String, dynamic> j) {
    final counts = j['counts'] is Map
        ? Map<String, dynamic>.from(j['counts'] as Map)
        : const <String, dynamic>{};
    return ReconcileFundsResult(
      ok: asBool(j['ok']),
      checkedAt: asString(j['checkedAt']),
      issueCount: asInt(j['issueCount']),
      truncated: asBool(j['truncated']),
      transactionCount: asInt(counts['transactions']),
      afterSaleCount: asInt(counts['afterSales']),
      ledgerCount: asInt(counts['ledger']),
      chatTransferCount: asInt(counts['chatTransfers']),
      issues: asMapList(j['issues']).map(ReconcileIssue.fromJson).toList(),
      note: asString(j['note']),
    );
  }
}
