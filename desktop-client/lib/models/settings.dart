/// 设置模型（API.md §2.10 settingsSchema）。
///
/// getSettings / saveSettings 的 settings 对象。saveSettings 只接受
/// 完整对象整包提交（见 API.md §3.3）。
///
/// 缺字段说明（本模型未 1:1 全量复刻 settingsSchema，省略的字段
/// 均为客户端用不到或服务端内部管理的字段，提交 saveSettings 时
/// 调用方应以 getSettings 回读的完整对象为底叠加修改后提交，
/// 不要用本模型 toJson() 拼一个“全新”对象去覆盖）：
/// - 未建模：avatarOverrides（只能经 setAvatar/removeAvatar 修改，
///   saveSettings 保留旧值；回读的 avatarUrls 已单独建模）、
///   updateInstanceId 与 updateBlacklist（服务端管理，普通保存保留旧值）。
/// - 秘密字段只留 hasXxx 标记、不存明文：wechatAppSecret、qqAppKey、
///   accountPasswordHash、verifySmsToken、verifyEmailToken、payApiKey
///   回读时一律清空、只给 has* 标记；toJson() 里这些字段固定输出空串，
///   服务端保留旧值——客户端不要把回读到的空串当成“用户清空了密钥”
///   再主动提交覆盖（服务端已做保留，但客户端不要主动传空去“清除”）。
/// - pay* 三列（payProvider / payMerchantId / payApiKey）只能经
///   getPayConfig / savePayConfig 修改，saveSettings 保留旧值；
///   本模型只保留只读的渠道与打码商户号展示字段。
/// - accountPasswordHash 只能经账号安全专用动作修改，
///   saveSettings 保留旧值。
library;

import 'channel_admin.dart';
import 'json_helpers.dart';

/// 接入渠道开关（channels 项）。
class ChannelSetting {
  /// 渠道名：网站 / 公众号 / 小程序 / APP / 对话链接。
  final String name;
  final bool enabled;

  /// 渠道 AI 接待模式：inherit 沿用全局 / always /
  /// offline / off（服务端 v2.8.2 起，旧服务端缺失
  /// 按 inherit 兼容）。改渠道 AI 配置走专用动作
  /// saveChannelAiConfig，本字段只供整包保存带回
  /// 防覆盖与只读展示。
  final String aiMode;

  /// 渠道转人工阈值（服务端 v4.9.19 候选新增
  /// channels[].aiHandoffThreshold）：null=沿用全局
  /// aiHandoffThreshold，数值 0–0.9 为本渠道独立
  /// 阈值；旧服务端缺失按 null 兼容。
  final double? aiHandoffThreshold;

  const ChannelSetting({
    this.name = '',
    this.enabled = true,
    this.aiMode = 'inherit',
    this.aiHandoffThreshold,
  });

  factory ChannelSetting.fromJson(Map<String, dynamic> json) {
    return ChannelSetting(
      name: asString(json['name']),
      enabled: asBool(json['enabled'], true),
      aiMode: asString(json['aiMode'], 'inherit'),
      aiHandoffThreshold: asNullableDouble(json['aiHandoffThreshold']),
    );
  }

  Map<String, dynamic> toJson() => {
    'name': name,
    'enabled': enabled,
    'aiMode': aiMode,
    'aiHandoffThreshold': aiHandoffThreshold,
  };
}

/// 访客语言枚举与中文名（服务端 v4.8.2 坐席接待语言 /
/// v4.9.1 知识库适用语言共用同一枚举）。
const visitorLocaleLabels = <String, String>{
  'zh-CN': '简体中文',
  'en': '英语',
  'zh-TW': '繁体中文',
  'ja': '日语',
  'ko': '韩语',
  'es': '西班牙语',
  'fr': '法语',
  'de': '德语',
};

/// 语言代码中文名；空串（知识条目通用）显示「通用」，
/// 未知代码原样返回不冒充。
String visitorLocaleLabel(String locale) =>
    locale.isEmpty ? '通用' : (visitorLocaleLabels[locale] ?? locale);

