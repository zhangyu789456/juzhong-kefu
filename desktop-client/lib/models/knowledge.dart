/// 知识库模型（API.md §3.8）。
library;

import 'json_helpers.dart';

/// 知识库条目（listKnowledge 返回项）。
class Knowledge {
  final int id;
  final String question;
  final String answer;
  final String category;
  final bool enabled;

  /// 命中次数（AI 引用计数）。
  final int hits;
  final bool isDemo;

  /// 适用语言（服务端 v4.9.1）：空=通用/不限语言，非空认
  /// 访客 8 种语言；分语言条目只对该语言访客可见。
  final String locale;

  /// 可见范围（v4.6.1）：public 公开 / internal 仅内部。
  final String visibility;

  /// 有效期（v4.2.4），null=长期；expired=已到期不再检索。
  final DateTime? expiresAt;
  final bool expired;

  /// FAQ 图片附件（v2.8.1）：imageUrl 无签名存储路径，
  /// imagePreviewUrl 现签预览地址（无附件为空）。
  final String imageUrl;
  final String imagePreviewUrl;

  const Knowledge({
    required this.id,
    this.question = '',
    this.answer = '',
    this.category = '通用',
    this.enabled = true,
    this.hits = 0,
    this.isDemo = false,
    this.locale = '',
    this.visibility = 'public',
    this.expiresAt,
    this.expired = false,
    this.imageUrl = '',
    this.imagePreviewUrl = '',
  });

  factory Knowledge.fromJson(Map<String, dynamic> json) {
    return Knowledge(
      id: asInt(json['id']),
      question: asString(json['question']),
      answer: asString(json['answer']),
      category: asString(json['category'], '通用'),
      enabled: asBool(json['enabled'], true),
      hits: asInt(json['hits']),
      isDemo: asBool(json['isDemo']),
      locale: asString(json['locale']),
      visibility: asString(json['visibility'], 'public'),
      expiresAt: asDateTime(json['expiresAt']),
      expired: asBool(json['expired']),
      imageUrl: asString(json['imageUrl']),
      imagePreviewUrl: asString(json['imagePreviewUrl']),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'question': question,
    'answer': answer,
    'category': category,
    'enabled': enabled,
    'hits': hits,
    'isDemo': isDemo,
    'locale': locale,
    'visibility': visibility,
    'expiresAt': dateTimeToJson(expiresAt),
    'expired': expired,
    'imageUrl': imageUrl,
    'imagePreviewUrl': imagePreviewUrl,
  };
}

/// 导入预览生成的问答草稿（previewKnowledgeImport 返回）。
/// 草稿不落库、不生效，逐条确认后走 saveKnowledge 加入。
class KnowledgeDraft {
  final String question;
  final String answer;
  final String category;

  const KnowledgeDraft({
    this.question = '',
    this.answer = '',
    this.category = '通用',
  });

  factory KnowledgeDraft.fromJson(Map<String, dynamic> json) {
    return KnowledgeDraft(
      question: asString(json['question']),
      answer: asString(json['answer']),
      category: asString(json['category'], '通用'),
    );
  }

  Map<String, dynamic> toJson() => {
    'question': question,
    'answer': answer,
    'category': category,
  };
}

/// 网页/文本导入预览结果（previewKnowledgeImport 返回）。
class KnowledgeImportPreview {
  final String sourceLabel;
  final String notice;
  final List<KnowledgeDraft> drafts;

  const KnowledgeImportPreview({
    this.sourceLabel = '',
    this.notice = '',
    this.drafts = const [],
  });

  factory KnowledgeImportPreview.fromJson(Map<String, dynamic> json) {
    return KnowledgeImportPreview(
      sourceLabel: asString(json['sourceLabel']),
      notice: asString(json['notice']),
      drafts: asMapList(
        json['drafts'],
      ).map((m) => KnowledgeDraft.fromJson(m)).toList(),
    );
  }
}

/// 文件导入预览条目（previewKnowledgeFileImport 返回）。
class KnowledgeFileEntry {
  final String question;
  final String answer;
  final String category;

  /// 疑似重复的已有条目（不重复时为 null）。
  final KnowledgeDuplicate? duplicateOf;

  const KnowledgeFileEntry({
    this.question = '',
    this.answer = '',
    this.category = '通用',
    this.duplicateOf,
  });

  /// 是否疑似重复。
  bool get isDuplicate => duplicateOf != null;

  factory KnowledgeFileEntry.fromJson(Map<String, dynamic> json) {
    KnowledgeDuplicate? dup;
    final d = json['duplicateOf'];
    if (d is Map) {
      dup = KnowledgeDuplicate.fromJson(Map<String, dynamic>.from(d));
    }
    return KnowledgeFileEntry(
      question: asString(json['question']),
      answer: asString(json['answer']),
      category: asString(json['category'], '通用'),
      duplicateOf: dup,
    );
  }

  Map<String, dynamic> toJson() => {
    'question': question,
    'answer': answer,
    'category': category,
    'duplicateOf': duplicateOf?.toJson(),
  };
}

/// 疑似重复的已有知识条目摘要。
class KnowledgeDuplicate {
  final int id;
  final String question;

  const KnowledgeDuplicate({required this.id, this.question = ''});

