/// AI 流程编排模型（客户端 v0.35.0 候选对齐服务端
/// v4.9.19 候选，未推送）：引导流程节点链
/// （listAiFlows 每条 nodeChain）、保存前校验
/// （validateAiFlow，仅管理员）、试运行 dry-run
/// （dryRunAiFlow，仅管理员，标注「试运行，未发送」）、
/// 渠道级 AI 配置（getChannelAiConfig 登录客服只读、
/// saveChannelAiConfig 仅管理员）。
///
/// 口径如实：现有流程是线性编号步骤（无分支/跳转
/// 字段），节点链按真实结构呈现触发→编号步骤→结束、
/// 每步可转人工，linear=true、branchSupported=false
/// 与服务端 note 照单展示，不硬造分支。试运行绝不
/// 真发消息/执行动作卡，actionCards.willExecute 恒
/// false。渠道 AI 模式/转人工阈值的配置值、生效值与
/// 来源（channel 渠道独立配置 / global 沿用全局）
/// 分开明示；未知枚举原文兼容不冒充。旧服务端无
/// nodeChain/新 action 时按空兼容、界面如实提示。
library;

import 'json_helpers.dart';

/// AI 接待模式中文：inherit 沿用全局（仅渠道配置）、
/// always 始终 / offline 仅离线 / off 关闭；未知原文。
String aiModeLabel(String mode) => switch (mode) {
  'inherit' => '沿用全局',
  'always' => '始终由 AI 接待',
  'offline' => '仅离线时由 AI 接待',
  'off' => '关闭 AI 接待',
  _ => mode,
};

/// 配置来源中文：channel 渠道独立配置 / global 沿用
/// 全局；未知原文兼容。
String aiConfigSourceLabel(String source) => switch (source) {
  'channel' => '渠道独立配置',
  'global' => '沿用全局',
  _ => source,
};

/// 转人工阈值文案（0–0.9 小数，知识问题重叠率低于
/// 此值且匹配分<10 判低置信转人工）；null=沿用全局。
String aiThresholdLabel(double? threshold) =>
    threshold == null ? '沿用全局' : threshold.toStringAsFixed(2);

/// 节点链一个节点：trigger 触发条件 / step 编号步骤 /
/// handoff 转人工 / end 结束；未知 kind 原文兼容。
class AiFlowNode {
  final String id;
  final String kind;
  final String label;
  final String detail;
  final int stepIndex;
  const AiFlowNode({
    this.id = '',
    this.kind = '',
    this.label = '',
    this.detail = '',
    this.stepIndex = 0,
  });
  factory AiFlowNode.fromJson(Map<String, dynamic> j) => AiFlowNode(
    id: asString(j['id']),
    kind: asString(j['kind']),
    label: asString(j['label']),
    detail: asString(j['detail']),
    stepIndex: asInt(j['stepIndex']),
  );

  String get kindLabel => switch (kind) {
    'trigger' => '触发条件',
    'step' => '步骤',
    'handoff' => '转人工',
    'end' => '结束',
    _ => kind,
  };
}

/// 节点链一条连线（from/to 为节点 id，label 出口说明）。
class AiFlowEdge {
  final String from;
  final String to;
  final String label;
  const AiFlowEdge({this.from = '', this.to = '', this.label = ''});
  factory AiFlowEdge.fromJson(Map<String, dynamic> j) => AiFlowEdge(
    from: asString(j['from']),
    to: asString(j['to']),
    label: asString(j['label']),
  );
  Map<String, dynamic> toJson() => {
    'from': from,
    'to': to,
    if (label.isNotEmpty) 'label': label,
  };
}

/// 流程节点链：线性编号步骤无分支，note 照单展示。
class AiFlowNodeChain {
  final List<AiFlowNode> nodes;
  final List<AiFlowEdge> edges;
  final bool linear;
  final bool branchSupported;
  final String note;
  const AiFlowNodeChain({
    this.nodes = const [],
    this.edges = const [],
    this.linear = true,
    this.branchSupported = false,
    this.note = '',
  });
  factory AiFlowNodeChain.fromJson(Map<String, dynamic> j) => AiFlowNodeChain(
    nodes: asMapList(j['nodes']).map(AiFlowNode.fromJson).toList(),
    edges: asMapList(j['edges']).map(AiFlowEdge.fromJson).toList(),
    linear: asBool(j['linear'], true),
    branchSupported: asBool(j['branchSupported']),
    note: asString(j['note']),
  );

  bool get isEmpty => nodes.isEmpty;

  AiFlowNode? nodeById(String id) {
    for (final n in nodes) {
      if (n.id == id) return n;
    }
    return null;
  }

