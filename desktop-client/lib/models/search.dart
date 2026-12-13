/// 全文检索模型（服务端 v1.9.0 searchAll 动作）。
///
/// 服务端走 FTS5 + 中文二元分词，覆盖全部会话消息 / 工单 / 知识库，
/// 多词空格分隔为 AND、bm25 相关性排序，结果带命中片段。
/// 旧服务器（< v1.9.0）没有该动作，调用会报「未知接口: searchAll」，
/// 调用方须按 [isSearchUnsupportedMessage] 降级（隐藏面板/提示，
/// 不报错、不反复重试），本地会话过滤仍可用。
library;

import 'json_helpers.dart';

/// 检索结果类别（与服务端 kinds 枚举一致）。
enum SearchHitKind {
  message('message', '会话消息'),
  ticket('ticket', '工单'),
  knowledge('knowledge', '知识库');

  const SearchHitKind(this.wire, this.label);

  /// 服务端 kind 字符串。
  final String wire;

  /// 分组标题文案。
  final String label;

  static SearchHitKind fromWire(String wire) => switch (wire) {
    'ticket' => SearchHitKind.ticket,
    'knowledge' => SearchHitKind.knowledge,
    _ => SearchHitKind.message,
  };
}

/// 一条全文检索命中。
class SearchHit {
  final SearchHitKind kind;

  /// 命中实体 id（消息 / 工单 / 知识条目各自的 id）。
  final int id;

  /// 关联会话 id：消息必有，工单可能有，知识库为 null。
  final int? conversationId;

  /// 标题（访客名 / 工单标题 / 知识问题）。
  final String title;

  /// 命中片段（服务端已截取关键词上下文）。
  final String snippet;

  /// 辅助信息（发送者 / 状态 / 分类等，服务端拼好的文案）。
  final String meta;

  final bool isDemo;

  /// 命中实体创建时间（服务端 ISO 字符串，原样保留展示用）。
  final String createdAt;

  const SearchHit({
    required this.kind,
    required this.id,
    this.conversationId,
    this.title = '',
    this.snippet = '',
    this.meta = '',
    this.isDemo = false,
    this.createdAt = '',
  });

  factory SearchHit.fromJson(Map<String, dynamic> json) {
    final conv = json['conversationId'];
    return SearchHit(
      kind: SearchHitKind.fromWire(asString(json['kind'])),
      id: asInt(json['id']),
      conversationId: conv == null ? null : asInt(conv),
      title: asString(json['title']),
      snippet: asString(json['snippet']),
      meta: asString(json['meta']),
      isDemo: asBool(json['isDemo']),
      createdAt: asString(json['createdAt']),
    );
  }

  /// 点击直达目标：有会话先开会话，工单无会话去工单页，
  /// 知识库去知识库页（与 Web 端行为一致，工单/知识再定位到条目）。
  SearchHitTarget get target {
    if (conversationId != null) {
      return SearchHitTarget.conversation(conversationId!);
    }
    return switch (kind) {
      SearchHitKind.ticket => SearchHitTarget.ticket(id),
      SearchHitKind.knowledge => SearchHitTarget.knowledge(id),
      SearchHitKind.message => const SearchHitTarget.none(),
    };
  }
}

/// 点击命中后的直达目标。
class SearchHitTarget {
  const SearchHitTarget._(this.kind, this.id);

  const SearchHitTarget.conversation(int id) : this._('conversation', id);
  const SearchHitTarget.ticket(int id) : this._('ticket', id);
  const SearchHitTarget.knowledge(int id) : this._('knowledge', id);
  const SearchHitTarget.none() : this._('none', 0);

  /// conversation / ticket / knowledge / none。
  final String kind;
  final int id;
}

/// searchAll 返回结果。
class SearchAllResult {
  final String keyword;

  /// 命中总数（可能大于 [items] 条数）。
  final int total;

  /// 结果是否被截断（只返回相关性靠前的一部分）。
  final bool truncated;

  /// 命中列表（服务端已按 bm25 相关性排序）。
  final List<SearchHit> items;

  const SearchAllResult({
    required this.keyword,
    this.total = 0,
    this.truncated = false,
    this.items = const [],
  });

  factory SearchAllResult.fromJson(Map<String, dynamic> json) {
    final raw = json['items'];
    return SearchAllResult(
      keyword: asString(json['keyword']),
      total: asInt(json['total']),
      truncated: asBool(json['truncated']),
      items: raw is List
          ? raw
                .whereType<Map>()
                .map((m) => SearchHit.fromJson(Map<String, dynamic>.from(m)))
                .toList()
          : const [],
    );
  }

  /// 按类别分组（会话消息 → 工单 → 知识库），组内保持相关性顺序，
  /// 空组不返回。键盘导航的扁平顺序与分组展示顺序一致。
  List<(SearchHitKind, List<SearchHit>)> get groups {
    final out = <(SearchHitKind, List<SearchHit>)>[];
    for (final kind in SearchHitKind.values) {
      final hits = items.where((h) => h.kind == kind).toList();
      if (hits.isNotEmpty) out.add((kind, hits));
    }
    return out;
  }

  /// 分组顺序下的扁平列表（键盘上下移动按此顺序）。
  List<SearchHit> get orderedHits => [for (final g in groups) ...g.$2];
}

/// 是否为「旧服务器没有 searchAll」的错误文案。
/// 服务端未知动作统一报「未知接口: 动作名」（runner dispatch）。
bool isSearchUnsupportedMessage(String message) =>
    message.contains('未知接口') && message.contains('searchAll');

/// 高亮片段：一段文本 + 是否命中关键词。
typedef HighlightSpan = ({String text, bool hit});

/// 把 [text] 按 [keyword] 的分词切成高亮片段（纯函数，便于测试）。
///
/// 多词空格分隔（与服务端 AND 语义一致），逐词大小写不敏感匹配；
/// 重叠命中取最长词优先，不重复高亮。无命中时整段返回一个非命中片段。
List<HighlightSpan> highlightSpans(String text, String keyword) {
  if (text.isEmpty) return const [];
  final terms =
      keyword.trim().split(RegExp(r'\s+')).where((t) => t.isNotEmpty).toList()
        ..sort((a, b) => b.length.compareTo(a.length));
  if (terms.isEmpty) return [(text: text, hit: false)];
  final lowerText = text.toLowerCase();
  final lowerTerms = terms.map((t) => t.toLowerCase()).toList();
  final spans = <HighlightSpan>[];
  var i = 0;
  var plainStart = 0;
  while (i < text.length) {
    String? matched;
    for (final term in lowerTerms) {
      if (lowerText.startsWith(term, i)) {
        matched = term;
        break;
      }
    }
    if (matched == null) {
      i++;
      continue;
    }
    if (i > plainStart) {
      spans.add((text: text.substring(plainStart, i), hit: false));
    }
    spans.add((text: text.substring(i, i + matched.length), hit: true));
    i += matched.length;
    plainStart = i;
  }
  if (plainStart < text.length) {
    spans.add((text: text.substring(plainStart), hit: false));
  }
  return spans.isEmpty ? [(text: text, hit: false)] : spans;
}