/// 坐席（settings.agents 项）。
class AgentSetting {
  final String name;

  /// 所属技能组名。
  final String group;
  final bool online;

  /// 关联账号（≤40 字，默认 ""）。
  final String account;

  /// 在线状态：online / busy / offline。
  final String presence;
  final bool enabled;

  /// 同时接待上限 1–50，默认 5。
  final int capacity;

  /// 可接待访客语言标注（服务端 v4.8.2，settings.agents[].languages，
  /// 认访客 8 种语言枚举）。空=未标注，自动分配默认只认简体中文；
  /// 标注了外语但没标简体中文的坐席不再进简体中文优先池。
  /// 仅管理员经 saveSettings 修改，普通客服只读供转接判断。
  final List<String> languages;

  const AgentSetting({
    this.name = '',
    this.group = '',
    this.online = false,
    this.account = '',
    this.presence = 'offline',
    this.enabled = true,
    this.capacity = 5,
    this.languages = const [],
  });

  factory AgentSetting.fromJson(Map<String, dynamic> json) {
    return AgentSetting(
      name: asString(json['name']),
      group: asString(json['group']),
      online: asBool(json['online']),
      account: asString(json['account']),
      presence: asString(json['presence'], 'offline'),
      enabled: asBool(json['enabled'], true),
      capacity: asInt(json['capacity'], 5),
      languages: asStringList(
        json['languages'],
      ).where(visitorLocaleLabels.containsKey).toList(),
    );
  }

  Map<String, dynamic> toJson() => {
    'name': name,
    'group': group,
    'online': online,
    'account': account,
    'presence': presence,
    'enabled': enabled,
    'capacity': capacity,
    'languages': languages,
  };
}

/// AI HTTP 工具参数（httpTools[].params 项）。
class HttpToolParam {
  final String name;

  /// 类型：string / number / boolean / array。
  final String type;

  /// 来源：ai / system。
  final String source;

  /// 系统变量名（source=system 时有效）。
  final String systemVar;
  final String description;

  const HttpToolParam({
    this.name = '',
    this.type = 'string',
    this.source = 'ai',
    this.systemVar = '',
    this.description = '',
  });

  factory HttpToolParam.fromJson(Map<String, dynamic> json) {
    return HttpToolParam(
      name: asString(json['name']),
      type: asString(json['type'], 'string'),
      source: asString(json['source'], 'ai'),
      systemVar: asString(json['systemVar']),
      description: asString(json['description']),
    );
  }

  Map<String, dynamic> toJson() => {
    'name': name,
    'type': type,
    'source': source,
    'systemVar': systemVar,
    'description': description,
  };
}

/// AI HTTP 工具（settings.httpTools 项，最多 20 个）。
class HttpTool {
  final String id;
  final String name;
  final String description;
  final String url;

  /// 方法：GET / POST / PUT / PATCH / DELETE。
  final String method;

  /// 鉴权方式：none / apiKey / bearer。
  final String authType;

  /// 鉴权值（回读时若服务端清洗则为空；本模型不主动持久化明文，
  /// 提交时按 getSettings 回读值原样带回）。
  final String authValue;

  /// 是否存有鉴权值（标记）。
  final bool hasAuth;
  final List<HttpToolParam> params;
  final bool enabled;

  const HttpTool({
    this.id = '',
    this.name = '',
    this.description = '',
    this.url = '',
    this.method = 'GET',
    this.authType = 'none',
    this.authValue = '',
    this.hasAuth = false,
    this.params = const [],
    this.enabled = true,
  });

  factory HttpTool.fromJson(Map<String, dynamic> json) {
    return HttpTool(
      id: asString(json['id']),
      name: asString(json['name']),
      description: asString(json['description']),
      url: asString(json['url']),
      method: asString(json['method'], 'GET'),
      authType: asString(json['authType'], 'none'),
      authValue: asString(json['authValue']),
      hasAuth: asBool(json['hasAuth']),
      params: asMapList(
        json['params'],
      ).map((m) => HttpToolParam.fromJson(m)).toList(),
      enabled: asBool(json['enabled'], true),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'name': name,
    'description': description,
    'url': url,
    'method': method,
    'authType': authType,
    'authValue': authValue,
    'hasAuth': hasAuth,
    'params': params.map((p) => p.toJson()).toList(),
    'enabled': enabled,
  };
}

/// 单个优先级的 SLA 时限（小时）。
class SlaLevel {
  final int firstResponseHours;
  final int resolveHours;