  /// 节点显示名：label 优先，缺失退 id 原文。
  String nodeLabel(String id) {
    final n = nodeById(id);
    if (n == null) return id;
    return n.label.isNotEmpty ? n.label : n.id;
  }

  /// 主链一行：触发→各步→结束（转人工为每步出口，
  /// 单独明示不混进主链顺序）。
  String get mainChainLabel => nodes
      .where((n) => n.kind != 'handoff')
      .map((n) => n.label.isNotEmpty ? n.label : n.id)
      .join(' → ');

  /// 结构口径一行：线性/分支支持如实明示。
  String get structureLabel =>
      '${linear ? '线性编号步骤' : '非线性结构'} · '
      '${branchSupported ? '支持分支' : '不支持分支/跳转'}';
}

/// 保存前校验一条问题：code 机器码、severity
/// error 错误（拦保存）/ warning 提醒、message 中文
/// 说明、nodeId 关联节点（可空）。
class AiFlowValidationIssue {
  final String code;
  final String severity;
  final String message;
  final String nodeId;
  const AiFlowValidationIssue({
    this.code = '',
    this.severity = 'error',
    this.message = '',
    this.nodeId = '',
  });
  factory AiFlowValidationIssue.fromJson(Map<String, dynamic> j) =>
      AiFlowValidationIssue(
        code: asString(j['code']),
        severity: asString(j['severity'], 'error'),
        message: asString(j['message']),
        nodeId: asString(j['nodeId']),
      );

  bool get isError => severity == 'error';
  String get severityLabel => switch (severity) {
    'error' => '错误',
    'warning' => '提醒',
    _ => severity,
  };
}

/// validateAiFlow 结果：valid=false 时 issues 逐项
/// 明示、保存会被服务端拒绝；nodeChain 为草稿链。
class AiFlowValidation {
  final bool valid;
  final List<AiFlowValidationIssue> issues;
  final AiFlowNodeChain? nodeChain;
  const AiFlowValidation({
    this.valid = false,
    this.issues = const [],
    this.nodeChain,
  });
  factory AiFlowValidation.fromJson(Map<String, dynamic> j) => AiFlowValidation(
    valid: asBool(j['valid']),
    issues: asMapList(j['issues']).map(AiFlowValidationIssue.fromJson).toList(),
    nodeChain: j['nodeChain'] is Map
        ? AiFlowNodeChain.fromJson(asMap(j['nodeChain']))
        : null,
  );

  List<AiFlowValidationIssue> get errors =>
      issues.where((i) => i.isError).toList();
  List<AiFlowValidationIssue> get warnings =>
      issues.where((i) => !i.isError).toList();
}

/// 试运行生效配置（渠道独立或沿用全局，来源明示）。
class AiDryRunEffective {
  final String aiMode; // always | offline | off
  final String aiModeSource; // channel | global
  final double handoffThreshold;
  final String thresholdSource; // channel | global
  const AiDryRunEffective({
    this.aiMode = '',
    this.aiModeSource = '',
    this.handoffThreshold = 0.3,
    this.thresholdSource = '',
  });
  factory AiDryRunEffective.fromJson(Map<String, dynamic> j) =>
      AiDryRunEffective(
        aiMode: asString(j['aiMode']),
        aiModeSource: asString(j['aiModeSource']),
        handoffThreshold: asDouble(j['handoffThreshold'], 0.3),
        thresholdSource: asString(j['thresholdSource']),
      );

  String get label =>
      'AI 模式 ${aiModeLabel(aiMode)}'
      '（${aiConfigSourceLabel(aiModeSource)}） · '
      '转人工阈值 ${aiThresholdLabel(handoffThreshold)}'
      '（${aiConfigSourceLabel(thresholdSource)}）';
}

/// 试运行一个判定阶段（渠道配置/转人工意图/动作卡
/// 识别/流程命中/知识检索/结论），hit 与原因照单展示。
class AiDryRunStage {
  final String stage;
  final String label;
  final bool hit;
  final String reason;
  final String detail;
  const AiDryRunStage({
    this.stage = '',
    this.label = '',
    this.hit = false,
    this.reason = '',
    this.detail = '',
  });
  factory AiDryRunStage.fromJson(Map<String, dynamic> j) => AiDryRunStage(
    stage: asString(j['stage']),
    label: asString(j['label']),
    hit: asBool(j['hit']),
    reason: asString(j['reason']),
    detail: asString(j['detail']),
  );

  String get displayLabel => label.isNotEmpty ? label : stage;
}

/// 试运行命中的流程（草稿试运行时 id=0）。
class AiDryRunMatchedFlow {
  final int id;
  final String name;
  final String keyword;
  const AiDryRunMatchedFlow({this.id = 0, this.name = '', this.keyword = ''});
  factory AiDryRunMatchedFlow.fromJson(Map<String, dynamic> j) =>
      AiDryRunMatchedFlow(
        id: asInt(j['id']),
        name: asString(j['name']),
        keyword: asString(j['keyword']),
      );
}

