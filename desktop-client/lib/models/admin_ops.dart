/// 管理员专属组模型（客户端 v0.16.0）：操作审计日志
/// （v4.3.3）、AI 额度管理、设置迁移包（v4.3.1）、
/// 知识库版本历史/已删除恢复、未匹配问题、FAQ 候选
/// 提炼审核。服务端均为仅管理员（getAiQuota 普通客服
/// 只回余额不回流水），普通客服界面不发请求。
library;

import 'json_helpers.dart';

/// 操作审计日志一行（不含正文/密码/密钥/令牌）。
class AuditLogEntry {
  final int id;
  final String actorName;
  final String actorRole;
  final String action;
  final String actionLabel;
  final String outcome; // success | failure
  final String target;
  final String detail;
  final String ip;
  final String createdAt;

  const AuditLogEntry({
    this.id = 0,
    this.actorName = '',
    this.actorRole = '',
    this.action = '',
    this.actionLabel = '',
    this.outcome = '',
    this.target = '',
    this.detail = '',
    this.ip = '',
    this.createdAt = '',
  });

  factory AuditLogEntry.fromJson(Map<String, dynamic> json) => AuditLogEntry(
    id: asInt(json['id']),
    actorName: asString(json['actorName']),
    actorRole: asString(json['actorRole']),
    action: asString(json['action']),
    actionLabel: asString(json['actionLabel']),
    outcome: asString(json['outcome']),
    target: asString(json['target']),
    detail: asString(json['detail']),
    ip: asString(json['ip']),
    createdAt: asString(json['createdAt']),
  );

  bool get isFailure => outcome == 'failure';
  String get roleLabel => actorRole == 'admin'
      ? '管理员'
      : actorRole == 'agent'
      ? '普通客服'
      : actorRole;
}

class AuditLogPage {
  final int total;
  final bool truncated;
  final int limit;
  final List<AuditLogEntry> items;

  const AuditLogPage({
    this.total = 0,
    this.truncated = false,
    this.limit = 200,
    this.items = const [],
  });

  factory AuditLogPage.fromJson(Map<String, dynamic> json) => AuditLogPage(
    total: asInt(json['total']),
    truncated: asBool(json['truncated']),
    limit: asInt(json['limit'], 200),
    items: asMapList(json['items']).map(AuditLogEntry.fromJson).toList(),
  );
}

/// AI 额度包口径（服务端下发，99/299/699）。
class AiQuotaPack {
  final String code;
  final String name;
  final int priceCents;
  final int credits;

  const AiQuotaPack({
    this.code = '',
    this.name = '',
    this.priceCents = 0,
    this.credits = 0,
  });

  factory AiQuotaPack.fromJson(Map<String, dynamic> json) => AiQuotaPack(
    code: asString(json['code']),
    name: asString(json['name']),
    priceCents: asInt(json['priceCents']),
    credits: asInt(json['credits']),
  );
}

/// AI 额度账户：own_model 自备模型只计量不扣费，
/// pack 按余额扣减、余额 0 时 AI 降级。
class AiQuota {
  final String mode;
  final int balance;
  final int totalGranted;
  final int totalUsed;
  final bool lowBalance;
  final bool exhausted;
  final int lowThreshold;
  final List<AiQuotaPack> packs;
  final String updatedAt;

  const AiQuota({
    this.mode = 'own_model',
    this.balance = 0,
    this.totalGranted = 0,
    this.totalUsed = 0,
    this.lowBalance = false,
    this.exhausted = false,
    this.lowThreshold = 0,
    this.packs = const [],
    this.updatedAt = '',
  });

  factory AiQuota.fromJson(Map<String, dynamic> json) => AiQuota(
    mode: asString(json['mode'], 'own_model'),
    balance: asInt(json['balance']),
    totalGranted: asInt(json['totalGranted']),
    totalUsed: asInt(json['totalUsed']),
    lowBalance: asBool(json['lowBalance']),
    exhausted: asBool(json['exhausted']),
    lowThreshold: asInt(json['lowThreshold']),
    packs: asMapList(json['packs']).map(AiQuotaPack.fromJson).toList(),
    updatedAt: asString(json['updatedAt']),
  );

  bool get isPackMode => mode == 'pack';
}

