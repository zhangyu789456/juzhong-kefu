/// 自动化与知识组模型：触发器试运行、AI 引导流程、
/// 知识图片上传、链接预览（服务端 v4.9.8）。
library;

import 'ai_flow_orchestration.dart';
import 'json_helpers.dart';

class TriggerPreviewConditionStat {
  final String label;
  final int hit;
  const TriggerPreviewConditionStat({this.label = '', this.hit = 0});
  factory TriggerPreviewConditionStat.fromJson(Map<String, dynamic> j) =>
      TriggerPreviewConditionStat(
        label: asString(j['label']),
        hit: asInt(j['hit']),
      );
}

class TriggerPreviewSample {
  final int conversationId;
  final String visitorName;
  final String channel;
  final String status;
  final List<String> matchedConditions;
  final String lastVisitorMessage;
  const TriggerPreviewSample({
    this.conversationId = 0,
    this.visitorName = '',
    this.channel = '',
    this.status = '',
    this.matchedConditions = const [],
    this.lastVisitorMessage = '',
  });
  factory TriggerPreviewSample.fromJson(Map<String, dynamic> j) =>
      TriggerPreviewSample(
        conversationId: asInt(j['conversationId']),
        visitorName: asString(j['visitorName']),
        channel: asString(j['channel']),
        status: asString(j['status']),
        matchedConditions: asStringList(j['matchedConditions']),
        lastVisitorMessage: asString(j['lastVisitorMessage']),
      );
}

/// previewTriggerRule 结果：零副作用模拟，不保存规则。
class TriggerPreviewResult {
  final int scanned;
  final int totalConversations;
  final int matched;
  final int sampleLimit;
  final List<TriggerPreviewConditionStat> conditionStats;
  final List<TriggerPreviewSample> samples;
  final List<String> actionSummaries;
  final List<String> warnings;
  const TriggerPreviewResult({
    this.scanned = 0,
    this.totalConversations = 0,
    this.matched = 0,
    this.sampleLimit = 100,
    this.conditionStats = const [],
    this.samples = const [],
    this.actionSummaries = const [],
    this.warnings = const [],
  });
  factory TriggerPreviewResult.fromJson(Map<String, dynamic> j) =>
      TriggerPreviewResult(
        scanned: asInt(j['scanned']),
        totalConversations: asInt(j['totalConversations']),
        matched: asInt(j['matched']),
        sampleLimit: asInt(j['sampleLimit'], 100),
        conditionStats: asMapList(
          j['conditionStats'],
        ).map(TriggerPreviewConditionStat.fromJson).toList(),
        samples: asMapList(
          j['samples'],
        ).map(TriggerPreviewSample.fromJson).toList(),
        actionSummaries: asStringList(j['actionSummaries']),
        warnings: asStringList(j['warnings']),
      );
}

class AiFlowStep {
  final String title;
  final String body;
  const AiFlowStep({this.title = '', this.body = ''});
  factory AiFlowStep.fromJson(Map<String, dynamic> j) =>
      AiFlowStep(title: asString(j['title']), body: asString(j['body']));
  Map<String, dynamic> toJson() => {'title': title, 'body': body};
}

/// AI 引导流程（仅管理员维护；访客命中关键词按编号步骤回复）。
class AiFlow {
  final int id;
  final String name;
  final List<String> triggerKeywords;
  final List<AiFlowStep> steps;
  final bool enabled;
  final int sortOrder;
  final int hits;

  /// 节点链（服务端 v4.9.19 候选 listAiFlows 每条
  /// 新增）：线性编号步骤无分支，note 照单展示；
  /// 旧服务端缺失为 null，界面明示无节点链数据。
  final AiFlowNodeChain? nodeChain;
  const AiFlow({
    this.id = 0,
    this.name = '',
    this.triggerKeywords = const [],
    this.steps = const [],
    this.enabled = true,
    this.sortOrder = 0,
    this.hits = 0,
    this.nodeChain,
  });
  factory AiFlow.fromJson(Map<String, dynamic> j) => AiFlow(
    id: asInt(j['id']),
    name: asString(j['name']),
    triggerKeywords: asStringList(j['triggerKeywords']),
    steps: asMapList(j['steps']).map(AiFlowStep.fromJson).toList(),
    enabled: asBool(j['enabled'], true),
    sortOrder: asInt(j['sortOrder']),
    hits: asInt(j['hits']),
    nodeChain: j['nodeChain'] is Map
        ? AiFlowNodeChain.fromJson(asMap(j['nodeChain']))
        : null,
  );
}

/// getAiFlowStats 单条流程效果统计（服务端 v4.9.12 候选，仅管理员）。
/// completionRate 无运行样本时为 null，界面明示暂无样本不拿 0 冒充；
/// topStuckStep 为 0 表示暂无卡点记录。
class AiFlowStatItem {
  final int flowId;
  final String flowName;
  final int runs;
  final int completed;
  final int stuck;
  final int transferred;
  final int inProgress;
  final double? completionRate;
  final int topStuckStep;
  final DateTime? lastRunAt;
  const AiFlowStatItem({
    this.flowId = 0,
    this.flowName = '',
    this.runs = 0,
    this.completed = 0,
    this.stuck = 0,
    this.transferred = 0,
    this.inProgress = 0,
    this.completionRate,
    this.topStuckStep = 0,
    this.lastRunAt,
  });
  factory AiFlowStatItem.fromJson(Map<String, dynamic> j) => AiFlowStatItem(
    flowId: asInt(j['flowId']),
    flowName: asString(j['flowName']),
    runs: asInt(j['runs']),
    completed: asInt(j['completed']),
    stuck: asInt(j['stuck']),
    transferred: asInt(j['transferred']),
    inProgress: asInt(j['inProgress']),
    completionRate: asNullableDouble(j['completionRate']),
    topStuckStep: asInt(j['topStuckStep']),
    lastRunAt: asDateTime(j['lastRunAt']),
  );