/// 试运行知识检索最相关条目（置信只分强/弱/无）。
class AiDryRunKnowledge {
  final int id;
  final String question;
  final int score;
  final int questionOverlap;
  final int queryTokens;
  final String confidence; // strong | weak | none
  const AiDryRunKnowledge({
    this.id = 0,
    this.question = '',
    this.score = 0,
    this.questionOverlap = 0,
    this.queryTokens = 0,
    this.confidence = '',
  });
  factory AiDryRunKnowledge.fromJson(Map<String, dynamic> j) =>
      AiDryRunKnowledge(
        id: asInt(j['id']),
        question: asString(j['question']),
        score: asInt(j['score']),
        questionOverlap: asInt(j['questionOverlap']),
        queryTokens: asInt(j['queryTokens']),
        confidence: asString(j['confidence']),
      );

  String get confidenceLabel => switch (confidence) {
    'strong' => '依据强',
    'weak' => '依据弱（低置信）',
    'none' => '无依据',
    _ => confidence,
  };
}

/// 试运行将生成的动作卡（willExecute 恒 false，
/// 试运行不生成、不执行，参数已脱敏）。
class AiDryRunActionCard {
  final String type;
  final String paramSummary;
  final String basis;
  final bool willExecute;
  const AiDryRunActionCard({
    this.type = '',
    this.paramSummary = '',
    this.basis = '',
    this.willExecute = false,
  });
  factory AiDryRunActionCard.fromJson(Map<String, dynamic> j) =>
      AiDryRunActionCard(
        type: asString(j['type']),
        paramSummary: asString(j['paramSummary']),
        basis: asString(j['basis']),
        willExecute: asBool(j['willExecute']),
      );

  String get typeLabel => switch (type) {
    'create_ticket' => '建工单',
    'add_tags' => '打标签',
    'query_ticket_status' => '查工单状态',
    'record_customer_info' => '记客户信息',
    'query_order_logistics' => '查订单物流',
    _ => type,
  };
}

/// dryRunAiFlow 结果：隔离模拟，label/note 明示
/// 「试运行，未发送」；wouldReply 为将回复预览
/// （大模型已配置时真实回复可能改写，服务端
/// stages.detail 明示，客户端照单展示不冒充）。
class AiFlowDryRun {
  final bool dryRun;
  final String label;
  final String maskedMessage;
  final String channel;
  final AiDryRunEffective effective;
  final List<AiDryRunStage> stages;
  final String wouldReply;
  final bool wouldTransfer;
  final String handoffReason;
  final AiDryRunMatchedFlow? matchedFlow;
  final AiDryRunKnowledge? knowledge;
  final List<AiDryRunActionCard> actionCards;
  final AiFlowNodeChain? nodeChain;
  final String note;
  const AiFlowDryRun({
    this.dryRun = true,
    this.label = '试运行，未发送',
    this.maskedMessage = '',
    this.channel = '',
    this.effective = const AiDryRunEffective(),
    this.stages = const [],
    this.wouldReply = '',
    this.wouldTransfer = false,
    this.handoffReason = '',
    this.matchedFlow,
    this.knowledge,
    this.actionCards = const [],
    this.nodeChain,
    this.note = '',
  });
  factory AiFlowDryRun.fromJson(Map<String, dynamic> j) => AiFlowDryRun(
    dryRun: asBool(j['dryRun'], true),
    label: asString(j['label'], '试运行，未发送'),
    maskedMessage: asString(j['maskedMessage']),
    channel: asString(j['channel']),
    effective: AiDryRunEffective.fromJson(asMap(j['effective'])),
    stages: asMapList(j['stages']).map(AiDryRunStage.fromJson).toList(),
    wouldReply: asString(j['wouldReply']),
    wouldTransfer: asBool(j['wouldTransfer']),
    handoffReason: asString(j['handoffReason']),
    matchedFlow: j['matchedFlow'] is Map
        ? AiDryRunMatchedFlow.fromJson(asMap(j['matchedFlow']))
        : null,
    knowledge: j['knowledge'] is Map
        ? AiDryRunKnowledge.fromJson(asMap(j['knowledge']))
        : null,
    actionCards: asMapList(
      j['actionCards'],
    ).map(AiDryRunActionCard.fromJson).toList(),
    nodeChain: j['nodeChain'] is Map
        ? AiFlowNodeChain.fromJson(asMap(j['nodeChain']))
        : null,
    note: asString(j['note']),
  );