/// AI 额度流水一行（付款凭证号只参与搜索匹配不回读）。
class AiQuotaLedgerEntry {
  final int id;
  final int delta;
  final int balanceAfter;
  final String kind;
  final String feature;
  final String packCode;
  final int amountCents;
  final String operator;
  final String note;
  final String createdAt;

  const AiQuotaLedgerEntry({
    this.id = 0,
    this.delta = 0,
    this.balanceAfter = 0,
    this.kind = '',
    this.feature = '',
    this.packCode = '',
    this.amountCents = 0,
    this.operator = '',
    this.note = '',
    this.createdAt = '',
  });

  factory AiQuotaLedgerEntry.fromJson(Map<String, dynamic> json) =>
      AiQuotaLedgerEntry(
        id: asInt(json['id']),
        delta: asInt(json['delta']),
        balanceAfter: asInt(json['balanceAfter']),
        kind: asString(json['kind']),
        feature: asString(json['feature']),
        packCode: asString(json['packCode']),
        amountCents: asInt(json['amountCents']),
        operator: asString(json['operator']),
        note: asString(json['note']),
        createdAt: asString(json['createdAt']),
      );

  String get kindLabel => switch (kind) {
    'grant' => '发放',
    'charge' => '扣减',
    'refund' => '退回',
    'adjust' => '调整',
    _ => kind,
  };
}

class AiQuotaView {
  final AiQuota quota;
  final int ledgerTotal;
  final bool ledgerTruncated;
  final int ledgerLimit;
  final int ledgerGrandTotal;
  final List<AiQuotaLedgerEntry> ledger;

  const AiQuotaView({
    this.quota = const AiQuota(),
    this.ledgerTotal = 0,
    this.ledgerTruncated = false,
    this.ledgerLimit = 50,
    this.ledgerGrandTotal = 0,
    this.ledger = const [],
  });

  factory AiQuotaView.fromJson(Map<String, dynamic> json) => AiQuotaView(
    quota: json['quota'] is Map
        ? AiQuota.fromJson(Map<String, dynamic>.from(json['quota'] as Map))
        : const AiQuota(),
    ledgerTotal: asInt(json['ledgerTotal']),
    ledgerTruncated: asBool(json['ledgerTruncated']),
    ledgerLimit: asInt(json['ledgerLimit'], 50),
    ledgerGrandTotal: asInt(json['ledgerGrandTotal']),
    ledger: asMapList(json['ledger']).map(AiQuotaLedgerEntry.fromJson).toList(),
  );
}

/// 设置迁移包导出结果：密钥/授权/支付/坐席账号不进包，
/// secretHints 只点名提醒到目标系统重填。
class SettingsBundleExport {
  final String filename;
  final String content;
  final int fieldCount;
  final List<String> excluded;
  final List<String> secretHints;

  const SettingsBundleExport({
    this.filename = '',
    this.content = '',
    this.fieldCount = 0,
    this.excluded = const [],
    this.secretHints = const [],
  });

  factory SettingsBundleExport.fromJson(Map<String, dynamic> json) =>
      SettingsBundleExport(
        filename: asString(json['filename']),
        content: asString(json['content']),
        fieldCount: asInt(json['fieldCount']),
        excluded: asStringList(json['excluded']),
        secretHints: asStringList(json['secretHints']),
      );
}

/// 设置迁移包导入结果：整包生效或整包拒绝，
/// warnings 含高影响开关与忽略字段明示。
class SettingsBundleImport {
  final bool ok;
  final int settingsRevision;
  final List<String> appliedFields;
  final List<String> ignoredFields;
  final List<String> warnings;
  final String sourceVersion;

  const SettingsBundleImport({
    this.ok = false,
    this.settingsRevision = 0,
    this.appliedFields = const [],
    this.ignoredFields = const [],
    this.warnings = const [],
    this.sourceVersion = '',
  });

  factory SettingsBundleImport.fromJson(Map<String, dynamic> json) =>
      SettingsBundleImport(
        ok: asBool(json['ok']),
        settingsRevision: asInt(json['settingsRevision']),
        appliedFields: asStringList(json['appliedFields']),
        ignoredFields: asStringList(json['ignoredFields']),
        warnings: asStringList(json['warnings']),
        sourceVersion: asString(json['sourceVersion']),
      );
}

