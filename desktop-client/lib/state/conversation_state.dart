/// 工作台会话状态：会话列表、选中会话的消息流、轮询与全部会话操作。
///
/// 依据 API.md：
/// - G1：listConversations 只有 bucket/tag 参数，渠道 / 关键词 /
///   演示开关一律本地筛选（[filterConversationList]）；消息无服务
///   端分页，getConversation 一次取回上限 500 条，本地按 30 条/页
///   展示（[visibleMessages] / [loadMoreMessages]）。
/// - G2：没有 markRead，未读只在接入/回复时由服务端清零，点开
///   预览不清零；未读角标为本地求和（[unreadTotal]）。
/// - 轮询（API.md §4.1）：列表 + 详情可见 3 秒 / 后台 12 秒，
///   切回可见立即拉取；统计与通知固定 10 秒。
/// - 增量同步（服务端 v1.8.0+）：列表带 sinceUpdatedAt、详情带
///   sinceMessageId/sinceEventId 本地合并（incremental_sync.dart），
///   30 秒全量校准；SSE（/events）连上后 invalidate 立即增量拉取、
///   轮询放宽到 15s/30s 兜底。老服务端无 sync 字段或拒绝增量
///   参数、SSE 404 时自动降级全量轮询，不报错不卡。
/// - 占用（API.md §3.7）：他人占用时写操作被服务端拒绝；
///   本层只做展示与抢接流程，不绕过服务端校验。
/// - 触发器自动回复的规则名：消息本身不带规则字段，本层用
///   listTriggerLogs 按时间邻近匹配（见 [triggerRuleNameFor] 的
///   注释），匹配不上时不编造规则名。
library;

import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../api/actions.dart';
import '../api/api_client.dart';
import '../api/incremental_sync.dart';
import '../api/polling.dart';
import '../api/sse_client.dart';
import '../models/models.dart';

/// 会话桶（listConversations 的 bucket 参数）。
enum ConversationBucket { mine, waiting, all, snoozed, closed }

extension ConversationBucketLabel on ConversationBucket {
  String get apiValue => switch (this) {
    ConversationBucket.mine => 'mine',
    ConversationBucket.waiting => 'waiting',
    ConversationBucket.all => 'all',
    ConversationBucket.snoozed => 'snoozed',
    ConversationBucket.closed => 'closed',
  };

  String get label => switch (this) {
    ConversationBucket.mine => '我的',
    ConversationBucket.waiting => '等待中',
    ConversationBucket.all => '全部',
    ConversationBucket.snoozed => '已暂停',
    ConversationBucket.closed => '已关闭',
  };
}

/// 本地筛选会话列表（API.md 缺口 G1：服务端无 channel / searchText /
/// includeDemo 参数，全部在客户端做）。
///
/// - [channel] 为空表示全部渠道；否则按 conv.channel 精确匹配。
/// - [keyword] 为空表示不过滤；否则在 visitorName / contact /
///   channel / lastMessage / searchText 中做子串匹配（不区分大小写，
///   searchText 只含最近约 4000 字符内的消息，搜不到更早内容是
///   服务端限制，如实如此）。
/// - [showDemo] 为 false 时隐藏 isDemo 的演示对话（默认隐藏）。
/// - [starredIds] 为本地星标的会话 id 集合；[onlyStarred] 时只留星标。
/// - [onlyAlerts] 时只留告警会话（见 [isAlertConversation]）。
List<Conversation> filterConversationList(
  List<Conversation> all, {
  String channel = '',
  String keyword = '',
  bool showDemo = false,
  Set<int> starredIds = const {},
  bool onlyStarred = false,
  bool onlyAlerts = false,
  bool awaitingOnly = false,
  bool followedOnly = false,
  bool sortWaitingLongest = false,
}) {
  final kw = keyword.trim().toLowerCase();
  final filtered = all.where((c) {
    if (!showDemo && c.isDemo) return false;
    // 星标认服务端星标与本地星标并集（保存视图 starredOnly
    // 是服务端口径，本地星标是本机标记，两者都算星标）。
    if (onlyStarred && !c.serverStarred && !starredIds.contains(c.id)) {
      return false;
    }
    if (onlyAlerts && !isAlertConversation(c)) return false;
    if (awaitingOnly && !c.awaitingReply) return false;
    if (followedOnly && !c.followingByMe) return false;
    if (channel.isNotEmpty && c.channel != channel) return false;
    if (kw.isEmpty) return true;
    final haystack =
        '${c.visitorName} ${c.contact} ${c.channel} ${c.lastMessage} ${c.searchText}'
            .toLowerCase();
    return haystack.contains(kw);
  }).toList();
  if (sortWaitingLongest) {
    filtered.sort((a, b) => b.waitingSeconds.compareTo(a.waitingSeconds));
  }
  return filtered;
}

/// 告警会话（本地派生规则，RESEARCH.md §八建议 2 的“告警”分组条件；
/// 服务端无告警字段，故按等待时长与优先级本地判定）：
/// - 待接入超过 15 分钟未接入；或
/// - 优先级为“紧急”且尚未接入/接待中。
/// [now] 可注入测试时间，默认当前时间。
bool isAlertConversation(Conversation c, {DateTime? now}) {
  if (c.status == 'closed') return false;
  if (c.priority == '紧急' && c.status != 'closed') return true;
  if (c.status == 'waiting' || c.status == 'bot') {
    return waitingMinutesOf(c, now: now) >= 15;
  }
  return false;
}

/// 待接入时长（分钟）：waiting/bot 状态按 createdAt 计；
/// 无 createdAt 时返回 0。
int waitingMinutesOf(Conversation c, {DateTime? now}) {
  final created = c.createdAt;
  if (created == null) return 0;
  if (c.status != 'waiting' && c.status != 'bot') return 0;
  return (now ?? DateTime.now()).difference(created).inMinutes;
}

/// 本地求和未读数（API.md 缺口 G2：没有未读聚合接口）。
int unreadTotalOf(List<Conversation> conversations) =>
    conversations.fold<int>(0, (sum, c) => sum + c.unread);

/// 是否在两条消息之间显示时间分隔：跨天，或间隔 ≥ 30 分钟。
/// [previous] 为 null（首条消息）时显示。
bool showTimeSeparator(DateTime? previous, DateTime current) {
  if (previous == null) return true;
  if (previous.year != current.year ||
      previous.month != current.month ||
      previous.day != current.day) {
    return true;
  }
  return current.difference(previous).inMinutes >= 30;
}

/// 消息本地分页：每页 30 条（API.md §4.4，THREAD_PAGE = 30）。
const int kMessagePageSize = 30;

/// 本地待发送/发送失败的消息（服务端 msgOut 只有 sent/failed，
/// “发送中”是本地乐观状态；agentSend 不返回 messageId，
/// 故本地失败消息重试时走重新发送而非 retryMessage）。
class PendingMessage {
  final String localId;
  final String body;
  final String kind;
  final String imageUrl;
  final String status; // sending / failed
  final String failureReason;
  final DateTime createdAt;

  const PendingMessage({
    required this.localId,
    this.body = '',
    this.kind = 'text',
    this.imageUrl = '',
    this.status = 'sending',
    this.failureReason = '',
    required this.createdAt,
  });

  PendingMessage copyWith({String? status, String? failureReason}) {
    return PendingMessage(
      localId: localId,
      body: body,
      kind: kind,
      imageUrl: imageUrl,
      status: status ?? this.status,
      failureReason: failureReason ?? this.failureReason,
      createdAt: createdAt,
    );
  }
}

/// agentSend / retry 的结果（供 UI 决定是否弹敏感词二次确认）。
enum SendOutcomeKind { sent, needConfirm, failed }