  const SlaLevel({this.firstResponseHours = 8, this.resolveHours = 24});

  factory SlaLevel.fromJson(Map<String, dynamic> json) {
    return SlaLevel(
      firstResponseHours: asInt(json['firstResponseHours'], 8),
      resolveHours: asInt(json['resolveHours'], 24),
    );
  }

  Map<String, dynamic> toJson() => {
    'firstResponseHours': firstResponseHours,
    'resolveHours': resolveHours,
  };
}

/// 工单 SLA 时限（settings.sla）。
/// 默认：低 24/72、普通 8/24、高 4/8、紧急 1/4（小时）。
class SlaConfig {
  final SlaLevel low;
  final SlaLevel normal;
  final SlaLevel high;
  final SlaLevel urgent;

  const SlaConfig({
    this.low = const SlaLevel(firstResponseHours: 24, resolveHours: 72),
    this.normal = const SlaLevel(firstResponseHours: 8, resolveHours: 24),
    this.high = const SlaLevel(firstResponseHours: 4, resolveHours: 8),
    this.urgent = const SlaLevel(firstResponseHours: 1, resolveHours: 4),
  });

  factory SlaConfig.fromJson(Map<String, dynamic> json) {
    SlaLevel level(String key, SlaLevel fallback) {
      final v = json[key];
      if (v is Map) {
        return SlaLevel.fromJson(Map<String, dynamic>.from(v));
      }
      return fallback;
    }

    return SlaConfig(
      low: level('低', const SlaLevel(firstResponseHours: 24, resolveHours: 72)),
      normal: level(
        '普通',
        const SlaLevel(firstResponseHours: 8, resolveHours: 24),
      ),
      high: level('高', const SlaLevel(firstResponseHours: 4, resolveHours: 8)),
      urgent: level(
        '紧急',
        const SlaLevel(firstResponseHours: 1, resolveHours: 4),
      ),
    );
  }

  Map<String, dynamic> toJson() => {
    '低': low.toJson(),
    '普通': normal.toJson(),
    '高': high.toJson(),
    '紧急': urgent.toJson(),
  };
}

/// 设置（settings 对象，客户端用得到的字段）。
class Settings {
  // -- 品牌与欢迎 --
  final String brandName;
  final String welcome;
  final String offlineMessage;

  // -- AI 接待 --
  /// AI 接待方式：always 始终 / offline 仅离线 / off 关闭。
  final String aiMode;

  /// 全局转人工阈值（服务端 v4.9.19 候选新增
  /// settings.aiHandoffThreshold，默认 0.3 为存量
  /// 低置信口径）：知识问题重叠率低于此值且匹配分
  /// <10 判低置信转人工；渠道未独立配置时沿用此值。
  /// 旧服务端缺失按 0.3 兼容，整包保存时旧服务端
  /// 未下发且为默认值不带该字段（设置页口径）。
  final double aiHandoffThreshold;
  final String aiName;
  final String widgetColor;
  final List<String> quickButtons;

  // -- 渠道与坐席 --
  final List<ChannelSetting> channels;
  final List<AgentSetting> agents;

  /// 坐席上限（同时在线接待人数），默认 5。
  final int seatLimit;

  // -- 会员 --
  final List<String> memberLevelNames;
  final Map<String, int> memberLevels;

  // -- 分配 --
  /// 分配策略：round_robin 轮流 / priority 优先。
  final String assignStrategy;
  final bool queueEnabled;
  final bool returningCustomerFirst;
  final String lastAssignedAgent;

  // -- 渠道标识 --
  final String channelId;

  // -- AI HTTP 工具 --
  final List<HttpTool> httpTools;

  /// 账号状态（设置里可切换演示）：trial / expiring / expired / seatsFull。
  final String accountStatus;

