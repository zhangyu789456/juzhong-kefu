/// AI 判定依据审计链模型（客户端 v0.26.0 候选对齐
/// 服务端 v4.9.10，v0.29.0 候选补服务端 v4.9.13 动作卡
/// 审计结果与 action_card 来源，v0.30.0 候选补服务端
/// v4.9.14 记客户信息 toolName 中文标注；审计无新
/// 枚举，outcome 复用 action_*；v0.32.0 候选补
/// 服务端 v4.9.16 查订单物流只读审计标注
/// （outcome=action_readonly、toolName 认实际工具或
/// query_order_logistics）；v0.33.0 候选补服务端
/// v4.9.17 候选图片识别审计（outcome=
/// image_recognition、sourceType=image_ocr、
/// toolName=ocr_webhook，判定链 kind=
/// image_recognition、title=「图片识别」）；
/// v0.34.0 候选补服务端 v4.9.18 双向实时互译审计
/// （outcome=translation、sourceType=translation，
/// 中文标注「实时互译」）；v0.35.0 候选补服务端
/// v4.9.19 流程编排审计（outcome=flow_validation
/// 流程校验 / flow_dry_run 流程试运行 /
/// channel_ai_config 渠道 AI 配置，sourceType=
/// admin_config 管理员配置；三者 conversationId=0
/// 单独标注不混真实会话，未知 outcome/sourceType
/// 原文兼容）；
/// v0.31.0 候选补
/// 服务端 v4.9.15 判定链 getAiDecisionChain，见
/// 本文件 AiDecisionChain）：本会话每次
/// AI 接待判定的结果、引用来源、命中知识条目、置信
/// 强弱、匹配分、工具成败、模型状态与转人工原因。
/// 客服登录可见、访客不可见；不含访客原文与工具
/// 参数/结果。置信只分强/弱/无、认知识检索重叠口径，
/// 不编造模型自报百分比；未配置大模型时模型状态为
/// 本地降级或未调用，不冒充 AI 生成。
library;

import 'json_helpers.dart';

/// 一条 AI 判定记录。
class AiDecisionLog {
  final int id;
  final int visitorMessageId;

  /// answered | transferred | action_pending | action_confirmed
  /// | action_rejected | action_executed | action_failed
  /// | action_readonly（v4.9.13 动作卡事件）
  /// | action_recovered（v4.9.15 执行超时回收审计）
  /// | image_recognition（v4.9.17 图片识别事件）
  /// | translation（v4.9.18 实时互译事件）
  /// | flow_validation（v4.9.19 流程保存前校验）
  /// | flow_dry_run（v4.9.19 流程试运行，未发送）
  /// | channel_ai_config（v4.9.19 渠道 AI 配置变更）
  final String outcome;
  // knowledge | flow | none | action_card | image_ocr |
  // translation | admin_config（v4.9.19 管理员配置）
  final String sourceType;
  final String sourceRef;
  final int? knowledgeId;
  final String confidence; // strong | weak | none | ''
  final int matchScore;
  final int questionOverlap;
  final int queryTokens;
  final String toolName;
  final String toolStatus; // '' | success | failure | not_used
  final String modelStatus; // '' | model | local_fallback | not_called
  final String handoffReason;
  final DateTime? createdAt;

  const AiDecisionLog({
    this.id = 0,
    this.visitorMessageId = 0,
    this.outcome = 'answered',
    this.sourceType = 'none',
    this.sourceRef = '',
    this.knowledgeId,
    this.confidence = '',
    this.matchScore = 0,
    this.questionOverlap = 0,
    this.queryTokens = 0,
    this.toolName = '',
    this.toolStatus = '',
    this.modelStatus = '',
    this.handoffReason = '',
    this.createdAt,
  });

  factory AiDecisionLog.fromJson(Map<String, dynamic> json) => AiDecisionLog(
    id: asInt(json['id']),
    visitorMessageId: asInt(json['visitorMessageId']),
    outcome: asString(json['outcome'], 'answered'),
    sourceType: asString(json['sourceType'], 'none'),
    sourceRef: asString(json['sourceRef']),
    knowledgeId: asNullableInt(json['knowledgeId']),
    confidence: asString(json['confidence']),
    matchScore: asInt(json['matchScore']),
    questionOverlap: asInt(json['questionOverlap']),
    queryTokens: asInt(json['queryTokens']),
    toolName: asString(json['toolName']),
    toolStatus: asString(json['toolStatus']),
    modelStatus: asString(json['modelStatus']),
    handoffReason: asString(json['handoffReason']),
    createdAt: asDateTime(json['createdAt']),
  );