class SendOutcome {
  final SendOutcomeKind kind;
  final List<String> hits;
  final String message;

  /// 实时互译结局（服务端 v4.9.18 agentSend 响应
  /// translationStatus/translationMessage）：非 ok
  /// 表示已按原文发送，界面如实提示；未涉及互译/
  /// 旧服务端为空串。
  final String translationStatus;
  final String translationMessage;

  const SendOutcome({
    required this.kind,
    this.hits = const [],
    this.message = '',
    this.translationStatus = '',
    this.translationMessage = '',
  });
}

/// 工作台会话状态（ChangeNotifier），由 WorkbenchPage 持有。
class ConversationState extends ChangeNotifier {
  ConversationState({
    required JuzhongApi api,
    required String myAgentName,
    bool isAdmin = false,
    this.onAuthError,
    this.sseClientFactory,
  }) : _api = api,
       _myAgentName = myAgentName,
       _isAdmin = isAdmin;

  /// SSE 客户端工厂（测试注入用）；为空时按 api 的 baseUrl/token 构造。
  final SseClient Function(
    void Function() onInvalidate,
    void Function(bool connected) onConnectionChanged,
  )?
  sseClientFactory;

  final JuzhongApi _api;

  /// 底层 API（访客页等共用时由 WorkbenchPage 透传）。
  JuzhongApi get api => _api;

  /// 服务端 Base URL（拼 /blobs/ 等相对图片地址用）。
  String get baseUrl => _api.client.baseUrl;

  String _myAgentName;
  bool _isAdmin;

  /// 会话失效时由持有者处理（一般是跳回登录页）。
  final VoidCallback? onAuthError;

  /// 列表刷新成功后调用（工作台据此向 NativeService 上报未读/
  /// 通知，并更新来电扫描的会话 id 列表）。失败时不调用。
  void Function(List<Conversation> conversations)? onConversationsUpdated;

  /// 列表刷新失败时调用（工作台据此向 NativeService 上报轮询失败，
  /// 触发离线探测）。
  VoidCallback? onPollFailed;

  bool _disposed = false;

  /// 当前登录客服名（account.agentName，缺失时退回 name）。
  String get myAgentName => _myAgentName;

  bool get isAdmin => _isAdmin;

  /// 登录账号变更时更新（如 getSession 恢复后）。
  void updateMe({required String agentName, required bool isAdmin}) {
    _myAgentName = agentName;
    _isAdmin = isAdmin;
    _notify();
  }

  // ---------- 会话列表 ----------

  ConversationBucket bucket = ConversationBucket.all;
  String channelFilter = '';
  String keyword = '';
  String tagFilter = '';
  bool showDemo = false;

  /// 仅看星标 / 仅看告警（本地分组条件，RESEARCH.md §八建议 2）。
  bool onlyStarred = false;
  bool onlyAlerts = false;

  /// 保存筛选视图同口径条件（服务端 v4.4.2）：待回复 /
  /// 我关注 / 等待最久排序，本地按服务端下发字段筛选排序。
  bool awaitingOnly = false;
  bool followedOnly = false;
  bool sortWaitingLongest = false;

  /// 本地星标的会话 id（服务端无星标字段；存 SharedPreferences，
  /// key 见 [_kStarredKey]，换设备不共享）。
  Set<int> starredIds = {};

  static const _kStarredKey = 'juzhong-starred-conversations';
  static const _kDraftsKey = 'juzhong-drafts';
  static const _kReceiptsKey = 'juzhong-show-receipts';

  /// 切换桶（服务端参数）：立即重拉列表。
  Future<void> setBucket(ConversationBucket value) async {
    if (bucket == value) return;
    bucket = value;
    _notify();
    await refreshList();
  }

  /// 切换标签筛选（服务端参数）：立即重拉列表。
  Future<void> setTagFilter(String value) async {
    if (tagFilter == value) return;
    tagFilter = value;
    _notify();
    await refreshList();
  }

  /// 切换渠道筛选（本地筛选，G1）。
  void setChannelFilter(String value) {
    if (channelFilter == value) return;
    channelFilter = value;
    _notify();
  }

  /// 切换关键词搜索（本地筛选，G1）。
  void setKeyword(String value) {
    if (keyword == value) return;
    keyword = value;
    _notify();
  }

  /// 切换演示对话显示（本地筛选，默认隐藏）。
  void setShowDemo(bool value) {
    if (showDemo == value) return;
    showDemo = value;
    _notify();
  }

  List<Conversation> _conversations = [];
  bool listLoading = false;
  String? listError;

  /// 服务端返回的原始列表（当前桶 + tag 参数）。
  List<Conversation> get conversations => List.unmodifiable(_conversations);

  /// 本地筛选后的列表（渠道 / 关键词 / 演示开关 / 星标 / 告警）。
  List<Conversation> get filteredConversations => filterConversationList(
    _conversations,
    channel: channelFilter,
    keyword: keyword,
    showDemo: showDemo,
    starredIds: starredIds,
    onlyStarred: onlyStarred,
    onlyAlerts: onlyAlerts,
    awaitingOnly: awaitingOnly,
    followedOnly: followedOnly,
    sortWaitingLongest: sortWaitingLongest,
  );

  /// 是否星标。
  bool isStarred(int conversationId) => starredIds.contains(conversationId);

  /// 切换星标（本地持久化）。
  Future<void> toggleStar(int conversationId) async {
    if (starredIds.contains(conversationId)) {
      starredIds = Set.of(starredIds)..remove(conversationId);
    } else {
      starredIds = Set.of(starredIds)..add(conversationId);
    }
    _notify();
    await _saveStarred();
  }