  // -- 提醒 --
  final bool notifyVisit;
  final bool notifyMessage;
  final bool soundReminder;

  // -- 头像 --
  /// 头像覆盖 key 映射（Record<姓名, blobs key>）；只能经
  /// setAvatar/removeAvatar 修改，saveSettings 保留旧值。
  /// 本模型不主动构造该映射，fromJson 原样保留、toJson 原样带回。
  final Map<String, String> avatarOverrides;

  /// 回读时服务端现算的可访问地址（Record<姓名, 可访问地址>），不落库。
  final Map<String, String> avatarUrls;

  // -- 快捷登录 --
  final bool quickLoginWechatEnabled;
  final bool quickLoginQqEnabled;
  final String wechatAppId;

  /// 只留标记：服务端是否存有微信 AppSecret（明文永不回显）。
  final bool hasWechatSecret;
  final String wechatRedirectUri;
  final String qqAppId;

  /// 只留标记：服务端是否存有 QQ AppKey（明文永不回显）。
  final bool hasQqAppKey;
  final String qqRedirectUri;

  // -- 账号安全 --
  final String accountPhone;
  final String accountEmail;

  /// 只留标记：是否已设登录密码（PBKDF2 哈希永不回显）。
  final bool hasAccountPassword;
  final bool twoFactorEnabled;

  // -- 在线更新（只针对服务端部署包，见 API.md §5.4 / 缺口 G6） --
  final String updateServerUrl;

  /// 更新通道：stable / beta。
  final String updateChannel;
  final bool updateAutoInstall;

  // -- 短信验证码服务 --
  final String verifySmsUrl;

  /// 只留标记：服务端是否存有短信服务 token（明文永不回显）。
  final bool hasVerifySmsToken;
  final String verifySmsTemplateId;
  final String verifySmsSignName;

  // -- 邮箱验证码服务 --
  /// 邮箱服务商：webhook / resend。
  final String verifyEmailProvider;
  final String verifyEmailUrl;

  /// 只留标记：服务端是否存有邮箱服务 token（明文永不回显）。
  final bool hasVerifyEmailToken;
  final String verifyEmailFrom;

  // -- 支付渠道（只读展示；修改走 getPayConfig/savePayConfig） --
  /// 支付渠道：none / wechat / alipay。
  final String payProvider;

  /// 打码商户号（getSettings 只回渠道与打码商户号，密钥永不回显）。
  final String payMerchantId;

  /// 只留标记：服务端是否存有支付密钥。
  final bool hasPayApiKey;

  // -- SLA 与占用 --
  final SlaConfig sla;

  /// 占用超时分钟数，默认 10。
  final int occupancyTimeoutMinutes;

  /// 结单小结咨询分类清单（v4.7.3，管理员在设置维护；旧服务端缺失为空）。
  final List<String> wrapupCategories;

  /// 敏感号码自动打码（服务端 v4.8.0，settings.piiMaskEnabled，
  /// 默认开启、仅管理员可关）：身份证号/银行卡号落库前打码
  /// 只留前四后四；存量明文经 maskHistoricalPii 一键补打。
  final bool piiMaskEnabled;

  /// 久未回复升级提醒阈值分钟（服务端 v4.8.1，
  /// settings.unansweredAlertMinutes，0=关闭默认，1–1440，
  /// 仅管理员可改）：超阈值先提醒接待客服，3 倍升级管理员。
  final int unansweredAlertMinutes;

  /// 访客隐私同意门（服务端 v4.8.7，默认关闭、存量接入
  /// 行为不变）：开启须填版本且说明与链接至少一项，链接
  /// 只认 https（本机 localhost 例外）；关闭保留已填内容。
  /// 四字段入模型防整包保存被默认关闭覆盖。
  final bool privacyConsentEnabled;
  final String privacyConsentVersion;
  final String privacyConsentText;
  final String privacyConsentUrl;