  bool get isTransferred => outcome == 'transferred';

  /// 是否动作卡审计事件（v4.9.13）。
  bool get isActionCard =>
      sourceType == 'action_card' || outcome.startsWith('action_');

  /// 是否图片识别审计事件（v4.9.17）：成功/失败/
  /// 未配置/限流/生成动作卡均落此 outcome，
  /// 摘要只落脱敏值不落识别原文。
  bool get isImageRecognition =>
      outcome == 'image_recognition' || sourceType == 'image_ocr';

  /// 是否实时互译审计事件（服务端 v4.9.18）：
  /// 访客消息/客服回复互译的成功、未配置、语言
  /// 不确定等结局均落此 outcome/sourceType。
  bool get isTranslation =>
      outcome == 'translation' || sourceType == 'translation';

  /// 是否流程编排审计事件（服务端 v4.9.19）：
  /// 校验/试运行/渠道 AI 配置，conversationId=0
  /// 单独标注，不混真实会话判定。
  bool get isFlowOrchestration =>
      outcome == 'flow_validation' ||
      outcome == 'flow_dry_run' ||
      outcome == 'channel_ai_config';

  String get outcomeLabel => switch (outcome) {
    'answered' => 'AI 已答',
    'transferred' => '转人工',
    'action_pending' => '动作卡待确认',
    'action_confirmed' => '动作卡已确认',
    'action_rejected' => '动作卡已拒绝',
    'action_executed' => '动作卡已执行',
    'action_failed' => '动作卡执行失败',
    'action_readonly' => '只读动作已执行',
    'action_recovered' => '动作卡超时回收',
    'image_recognition' => '图片识别',
    'translation' => '实时互译',
    'flow_validation' => '流程校验',
    'flow_dry_run' => '流程试运行（未发送）',
    'channel_ai_config' => '渠道 AI 配置',
    _ => outcome,
  };

  String get sourceTypeLabel => switch (sourceType) {
    'knowledge' => '知识库',
    'flow' => '引导流程',
    'action_card' => '办事动作卡',
    'image_ocr' => '图片识别（OCR Webhook）',
    'translation' => '实时互译',
    'admin_config' => '管理员配置',
    'none' => '无命中来源',
    '' => '无命中来源',
    // 未知来源原文兼容，不冒充无命中。
    _ => sourceType,
  };

  String get confidenceLabel => switch (confidence) {
    'strong' => '依据强',
    'weak' => '依据弱',
    'none' => '无依据',
    _ => '',
  };

  /// 依据强弱一行：置信 + 问题重叠/匹配分（无词数不硬凑）。
  String get confidenceDetail {
    final label = confidenceLabel;
    if (label.isEmpty) return '';
    if (queryTokens <= 0) return label;
    return '$label（问题重叠 $questionOverlap/$queryTokens，'
        '匹配分 $matchScore）';
  }

  String get modelLabel => switch (modelStatus) {
    'model' => '大模型作答',
    'local_fallback' => '本地知识匹配（大模型未配置或调用失败）',
    'not_called' => '未调用大模型',
    _ => '',
  };

  /// 工具名中文：动作卡事件的 toolName 是动作类型。
  String get toolNameLabel => switch (toolName) {
    'create_ticket' => '建工单',
    'add_tags' => '打标签',
    'query_ticket_status' => '查工单状态',
    'record_customer_info' => '记客户信息',
    'query_order_logistics' => '查订单物流',
    'ocr_webhook' => '图片识别 Webhook',
    _ => toolName,
  };

  String get toolLabel {
    final base = switch (toolStatus) {
      'success' => '工具调用成功',
      'failure' => '工具调用失败',
      'not_used' => '未用工具',
      _ => '',
    };
    if (base.isEmpty) return toolName.isEmpty ? '' : '工具：$toolNameLabel';
    return toolName.isEmpty ? base : '$base：$toolNameLabel';
  }

  /// 依据一行：来源标注 + 知识条目编号；无来源如实明示。
  String get sourceDetail {
    final base = sourceRef.isNotEmpty ? '依据：$sourceRef' : '依据：无命中来源';
    return knowledgeId != null ? '$base（知识条目 #$knowledgeId）' : base;
  }
}