/// 知识条目版本快照（改动/删除前留档）。
class KnowledgeVersion {
  final int versionId;
  final int knowledgeId;
  final String action; // update | delete
  final String operator;
  final String createdAt;
  final String question;
  final String answer;
  final String category;
  final List<String> aliases;
  final String imageUrl;
  final bool enabled;
  final String? expiresAt;
  final int hits;
  final String visibility;
  final String locale;

  const KnowledgeVersion({
    this.versionId = 0,
    this.knowledgeId = 0,
    this.action = '',
    this.operator = '',
    this.createdAt = '',
    this.question = '',
    this.answer = '',
    this.category = '',
    this.aliases = const [],
    this.imageUrl = '',
    this.enabled = true,
    this.expiresAt,
    this.hits = 0,
    this.visibility = 'public',
    this.locale = '',
  });

  factory KnowledgeVersion.fromJson(Map<String, dynamic> json) =>
      KnowledgeVersion(
        versionId: asInt(json['versionId']),
        knowledgeId: asInt(json['knowledgeId']),
        action: asString(json['action']),
        operator: asString(json['operator']),
        createdAt: asString(json['createdAt']),
        question: asString(json['question']),
        answer: asString(json['answer']),
        category: asString(json['category']),
        aliases: asStringList(json['aliases']),
        imageUrl: asString(json['imageUrl']),
        enabled: asBool(json['enabled'], true),
        expiresAt: asNullableString(json['expiresAt']),
        hits: asInt(json['hits']),
        visibility: asString(json['visibility'], 'public'),
        locale: asString(json['locale']),
      );

  bool get isDelete => action == 'delete';
}

class KnowledgeVersionPage {
  final int total;
  final bool truncated;
  final int limit;
  final List<KnowledgeVersion> items;

  const KnowledgeVersionPage({
    this.total = 0,
    this.truncated = false,
    this.limit = 50,
    this.items = const [],
  });

  factory KnowledgeVersionPage.fromJson(Map<String, dynamic> json) =>
      KnowledgeVersionPage(
        total: asInt(json['total']),
        truncated: asBool(json['truncated']),
        limit: asInt(json['limit'], 50),
        items: asMapList(json['items']).map(KnowledgeVersion.fromJson).toList(),
      );
}

/// AI 未匹配/低置信问题。
class UnmatchedQuestion {
  final int id;
  final String question;
  final String reason;
  final String status; // pending | ignored | resolved
  final int count;
  final String firstAt;
  final String lastAt;
  final List<int> relatedConversationIds;
  final int? resolvedKnowledgeId;

  const UnmatchedQuestion({
    this.id = 0,
    this.question = '',
    this.reason = '',
    this.status = 'pending',
    this.count = 0,
    this.firstAt = '',
    this.lastAt = '',
    this.relatedConversationIds = const [],
    this.resolvedKnowledgeId,
  });

  factory UnmatchedQuestion.fromJson(Map<String, dynamic> json) =>
      UnmatchedQuestion(
        id: asInt(json['id']),
        question: asString(json['question']),
        reason: asString(json['reason']),
        status: asString(json['status'], 'pending'),
        count: asInt(json['count']),
        firstAt: asString(json['firstAt']),
        lastAt: asString(json['lastAt']),
        relatedConversationIds: (json['relatedConversationIds'] is List)
            ? (json['relatedConversationIds'] as List).map(asInt).toList()
            : const [],
        resolvedKnowledgeId: asNullableInt(json['resolvedKnowledgeId']),
      );

  String get reasonLabel => switch (reason) {
    'no_match' => '无匹配',
    'low_confidence' => '低置信',
    'kb_empty' => '知识库为空',
    'ai_unhelpful' => 'AI 未帮上',
    _ => reason,
  };
}

class UnmatchedQuestionPage {
  final List<UnmatchedQuestion> items;
  final int pending;
  final int ignored;
  final int resolved;
  final int total;
  final bool truncated;
  final int limit;

  const UnmatchedQuestionPage({
    this.items = const [],
    this.pending = 0,
    this.ignored = 0,
    this.resolved = 0,
    this.total = 0,
    this.truncated = false,
    this.limit = 100,
  });