  factory KnowledgeDuplicate.fromJson(Map<String, dynamic> json) {
    return KnowledgeDuplicate(
      id: asInt(json['id']),
      question: asString(json['question']),
    );
  }

  Map<String, dynamic> toJson() => {'id': id, 'question': question};
}

/// 文件导入预览结果（previewKnowledgeFileImport 返回）。
class KnowledgeFilePreview {
  final String fileName;

  /// 实际解析出的条目数。
  final int totalParsed;

  /// 内容较长时只解析前 12000 字，为 true。
  final bool truncated;
  final String notice;
  final List<KnowledgeFileEntry> entries;

  const KnowledgeFilePreview({
    this.fileName = '',
    this.totalParsed = 0,
    this.truncated = false,
    this.notice = '',
    this.entries = const [],
  });

  factory KnowledgeFilePreview.fromJson(Map<String, dynamic> json) {
    return KnowledgeFilePreview(
      fileName: asString(json['fileName']),
      totalParsed: asInt(json['totalParsed']),
      truncated: asBool(json['truncated']),
      notice: asString(json['notice']),
      entries: asMapList(
        json['entries'],
      ).map((m) => KnowledgeFileEntry.fromJson(m)).toList(),
    );
  }
}

/// 确认文件导入时提交的单条（confirmKnowledgeFileImport 入参）。
/// action: import 导入 / skip 跳过 / overwrite 覆盖；
/// duplicateOfId 为疑似重复的已有条目 id（无重复时为 null）。
class KnowledgeFileImportItem {
  final String question;
  final String answer;
  final String category;
  final String action;
  final int? duplicateOfId;

  const KnowledgeFileImportItem({
    required this.question,
    required this.answer,
    this.category = '通用',
    this.action = 'import',
    this.duplicateOfId,
  });

  Map<String, dynamic> toJson() => {
    'question': question,
    'answer': answer,
    'category': category,
    'action': action,
    'duplicateOfId': duplicateOfId,
  };
}

/// 确认文件导入结果（confirmKnowledgeFileImport 返回）。
class KnowledgeFileImportResult {
  final int importId;
  final int total;
  final int imported;
  final int skipped;
  final int overwritten;

  const KnowledgeFileImportResult({
    this.importId = 0,
    this.total = 0,
    this.imported = 0,
    this.skipped = 0,
    this.overwritten = 0,
  });

  factory KnowledgeFileImportResult.fromJson(Map<String, dynamic> json) {
    return KnowledgeFileImportResult(
      importId: asInt(json['importId']),
      total: asInt(json['total']),
      imported: asInt(json['imported']),
      skipped: asInt(json['skipped']),
      overwritten: asInt(json['overwritten']),
    );
  }
}

/// 文件导入记录（listKnowledgeImports 返回）。
class KnowledgeImportRecord {
  final int id;
  final String fileName;
  final int totalEntries;
  final int imported;
  final int skipped;
  final int overwritten;
  final String operator;
  final DateTime? createdAt;

  /// 是否可整批撤销（undoKnowledgeImport，仅管理员）。
  final bool canUndo;

  /// 旧版导入无快照，不可整批撤销。
  final bool legacyNoSnapshot;
  final DateTime? undoneAt;
  final String undoneBy;
  final int undoRemoved;
  final int undoRestored;
  final int undoKept;

  const KnowledgeImportRecord({
    required this.id,
    this.fileName = '',
    this.totalEntries = 0,
    this.imported = 0,
    this.skipped = 0,
    this.overwritten = 0,
    this.operator = '',
    this.createdAt,
    this.canUndo = false,
    this.legacyNoSnapshot = false,
    this.undoneAt,
    this.undoneBy = '',
    this.undoRemoved = 0,
    this.undoRestored = 0,
    this.undoKept = 0,
  });

  factory KnowledgeImportRecord.fromJson(Map<String, dynamic> json) {
    return KnowledgeImportRecord(
      id: asInt(json['id']),
      fileName: asString(json['fileName']),
      totalEntries: asInt(json['totalEntries']),
      imported: asInt(json['imported']),
      skipped: asInt(json['skipped']),
      overwritten: asInt(json['overwritten']),
      operator: asString(json['operator']),
      createdAt: asDateTime(json['createdAt']),
      canUndo: asBool(json['canUndo']),
      legacyNoSnapshot: asBool(json['legacyNoSnapshot']),
      undoneAt: asDateTime(json['undoneAt']),
      undoneBy: asString(json['undoneBy']),
      undoRemoved: asInt(json['undoRemoved']),
      undoRestored: asInt(json['undoRestored']),
      undoKept: asInt(json['undoKept']),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'fileName': fileName,
    'totalEntries': totalEntries,
    'imported': imported,
    'skipped': skipped,
    'overwritten': overwritten,
    'operator': operator,
    'createdAt': dateTimeToJson(createdAt),
    'canUndo': canUndo,
    'legacyNoSnapshot': legacyNoSnapshot,
    'undoneAt': dateTimeToJson(undoneAt),
    'undoneBy': undoneBy,
    'undoRemoved': undoRemoved,
    'undoRestored': undoRestored,
    'undoKept': undoKept,
  };
}