/// AI 判定记录一页（最近 50 条，超限截断明示）。
class AiDecisionLogPage {
  final List<AiDecisionLog> items;
  final int total;
  final bool truncated;
  final int limit;
  final String note;

  const AiDecisionLogPage({
    this.items = const [],
    this.total = 0,
    this.truncated = false,
    this.limit = 50,
    this.note = '',
  });

  factory AiDecisionLogPage.fromJson(Map<String, dynamic> json) =>
      AiDecisionLogPage(
        items: asMapList(json['items']).map(AiDecisionLog.fromJson).toList(),
        total: asInt(json['total']),
        truncated: asBool(json['truncated']),
        limit: asInt(json['limit'], 50),
        note: asString(json['note']),
      );
}

/// AI 判定链一条记录（客户端 v0.31.0 候选对齐服务端
/// v4.9.15 候选 getAiDecisionChain）：把本会话的 AI
/// 判定、办事动作卡、引导流程运行、知识自学候选与
/// 动作卡执行回收按时刻串成一条时间线。字段照单
/// 展示服务端下发内容，客户端不编造置信百分比、
/// 不补写原因；旧服务端无此接口时由界面如实提示。
class AiDecisionChainItem {
  /// 服务端给的稳定键（去重/定位用，界面不展示）。
  final String key;

  /// decision | action_card | flow_run |
  /// learning_candidate | recovery |
  /// image_recognition（v4.9.17 图片识别）|
  /// translation（v4.9.18 实时互译）
  final String kind;

  /// 发生时刻（服务端 ISO 8601，界面按本地时区渲染）。
  final DateTime? at;
  final String title;
  final String detail;

  /// 来源标注（如知识库/本地规则识别（非 AI 生成））。
  final String sourceLabel;

  /// 置信原值：可能是 strong/weak/none 等枚举，
  /// 也可能是服务端下发的其它文本/数值，照单展示。
  final String confidence;
  final String reason;
  final String status;

  /// 关联记录编号（判定/动作卡/流程运行等），
  /// 服务端可能下发数字或字符串，统一按文本保存。
  final String refId;

  const AiDecisionChainItem({
    this.key = '',
    this.kind = 'decision',
    this.at,
    this.title = '',
    this.detail = '',
    this.sourceLabel = '',
    this.confidence = '',
    this.reason = '',
    this.status = '',
    this.refId = '',
  });

  factory AiDecisionChainItem.fromJson(Map<String, dynamic> json) =>
      AiDecisionChainItem(
        key: asString(json['key']),
        kind: asString(json['kind'], 'decision'),
        at: asDateTime(json['at']),
        title: asString(json['title']),
        detail: asString(json['detail']),
        sourceLabel: asString(json['sourceLabel']),
        confidence: asString(json['confidence']),
        reason: asString(json['reason']),
        status: asString(json['status']),
        refId: asString(json['refId']),
      );

  String get kindLabel => switch (kind) {
    'decision' => 'AI 判定',
    'action_card' => '办事动作卡',
    'flow_run' => '引导流程',
    'learning_candidate' => '知识自学候选',
    'recovery' => '动作卡回收',
    'image_recognition' => '图片识别',
    'translation' => '实时互译',
    _ => kind,
  };

  /// 服务端自由文本里的已知英文枚举补中文标注
  /// （查订单物流只读审计 action_readonly /
  /// query_order_logistics 等），已是中文则原样。
  static String localizeTokens(String text) => text
      .replaceAll('flow_validation', '流程校验')
      .replaceAll('flow_dry_run', '流程试运行（未发送）')
      .replaceAll('channel_ai_config', '渠道 AI 配置')
      .replaceAll('admin_config', '管理员配置')
      .replaceAll(RegExp(r'\btranslation\b'), '实时互译')
      .replaceAll('image_recognition', '图片识别')
      .replaceAll('image_ocr', '图片识别')
      .replaceAll('ocr_webhook', '图片识别 Webhook')
      .replaceAll('query_order_logistics', '查订单物流')
      .replaceAll('action_readonly', '只读动作已执行')
      .replaceAll('record_customer_info', '记客户信息')
      .replaceAll('query_ticket_status', '查工单状态')
      .replaceAll('create_ticket', '建工单')
      .replaceAll('add_tags', '打标签');

  /// 标题：服务端 title 优先（已知枚举补中文），
  /// 缺失时用 kind 中文名兜底。
  String get displayTitle =>
      title.isNotEmpty ? localizeTokens(title) : kindLabel;

