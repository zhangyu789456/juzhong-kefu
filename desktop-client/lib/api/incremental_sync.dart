/// 增量同步本地合并缓存（服务端 v1.8.0+ 协议）。
///
/// 协议口径（与 Web 客户端 client/src/api.ts 一致）：
/// - listConversations 传 sinceUpdatedAt（上次响应的 sync.serverTime）
///   只回变更行 + removedIds（移出当前 bucket/tag 筛选的行）；
///   增量时传 includeSearchText=false 省流量，本地保留旧 searchText
///   并拼上最新消息（截断到最近约 4000 字），本地关键词搜索不丢内容。
/// - getConversation 传 sinceMessageId/sinceEventId 只回新消息/新事件，
///   响应 sync 给出最新游标；conversation/latestTransfer 仍是全量快照。
/// - 每 30 秒强制全量校准一次（覆盖删除、占用状态随时间变化、消息
///   状态编辑等增量带不到的变更）；增量 truncated 时立即全量重拉。
/// - 老服务端不返回 sync 字段：调用方据此标记不支持并降级全量轮询，
///   本缓存不参与（见 ConversationState）。
///
/// 本文件是纯逻辑（无网络、无 Flutter 依赖），可直接单测。
library;

import '../models/models.dart';

/// 全量校准间隔：距上次全量超过它就强制全量拉取。
const Duration kFullSyncInterval = Duration(seconds: 30);

/// 列表本地保留上限（与服务端 listConversations 上限一致）。
const int kConversationListCap = 200;

/// 详情消息本地保留上限（服务端全量回最近 500 条；增量累积封顶
/// 1000 条防长会话无限增长，全量校准时回到最近 500 条）。
const int kDetailMessageCap = 1000;

/// 详情事件本地保留上限（与服务端一致，倒序最近 100 条）。
const int kDetailEventCap = 100;

/// 单个筛选（bucket+tag）下的会话列表增量缓存。
class ConversationListSyncCache {
  final Map<int, Conversation> _rows = {};

  /// 上次响应的 sync.serverTime；0 表示尚未同步过。
  int since = 0;

  DateTime? _lastFullAt;

  bool get hasSynced => _lastFullAt != null;

  /// 是否需要全量拉取：从未全量过，或距上次全量已超过校准间隔。
  bool needsFull(DateTime now, {Duration interval = kFullSyncInterval}) {
    final last = _lastFullAt;
    if (last == null) return true;
    return now.difference(last) >= interval;
  }

  /// 应用全量响应：整表替换，游标推进到 sync.serverTime。
  /// 返回排序后的列表（updatedAt 倒序，同刻 id 倒序，上限 200）。
  List<Conversation> applyFull(ConversationListResult result, DateTime now) {
    _rows
      ..clear()
      ..addEntries(result.conversations.map((c) => MapEntry(c.id, c)));
    final serverTime = result.sync?.serverTime ?? 0;
    if (serverTime > since) since = serverTime;
    _lastFullAt = now;
    return _materialize();
  }

  /// 应用增量响应：先删 removedIds，再按 id 合并变更行。
  /// 变更行 searchText 为空（includeSearchText=false）时保留旧值并
  /// 拼上最新消息；游标只前进不后退（防并发响应乱序回退）。
  List<Conversation> applyIncremental(ConversationListResult result) {
    for (final id in result.removedIds) {
      _rows.remove(id);
    }
    for (final c in result.conversations) {
      final old = _rows[c.id];
      if (old != null && c.searchText.isEmpty) {
        final merged = '${old.searchText} ${c.lastMessage}';
        _rows[c.id] = c.withSearchText(
          merged.length > 4000
              ? merged.substring(merged.length - 4000)
              : merged,
        );
      } else {
        _rows[c.id] = c;
      }
    }
    final serverTime = result.sync?.serverTime ?? 0;
    if (serverTime > since) since = serverTime;
    return _materialize();
  }

  /// 详情刷新顺带更新列表行时同步进缓存，避免下一轮增量合并把
  /// 详情带回的新状态（未读/占用等）冲回旧快照。
  /// 详情的 conversation 不带 searchText，保留缓存里的旧值。
  /// 行不在当前筛选缓存中时不新增（它可能不属于这个 bucket/tag）。
  void updateRowFromDetail(Conversation conv) {
    final old = _rows[conv.id];
    if (old == null) return;
    _rows[conv.id] = conv.searchText.isEmpty
        ? conv.withSearchText(old.searchText)
        : conv;
  }

  /// 当前缓存物化结果（不发请求，供详情更新后刷新展示）。
  List<Conversation> get rows => _materialize();

  List<Conversation> _materialize() {
    final list = _rows.values.toList()
      ..sort((a, b) {
        final at = a.updatedAt?.millisecondsSinceEpoch ?? 0;
        final bt = b.updatedAt?.millisecondsSinceEpoch ?? 0;
        if (at != bt) return bt.compareTo(at);
        return b.id.compareTo(a.id);
      });
    return list.length > kConversationListCap
        ? list.sublist(0, kConversationListCap)
        : list;
  }
}

/// 单个会话详情的增量缓存（消息/事件按 id 合并）。
class ConversationDetailSyncCache {
  final Map<int, Message> _messages = {};
  final Map<int, ConversationEvent> _events = {};

  int lastMessageId = 0;
  int lastEventId = 0;
  DateTime? _lastFullAt;

  bool get hasSynced => _lastFullAt != null;

  bool needsFull(DateTime now, {Duration interval = kFullSyncInterval}) {
    final last = _lastFullAt;
    if (last == null) return true;
    return now.difference(last) >= interval;
  }

  /// 应用一次响应并返回合并后的完整详情。
  /// [full] 为 true 时整表替换消息/事件并记录全量时刻；
  /// 为 false 时按 id 合并增量行（同 id 覆盖，防重叠游标重复）。
  /// conversation/latestTransfer/customerTags 始终取本次响应快照。
  ConversationDetail apply(
    ConversationDetail result, {
    required bool full,
    required DateTime now,
  }) {
    if (full) {
      _messages.clear();
      _events.clear();
      _lastFullAt = now;
    }
    for (final m in result.messages) {
      _messages[m.id] = m;
      if (m.id > lastMessageId) lastMessageId = m.id;
    }
    for (final e in result.events) {
      _events[e.id] = e;
      if (e.id > lastEventId) lastEventId = e.id;
    }
    final sync = result.sync;
    if (sync != null) {
      if (sync.lastMessageId > lastMessageId) {
        lastMessageId = sync.lastMessageId;
      }
      if (sync.lastEventId > lastEventId) lastEventId = sync.lastEventId;
    }
    final messages = _messages.values.toList()
      ..sort((a, b) => a.id.compareTo(b.id));
    final events = _events.values.toList()
      ..sort((a, b) => b.id.compareTo(a.id));
    return ConversationDetail(
      conversation: result.conversation,
      messages: messages.length > kDetailMessageCap
          ? messages.sublist(messages.length - kDetailMessageCap)
          : messages,
      latestTransfer: result.latestTransfer,
      customerTags: result.customerTags,
      events: events.length > kDetailEventCap
          ? events.sublist(0, kDetailEventCap)
          : events,
      sync: result.sync,
    );
  }
}