  /// 结论一行：是否转人工 + 原因。
  String get outcomeLabel => wouldTransfer
      ? '将转人工${handoffReason.isEmpty ? '' : '（$handoffReason）'}'
      : '将由 AI/流程自动回复，不转人工';
}

/// getChannelAiConfig 全局值。
class ChannelAiGlobal {
  final String aiMode; // always | offline | off
  final double handoffThreshold;
  const ChannelAiGlobal({this.aiMode = '', this.handoffThreshold = 0.3});
  factory ChannelAiGlobal.fromJson(Map<String, dynamic> j) => ChannelAiGlobal(
    aiMode: asString(j['aiMode']),
    handoffThreshold: asDouble(j['handoffThreshold'], 0.3),
  );
}

/// getChannelAiConfig 单渠道：配置值（aiMode inherit=
/// 沿用全局、handoffThreshold null=沿用全局）、生效值
/// 与来源分开明示。
class ChannelAiConfigItem {
  final String channel;
  final bool enabled;
  final String aiMode; // inherit | always | offline | off
  final String effectiveAiMode;
  final String aiModeSource; // channel | global
  final double? handoffThreshold;
  final double effectiveHandoffThreshold;
  final String thresholdSource; // channel | global
  const ChannelAiConfigItem({
    this.channel = '',
    this.enabled = true,
    this.aiMode = 'inherit',
    this.effectiveAiMode = '',
    this.aiModeSource = '',
    this.handoffThreshold,
    this.effectiveHandoffThreshold = 0.3,
    this.thresholdSource = '',
  });
  factory ChannelAiConfigItem.fromJson(Map<String, dynamic> j) =>
      ChannelAiConfigItem(
        channel: asString(j['channel']),
        enabled: asBool(j['enabled'], true),
        aiMode: asString(j['aiMode'], 'inherit'),
        effectiveAiMode: asString(j['effectiveAiMode']),
        aiModeSource: asString(j['aiModeSource']),
        handoffThreshold: asNullableDouble(j['handoffThreshold']),
        effectiveHandoffThreshold: asDouble(
          j['effectiveHandoffThreshold'],
          0.3,
        ),
        thresholdSource: asString(j['thresholdSource']),
      );

  String get aiModeLine =>
      'AI 模式：配置 ${aiModeLabel(aiMode)} · '
      '生效 ${aiModeLabel(effectiveAiMode)}'
      '（${aiConfigSourceLabel(aiModeSource)}）';
  String get thresholdLine =>
      '转人工阈值：配置 ${aiThresholdLabel(handoffThreshold)} · '
      '生效 ${aiThresholdLabel(effectiveHandoffThreshold)}'
      '（${aiConfigSourceLabel(thresholdSource)}）';
}

/// getChannelAiConfig 结果：canEdit 认服务端下发
/// （管理员 true、普通客服只读 false），客户端不
/// 自行放宽。
class ChannelAiConfig {
  final ChannelAiGlobal global;
  final List<ChannelAiConfigItem> items;
  final bool canEdit;
  const ChannelAiConfig({
    this.global = const ChannelAiGlobal(),
    this.items = const [],
    this.canEdit = false,
  });
  factory ChannelAiConfig.fromJson(Map<String, dynamic> j) => ChannelAiConfig(
    global: ChannelAiGlobal.fromJson(asMap(j['global'])),
    items: asMapList(j['items']).map(ChannelAiConfigItem.fromJson).toList(),
    canEdit: asBool(j['canEdit']),
  );
}

/// saveChannelAiConfig 结果：保存后生效值与来源。
class ChannelAiConfigSaved {
  final String channel;
  final String effectiveAiMode;
  final String aiModeSource;
  final double effectiveHandoffThreshold;
  final String thresholdSource;
  const ChannelAiConfigSaved({
    this.channel = '',
    this.effectiveAiMode = '',
    this.aiModeSource = '',
    this.effectiveHandoffThreshold = 0.3,
    this.thresholdSource = '',
  });
  factory ChannelAiConfigSaved.fromJson(Map<String, dynamic> j) =>
      ChannelAiConfigSaved(
        channel: asString(j['channel']),
        effectiveAiMode: asString(j['effectiveAiMode']),
        aiModeSource: asString(j['aiModeSource']),
        effectiveHandoffThreshold: asDouble(
          j['effectiveHandoffThreshold'],
          0.3,
        ),
        thresholdSource: asString(j['thresholdSource']),
      );

  String get label =>
      '「$channel」渠道 AI 配置已保存：生效模式 '
      '${aiModeLabel(effectiveAiMode)}'
      '（${aiConfigSourceLabel(aiModeSource)}），'
      '转人工阈值 ${aiThresholdLabel(effectiveHandoffThreshold)}'
      '（${aiConfigSourceLabel(thresholdSource)}）';
}