  /// 详情：已知枚举补中文标注后展示。
  String get displayDetail => localizeTokens(detail);

  /// 置信中文：已知枚举翻译，未知原值照单展示不编造。
  String get confidenceLabel => switch (confidence) {
    'strong' => '依据强',
    'weak' => '依据弱',
    'none' => '无依据',
    'high' => '高',
    'medium' => '中',
    'low' => '低',
    _ => confidence,
  };

  /// 状态中文：已知枚举翻译，未知（含服务端已下发
  /// 中文）照单展示。服务端 v4.9.15 实测下发口径：
  /// decision/recovery 条目 status 为判定 outcome
  /// （answered/transferred/action_*，回收为
  /// action_recovered），action_card 为卡片状态，
  /// flow_run 为流程状态，learning_candidate 为
  /// 候选审核状态（pending/approved/rejected）。
  String get statusLabel => switch (status) {
    'pending' => '待确认',
    'executing' => '执行中',
    'executed' => '已执行',
    'rejected' => '已拒绝',
    'answered' => '已答',
    'transferred' => '转人工',
    'action_pending' => '动作卡待确认',
    'action_confirmed' => '动作卡已确认',
    'action_rejected' => '动作卡已拒绝',
    'action_executed' => '动作卡已执行',
    'action_failed' => '动作卡执行失败',
    'action_readonly' => '只读动作已执行',
    'action_recovered' => '已超时回收',
    'image_recognition' => '图片识别',
    'translation' => '实时互译',
    'flow_validation' => '流程校验',
    'flow_dry_run' => '流程试运行（未发送）',
    'channel_ai_config' => '渠道 AI 配置',
    'started' => '已开始',
    'progressing' => '进行中',
    'in_progress' => '进行中',
    'completed' => '已完成',
    'stuck' => '卡住',
    'superseded' => '已被取代',
    'approved' => '已批准',
    'dismissed' => '已忽略',
    'recovered' => '已回收',
    'failed' => '失败',
    'failure' => '失败',
    'success' => '成功',
    _ => status,
  };

  bool get isRecovery => kind == 'recovery';

  /// 是否图片识别条目（服务端 v4.9.17 kind=
  /// image_recognition，title=「图片识别」）。
  bool get isImageRecognition => kind == 'image_recognition';

  /// 是否实时互译条目（服务端 v4.9.18 kind=
  /// translation，title=「实时互译」）。
  bool get isTranslation => kind == 'translation';
}

/// AI 判定链一页（items/total/truncated/limit/note；
/// 服务端 v4.9.15 limit=100 最近 100 条，缺失时
/// 按 100 兜底，界面以服务端下发值为准）。
class AiDecisionChain {
  final List<AiDecisionChainItem> items;
  final int total;
  final bool truncated;
  final int limit;
  final String note;

  const AiDecisionChain({
    this.items = const [],
    this.total = 0,
    this.truncated = false,
    this.limit = 100,
    this.note = '',
  });

  factory AiDecisionChain.fromJson(Map<String, dynamic> json) =>
      AiDecisionChain(
        items: asMapList(
          json['items'],
        ).map(AiDecisionChainItem.fromJson).toList(),
        total: asInt(json['total']),
        truncated: asBool(json['truncated']),
        limit: asInt(json['limit'], 100),
        note: asString(json['note']),
      );

  /// 按 at 升序的时间线（无时刻的排最后；同时刻保持
  /// 服务端下发顺序，稳定排序不打乱同刻事件次序）。
  List<AiDecisionChainItem> get sortedItems {
    final indexed = items.asMap().entries.toList();
    indexed.sort((a, b) {
      final atA = a.value.at;
      final atB = b.value.at;
      if (atA == null && atB == null) return a.key.compareTo(b.key);
      if (atA == null) return 1;
      if (atB == null) return -1;
      final byTime = atA.compareTo(atB);
      return byTime != 0 ? byTime : a.key.compareTo(b.key);
    });
    return indexed.map((e) => e.value).toList();
  }
}

/// 是否为「旧服务端没有 getAiDecisionChain」的错误文案。
/// 服务端未知动作统一报「未知接口: 动作名」
/// （runner dispatch），个别部署也可能报「未知动作」。
bool isAiDecisionChainUnsupportedMessage(String message) =>
    (message.contains('未知接口') || message.contains('未知动作')) &&
    (message.contains('getAiDecisionChain') || !message.contains('AiDecision'));