  factory UnmatchedQuestionPage.fromJson(Map<String, dynamic> json) {
    final counts = json['counts'] is Map
        ? Map<String, dynamic>.from(json['counts'] as Map)
        : const <String, dynamic>{};
    return UnmatchedQuestionPage(
      items: asMapList(json['items']).map(UnmatchedQuestion.fromJson).toList(),
      pending: asInt(counts['pending']),
      ignored: asInt(counts['ignored']),
      resolved: asInt(counts['resolved']),
      total: asInt(json['total']),
      truncated: asBool(json['truncated']),
      limit: asInt(json['limit'], 100),
    );
  }
}

/// 历史对话提炼的 FAQ 候选（审核通过才入知识库）。
class FaqCandidate {
  final int id;
  final String question;
  final String answer;
  final String category;
  final String sourceType; // model | local_rule
  final List<int> sourceConversationIds;
  final int occurrences;
  final String status; // pending | approved | rejected
  final String reviewedBy;
  final String? reviewedAt;
  final int? knowledgeId;
  final String updatedAt;

  const FaqCandidate({
    this.id = 0,
    this.question = '',
    this.answer = '',
    this.category = '',
    this.sourceType = 'local_rule',
    this.sourceConversationIds = const [],
    this.occurrences = 0,
    this.status = 'pending',
    this.reviewedBy = '',
    this.reviewedAt,
    this.knowledgeId,
    this.updatedAt = '',
  });

  factory FaqCandidate.fromJson(Map<String, dynamic> json) => FaqCandidate(
    id: asInt(json['id']),
    question: asString(json['question']),
    answer: asString(json['answer']),
    category: asString(json['category']),
    sourceType: asString(json['sourceType'], 'local_rule'),
    sourceConversationIds: (json['sourceConversationIds'] is List)
        ? (json['sourceConversationIds'] as List).map(asInt).toList()
        : const [],
    occurrences: asInt(json['occurrences']),
    status: asString(json['status'], 'pending'),
    reviewedBy: asString(json['reviewedBy']),
    reviewedAt: asNullableString(json['reviewedAt']),
    knowledgeId: asNullableInt(json['knowledgeId']),
    updatedAt: asString(json['updatedAt']),
  );

  String get sourceLabel => sourceType == 'model' ? '大模型提炼' : '本地规则提炼';
}

class FaqCandidatePage {
  final List<FaqCandidate> items;
  final int pending;
  final int approved;
  final int rejected;
  final int total;
  final bool truncated;
  final int limit;

  const FaqCandidatePage({
    this.items = const [],
    this.pending = 0,
    this.approved = 0,
    this.rejected = 0,
    this.total = 0,
    this.truncated = false,
    this.limit = 100,
  });

  factory FaqCandidatePage.fromJson(Map<String, dynamic> json) {
    final counts = json['counts'] is Map
        ? Map<String, dynamic>.from(json['counts'] as Map)
        : const <String, dynamic>{};
    return FaqCandidatePage(
      items: asMapList(json['items']).map(FaqCandidate.fromJson).toList(),
      pending: asInt(counts['pending']),
      approved: asInt(counts['approved']),
      rejected: asInt(counts['rejected']),
      total: asInt(json['total']),
      truncated: asBool(json['truncated']),
      limit: asInt(json['limit'], 100),
    );
  }
}

/// FAQ 候选提炼结果（只生成待审核候选，不直接入知识库；
/// 未配置大模型时本地规则提炼并如实标注）。
class FaqExtractResult {
  final String sourceType;
  final String notice;
  final int scannedConversations;
  final int scannedPairs;
  final int created;
  final int updated;
  final int skipped;

  /// 含手机号/邮箱/长数字串被敏感闸门整对跳过的组数
  /// （服务端 v4.9.9 起下发，旧服务端缺失时为 0）。
  final int skippedSensitive;
  final bool truncated;

  const FaqExtractResult({
    this.sourceType = 'local_rule',
    this.notice = '',
    this.scannedConversations = 0,
    this.scannedPairs = 0,
    this.created = 0,
    this.updated = 0,
    this.skipped = 0,
    this.skippedSensitive = 0,
    this.truncated = false,
  });