  Future<void> _loadStarred() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final raw = prefs.getStringList(_kStarredKey) ?? const [];
      starredIds = raw
          .map((s) => int.tryParse(s) ?? 0)
          .where((i) => i > 0)
          .toSet();
    } catch (_) {
      starredIds = {};
    }
  }

  Future<void> _saveStarred() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setStringList(
        _kStarredKey,
        starredIds.map((i) => i.toString()).toList(),
      );
    } catch (_) {}
  }

  /// 切换“仅看星标”。
  void setOnlyStarred(bool value) {
    if (onlyStarred == value) return;
    onlyStarred = value;
    _notify();
  }

  /// 切换“仅看告警”。
  void setOnlyAlerts(bool value) {
    if (onlyAlerts == value) return;
    onlyAlerts = value;
    _notify();
  }

  void setAwaitingOnly(bool value) {
    if (awaitingOnly == value) return;
    awaitingOnly = value;
    _notify();
  }

  void setFollowedOnly(bool value) {
    if (followedOnly == value) return;
    followedOnly = value;
    _notify();
  }

  void setSortWaitingLongest(bool value) {
    if (sortWaitingLongest == value) return;
    sortWaitingLongest = value;
    _notify();
  }

  /// 应用保存筛选视图（服务端 v4.4.2）：整组填回分桶/渠道/
  /// 关键词/标签/待回复/星标/我关注/排序；mine/followedOnly
  /// 按应用者本人算（服务端下发字段同口径），不缓存会话
  /// 不绕权限。渠道 all 填回全部渠道。
  Future<void> applySavedView(SavedView view) async {
    bucket = ConversationBucket.values.firstWhere(
      (b) => b.apiValue == view.bucket,
      orElse: () => ConversationBucket.all,
    );
    channelFilter = view.channel == 'all' ? '' : view.channel;
    keyword = view.search;
    tagFilter = view.tag;
    awaitingOnly = view.awaitingOnly;
    onlyStarred = view.starredOnly;
    followedOnly = view.followedOnly;
    sortWaitingLongest = view.sort == 'waiting_longest';
    _notify();
    await refreshList();
  }

  // ---------- 草稿自动保存 ----------

  /// 每会话草稿（输入框内容自动保存，切换会话回来时恢复；
  /// 发送成功后清除）。存 SharedPreferences，key 见 [_kDraftsKey]。
  final Map<int, String> _drafts = {};

  String draftOf(int conversationId) => _drafts[conversationId] ?? '';

  Future<void> saveDraft(int conversationId, String text) async {
    if (text.isEmpty) {
      if (_drafts.remove(conversationId) == null) return;
    } else {
      if (_drafts[conversationId] == text) return;
      _drafts[conversationId] = text;
    }
    _notify();
    await _saveDrafts();
  }

  Future<void> clearDraft(int conversationId) async {
    if (_drafts.remove(conversationId) == null) return;
    _notify();
    await _saveDrafts();
  }

  Future<void> _loadDrafts() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final raw = prefs.getString(_kDraftsKey);
      if (raw == null || raw.isEmpty) return;
      final decoded = jsonDecode(raw);
      if (decoded is Map) {
        decoded.forEach((k, v) {
          final id = int.tryParse(k.toString());
          if (id != null && v is String && v.isNotEmpty) {
            _drafts[id] = v;
          }
        });
      }
    } catch (_) {}
  }

  Future<void> _saveDrafts() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(
        _kDraftsKey,
        jsonEncode(_drafts.map((k, v) => MapEntry(k.toString(), v))),
      );
    } catch (_) {}
  }

  // ---------- 已读回执显示开关 ----------

  /// 是否在己方气泡下显示送达状态（已送达/发送中/失败）。
  /// 注意：服务端只有 deliveryStatus（sent/failed），没有访客
  /// 已读回执接口，故这里显示的是送达回执而非访客已读；
  /// 真正的访客已读回执需服务端新增接口。
  bool showReceipts = true;

  Future<void> setShowReceipts(bool value) async {
    if (showReceipts == value) return;
    showReceipts = value;
    _notify();
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setBool(_kReceiptsKey, value);
    } catch (_) {}
  }

  // ---------- 实时访客在线数（导航角标用） ----------

  /// 访客页最近一次刷新到的在线人数（由 VisitorsPage 回填）。
  int visitorOnlineCount = 0;

  /// 在线数最近更新时间（超过 60 秒视为过期，导航不显示角标）。
  DateTime? visitorCountUpdatedAt;

  /// 访客在线数是否新鲜（60 秒内更新过）。
  bool get visitorCountFresh =>
      visitorCountUpdatedAt != null &&
      DateTime.now().difference(visitorCountUpdatedAt!).inSeconds < 60;

  void updateVisitorCount(int count) {
    visitorOnlineCount = count;
    visitorCountUpdatedAt = DateTime.now();
    _notify();
  }

  // ---------- 支付渠道状态（转账/红包入口置灰判断） ----------

  /// getPayStatus 的 configured；null 表示尚未加载。
  bool? payConfigured;

  Future<void> refreshPayStatus() async {
    try {
      final status = await _guard(() => _api.getPayStatus());
      payConfigured = status.configured;
      _notify();
    } catch (_) {
      // 未配置/失败时保持 null，入口按未配置置灰处理由调用方决定。
    }
  }

  // ---------- 当前会话的工单（右侧档案栏“工单”Tab） ----------

  /// 当前选中会话关联的工单（listTickets 全量拉取后本地按
  /// conversationId 过滤；G1：listTickets 无筛选参数）。
  List<Ticket> conversationTickets = [];

  Future<void> loadConversationTickets() async {
    final id = selectedId;
    if (id == null) {
      conversationTickets = [];
      return;
    }
    try {
      final all = await _guard(() => _api.listTickets());
      conversationTickets = all
          .where((t) => t.conversationId == id && !t.isDemo)
          .toList();
    } catch (_) {
      conversationTickets = [];
    }
    _notify();
  }

  /// 未读总数（本地求和，G2）。
  int get unreadTotal => unreadTotalOf(_conversations);

  /// 当前列表里出现过的全部标签（供标签筛选下拉用）。
  List<String> get allTags {
    final set = <String>{};
    for (final c in _conversations) {
      set.addAll(c.tagList);
    }
    final list = set.toList()..sort();
    return list;
  }

  /// 渠道列表（服务端 channelEnum 全量，固定写死枚举值）。
  static const List<String> channels = ['网站', '公众号', '小程序', 'APP', '对话链接'];

  // ---------- 选中会话 ----------

  int? selectedId;
  ConversationDetail? detail;
  bool detailLoading = false;
  String? detailError;

  /// 当前选中会话（列表快照或详情里的 conversation）。
  Conversation? get selectedConversation =>
      detail?.conversation ??
      (selectedId == null
          ? null
          : _conversations.where((c) => c.id == selectedId).firstOrNull);

  /// 选中会话是否被他人占用（占用快照有效且占用人不是本人）。
  bool get isOccupiedByOther {
    final c = selectedConversation;
    final occ = c?.occupancy;
    if (occ == null || !occ.active) return false;
    return occ.by.isNotEmpty && occ.by != _myAgentName;
  }

  /// 输入框是否可用：他人占用时置灰（管理员可绕过服务端校验，
  /// 故管理员不置灰；其余情况占用即不可写）。
  bool get inputEnabled {
    if (selectedConversation == null) return false;
    if (isOccupiedByOther && !_isAdmin) return false;
    if (selectedConversation!.status == 'closed') return false;
    return true;
  }

  /// 触发器执行日志（当前会话，供触发器胶囊匹配规则名）。
  List<TriggerLog> _triggerLogs = [];

  /// AI 质检记录（当前会话，关闭时服务端自动生成；无记录为 null）。
  QaSample? quality;

  /// 客户时间线（当前会话客户）。
  List<TimelineEvent> timeline = [];

  // ---------- 消息本地分页与待发送 ----------

  int _visibleMessageCount = kMessagePageSize;

  /// 当前可见的消息（详情消息的后 N 条 + 本地待发送消息）。
  /// 服务端一次返回全部消息（上限 500 条），分页是本地行为。
  List<Message> get visibleMessages {
    final all = detail?.messages ?? const <Message>[];
    final start = all.length > _visibleMessageCount
        ? all.length - _visibleMessageCount
        : 0;
    return all.sublist(start);
  }

  /// 是否还有更早的消息可加载。
  bool get hasMoreMessages =>
      (detail?.messages.length ?? 0) > _visibleMessageCount;

  /// 向上加载 30 条。
  void loadMoreMessages() {
    _visibleMessageCount += kMessagePageSize;
    _notify();
  }

  List<PendingMessage> _pending = [];

  List<PendingMessage> get pendingMessages => List.unmodifiable(_pending);

  /// 撤回一条本地待发送消息（仅发送失败/发送中的本地消息；
  /// 已落库的服务端消息无删除接口，见 API.md 缺口 G7）。
  /// 返回是否找到并移除。
  bool removePending(String localId) {
    final before = _pending.length;
    _pending = _pending.where((p) => p.localId != localId).toList();
    if (_pending.length != before) {
      _notify();
      return true;
    }
    return false;
  }

  // ---------- 话术 / 宏 / 技能组 / 设置 ----------

  List<Phrase> phrases = [];
  List<Macro> macros = [];
  List<SkillGroup> skillGroups = [];
  Settings? settings;

  /// 双向实时互译自动模式是否开启（settings.
  /// translationAutoReplyEnabled，服务端 v4.9.18；
  /// 设置未加载/旧服务端缺失按关闭，回复区不显示
  /// 明示条、不冒充已开启）。
  bool get translationAutoReplyEnabled =>
      settings?.translationAutoReplyEnabled ?? false;

  /// 会员等级名（settings.memberLevelNames，缺失时用默认四档）。
  List<String> get memberLevelNames =>
      settings?.memberLevelNames ?? const ['普通', '银卡', '金卡', '钻石卡'];

  /// 某访客当前的会员等级（settings.memberLevels[访客名]，缺失为 0）。
  int memberLevelOf(String visitorName) =>
      settings?.memberLevels[visitorName] ?? 0;

  /// 某姓名的头像地址（settings.avatarUrls，相对地址拼 baseUrl）。
  String? avatarUrlOf(String name) {
    final raw = settings?.avatarUrls[name];
    if (raw == null || raw.isEmpty) return null;
    if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
    if (raw.startsWith('/')) return '$baseUrl$raw';
    return '$baseUrl/$raw';
  }

  /// 把消息里的图片地址解析为可加载的完整 URL
  ///（sticker: 前缀的除外，调用方另行处理）。
  String? resolveImageUrl(String imageUrl) {
    if (imageUrl.isEmpty || imageUrl.startsWith('sticker:')) return null;
    if (imageUrl.startsWith('http://') || imageUrl.startsWith('https://')) {
      return imageUrl;
    }
    if (imageUrl.startsWith('/')) return '$baseUrl$imageUrl';
    return '$baseUrl/$imageUrl';
  }

  // ---------- 顶部概览与通知 ----------

  Stats? stats;
  List<AppNotification> notifications = [];

  int get unreadNotificationCount => notifications.length;

  // ---------- 轮询 ----------

  late final PollingTimer _listTimer = PollingTimer(
    onTick: _pollTick,
    foregroundInterval: const Duration(seconds: 3),
    backgroundInterval: const Duration(seconds: 12),
  );
  late final PollingTimer _statsTimer = PollingTimer(
    onTick: _statsTick,
    foregroundInterval: const Duration(seconds: 10),
    backgroundInterval: const Duration(seconds: 10),
  );

  bool _pollingStarted = false;

  // ---------- 增量同步与 SSE（服务端 v1.8.0+，老服务端自动降级） ----------

  /// 按 bucket|tag 分开的列表增量缓存（切换筛选互不污染游标）。
  final Map<String, ConversationListSyncCache> _listCaches = {};

  /// 按会话 id 的详情增量缓存（切走再回来仍可增量续拉）。
  final Map<int, ConversationDetailSyncCache> _detailCaches = {};

  /// 服务端是否支持增量协议：null=尚未探明，true=已见 sync 字段，
  /// false=老服务端（无 sync 或拒绝增量参数），此后只发全量请求。
  bool? _incrementalSupported;

  /// 增量协议探明结果（null 未探明 / true 支持 / false 已降级全量）。
  bool? get incrementalSyncSupported => _incrementalSupported;

  SseClient? _sse;
  bool _sseConnected = false;

  /// SSE 是否已连上（连上时轮询放宽到 15s/30s 兜底）。
  bool get sseConnected => _sseConnected;

  /// 当前列表轮询间隔（SSE 状态变化时随之放宽/恢复）。
  Duration get pollInterval => _listTimer.currentInterval;

  /// 列表/详情刷新串行链：轮询、SSE、写后刷新并发时排队执行，
  /// 避免增量游标被乱序响应冲退或全量/增量互相覆盖。
  Future<void> _listRefreshChain = Future.value();
  Future<void> _detailRefreshChain = Future.value();

  String get _listCacheKey => '${bucket.apiValue}|$tagFilter';

  /// 启动轮询：列表+详情自适应 3s/12s；统计+通知固定 10s；
  /// 同时订阅 SSE（不可用时静默降级，轮询间隔不变）。
  void startPolling() {
    if (_pollingStarted) return;
    _pollingStarted = true;
    _listTimer.startAdaptive();
    _statsTimer.startFixed(const Duration(seconds: 10));
    _startSse();
  }

  void stopPolling() {
    _pollingStarted = false;
    _listTimer.stop();
    _statsTimer.stop();
    _sse?.stop();
    _sse = null;
    _sseConnected = false;
    _listTimer.setIntervals(
      foreground: const Duration(seconds: 3),
      background: const Duration(seconds: 12),
    );
  }

  void _startSse() {
    _sse?.stop();
    final factory = sseClientFactory;
    _sse = factory != null
        ? factory(_onSseInvalidate, _onSseConnectionChanged)
        : SseClient(
            baseUrl: _api.client.baseUrl,
            tokenStorage: _api.client.tokenStorage,
            onInvalidate: _onSseInvalidate,
            onConnectionChanged: _onSseConnectionChanged,
          );
    _sse!.start();
  }

  /// SSE invalidate：立即增量拉取（拉取途中到达的信号由
  /// PollingTimer 排队补跑一次，不吞信号）。
  void _onSseInvalidate() {
    if (!_pollingStarted) return;
    unawaited(_listTimer.tickNow());
  }

  void _onSseConnectionChanged(bool connected) {
    _sseConnected = connected;
    // 连上放宽轮询兜底（前台 15s / 后台 30s），断开恢复 3s/12s。
    _listTimer.setIntervals(
      foreground: Duration(seconds: connected ? 15 : 3),
      background: Duration(seconds: connected ? 30 : 12),
    );
    _notify();
  }

  /// 是否为“老服务端不认增量参数”类错误（严格校验未知字段时）：
  /// 参数校验失败文案或点名增量参数名。命中时去掉增量参数重试全量。
  bool _isIncrementalParamError(ApiException e) {
    if (e.isAuthError) return false;
    const markers = [
      '参数校验',
      'sinceUpdatedAt',
      'includeSearchText',
      'sinceMessageId',
      'sinceEventId',
    ];
    return markers.any(e.message.contains);
  }

  Future<void> _pollTick() async {
    await refreshList(silent: true);
    if (selectedId != null) {
      await refreshDetail(silent: true);
    }
  }

  Future<void> _statsTick() async {
    await refreshStats(silent: true);
    await refreshNotifications(silent: true);
  }

  // ---------- 初始化与刷新 ----------

  /// 首次加载：列表 + 话术/宏/技能组/设置 + 统计 + 通知。
  Future<void> init() async {
    await refreshList();
    // 配置类只在进入时拉一次，不轮询（API.md §4.1）。
    unawaited(_loadReferenceData());
    unawaited(_loadLocalPrefs());
    unawaited(refreshPayStatus());
    await refreshStats(silent: true);
    await refreshNotifications(silent: true);
  }

  /// 加载本地偏好：星标、草稿、回执显示开关（失败时用默认值）。
  Future<void> _loadLocalPrefs() async {
    await _loadStarred();
    await _loadDrafts();
    try {
      final prefs = await SharedPreferences.getInstance();
      showReceipts = prefs.getBool(_kReceiptsKey) ?? true;
    } catch (_) {
      showReceipts = true;
    }
    _notify();
  }

  Future<void> _loadReferenceData() async {
    try {
      phrases = await _guard(() => _api.listPhrases());
    } catch (_) {
      phrases = [];
    }
    try {
      macros = await _guard(() => _api.listMacros());
    } catch (_) {
      macros = [];
    }
    try {
      skillGroups = await _guard(() => _api.listSkillGroups());
    } catch (_) {
      skillGroups = [];
    }
    try {
      settings = await _guard(() => _api.getSettings());
    } catch (_) {
      settings = null;
    }
    _notify();
  }

  /// 刷新会话列表。服务端 v1.8.0+ 走增量合并（30 秒全量校准，
  /// [forceFull] 可强制全量）；老服务端自动降级全量，行为同旧版。
  Future<void> refreshList({bool silent = false, bool forceFull = false}) {
    final run = _listRefreshChain.then(
      (_) => _refreshListOnce(silent: silent, forceFull: forceFull),
    );
    _listRefreshChain = run.catchError((_) {});
    return run;
  }

  Future<void> _refreshListOnce({
    required bool silent,
    required bool forceFull,
  }) async {
    final key = _listCacheKey;
    final bucketValue = bucket.apiValue;
    final tag = tagFilter;
    if (!silent) {
      listLoading = true;
      listError = null;
      _notify();
    }
    try {
      final list = await _fetchListMerged(
        key: key,
        bucketValue: bucketValue,
        tag: tag,
        forceFull: forceFull,
      );
      // 拉取途中用户切了 bucket/tag：缓存已更新，但不覆盖当前展示。
      if (key == _listCacheKey) {
        _conversations = list;
        onConversationsUpdated?.call(_conversations);
      }
      listError = null;
    } on ApiException catch (e) {
      if (!silent) listError = e.message;
      onPollFailed?.call();
    } finally {
      if (!silent) {
        listLoading = false;
      }
      _notify();
    }
  }

  /// 拉取并合并列表：增量/全量/降级/truncated 重拉都在这里收口。
  Future<List<Conversation>> _fetchListMerged({
    required String key,
    required String bucketValue,
    required String tag,
    required bool forceFull,
  }) async {
    final cache = _listCaches.putIfAbsent(key, ConversationListSyncCache.new);
    var full =
        forceFull ||
        _incrementalSupported == false ||
        cache.needsFull(DateTime.now());
    while (true) {
      final supported = _incrementalSupported != false;
      ConversationListResult result;
      try {
        result = await _guard(
          () => _api.listConversationsSync(
            bucket: bucketValue,
            tag: tag.isEmpty ? null : tag,
            sinceUpdatedAt: supported ? (full ? 0 : cache.since) : null,
            includeSearchText: supported ? full : null,
          ),
        );
      } on ApiException catch (e) {
        if (supported && _isIncrementalParamError(e)) {
          // 老服务端严格校验未知参数：标记不支持，去参数重试全量。
          _incrementalSupported = false;
          _listCaches.remove(key);
          full = true;
          continue;
        }
        rethrow;
      }
      if (result.sync == null) {
        // 老服务端无增量协议：原样全量，之后不再带增量参数。
        _incrementalSupported = false;
        _listCaches.remove(key);
        return result.conversations;
      }
      _incrementalSupported = true;
      if (!full && result.sync!.truncated) {
        // 变更行超过 200 被截断：立即全量重拉校准。
        full = true;
        continue;
      }
      return full
          ? cache.applyFull(result, DateTime.now())
          : cache.applyIncremental(result);
    }
  }

  /// 刷新当前会话详情。服务端 v1.8.0+ 走增量合并（30 秒全量
  /// 校准，[forceFull] 可强制全量）；老服务端自动降级全量。
  Future<void> refreshDetail({bool silent = false, bool forceFull = false}) {
    final id = selectedId;
    if (id == null) return Future.value();
    final run = _detailRefreshChain.then(
      (_) => _refreshDetailOnce(id, silent: silent, forceFull: forceFull),
    );
    _detailRefreshChain = run.catchError((_) {});
    return run;
  }

  Future<void> _refreshDetailOnce(
    int id, {
    required bool silent,
    required bool forceFull,
  }) async {
    if (!silent) {
      detailLoading = true;
      detailError = null;
      _notify();
    }
    try {
      final cache = _detailCaches.putIfAbsent(
        id,
        ConversationDetailSyncCache.new,
      );
      var full =
          forceFull ||
          _incrementalSupported == false ||
          cache.needsFull(DateTime.now());
      while (true) {
        final supported = _incrementalSupported != false;
        ConversationDetail result;
        try {
          result = await _guard(
            () => _api.getConversationSync(
              id: id,
              sinceMessageId: supported
                  ? (full ? 0 : cache.lastMessageId)
                  : null,
              sinceEventId: supported ? (full ? 0 : cache.lastEventId) : null,
            ),
          );
        } on ApiException catch (e) {
          if (supported && _isIncrementalParamError(e)) {
            _incrementalSupported = false;
            _detailCaches.remove(id);
            full = true;
            continue;
          }
          rethrow;
        }
        _applyDetailResult(id, result, full: full);
        break;
      }
      detailError = null;
    } on ApiException catch (e) {
      if (!silent) detailError = e.message;
    } finally {
      if (!silent) detailLoading = false;
      _notify();
    }
  }

  /// 把一次 getConversation 响应合并进详情缓存并更新展示与列表行。
  /// 无 sync（老服务端）或会话不存在时不走缓存、原样展示。
  void _applyDetailResult(
    int id,
    ConversationDetail result, {
    required bool full,
  }) {
    ConversationDetail merged;
    if (result.sync == null) {
      _incrementalSupported = false;
      _detailCaches.remove(id);
      merged = result;
    } else {
      _incrementalSupported = true;
      if (result.conversation == null) {
        _detailCaches.remove(id);
        merged = result;
      } else {
        final cache = _detailCaches.putIfAbsent(
          id,
          ConversationDetailSyncCache.new,
        );
        merged = cache.apply(result, full: full, now: DateTime.now());
      }
    }
    if (selectedId == id) {
      detail = merged;
    }
    // 详情刷新顺带更新列表行（未读/占用等），并同步进各筛选缓存，
    // 避免下一轮增量合并冲回旧快照；详情行不带 searchText，保留旧值。
    final conv = merged.conversation;
    if (conv != null) {
      for (final cache in _listCaches.values) {
        cache.updateRowFromDetail(conv);
      }
      final currentCache = _listCaches[_listCacheKey];
      if (currentCache != null && _incrementalSupported == true) {
        _conversations = currentCache.rows;
      } else {
        final idx = _conversations.indexWhere((c) => c.id == conv.id);
        if (idx >= 0) {
          _conversations[idx] = conv.searchText.isEmpty
              ? conv.withSearchText(_conversations[idx].searchText)
              : conv;
        }
      }
    }
  }

  Future<void> refreshStats({bool silent = false}) async {
    try {
      // 顶部概览取 stats 全部范围真实数据（API.md §3.16）。
      stats = await _guard(() => _api.stats(range: 'all'));
      if (!silent) _notify();
    } catch (_) {
      // 统计失败不阻塞工作台，只保留旧值。
    }
  }

  Future<void> refreshNotifications({bool silent = false}) async {
    try {
      notifications = await _guard(() => _api.listNotifications());
      if (!silent) _notify();
    } catch (_) {
      // 通知失败不阻塞工作台。
    }
  }

  Future<void> markAllNotificationsRead() async {
    if (notifications.isEmpty) return;
    final ids = notifications.map((n) => n.id).toList();
    try {
      await _guard(() => _api.markNotificationsRead(ids: ids));
      notifications = [];
      _notify();
    } on ApiException {
      // 标记失败时保留通知，调用方已在外层提示。
      rethrow;
    }
  }

  // ---------- 选会话 ----------

  /// 选中会话：重置本地分页与待发送，拉详情 + 触发器日志 + 质检 + 时间线。
  Future<void> selectConversation(int id) async {
    if (selectedId == id && detail != null) return;
    selectedId = id;
    detail = null;
    detailError = null;
    _pending = [];
    _triggerLogs = [];
    quality = null;
    timeline = [];
    conversationTickets = [];
    _visibleMessageCount = kMessagePageSize;
    _notify();
    await refreshDetail();
    unawaited(_loadConversationExtras(id));
    unawaited(loadConversationTickets());
  }

  Future<void> _loadConversationExtras(int id) async {
    try {
      _triggerLogs = await _guard(
        () => _api.listTriggerLogs(conversationId: id, limit: 100),
      );
    } catch (_) {
      _triggerLogs = [];
    }
    try {
      quality = await _guard(() => _api.getAiQuality(conversationId: id));
    } catch (_) {
      quality = null;
    }
    final conv = selectedConversation;
    final key = (conv?.contact.isNotEmpty ?? false)
        ? conv!.contact
        : (conv?.memberId.isNotEmpty ?? false)
        ? conv!.memberId
        : '';
    if (key.isNotEmpty) {
      try {
        timeline = await _guard(
          () => _api.getCustomerTimeline(customerKey: key),
        );
      } catch (_) {
        timeline = [];
      }
    }
    _notify();
  }

  /// 触发器自动回复的规则名：按时间邻近匹配执行日志。
  ///
  /// 服务端 msgOut 不带规则字段；此处取含 auto_reply 动作的日志，
  /// 与消息 createdAt 相差 ≤ 30 秒即视为同一条自动回复。
  /// 匹配不上返回 null（不编造规则名）。
  String? triggerRuleNameFor(Message message) {
    if (message.sender != 'ai' || message.createdAt == null) return null;
    for (final log in _triggerLogs) {
      final hasAutoReply = log.actions.any((a) => a.type == 'auto_reply');
      if (!hasAutoReply || log.createdAt == null) continue;
      final diff = log.createdAt!
          .difference(message.createdAt!)
          .inSeconds
          .abs();
      if (diff <= 30) return log.ruleName;
    }
    return null;
  }

  // ---------- 发送消息 ----------

  int _pendingSeq = 0;

  /// 发送文字消息（乐观本地消息 + 发送中状态）。
  ///
  /// - needConfirm：命中敏感词，本次未发送，UI 应二次确认后
  ///   带 confirmSensitive=true 再调一次。
  /// - delivered=false：服务端已落库为 failed，刷新详情拿真实
  ///   失败消息（可 retryMessage 重试）。
  /// - 抛 ApiException：网络/占用等失败，本地消息标失败，可重新发送。
  Future<SendOutcome> sendText(
    String body, {
    bool confirmSensitive = false,
    String? translationOriginalBody,
    String? translationSourceLocale,
    String? translationTargetLocale,
    bool? translationConfirmed,
  }) async {
    final id = selectedId;
    if (id == null) {
      return const SendOutcome(kind: SendOutcomeKind.failed, message: '未选择会话');
    }
    final text = body.trim();
    if (text.isEmpty) {
      return const SendOutcome(kind: SendOutcomeKind.failed, message: '消息为空');
    }
    final localId =
        'local-${DateTime.now().millisecondsSinceEpoch}-${_pendingSeq++}';
    final pending = PendingMessage(
      localId: localId,
      body: text,
      createdAt: DateTime.now(),
    );
    _pending = [..._pending, pending];
    _notify();
    markActivityThrottled();
    try {
      final result = await _guard(
        () => _api.agentSend(
          conversationId: id,
          body: text,
          confirmSensitive: confirmSensitive ? true : null,
          translationOriginalBody: translationOriginalBody,
          translationSourceLocale: translationSourceLocale,
          translationTargetLocale: translationTargetLocale,
          translationConfirmed: translationConfirmed,
        ),
      );
      if (result.needConfirm) {
        _pending = _pending.where((p) => p.localId != localId).toList();
        _notify();
        return SendOutcome(
          kind: SendOutcomeKind.needConfirm,
          hits: result.hits,
        );
      }
      // 无论 delivered 与否都刷新详情：成功取新消息，
      // 失败取服务端落库的 failed 消息（带真实 id，可重试）。
      _pending = _pending.where((p) => p.localId != localId).toList();
      unawaited(clearDraft(id));
      await refreshDetail(silent: true);
      await refreshList(silent: true);
      if (!result.delivered) {
        return SendOutcome(
          kind: SendOutcomeKind.failed,
          message: result.failureReason.isEmpty ? '发送失败' : result.failureReason,
          translationStatus: result.translationStatus,
          translationMessage: result.translationMessage,
        );
      }
      return SendOutcome(
        kind: SendOutcomeKind.sent,
        translationStatus: result.translationStatus,
        translationMessage: result.translationMessage,
      );
    } on ApiException catch (e) {
      _pending = _pending
          .map(
            (p) => p.localId == localId
                ? p.copyWith(status: 'failed', failureReason: e.message)
                : p,
          )
          .toList();
      _notify();
      return SendOutcome(kind: SendOutcomeKind.failed, message: e.message);
    }
  }

  /// 重发一条本地发送失败的消息（重新调 agentSend）。
  Future<SendOutcome> retryPending(PendingMessage pending) async {
    _pending = _pending.where((p) => p.localId != pending.localId).toList();
    _notify();
    return sendText(pending.body);
  }

  /// 重发一条服务端已落库的失败消息（retryMessage，需真实 id）。
  Future<SendOutcome> retryServerMessage(Message message) async {
    try {
      final result = await _guard(
        () => _api.retryMessage(messageId: message.id),
      );
      await refreshDetail(silent: true);
      if (!result.delivered) {
        return SendOutcome(
          kind: SendOutcomeKind.failed,
          message: result.failureReason.isEmpty ? '重发失败' : result.failureReason,
        );
      }
      return const SendOutcome(kind: SendOutcomeKind.sent);
    } on ApiException catch (e) {
      return SendOutcome(kind: SendOutcomeKind.failed, message: e.message);
    }
  }

  /// 发送小聚表情（sticker:name，12 个表情名见 API.md §5.2）。
  Future<SendOutcome> sendSticker(String stickerName) async {
    final id = selectedId;
    if (id == null) {
      return const SendOutcome(kind: SendOutcomeKind.failed, message: '未选择会话');
    }
    markActivityThrottled();
    try {
      await _guard(
        () => _api.sendImageMessage(
          conversationId: id,
          senderRole: 'agent',
          sticker: stickerName,
        ),
      );
      await refreshDetail(silent: true);
      await refreshList(silent: true);
      return const SendOutcome(kind: SendOutcomeKind.sent);
    } on ApiException catch (e) {
      return SendOutcome(kind: SendOutcomeKind.failed, message: e.message);
    }
  }

  /// 发送图片（Base64 ≤ 5MB，API.md §5.2 / 缺口 G4）。
  Future<SendOutcome> sendImage(List<int> bytes, String mimeType) async {
    final id = selectedId;
    if (id == null) {
      return const SendOutcome(kind: SendOutcomeKind.failed, message: '未选择会话');
    }
    if (bytes.length > 5 * 1024 * 1024) {
      return const SendOutcome(
        kind: SendOutcomeKind.failed,
        message: '图片超过 5MB，请压缩后重试',
      );
    }
    markActivityThrottled();
    try {
      final base64 = _base64Encode(bytes);
      await _guard(
        () => _api.sendImageMessage(
          conversationId: id,
          senderRole: 'agent',
          dataBase64: base64,
          mimeType: mimeType,
        ),
      );
      await refreshDetail(silent: true);
      await refreshList(silent: true);
      return const SendOutcome(kind: SendOutcomeKind.sent);
    } on ApiException catch (e) {
      return SendOutcome(kind: SendOutcomeKind.failed, message: e.message);
    }
  }

  /// 发送语音消息（录音插件录制，容器/时长服务端校验）。
  Future<SendOutcome> sendVoice(
    List<int> bytes,
    String mimeType,
    int durationSec,
  ) async {
    final id = selectedId;
    if (id == null) {
      return const SendOutcome(kind: SendOutcomeKind.failed, message: '未选择会话');
    }
    if (bytes.isEmpty) {
      return const SendOutcome(
        kind: SendOutcomeKind.failed,
        message: '语音为空，请重新录制',
      );
    }
    if (bytes.length > 5 * 1024 * 1024) {
      return const SendOutcome(
        kind: SendOutcomeKind.failed,
        message: '语音超过 5MB，请缩短录制时长后重发',
      );
    }
    markActivityThrottled();
    try {
      await _guard(
        () => _api.sendVoiceMessage(
          conversationId: id,
          mimeType: mimeType,
          durationSec: durationSec,
          dataBase64: _base64Encode(bytes),
        ),
      );
      await refreshDetail(silent: true);
      await refreshList(silent: true);
      return const SendOutcome(kind: SendOutcomeKind.sent);
    } on ApiException catch (e) {
      return SendOutcome(kind: SendOutcomeKind.failed, message: e.message);
    }
  }

  /// 发送文件消息（PDF/文档/表格/压缩包等，单个不超过 5MB，
  /// 扩展名与文件头魔数服务端校验）。
  Future<SendOutcome> sendFile(List<int> bytes, String fileName) async {
    final id = selectedId;
    if (id == null) {
      return const SendOutcome(kind: SendOutcomeKind.failed, message: '未选择会话');
    }
    if (bytes.length > 5 * 1024 * 1024) {
      return const SendOutcome(
        kind: SendOutcomeKind.failed,
        message: '文件超过 5MB，请换一个较小的文件',
      );
    }
    if (bytes.isEmpty) {
      return const SendOutcome(
        kind: SendOutcomeKind.failed,
        message: '文件为空，请重新选择文件',
      );
    }
    markActivityThrottled();
    try {
      await _guard(
        () => _api.sendFileMessage(
          conversationId: id,
          fileName: fileName,
          dataBase64: _base64Encode(bytes),
        ),
      );
      await refreshDetail(silent: true);
      await refreshList(silent: true);
      return const SendOutcome(kind: SendOutcomeKind.sent);
    } on ApiException catch (e) {
      return SendOutcome(kind: SendOutcomeKind.failed, message: e.message);
    }
  }

  // ---------- 会话操作 ----------

  /// 接入/认领（intent=accept，抢接保护：已被他人接入时服务端拒绝）。
  Future<void> acceptConversation() async {
    final id = selectedId;
    if (id == null) return;
    await _guard(() => _api.updateConversation(id: id, intent: 'accept'));
    await refreshDetail(silent: true);
    await refreshList(silent: true);
  }

  /// 抢接第一步：只返回当前占用人信息，不抢接。
  Future<TakeoverResult> takeoverPreview() async {
    final id = selectedId;
    if (id == null) throw const ApiException('未选择会话');
    return _guard(() => _api.takeoverConversation(conversationId: id));
  }

  /// 抢接第二步：确认后执行抢接（超时 10 分钟自动释放是服务端行为）。
  Future<TakeoverResult> takeoverConfirm({String? reason}) async {
    final id = selectedId;
    if (id == null) throw const ApiException('未选择会话');
    final result = await _guard(
      () => _api.takeoverConversation(
        conversationId: id,
        reason: reason,
        confirmed: true,
      ),
    );
    await refreshDetail(silent: true);
    await refreshList(silent: true);
    return result;
  }

  /// 暂停：传暂停回流时间；[until] 为 null 时取消暂停（恢复等待中）。
  Future<void> snooze(DateTime? until) async {
    final id = selectedId;
    if (id == null) return;
    if (until == null) {
      await _guard(() => _api.updateConversation(id: id, clearSnooze: true));
    } else {
      await _guard(() => _api.updateConversation(id: id, snoozeUntil: until));
    }
    await refreshDetail(silent: true);
    await refreshList(silent: true);
  }

  /// 结束会话（状态改为 closed；服务端尽力生成 AI 摘要与质检）。
  Future<void> closeConversation() async {
    final id = selectedId;
    if (id == null) return;
    await _guard(() => _api.updateConversation(id: id, status: 'closed'));
    await refreshDetail(silent: true);
    await refreshList(silent: true);
  }

  /// 发起转接：选技能组→选组内客服或进公共池；原因与摘要必填。
  Future<Transfer> transferConversation({
    String? toGroup,
    String? toAgent,
    required String reason,
    required String summary,
    String? todo,
  }) async {
    final id = selectedId;
    if (id == null) throw const ApiException('未选择会话');
    final record = await _guard(
      () => _api.transferConversation(
        conversationId: id,
        reason: reason,
        summary: summary,
        toGroup: toGroup,
        toAgent: toAgent,
        todo: todo,
      ),
    );
    await refreshDetail(silent: true);
    return record;
  }

  /// 接手待接手交接卡片。
  Future<void> acceptTransfer(int recordId) async {
    await _guard(() => _api.acceptTransfer(recordId: recordId));
    await refreshDetail(silent: true);
    await refreshList(silent: true);
  }

  /// 拒绝转接（自动回落原客服），原因必填。
  Future<void> rejectTransfer(int recordId, String reason) async {
    await _guard(() => _api.rejectTransfer(recordId: recordId, reason: reason));
    await refreshDetail(silent: true);
    await refreshList(silent: true);
  }

  /// 撤回待接手转接（v4.9.5，仅发起人/管理员，服务端
  /// 校验）。返回会话去向 fallback（agent/waiting/kept）。
  Future<String> cancelTransfer(int recordId, String reason) async {
    final r = await _guard(
      () => _api.cancelTransfer(recordId: recordId, reason: reason),
    );
    await refreshDetail(silent: true);
    await refreshList(silent: true);
    return r.fallback;
  }

  /// 执行宏（一键多步：回复 → 标签 → 指派 → 改状态）。
  Future<MacroExecuteResult> executeMacro(int macroId) async {
    final id = selectedId;
    if (id == null) throw const ApiException('未选择会话');
    final result = await _guard(
      () => _api.executeMacro(conversationId: id, macroId: macroId),
    );
    await refreshDetail(silent: true);
    await refreshList(silent: true);
    return result;
  }

  /// 设置优先级。
  ///
  /// 注意（服务端缺口，实测确认）：v1.7.0 的 updateConversation
  /// zod 请求体里没有 priority 字段（见 server/src/actions.ts:4749–
  /// 4760），zod 默认丢弃未知字段，服务端 patch 也不写 priority。
  /// 因此本方法先按任务要求把 priority 随 updateConversation 发出，
  /// 再重读会话校验是否生效；未生效时明确报错，不假装改成功。
  /// 彻底修复需服务端在 updateConversation 增加 priority 字段。
  Future<void> updatePriority(String priority) async {
    final id = selectedId;
    if (id == null) return;
    await _guard(
      () => _api.client.call('updateConversation', {
        'id': id,
        'priority': priority,
      }),
    );
    final supported = _incrementalSupported != false;
    final d = await _guard(
      () => _api.getConversationSync(
        id: id,
        sinceMessageId: supported ? 0 : null,
        sinceEventId: supported ? 0 : null,
      ),
    );
    if (d.conversation?.priority != priority) {
      throw const ApiException(
        '服务端当前版本不支持修改会话优先级（updateConversation 无 priority 字段）',
      );
    }
    _applyDetailResult(id, d, full: true);
    _notify();
    await refreshList(silent: true);
  }

  /// 设置标签（逗号分隔）。
  Future<void> updateTags(String tags) async {
    final id = selectedId;
    if (id == null) return;
    await _guard(() => _api.updateConversation(id: id, tags: tags));
    await refreshDetail(silent: true);
    await refreshList(silent: true);
  }

  /// 设置客户备注。
  Future<void> updateNote(String note) async {
    final id = selectedId;
    if (id == null) return;
    await _guard(() => _api.updateConversation(id: id, note: note));
    await refreshDetail(silent: true);
    await refreshList(silent: true);
  }

  /// 建工单。描述为空时服务端自动带入 AI 摘要要点
  ///（API.md §3.10 saveTicket 备注），客户端不自行拼凑。
  Future<int> createTicket({
    required String title,
    String? description,
    String? contact,
    String? priority,
  }) async {
    final id = selectedId;
    return _guard(
      () => _api.saveTicket(
        title: title,
        description: description,
        contact: contact,
        priority: priority,
        conversationId: id,
      ),
    );
  }

  /// 手动编辑 AI 会话摘要。
  Future<void> updateAiSummary(String summary) async {
    final id = selectedId;
    if (id == null) return;
    final result = await _guard(
      () => _api.updateAiSummary(conversationId: id, summary: summary),
    );
    final conv = detail?.conversation;
    if (conv != null && result.aiSummary.isNotEmpty) {
      detail = ConversationDetail(
        conversation: _copyConversationWithSummary(conv, result.aiSummary),
        messages: detail!.messages,
        latestTransfer: detail!.latestTransfer,
        customerTags: detail!.customerTags,
        events: detail!.events,
        sync: detail!.sync,
      );
    }
    _notify();
  }

  /// 改客户会员等级（0–3）。
  Future<void> setMemberLevel(String visitorName, int level) async {
    await _guard(() => _api.setMemberLevel(name: visitorName, level: level));
    // 本地同步更新 settings 里的映射，避免等下次 getSettings。
    final s = settings;
    if (s != null) {
      final levels = Map<String, int>.of(s.memberLevels)..[visitorName] = level;
      settings = _copySettingsWithLevels(s, levels);
    }
    _notify();
  }

  // ---------- AI ----------

  /// AI 回复建议（2–3 条，点选填入，永不自动发送）。
  Future<SuggestReplyResult> suggestReply({String? draft}) async {
    final id = selectedId;
    if (id == null) {
      return const SuggestReplyResult(suggestions: [], aiGenerated: false);
    }
    return _guard(() => _api.suggestReply(conversationId: id, draft: draft));
  }

  /// 润色一段回复草稿。
  Future<PolishReplyResult> polishReply(String text) async {
    return _guard(() => _api.polishReply(text: text));
  }

  // ---------- 活跃上报 ----------

  DateTime? _lastActivityAt;

  /// 真实操作（点击/按键）时上报活跃，60 秒节流
  ///（API.md §4.5：列表轮询不算操作，否则占用超时永远触发不了）。
  void markActivityThrottled() {
    final now = DateTime.now();
    if (_lastActivityAt != null &&
        now.difference(_lastActivityAt!).inSeconds < 60) {
      return;
    }
    _lastActivityAt = now;
    unawaited(_guard(() => _api.markActivity()).catchError((_) => false));
  }

  // ---------- 内部 ----------

  /// 统一包一层：鉴权失败时通知持有者（跳回登录页），再原样抛出。
  Future<T> _guard<T>(Future<T> Function() fn) async {
    try {
      return await fn();
    } on ApiException catch (e) {
      if (e.isAuthError) onAuthError?.call();
      rethrow;
    }
  }

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    stopPolling();
    super.dispose();
  }
}