  /// 完成率文案：无样本明示暂无样本，不显示 0%。
  String get completionRateLabel => completionRate == null
      ? '完成率暂无样本'
      : '完成率 ${completionRate!.toStringAsFixed(1)}%';
}

/// getAiFlowStats 最近运行记录（不含访客原文）。
class AiFlowRunRecord {
  final int id;
  final int flowId;
  final String flowName;
  final int conversationId;
  final String matchedKeyword;
  final int totalSteps;
  final int currentStep;
  final int stuckStep;
  final String status;
  final DateTime? createdAt;
  final DateTime? updatedAt;
  const AiFlowRunRecord({
    this.id = 0,
    this.flowId = 0,
    this.flowName = '',
    this.conversationId = 0,
    this.matchedKeyword = '',
    this.totalSteps = 0,
    this.currentStep = 0,
    this.stuckStep = 0,
    this.status = '',
    this.createdAt,
    this.updatedAt,
  });
  factory AiFlowRunRecord.fromJson(Map<String, dynamic> j) => AiFlowRunRecord(
    id: asInt(j['id']),
    flowId: asInt(j['flowId']),
    flowName: asString(j['flowName']),
    conversationId: asInt(j['conversationId']),
    matchedKeyword: asString(j['matchedKeyword']),
    totalSteps: asInt(j['totalSteps']),
    currentStep: asInt(j['currentStep']),
    stuckStep: asInt(j['stuckStep']),
    status: asString(j['status']),
    createdAt: asDateTime(j['createdAt']),
    updatedAt: asDateTime(j['updatedAt']),
  );

  String get statusLabel => switch (status) {
    'started' => '已开始',
    'progressing' => '推进中',
    'stuck' => '卡住',
    'completed' => '已完成',
    'transferred' => '已转人工',
    'superseded' => '已被新流程取代',
    _ => status.isEmpty ? '未知状态' : status,
  };
}

/// getAiFlowStats 结果：每条统计 + 总计 + 最近 20 次运行 + 口径说明。
/// 已删除流程的运行只进总计与最近记录（服务端口径，note 照单展示）。
class AiFlowStats {
  final List<AiFlowStatItem> items;
  final int totalRuns;
  final int totalCompleted;
  final int totalStuck;
  final int totalTransferred;
  final double? totalCompletionRate;
  final List<AiFlowRunRecord> recentRuns;
  final String note;
  const AiFlowStats({
    this.items = const [],
    this.totalRuns = 0,
    this.totalCompleted = 0,
    this.totalStuck = 0,
    this.totalTransferred = 0,
    this.totalCompletionRate,
    this.recentRuns = const [],
    this.note = '',
  });
  factory AiFlowStats.fromJson(Map<String, dynamic> j) {
    final t = asMap(j['totals']);
    return AiFlowStats(
      items: asMapList(j['items']).map(AiFlowStatItem.fromJson).toList(),
      totalRuns: asInt(t['runs']),
      totalCompleted: asInt(t['completed']),
      totalStuck: asInt(t['stuck']),
      totalTransferred: asInt(t['transferred']),
      totalCompletionRate: asNullableDouble(t['completionRate']),
      recentRuns: asMapList(
        j['recentRuns'],
      ).map(AiFlowRunRecord.fromJson).toList(),
      note: asString(j['note']),
    );
  }

  AiFlowStatItem? statFor(int flowId) {
    for (final it in items) {
      if (it.flowId == flowId) return it;
    }
    return null;
  }

  String get totalCompletionRateLabel => totalCompletionRate == null
      ? '完成率暂无样本'
      : '完成率 ${totalCompletionRate!.toStringAsFixed(1)}%';
}

/// uploadKnowledgeImage 结果：imageUrl 随 saveKnowledge 保存，
/// imagePreviewUrl 仅现签预览。
class KnowledgeImageUpload {
  final String imageUrl;
  final String imagePreviewUrl;
  const KnowledgeImageUpload({this.imageUrl = '', this.imagePreviewUrl = ''});
  factory KnowledgeImageUpload.fromJson(Map<String, dynamic> j) =>
      KnowledgeImageUpload(
        imageUrl: asString(j['imageUrl']),
        imagePreviewUrl: asString(j['imagePreviewUrl']),
      );
}

/// getLinkPreview 结果：ok=false 时只显示原链接，不编造标题。
class LinkPreview {
  final bool ok;
  final String url;
  final String host;
  final String title;
  final String description;
  final String image;
  const LinkPreview({
    this.ok = false,
    this.url = '',
    this.host = '',
    this.title = '',
    this.description = '',
    this.image = '',
  });
  factory LinkPreview.fromJson(Map<String, dynamic> j) => LinkPreview(
    ok: asBool(j['ok']),
    url: asString(j['url']),
    host: asString(j['host']),
    title: asString(j['title']),
    description: asString(j['description']),
    image: asString(j['image']),
  );
}

/// 从文本提取第一个 http/https 链接（与网页端同口径：首个链接）。
String? firstUrlInText(String text) {
  final m = RegExp(r'https?://[^\s<>"，。；、）】]+').firstMatch(text);
  if (m == null) return null;
  var url = m.group(0)!;
  while (url.isNotEmpty && '.,;:!?'.contains(url[url.length - 1])) {
    url = url.substring(0, url.length - 1);
  }
  return url.isEmpty ? null : url;
}
