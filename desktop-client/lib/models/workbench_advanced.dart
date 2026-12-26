/// 工作台进阶组模型（客户端 v0.20.0）：保存筛选视图
/// （服务端 v4.4.2）、重复会话合并（v4.3.2）、标签治理
/// （v4.2.8）、交接摘要编辑确认（v2.8.1/v3.7.9）、
/// 消息翻译（v2.8.0/v4.0.3）、账号状态总览（v2.8.5）。
///
/// 权限口径逐项核对服务端 v4.9.8：个人视图只本人可见可用
/// （管理员也看不到他人个人视图），团队共享视图全员可用、
/// 仅管理员维护，更新不许改范围；会话合并认会员标识或
/// 联系方式强标识相同，管理员或双方接待人均为本人/无人
/// 接待可合，演示会话不合并、不可撤销；标签治理仅管理员，
/// 意图: 系统标签不可改名删除；交接摘要只有当前接待客服、
/// 转接发起人、待接手指定客服/技能组成员或管理员可编辑
/// 确认，无交接不能凭空造；翻译未开启回 disabled、开启未
/// 配置 Webhook 回 not_configured（译文为空显示原文，
/// 不编造），未送达/已撤回/非文本消息服务端拒绝；账号
/// 状态总览登录客服可用，严重度与提示由服务端合并判定。
library;

import 'json_helpers.dart';

List<Map<String, dynamic>> _maps(dynamic v) => v is List
    ? v.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList()
    : <Map<String, dynamic>>[];

/// 保存筛选视图（savedViewOut）。
class SavedView {
  final int id;
  final String name;

  /// personal 个人 / shared 团队共享。
  final String scope;
  final String ownerName;

  /// mine/waiting/all/snoozed/closed。
  final String bucket;

  /// all/网站/微信/APP/对话链接（服务端枚举）。
  final String channel;
  final String search;
  final String tag;
  final bool awaitingOnly;
  final bool starredOnly;
  final bool followedOnly;

  /// recent / waiting_longest。
  final String sort;
  final bool mine;
  final bool canEdit;
  final DateTime? createdAt;
  final DateTime? updatedAt;

  const SavedView({
    this.id = 0,
    this.name = '',
    this.scope = 'personal',
    this.ownerName = '',
    this.bucket = 'all',
    this.channel = 'all',
    this.search = '',
    this.tag = '',
    this.awaitingOnly = false,
    this.starredOnly = false,
    this.followedOnly = false,
    this.sort = 'recent',
    this.mine = false,
    this.canEdit = false,
    this.createdAt,
    this.updatedAt,
  });

  bool get isShared => scope == 'shared';

  factory SavedView.fromJson(Map<String, dynamic> j) => SavedView(
    id: asInt(j['id']),
    name: asString(j['name']),
    scope: asString(j['scope'], 'personal'),
    ownerName: asString(j['ownerName']),
    bucket: asString(j['bucket'], 'all'),
    channel: asString(j['channel'], 'all'),
    search: asString(j['search']),
    tag: asString(j['tag']),
    awaitingOnly: asBool(j['awaitingOnly']),
    starredOnly: asBool(j['starredOnly']),
    followedOnly: asBool(j['followedOnly']),
    sort: asString(j['sort'], 'recent'),
    mine: asBool(j['mine']),
    canEdit: asBool(j['canEdit']),
    createdAt: asDateTime(j['createdAt']),
    updatedAt: asDateTime(j['updatedAt']),
  );

  /// 视图条件的人话摘要（列表行展示）。
  String get summary {
    final parts = <String>[
      switch (bucket) {
        'mine' => '我的',
        'waiting' => '等待中',
        'snoozed' => '已暂停',
        'closed' => '已关闭',
        _ => '全部',
      },
      if (channel != 'all') channel,
      if (search.isNotEmpty) '关键词「$search」',
      if (tag.isNotEmpty) '标签「$tag」',
      if (awaitingOnly) '待回复',
      if (starredOnly) '星标',
      if (followedOnly) '我关注',
      if (sort == 'waiting_longest') '等待最久在前',
    ];
    return parts.join(' · ');
  }
}

/// 重复会话合并结果（mergeConversations）。
class MergeConversationsResult {
  final bool ok;
  final int sourceId;
  final int targetId;
  final int movedMessages;
  final int movedNotes;
  final int movedTickets;
  final String message;