/// Base64 编码（纯 Base64，不含 data: 前缀，API.md §5.1/§5.2）。
String _base64Encode(List<int> bytes) => base64Encode(bytes);

/// Conversation 没有 copyWith：手工拼一个只改 aiSummary 的副本。
Conversation _copyConversationWithSummary(Conversation conv, String summary) {
  return Conversation(
    id: conv.id,
    visitorName: conv.visitorName,
    contact: conv.contact,
    channel: conv.channel,
    status: conv.status,
    priority: conv.priority,
    assignee: conv.assignee,
    unread: conv.unread,
    tags: conv.tags,
    note: conv.note,
    satisfaction: conv.satisfaction,
    sourcePage: conv.sourcePage,
    routingGroup: conv.routingGroup,
    memberId: conv.memberId,
    isDemo: conv.isDemo,
    snoozedUntil: conv.snoozedUntil,
    handoffQuestion: conv.handoffQuestion,
    handoffAiAnswer: conv.handoffAiAnswer,
    handoffReason: conv.handoffReason,
    handoffAt: conv.handoffAt,
    aiSummary: summary,
    aiSummaryUpdatedAt: DateTime.now().toUtc(),
    handledAt: conv.handledAt,
    occupancy: conv.occupancy,
    lastMessage: conv.lastMessage,
    lastMessageSourceRef: conv.lastMessageSourceRef,
    searchText: conv.searchText,
    createdAt: conv.createdAt,
    updatedAt: conv.updatedAt,
  );
}