  /// 微信客服渠道（服务端 v2.8.2 接口先行）：secret/token/
  /// EncodingAESKey 只存服务端，回读只给 has 标记；无企业
  /// 微信资质保持未启用/未配置，不假装接通。入模型防整包
  /// 保存被默认关闭覆盖。
  final bool wechatKfEnabled;
  final String wechatKfCorpId;
  final bool hasWechatKfSecret;
  final bool hasWechatKfToken;
  final bool hasWechatKfEncodingAesKey;
  final String wechatKfOpenKfid;

  /// APP 离线推送回调（v2.8.9）：不直连 APNs/FCM，回调到
  /// 管理员自备推送服务；token 只给 has 标记。
  final bool pushCallbackEnabled;
  final String pushCallbackUrl;
  final bool hasPushCallbackToken;

  /// 图片文字提取（v2.8.9）：无内置 OCR，经管理员自备
  /// Webhook 提取；token 只给 has 标记。
  final bool ocrEnabled;
  final String ocrWebhookUrl;
  final bool hasOcrWebhookToken;

  /// 远程 MCP 服务器（v2.8.1，最多 10 个）：authValue
  /// 回读只给 hasAuth，保存留空保留服务端原凭据。
  final List<McpServerConfig> mcpServers;

  /// 数据保留天数（v2.8.8，0=永久保留默认）：超期对话/
  /// 附件由 cleanupExpiredData 或每小时自动清理。
  final int conversationRetentionDays;
  final int attachmentRetentionDays;

  /// 双向实时互译自动模式（服务端 v4.9.18，
  /// settings.translationAutoReplyEnabled，默认关闭、
  /// 仅管理员开启）：开启后访客消息自动译成客服语言、
  /// 客服回复自动译成访客语言；翻译经管理员自备
  /// Webhook，未配置/语言不确定只显示/发送原文。
  /// 入模型防整包保存被默认关闭覆盖；普通客服只看
  /// 状态（工作台明示条/设置页只读行），不改开关。
  final bool translationAutoReplyEnabled;

  const Settings({
    this.brandName = '聚众客服',
    this.welcome = '您好，我是智能客服小助手，有什么可以帮您？',
    this.offlineMessage = '',
    this.aiMode = 'always',
    this.aiHandoffThreshold = 0.3,
    this.aiName = 'AI 客服',
    this.widgetColor = '#2563eb',
    this.quickButtons = const [],
    this.channels = const [],
    this.agents = const [],
    this.seatLimit = 5,
    this.memberLevelNames = const ['普通', '银卡', '金卡', '钻石卡'],
    this.memberLevels = const {},
    this.assignStrategy = 'round_robin',
    this.queueEnabled = true,
    this.returningCustomerFirst = false,
    this.lastAssignedAgent = '',
    this.channelId = '',
    this.httpTools = const [],
    this.accountStatus = 'trial',
    this.notifyVisit = true,
    this.notifyMessage = true,
    this.soundReminder = true,
    this.avatarOverrides = const {},
    this.avatarUrls = const {},
    this.quickLoginWechatEnabled = true,
    this.quickLoginQqEnabled = true,
    this.wechatAppId = '',
    this.hasWechatSecret = false,
    this.wechatRedirectUri = '',
    this.qqAppId = '',
    this.hasQqAppKey = false,
    this.qqRedirectUri = '',
    this.accountPhone = '',
    this.accountEmail = '',
    this.hasAccountPassword = false,
    this.twoFactorEnabled = false,
    this.updateServerUrl = '',
    this.updateChannel = 'stable',
    this.updateAutoInstall = false,
    this.verifySmsUrl = '',
    this.hasVerifySmsToken = false,
    this.verifySmsTemplateId = '',
    this.verifySmsSignName = '',
    this.verifyEmailProvider = 'webhook',
    this.verifyEmailUrl = '',
    this.hasVerifyEmailToken = false,
    this.verifyEmailFrom = '',
    this.payProvider = 'none',
    this.payMerchantId = '',
    this.hasPayApiKey = false,
    this.sla = const SlaConfig(),
    this.occupancyTimeoutMinutes = 10,
    this.wrapupCategories = const [],
    this.piiMaskEnabled = true,
    this.unansweredAlertMinutes = 0,
    this.privacyConsentEnabled = false,
    this.privacyConsentVersion = '',
    this.privacyConsentText = '',
    this.privacyConsentUrl = '',
    this.wechatKfEnabled = false,
    this.wechatKfCorpId = '',
    this.hasWechatKfSecret = false,
    this.hasWechatKfToken = false,
    this.hasWechatKfEncodingAesKey = false,
    this.wechatKfOpenKfid = '',
    this.pushCallbackEnabled = false,
    this.pushCallbackUrl = '',
    this.hasPushCallbackToken = false,
    this.ocrEnabled = false,
    this.ocrWebhookUrl = '',
    this.hasOcrWebhookToken = false,
    this.mcpServers = const [],
    this.conversationRetentionDays = 0,
    this.attachmentRetentionDays = 0,
    this.translationAutoReplyEnabled = false,
  });