  factory FaqExtractResult.fromJson(Map<String, dynamic> json) =>
      FaqExtractResult(
        sourceType: asString(json['sourceType'], 'local_rule'),
        notice: asString(json['notice']),
        scannedConversations: asInt(json['scannedConversations']),
        scannedPairs: asInt(json['scannedPairs']),
        created: asInt(json['created']),
        updated: asInt(json['updated']),
        skipped: asInt(json['skipped']),
        skippedSensitive: asInt(json['skippedSensitive']),
        truncated: asBool(json['truncated']),
      );
}

/// AI 知识自学每日自动提炼配置（服务端 v4.9.9，仅管理员；
/// 默认关闭，开启后到点由通知轮询懒扫描提炼待审核候选，
/// 绝不自动发布）。
class AiLearningConfig {
  final bool enabled;
  final String runTime; // HH:MM，工作时间时区
  final int days; // 回看天数 1–30
  final String updatedBy;
  final String? updatedAt;

  const AiLearningConfig({
    this.enabled = false,
    this.runTime = '02:00',
    this.days = 7,
    this.updatedBy = '',
    this.updatedAt,
  });

  factory AiLearningConfig.fromJson(Map<String, dynamic> json) =>
      AiLearningConfig(
        enabled: asBool(json['enabled']),
        runTime: asString(json['runTime'], '02:00'),
        days: asInt(json['days'], 7),
        updatedBy: asString(json['updatedBy']),
        updatedAt: asNullableString(json['updatedAt']),
      );
}

/// AI 知识自学一次运行记录（手动/自动，含来源标注与
/// 敏感跳过计数；失败时 notice 记说明）。
class AiLearningRun {
  final int id;
  final String runDate;
  final String trigger; // manual | auto
  final String sourceType; // model | local_rule
  final int scannedConversations;
  final int scannedPairs;
  final int created;
  final int updated;
  final int skipped;
  final int skippedSensitive;
  final String notice;
  final String createdAt;

  const AiLearningRun({
    this.id = 0,
    this.runDate = '',
    this.trigger = 'manual',
    this.sourceType = 'local_rule',
    this.scannedConversations = 0,
    this.scannedPairs = 0,
    this.created = 0,
    this.updated = 0,
    this.skipped = 0,
    this.skippedSensitive = 0,
    this.notice = '',
    this.createdAt = '',
  });

  factory AiLearningRun.fromJson(Map<String, dynamic> json) => AiLearningRun(
    id: asInt(json['id']),
    runDate: asString(json['runDate']),
    trigger: asString(json['trigger'], 'manual'),
    sourceType: asString(json['sourceType'], 'local_rule'),
    scannedConversations: asInt(json['scannedConversations']),
    scannedPairs: asInt(json['scannedPairs']),
    created: asInt(json['created']),
    updated: asInt(json['updated']),
    skipped: asInt(json['skipped']),
    skippedSensitive: asInt(json['skippedSensitive']),
    notice: asString(json['notice']),
    createdAt: asString(json['createdAt']),
  );

  String get triggerLabel => trigger == 'auto' ? '自动' : '手动';

  String get sourceLabel => sourceType == 'model' ? '大模型提炼' : '本地规则提炼';
}

/// AI 知识自学状态（配置、最近 7 次运行记录、待审核候选数、
/// 未匹配待处理数与大模型配置状态；未配置大模型时
/// sourceNote 明示本地规则提炼非 AI 生成）。
class AiLearningStatus {
  final AiLearningConfig config;
  final List<AiLearningRun> runs;
  final int pendingCandidates;
  final int unmatchedPending;
  final bool modelConfigured;
  final String sourceNote;

  const AiLearningStatus({
    this.config = const AiLearningConfig(),
    this.runs = const [],
    this.pendingCandidates = 0,
    this.unmatchedPending = 0,
    this.modelConfigured = false,
    this.sourceNote = '',
  });

  factory AiLearningStatus.fromJson(Map<String, dynamic> json) {
    final config = json['config'] is Map
        ? Map<String, dynamic>.from(json['config'] as Map)
        : const <String, dynamic>{};
    return AiLearningStatus(
      config: AiLearningConfig.fromJson(config),
      runs: asMapList(json['runs']).map(AiLearningRun.fromJson).toList(),
      pendingCandidates: asInt(json['pendingCandidates']),
      unmatchedPending: asInt(json['unmatchedPending']),
      modelConfigured: asBool(json['modelConfigured']),
      sourceNote: asString(json['sourceNote']),
    );
  }
}
