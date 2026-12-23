/// AI 质检 / 敏感词模型（API.md §3.13）。
library;

import 'json_helpers.dart';
import 'management.dart';

/// AI 质检记录（getAiQuality 返回的 quality 对象；listQaQueue 的
/// 队列项与之同构，另含会话展示字段）。
class QaSample {
  final int id;
  final int conversationId;

  /// AI 是否判定已解决（可空：未判定）。
  final bool? resolved;

  /// 情绪：positive / neutral / negative（可空）。
  final String? sentiment;

  /// AI 质量分 1–5（可空）。
  final int? qualityScore;

  /// 命中的敏感词。
  final String sensitiveHits;
  final DateTime? createdAt;

  /// 来源：auto 关闭时自动生成 / sampled 抽检入队。
  final String source;

  /// 抽检规则名（人工手动抽检时为空串）。
  final String sampleRule;

  /// 抽检人。
  final String sampledBy;

  /// 复核状态：pending_review / reviewed。
  final String reviewStatus;

  /// 复核最终分（可空）；复核分覆盖最终结论，AI 原分保留不动。
  final int? finalScore;

  /// 复核最终“是否解决”（可空）。
  final bool? finalResolved;
  final String reviewer;
  final String reviewComment;
  final DateTime? reviewedAt;

  // -- listQaQueue 队列项附加的会话展示字段 --
  final String visitorName;
  final String assignee;
  final String routingGroup;
  final String tags;
  final String convStatus;

  /// 质检申诉（v4.6.6，listQaQueue 行下发；无申诉为 null）。
  final QaAppeal? appeal;

  const QaSample({
    required this.id,
    required this.conversationId,
    this.resolved,
    this.sentiment,
    this.qualityScore,
    this.sensitiveHits = '',
    this.createdAt,
    this.source = '',
    this.sampleRule = '',
    this.sampledBy = '',
    this.reviewStatus = 'pending_review',
    this.finalScore,
    this.finalResolved,
    this.reviewer = '',
    this.reviewComment = '',
    this.reviewedAt,
    this.visitorName = '',
    this.assignee = '',
    this.routingGroup = '',
    this.tags = '',
    this.convStatus = '',
    this.appeal,
  });

  /// 最终结论分（复核分优先，否则 AI 原分）。
  int? get effectiveScore => finalScore ?? qualityScore;

  /// 最终“是否解决”（复核结论优先，否则 AI 判定）。
  bool? get effectiveResolved => finalResolved ?? resolved;

  factory QaSample.fromJson(Map<String, dynamic> json) {
    bool? asBoolOrNull(dynamic v) {
      if (v == null) return null;
      if (v is bool) return v;
      if (v is num) return v != 0;
      return null;
    }

    return QaSample(
      id: asInt(json['id']),
      conversationId: asInt(json['conversationId']),
      resolved: asBoolOrNull(json['resolved']),
      sentiment: asNullableString(json['sentiment']),
      qualityScore: asNullableInt(json['qualityScore']),
      sensitiveHits: asString(json['sensitiveHits']),
      createdAt: asDateTime(json['createdAt']),
      source: asString(json['source']),
      sampleRule: asString(json['sampleRule']),
      sampledBy: asString(json['sampledBy']),
      reviewStatus: asString(json['reviewStatus'], 'pending_review'),
      finalScore: asNullableInt(json['finalScore']),
      finalResolved: asBoolOrNull(json['finalResolved']),
      reviewer: asString(json['reviewer']),
      reviewComment: asString(json['reviewComment']),
      reviewedAt: asDateTime(json['reviewedAt']),
      visitorName: asString(json['visitorName']),
      assignee: asString(json['assignee']),
      routingGroup: asString(json['routingGroup']),
      tags: asString(json['tags']),
      convStatus: asString(json['convStatus']),
      appeal: json['appeal'] is Map
          ? QaAppeal.fromJson(Map<String, dynamic>.from(json['appeal'] as Map))
          : null,
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'conversationId': conversationId,
    'resolved': resolved,
    'sentiment': sentiment,
    'qualityScore': qualityScore,
    'sensitiveHits': sensitiveHits,
    'createdAt': dateTimeToJson(createdAt),
    'source': source,
    'sampleRule': sampleRule,
    'sampledBy': sampledBy,
    'reviewStatus': reviewStatus,
    'finalScore': finalScore,
    'finalResolved': finalResolved,
    'reviewer': reviewer,
    'reviewComment': reviewComment,
    'reviewedAt': dateTimeToJson(reviewedAt),
    'visitorName': visitorName,
    'assignee': assignee,
    'routingGroup': routingGroup,
    'tags': tags,
    'convStatus': convStatus,
  };
}

/// 抽检规则（listQaSampleRules 返回项）。
/// random 随机比例 / agent 指定客服 / tag 指定标签；
/// ratio 只对 random 有效（0–100）。
class QaSampleRule {
  final int id;
  final String name;