/// Settings 没有 copyWith：手工拼一个只改 memberLevels 的副本。
Settings _copySettingsWithLevels(Settings s, Map<String, int> levels) {
  return Settings(
    brandName: s.brandName,
    welcome: s.welcome,
    offlineMessage: s.offlineMessage,
    aiMode: s.aiMode,
    aiName: s.aiName,
    widgetColor: s.widgetColor,
    quickButtons: s.quickButtons,
    channels: s.channels,
    agents: s.agents,
    seatLimit: s.seatLimit,
    memberLevelNames: s.memberLevelNames,
    memberLevels: levels,
    assignStrategy: s.assignStrategy,
    queueEnabled: s.queueEnabled,
    returningCustomerFirst: s.returningCustomerFirst,
    lastAssignedAgent: s.lastAssignedAgent,
    channelId: s.channelId,
    httpTools: s.httpTools,
    accountStatus: s.accountStatus,
    notifyVisit: s.notifyVisit,
    notifyMessage: s.notifyMessage,
    soundReminder: s.soundReminder,
    avatarUrls: s.avatarUrls,
    avatarOverrides: s.avatarOverrides,
    quickLoginWechatEnabled: s.quickLoginWechatEnabled,
    quickLoginQqEnabled: s.quickLoginQqEnabled,
    wechatAppId: s.wechatAppId,
    hasWechatSecret: s.hasWechatSecret,
    wechatRedirectUri: s.wechatRedirectUri,
    qqAppId: s.qqAppId,
    hasQqAppKey: s.hasQqAppKey,
    qqRedirectUri: s.qqRedirectUri,
    accountPhone: s.accountPhone,
    accountEmail: s.accountEmail,
    hasAccountPassword: s.hasAccountPassword,
    twoFactorEnabled: s.twoFactorEnabled,
    updateServerUrl: s.updateServerUrl,
    updateChannel: s.updateChannel,
    updateAutoInstall: s.updateAutoInstall,
    verifySmsUrl: s.verifySmsUrl,
    hasVerifySmsToken: s.hasVerifySmsToken,
    verifySmsTemplateId: s.verifySmsTemplateId,
    verifySmsSignName: s.verifySmsSignName,
    verifyEmailProvider: s.verifyEmailProvider,
    verifyEmailUrl: s.verifyEmailUrl,
    hasVerifyEmailToken: s.hasVerifyEmailToken,
    verifyEmailFrom: s.verifyEmailFrom,
    payProvider: s.payProvider,
    payMerchantId: s.payMerchantId,
    hasPayApiKey: s.hasPayApiKey,
    sla: s.sla,
    occupancyTimeoutMinutes: s.occupancyTimeoutMinutes,
    translationAutoReplyEnabled: s.translationAutoReplyEnabled,
  );
}