  const MergeConversationsResult({
    this.ok = false,
    this.sourceId = 0,
    this.targetId = 0,
    this.movedMessages = 0,
    this.movedNotes = 0,
    this.movedTickets = 0,
    this.message = '',
  });

  factory MergeConversationsResult.fromJson(Map<String, dynamic> j) =>
      MergeConversationsResult(
        ok: asBool(j['ok']),
        sourceId: asInt(j['sourceId']),
        targetId: asInt(j['targetId']),
        movedMessages: asInt(j['movedMessages']),
        movedNotes: asInt(j['movedNotes']),
        movedTickets: asInt(j['movedTickets']),
        message: asString(j['message']),
      );
}

/// 标签用量行（listTagUsage）。
class TagUsage {
  final String tag;

  /// 意图: 系统标签，不可改名删除。
  final bool system;
  final int conversations;
  final int macros;
  final int triggerConditions;
  final int triggerActions;
  final int qaRules;

  const TagUsage({
    this.tag = '',
    this.system = false,
    this.conversations = 0,
    this.macros = 0,
    this.triggerConditions = 0,
    this.triggerActions = 0,
    this.qaRules = 0,
  });

  factory TagUsage.fromJson(Map<String, dynamic> j) => TagUsage(
    tag: asString(j['tag']),
    system: asBool(j['system']),
    conversations: asInt(j['conversations']),
    macros: asInt(j['macros']),
    triggerConditions: asInt(j['triggerConditions']),
    triggerActions: asInt(j['triggerActions']),
    qaRules: asInt(j['qaRules']),
  );
}

class TagUsageList {
  final int total;
  final List<TagUsage> items;
  const TagUsageList({this.total = 0, this.items = const []});
  factory TagUsageList.fromJson(Map<String, dynamic> j) => TagUsageList(
    total: asInt(j['total']),
    items: _maps(j['items']).map(TagUsage.fromJson).toList(),
  );
}

/// 标签改名/删除结果（renameTag/deleteTag 同形）。
class TagGovernResult {
  final bool ok;
  final String fromTag;
  final String toTag;
  final int conversations;
  final int macros;
  final int triggerRules;
  final int qaRules;

  /// 并发改过未硬盖的行数。
  final int skipped;

  const TagGovernResult({
    this.ok = false,
    this.fromTag = '',
    this.toTag = '',
    this.conversations = 0,
    this.macros = 0,
    this.triggerRules = 0,
    this.qaRules = 0,
    this.skipped = 0,
  });

  factory TagGovernResult.fromJson(Map<String, dynamic> j) => TagGovernResult(
    ok: asBool(j['ok']),
    fromTag: asString(j['fromTag']),
    toTag: asString(j['toTag']),
    conversations: asInt(j['conversations']),
    macros: asInt(j['macros']),
    triggerRules: asInt(j['triggerRules']),
    qaRules: asInt(j['qaRules']),
    skipped: asInt(j['skipped']),
  );

  String get summary =>
      '会话 $conversations · 宏 $macros · 触发器 $triggerRules · '
      '质检规则 $qaRules${skipped > 0 ? ' · 并发跳过 $skipped' : ''}';
}

/// 交接摘要五字段（handoffSummaryOut）。
class HandoffSummary {
  final String demand;
  final String attempted;
  final String emotionIntent;
  final String keyInfo;
  final String todo;

  const HandoffSummary({
    this.demand = '',
    this.attempted = '',
    this.emotionIntent = '',
    this.keyInfo = '',
    this.todo = '',
  });

  bool get isEmpty =>
      demand.trim().isEmpty &&
      attempted.trim().isEmpty &&
      emotionIntent.trim().isEmpty &&
      keyInfo.trim().isEmpty &&
      todo.trim().isEmpty;

  factory HandoffSummary.fromJson(Map<String, dynamic> j) => HandoffSummary(
    demand: asString(j['demand']),
    attempted: asString(j['attempted']),
    emotionIntent: asString(j['emotionIntent']),
    keyInfo: asString(j['keyInfo']),
    todo: asString(j['todo']),
  );

  Map<String, dynamic> toJson() => {
    'demand': demand,
    'attempted': attempted,
    'emotionIntent': emotionIntent,
    'keyInfo': keyInfo,
    'todo': todo,
  };
}