  /// 类型：random / agent / tag。
  final String type;

  /// 随机抽检比例 0–100（只对 random 有效）。
  final int ratio;
  final String agentName;
  final String tag;
  final bool enabled;
  final String createdBy;
  final DateTime? createdAt;

  const QaSampleRule({
    required this.id,
    this.name = '',
    this.type = 'random',
    this.ratio = 10,
    this.agentName = '',
    this.tag = '',
    this.enabled = true,
    this.createdBy = '',
    this.createdAt,
  });

  factory QaSampleRule.fromJson(Map<String, dynamic> json) {
    return QaSampleRule(
      id: asInt(json['id']),
      name: asString(json['name']),
      type: asString(json['type'], 'random'),
      ratio: asInt(json['ratio'], 10),
      agentName: asString(json['agentName']),
      tag: asString(json['tag']),
      enabled: asBool(json['enabled'], true),
      createdBy: asString(json['createdBy']),
      createdAt: asDateTime(json['createdAt']),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'name': name,
    'type': type,
    'ratio': ratio,
    'agentName': agentName,
    'tag': tag,
    'enabled': enabled,
    'createdBy': createdBy,
    'createdAt': dateTimeToJson(createdAt),
  };
}

/// 质检复核队列结果（listQaQueue 返回）。
class QaQueueResult {
  final int pending;
  final int reviewed;
  final int total;

  /// 待裁定申诉精确计数（v4.6.6）。
  final int appealsPending;
  final List<QaSample> items;

  const QaQueueResult({
    this.pending = 0,
    this.reviewed = 0,
    this.total = 0,
    this.appealsPending = 0,
    this.items = const [],
  });

  factory QaQueueResult.fromJson(Map<String, dynamic> json) {
    final counts = asMap(json['counts']);
    return QaQueueResult(
      pending: asInt(counts['pending']),
      reviewed: asInt(counts['reviewed']),
      total: asInt(counts['total']),
      appealsPending: asInt(counts['appealsPending']),
      items: asMapList(json['items']).map((m) => QaSample.fromJson(m)).toList(),
    );
  }
}

/// 敏感词（listSensitiveWords 返回项）。
/// 命中检测是子串规则匹配，不依赖大模型。
class SensitiveWord {
  final int id;
  final String word;
  final String category;
  final bool enabled;
  final String createdBy;
  final DateTime? createdAt;

  const SensitiveWord({
    required this.id,
    this.word = '',
    this.category = '违规',
    this.enabled = true,
    this.createdBy = '',
    this.createdAt,
  });

  factory SensitiveWord.fromJson(Map<String, dynamic> json) {
    return SensitiveWord(
      id: asInt(json['id']),
      word: asString(json['word']),
      category: asString(json['category'], '违规'),
      enabled: asBool(json['enabled'], true),
      createdBy: asString(json['createdBy']),
      createdAt: asDateTime(json['createdAt']),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'word': word,
    'category': category,
    'enabled': enabled,
    'createdBy': createdBy,
    'createdAt': dateTimeToJson(createdAt),
  };
}

/// 敏感词命中日志（listSensitiveLogs 返回项）。
class SensitiveLog {
  final int id;
  final int conversationId;
  final int messageId;

  /// 发送方：visitor / agent。
  final String sender;
  final String word;

  /// 处理：flagged 访客消息命中提醒 / warned 客服发送前提醒 /
  /// confirmed_send 客服确认坚持发送。
  final String action;
  final String operator;
  final DateTime? createdAt;

  const SensitiveLog({
    required this.id,
    this.conversationId = 0,
    this.messageId = 0,
    this.sender = '',
    this.word = '',
    this.action = '',
    this.operator = '',
    this.createdAt,
  });

  factory SensitiveLog.fromJson(Map<String, dynamic> json) {
    return SensitiveLog(
      id: asInt(json['id']),
      conversationId: asInt(json['conversationId']),
      messageId: asInt(json['messageId']),
      sender: asString(json['sender']),
      word: asString(json['word']),
      action: asString(json['action']),
      operator: asString(json['operator']),
      createdAt: asDateTime(json['createdAt']),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'conversationId': conversationId,
    'messageId': messageId,
    'sender': sender,
    'word': word,
    'action': action,
    'operator': operator,
    'createdAt': dateTimeToJson(createdAt),
  };
}
