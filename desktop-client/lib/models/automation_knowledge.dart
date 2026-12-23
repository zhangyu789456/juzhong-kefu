/// 自动化与知识组模型：触发器试运行、AI 引导流程、
/// 知识图片上传、链接预览（服务端 v4.9.8）。
library;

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
  const AiFlow({
    this.id = 0,
    this.name = '',
    this.triggerKeywords = const [],
    this.steps = const [],
    this.enabled = true,
    this.sortOrder = 0,
    this.hits = 0,
  });
  factory AiFlow.fromJson(Map<String, dynamic> j) => AiFlow(
    id: asInt(j['id']),
    name: asString(j['name']),
    triggerKeywords: asStringList(j['triggerKeywords']),
    steps: asMapList(j['steps']).map(AiFlowStep.fromJson).toList(),
    enabled: asBool(j['enabled'], true),
    sortOrder: asInt(j['sortOrder']),
    hits: asInt(j['hits']),
  );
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