/// 交接摘要编辑确认结果（updateHandoffSummary）。
class HandoffSummaryUpdateResult {
  final bool ok;
  final HandoffSummary summary;
  final String source;
  final String confirmedBy;
  final DateTime? confirmedAt;

  const HandoffSummaryUpdateResult({
    this.ok = false,
    this.summary = const HandoffSummary(),
    this.source = '',
    this.confirmedBy = '',
    this.confirmedAt,
  });

  factory HandoffSummaryUpdateResult.fromJson(Map<String, dynamic> j) =>
      HandoffSummaryUpdateResult(
        ok: asBool(j['ok']),
        summary: j['handoffSummary'] is Map
            ? HandoffSummary.fromJson(
                Map<String, dynamic>.from(j['handoffSummary'] as Map),
              )
            : const HandoffSummary(),
        source: asString(j['handoffSummarySource']),
        confirmedBy: asString(j['confirmedBy']),
        confirmedAt: asDateTime(j['confirmedAt']),
      );
}

/// 语言代码展示名（未知代码原样展示，不猜；空串为空）。
String translateLocaleLabel(String locale) {
  for (final (code, label) in translateLocales) {
    if (code == locale) return label;
  }
  return locale;
}

/// 访客语言判定来源中文标注（服务端 v4.9.18
/// localeSource）：window 访客窗口语言 /
/// text 按文本识别 / uncertain 语言不确定；
/// 旧服务端缺失或未知值为空串，不冒充。
String translationLocaleSourceLabel(String localeSource) =>
    switch (localeSource) {
      'window' => '访客窗口语言',
      'text' => '按文本识别',
      'uncertain' => '语言不确定',
      _ => '',
    };

/// 翻译状态中文标注（translateMessage /
/// previewReplyTranslation 共用）：非 ok 一律
/// 只显示/发送原文，不编造译文。
String translationStatusLabel(String status) => switch (status) {
  'ok' => '已译',
  'disabled' => '实时互译未开启',
  'not_configured' => '未配置实时互译',
  'failed' => '翻译失败',
  'uncertain' => '语言不确定',
  'same_locale' => '与目标语言相同，无需翻译',
  'rate_limited' => '翻译调用过于频繁',
  _ => status,
};

/// 消息翻译结果（translateMessage）。status:
/// disabled 未开启 / not_configured 未配置 Webhook /
/// ok 已译 / failed 调用失败 / uncertain 语言不确定 /
/// same_locale 与目标语言相同（后两类服务端 v4.9.18
/// 新增）；非 ok 时译文为空、只显示原文。
class TranslateMessageResult {
  final String status;
  final String translatedText;
  final String targetLocale;
  final String message;

  /// 服务端按消息内容识别的源语言（v4.9.11 候选新增；旧服务端为空）。
  final String sourceLocale;

  /// 译文来自服务端缓存、未再调用翻译 Webhook（v4.9.11 候选新增）。
  final bool cached;

  /// 访客语言判定来源（服务端 v4.9.18）：
  /// window 访客窗口语言 / text 按文本识别 /
  /// uncertain 语言不确定；旧服务端缺失为空串。
  final String localeSource;

  /// 语言判定不确定（服务端 v4.9.18）：只显示原文，
  /// 不按猜测的语言翻译。旧服务端缺失为 false。
  final bool localeUncertain;

  /// 译文为机器翻译（服务端 v4.9.18）：界面须标注
  /// 「机器翻译」。旧服务端缺失为 false，界面按
  /// status=ok 兜底标注。
  final bool machineTranslated;

  const TranslateMessageResult({
    this.status = '',
    this.translatedText = '',
    this.targetLocale = 'zh-CN',
    this.message = '',
    this.sourceLocale = '',
    this.cached = false,
    this.localeSource = '',
    this.localeUncertain = false,
    this.machineTranslated = false,
  });

  /// 源语言展示名（未知代码原样展示，不猜）。
  String get sourceLocaleLabel => translateLocaleLabel(sourceLocale);

  /// 目标语言展示名（未知代码原样展示，不猜）。
  String get targetLocaleLabel => translateLocaleLabel(targetLocale);

  /// 语言判定来源中文标注（缺失/未知为空）。
  String get localeSourceLabel => translationLocaleSourceLabel(localeSource);

  bool get isOk => status == 'ok' && translatedText.isNotEmpty;