  /// 会员等级名（level 0–3 对应 memberLevelNames[level]）。
  String memberLevelName(int level) {
    if (level < 0 || level >= memberLevelNames.length) return '普通';
    return memberLevelNames[level];
  }

  factory Settings.fromJson(Map<String, dynamic> json) {
    Map<String, String> stringMap(dynamic v) {
      if (v is Map) {
        return v.map((k, val) => MapEntry(k.toString(), val.toString()));
      }
      return <String, String>{};
    }

    Map<String, int> intMap(dynamic v) {
      if (v is Map) {
        return v.map((k, val) => MapEntry(k.toString(), asInt(val)));
      }
      return <String, int>{};
    }

    return Settings(
      brandName: asString(json['brandName'], '聚众客服'),
      welcome: asString(json['welcome'], '您好，我是智能客服小助手，有什么可以帮您？'),
      offlineMessage: asString(json['offlineMessage']),
      aiMode: asString(json['aiMode'], 'always'),
      aiHandoffThreshold: asDouble(json['aiHandoffThreshold'], 0.3),
      aiName: asString(json['aiName'], 'AI 客服'),
      widgetColor: asString(json['widgetColor'], '#2563eb'),
      quickButtons: asStringList(json['quickButtons']),
      channels: asMapList(
        json['channels'],
      ).map((m) => ChannelSetting.fromJson(m)).toList(),
      agents: asMapList(
        json['agents'],
      ).map((m) => AgentSetting.fromJson(m)).toList(),
      seatLimit: asInt(json['seatLimit'], 5),
      memberLevelNames: asStringList(json['memberLevelNames']).isEmpty
          ? const ['普通', '银卡', '金卡', '钻石卡']
          : asStringList(json['memberLevelNames']),
      memberLevels: intMap(json['memberLevels']),
      assignStrategy: asString(json['assignStrategy'], 'round_robin'),
      queueEnabled: asBool(json['queueEnabled'], true),
      returningCustomerFirst: asBool(json['returningCustomerFirst']),
      lastAssignedAgent: asString(json['lastAssignedAgent']),
      channelId: asString(json['channelId']),
      httpTools: asMapList(
        json['httpTools'],
      ).map((m) => HttpTool.fromJson(m)).toList(),
      accountStatus: asString(json['accountStatus'], 'trial'),
      notifyVisit: asBool(json['notifyVisit'], true),
      notifyMessage: asBool(json['notifyMessage'], true),
      soundReminder: asBool(json['soundReminder'], true),
      avatarOverrides: stringMap(json['avatarOverrides']),
      avatarUrls: stringMap(json['avatarUrls']),
      quickLoginWechatEnabled: asBool(json['quickLoginWechatEnabled'], true),
      quickLoginQqEnabled: asBool(json['quickLoginQqEnabled'], true),
      wechatAppId: asString(json['wechatAppId']),
      hasWechatSecret: asBool(json['hasWechatSecret']),
      wechatRedirectUri: asString(json['wechatRedirectUri']),
      qqAppId: asString(json['qqAppId']),
      hasQqAppKey: asBool(json['hasQqAppKey']),
      qqRedirectUri: asString(json['qqRedirectUri']),
      accountPhone: asString(json['accountPhone']),
      accountEmail: asString(json['accountEmail']),
      hasAccountPassword: asBool(json['hasAccountPassword']),
      twoFactorEnabled: asBool(json['twoFactorEnabled']),
      updateServerUrl: asString(json['updateServerUrl']),
      updateChannel: asString(json['updateChannel'], 'stable'),
      updateAutoInstall: asBool(json['updateAutoInstall']),
      verifySmsUrl: asString(json['verifySmsUrl']),
      hasVerifySmsToken: asBool(json['hasVerifySmsToken']),
      verifySmsTemplateId: asString(json['verifySmsTemplateId']),
      verifySmsSignName: asString(json['verifySmsSignName']),
      verifyEmailProvider: asString(json['verifyEmailProvider'], 'webhook'),
      verifyEmailUrl: asString(json['verifyEmailUrl']),
      hasVerifyEmailToken: asBool(json['hasVerifyEmailToken']),
      verifyEmailFrom: asString(json['verifyEmailFrom']),
      payProvider: asString(json['payProvider'], 'none'),
      payMerchantId: asString(json['payMerchantId']),
      hasPayApiKey: asBool(json['hasPayApiKey']),
      sla: json['sla'] is Map
          ? SlaConfig.fromJson(Map<String, dynamic>.from(json['sla'] as Map))
          : const SlaConfig(),
      occupancyTimeoutMinutes: asInt(json['occupancyTimeoutMinutes'], 10),
      wrapupCategories: asStringList(json['wrapupCategories']),
      piiMaskEnabled: asBool(json['piiMaskEnabled'], true),
      unansweredAlertMinutes: asInt(json['unansweredAlertMinutes']),
      privacyConsentEnabled: asBool(json['privacyConsentEnabled']),
      privacyConsentVersion: asString(json['privacyConsentVersion']),
      privacyConsentText: asString(json['privacyConsentText']),
      privacyConsentUrl: asString(json['privacyConsentUrl']),
      wechatKfEnabled: asBool(json['wechatKfEnabled']),
      wechatKfCorpId: asString(json['wechatKfCorpId']),
      hasWechatKfSecret: asBool(json['hasWechatKfSecret']),
      hasWechatKfToken: asBool(json['hasWechatKfToken']),
      hasWechatKfEncodingAesKey: asBool(json['hasWechatKfEncodingAesKey']),
      wechatKfOpenKfid: asString(json['wechatKfOpenKfid']),
      pushCallbackEnabled: asBool(json['pushCallbackEnabled']),
      pushCallbackUrl: asString(json['pushCallbackUrl']),
      hasPushCallbackToken: asBool(json['hasPushCallbackToken']),
      ocrEnabled: asBool(json['ocrEnabled']),
      ocrWebhookUrl: asString(json['ocrWebhookUrl']),
      hasOcrWebhookToken: asBool(json['hasOcrWebhookToken']),
      mcpServers: asMapList(
        json['mcpServers'],
      ).map(McpServerConfig.fromJson).toList(),
      conversationRetentionDays: asInt(json['conversationRetentionDays']),
      attachmentRetentionDays: asInt(json['attachmentRetentionDays']),
      translationAutoReplyEnabled: asBool(json['translationAutoReplyEnabled']),
    );
  }

  /// 整包提交用（saveSettings 只接受完整对象）。
  ///
  /// 秘密字段（wechatAppSecret / qqAppKey / accountPasswordHash /
  /// verifySmsToken / verifyEmailToken / payApiKey）固定输出空串，
  /// 服务端保留旧值；avatarOverrides / updateInstanceId /
  /// updateBlacklist 不在本模型内，调用方须以 getSettings 回读的
  /// 完整原始 Map 为底叠加修改后提交，不要只用本 toJson() 覆盖。
  Map<String, dynamic> toJson() => {
    'brandName': brandName,
    'welcome': welcome,
    'offlineMessage': offlineMessage,
    'aiMode': aiMode,
    'aiHandoffThreshold': aiHandoffThreshold,
    'aiName': aiName,
    'widgetColor': widgetColor,
    'quickButtons': quickButtons,
    'channels': channels.map((c) => c.toJson()).toList(),
    'agents': agents.map((a) => a.toJson()).toList(),
    'seatLimit': seatLimit,
    'memberLevelNames': memberLevelNames,
    'memberLevels': memberLevels,
    'assignStrategy': assignStrategy,
    'queueEnabled': queueEnabled,
    'returningCustomerFirst': returningCustomerFirst,
    'lastAssignedAgent': lastAssignedAgent,
    'channelId': channelId,
    'httpTools': httpTools.map((t) => t.toJson()).toList(),
    'accountStatus': accountStatus,
    'notifyVisit': notifyVisit,
    'notifyMessage': notifyMessage,
    'soundReminder': soundReminder,
    'avatarOverrides': avatarOverrides,
    'quickLoginWechatEnabled': quickLoginWechatEnabled,
    'quickLoginQqEnabled': quickLoginQqEnabled,
    'wechatAppId': wechatAppId,
    'wechatAppSecret': '',
    'hasWechatSecret': hasWechatSecret,
    'wechatRedirectUri': wechatRedirectUri,
    'qqAppId': qqAppId,
    'qqAppKey': '',
    'hasQqAppKey': hasQqAppKey,
    'qqRedirectUri': qqRedirectUri,
    'accountPhone': accountPhone,
    'accountEmail': accountEmail,
    'accountPasswordHash': '',
    'hasAccountPassword': hasAccountPassword,
    'twoFactorEnabled': twoFactorEnabled,
    'updateServerUrl': updateServerUrl,
    'updateChannel': updateChannel,
    'updateAutoInstall': updateAutoInstall,
    'verifySmsUrl': verifySmsUrl,
    'verifySmsToken': '',
    'hasVerifySmsToken': hasVerifySmsToken,
    'verifySmsTemplateId': verifySmsTemplateId,
    'verifySmsSignName': verifySmsSignName,
    'verifyEmailProvider': verifyEmailProvider,
    'verifyEmailUrl': verifyEmailUrl,
    'verifyEmailToken': '',
    'hasVerifyEmailToken': hasVerifyEmailToken,
    'verifyEmailFrom': verifyEmailFrom,
    'payProvider': payProvider,
    'payMerchantId': payMerchantId,
    'payApiKey': '',
    'hasPayApiKey': hasPayApiKey,
    'sla': sla.toJson(),
    'occupancyTimeoutMinutes': occupancyTimeoutMinutes,
    'wrapupCategories': wrapupCategories,
    'piiMaskEnabled': piiMaskEnabled,
    'unansweredAlertMinutes': unansweredAlertMinutes,
    'privacyConsentEnabled': privacyConsentEnabled,
    'privacyConsentVersion': privacyConsentVersion,
    'privacyConsentText': privacyConsentText,
    'privacyConsentUrl': privacyConsentUrl,
    'wechatKfEnabled': wechatKfEnabled,
    'wechatKfCorpId': wechatKfCorpId,
    'wechatKfSecret': '',
    'hasWechatKfSecret': hasWechatKfSecret,
    'wechatKfToken': '',
    'hasWechatKfToken': hasWechatKfToken,
    'wechatKfEncodingAesKey': '',
    'hasWechatKfEncodingAesKey': hasWechatKfEncodingAesKey,
    'wechatKfOpenKfid': wechatKfOpenKfid,
    'pushCallbackEnabled': pushCallbackEnabled,
    'pushCallbackUrl': pushCallbackUrl,
    'pushCallbackToken': '',
    'hasPushCallbackToken': hasPushCallbackToken,
    'ocrEnabled': ocrEnabled,
    'ocrWebhookUrl': ocrWebhookUrl,
    'ocrWebhookToken': '',
    'hasOcrWebhookToken': hasOcrWebhookToken,
    'mcpServers': mcpServers.map((s) => s.toJson()).toList(),
    'conversationRetentionDays': conversationRetentionDays,
    'attachmentRetentionDays': attachmentRetentionDays,
    'translationAutoReplyEnabled': translationAutoReplyEnabled,
  };
}