  /// 语言不确定：status=uncertain 或服务端明示
  /// localeUncertain，只显示原文。
  bool get isUncertain => status == 'uncertain' || localeUncertain;

  bool get isNotConfigured => status == 'not_configured';
  bool get isDisabled => status == 'disabled';
  bool get isSameLocale => status == 'same_locale';

  /// 非 ok 时的如实提示（服务端原话优先，缺失时按
  /// 状态补中文说明；一律明示只显示原文）。
  String get noticeText {
    if (isOk) return '';
    final base = message.isNotEmpty
        ? message
        : '${translationStatusLabel(status)}，消息按原文显示';
    return base.contains('原文') ? base : '$base（只显示原文）';
  }

  factory TranslateMessageResult.fromJson(Map<String, dynamic> j) =>
      TranslateMessageResult(
        status: asString(j['status']),
        translatedText: asString(j['translatedText']),
        targetLocale: asString(j['targetLocale'], 'zh-CN'),
        message: asString(j['message']),
        sourceLocale: asString(j['sourceLocale']),
        cached: asBool(j['cached']),
        localeSource: asString(j['localeSource']),
        localeUncertain: asBool(j['localeUncertain']),
        machineTranslated: asBool(j['machineTranslated']),
      );
}

/// 回复译文预览结果（previewReplyTranslation，服务端
/// v4.9.18 新增）：客服回复发送前先译成访客语言预览，
/// 客服确认后才带翻译元数据走 agentSend 发送；status
/// 非 ok（disabled 未开启 / not_configured 未配置实时
/// 互译 / failed 失败 / uncertain 语言不确定 /
/// same_locale 与访客同语言 / rate_limited 限流）时
/// 译文为空，只能发送原文，不编造译文。旧服务端无此
/// action 时调用抛错，界面如实提示可发原文。
class PreviewReplyTranslationResult {
  final String status;
  final String translatedText;
  final String originalText;
  final String sourceLocale;
  final String targetLocale;

  /// 访客语言判定来源：window / text / uncertain。
  final String localeSource;
  final bool localeUncertain;

  /// 自动互译模式是否开启（settings.
  /// translationAutoReplyEnabled 的服务端回读）。
  final bool autoReplyEnabled;
  final String message;

  const PreviewReplyTranslationResult({
    this.status = '',
    this.translatedText = '',
    this.originalText = '',
    this.sourceLocale = '',
    this.targetLocale = '',
    this.localeSource = '',
    this.localeUncertain = false,
    this.autoReplyEnabled = false,
    this.message = '',
  });

  bool get isOk => status == 'ok' && translatedText.isNotEmpty;

  /// 可确认发送译文（ok 且有译文）。
  bool get canSendTranslated => isOk;

  bool get isUncertain => status == 'uncertain' || localeUncertain;
  bool get isNotConfigured => status == 'not_configured';
  bool get isDisabled => status == 'disabled';
  bool get isSameLocale => status == 'same_locale';
  bool get isRateLimited => status == 'rate_limited';

  String get sourceLocaleLabel => translateLocaleLabel(sourceLocale);
  String get targetLocaleLabel => translateLocaleLabel(targetLocale);
  String get localeSourceLabel => translationLocaleSourceLabel(localeSource);

  /// 状态中文标注。
  String get statusLabel => translationStatusLabel(status);

  /// 非 ok 时的如实提示（服务端原话优先；一律明示
  /// 可发送原文）。
  String get noticeText {
    if (isOk) return '';
    final base = message.isNotEmpty
        ? message
        : '${translationStatusLabel(status)}，未生成译文';
    return base.contains('原文') ? base : '$base，可发送原文';
  }

  factory PreviewReplyTranslationResult.fromJson(Map<String, dynamic> j) =>
      PreviewReplyTranslationResult(
        status: asString(j['status']),
        translatedText: asString(j['translatedText']),
        originalText: asString(j['originalText']),
        sourceLocale: asString(j['sourceLocale']),
        targetLocale: asString(j['targetLocale']),
        localeSource: asString(j['localeSource']),
        localeUncertain: asBool(j['localeUncertain']),
        autoReplyEnabled: asBool(j['autoReplyEnabled']),
        message: asString(j['message']),
      );
}

/// 翻译目标语言（服务端 visitorLocaleEnum）。
const List<(String, String)> translateLocales = [
  ('zh-CN', '简体中文'),
  ('zh-TW', '繁體中文'),
  ('en', 'English'),
  ('ja', '日本語'),
  ('ko', '한국어'),
  ('es', 'Español'),
  ('fr', 'Français'),
  ('de', 'Deutsch'),
];

/// 账号状态总览提示（getAccountStatusOverview.hints）。
class AccountStatusHint {
  /// critical / warn / info。
  final String level;
  final String text;

  /// 可执行去向标识（服务端 target，界面只展示不跳转猜测）。
  final String target;

  const AccountStatusHint({
    this.level = 'info',
    this.text = '',
    this.target = '',
  });

  factory AccountStatusHint.fromJson(Map<String, dynamic> j) =>
      AccountStatusHint(
        level: asString(j['level'], 'info'),
        text: asString(j['text']),
        target: asString(j['target']),
      );
}

/// 账号状态总览（getAccountStatusOverview）。
class AccountStatusOverview {
  /// critical / warn / ok。
  final String severity;
  final String headline;
  final List<AccountStatusHint> hints;

  /// trial / expiring / expired / seatsFull。
  final String accountStatus;
  final String licenceStatus;
  final String tier;
  final String tierLabel;
  final int trialDaysLeft;
  final String maintenanceUntil;
  final int? maintenanceDaysLeft;
  final bool proFeatures;
  final String licenceMessage;
  final int seatsOnline;
  final int seatsLimit;
  final bool seatsUnlimited;
  final String aiQuotaMode;
  final int aiQuotaBalance;
  final bool aiQuotaLowBalance;
  final bool aiQuotaExhausted;
  final int unreadNotices;
  final DateTime? checkedAt;

  const AccountStatusOverview({
    this.severity = 'ok',
    this.headline = '',
    this.hints = const [],
    this.accountStatus = 'trial',
    this.licenceStatus = '',
    this.tier = '',
    this.tierLabel = '',
    this.trialDaysLeft = 0,
    this.maintenanceUntil = '',
    this.maintenanceDaysLeft,
    this.proFeatures = false,
    this.licenceMessage = '',
    this.seatsOnline = 0,
    this.seatsLimit = 0,
    this.seatsUnlimited = false,
    this.aiQuotaMode = 'own_model',
    this.aiQuotaBalance = 0,
    this.aiQuotaLowBalance = false,
    this.aiQuotaExhausted = false,
    this.unreadNotices = 0,
    this.checkedAt,
  });

  factory AccountStatusOverview.fromJson(Map<String, dynamic> j) {
    final licence = j['licence'] is Map
        ? Map<String, dynamic>.from(j['licence'] as Map)
        : const <String, dynamic>{};
    final seats = j['seats'] is Map
        ? Map<String, dynamic>.from(j['seats'] as Map)
        : const <String, dynamic>{};
    final quota = j['aiQuota'] is Map
        ? Map<String, dynamic>.from(j['aiQuota'] as Map)
        : const <String, dynamic>{};
    return AccountStatusOverview(
      severity: asString(j['severity'], 'ok'),
      headline: asString(j['headline']),
      hints: _maps(j['hints']).map(AccountStatusHint.fromJson).toList(),
      accountStatus: asString(j['accountStatus'], 'trial'),
      licenceStatus: asString(licence['status']),
      tier: asString(licence['tier']),
      tierLabel: asString(licence['tierLabel']),
      trialDaysLeft: asInt(licence['trialDaysLeft']),
      maintenanceUntil: asString(licence['maintenanceUntil']),
      maintenanceDaysLeft: licence['maintenanceDaysLeft'] == null
          ? null
          : asInt(licence['maintenanceDaysLeft']),
      proFeatures: asBool(licence['proFeatures']),
      licenceMessage: asString(licence['message']),
      seatsOnline: asInt(seats['online']),
      seatsLimit: asInt(seats['limit']),
      seatsUnlimited: asBool(seats['unlimited']),
      aiQuotaMode: asString(quota['mode'], 'own_model'),
      aiQuotaBalance: asInt(quota['balance']),
      aiQuotaLowBalance: asBool(quota['lowBalance']),
      aiQuotaExhausted: asBool(quota['exhausted']),
      unreadNotices: asInt(j['unreadNotices']),
      checkedAt: asDateTime(j['checkedAt']),
    );
  }
}
