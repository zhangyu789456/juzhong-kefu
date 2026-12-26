/// 聚众客服服务端动作的类型化封装。
///
/// 依据 ~/workspace/juzhong-team/flutter-desktop/API.md §3 动作全表。
/// 方法内部只做 call + fromJson 转换，不做 UI、不做轮询。
/// 方法名与动作名一致（驼峰，如 login、listConversations、agentSend、
/// startCall、checkUpdate）；参数用具名可选参数；返回对应的模型或 Map。
///
/// 调用方注意事项（按 API.md §6 缺口清单，不要擅自改服务端）：
/// - G1：listConversations 只有
/// bucket/tag，没有 channel / searchText / includeDemo / limit /
/// offset；listTickets 没有任何筛选/搜索/分页参数；getConversation
/// 没有消息分页参数。调用方必须：渠道、关键词、演示开关筛选一律
/// 用 convOut.searchText 等字段在本地做；消息按 30 条/页本地分页
/// （首次渲染取返回数组的后 30 条，向上加载每次 +30 条）；
/// listConversations 上限 200 行、listTickets 上限 300 条、
/// getConversation 消息上限 500 条，超量数据在服务端直接截断，
/// 无法翻页取全量——列表页须如实展示“仅显示前 N 条”，不要假装全量。
/// - G2：未读数只有 convOut.unread（随
/// 对话列表下发）；没有“未读总数 / 待接入数 / 各桶计数”聚合接口；
/// 没有 markRead 动作（已移除，未读只在接入/回复时由服务端清零）。
/// 调用方必须：角标（对话/工单/我的红点）每次全量拉对话列表再
/// 本地求和（手机角标 = max(未读总数, 待接入数) 即本地算的）；
/// 无法单独轻量轮询未读数；不要实现“点开即已读”（点开预览不清零）。
/// - G11：stats 服务端读取上限为对话
/// 2000 / 消息 10000 / 工单 1000，超量数据会被静默截断且无提示；
/// listQaQueue / getQualityReport / listLedger / listAfterSales
/// 等均无分页参数（只有 limit 或筛选）。调用方必须：数据量大的
/// 部署上统计与报表可能不准，须在统计页注明口径与上限；无法翻页
/// 浏览全量账本/质检队列，不要用循环“分页”假装取全量。
/// - G4：上传只能把文件读成
/// Base64 放进动作参数（setAvatar / sendImageMessage /
/// previewKnowledgeFileImport），没有 POST /upload 或分片上传接口。
/// 调用方必须：本地读文件 → 纯 Base64（不含 data: 前缀）→ 调动作；
/// 头像二进制 ≤2MB（dataBase64 字段 ≤3,000,000 字符），图片消息
/// ≤5MB（dataBase64 ≤7,200,000 字符），导入文件 ≤2MB；
/// 请求体上限 10MB，超限返回 HTTP 413；大文件须整包重传，无上传
/// 进度、无直传/断点续传。mimeType 仅限 image/jpeg / image/png /
/// image/webp / image/gif。
/// - G6：getVersionInfo /
/// checkUpdate / applyUpdate 全部针对服务端部署包
/// （product=server）；没有 product=desktop 的检查/下载/安装接口，
/// 也没有桌面端更新包签名校验约定。见 [checkUpdate] 封装旁的注释。
/// - G15：参考部署包为 v1.5.0，源码为 v1.7.0；
/// v1.6.0/v1.7.0 新增动作（宏、触发器、访客监控、通话令牌鉴权、
/// 质检全量、知识库文件导入等）在 v1.5.0 部署包上不存在，调用会报
/// 未知动作。调用方应在连接后按 GET /health 的 version 做版本
/// 门控与降级提示。
library;

import '../models/models.dart';
import 'api_client.dart';

/// 服务端动作的类型化封装。
class JuzhongApi {
  final ApiClient _client;

  JuzhongApi(this._client);

  /// 底层客户端（需要直接调未封装动作或透传参数时使用）。
  ApiClient get client => _client;

  // -- 内部工具 --

  /// 只保留非 null 的参数（不传时用服务端默认值）。
  /// 注意：个别动作要求显式传 null（如 updateConversation 的
  /// snoozeUntil=null 表示恢复等待中），那些参数由各方法在
  /// _args 之后手动补入，见方法内注释。
  Map<String, dynamic> _args(Map<String, dynamic> raw) {
    final m = <String, dynamic>{};
    raw.forEach((k, v) {
      if (v != null) m[k] = v;
    });
    return m;
  }

  /// data 转 Map；data 为 null 或非 Map 时返回空 Map（容错解析，
  /// 各 fromJson 的默认值兜底；调用方按 ok 字段判断业务成败）。
  Map<String, dynamic> _asMap(dynamic data) {
    if (data is Map<String, dynamic>) return data;
    if (data is Map) return Map<String, dynamic>.from(data);
    return <String, dynamic>{};
  }

  /// data[key] 转对象列表；缺失或非列表时返回空列表。
  List<Map<String, dynamic>> _asMapList(dynamic data, String key) {
    final m = _asMap(data);
    final v = m[key];
    if (v is List) {
      return v
          .whereType<Map>()
          .map((e) => Map<String, dynamic>.from(e))
          .toList();
    }
    return <Map<String, dynamic>>[];
  }

  /// data 的 ok 字段（纯 {ok} 类动作的返回值判断）。
  bool _ok(dynamic data) => _asMap(data)['ok'] == true;

  // ==================== 3.1 认证与账号（17 个） ====================

  /// 登录页状态：品牌名、默认密码是否未改、验证码与快捷登录配置。
  /// 登录页首屏调用；wechatAppId 等仅用于判断渠道是否可点，不含密钥。
  Future<AuthStatus> authStatus() async {
    final data = await _client.call('authStatus');
    return AuthStatus.fromJson(_asMap(data));
  }

  /// 账号密码登录（手机号/邮箱/用户名均可）。
  /// 输错 5 次锁定 15 分钟；坐席满时普通客服 ok:false + seatFull:true，
  /// 管理员仍可登录。成功后调用方须用 SessionManager.saveSession
  /// 保存 sessionToken 与 user（remember 决定持久/内存存储）。
  /// 注意：登录失败也可能走 ok:false + message（不抛错），调用方须
  /// 同时处理“HTTP 错误”和“ok:false”两种失败。
  Future<LoginResult> login({
    required String account,
    required String password,
    bool? remember,
  }) async {
    final data = await _client.call(
      'login',
      _args({'account': account, 'password': password, 'remember': remember}),
    );
    return LoginResult.fromJson(_asMap(data));
  }

  /// 登录二步验证第二步：凭第一步挑战令牌 + 验证器 6 位码
  /// 或一次性恢复码完成登录。挑战 5 分钟过期、最多试 5 次；
  /// 输错且还能重试时返回 needsTwoFactor=true + 原挑战令牌。
  Future<LoginResult> verifyTwoFactorLogin({
    required String challengeToken,
    required String code,
  }) async {
    final data = await _client.call(
      'verifyTwoFactorLogin',
      _args({'challengeToken': challengeToken, 'code': code}),
    );
    return LoginResult.fromJson(_asMap(data));
  }

  /// 注册开通普通客服。验证码通道已配置时注册必须验码；未配置时仅
  /// 密码开通并在界面明示。成功时无固定返回，失败抛错。
  Future<Map<String, dynamic>> register({
    required String account,
    required String name,
    required String password,
    required String confirmPassword,
    String? code,
  }) async {
    final data = await _client.call(
      'register',
      _args({
        'account': account,
        'name': name,
        'password': password,
        'confirmPassword': confirmPassword,
        'code': code,
      }),
    );
    return _asMap(data);
  }

  /// 发送短信/邮箱验证码。
  /// 验证码真实生成存库（哈希、10 分钟过期、最多试 5 次、60 秒限频）；
  /// 未配置时 ok:false、不假装发送成功（API.md 缺口 G14）。
  Future<VerificationCodeResult> sendVerificationCode({
    required String target,
    required String purpose,
  }) async {
    final data = await _client.call(
      'sendVerificationCode',
      _args({'target': target, 'purpose': purpose}),
    );
    return VerificationCodeResult.fromJson(_asMap(data));
  }

  /// 验证码登录。5 次锁定规则同 login。
  Future<LoginResult> loginWithCode({
    required String target,
    required String code,
    bool? remember,
  }) async {
    final data = await _client.call(
      'loginWithCode',
      _args({'target': target, 'code': code, 'remember': remember}),
    );
    return LoginResult.fromJson(_asMap(data));
  }

  /// 微信/QQ 快捷登录（code 换会话）。
  /// 渠道关闭 → ok:false（未开启）；凭证未配齐 → ok:false（未配置）；
  /// 首次登录自动建普通客服成员。完整 OAuth 流程见 API.md §5.3：
  /// Flutter 桌面端没有可被微信/QQ 回调的浏览器页面，须用内嵌
  /// WebView 或系统浏览器 + 自定义 Scheme/本地回环方案拿到 code
  /// 后再调本方法；state 必须每次随机生成并在回调时校验。
  Future<LoginResult> quickLogin({
    required String provider,
    required String code,
    String? state,
    bool? remember,
  }) async {
    final data = await _client.call(
      'quickLogin',
      _args({
        'provider': provider,
        'code': code,
        'state': state,
        'remember': remember,
      }),
    );
    return LoginResult.fromJson(_asMap(data));
  }

  /// 开关某一快捷登录渠道（即时生效）。管理员。
  Future<QuickLoginToggleResult> setQuickLoginEnabled({
    required String provider,
    required bool enabled,
  }) async {
    final data = await _client.call(
      'setQuickLoginEnabled',
      _args({'provider': provider, 'enabled': enabled}),
    );
    return QuickLoginToggleResult.fromJson(_asMap(data));
  }

  /// 验证码找回密码。成功后旧会话全部失效。
  Future<OkMessageResult> resetPasswordWithCode({
    required String target,
    required String code,
    required String newPassword,
    required String confirmPassword,
  }) async {
    final data = await _client.call(
      'resetPasswordWithCode',
      _args({
        'target': target,
        'code': code,
        'newPassword': newPassword,
        'confirmPassword': confirmPassword,
      }),
    );
    return OkMessageResult.fromJson(_asMap(data));
  }

  /// 校验当前会话并返回账号。未登录/过期返回 null，不抛错。
  /// 启动与恢复前台时调用（SessionManager.restore 内部使用）。
  Future<Account?> getSession() async {
    final data = await _client.call('getSession');
    final user = _asMap(data)['user'];
    if (user is Map) {
      return Account.fromJson(Map<String, dynamic>.from(user));
    }
    return null;
  }

  /// 退出登录（只删当前会话；其他设备会话不受影响）。
  /// 一般经 SessionManager.logout 调用（调动作后清本地）。
  Future<bool> logout() async {
    final data = await _client.call('logout');
    return _ok(data);
  }

  /// 设置本人在线状态。影响坐席占用与分配。
  Future<PresenceResult> setMyPresence({required String presence}) async {
    final data = await _client.call(
      'setMyPresence',
      _args({'presence': presence}),
    );
    return PresenceResult.fromJson(_asMap(data));
  }

  /// 验证当前密码（敏感操作前置）。未设密码时 hasPassword=false，
  /// 首次引导设置。
  Future<VerifyPasswordResult> verifyAccountPassword({
    required String password,
  }) async {
    final data = await _client.call(
      'verifyAccountPassword',
      _args({'password': password}),
    );
    return VerifyPasswordResult.fromJson(_asMap(data));
  }

  /// 改绑手机号（须先验当前密码）。
  Future<bool> changeAccountPhone({
    required String currentPassword,
    required String phone,
  }) async {
    final data = await _client.call(
      'changeAccountPhone',
      _args({'currentPassword': currentPassword, 'phone': phone}),
    );
    return _ok(data);
  }

  /// 改绑邮箱（须先验当前密码）。
  Future<bool> changeAccountEmail({
    required String currentPassword,
    required String email,
  }) async {
    final data = await _client.call(
      'changeAccountEmail',
      _args({'currentPassword': currentPassword, 'email': email}),
    );
    return _ok(data);
  }

  /// 改登录密码。成功后除当前会话外其他会话全部失效；
  /// mustChangePassword 清零。
  Future<bool> changeAccountPassword({
    required String currentPassword,
    required String newPassword,
    required String confirmPassword,
  }) async {
    final data = await _client.call(
      'changeAccountPassword',
      _args({
        'currentPassword': currentPassword,
        'newPassword': newPassword,
        'confirmPassword': confirmPassword,
      }),
    );
    return _ok(data);
  }

  /// 开始绑定双重认证：验当前密码后生成待确认密钥，
  /// secret/otpauthUrl 只回本人一次，10 分钟内确认才生效。
  Future<TwoFactorSetupResult> beginTwoFactorSetup({
    required String currentPassword,
  }) async {
    final data = await _client.call(
      'beginTwoFactorSetup',
      _args({'currentPassword': currentPassword}),
    );
    return TwoFactorSetupResult.fromJson(_asMap(data));
  }

  /// 确认开启双重认证：验验证器 6 位码，恢复码只回一次，
  /// 其他设备会话立即失效。
  Future<TwoFactorRecoveryResult> confirmTwoFactorSetup({
    required String code,
  }) async {
    final data = await _client.call(
      'confirmTwoFactorSetup',
      _args({'code': code}),
    );
    return TwoFactorRecoveryResult.fromJson(_asMap(data));
  }

  /// 关闭双重认证：必须验当前密码 + 验证器 6 位码或恢复码。
  /// 直接开启（enabled=true）服务端拒绝，开启走绑定流程。
  Future<TwoFactorResult> setTwoFactorEnabled({
    required bool enabled,
    String? currentPassword,
    String? code,
  }) async {
    final data = await _client.call(
      'setTwoFactorEnabled',
      _args({
        'enabled': enabled,
        'currentPassword': currentPassword,
        'code': code,
      }),
    );
    return TwoFactorResult.fromJson(_asMap(data));
  }

  /// 重新生成恢复码：验当前密码 + 验证器码，旧码全部作废，
  /// 新码明文只回本人一次。
  Future<TwoFactorRecoveryResult> regenerateTwoFactorRecoveryCodes({
    required String currentPassword,
    required String code,
  }) async {
    final data = await _client.call(
      'regenerateTwoFactorRecoveryCodes',
      _args({'currentPassword': currentPassword, 'code': code}),
    );
    return TwoFactorRecoveryResult.fromJson(_asMap(data));
  }

  /// 管理员重置成员双重认证（不能重置自己）：清绑定与恢复码
  /// 并踢下线，成员重新登录后可自行重新绑定。
  Future<bool> resetAccountTwoFactor({required int id}) async {
    final data = await _client.call('resetAccountTwoFactor', _args({'id': id}));
    return _ok(data);
  }

  /// “我的”今日数据。普通客服只算本人；演示数据排除。
  Future<MySummary> mySummary({String? timeZone}) async {
    final data = await _client.call('mySummary', _args({'timeZone': timeZone}));
    return MySummary.fromJson(_asMap(data));
  }

  // ==================== 3.2 成员管理（8 个，全部管理员） ====================

  /// 授权状态（v2.1.0）：档位/坐席/域名/维护到期，授权码不下发。
  Future<Map<String, dynamic>> getLicence() async {
    final data = await _client.call('getLicence');
    return _asMap(data);
  }

  /// 录入授权码（管理员）：验签与域名校验通过后生效。
  Future<Map<String, dynamic>> activateLicence({required String code}) async {
    final data = await _client.call('activateLicence', _args({'code': code}));
    return _asMap(data);
  }

  /// 列出全部成员。顶部“坐席已用 n/m”即 onlineSeats/seatLimit。
  Future<AccountListResult> listAccounts() async {
    final data = await _client.call('listAccounts');
    return AccountListResult.fromJson(_asMap(data));
  }

  /// 添加成员。初始密码至少 6 位；管理员可生成随机密码并复制
  /// （客户端行为）；操作记入 listAccountEvents。
  /// 返回新建的账号。
  Future<Account> createAccount({
    required String account,
    required String name,
    required String password,
    String? role,
  }) async {
    final data = await _client.call(
      'createAccount',
      _args({
        'account': account,
        'name': name,
        'role': role,
        'password': password,
      }),
    );
    final user = _asMap(data)['user'];
    if (user is Map) {
      return Account.fromJson(Map<String, dynamic>.from(user));
    }
    return const Account(id: 0, username: '', name: '', role: 'agent');
  }

  /// 修改成员姓名/角色/手机/邮箱。至少保留一个管理员（服务端校验，
  /// 删/降级最后一个管理员会失败）。
  Future<bool> updateAccount({
    required int id,
    required String name,
    required String role,
    String? phone,
    String? email,
  }) async {
    final data = await _client.call(
      'updateAccount',
      _args({
        'id': id,
        'name': name,
        'role': role,
        'phone': phone,
        'email': email,
      }),
    );
    return _ok(data);
  }

  /// 重置成员密码。重置后该成员 mustChangePassword=1 且全部会话失效。
  Future<bool> resetAccountPassword({
    required int id,
    required String password,
  }) async {
    final data = await _client.call(
      'resetAccountPassword',
      _args({'id': id, 'password': password}),
    );
    return _ok(data);
  }

  /// 停用/启用成员。停用即删其会话、立即失效。
  Future<bool> setAccountEnabled({
    required int id,
    required bool enabled,
  }) async {
    final data = await _client.call(
      'setAccountEnabled',
      _args({'id': id, 'enabled': enabled}),
    );
    return _ok(data);
  }

  /// 移除成员（二次确认，不可恢复）。删其会话；至少保留一个管理员。
  Future<bool> deleteAccount({required int id}) async {
    final data = await _client.call('deleteAccount', _args({'id': id}));
    return _ok(data);
  }

  /// 强制下线（腾坐席）。删其会话；离线不占坐席。
  Future<bool> forceOfflineAccount({required int id}) async {
    final data = await _client.call('forceOfflineAccount', _args({'id': id}));
    return _ok(data);
  }

  /// 成员操作记录（最新在前，上限 100 条）。
  Future<List<AccountEvent>> listAccountEvents() async {
    final data = await _client.call('listAccountEvents');
    return _asMapList(
      data,
      'items',
    ).map((m) => AccountEvent.fromJson(m)).toList();
  }

  // ==================== 3.3 设置（5 个） ====================

  /// 读取全部设置（结构见 Settings 模型；秘密字段已清空，只给 has* 标记）。
  /// 普通客服也可读（设置页部分分组按角色隐藏是客户端行为）。
  Future<Settings> getSettings() async {
    final data = await _client.call('getSettings');
    final settings = _asMap(data)['settings'];
    if (settings is Map) {
      return Settings.fromJson(Map<String, dynamic>.from(settings));
    }
    return const Settings();
  }

  /// 保存全部设置（整包提交）。
  /// 秘密字段（密钥类）与 avatarOverrides、pay*、accountPasswordHash、
  /// updateInstanceId、updateBlacklist 一律保留旧值，不会被本次提交覆盖。
  /// 为避免丢失服务端管理的字段（updateInstanceId / updateBlacklist
  /// 不在 Settings 模型内），调用方应把 getSettings 回读的原始 Map
  /// 经 [preserve] 传入，本方法以它为底叠加 settings.toJson() 后提交。
  Future<bool> saveSettings(
    Settings settings, {
    Map<String, dynamic>? preserve,
  }) async {
    final body = <String, dynamic>{
      if (preserve != null) ...preserve,
      ...settings.toJson(),
    };
    final data = await _client.call('saveSettings', {'settings': body});
    return _ok(data);
  }

  /// 管理员一键补打历史敏感号码（服务端 v4.8.0）：扫描消息/
  /// 内部备注/工单/处理记录/会话评价与交接/定时消息/回访
  /// 记录中的身份证号与银行卡号明文并打码，不可逆、原文不
  /// 备份；打码开关关闭时服务端拒绝；单轮上限 50000 行，
  /// truncated=true 时需再执行继续。只回计数不回号码原文。
  Future<MaskHistoricalPiiResult> maskHistoricalPii() async {
    final data = await _client.call('maskHistoricalPii');
    return MaskHistoricalPiiResult.fromJson(_asMap(data));
  }

  /// 上传更换某人头像。
  /// G4：没有独立上传端点——本地读文件 → 纯 Base64（不含 data: 前缀）
  /// → 调本动作；文件 ≤2MB（二进制），dataBase64 ≤3,000,000 字符；
  /// mimeType 仅限 image/jpeg / image/png / image/webp / image/gif。
  /// 成功后旧头像文件删除；头像回读见 settings.avatarUrls。
  Future<bool> setAvatar({
    required String name,
    required String dataBase64,
    required String mimeType,
  }) async {
    final data = await _client.call(
      'setAvatar',
      _args({'name': name, 'dataBase64': dataBase64, 'mimeType': mimeType}),
    );
    return _ok(data);
  }

  /// 删除上传头像，恢复默认照片。无上传头像时直接返回 ok:true。
  Future<bool> removeAvatar({required String name}) async {
    final data = await _client.call('removeAvatar', _args({'name': name}));
    return _ok(data);
  }

  /// 改客户会员等级（0 普通 / 1 银卡 / 2 金卡 / 3 钻石卡，
  /// 等级名见 settings.memberLevelNames）。写 settings.memberLevels。
  Future<bool> setMemberLevel({
    required String name,
    required int level,
  }) async {
    final data = await _client.call(
      'setMemberLevel',
      _args({'name': name, 'level': level}),
    );
    return _ok(data);
  }

  // ==================== 3.4 会话与消息（11 个） ====================

  /// 列出对话（含最后一条消息预览），按最近更新倒序，上限 200 行。
  /// G1：没有 channel / searchText / includeDemo / 分页参数——渠道、
  /// 关键词、演示开关筛选是调用方用 convOut.searchText 等字段在本地
  /// 做的；超量数据在服务端直接截断，无法翻页取全量。
  Future<List<Conversation>> listConversations({
    String? bucket,
    String? tag,
  }) async {
    final result = await listConversationsSync(bucket: bucket, tag: tag);
    return result.conversations;
  }

  /// listConversations 增量同步版（服务端 v1.8.0+）。
  ///
  /// - [sinceUpdatedAt] 为 null 时不带增量参数（老服务端全量行为）；
  ///   传 0 为显式全量并拿 sync.serverTime 游标；传上次游标只回
  ///   变更行 + removedIds，本地合并见 incremental_sync.dart。
  /// - [includeSearchText] 增量时传 false 省流量（本地保留旧值拼接）；
  ///   全量时传 true 拿完整 searchText。
  /// - 老服务端不返回 sync（结果 sync 为 null），调用方降级全量；
  ///   若老服务端严格校验未知参数而报错，调用方应去掉增量参数重试。
  Future<ConversationListResult> listConversationsSync({
    String? bucket,
    String? tag,
    int? sinceUpdatedAt,
    bool? includeSearchText,
  }) async {
    final data = await _client.call(
      'listConversations',
      _args({
        'bucket': bucket,
        'tag': tag,
        'sinceUpdatedAt': sinceUpdatedAt,
        'includeSearchText': includeSearchText,
      }),
    );
    return ConversationListResult.fromJson(_asMap(data));
  }

  /// 读取单个对话及全部消息、待接手交接卡片、占用/抢接事件。
  /// G1：消息上限 500 条（正序，无分页参数），调用方本地按 30 条/页
  /// 展示；不存在返回 conversation:null 而不是抛错。
  Future<ConversationDetail> getConversation({required int id}) async {
    final data = await _client.call('getConversation', _args({'id': id}));
    return ConversationDetail.fromJson(_asMap(data));
  }

  /// getConversation 增量同步版（服务端 v1.8.0+）。
  ///
  /// [sinceMessageId]/[sinceEventId] 为 null 时不带增量参数（老
  /// 服务端全量）；传游标只回更新的消息/事件，响应 sync 给最新
  /// 游标，本地合并见 incremental_sync.dart。传 0 为显式全量
  /// （最近 500 条消息）。
  Future<ConversationDetail> getConversationSync({
    required int id,
    int? sinceMessageId,
    int? sinceEventId,
  }) async {
    final data = await _client.call(
      'getConversation',
      _args({
        'id': id,
        'sinceMessageId': sinceMessageId,
        'sinceEventId': sinceEventId,
      }),
    );
    return ConversationDetail.fromJson(_asMap(data));
  }

  /// 访客开启新对话，AI 发欢迎语，并签发访客通话令牌。
  /// 桌面端一般不用（客服侧无访客开场流程）；返回的 visitorToken
  /// 请交由 VisitorTokenStore 与对话 id 绑定保存。
  Future<VisitorStartResult> visitorStart({
    required String visitorName,
    String? contact,
    String? channel,
    String? sourcePage,
    String? routingGroup,
    String? memberId,
    String? monitorVisitorId,
  }) async {
    final data = await _client.call(
      'visitorStart',
      _args({
        'visitorName': visitorName,
        'contact': contact,
        'channel': channel,
        'sourcePage': sourcePage,
        'routingGroup': routingGroup,
        'memberId': memberId,
        'monitorVisitorId': monitorVisitorId,
      }),
    );
    return VisitorStartResult.fromJson(_asMap(data));
  }

  /// 为老对话补发访客通话令牌。仅当该对话尚无有效令牌时签发；
  /// 已有有效令牌时抛错拒绝重复领取。
  Future<String> getVisitorToken({required int conversationId}) async {
    final data = await _client.call(
      'getVisitorToken',
      _args({'conversationId': conversationId}),
    );
    return asString(_asMap(data)['visitorToken']);
  }

  /// 访客发送消息；AI 按知识库回复，答不了或要求人工时转待接入。
  /// 桌面端不用。返回发送后会话状态。
  Future<String> visitorSend({
    required int conversationId,
    required String body,
  }) async {
    final data = await _client.call(
      'visitorSend',
      _args({'conversationId': conversationId, 'body': body}),
    );
    return asString(_asMap(data)['status']);
  }

  /// 客服发送消息。被他人占用时拒绝并提示“已被 XX 接入”；
  /// 发送成功清零该会话未读；客服首次人工回复记工单
  /// sla_first_response_at。命中敏感词需确认时 needConfirm=true，
  /// 本次未发送，调用方二次确认后带 confirmSensitive=true 再调一次。
  /// 实时互译（服务端 v4.9.18）：客服经
  /// previewReplyTranslation 预览并确认发送译文时，
  /// body 为译文、另带 translationOriginalBody 原文 /
  /// translationSourceLocale / translationTargetLocale /
  /// translationConfirmed=true；自动互译模式开启时不带
  /// 元数据由服务端自动译。响应 translationStatus/
  /// translationMessage 明示互译结局（非 ok 按原文
  /// 发送），旧服务端缺失按空串兼容；不带翻译参数时
  /// 请求与旧版一致。
  Future<AgentSendResult> agentSend({
    required int conversationId,
    required String body,
    String? agentName,
    String? simulateFailure,
    bool? confirmSensitive,
    String? translationOriginalBody,
    String? translationSourceLocale,
    String? translationTargetLocale,
    bool? translationConfirmed,
  }) async {
    final data = await _client.call(
      'agentSend',
      _args({
        'conversationId': conversationId,
        'body': body,
        'agentName': agentName,
        'simulateFailure': simulateFailure,
        'confirmSensitive': confirmSensitive,
        'translationOriginalBody': translationOriginalBody,
        'translationSourceLocale': translationSourceLocale,
        'translationTargetLocale': translationTargetLocale,
        'translationConfirmed': translationConfirmed,
      }),
    );
    return AgentSendResult.fromJson(_asMap(data));
  }

  /// 发送图片/小聚表情消息。响应 ocrStatus 认
  /// skipped/disabled/not_configured/pending/failed
  /// （服务端 v4.9.17 新增 failed）。
  /// G4：图片走 Base64 进动作参数（dataBase64 ≤7,200,000 字符，
  /// 二进制 ≤5MB，无独立上传端点）；sticker 时 imageUrl="sticker:<名>"
  /// 且不传 dataBase64；12 个表情：hello / happy / ok / thanks /
  /// sorry / thinking / confused / cheering / bye / love / working /
  /// goodnight。客服发图会把会话置 active 并指派给自己（未指派时）。
  Future<SendImageResult> sendImageMessage({
    required int conversationId,
    String? senderRole,
    String? sticker,
    String? dataBase64,
    String? mimeType,
  }) async {
    final data = await _client.call(
      'sendImageMessage',
      _args({
        'conversationId': conversationId,
        'senderRole': senderRole,
        'sticker': sticker,
        'dataBase64': dataBase64,
        'mimeType': mimeType,
      }),
    );
    return SendImageResult.fromJson(_asMap(data));
  }

  /// 发送文件消息（v4.1.8）：PDF/TXT/LOG/CSV/DOC/DOCX/XLS/
  /// XLSX/PPT/PPTX/ZIP 单个不超过 5MB，扩展名与文件头魔数
  /// 服务端校验；Base64 进动作参数，带 clientMessageId 幂等。
  Future<SendFileResult> sendFileMessage({
    required int conversationId,
    required String fileName,
    required String dataBase64,
    String? clientMessageId,
  }) async {
    final data = await _client.call(
      'sendFileMessage',
      _args({
        'conversationId': conversationId,
        'senderRole': 'agent',
        'fileName': fileName,
        'dataBase64': dataBase64,
        'clientMessageId': clientMessageId,
      }),
    );
    return SendFileResult.fromJson(_asMap(data));
  }

  /// 发送语音消息（v4.5.3 sendVoiceMessage）：客服录音发送，
  /// 容器只收 webm/ogg/m4a/mp3/wav、单个不超过 5MB、时长
  /// 1-120 秒，声明 mime 与文件头魔数服务端校验一致；
  /// 带 clientMessageId 幂等。录音插件见
  /// lib/ui/chat/voice_message.dart。
  Future<SendVoiceResult> sendVoiceMessage({
    required int conversationId,
    required String mimeType,
    required int durationSec,
    required String dataBase64,
    String? clientMessageId,
  }) async {
    final data = await _client.call(
      'sendVoiceMessage',
      _args({
        'conversationId': conversationId,
        'senderRole': 'agent',
        'mimeType': mimeType,
        'durationSec': durationSec,
        'dataBase64': dataBase64,
        'clientMessageId': clientMessageId,
      }),
    );
    return SendVoiceResult.fromJson(_asMap(data));
  }

  /// 重发一条未送达消息。只针对 deliveryStatus=failed 的消息。
  Future<RetryMessageResult> retryMessage({
    required int messageId,
    String? simulateFailure,
  }) async {
    final data = await _client.call(
      'retryMessage',
      _args({'messageId': messageId, 'simulateFailure': simulateFailure}),
    );
    return RetryMessageResult.fromJson(_asMap(data));
  }

  /// 按分配策略自动指派客服（策略见 settings.assignStrategy）。
  Future<AutoAssignResult> autoAssign({required int conversationId}) async {
    final data = await _client.call(
      'autoAssign',
      _args({'conversationId': conversationId}),
    );
    return AutoAssignResult.fromJson(_asMap(data));
  }

  /// 更新会话（接手/转交/改状态/暂停/标签/备注/评分）。
  /// intent=accept：客服主动接入，有抢接保护与账号状态拦截，接入时
  /// 清零未读；intent=transfer：转交，允许换人、不受占用拦截；
  /// 不传 intent 的普通更新同样过占用校验（管理员可绕过）。
  /// snoozeUntil 传值暂停；[clearSnooze]=true 时显式传 null 恢复等待中。
  /// 状态改为 closed 时服务端尽力生成 AI 摘要与质检（失败不阻塞关闭）。
  Future<bool> updateConversation({
    required int id,
    String? status,
    DateTime? snoozeUntil,
    bool clearSnooze = false,
    String? assignee,
    String? tags,
    String? note,
    int? satisfaction,
    String? intent,
  }) async {
    final args = _args({
      'id': id,
      'status': status,
      'assignee': assignee,
      'tags': tags,
      'note': note,
      'satisfaction': satisfaction,
      'intent': intent,
    });
    if (clearSnooze) {
      args['snoozeUntil'] = null;
    } else if (snoozeUntil != null) {
      args['snoozeUntil'] = snoozeUntil.toUtc().toIso8601String();
    }
    final data = await _client.call('updateConversation', args);
    return _ok(data);
  }

  /// 客户时间线（按联系方式或会员 ID）。汇总会话创建/关闭/评价与
  /// 工单创建/状态变更；无标识时返回空列表。
  Future<List<TimelineEvent>> getCustomerTimeline({
    required String customerKey,
  }) async {
    final data = await _client.call(
      'getCustomerTimeline',
      _args({'customerKey': customerKey}),
    );
    return _asMapList(
      data,
      'events',
    ).map((m) => TimelineEvent.fromJson(m)).toList();
  }

  // ==================== 3.5 访客监控（5 个） ====================

  /// 访客端心跳（SDK 每 12 秒上报）。桌面端一般不用（客服侧不发心跳）。
  /// visitorId 为空串时服务端生成 32 位随机 id，首次上报时用返回的
  /// id 继续上报。3 分钟无心跳视为离开。
  Future<VisitorHeartbeatResult> visitorHeartbeat({
    String? visitorId,
    String? visitorName,
    String? url,
    String? title,
    String? referrer,
    String? device,
    String? browser,
    String? region,
  }) async {
    final data = await _client.call(
      'visitorHeartbeat',
      _args({
        'visitorId': visitorId,
        'visitorName': visitorName,
        'url': url,
        'title': title,
        'referrer': referrer,
        'device': device,
        'browser': browser,
        'region': region,
      }),
    );
    return VisitorHeartbeatResult.fromJson(_asMap(data));
  }

  /// 查看实时在线访客，上限 200 行。
  Future<ListVisitorsResult> listVisitors() async {
    final data = await _client.call('listVisitors');
    return ListVisitorsResult.fromJson(_asMap(data));
  }

  /// 主动邀请在线访客对话。同一访客同一时间只有一条 pending 邀请；
  /// 邀请 120 秒未回应视为过期。
  Future<InviteVisitorResult> inviteVisitor({required String visitorId}) async {
    final data = await _client.call(
      'inviteVisitor',
      _args({'visitorId': visitorId}),
    );
    return InviteVisitorResult.fromJson(_asMap(data));
  }

  /// 访客回应邀请。桌面端不用；接受后直接建会话并签发令牌。
  Future<RespondInviteResult> respondInvite({
    required int inviteId,
    required String visitorId,
    required String response,
  }) async {
    final data = await _client.call(
      'respondInvite',
      _args({
        'inviteId': inviteId,
        'visitorId': visitorId,
        'response': response,
      }),
    );
    return RespondInviteResult.fromJson(_asMap(data));
  }

  /// 访客历史访问记录（事件上限 100 条，倒序）。
  Future<VisitorHistory> getVisitorHistory({required String visitorId}) async {
    final data = await _client.call(
      'getVisitorHistory',
      _args({'visitorId': visitorId}),
    );
    return VisitorHistory.fromJson(_asMap(data));
  }

  // ==================== 3.6 技能组与转接（10 个） ====================

  /// 列出技能组及成员。
  Future<List<SkillGroup>> listSkillGroups() async {
    final data = await _client.call('listSkillGroups');
    return _asMapList(
      data,
      'items',
    ).map((m) => SkillGroup.fromJson(m)).toList();
  }

  /// 新建技能组。组名重复会失败。管理员。
  Future<SkillGroup> createSkillGroup({
    required String name,
    String? description,
    String? questionTypes,
  }) async {
    final data = await _client.call(
      'createSkillGroup',
      _args({
        'name': name,
        'description': description,
        'questionTypes': questionTypes,
      }),
    );
    final item = _asMap(data)['item'];
    if (item is Map) {
      return SkillGroup.fromJson(Map<String, dynamic>.from(item));
    }
    return SkillGroup(id: 0, name: name);
  }

  /// 修改技能组。管理员。
  Future<SkillGroup> updateSkillGroup({
    required int id,
    required String name,
    String? description,
    String? questionTypes,
  }) async {
    final data = await _client.call(
      'updateSkillGroup',
      _args({
        'id': id,
        'name': name,
        'description': description,
        'questionTypes': questionTypes,
      }),
    );
    final item = _asMap(data)['item'];
    if (item is Map) {
      return SkillGroup.fromJson(Map<String, dynamic>.from(item));
    }
    return SkillGroup(id: id, name: name);
  }

  /// 删除技能组（同步删除组内成员关系，不删会话数据）。管理员。
  Future<bool> deleteSkillGroup({required int id}) async {
    final data = await _client.call('deleteSkillGroup', _args({'id': id}));
    return _ok(data);
  }

  /// 把客服划入组。同一组内同一客服不重复。管理员。
  Future<SkillGroup> addGroupMember({
    required int groupId,
    required String agentName,
  }) async {
    final data = await _client.call(
      'addGroupMember',
      _args({'groupId': groupId, 'agentName': agentName}),
    );
    final item = _asMap(data)['item'];
    if (item is Map) {
      return SkillGroup.fromJson(Map<String, dynamic>.from(item));
    }
    return SkillGroup(id: groupId);
  }

  /// 把客服移出组。管理员。
  Future<SkillGroup> removeGroupMember({
    required int groupId,
    required String agentName,
  }) async {
    final data = await _client.call(
      'removeGroupMember',
      _args({'groupId': groupId, 'agentName': agentName}),
    );
    final item = _asMap(data)['item'];
    if (item is Map) {
      return SkillGroup.fromJson(Map<String, dynamic>.from(item));
    }
    return SkillGroup(id: groupId);
  }

  /// 发起会话转接（分级/跨组）。toGroup 与 toAgent 至少填一个、
  /// 目标不存在时直接拒绝；只选组时进组内公共池；reason/summary 必填。
  /// 转交不受占用拦截，但须登录。
  Future<Transfer> transferConversation({
    required int conversationId,
    required String reason,
    required String summary,
    String? toGroup,
    String? toAgent,
    String? todo,
  }) async {
    final data = await _client.call(
      'transferConversation',
      _args({
        'conversationId': conversationId,
        'toGroup': toGroup,
        'toAgent': toAgent,
        'reason': reason,
        'summary': summary,
        'todo': todo,
      }),
    );
    final record = _asMap(data)['record'];
    if (record is Map) {
      return Transfer.fromJson(Map<String, dynamic>.from(record));
    }
    return Transfer(id: 0, conversationId: conversationId);
  }

  /// 接手转接。谁能接手：指定了目标客服时只有该客服（或管理员）；
  /// 只指定技能组且组里有成员时只有组内成员（或管理员）；
  /// 组为空/未建组时全员可接。接手后会话指派给接手人，卡片消失。
  Future<Transfer> acceptTransfer({required int recordId}) async {
    final data = await _client.call(
      'acceptTransfer',
      _args({'recordId': recordId}),
    );
    final record = _asMap(data)['record'];
    if (record is Map) {
      return Transfer.fromJson(Map<String, dynamic>.from(record));
    }
    return Transfer(id: recordId, conversationId: 0);
  }

  /// 拒绝转接（自动回落原客服）。status 变 rejected，rejectReason 落库。
  Future<Transfer> rejectTransfer({
    required int recordId,
    required String reason,
  }) async {
    final data = await _client.call(
      'rejectTransfer',
      _args({'recordId': recordId, 'reason': reason}),
    );
    final record = _asMap(data)['record'];
    if (record is Map) {
      return Transfer.fromJson(Map<String, dynamic>.from(record));
    }
    return Transfer(id: recordId, conversationId: 0);
  }

  /// 撤回待接手转接（v4.9.5）：只有发起人本人或管理员
  /// 可撤回（系统自动转接只有管理员；待接手客服请用
  /// 拒绝），原因选填、敏感号码服务端自动打码，重复
  /// 撤回幂等。fallback agent=回落发起人继续处理，
  /// waiting=回等待队列，kept=已被他人接待不抢走。
  Future<({Transfer record, bool changed, String fallback})> cancelTransfer({
    required int recordId,
    String reason = '',
  }) async {
    final data = _asMap(
      await _client.call(
        'cancelTransfer',
        _args({'recordId': recordId, 'reason': reason}),
      ),
    );
    final record = data['record'];
    return (
      record: record is Map
          ? Transfer.fromJson(Map<String, dynamic>.from(record))
          : Transfer(id: recordId, conversationId: 0),
      changed: asBool(data['changed']),
      fallback: asString(data['fallback']),
    );
  }

  /// 列出某会话的转接记录（按时间倒序）。
  Future<List<Transfer>> listTransfers({required int conversationId}) async {
    final data = await _client.call(
      'listTransfers',
      _args({'conversationId': conversationId}),
    );
    return _asMapList(data, 'items').map((m) => Transfer.fromJson(m)).toList();
  }

  // ==================== 3.7 占用与抢接（6 个） ====================

  /// 上报客服真实操作活跃时间。节流 60 秒：调用方只在真实操作
  /// （点击/按键）时触发，60 秒内只发一次；列表轮询不算操作，
  /// 否则占用超时永远触发不了。
  Future<bool> markActivity() async {
    final data = await _client.call('markActivity');
    return _ok(data);
  }

  /// 两步抢接他人接待中的会话。第一步 confirmed=false（默认）：
  /// 只返回当前占用人信息与 needsConfirm=true，不抢接；第二步
  /// confirmed=true：执行抢接，通知原客服、写抢接事件。
  /// handledMinutes 用于二次确认文案“已处理 X 分钟”。
  Future<TakeoverResult> takeoverConversation({
    required int conversationId,
    String? reason,
    bool? confirmed,
  }) async {
    final data = await _client.call(
      'takeoverConversation',
      _args({
        'conversationId': conversationId,
        'reason': reason,
        'confirmed': confirmed,
      }),
    );
    return TakeoverResult.fromJson(_asMap(data));
  }

  /// 会话占用/抢接事件时间线（倒序，上限 100 条）。
  Future<List<ConversationEvent>> listConversationEvents({
    required int conversationId,
  }) async {
    final data = await _client.call(
      'listConversationEvents',
      _args({'conversationId': conversationId}),
    );
    return _asMapList(
      data,
      'items',
    ).map((m) => ConversationEvent.fromJson(m)).toList();
  }

  /// 占用总览（管理员看板）。仅进行中的会话；占用过期时懒释放、
  /// 会话回等待队列并通知。
  Future<OccupancyOverview> listOccupancy() async {
    final data = await _client.call('listOccupancy');
    return OccupancyOverview.fromJson(_asMap(data));
  }

  /// 未读系统通知（抢接、占用释放等）。只返回未读通知；
  /// 已读即从列表消失。
  Future<List<AppNotification>> listNotifications() async {
    final data = await _client.call('listNotifications');
    return _asMapList(
      data,
      'items',
    ).map((m) => AppNotification.fromJson(m)).toList();
  }

  /// 标记通知已读。传空数组时 readCount=0。
  Future<MarkNotificationsReadResult> markNotificationsRead({
    List<int>? ids,
  }) async {
    final data = await _client.call(
      'markNotificationsRead',
      _args({'ids': ids}),
    );
    return MarkNotificationsReadResult.fromJson(_asMap(data));
  }

  // ==================== 全文检索（v1.9.0） ====================

  /// 全文检索：跨全部会话消息 / 工单 / 知识库按关键词搜索
  /// （服务端 FTS5 + 中文二元分词，多词空格分隔为 AND，
  /// bm25 相关性排序，结果带命中片段）。须登录。
  /// 旧服务器（< v1.9.0）无此动作，抛 ApiException
  /// 「未知接口: searchAll」，调用方按
  /// isSearchUnsupportedMessage 降级隐藏/提示，不要报错。
  // ==================== 系统通知与已读回执（v4.8.3） ====================

  /// 列出系统通知（人工发布 + 状态派生），含本人已读与未读数。
  /// [kind] 不传=全部，manual 只看人工，derived 只看派生；
  /// 仅管理员可见的通知不下发普通客服。
  Future<SystemNoticeListResult> listSystemNotices({String? kind}) async {
    final data = await _client.call('listSystemNotices', _args({'kind': kind}));
    return SystemNoticeListResult.fromJson(_asMap(data));
  }

  /// 管理员发布系统通知（全体/仅管理员，可设有效天数，
  /// 0=长期）。返回通知 id。
  Future<int> publishSystemNotice({
    required String title,
    String? body,
    String? severity,
    String? audience,
    int? expiresDays,
  }) async {
    final data = await _client.call(
      'publishSystemNotice',
      _args({
        'title': title,
        'body': body,
        'severity': severity,
        'audience': audience,
        'expiresDays': expiresDays,
      }),
    );
    return asInt(_asMap(data)['id']);
  }

  /// 把系统通知标为已读：传 [ids] 只标这些（须本人可见），
  /// 不传标全部可见通知。返回本次新标已读数。
  Future<int> markSystemNoticesRead({List<int>? ids}) async {
    final data = await _client.call(
      'markSystemNoticesRead',
      _args({'ids': ids}),
    );
    return asInt(_asMap(data)['readCount']);
  }

  /// 管理员下线一条系统通知（发布错了可撤下）。
  Future<bool> deactivateSystemNotice({required int id}) async {
    final data = await _client.call(
      'deactivateSystemNotice',
      _args({'id': id}),
    );
    return _ok(data);
  }

  /// 管理员查看人工系统通知已读回执（v4.8.3）：应读/已读/
  /// 未读名单与已读率、催读状态。普通客服无入口，派生
  /// 通知服务端拒绝，已下线/已过期仍可查历史回执。
  Future<SystemNoticeReceipts> getSystemNoticeReceipts({
    required int id,
  }) async {
    final data = await _client.call(
      'getSystemNoticeReceipts',
      _args({'id': id}),
    );
    return SystemNoticeReceipts.fromJson(_asMap(data));
  }

  /// 管理员催读未读成员（v4.8.3）：逐个发站内通知（只带
  /// 标题），不自动标已读；同一通知 4 小时冷却，全员已读/
  /// 已下线/已过期服务端拒绝并明示原因。
  Future<RemindSystemNoticeResult> remindSystemNoticeUnread({
    required int id,
  }) async {
    final data = await _client.call(
      'remindSystemNoticeUnread',
      _args({'id': id}),
    );
    return RemindSystemNoticeResult.fromJson(_asMap(data));
  }

  Future<SearchAllResult> searchAll({
    required String keyword,
    List<SearchHitKind>? kinds,
    int limit = 30,
  }) async {
    final data = await _client.call(
      'searchAll',
      _args({
        'keyword': keyword,
        'kinds': kinds?.map((k) => k.wire).toList(),
        'limit': limit,
      }),
    );
    return SearchAllResult.fromJson(_asMap(data));
  }

  // ==================== 3.8 知识库与导入（7 个，全部管理员） ====================

  /// 列出知识库条目。注意：普通客服不能读知识库列表（读也是管理员权限）。
  /// [locale] 适用语言筛选（v4.9.1）：all 全部 / any 通用 /
  /// 8 种语言代码；不传走服务端默认 all。
  Future<List<Knowledge>> listKnowledge({String? locale}) async {
    final data = await _client.call('listKnowledge', _args({'locale': locale}));
    return _asMapList(data, 'items').map((m) => Knowledge.fromJson(m)).toList();
  }

  /// 新增/修改知识条目（id 缺省=新增）。返回条目 id。
  Future<int> saveKnowledge({
    int? id,
    required String question,
    required String answer,
    String? category,
    bool? enabled,

    /// 适用语言（v4.9.1）：空串=通用/不限语言，非空认访客
    /// 8 种语言；不传时编辑保留原标注、新建默认通用。
    String? locale,

    /// FAQ 图片附件存储路径（uploadKnowledgeImage 返回）；
    /// 空串=移除，不传=编辑保留原附件。仅管理员。
    String? imageUrl,
  }) async {
    final data = await _client.call(
      'saveKnowledge',
      _args({
        'id': id,
        'question': question,
        'answer': answer,
        'category': category,
        'enabled': enabled,
        'locale': locale,
        'imageUrl': imageUrl,
      }),
    );
    return asInt(_asMap(data)['id']);
  }

  /// 删除知识条目。管理员。
  Future<bool> deleteKnowledge({required int id}) async {
    final data = await _client.call('deleteKnowledge', _args({'id': id}));
    return _ok(data);
  }

  /// 上传 FAQ 图片附件（仅管理员，JPG/PNG/WebP/GIF ≤5MB）。
  /// 返回存储路径与现签预览；须随 saveKnowledge 保存才挂到条目。
  Future<KnowledgeImageUpload> uploadKnowledgeImage({
    required String dataBase64,
    required String mimeType,
  }) async {
    final data = await _client.call(
      'uploadKnowledgeImage',
      _args({'dataBase64': dataBase64, 'mimeType': mimeType}),
    );
    return KnowledgeImageUpload.fromJson(_asMap(data));
  }

  /// 列出 AI 引导流程（仅管理员）。
  Future<List<AiFlow>> listAiFlows() async {
    final data = await _client.call('listAiFlows');
    return _asMapList(data, 'items').map((m) => AiFlow.fromJson(m)).toList();
  }

  /// 新增/修改 AI 引导流程（仅管理员，名称不可重复、
  /// 关键词 1–20、步骤 1–20）。返回流程 id。
  Future<int> saveAiFlow({
    int? id,
    required String name,
    required List<String> triggerKeywords,
    required List<AiFlowStep> steps,
    bool enabled = true,
    int sortOrder = 0,
  }) async {
    final data = await _client.call(
      'saveAiFlow',
      _args({
        'id': id,
        'name': name,
        'triggerKeywords': triggerKeywords,
        'steps': steps.map((e) => e.toJson()).toList(),
        'enabled': enabled,
        'sortOrder': sortOrder,
      }),
    );
    return asInt(_asMap(data)['id']);
  }

  /// AI 引导流程效果统计（仅管理员，服务端 v4.9.12 候选）：
  /// 每条运行/完成/卡住/转人工/进行中/完成率（无样本为
  /// null）/最常卡步、总计与最近 20 次运行记录，不含访客原文。
  Future<AiFlowStats> getAiFlowStats() async {
    final data = await _client.call('getAiFlowStats');
    return AiFlowStats.fromJson(_asMap(data));
  }

  /// 删除 AI 引导流程（仅管理员）。
  Future<bool> deleteAiFlow({required int id}) async {
    final data = await _client.call('deleteAiFlow', _args({'id': id}));
    return _ok(data);
  }

  /// AI 引导流程保存前校验（仅管理员，服务端 v4.9.19
  /// 候选）：草稿不落库、不发送，返回 valid/issues
  /// 逐项问题与草稿节点链；nodeLinks 为拟议连线预检
  /// （断链/不可达/死循环/死端），仅预检不落库。
  /// saveAiFlow 保存前跑同一校验，不过拒绝保存。
  Future<AiFlowValidation> validateAiFlow({
    required String name,
    required List<String> triggerKeywords,
    required List<AiFlowStep> steps,
    List<AiFlowEdge>? nodeLinks,
  }) async {
    final data = await _client.call(
      'validateAiFlow',
      _args({
        'name': name,
        'triggerKeywords': triggerKeywords,
        'steps': steps.map((e) => e.toJson()).toList(),
        'nodeLinks': nodeLinks?.map((e) => e.toJson()).toList(),
      }),
    );
    return AiFlowValidation.fromJson(_asMap(data));
  }

  /// AI 引导流程试运行 dry-run（仅管理员，服务端
  /// v4.9.19 候选）：模拟访客消息隔离模拟渠道 AI
  /// 配置/转人工意图/流程命中/知识检索/动作卡识别，
  /// 结果标注「试运行，未发送」；绝不真发消息、绝不
  /// 执行写动作/工具/大模型。flowId 指定已存流程，
  /// draft 试未保存草稿（二选一，都不传试全部启用
  /// 流程）。channel 认五渠道枚举，默认网站。
  Future<AiFlowDryRun> dryRunAiFlow({
    required String message,
    String channel = '网站',
    int? flowId,
    ({String name, List<String> triggerKeywords, List<AiFlowStep> steps})?
    draft,
  }) async {
    final data = await _client.call(
      'dryRunAiFlow',
      _args({
        'message': message,
        'channel': channel,
        'flowId': flowId,
        'draft': draft == null
            ? null
            : {
                'name': draft.name,
                'triggerKeywords': draft.triggerKeywords,
                'steps': draft.steps.map((e) => e.toJson()).toList(),
              },
      }),
    );
    return AiFlowDryRun.fromJson(_asMap(data));
  }

  /// 渠道级 AI 配置清单（登录客服只读，服务端
  /// v4.9.19 候选）：五渠道 AI 模式与转人工阈值的
  /// 配置值/生效值/来源（渠道独立或沿用全局）+ 全局
  /// 值；canEdit 认服务端下发（管理员 true）。
  Future<ChannelAiConfig> getChannelAiConfig() async {
    final data = await _client.call('getChannelAiConfig');
    return ChannelAiConfig.fromJson(_asMap(data));
  }

  /// 保存渠道级 AI 配置（仅管理员，服务端 v4.9.19
  /// 候选）：只改指定渠道 aiMode（inherit 沿用全局）
  /// 与转人工阈值（null 沿用全局，须显式传 null）。
  Future<ChannelAiConfigSaved> saveChannelAiConfig({
    required String channel,
    required String aiMode,
    required double? handoffThreshold,
  }) async {
    final data = await _client.call('saveChannelAiConfig', {
      'channel': channel,
      'aiMode': aiMode,
      // 显式 null 表示沿用全局，不能被 _args 丢掉。
      'handoffThreshold': handoffThreshold,
    });
    return ChannelAiConfigSaved.fromJson(_asMap(data));
  }

  /// 客服侧链接预览（登录客服）：服务端只抓公网 http/https，
  /// 抓不到回 ok=false，客户端只显示原链接。
  Future<LinkPreview> getLinkPreview({required String url}) async {
    final data = await _client.call('getLinkPreview', _args({'url': url}));
    return LinkPreview.fromJson(_asMap(data));
  }

  /// 导入预览：公开网页 URL 抓正文，或粘贴文档文本，生成问答草稿。
  /// 草稿不落库、不生效，逐条确认后走 saveKnowledge 加入；
  /// 不支持 PDF/Word/Excel 二进制上传解析（文件导入走下两个动作）。
  Future<KnowledgeImportPreview> previewKnowledgeImport({
    required String source,
    String? url,
    String? text,
    String? category,
  }) async {
    final data = await _client.call(
      'previewKnowledgeImport',
      _args({'source': source, 'url': url, 'text': text, 'category': category}),
    );
    return KnowledgeImportPreview.fromJson(_asMap(data));
  }

  /// 文件导入预览：解析 txt/md/docx/pdf。
  /// G4：文件以 Base64 经动作传输（dataBase64 ≤4,000,000 字符，
  /// 单文件 2MB），无独立上传端点；内容较长时只解析前 12000 字
  /// （truncated=true）；单次 50 条。
  Future<KnowledgeFilePreview> previewKnowledgeFileImport({
    required String fileName,
    required String dataBase64,
    String? mimeType,
    String? category,
  }) async {
    final data = await _client.call(
      'previewKnowledgeFileImport',
      _args({
        'fileName': fileName,
        'mimeType': mimeType,
        'dataBase64': dataBase64,
        'category': category,
      }),
    );
    return KnowledgeFilePreview.fromJson(_asMap(data));
  }

  /// 确认文件导入。重复条目默认跳过、可选覆盖。
  Future<KnowledgeFileImportResult> confirmKnowledgeFileImport({
    required String fileName,
    required List<KnowledgeFileImportItem> items,
  }) async {
    final data = await _client.call(
      'confirmKnowledgeFileImport',
      _args({
        'fileName': fileName,
        'items': items.map((i) => i.toJson()).toList(),
      }),
    );
    return KnowledgeFileImportResult.fromJson(_asMap(data));
  }

  /// 文件导入记录。
  Future<List<KnowledgeImportRecord>> listKnowledgeImports() async {
    final data = await _client.call('listKnowledgeImports');
    return _asMapList(
      data,
      'items',
    ).map((m) => KnowledgeImportRecord.fromJson(m)).toList();
  }

  // ==================== 3.9 话术（3 个） ====================

  /// 列出话术。只返回团队话术 + 本人个人话术。
  Future<List<Phrase>> listPhrases() async {
    final data = await _client.call('listPhrases');
    return _asMapList(data, 'items').map((m) => Phrase.fromJson(m)).toList();
  }

  /// 新增/修改话术（id 缺省=新增）。个人话术 owner 记为当前客服；
  /// 他人个人话术不可改、不可删（服务端按 owner 校验）。返回话术 id。
  Future<int> savePhrase({
    int? id,
    required String title,
    required String body,
    String? category,
    String? scope,
  }) async {
    final data = await _client.call(
      'savePhrase',
      _args({
        'id': id,
        'title': title,
        'body': body,
        'category': category,
        'scope': scope,
      }),
    );
    return asInt(_asMap(data)['id']);
  }

  /// 删除话术。他人个人话术不可删。
  Future<bool> deletePhrase({required int id}) async {
    final data = await _client.call('deletePhrase', _args({'id': id}));
    return _ok(data);
  }

  // ==================== 3.10 工单（7 个） ====================

  /// 列出工单及处理记录时间线，上限 300 条，按更新倒序。
  /// G1：无搜索/分页/状态筛选参数，调用方本地过滤（默认隐藏演示
  /// 工单是本地过滤 isDemo 字段）；普通客服只看自己负责/相关的工单
  /// （服务端过滤，调用方不要自己再过滤）。
  Future<List<Ticket>> listTickets() async {
    final data = await _client.call('listTickets');
    return _asMapList(data, 'items').map((m) => Ticket.fromJson(m)).toList();
  }

  /// 新建/编辑工单（id 缺省=新建）。创建时按优先级与 settings.sla
  /// 算首次响应/解决到期时间；状态服务端强制单向流转，不可回退。
  /// 返回工单 id。
  Future<int> saveTicket({
    int? id,
    required String title,
    String? description,
    String? contact,
    String? priority,
    String? status,
    int? conversationId,
    bool clearConversationId = false,
    String? agentName,
    int? templateId,
    List<({int fieldId, String value})>? fieldValues,
  }) async {
    final args = _args({
      'id': id,
      'title': title,
      'description': description,
      'contact': contact,
      'priority': priority,
      'status': status,
      'agentName': agentName,
      // v4.7.1 工单自定义字段值：客服新建/编辑可带（必填
      // 字段手工建单必须填写）；不带=不改存量值。
      'fieldValues': fieldValues
          ?.map((v) => {'fieldId': v.fieldId, 'value': v.value})
          .toList(),
      // v4.6.8 工单模板：仅客服新建套用（标题/描述/优先级
      // 留空认模板、显式填写优先）；编辑已有工单带模板服务端拒绝。
      'templateId': templateId,
    });
    // conversationId 显式传 null 表示解除关联；不传表示不改。
    if (clearConversationId) {
      args['conversationId'] = null;
    } else if (conversationId != null) {
      args['conversationId'] = conversationId;
    }
    final data = await _client.call('saveTicket', args);
    return asInt(_asMap(data)['id']);
  }

  /// 认领工单。认领人须为设置中的团队成员；已被他人认领时他人看到
  /// “已被 XX 认领”。
  Future<TicketOwnerResult> claimTicket({
    required int id,
    required String agentName,
  }) async {
    final data = await _client.call(
      'claimTicket',
      _args({'id': id, 'agentName': agentName}),
    );
    return TicketOwnerResult.fromJson(_asMap(data));
  }

  /// 转交工单。只有负责人才可转交；转交对象须为团队成员。
  Future<TicketOwnerResult> transferTicket({
    required int id,
    required String agentName,
    required String toAgent,
  }) async {
    final data = await _client.call(
      'transferTicket',
      _args({'id': id, 'agentName': agentName, 'toAgent': toAgent}),
    );
    return TicketOwnerResult.fromJson(_asMap(data));
  }

  /// 改工单状态。单向流转校验；状态变更记 ticket_events。
  Future<TicketStatusResult> updateTicketStatus({
    required int id,
    required String status,
    required String agentName,
  }) async {
    final data = await _client.call(
      'updateTicketStatus',
      _args({'id': id, 'status': status, 'agentName': agentName}),
    );
    return TicketStatusResult.fromJson(_asMap(data));
  }

  /// 加工单备注。备注记入时间线。
  Future<bool> addTicketNote({
    required int id,
    required String agentName,
    required String body,
  }) async {
    final data = await _client.call(
      'addTicketNote',
      _args({'id': id, 'agentName': agentName, 'body': body}),
    );
    return _ok(data);
  }

  /// 删除工单。仅管理员可删。
  Future<bool> deleteTicket({required int id}) async {
    final data = await _client.call('deleteTicket', _args({'id': id}));
    return _ok(data);
  }

  // ==================== 工单协作（模板/关注人/预约/审批/依赖） ====================

  /// 列出工单模板（v4.6.8）：全员可见可套用新建；普通客服只见
  /// 启用模板，管理员另见停用模板。访客无入口。
  Future<List<TicketTemplate>> listTicketTemplates() async {
    final data = await _client.call('listTicketTemplates');
    return _asMapList(
      data,
      'items',
    ).map((m) => TicketTemplate.fromJson(m)).toList();
  }

  /// 管理员新建或更新工单模板（v4.6.8）。模板名归一唯一；
  /// 标题/描述支持 {日期}/{月份}/{年份} 变量，未知占位拒绝；
  /// 默认负责人须是启用坐席，留空为未认领进公共池。返回模板 id。
  Future<int> saveTicketTemplate({
    int? id,
    required String name,
    required String title,
    String description = '',
    String priority = '普通',
    String defaultOwner = '',
    bool enabled = true,
  }) async {
    final data = await _client.call(
      'saveTicketTemplate',
      _args({
        'id': id,
        'name': name,
        'title': title,
        'description': description,
        'priority': priority,
        'defaultOwner': defaultOwner,
        'enabled': enabled,
      }),
    );
    return asInt(_asMap(data)['id']);
  }

  /// 管理员删除工单模板（v4.6.8）：只删模板，已按模板建的
  /// 工单保留继续处理。
  Future<bool> deleteTicketTemplate({required int id}) async {
    final data = await _client.call('deleteTicketTemplate', _args({'id': id}));
    return _ok(data);
  }

  /// 关注/取消关注工单或抄送同事关注（v4.7.0）。agentName
  /// 留空=本人；抄送/移除他人仅管理员/负责人（未认领须先
  /// 认领）。负责人不兼任关注人；单工单最多 20 位；演示
  /// 工单不能关注。返回最新关注人名单与本人是否关注。
  Future<({List<String> watchers, bool watchedByMe})> setTicketWatcher({
    required int ticketId,
    String agentName = '',
    required bool watching,
  }) async {
    final data = _asMap(
      await _client.call(
        'setTicketWatcher',
        _args({
          'ticketId': ticketId,
          'agentName': agentName,
          'watching': watching,
        }),
      ),
    );
    return (
      watchers: asStringList(data['watchers']),
      watchedByMe: asBool(data['watchedByMe']),
    );
  }

  /// 列出工单上门服务预约（v4.7.6，仅登录客服）。地址与内部
  /// 备注只对管理员/负责人/未认领工单查看者/上门人本人下发，
  /// 其余客服 addressHidden=true 且地址为空。
  Future<List<TicketAppointment>> listTicketAppointments({
    required int ticketId,
  }) async {
    final data = await _client.call(
      'listTicketAppointments',
      _args({'ticketId': ticketId}),
    );
    return _asMapList(
      data,
      'items',
    ).map((m) => TicketAppointment.fromJson(m)).toList();
  }

  /// 新建或改期上门预约（v4.7.6，带 id=改期）。时段 15 分钟
  /// –8 小时、开始不早于现在 15 分钟前；上门人留空认工单
  /// 负责人（未认领认操作人）；权限同工单负责人权限
  /// （管理员/负责人/未认领）；已解决/已关闭不能新建/改期。
  Future<TicketAppointment> saveTicketAppointment({
    required int ticketId,
    int? id,
    required String serviceType,
    required DateTime startsAt,
    required DateTime endsAt,
    required String address,
    String note = '',
    String assigneeName = '',
  }) async {
    final data = _asMap(
      await _client.call(
        'saveTicketAppointment',
        _args({
          'ticketId': ticketId,
          'id': id,
          'serviceType': serviceType,
          'startsAt': startsAt.toUtc().toIso8601String(),
          'endsAt': endsAt.toUtc().toIso8601String(),
          'address': address,
          'note': note,
          'assigneeName': assigneeName,
        }),
      ),
    );
    return TicketAppointment.fromJson(
      Map<String, dynamic>.from(data['appointment'] as Map),
    );
  }

  /// 标记上门预约状态（v4.7.6）：scheduled/completed/
  /// cancelled/no_show。权限为管理员/负责人/未认领工单
  /// 处理者或上门人本人；重复标记同状态幂等。
  Future<TicketAppointment> setTicketAppointmentStatus({
    required int id,
    required String status,
  }) async {
    final data = _asMap(
      await _client.call(
        'setTicketAppointmentStatus',
        _args({'id': id, 'status': status}),
      ),
    );
    return TicketAppointment.fromJson(
      Map<String, dynamic>.from(data['appointment'] as Map),
    );
  }

  /// 列出工单审批记录（v4.7.7，仅登录客服）。金额/理由/批复
  /// 意见只对管理员/负责人/未认领工单查看者/申请人/审批人/
  /// 批复人下发，其余客服 detailHidden=true。
  Future<List<TicketApproval>> listTicketApprovals({
    required int ticketId,
  }) async {
    final data = await _client.call(
      'listTicketApprovals',
      _args({'ticketId': ticketId}),
    );
    return _asMapList(
      data,
      'items',
    ).map((m) => TicketApproval.fromJson(m)).toList();
  }

  /// 申请工单审批（v4.7.7）：退款/补偿/优惠须填金额
  /// （0.01–100 万元），理由必填，审批人须是另一位同事
  /// （禁止自批）；单工单同时至多一条待审批；权限同工单
  /// 负责人权限。批准只代表内部同意方案，未配置在线支付、
  /// 退款打款仍走商家原渠道。
  Future<TicketApproval> requestTicketApproval({
    required int ticketId,
    required String type,
    double? amount,
    required String reason,
    required String approverName,
  }) async {
    final data = _asMap(
      await _client.call(
        'requestTicketApproval',
        _args({
          'ticketId': ticketId,
          'type': type,
          'amount': amount,
          'reason': reason,
          'approverName': approverName,
        }),
      ),
    );
    return TicketApproval.fromJson(
      Map<String, dynamic>.from(data['approval'] as Map),
    );
  }

  /// 批复工单审批（v4.7.7）：approved/rejected 只认指定
  /// 审批人，cancelled 认申请人或管理员；驳回须写意见；
  /// 申请人本人永远不能批自己的申请。
  Future<TicketApproval> decideTicketApproval({
    required int id,
    required String status,
    String note = '',
  }) async {
    final data = _asMap(
      await _client.call(
        'decideTicketApproval',
        _args({'id': id, 'status': status, 'note': note}),
      ),
    );
    return TicketApproval.fromJson(
      Map<String, dynamic>.from(data['approval'] as Map),
    );
  }

  /// 列出工单依赖关系（v4.7.9，仅登录客服）：dependencies
  /// 为前置工单，dependents 为等待本单的后置工单。
  Future<
    ({
      List<TicketDependency> dependencies,
      List<TicketDependent> dependents,
      int openDependencyCount,
    })
  >
  listTicketDependencies({required int ticketId}) async {
    final data = _asMap(
      await _client.call(
        'listTicketDependencies',
        _args({'ticketId': ticketId}),
      ),
    );
    return (
      dependencies: asMapList(
        data['dependencies'],
      ).map((m) => TicketDependency.fromJson(m)).toList(),
      dependents: asMapList(
        data['dependents'],
      ).map((m) => TicketDependent.fromJson(m)).toList(),
      openDependencyCount: asInt(data['openDependencyCount']),
    );
  }

  /// 设置/解除工单依赖（v4.7.9，blocked=true 添加前置）。
  /// 前置未完成时本单不能办结；成环与自依赖拒绝；权限同
  /// 工单负责人权限；重复添加/解除幂等。
  Future<({bool blocked, int dependencyCount, int openDependencyCount})>
  setTicketDependency({
    required int ticketId,
    required int dependsOnTicketId,
    required bool blocked,
  }) async {
    final data = _asMap(
      await _client.call(
        'setTicketDependency',
        _args({
          'ticketId': ticketId,
          'dependsOnTicketId': dependsOnTicketId,
          'blocked': blocked,
        }),
      ),
    );
    return (
      blocked: asBool(data['blocked']),
      dependencyCount: asInt(data['dependencyCount']),
      openDependencyCount: asInt(data['openDependencyCount']),
    );
  }

  // ==================== 工单进阶（周期/等待/批量/附件/工时/合并/SLA试算） ====================

  /// SLA 到期试算（v4.4.8，只读零副作用）：任意登录客服，
  /// 按已保存 SLA 时限与工作时间计时口径试算，不建单不改设置。
  Future<SlaPreview> previewSlaDue({
    String priority = '普通',
    DateTime? from,
  }) async {
    final data = await _client.call(
      'previewSlaDue',
      _args({
        'priority': priority,
        'from': from?.toUtc().toIso8601String() ?? '',
      }),
    );
    return SlaPreview.fromJson(_asMap(data));
  }

  /// 列出周期工单计划（v4.4.9）：全员可见；proFeatures=false
  /// 为标准版/试用到期，计划保留可看不生成。读取时服务端先
  /// 生成到期工单再返回。
  Future<({bool proFeatures, int total, List<RecurringTicketPlan> items})>
  listRecurringTickets() async {
    final data = _asMap(await _client.call('listRecurringTickets'));
    return (
      proFeatures: asBool(data['proFeatures']),
      total: asInt(data['total']),
      items: asMapList(
        data['items'],
      ).map((m) => RecurringTicketPlan.fromJson(m)).toList(),
    );
  }

  /// 管理员新建/更新周期工单计划（v4.4.9，专业版）。标题/描述
  /// 只认 {日期}/{月份}/{年份} 变量；下次生成填过去时刻保存即
  /// 立即补建一张（generatedTicketId 非空）；负责人留空进公共池。
  Future<({int id, int? generatedTicketId, DateTime? nextRunAt})>
  saveRecurringTicket({
    int? id,
    required String title,
    String description = '',
    String contact = '',
    String priority = '普通',
    String owner = '',
    String cadence = 'monthly',
    int intervalCount = 1,
    required DateTime nextRunAt,
    bool enabled = true,
  }) async {
    final data = _asMap(
      await _client.call(
        'saveRecurringTicket',
        _args({
          'id': id,
          'title': title,
          'description': description,
          'contact': contact,
          'priority': priority,
          'owner': owner,
          'cadence': cadence,
          'intervalCount': intervalCount,
          'nextRunAt': nextRunAt.toUtc().toIso8601String(),
          'enabled': enabled,
        }),
      ),
    );
    return (
      id: asInt(data['id']),
      generatedTicketId: asNullableInt(data['generatedTicketId']),
      nextRunAt: asDateTime(data['nextRunAt']),
    );
  }

  /// 管理员删除周期工单计划（v4.4.9，专业版）：只删计划，
  /// 已生成工单保留。
  Future<bool> deleteRecurringTicket({required int id}) async {
    final data = await _client.call('deleteRecurringTicket', _args({'id': id}));
    return _ok(data);
  }

  /// 标记/结束「等待客户回复」（v4.6.3）：权限同工单负责人
  /// （管理员/负责人/未认领）；等待期间 SLA 计时暂停，恢复时
  /// 暂停时长顺延到期点；重复标记/恢复幂等。
  Future<
    ({
      bool waiting,
      DateTime? waitingCustomerSince,
      int slaPausedTotalMs,
      DateTime? slaResolveDueAt,
    })
  >
  setTicketWaitingCustomer({required int id, required bool waiting}) async {
    final data = _asMap(
      await _client.call(
        'setTicketWaitingCustomer',
        _args({'id': id, 'waiting': waiting}),
      ),
    );
    return (
      waiting: asBool(data['waiting']),
      waitingCustomerSince: asDateTime(data['waitingCustomerSince']),
      slaPausedTotalMs: asInt(data['slaPausedTotalMs']),
      slaResolveDueAt: asDateTime(data['slaResolveDueAt']),
    );
  }

  /// 工单批量处理（v4.2.5）：assign/status/priority，单批最多
  /// 50 张，逐条返回成功与失败原因，不整批回滚；演示/已合并/
  /// 他人名下逐条报失败。
  Future<TicketBatchResult> batchUpdateTickets({
    required List<int> ids,
    required String action,
    String toAgent = '',
    String? status,
    String? priority,
  }) async {
    final data = await _client.call(
      'batchUpdateTickets',
      _args({
        'ids': ids,
        'action': action,
        'toAgent': toAgent,
        'status': status,
        'priority': priority,
      }),
    );
    return TicketBatchResult.fromJson(_asMap(data));
  }

  /// 上传工单附件（v4.5.1）：负责人权限（管理员/负责人/未认领），
  /// 白名单扩展名、单个 ≤5MB、单工单最多 20 个，服务端验魔数。
  Future<({TicketAttachment attachment, int total, int limit})>
  uploadTicketAttachment({
    required int ticketId,
    required String fileName,
    required String dataBase64,
  }) async {
    final data = _asMap(
      await _client.call(
        'uploadTicketAttachment',
        _args({
          'ticketId': ticketId,
          'fileName': fileName,
          'dataBase64': dataBase64,
        }),
      ),
    );
    return (
      attachment: TicketAttachment.fromJson(
        Map<String, dynamic>.from(data['attachment'] as Map),
      ),
      total: asInt(data['total']),
      limit: asInt(data['limit'], 20),
    );
  }

  /// 列出工单附件（v4.5.1）：任意登录客服可看，签名下载地址。
  Future<({int total, int limit, List<TicketAttachment> items})>
  listTicketAttachments({required int ticketId}) async {
    final data = _asMap(
      await _client.call(
        'listTicketAttachments',
        _args({'ticketId': ticketId}),
      ),
    );
    return (
      total: asInt(data['total']),
      limit: asInt(data['limit'], 20),
      items: asMapList(
        data['items'],
      ).map((m) => TicketAttachment.fromJson(m)).toList(),
    );
  }

  /// 删除工单附件（v4.5.1）：仅管理员/上传者/工单负责人；
  /// 不存在回 deleted=false 不报假成功。
  Future<bool> deleteTicketAttachment({required int id}) async {
    final data = _asMap(
      await _client.call('deleteTicketAttachment', _args({'id': id})),
    );
    return asBool(data['deleted']);
  }

  /// 登记工单处理工时（v4.6.4）：任意登录客服可登记自己协助
  /// 他人工单的工时，登记人服务端认登录身份；1–1440 分钟，
  /// 说明必填，workedAt 可补记过去 365 天内。
  Future<({TicketTimeLog log, int totalMinutes, int total, int limit})>
  addTicketTimeLog({
    required int ticketId,
    required int minutes,
    required String note,
    DateTime? workedAt,
  }) async {
    final data = _asMap(
      await _client.call(
        'addTicketTimeLog',
        _args({
          'ticketId': ticketId,
          'minutes': minutes,
          'note': note,
          'workedAt': workedAt?.toUtc().toIso8601String() ?? '',
        }),
      ),
    );
    return (
      log: TicketTimeLog.fromJson(
        Map<String, dynamic>.from(data['log'] as Map),
      ),
      totalMinutes: asInt(data['totalMinutes']),
      total: asInt(data['total']),
      limit: asInt(data['limit'], 500),
    );
  }

  /// 列出工单处理工时（v4.6.4）：任意登录客服可看，
  /// totalMinutes 为全量合计。
  Future<({int total, int totalMinutes, int limit, List<TicketTimeLog> items})>
  listTicketTimeLogs({required int ticketId}) async {
    final data = _asMap(
      await _client.call('listTicketTimeLogs', _args({'ticketId': ticketId})),
    );
    return (
      total: asInt(data['total']),
      totalMinutes: asInt(data['totalMinutes']),
      limit: asInt(data['limit'], 500),
      items: asMapList(
        data['items'],
      ).map((m) => TicketTimeLog.fromJson(m)).toList(),
    );
  }

  /// 删除工时登记（v4.6.4）：只认登记人本人或管理员，
  /// 工单负责人不能删同事工时；不存在回 deleted=false。
  Future<bool> deleteTicketTimeLog({required int id}) async {
    final data = _asMap(
      await _client.call('deleteTicketTimeLog', _args({'id': id})),
    );
    return asBool(data['deleted']);
  }

  /// 合并重复工单到保留单（v4.5.0）：不可撤销；两张均须
  /// 待处理/处理中且操作人对两张都有负责人权限，演示与真实
  /// 不混并，附件/工时/关注人等一并迁入保留单。
  Future<TicketMergeResult> mergeTickets({
    required int sourceId,
    required int targetId,
  }) async {
    final data = await _client.call(
      'mergeTickets',
      _args({'sourceId': sourceId, 'targetId': targetId}),
    );
    return TicketMergeResult.fromJson(_asMap(data));
  }

  // ==================== 3.11 宏（5 个） ====================

  /// 列出宏。
  Future<List<Macro>> listMacros() async {
    final data = await _client.call('listMacros');
    return _asMapList(data, 'items').map((m) => Macro.fromJson(m)).toList();
  }

  /// 新建宏。管理员维护，全员可执行。返回宏 id。
  Future<int> createMacro({
    required String name,
    String? replyBody,
    String? addTags,
    String? assignee,
    String? setStatus,
  }) async {
    final data = await _client.call(
      'createMacro',
      _args({
        'name': name,
        'replyBody': replyBody,
        'addTags': addTags,
        'assignee': assignee,
        'setStatus': setStatus,
      }),
    );
    return asInt(_asMap(data)['id']);
  }

  /// 修改宏。管理员。
  Future<bool> updateMacro({
    required int id,
    required String name,
    String? replyBody,
    String? addTags,
    String? assignee,
    String? setStatus,
  }) async {
    final data = await _client.call(
      'updateMacro',
      _args({
        'id': id,
        'name': name,
        'replyBody': replyBody,
        'addTags': addTags,
        'assignee': assignee,
        'setStatus': setStatus,
      }),
    );
    return _ok(data);
  }

  /// 删除宏。管理员。
  Future<bool> deleteMacro({required int id}) async {
    final data = await _client.call('deleteMacro', _args({'id': id}));
    return _ok(data);
  }

  /// 执行宏（一键多步）。顺序：回复 → 标签去重合并 → 指派 → 改状态；
  /// 宏回复计入 SLA 首次响应。
  Future<MacroExecuteResult> executeMacro({
    required int conversationId,
    required int macroId,
  }) async {
    final data = await _client.call(
      'executeMacro',
      _args({'conversationId': conversationId, 'macroId': macroId}),
    );
    return MacroExecuteResult.fromJson(_asMap(data));
  }

  // ==================== 3.12 触发器（7 个） ====================

  /// 列出触发器规则（按 sortOrder 升序）。全员可读。
  Future<List<TriggerRule>> listTriggerRules() async {
    final data = await _client.call('listTriggerRules');
    return _asMapList(
      data,
      'items',
    ).map((m) => TriggerRule.fromJson(m)).toList();
  }

  /// 新建规则。动作目标（客服/技能组）不存在时拒绝保存；
  /// 新建排最后（sortOrder 取最大+1）。管理员。返回规则 id。
  Future<int> createTriggerRule({
    required String name,
    required List<String> events,
    required List<TriggerCondition> conditions,
    required List<TriggerAction> actions,
    bool? enabled,
    String? matchMode,
  }) async {
    final data = await _client.call(
      'createTriggerRule',
      _args({
        'name': name,
        'enabled': enabled,
        'matchMode': matchMode,
        'events': events,
        'conditions': conditions.map((c) => c.toJson()).toList(),
        'actions': actions.map((a) => a.toJson()).toList(),
      }),
    );
    return asInt(_asMap(data)['id']);
  }

  /// 修改规则（不改 sortOrder）。管理员。
  Future<bool> updateTriggerRule({
    required int id,
    required String name,
    required List<String> events,
    required List<TriggerCondition> conditions,
    required List<TriggerAction> actions,
    bool? enabled,
    String? matchMode,
  }) async {
    final data = await _client.call(
      'updateTriggerRule',
      _args({
        'id': id,
        'name': name,
        'enabled': enabled,
        'matchMode': matchMode,
        'events': events,
        'conditions': conditions.map((c) => c.toJson()).toList(),
        'actions': actions.map((a) => a.toJson()).toList(),
      }),
    );
    return _ok(data);
  }

  /// 触发器试运行（仅管理员、专业版）：未保存草稿对最近
  /// 100 个真实会话零副作用模拟，不保存、不执行动作。
  Future<TriggerPreviewResult> previewTriggerRule({
    int? excludeId,
    required String name,
    required List<String> events,
    required List<TriggerCondition> conditions,
    required List<TriggerAction> actions,
    bool? enabled,
    String? matchMode,
  }) async {
    final data = await _client.call(
      'previewTriggerRule',
      _args({
        'excludeId': excludeId,
        'name': name,
        'enabled': enabled,
        'matchMode': matchMode,
        'events': events,
        'conditions': conditions.map((c) => c.toJson()).toList(),
        'actions': actions.map((a) => a.toJson()).toList(),
      }),
    );
    return TriggerPreviewResult.fromJson(_asMap(data));
  }

  /// 删除规则。执行日志保留（规则名以快照形式在日志里）。管理员。
  Future<bool> deleteTriggerRule({required int id}) async {
    final data = await _client.call('deleteTriggerRule', _args({'id': id}));
    return _ok(data);
  }

  /// 调整规则执行顺序（与相邻规则交换 sortOrder；已在顶/底时
  /// 直接返回 ok:true）。管理员。
  Future<bool> moveTriggerRule({
    required int id,
    required String direction,
  }) async {
    final data = await _client.call(
      'moveTriggerRule',
      _args({'id': id, 'direction': direction}),
    );
    return _ok(data);
  }

  /// 查看触发器执行日志（最新在前）。全员可读。
  Future<List<TriggerLog>> listTriggerLogs({
    int? ruleId,
    int? conversationId,
    String? status,
    int? limit,
  }) async {
    final data = await _client.call(
      'listTriggerLogs',
      _args({
        'ruleId': ruleId,
        'conversationId': conversationId,
        'status': status,
        'limit': limit,
      }),
    );
    return _asMapList(
      data,
      'items',
    ).map((m) => TriggerLog.fromJson(m)).toList();
  }

  /// 清空触发器日志（不传 ruleId 清全部）。管理员，需二次确认
  /// （客户端行为）。
  Future<ClearTriggerLogsResult> clearTriggerLogs({int? ruleId}) async {
    final data = await _client.call(
      'clearTriggerLogs',
      _args({'ruleId': ruleId}),
    );
    return ClearTriggerLogsResult.fromJson(_asMap(data));
  }

  // ==================== 3.13 AI：摘要 / 建议 / 质检 / 洞察（19 个） ====================

  /// 手动编辑 AI 会话摘要。关闭会话时服务端尽力按最近 20 条消息
  /// 生成三段摘要（要点/待办/情绪），模型失败摘要留空；
  /// 摘要在 convOut.aiSummary 中回读。
  Future<UpdateAiSummaryResult> updateAiSummary({
    required int conversationId,
    required String summary,
  }) async {
    final data = await _client.call(
      'updateAiSummary',
      _args({'conversationId': conversationId, 'summary': summary}),
    );
    return UpdateAiSummaryResult.fromJson(_asMap(data));
  }

  /// AI 回复建议（2–3 条候选）。结合最近对话与相关知识生成；
  /// 模型失败退化为匹配话术/知识答案并标记 aiGenerated=false；
  /// 点选填入、永不自动发送。
  Future<SuggestReplyResult> suggestReply({
    required int conversationId,
    String? draft,
  }) async {
    final data = await _client.call(
      'suggestReply',
      _args({'conversationId': conversationId, 'draft': draft}),
    );
    return SuggestReplyResult.fromJson(_asMap(data));
  }

  /// 润色一段回复草稿。模型失败原样返回 polished=false。
  Future<PolishReplyResult> polishReply({required String text}) async {
    final data = await _client.call('polishReply', _args({'text': text}));
    return PolishReplyResult.fromJson(_asMap(data));
  }

  /// 读取某会话的 AI 质检记录。无记录返回 null；source=auto 为
  /// 关闭时自动生成，sampled 为抽检入队；复核分 finalScore /
  /// finalResolved 覆盖最终结论，AI 原分保留不动。
  Future<QaSample?> getAiQuality({required int conversationId}) async {
    final data = await _client.call(
      'getAiQuality',
      _args({'conversationId': conversationId}),
    );
    final quality = _asMap(data)['quality'];
    if (quality is Map) {
      return QaSample.fromJson(Map<String, dynamic>.from(quality));
    }
    return null;
  }

  /// AI 洞察（统计页）。高频问题按知识 hits；知识缺口按“AI 答不上来”
  /// 的 handoff_question 去重计数；无数据返回空列表与 0；
  /// 演示数据排除；普通客服只看自己的会话。
  Future<AiInsights> getAiInsights() async {
    final data = await _client.call('getAiInsights');
    return AiInsights.fromJson(_asMap(data));
  }

  /// 列出敏感词库。词唯一；命中检测是子串规则匹配，不依赖大模型。
  /// 管理员。
  Future<List<SensitiveWord>> listSensitiveWords() async {
    final data = await _client.call('listSensitiveWords');
    return _asMapList(
      data,
      'words',
    ).map((m) => SensitiveWord.fromJson(m)).toList();
  }

  /// 新增/修改敏感词（id 缺省=新增）。词重复会失败（唯一约束）。
  /// 管理员。返回敏感词 id。
  Future<int> saveSensitiveWord({
    int? id,
    required String word,
    String? category,
  }) async {
    final data = await _client.call(
      'saveSensitiveWord',
      _args({'id': id, 'word': word, 'category': category}),
    );
    return asInt(_asMap(data)['id']);
  }

  /// 启用/停用敏感词。管理员。
  Future<bool> setSensitiveWordEnabled({
    required int id,
    required bool enabled,
  }) async {
    final data = await _client.call(
      'setSensitiveWordEnabled',
      _args({'id': id, 'enabled': enabled}),
    );
    return _ok(data);
  }

  /// 删除敏感词。管理员。
  Future<bool> deleteSensitiveWord({required int id}) async {
    final data = await _client.call('deleteSensitiveWord', _args({'id': id}));
    return _ok(data);
  }

  /// 敏感词命中日志。from/to 为日期字符串。管理员。
  Future<List<SensitiveLog>> listSensitiveLogs({
    int? conversationId,
    String? from,
    String? to,
  }) async {
    final data = await _client.call(
      'listSensitiveLogs',
      _args({'conversationId': conversationId, 'from': from, 'to': to}),
    );
    return _asMapList(
      data,
      'logs',
    ).map((m) => SensitiveLog.fromJson(m)).toList();
  }

  /// 列出抽检规则。管理员。
  Future<List<QaSampleRule>> listQaSampleRules() async {
    final data = await _client.call('listQaSampleRules');
    return _asMapList(
      data,
      'rules',
    ).map((m) => QaSampleRule.fromJson(m)).toList();
  }

  /// 新增/修改抽检规则。管理员。返回规则 id。
  Future<int> saveQaSampleRule({
    int? id,
    required String name,
    required String type,
    int? ratio,
    String? agentName,
    String? tag,
    bool? enabled,
  }) async {
    final data = await _client.call(
      'saveQaSampleRule',
      _args({
        'id': id,
        'name': name,
        'type': type,
        'ratio': ratio,
        'agentName': agentName,
        'tag': tag,
        'enabled': enabled,
      }),
    );
    return asInt(_asMap(data)['id']);
  }

  /// 删除抽检规则。抽检记录保留。管理员。
  Future<bool> deleteQaSampleRule({required int id}) async {
    final data = await _client.call('deleteQaSampleRule', _args({'id': id}));
    return _ok(data);
  }

  /// 执行一次抽检入队（不传 ruleId=按全部启用规则跑）。
  /// 一会话一条抽检记录，可追溯谁、按什么规则、什么时候抽的。管理员。
  Future<QaSamplingResult> runQaSampling({int? ruleId}) async {
    final data = await _client.call('runQaSampling', _args({'ruleId': ruleId}));
    return QaSamplingResult.fromJson(_asMap(data));
  }

  /// 手动单条抽检某会话。rule_id 为空 = 人工手动单条抽检。管理员。
  Future<SampleConversationResult> sampleConversation({
    required int conversationId,
  }) async {
    final data = await _client.call(
      'sampleConversation',
      _args({'conversationId': conversationId}),
    );
    return SampleConversationResult.fromJson(_asMap(data));
  }

  /// 质检复核队列。按客服/技能组/日期筛选。管理员。
  /// G11：无分页参数，调用方不要用循环“分页”假装取全量。
  Future<QaQueueResult> listQaQueue({
    String? status,
    bool? appealOnly,
    String? agent,
    String? group,
    String? from,
    String? to,
  }) async {
    final data = await _client.call(
      'listQaQueue',
      _args({
        'status': status,
        'appealOnly': appealOnly,
        'agent': agent,
        'group': group,
        'from': from,
        'to': to,
      }),
    );
    return QaQueueResult.fromJson(_asMap(data));
  }

  /// 复核评分（二次复核）。未填“是否解决”时保留上次结论；
  /// 复核人/评语/时间留痕。管理员。
  Future<ReviewQualityResult> reviewQuality({
    required int conversationId,
    required bool agree,
    required String comment,
    int? finalScore,
    bool? finalResolved,
  }) async {
    final data = await _client.call(
      'reviewQuality',
      _args({
        'conversationId': conversationId,
        'agree': agree,
        'finalScore': finalScore,
        'finalResolved': finalResolved,
        'comment': comment,
      }),
    );
    return ReviewQualityResult.fromJson(_asMap(data));
  }

  /// 服务评分报表。按客服/技能组/日期筛选。管理员。
  Future<QualityReport> getQualityReport({
    String? agent,
    String? group,
    String? from,
    String? to,
  }) async {
    final data = await _client.call(
      'getQualityReport',
      _args({'agent': agent, 'group': group, 'from': from, 'to': to}),
    );
    return QualityReport.fromJson(_asMap(data));
  }

  /// 导出质检报表 CSV（带 BOM 的 CSV 文本）。调用方自行保存为文件；
  /// 文件名由服务端给。管理员。
  Future<CsvExportResult> exportQualityReportCsv({
    String? agent,
    String? group,
    String? from,
    String? to,
  }) async {
    final data = await _client.call(
      'exportQualityReportCsv',
      _args({'agent': agent, 'group': group, 'from': from, 'to': to}),
    );
    return CsvExportResult.fromJson(_asMap(data));
  }

  // ==================== 3.14 通话（7 个） ====================
  //
  // WebRTC 点对点通话，信令经服务端动作轮询交换，不用 WebSocket。
  // Flutter 端需自行实现 WebRTC（getUserMedia、PeerConnection、ICE），
  // 服务端只负责信令中转与状态机。信令轮询 1 秒（PollingTimer 1 秒档），
  // 来电扫描 2 秒，响铃超时 60 秒由调用方触发 endCall。

  /// 发起语音/视频通话。同一会话已有 ringing/accepted 的通话时
  /// 拒绝新建；成功后追加系统消息“X 发起了语音/视频通话”。
  /// callerRole=agent 须登录且受占用校验。桌面端客服侧不传
  /// visitorToken（只传 sessionToken）；visitorToken 只在访客模式
  /// 下传（见 VisitorTokenStore）。
  Future<CallSession> startCall({
    required int conversationId,
    required String type,
    String? callerRole,
    String? visitorToken,
  }) async {
    final data = await _client.call(
      'startCall',
      _args({
        'conversationId': conversationId,
        'type': type,
        'callerRole': callerRole,
        'visitorToken': visitorToken,
      }),
    );
    final call = _asMap(data)['call'];
    if (call is Map) {
      return CallSession.fromJson(Map<String, dynamic>.from(call));
    }
    return CallSession(id: 0, conversationId: conversationId, type: type);
  }

  /// 发送一条信令。sender 须与鉴权身份一致；payload 为 SDP/ICE 的
  /// JSON 文本，服务端不解析、只透传。
  Future<CallSignal> sendCallSignal({
    required int sessionId,
    required String sender,
    required String kind,
    String? payload,
    String? visitorToken,
  }) async {
    final data = await _client.call(
      'sendCallSignal',
      _args({
        'sessionId': sessionId,
        'sender': sender,
        'kind': kind,
        'payload': payload,
        'visitorToken': visitorToken,
      }),
    );
    final signal = _asMap(data)['signal'];
    if (signal is Map) {
      return CallSignal.fromJson(Map<String, dynamic>.from(signal));
    }
    return CallSignal(id: 0, sessionId: sessionId, sender: sender, kind: kind);
  }

  /// 增量拉取对方信令 + 通话状态。调用方维护 afterId 游标
  /// （已收到的最大信令 id），只拉新信令；同时用返回的 call.status
  /// 同步 accepted/rejected/missed/ended。fromRole 只拉对方发的信令。
  Future<GetCallSignalsResult> getCallSignals({
    required int sessionId,
    int? afterId,
    String? fromRole,
    String? visitorToken,
  }) async {
    final data = await _client.call(
      'getCallSignals',
      _args({
        'sessionId': sessionId,
        'afterId': afterId,
        'fromRole': fromRole,
        'visitorToken': visitorToken,
      }),
    );
    return GetCallSignalsResult.fromJson(_asMap(data));
  }

  /// 接听。startedAt 置为接听时刻。
  Future<CallSession> acceptCall({
    required int sessionId,
    String? visitorToken,
  }) async {
    final data = await _client.call(
      'acceptCall',
      _args({'sessionId': sessionId, 'visitorToken': visitorToken}),
    );
    final call = _asMap(data)['call'];
    if (call is Map) {
      return CallSession.fromJson(Map<String, dynamic>.from(call));
    }
    return CallSession(id: sessionId, conversationId: 0);
  }

  /// 拒绝。状态变 rejected，追加系统消息“对方未接听”。
  Future<CallSession> rejectCall({
    required int sessionId,
    String? visitorToken,
  }) async {
    final data = await _client.call(
      'rejectCall',
      _args({'sessionId': sessionId, 'visitorToken': visitorToken}),
    );
    final call = _asMap(data)['call'];
    if (call is Map) {
      return CallSession.fromJson(Map<String, dynamic>.from(call));
    }
    return CallSession(id: sessionId, conversationId: 0);
  }

  /// 挂断。accepted→ended 按接听时长追加“通话结束，时长 X 分 X 秒”；
  /// ringing→missed +“对方未接听”（60 秒无应答由调用方触发）；
  /// 终态幂等。
  Future<CallSession> endCall({
    required int sessionId,
    String? visitorToken,
  }) async {
    final data = await _client.call(
      'endCall',
      _args({'sessionId': sessionId, 'visitorToken': visitorToken}),
    );
    final call = _asMap(data)['call'];
    if (call is Map) {
      return CallSession.fromJson(Map<String, dynamic>.from(call));
    }
    return CallSession(id: sessionId, conversationId: 0);
  }

  /// 某会话的通话记录。资料区“通话记录”即此接口；来电扫描也用它
  /// 每 2 秒扫最近会话里 status=ringing 且 callerRole 与己方不同的通话。
  Future<List<CallSession>> listCallHistory({
    required int conversationId,
    String? visitorToken,
  }) async {
    final data = await _client.call(
      'listCallHistory',
      _args({'conversationId': conversationId, 'visitorToken': visitorToken}),
    );
    return _asMapList(
      data,
      'items',
    ).map((m) => CallSession.fromJson(m)).toList();
  }

  /// 全局访客来电列表：全部非演示、未关闭会话中响铃中的
  /// 访客来电（最早在前，最多 20 条）。全局来电弹窗轮询用，
  /// 不受会话列表窗口/筛选影响。
  Future<List<CallSession>> listRingingCalls() async {
    final data = await _client.call('listRingingCalls');
    return _asMapList(
      data,
      'items',
    ).map((m) => CallSession.fromJson(m)).toList();
  }

  // ==================== 3.15 转账红包与资金（16 个） ====================
  //
  // 资金铁律：未配置支付渠道绝不伪造成功；所有资金动作写账本；
  // 金额入参/出参见各条（聊天转账入参是元，其余一律分）。

  /// 支付渠道是否已配置（转账/红包入口置灰判断）。
  /// 只回是否配置与渠道名，不回商户号与密钥。公开。
  Future<PayStatusResult> getPayStatus() async {
    final data = await _client.call('getPayStatus');
    return PayStatusResult.fromJson(_asMap(data));
  }

  /// 聊天内发转账/红包。amount 单位元（最多两位小数），红包单笔
  /// 上限 200 元、转账单笔上限 5000 元（服务端校验）；未配置渠道
  /// 直接报错且不建记录；已配置建 pending 记录 + 账本入账待处理 +
  /// 会话消息卡片“红包/转账 ¥X 待领取：留言”。
  Future<ChatTransfer> createChatTransfer({
    required int conversationId,
    required String kind,
    required double amount,
    String? message,
    String? senderRole,
  }) async {
    final data = await _client.call(
      'createChatTransfer',
      _args({
        'conversationId': conversationId,
        'kind': kind,
        'amount': amount,
        'message': message,
        'senderRole': senderRole,
      }),
    );
    final transfer = _asMap(data)['transfer'];
    if (transfer is Map) {
      return ChatTransfer.fromJson(Map<String, dynamic>.from(transfer));
    }
    return ChatTransfer(id: 0, conversationId: conversationId, kind: kind);
  }

  /// 按会话返回转账/红包记录（倒序，上限 100 条）。公开。
  /// 读取时把超过 24 小时未领取的置为 expired 并追加“已退回”
  /// 系统消息与账本退回。
  Future<List<ChatTransfer>> listChatTransfers({
    required int conversationId,
  }) async {
    final data = await _client.call(
      'listChatTransfers',
      _args({'conversationId': conversationId}),
    );
    return _asMapList(
      data,
      'items',
    ).map((m) => ChatTransfer.fromJson(m)).toList();
  }

  /// 领取转账/红包。置 claimed（已领取待打款）+ 账本出账待处理 +
  /// 系统消息；发起人不能领自己的；客服领取须登录，且指定了领取人
  /// 时只有该领取人（或管理员）能领；访客领取不校验登录（凭 transferId）；
  /// 超过 24 小时未领取自动过期退回；已被领取/状态已变时抛错。
  Future<ChatTransfer> claimChatTransfer({
    required int transferId,
    String? claimerRole,
  }) async {
    final data = await _client.call(
      'claimChatTransfer',
      _args({'transferId': transferId, 'claimerRole': claimerRole}),
    );
    final transfer = _asMap(data)['transfer'];
    if (transfer is Map) {
      return ChatTransfer.fromJson(Map<String, dynamic>.from(transfer));
    }
    return ChatTransfer(id: transferId, conversationId: 0);
  }

  /// 发起人退回未领取的转账/红包。置 returned + 账本 + 系统消息；
  /// 已被领取后不能退回；role 须等于发送方，role=agent 时须登录
  /// 且 senderName 须为本人。
  Future<ChatTransfer> returnChatTransfer({
    required int transferId,
    String? role,
  }) async {
    final data = await _client.call(
      'returnChatTransfer',
      _args({'transferId': transferId, 'role': role}),
    );
    final transfer = _asMap(data)['transfer'];
    if (transfer is Map) {
      return ChatTransfer.fromJson(Map<String, dynamic>.from(transfer));
    }
    return ChatTransfer(id: transferId, conversationId: 0);
  }

  /// 执行聊天转账/红包打款（管理员）。渠道真实签名打款；
  /// 成功 paid + providerRef + 账本已完成，失败 failed +
  /// failureReason；claimed/failed 可重试；out_biz_no 按记录固定
  /// 防重复打款；未配置渠道明确报错。
  Future<ExecuteTransferPayoutResult> executeTransferPayout({
    required int transferId,
    String? payeeAccount,
  }) async {
    final data = await _client.call(
      'executeTransferPayout',
      _args({'transferId': transferId, 'payeeAccount': payeeAccount}),
    );
    return ExecuteTransferPayoutResult.fromJson(_asMap(data));
  }

  /// 交易记录列表。普通客服可查看记录。
  Future<List<Transaction>> listTransactions({
    String? status,
    String? search,
  }) async {
    final data = await _client.call(
      'listTransactions',
      _args({'status': status, 'search': search}),
    );
    return _asMapList(
      data,
      'items',
    ).map((m) => Transaction.fromJson(m)).toList();
  }

  /// 管理员新增订单。orderNo 为空时自动生成且唯一。管理员。
  Future<Transaction> createTransaction({
    required String sellerName,
    required String buyerName,
    required String productName,
    required int amountCents,
    String? orderNo,
    String? status,
  }) async {
    final data = await _client.call(
      'createTransaction',
      _args({
        'orderNo': orderNo,
        'sellerName': sellerName,
        'buyerName': buyerName,
        'productName': productName,
        'amountCents': amountCents,
        'status': status,
      }),
    );
    final transaction = _asMap(data)['transaction'];
    if (transaction is Map) {
      return Transaction.fromJson(Map<String, dynamic>.from(transaction));
    }
    return Transaction(id: 0);
  }

  /// 新建售后单（退款全额/部分、扣款）。按类型剩余可退/可扣校验，
  /// 超额拒绝；>1000 元（100000 分）且 confirmed=false 时返回
  /// {ok:false, needConfirm:true, afterSale:null} 做二次确认，
  /// 前端确认后带 confirmed=true 再调一次；成功建 pending + 账本待处理。
  Future<CreateAfterSaleResult> createAfterSale({
    required int transactionId,
    required String type,
    required int amountCents,
    required String reason,
    bool? confirmed,
  }) async {
    final data = await _client.call(
      'createAfterSale',
      _args({
        'transactionId': transactionId,
        'type': type,
        'amountCents': amountCents,
        'reason': reason,
        'confirmed': confirmed,
      }),
    );
    return CreateAfterSaleResult.fromJson(_asMap(data));
  }

  /// 执行售后打款（管理员）。processing→completed/failed；
  /// 未配置渠道明确报错；打款失败写 failureReason。
  Future<ExecuteAfterSalePayoutResult> executeAfterSalePayout({
    required int afterSaleId,
    String? payeeAccount,
  }) async {
    final data = await _client.call(
      'executeAfterSalePayout',
      _args({'afterSaleId': afterSaleId, 'payeeAccount': payeeAccount}),
    );
    return ExecuteAfterSalePayoutResult.fromJson(_asMap(data));
  }

  /// 凭凭证确认售后完成（管理员手动打款后）。售后完成回写订单状态
  /// （退款合计达订单金额→refunded，部分→partially_refunded，
  /// 有已完成扣款→deducted，退款状态优先展示）。
  Future<AfterSale> confirmAfterSaleVoucher({
    required int afterSaleId,
    required String voucherNo,
  }) async {
    final data = await _client.call(
      'confirmAfterSaleVoucher',
      _args({'afterSaleId': afterSaleId, 'voucherNo': voucherNo}),
    );
    final sale = _asMap(data)['afterSale'];
    if (sale is Map) {
      return AfterSale.fromJson(Map<String, dynamic>.from(sale));
    }
    return AfterSale(id: afterSaleId);
  }

  /// 作废待处理售后单释放额度（服务端 v4.9.4，专业版资金
  /// 同档位）：仅待处理可作废，管理员任意单、普通客服只能
  /// 作废自己申请的单；原因必填（1–300 字，敏感号码自动
  /// 打码），重复作废幂等回原单。作废只释放本系统额度、
  /// 不产生渠道资金动作；已在渠道后台手动打款的单不要
  /// 作废，应凭凭证确认。
  Future<({AfterSale afterSale, String message})> cancelAfterSale({
    required int afterSaleId,
    required String reason,
  }) async {
    final data = await _client.call(
      'cancelAfterSale',
      _args({'afterSaleId': afterSaleId, 'reason': reason}),
    );
    final map = _asMap(data);
    final sale = map['afterSale'];
    return (
      afterSale: sale is Map
          ? AfterSale.fromJson(Map<String, dynamic>.from(sale))
          : AfterSale(id: afterSaleId, status: 'cancelled'),
      message: asString(map['message']),
    );
  }

  /// 售后单列表。按订单/状态/时间筛选。
  /// G11：无分页参数，调用方不要用循环“分页”假装取全量。
  Future<List<AfterSale>> listAfterSales({
    String? status,
    int? transactionId,
    String? from,
    String? to,
  }) async {
    final data = await _client.call(
      'listAfterSales',
      _args({
        'status': status,
        'transactionId': transactionId,
        'from': from,
        'to': to,
      }),
    );
    return _asMapList(data, 'items').map((m) => AfterSale.fromJson(m)).toList();
  }

  /// 资金账本。普通客服只读。
  /// G11：无分页参数，调用方不要用循环“分页”假装取全量。
  Future<List<LedgerEntry>> listLedger({
    String? status,
    String? refType,
    String? from,
    String? to,
  }) async {
    final data = await _client.call(
      'listLedger',
      _args({'status': status, 'refType': refType, 'from': from, 'to': to}),
    );
    return _asMapList(
      data,
      'items',
    ).map((m) => LedgerEntry.fromJson(m)).toList();
  }

  /// 导出账本 CSV（带 BOM）。调用方自行保存为文件。管理员。
  Future<CsvExportResult> exportLedgerCsv({
    String? status,
    String? refType,
    String? from,
    String? to,
  }) async {
    final data = await _client.call(
      'exportLedgerCsv',
      _args({'status': status, 'refType': refType, 'from': from, 'to': to}),
    );
    return CsvExportResult.fromJson(_asMap(data));
  }

  /// 读取支付配置（商户号打码、密钥永不返回）。
  Future<PayConfig> getPayConfig() async {
    final data = await _client.call('getPayConfig');
    return PayConfig.fromJson(_asMap(data));
  }

  /// 保存支付配置。密钥留空保留旧值；切换渠道须重填密钥；
  /// provider=none 时清除配置；微信 apiKey 为 JSON
  /// {appId, serialNo, privateKey}，支付宝为应用私钥；
  /// 未填商户号/密钥时抛错提示。管理员。返回更新后的配置对象。
  Future<PayConfig> savePayConfig({
    required String provider,
    String? merchantId,
    String? apiKey,
  }) async {
    final data = await _client.call(
      'savePayConfig',
      _args({'provider': provider, 'merchantId': merchantId, 'apiKey': apiKey}),
    );
    return PayConfig.fromJson(_asMap(data));
  }

  // ==================== 3.16 统计（1 个） ====================

  /// 客服数据统计。口径：按对话创建时间筛选（7d/30d/all）；
  /// G11：服务端读取上限对话 2000 / 消息 10000 / 工单 1000，
  /// 超量静默截断且无提示，统计页须注明口径与上限；
  /// 演示数据排除；普通客服只看自己的数据。
  Future<Stats> stats({String? range, String? timeZone}) async {
    final data = await _client.call(
      'stats',
      _args({'range': range, 'timeZone': timeZone}),
    );
    return Stats.fromJson(_asMap(data));
  }

  // ==================== 3.17 版本更新（3 个） ====================

  /// 当前版本号、更新时间、更新服务配置状态与历史版本记录。
  /// 启动时拉一次（无轮询）。
  Future<VersionInfo> getVersionInfo() async {
    final data = await _client.call('getVersionInfo');
    return VersionInfo.fromJson(_asMap(data));
  }

  /// 检查更新。
  ///
  /// G6（API.md §5.4 / §6 缺口 G6）：该接口只针对服务端部署包
  /// （product=server），不是 Flutter 桌面客户端本身。Flutter 桌面
  /// 客户端自身的版本更新没有服务端接口，本期不做假更新——调用方
  /// 必须把本方法的结果明确标注为“服务端版本”，不得把它当作
  /// “客户端有新版”来提示用户下载/安装；桌面端自我更新须另建通道
  /// （或走应用商店/手动下载安装包），且更新包校验规则需另行约定。
  /// 未配置更新服务 → status=not_configured，
  /// message="未配置更新服务，当前为内置版本"；
  /// forced=true 的强制更新无“忽略”按钮。
  Future<CheckUpdateResult> checkUpdate() async {
    final data = await _client.call('checkUpdate');
    return CheckUpdateResult.fromJson(_asMap(data));
  }

  /// 立即更新（重新检查防撤回 → 下载 → 验 SHA-256 与 Ed25519 签名 →
  /// 备份替换重启）。仅管理员。有进行中对话时只下载不安装
  /// （ok:false 并说明等对话结束）。注意：本动作更新的是服务端
  /// 部署包，不是 Flutter 桌面客户端本身（见 checkUpdate 旁的 G6 注释）。
  Future<OkMessageResult> applyUpdate({String? version}) async {
    final data = await _client.call('applyUpdate', _args({'version': version}));
    return OkMessageResult.fromJson(_asMap(data));
  }

  // ==================== 3.18 演示数据（4 个，全部管理员） ====================

  /// 载入常用模板（知识库问答 + 话术）。按问题/标题去重，
  /// 重复点击不重复添加；新产生的行打 isDemo 标记。
  Future<LoadStarterResult> loadStarter() async {
    final data = await _client.call('loadStarter');
    return LoadStarterResult.fromJson(_asMap(data));
  }

  /// 载入演示数据（演示对话/工单/知识/话术）。去重；
  /// 新产生的行打 isDemo 标记。
  Future<bool> loadDemo() async {
    final data = await _client.call('loadDemo');
    return _ok(data);
  }

  /// 演示数据各类条数。设置页“演示数据”区显示用。
  Future<DemoSummary> demoSummary() async {
    final data = await _client.call('demoSummary');
    return DemoSummary.fromJson(_asMap(data));
  }

  /// 一键清除演示数据。只删带 isDemo 标记的行及其消息/工单处理记录；
  /// 需二次确认（客户端行为）；用户改过内容的模板/演示工单已清零
  /// 标记、不会被误删。
  Future<ClearDemoResult> clearDemo() async {
    final data = await _client.call('clearDemo');
    return ClearDemoResult.fromJson(_asMap(data));
  }

  // ==================== 3.19 其他（2 个） ====================

  /// 微信网站扫码登录接口：用授权 code 向微信开放平台换 access_token
  /// 并取用户信息。只换用户信息、不建会话（建会话走 quickLogin）；
  /// 渠道关闭或未配置 AppID/AppSecret/回调地址时返回 ok:false +
  /// 明确错误，不伪造成功。设置页“微信登录测试”用。
  Future<WechatExchangeResult> wechatLoginExchange({
    required String code,
    String? state,
  }) async {
    final data = await _client.call(
      'wechatLoginExchange',
      _args({'code': code, 'state': state}),
    );
    return WechatExchangeResult.fromJson(_asMap(data));
  }

  /// 测试调用用户配置的 AI HTTP 工具。仅公网 https 地址
  /// （拦截内网/localhost）、13 秒超时、响应 >1MB 失败、
  /// >3000 字符截断、参数 ≤10；GET/DELETE 参数走 query string；
  /// 未配置时不发起任何请求。管理员。
  Future<TestHttpToolResult> testHttpTool({
    required HttpTool tool,
    Map<String, dynamic>? args,
    Map<String, dynamic>? customer,
  }) async {
    final data = await _client.call(
      'testHttpTool',
      _args({'tool': tool.toJson(), 'args': args, 'customer': customer}),
    );
    return TestHttpToolResult.fromJson(_asMap(data));
  }

  // ==================== v2.2.0 客户字段/客户管理/工作时间/批量 ====================
  // 返回原始 Map（字段口径见服务端 actions.ts v2.2 段）；proFeatures
  // 表示当前授权是否为专业版（试用全功能），标准版下字段定义/填写/
  // 按字段筛选由服务端 requirePro 拦截，界面据此置灰并明示。

  /// 客户自定义字段定义列表（含已填客户数）；全档位可读。
  Future<Map<String, dynamic>> listCustomerFieldDefs() async =>
      _asMap(await _client.call('listCustomerFieldDefs'));

  /// 新建/修改字段定义（管理员，专业版）。type: text/select/number。
  Future<Map<String, dynamic>> saveCustomerFieldDef({
    int? id,
    required String name,
    required String type,
    List<String> options = const [],
    bool enabled = true,
    int sortOrder = 0,
  }) async => _asMap(
    await _client.call(
      'saveCustomerFieldDef',
      _args({
        'id': id,
        'name': name,
        'type': type,
        'options': options,
        'enabled': enabled,
        'sortOrder': sortOrder,
      }),
    ),
  );

  /// 删除字段定义及其全部填写值（管理员，专业版，不可恢复）。
  Future<Map<String, dynamic>> deleteCustomerFieldDef(int id) async =>
      _asMap(await _client.call('deleteCustomerFieldDef', {'id': id}));

  /// 某客户的字段定义与填写值；conversationId 或 customerKey 定位。
  Future<Map<String, dynamic>> getCustomerFieldValues({
    int? conversationId,
    String customerKey = '',
  }) async => _asMap(
    await _client.call(
      'getCustomerFieldValues',
      _args({'conversationId': conversationId, 'customerKey': customerKey}),
    ),
  );

  /// 保存某客户字段值（专业版）；空值清空该字段。
  Future<Map<String, dynamic>> setCustomerFieldValues({
    int? conversationId,
    String customerKey = '',
    required List<Map<String, dynamic>> values,
  }) async => _asMap(
    await _client.call(
      'setCustomerFieldValues',
      _args({
        'conversationId': conversationId,
        'customerKey': customerKey,
        'values': values,
      }),
    ),
  );

  /// 客户管理列表（聚合会话）；fieldId>0 按字段筛选（专业版）。
  Future<Map<String, dynamic>> listCustomers({
    String search = '',
    int fieldId = 0,
    String fieldValue = '',
    int organizationId = 0,
    int limit = 100,
  }) async => _asMap(
    await _client.call('listCustomers', {
      'search': search,
      'fieldId': fieldId,
      'fieldValue': fieldValue,
      'organizationId': organizationId,
      'limit': limit,
    }),
  );

  /// 客户详情画像：汇总 + 历史会话 + 关联工单。
  Future<Map<String, dynamic>> getCustomerProfile(String customerKey) async =>
      _asMap(
        await _client.call('getCustomerProfile', {'customerKey': customerKey}),
      );

  /// 当前工作时间状态（是否启用/现在是否工作时间/提示语）。
  Future<Map<String, dynamic>> getWorkHoursStatus() async =>
      _asMap(await _client.call('getWorkHoursStatus'));

  /// 坐席上下线记录与今日在线时长（管理员）。
  Future<Map<String, dynamic>> listPresenceEvents({
    String agentName = '',
    int limit = 100,
  }) async => _asMap(
    await _client.call('listPresenceEvents', {
      'agentName': agentName,
      'limit': limit,
    }),
  );

  /// 会话批量操作：action=close/addTags；逐条成功/失败不回滚，
  /// 普通客服只能操作自己接待的会话（服务端判定）。ids 上限 50。
  Future<Map<String, dynamic>> batchUpdateConversations({
    required List<int> ids,
    required String action,
    String tags = '',
  }) async => _asMap(
    await _client.call('batchUpdateConversations', {
      'ids': ids,
      'action': action,
      'tags': tags,
    }),
  );

  // ==================== 团队协作与工作台补齐（14 个） ====================
  // 同事私聊（v4.9.7）/ 交接班记录（v4.6.9）/ 会话消息置顶
  // （v4.8.6）/ 定时发送及改期（v4.4.1、v4.9.6）/ 结单小结
  // （v4.7.3）。均返回服务端原始 Map，字段口径见各方法注释；
  // 老服务端无对应动作时抛 ApiException「未知接口」，调用方按
  // 版本门控降级隐藏/提示，不要假装成功。

  /// 同事私聊会话清单：全部启用同事（可发起新私聊）与有历史
  /// 记录的停用/已移除同事合并，带未读数与最近一条，totalUnread
  /// 为本人未读总数。私聊只有参与双方可见，清单只认本人参与的，
  /// 管理员也不能偷看他人私聊，访客无入口。
  Future<Map<String, dynamic>> listStaffThreads() async =>
      _asMap(await _client.call('listStaffThreads'));

  /// 与某位同事的私聊记录（最新 100 条正序，超限 truncated 明示）。
  /// 只有参与双方可见，管理员也不能偷看他人私聊；打开即把对方
  /// 发来的未读标已读（markedRead 为本次标记数）并清站内提醒。
  /// 停用/已移除同事的历史记录可看，但不可再新发。
  Future<Map<String, dynamic>> listStaffMessages({
    required String peerName,
  }) async => _asMap(
    await _client.call('listStaffMessages', _args({'peerName': peerName})),
  );

  /// 给同事发一条私聊消息（正文上限 2000 字）。收件人须是启用
  /// 成员，停用/已移除/不存在/给自己发均被服务端拒绝；只有参与
  /// 双方可见，管理员也不能偷看。命中敏感词且未确认时返回
  /// needConfirm=true + hits 且本次不发送，调用方二次确认后带
  /// confirmSensitive=true 再调一次（打码模式则打码后发送）；
  /// 敏感号码落库前自动打码。收件人另收站内通知提醒（不带正文）。
  Future<Map<String, dynamic>> sendStaffMessage({
    required String recipientName,
    required String body,
    bool confirmSensitive = false,
  }) async => _asMap(
    await _client.call(
      'sendStaffMessage',
      _args({
        'recipientName': recipientName,
        'body': body,
        'confirmSensitive': confirmSensitive,
      }),
    ),
  );

  /// 交接班记录清单：未到期在前、重要在前、最新在前，每条带
  /// 发布人/有效期/已确认名单/我是否已确认，unackedCount 为我
  /// 未确认的未到期条数（自己发布的除外）。可按 search 关键词
  /// （标题/正文/发布人）与 onlyUnacked 只看我未确认筛选，
  /// total 为筛选口径，truncated 明示 200 条窗口截断。访客无入口。
  Future<Map<String, dynamic>> listShiftHandovers({
    String search = '',
    bool onlyUnacked = false,
  }) async => _asMap(
    await _client.call(
      'listShiftHandovers',
      _args({'search': search, 'onlyUnacked': onlyUnacked}),
    ),
  );

  /// 发布或编辑交接班记录（id 缺省=发布）。全员可发布（标题/
  /// 正文/普通或重要/有效期 1–30 天默认 7 天），发布即站内通知
  /// 全部启用同事（只带标题不带正文）；编辑仅发布人或管理员，
  /// 改标题/正文重置全部确认回执并重新通知（acksReset 为重置数），
  /// 只改重要程度/有效期不重置。未到期记录全队上限 200 条、
  /// 本人上限 20 条。返回记录 id。
  Future<Map<String, dynamic>> saveShiftHandover({
    int? id,
    required String title,
    required String body,
    String priority = '普通',
    int validDays = 7,
  }) async => _asMap(
    await _client.call(
      'saveShiftHandover',
      _args({
        'id': id,
        'title': title,
        'body': body,
        'priority': priority,
        'validDays': validDays,
      }),
    ),
  );

  /// 确认已阅一条交接班记录，留回执并通知发布人。发布人不能
  /// 确认自己的记录；已到期记录只作历史不可再确认；重复确认
  /// 幂等（alreadyAcked=true，不重复通知）。
  Future<Map<String, dynamic>> ackShiftHandover({required int id}) async =>
      _asMap(await _client.call('ackShiftHandover', _args({'id': id})));

  /// 删除交接班记录（连带删确认回执）。仅发布人或管理员可删。
  Future<Map<String, dynamic>> deleteShiftHandover({required int id}) async =>
      _asMap(await _client.call('deleteShiftHandover', _args({'id': id})));

  /// 置顶/取消置顶一条会话消息。权限与标签/备注同口径：管理员/
  /// 接待客服/无人接待公共池可操作，非接待客服不能改他人会话
  /// 置顶；访客只看置顶内容、不能置顶（且不见置顶人）。系统/
  /// 未送达/已撤回消息不可置顶，单会话上限 5 条，重复置顶/取消
  /// 幂等（changed 明示本次是否真改动）；已合并会话请在保留
  /// 会话置顶。返回含 pinnedMessageCount。
  Future<Map<String, dynamic>> setMessagePinned({
    required int conversationId,
    required int messageId,
    required bool pinned,
  }) async => _asMap(
    await _client.call(
      'setMessagePinned',
      _args({
        'conversationId': conversationId,
        'messageId': messageId,
        'pinned': pinned,
      }),
    ),
  );

  /// 撤回一条已发送客服消息（发送后 5 分钟内）：原发送者/
  /// 当前接待人/管理员可撤，保全会话服务端拒绝。撤回后
  /// 正文清空只显示已撤回，派生副本同步撤下。
  Future<bool> recallMessage({
    required int conversationId,
    required int messageId,
  }) async => _ok(
    await _client.call(
      'recallMessage',
      _args({'conversationId': conversationId, 'messageId': messageId}),
    ),
  );

  /// 编辑自己发送的文本消息（5 分钟内）：敏感词命中未确认
  /// 回 needConfirm=true 不落库，确认坚持再带
  /// confirmSensitive=true 重发；管理员不能改他人原话。
  Future<Map<String, dynamic>> editMessage({
    required int conversationId,
    required int messageId,
    required String body,
    bool confirmSensitive = false,
  }) async => _asMap(
    await _client.call(
      'editMessage',
      _args({
        'conversationId': conversationId,
        'messageId': messageId,
        'body': body,
        'confirmSensitive': confirmSensitive,
      }),
    ),
  );

  /// 上报/停止正在输入（须为当前接待人，未接入不报）；
  /// 只存临时状态不传草稿内容，accepted=false 不打扰输入。
  Future<bool> setTyping({
    required int conversationId,
    bool typing = true,
  }) async {
    final data = _asMap(
      await _client.call(
        'setTyping',
        _args({'conversationId': conversationId, 'typing': typing}),
      ),
    );
    return data['accepted'] == true;
  }

  /// 上报已读回执推进己方已读水位（0=最新，只进不退）；
  /// 等待无接待人旁观不报，accepted=false 不报错。
  Future<bool> markConversationRead({
    required int conversationId,
    int upToMessageId = 0,
  }) async {
    final data = _asMap(
      await _client.call(
        'markConversationRead',
        _args({
          'conversationId': conversationId,
          'upToMessageId': upToMessageId,
        }),
      ),
    );
    return data['accepted'] == true;
  }

  /// 关注/取消关注会话（个人跟进标记，非接待人也可关注；
  /// 访客新消息站内通知关注者，演示会话不能关注）。
  Future<Map<String, dynamic>> setConversationFollow({
    required int conversationId,
    required bool following,
  }) async => _asMap(
    await _client.call(
      'setConversationFollow',
      _args({'conversationId': conversationId, 'following': following}),
    ),
  );

  /// 设置/取消本人免打扰：until 传未来 ISO 开启（最长
  /// 7 天）、null 关闭；只静音本人横幅提示音，不改在线
  /// 状态与自动分配，也不是真实推送。
  Future<String?> setDoNotDisturb({String? until}) async {
    final data = _asMap(
      await _client.call('setDoNotDisturb', _args({'until': until})),
    );
    return asNullableString(data['dndUntil']);
  }

  /// 把当前会话访客加入黑名单（days=0 长期；演示会话
  /// 服务端拒绝；按会员标识/联系方式/访客名拦截）。
  Future<Map<String, dynamic>> blockVisitor({
    required int conversationId,
    String reason = '',
    int days = 0,
  }) async => _asMap(
    await _client.call(
      'blockVisitor',
      _args({'conversationId': conversationId, 'reason': reason, 'days': days}),
    ),
  );

  /// 解除一条黑名单记录（仅管理员，同组连带解除；
  /// remainingSameName>0 明示可能仍被拦截）。
  Future<Map<String, dynamic>> unblockVisitor({required int id}) async =>
      _asMap(await _client.call('unblockVisitor', _args({'id': id})));

  /// 访客黑名单清单（仅管理员，含 total/grandTotal/
  /// truncated 窗口口径）。
  Future<Map<String, dynamic>> listBlocklist({
    String search = '',
    int? limit,
  }) async => _asMap(
    await _client.call(
      'listBlocklist',
      _args({'search': search, 'limit': limit}),
    ),
  );

  /// 给会话加内部备注（仅客服可见，@客服姓名发站内
  /// 通知；演示会话 @同事不发真实通知）。
  Future<Map<String, dynamic>> addInternalNote({
    required int conversationId,
    required String body,
  }) async => _asMap(
    await _client.call(
      'addInternalNote',
      _args({'conversationId': conversationId, 'body': body}),
    ),
  );

  /// 会话内部备注清单（仅客服可见，最新 200 条，
  /// total/truncated 明示超限）。
  Future<Map<String, dynamic>> listInternalNotes({
    required int conversationId,
  }) async => _asMap(
    await _client.call(
      'listInternalNotes',
      _args({'conversationId': conversationId}),
    ),
  );

  /// 删除内部备注（作者本人或管理员，同步撤下 @提及
  /// 派生通知，返回撤下通知数）。
  Future<int> deleteInternalNote({required int id}) async {
    final data = _asMap(
      await _client.call('deleteInternalNote', _args({'id': id})),
    );
    return asInt(data['removedNotifications']);
  }

  /// 定时发送一条文本回复（sendAt 为 ISO 8601 时刻字符串）。
  /// 只有当前接待客服可约，演示/已结束/已合并会话与待接手转接
  /// 指定他人的会话拒绝；时刻须在 30 秒后至 7 天内，单会话本人
  /// 待发上限 20 条、全会话 50 条。命中敏感词且未确认时返回
  /// needConfirm=true + hits 且不保存，二次确认后带
  /// confirmSensitive=true 再调（打码模式到期打码发出）；敏感
  /// 号码落库前自动打码。到期由工作台/会话详情轮询懒扫描投递，
  /// 发不出时标 failed 写明原因并通知作者，不静默丢弃。
  Future<Map<String, dynamic>> scheduleMessage({
    required int conversationId,
    required String body,
    required String sendAt,
    bool confirmSensitive = false,
  }) async => _asMap(
    await _client.call(
      'scheduleMessage',
      _args({
        'conversationId': conversationId,
        'body': body,
        'sendAt': sendAt,
        'confirmSensitive': confirmSensitive,
      }),
    ),
  );

  /// 列出本会话定时消息（读取前先投递本会话已到期消息）。
  /// 普通客服只看自己约的，管理员看全部；待发在前按发送时间
  /// 升序，其后已发送/已取消/未发出按更新时间倒序，最多 100 条
  /// 并以 total/truncated 明示。访客无入口、待发内容不下发访客。
  Future<Map<String, dynamic>> listScheduledMessages({
    required int conversationId,
  }) async => _asMap(
    await _client.call(
      'listScheduledMessages',
      _args({'conversationId': conversationId}),
    ),
  );

  /// 取消一条待发送的定时消息。只认作者本人或管理员（管理员
  /// 只能取消、不能代改内容）；已发送/已取消/未发出的明确拒绝，
  /// 不假报成功。
  Future<Map<String, dynamic>> cancelScheduledMessage({
    required int id,
    required int conversationId,
  }) async => _asMap(
    await _client.call(
      'cancelScheduledMessage',
      _args({'id': id, 'conversationId': conversationId}),
    ),
  );

  /// 改期编辑一条定时消息，或把未发出（failed）的重新约。
  /// 只认作者本人，管理员只能取消不能代改（消息以作者名义发出，
  /// 防冒名发话），他人客服与访客无入口；会话须仍由作者接待中
  /// （演示/已结束/已合并/他人接待拒绝，先恢复接待再改）。待发
  /// 可改内容与时刻，未发出改后清失败原因重新待发，已发送/
  /// 已取消明确拒绝。时刻仍须 30 秒后至 7 天内；命中敏感词且
  /// 未确认时返回 needConfirm=true + hits 且不保存，二次确认后
  /// 带 confirmSensitive=true 再调；同内容同时刻重复提交
  /// changed=false 幂等。
  Future<Map<String, dynamic>> updateScheduledMessage({
    required int id,
    required int conversationId,
    required String body,
    required String sendAt,
    bool confirmSensitive = false,
  }) async => _asMap(
    await _client.call(
      'updateScheduledMessage',
      _args({
        'id': id,
        'conversationId': conversationId,
        'body': body,
        'sendAt': sendAt,
        'confirmSensitive': confirmSensitive,
      }),
    ),
  );

  /// 填写/修改/清空已结束会话的结单小结。仅已结束、非演示、
  /// 未合并会话可填，权限为管理员/接待客服/无接待人公共池，
  /// 访客无入口、小结不下发访客。category 认设置「结单小结
  /// 分类」清单（归一匹配、存清单原文），outcome 认固定枚举：
  /// 已解决/部分解决/未解决转工单/客户无响应/无效咨询。两项须
  /// 一起填或都空（都空=清空小结），只填一项拒绝；同值重复提交
  /// 幂等（unchanged=true，不改填写人与时刻）。会话重新开启时
  /// 小结由服务端清空。
  Future<Map<String, dynamic>> setConversationWrapup({
    required int conversationId,
    String category = '',
    String outcome = '',
  }) async => _asMap(
    await _client.call(
      'setConversationWrapup',
      _args({
        'conversationId': conversationId,
        'category': category,
        'outcome': outcome,
      }),
    ),
  );

  /// 结单小结统计：range 为 7d（近 7 天）/30d（近 30 天）/all
  /// （全部），按会话创建时间归期；管理员看团队、普通客服只看
  /// 自己接待。返回已结束/已填/未填数、填写覆盖率、解决率
  /// （已解决÷已填小结，无样本为 null 不写 0）、分类与结果分布。
  /// 演示/已合并会话不计；分类移出设置清单后历史小结仍按原值
  /// 统计。时区服务端默认 Asia/Shanghai，本封装不传 timeZone。
  Future<WrapupStats> getWrapupStats({String range = '7d'}) async =>
      WrapupStats.fromJson(
        _asMap(await _client.call('getWrapupStats', _args({'range': range}))),
      );

  // ==================== 管理类补齐（客户端 v0.10.0） ====================
  // 质检申诉复议（服务端 v4.6.6）/ 客服请假与代班（v4.6.7）/
  // 每日运营简报订阅（v4.7.2）/ 客服月度绩效目标（v4.7.4）/
  // 成员邀请链接（v4.9.3）。动作名与权限逐项核对服务端
  // actions.ts，不凭标题猜接口。

  /// 本人质检记录：只看自己接待的（管理员同样只看自己），
  /// 带申诉状态与可否申诉/截止。专业版 AI 质检口径，
  /// 标准版服务端拦截，错误文案原样上抛。
  Future<MyQualityReviewsResult> listMyQualityReviews() async =>
      MyQualityReviewsResult.fromJson(
        _asMap(await _client.call('listMyQualityReviews')),
      );

  /// 被评分客服申诉已复核质检分：复核定稿后 7 天内、每条
  /// 只申诉一次、理由必填（1–500 字，服务端校验）。
  Future<Map<String, dynamic>> appealQuality({
    required int conversationId,
    required String reason,
  }) async => _asMap(
    await _client.call(
      'appealQuality',
      _args({'conversationId': conversationId, 'reason': reason}),
    ),
  );

  /// 管理员裁定质检申诉：decision=uphold 维持原判 /
  /// adjust 改判（须填新最终分 1–5 且与当前分不同，
  /// 可同时修正是否解决），评语必填；裁定人不能是申诉人。
  Future<Map<String, dynamic>> adjudicateQualityAppeal({
    required int conversationId,
    required String decision,
    int? finalScore,
    bool? finalResolved,
    required String comment,
  }) async => _asMap(
    await _client.call(
      'adjudicateQualityAppeal',
      _args({
        'conversationId': conversationId,
        'decision': decision,
        'finalScore': finalScore,
        'finalResolved': finalResolved,
        'comment': comment,
      }),
    ),
  );

  /// 请假与代班清单：管理员看全员；普通客服看团队生效中/
  /// 即将开始与本人全部记录。理由只对本人与管理员下发。
  Future<AgentLeavesResult> listAgentLeaves() async =>
      AgentLeavesResult.fromJson(_asMap(await _client.call('listAgentLeaves')));

  /// 登记请假：本人登记自己的（agentName 留空），管理员可
  /// 代登记全员。startsAt/endsAt 为 ISO 8601 时刻；
  /// delegateName 代班人、reason 理由均可选。时段重叠、
  /// 代班人同时段请假等由服务端拒绝并明示。
  Future<Map<String, dynamic>> saveAgentLeave({
    String agentName = '',
    required String startsAt,
    required String endsAt,
    String delegateName = '',
    String reason = '',
  }) async => _asMap(
    await _client.call(
      'saveAgentLeave',
      _args({
        'agentName': agentName,
        'startsAt': startsAt,
        'endsAt': endsAt,
        'delegateName': delegateName,
        'reason': reason,
      }),
    ),
  );

  /// 取消请假登记：本人或管理员，未结束才可取消，
  /// 重复取消幂等（alreadyCancelled=true）。
  Future<Map<String, dynamic>> cancelAgentLeave({required int id}) async =>
      _asMap(await _client.call('cancelAgentLeave', _args({'id': id})));

  /// 读取本人每日运营简报订阅（未订阅回默认关闭 09:00）。
  Future<ReportDigestSubscription> getReportDigestSubscription() async =>
      ReportDigestSubscription.fromJson(
        _asMap(await _client.call('getReportDigestSubscription')),
      );

  /// 保存本人简报订阅：sendTime 为 HH:MM（认工作时间时区）。
  /// 简报是站内通知，不发邮件/短信。
  Future<ReportDigestSubscription> saveReportDigestSubscription({
    required bool enabled,
    String sendTime = '09:00',
  }) async {
    final data = _asMap(
      await _client.call(
        'saveReportDigestSubscription',
        _args({'enabled': enabled, 'sendTime': sendTime}),
      ),
    );
    // 保存响应不含 lastDigest 字段，合并默认值解析。
    return ReportDigestSubscription.fromJson(data);
  }

  /// 预览本人今日简报内容（只读，不发送、不标记已生成）。
  Future<ReportDigestPreview> previewReportDigest() async =>
      ReportDigestPreview.fromJson(
        _asMap(await _client.call('previewReportDigest')),
      );

  /// 月度绩效目标与达成：month 为 YYYY-MM（留空=当月）；
  /// 管理员看全员、普通客服只看自己一行。
  Future<AgentGoalsResult> listAgentGoals({String month = ''}) async =>
      AgentGoalsResult.fromJson(
        _asMap(
          await _client.call(
            'listAgentGoals',
            _args({'month': month, 'timeZone': 'Asia/Shanghai'}),
          ),
        ),
      );

  /// 设定/修改月度绩效目标（仅管理员）：四项至少设一项，
  /// 留空（null）项不设目标——显式传 null 覆盖旧值，
  /// 故不走 _args 的去 null 逻辑。
  Future<Map<String, dynamic>> saveAgentGoal({
    required String agentName,
    required String month,
    int? targetConversations,
    double? targetSatisfaction,
    int? targetFirstResponseSeconds,
    double? targetSlaRate,
  }) async => _asMap(
    await _client.call('saveAgentGoal', {
      'agentName': agentName,
      'month': month,
      'timeZone': 'Asia/Shanghai',
      'targetConversations': targetConversations,
      'targetSatisfaction': targetSatisfaction,
      'targetFirstResponseSeconds': targetFirstResponseSeconds,
      'targetSlaRate': targetSlaRate,
    }),
  );

  /// 删除月度绩效目标整行（仅管理员，按目标编号）。
  Future<bool> deleteAgentGoal({required int id}) async =>
      _ok(await _client.call('deleteAgentGoal', _args({'id': id})));

  /// 导出月度绩效目标 CSV（与清单同月同口径）。
  Future<CsvExportResult> exportAgentGoalsCsv({String month = ''}) async =>
      CsvExportResult.fromJson(
        _asMap(
          await _client.call(
            'exportAgentGoalsCsv',
            _args({'month': month, 'timeZone': 'Asia/Shanghai'}),
          ),
        ),
      );

  /// 管理员生成成员邀请链接：预设登录账号（手机号或邮箱）/
  /// 姓名/角色与有效期（1/3/7 天）。令牌明文只在本响应
  /// 给一次，须复制链接私下转交，系统不自动发邮件/短信。
  Future<CreateMemberInviteResult> createMemberInvite({
    required String account,
    required String name,
    String role = 'agent',
    int expiresInDays = 3,
  }) async => CreateMemberInviteResult.fromJson(
    _asMap(
      await _client.call(
        'createMemberInvite',
        _args({
          'account': account,
          'name': name,
          'role': role,
          'expiresInDays': expiresInDays,
        }),
      ),
    ),
  );

  /// 成员邀请清单（仅管理员，不下发令牌）。
  Future<MemberInvitesResult> listMemberInvites() async =>
      MemberInvitesResult.fromJson(
        _asMap(await _client.call('listMemberInvites')),
      );

  /// 撤销成员邀请（仅管理员）：待接受立即作废，
  /// 已开通/已撤销/已过期重复撤销幂等明示。
  Future<Map<String, dynamic>> revokeMemberInvite({required int id}) async =>
      _asMap(await _client.call('revokeMemberInvite', _args({'id': id})));

  /// 邀请链接预览（凭令牌，只回脱敏账号；受邀人确认身份用）。
  Future<MemberInvitePreview> getMemberInvite({required String token}) async =>
      MemberInvitePreview.fromJson(
        _asMap(await _client.call('getMemberInvite', _args({'token': token}))),
      );

  /// 凭邀请链接开通成员账号并自动登录：账号/姓名/角色认
  /// 管理员预设，受邀人自设密码。返回同登录结果。
  /// 客户端登录页只输账号密码，本封装供邀请开通流程调用，
  /// 不改变日常登录方式。
  Future<LoginResult> acceptMemberInvite({
    required String token,
    required String password,
    required String confirmPassword,
    bool remember = true,
  }) async => LoginResult.fromJson(
    _asMap(
      await _client.call(
        'acceptMemberInvite',
        _args({
          'token': token,
          'password': password,
          'confirmPassword': confirmPassword,
          'remember': remember,
        }),
      ),
    ),
  );

  // ==================== 工单字段/未接来电/登录会话 ====================

  /// 列出工单自定义字段定义（v4.7.1）：全员可读、全档位
  /// 可用，含每个字段已填工单数；定义维护仅管理员。
  Future<List<TicketFieldDef>> listTicketFieldDefs() async {
    final data = await _client.call('listTicketFieldDefs');
    return _asMapList(
      data,
      'items',
    ).map((m) => TicketFieldDef.fromJson(m)).toList();
  }

  /// 管理员新建或修改工单自定义字段（v4.7.1）：文本/单选
  /// （须给选项）/数字，可设必填（客服手工建单必须填写）、
  /// 可停用；已有填写值不能改类型或删在用选项；名称不可
  /// 重复；最多 30 个。返回字段 id。
  Future<int> saveTicketFieldDef({
    int? id,
    required String name,
    required String type,
    List<String> options = const [],
    bool required = false,
    bool enabled = true,
    int sortOrder = 0,
  }) async {
    final data = await _client.call(
      'saveTicketFieldDef',
      _args({
        'id': id,
        'name': name,
        'type': type,
        'options': options,
        'required': required,
        'enabled': enabled,
        'sortOrder': sortOrder,
      }),
    );
    return asInt(_asMap(data)['id']);
  }

  /// 管理员删除工单自定义字段及其全部填写值（v4.7.1）：
  /// 删除不可恢复，停用可保留存量值。返回连带删除的
  /// 填写值条数。
  Future<int> deleteTicketFieldDef({required int id}) async {
    final data = _asMap(
      await _client.call('deleteTicketFieldDef', _args({'id': id})),
    );
    return asInt(data['deletedValues']);
  }

  /// 保存一张工单的自定义字段值（v4.7.1）：认工单负责人
  /// 权限（管理员/负责人/未认领），单选须命中选项、数字
  /// 须为数字、必填不可清空、停用不可新填，空值清空该
  /// 字段；演示/已合并工单服务端拒绝。返回最新填写值。
  Future<List<TicketFieldValue>> setTicketFieldValues({
    required int ticketId,
    required List<({int fieldId, String value})> values,
  }) async {
    final data = _asMap(
      await _client.call(
        'setTicketFieldValues',
        _args({
          'ticketId': ticketId,
          'values': values
              .map((v) => {'fieldId': v.fieldId, 'value': v.value})
              .toList(),
        }),
      ),
    );
    return asMapList(
      data['fieldValues'],
    ).map((m) => TicketFieldValue.fromJson(m)).toList();
  }

  /// 未接来电回拨待办清单（v4.8.5，全档位可用）：status
  /// pending 待回拨/done 已回拨/dismissed 无需回拨/all
  /// 全部，search 认访客名/联系方式/接待客服/处理人，
  /// 待回拨最早在前；联系方式只对管理员、接待快照本人与
  /// 会话当前接待人下发原文，其余脱敏。访客无入口。
  Future<MissedCallCallbacksResult> listMissedCallCallbacks({
    String status = 'pending',
    String search = '',
    int limit = 100,
  }) async => MissedCallCallbacksResult.fromJson(
    _asMap(
      await _client.call(
        'listMissedCallCallbacks',
        _args({'status': status, 'search': search, 'limit': limit}),
      ),
    ),
  );

  /// 处理未接来电回拨待办（v4.8.5）：outcome done 已回拨/
  /// dismissed 无需回拨，note 选填（敏感号码服务端自动
  /// 打码）；权限为管理员、接待快照本人、会话当前接待人，
  /// 或无人指派时任一客服认领，他人指派不能代处理。
  /// 系统不自动拨号、不发短信，回拨靠客服自己联系访客。
  Future<({bool ok, String status, String handledBy, bool changed})>
  handleMissedCallCallback({
    required int id,
    required String outcome,
    String note = '',
  }) async {
    final data = _asMap(
      await _client.call(
        'handleMissedCallCallback',
        _args({'id': id, 'outcome': outcome, 'note': note}),
      ),
    );
    return (
      ok: asBool(data['ok']),
      status: asString(data['status']),
      handledBy: asString(data['handledBy']),
      changed: asBool(data['changed']),
    );
  }

  /// 我的登录会话清单（v4.9.2，全档位可用）：只列本人
  /// 未过期会话（设备/IP/登录与最近活跃/到期时刻，当前
  /// 设备标记），管理员与同事也看不到他人登录设备；
  /// 会话标识只下发哈希前缀、不能当令牌用。
  Future<List<MySession>> listMySessions() async {
    final data = await _client.call('listMySessions');
    return _asMapList(data, 'items').map((m) => MySession.fromJson(m)).toList();
  }

  /// 下线我的某个登录会话（v4.9.2）：陌生设备精准下线，
  /// 不必改密码全踢；当前会话不可自踢（请用退出登录），
  /// 目标不存在/已失效/属他人服务端明示拒绝。对方若已
  /// 记住密码仍可重新登录，怀疑泄露请同时改密码。
  Future<String> revokeMySession({required String sessionId}) async {
    final data = _asMap(
      await _client.call('revokeMySession', _args({'sessionId': sessionId})),
    );
    return asString(data['message']);
  }

  /// 下线我的其他全部登录会话（v4.9.2）：只保留当前
  /// 设备；无其他会话时服务端明示 0 个。返回下线个数
  /// 与说明文案。
  Future<({int revoked, String message})> revokeOtherSessions() async {
    final data = _asMap(await _client.call('revokeOtherSessions'));
    return (
      revoked: asInt(data['revoked']),
      message: asString(data['message']),
    );
  }

  // ==================== 管理/合规台账（v0.13.0） ====================

  /// 访客隐私同意台账（v4.8.7，仅管理员）：搜索认访客名/
  /// 联系方式/版本/渠道，联系方式脱敏、说明快照随行；
  /// 普通客服与访客无入口。访客勾选写入口在访客窗，
  /// 客服客户端不封装。
  Future<VisitorConsentListResult> listVisitorConsents({
    String search = '',
    int limit = 100,
  }) async {
    final data = await _client.call(
      'listVisitorConsents',
      _args({'search': search, 'limit': limit}),
    );
    return VisitorConsentListResult.fromJson(_asMap(data));
  }

  /// 导出隐私同意台账 CSV（v4.8.7，仅管理员，上限 5000
  /// 条、超出 truncated 明示）。
  Future<LedgerCsvExport> exportVisitorConsentsCsv({String search = ''}) async {
    final data = await _client.call(
      'exportVisitorConsentsCsv',
      _args({'search': search}),
    );
    return LedgerCsvExport.fromJson(_asMap(data));
  }

  /// 开放 API 密钥清单（v4.5.2/v4.8.8，仅管理员）：只回
  /// 名称/前缀/范围/状态与台账聚合，明文哈希永不回读。
  /// 本轮只读用于审计筛选，创建/吊销不在本页封装。
  Future<List<ApiKeyInfo>> listApiKeys() async {
    final data = await _client.call('listApiKeys');
    return _asMapList(
      data,
      'items',
    ).map((m) => ApiKeyInfo.fromJson(m)).toList();
  }

  /// 创建开放 API 密钥（v4.5.2，仅管理员）：只读范围
  /// tickets:read/conversations:read/stats:read 至少一项，
  /// expiresInDays 0=长期；明文只在本次响应出现一次，
  /// 调用方必须当场展示复制、关闭即丢弃，绝不落盘/日志。
  Future<({String apiKey, ApiKeyInfo key})> createApiKey({
    required String name,
    required List<String> scopes,
    int expiresInDays = 0,
  }) async {
    final data = _asMap(
      await _client.call(
        'createApiKey',
        _args({'name': name, 'scopes': scopes, 'expiresInDays': expiresInDays}),
      ),
    );
    return (
      apiKey: asString(data['apiKey']),
      key: ApiKeyInfo.fromJson(_asMap(data['key'])),
    );
  }

  /// 吊销开放 API 密钥（v4.5.2，仅管理员）：吊销后外部
  /// 系统立即不能再调用；重复吊销 alreadyRevoked=true。
  Future<({bool alreadyRevoked, ApiKeyInfo key})> revokeApiKey(int id) async {
    final data = _asMap(await _client.call('revokeApiKey', _args({'id': id})));
    return (
      alreadyRevoked: data['alreadyRevoked'] == true,
      key: ApiKeyInfo.fromJson(_asMap(data['key'])),
    );
  }

  /// 开放 API 调用审计台账（v4.8.8，仅管理员）：outcome
  /// 认 all/denied/九类具体结果，汇总认密钥+搜索不认
  /// 结果筛选；保留 180 天/上限 20000 条，不冒充全历史。
  Future<ApiKeyUsageResult> listApiKeyUsage({
    int? apiKeyId,
    String outcome = 'all',
    String search = '',
    int limit = 100,
    int offset = 0,
  }) async {
    final data = await _client.call(
      'listApiKeyUsage',
      _args({
        'apiKeyId': apiKeyId,
        'outcome': outcome,
        'search': search,
        'limit': limit,
        'offset': offset,
      }),
    );
    return ApiKeyUsageResult.fromJson(_asMap(data));
  }

  /// 导出开放 API 调用审计台账 CSV（v4.8.8，仅管理员，
  /// 与清单同筛选，上限 5000 条）。
  Future<LedgerCsvExport> exportApiKeyUsageCsv({
    int? apiKeyId,
    String outcome = 'all',
    String search = '',
  }) async {
    final data = await _client.call(
      'exportApiKeyUsageCsv',
      _args({'apiKeyId': apiKeyId, 'outcome': outcome, 'search': search}),
    );
    return LedgerCsvExport.fromJson(_asMap(data));
  }

  /// 设置数据保全锁定（v4.8.9，仅管理员）：原因必填
  /// （敏感号码服务端打码），重复设置更新原因不重置
  /// 保全时刻；演示/已合并会话服务端拒绝。
  Future<({bool changed, ConversationLegalHold legalHold})> setLegalHold({
    required int conversationId,
    required String reason,
  }) async {
    final data = _asMap(
      await _client.call(
        'setLegalHold',
        _args({'conversationId': conversationId, 'reason': reason}),
      ),
    );
    return (
      changed: asBool(data['changed']),
      legalHold:
          ConversationLegalHold.fromJson(data['legalHold']) ??
          const ConversationLegalHold(),
    );
  }

  /// 解除数据保全锁定（v4.8.9，仅管理员）：解除说明
  /// 选填，未保全重复解除幂等 changed=false。
  Future<bool> releaseLegalHold({
    required int conversationId,
    String releaseReason = '',
  }) async {
    final data = _asMap(
      await _client.call(
        'releaseLegalHold',
        _args({
          'conversationId': conversationId,
          'releaseReason': releaseReason,
        }),
      ),
    );
    return asBool(data['changed']);
  }

  /// 数据保全台账（v4.8.9，仅管理员）：status 认
  /// active/released/all，保全中按保全时刻升序。
  Future<LegalHoldListResult> listLegalHolds({
    String status = 'active',
    String search = '',
    int limit = 100,
  }) async {
    final data = await _client.call(
      'listLegalHolds',
      _args({'status': status, 'search': search, 'limit': limit}),
    );
    return LegalHoldListResult.fromJson(_asMap(data));
  }

  /// 导出数据保全台账 CSV（v4.8.9，仅管理员）。
  Future<LedgerCsvExport> exportLegalHoldsCsv({
    String status = 'active',
    String search = '',
  }) async {
    final data = await _client.call(
      'exportLegalHoldsCsv',
      _args({'status': status, 'search': search}),
    );
    return LedgerCsvExport.fromJson(_asMap(data));
  }

  /// 个人数据副本导出台账（v4.9.0，仅管理员）：访客
  /// 本人导出留痕；exportMyData 是访客侧写入口，客服
  /// 客户端不封装、管理员不能代导。
  Future<VisitorDataExportListResult> listVisitorDataExports({
    String search = '',
    int limit = 100,
  }) async {
    final data = await _client.call(
      'listVisitorDataExports',
      _args({'search': search, 'limit': limit}),
    );
    return VisitorDataExportListResult.fromJson(_asMap(data));
  }

  /// 导出个人数据副本导出台账 CSV（v4.9.0，仅管理员）。
  Future<LedgerCsvExport> exportVisitorDataExportsCsv({
    String search = '',
  }) async {
    final data = await _client.call(
      'exportVisitorDataExportsCsv',
      _args({'search': search}),
    );
    return LedgerCsvExport.fromJson(_asMap(data));
  }

  /// 事件通知通道与最近 20 条投递（v4.5.8/v4.9.8，
  /// 仅管理员）：地址只回脱敏主机名，投递带尝试次数/
  /// 重试状态/下次重试，汇总待重试与次数用尽。
  Future<EventWebhookListResult> listEventWebhooks() async {
    final data = await _client.call('listEventWebhooks');
    return EventWebhookListResult.fromJson(_asMap(data));
  }

  /// 新建/修改事件通知通道（v4.5.8，仅管理员）：地址
  /// 只收公网 https、加密落库不回读，编辑地址/密钥
  /// 留空保留原值，clearSecret 清除签名密钥；企业微信
  /// 无签名机制靠地址保密。重试认当前通道配置，修好
  /// 地址后旧失败条按新地址重发。
  Future<EventWebhookChannel> saveEventWebhook({
    int? id,
    required String name,
    required String platform,
    String url = '',
    String secret = '',
    bool clearSecret = false,
    required List<String> events,
    bool enabled = true,
  }) async {
    final data = _asMap(
      await _client.call(
        'saveEventWebhook',
        _args({
          'id': id,
          'name': name,
          'platform': platform,
          'url': url,
          'secret': secret,
          'clearSecret': clearSecret,
          'events': events,
          'enabled': enabled,
        }),
      ),
    );
    return EventWebhookChannel.fromJson(
      data['item'] is Map
          ? Map<String, dynamic>.from(data['item'] as Map)
          : const {},
    );
  }

  /// 删除事件通知通道（v4.5.8，仅管理员）：投递记录
  /// 一并删除，返回删除的投递条数。
  Future<int> deleteEventWebhook({required int id}) async {
    final data = _asMap(
      await _client.call('deleteEventWebhook', _args({'id': id})),
    );
    return asInt(data['deletedDeliveries']);
  }

  /// 发送事件通知测试消息（v4.5.8，仅管理员）：真实
  /// 投递如实回成败，测试失败不存正文不自动重试。
  Future<({bool ok, int httpStatus, String message})> testEventWebhook({
    required int id,
  }) async {
    final data = _asMap(
      await _client.call('testEventWebhook', _args({'id': id})),
    );
    return (
      ok: asBool(data['ok']),
      httpStatus: asInt(data['httpStatus']),
      message: asString(data['message']),
    );
  }

  /// 手动立即重试失败投递（v4.9.8，仅管理员）：认当前
  /// 通道配置重发，标题带【重试】，至少一次送达可能
  /// 重复；已送达/已放弃/测试失败服务端明确拒绝。
  Future<
    ({
      bool ok,
      int httpStatus,
      String message,
      int attempts,
      bool exhausted,
      bool dropped,
      String? nextRetryAt,
    })
  >
  retryEventWebhookDelivery({required int id}) async {
    final data = _asMap(
      await _client.call('retryEventWebhookDelivery', _args({'id': id})),
    );
    return (
      ok: asBool(data['ok']),
      httpStatus: asInt(data['httpStatus']),
      message: asString(data['message']),
      attempts: asInt(data['attempts']),
      exhausted: asBool(data['exhausted']),
      dropped: asBool(data['dropped']),
      nextRetryAt: asNullableString(data['nextRetryAt']),
    );
  }

  /// 放弃失败投递重试（v4.9.8，仅管理员）：清保留
  /// 标题正文停止自动重试，失败原因留痕。
  Future<bool> discardEventWebhookRetry({required int id}) async {
    final data = await _client.call(
      'discardEventWebhookRetry',
      _args({'id': id}),
    );
    return _ok(data);
  }

  // ================= 管理员专属组（v0.16.0） =================
  // 审计日志/AI 额度/设置迁移包/知识版本与未匹配/FAQ
  // 候选：服务端仅管理员（getAiQuota 普通客服只回余额
  // 不回流水），界面普通客服不发请求。

  /// 操作审计日志（v4.3.3，仅管理员）：关键词+结果筛选，
  /// 最新在前最多 200 条并明示截断，不含正文/密钥/令牌。
  Future<AuditLogPage> listAuditLogs({
    String search = '',
    String outcome = 'all',
  }) async {
    final data = _asMap(
      await _client.call(
        'listAuditLogs',
        _args({'search': search, 'outcome': outcome}),
      ),
    );
    return AuditLogPage.fromJson(data);
  }

  /// 导出审计日志 CSV（仅管理员）：同筛选口径，
  /// 上限 5000 条截断明示，导出本身也进审计。
  Future<LedgerCsvExport> exportAuditLogsCsv({
    String search = '',
    String outcome = 'all',
  }) async {
    final data = _asMap(
      await _client.call(
        'exportAuditLogsCsv',
        _args({'search': search, 'outcome': outcome}),
      ),
    );
    return LedgerCsvExport.fromJson(data);
  }

  /// AI 额度余额与流水（管理员看最近 50 条流水，
  /// 可按备注/操作人/类型/功能/额度包/付款凭证号搜索；
  /// 凭证号只参与匹配不回读）。
  Future<AiQuotaView> getAiQuota({String search = ''}) async {
    final data = _asMap(
      await _client.call('getAiQuota', _args({'search': search})),
    );
    return AiQuotaView.fromJson(data);
  }

  /// 发放 AI 额度包（仅管理员，客户付款后人工确认入账，
  /// 在线支付未开通不假装自动到账）：pack99/pack299/
  /// pack699；paymentRef 防重复入账，clientRequestId
  /// 同一次发放重试幂等。
  Future<AiQuota> grantAiQuotaPack({
    required String packCode,
    String paymentRef = '',
    String note = '',
    String clientRequestId = '',
  }) async {
    final data = _asMap(
      await _client.call(
        'grantAiQuotaPack',
        _args({
          'packCode': packCode,
          'paymentRef': paymentRef,
          'note': note,
          'clientRequestId': clientRequestId,
        }),
      ),
    );
    return AiQuota.fromJson(_asMap(data['quota']));
  }

  /// 调整 AI 额度余额（仅管理员，须填原因记流水，
  /// 余额不能调成负数；clientRequestId 重试幂等）。
  Future<AiQuota> adjustAiQuota({
    required int delta,
    required String note,
    String clientRequestId = '',
  }) async {
    final data = _asMap(
      await _client.call(
        'adjustAiQuota',
        _args({
          'delta': delta,
          'note': note,
          'clientRequestId': clientRequestId,
        }),
      ),
    );
    return AiQuota.fromJson(_asMap(data['quota']));
  }

  /// 切换 AI 额度模式（仅管理员）：own_model 自备模型
  /// 不扣费只计量 / pack 按余额扣减（余额 0 时降级）。
  Future<AiQuota> setAiQuotaMode({required String mode}) async {
    final data = _asMap(
      await _client.call('setAiQuotaMode', _args({'mode': mode})),
    );
    return AiQuota.fromJson(_asMap(data['quota']));
  }

  /// 导出设置迁移包（v4.3.1，仅管理员）：运营配置 JSON，
  /// 密钥/授权/支付/坐席账号/渠道 ID 不进包，
  /// secretHints 点名提醒到目标系统重填。
  Future<SettingsBundleExport> exportSettingsBundle() async {
    final data = _asMap(await _client.call('exportSettingsBundle', _args({})));
    return SettingsBundleExport.fromJson(data);
  }

  /// 导入设置迁移包（仅管理员）：白名单字段整包生效或
  /// 整包拒绝，夹带非空密钥拒绝，目标已有密钥保留，
  /// 高影响开关以 warnings 明示。
  Future<SettingsBundleImport> importSettingsBundle({
    required String content,
  }) async {
    final data = _asMap(
      await _client.call('importSettingsBundle', _args({'content': content})),
    );
    return SettingsBundleImport.fromJson(data);
  }

  /// 知识条目版本历史（仅管理员）：改动/删除前快照
  /// 最新在前最多 50 条；条目已删除历史仍可查可恢复。
  Future<KnowledgeVersionPage> listKnowledgeVersions({
    required int knowledgeId,
  }) async {
    final data = _asMap(
      await _client.call(
        'listKnowledgeVersions',
        _args({'knowledgeId': knowledgeId}),
      ),
    );
    return KnowledgeVersionPage.fromJson(data);
  }

  /// 已删除但留有删除前快照的知识条目（仅管理员，
  /// 最新删除在前最多 50 条，演示模板删除不留档）。
  Future<KnowledgeVersionPage> listDeletedKnowledge() async {
    final data = _asMap(await _client.call('listDeletedKnowledge', _args({})));
    return KnowledgeVersionPage.fromJson(data);
  }

  /// 恢复知识条目历史版本（仅管理员）：条目还在时改回
  /// 快照（当前版自动留档可再撤销），已删除按原编号
  /// 重建；问法撞车拒绝指明条目，快照图片缺失明示。
  Future<({int id, bool recreated, bool imageDropped})>
  restoreKnowledgeVersion({
    required int knowledgeId,
    required int versionId,
  }) async {
    final data = _asMap(
      await _client.call(
        'restoreKnowledgeVersion',
        _args({'knowledgeId': knowledgeId, 'versionId': versionId}),
      ),
    );
    return (
      id: asInt(data['id']),
      recreated: asBool(data['recreated']),
      imageDropped: asBool(data['imageDropped']),
    );
  }

  /// AI 未匹配/低置信问题（仅管理员）：按待处理/已忽略/
  /// 已解决筛选，含次数与相关对话。
  Future<UnmatchedQuestionPage> listUnmatchedQuestions({
    String status = 'pending',
    String search = '',
  }) async {
    final data = _asMap(
      await _client.call(
        'listUnmatchedQuestions',
        _args({'status': status, 'search': search}),
      ),
    );
    return UnmatchedQuestionPage.fromJson(data);
  }

  /// 处理未匹配问题（仅管理员）：create 新建 FAQ /
  /// alias 加为已有条目别名问法 / ignore 忽略 /
  /// restore 找回待处理。
  Future<({bool ok, String status, int? knowledgeId, String message})>
  resolveUnmatchedQuestion({
    required int id,
    required String mode,
    String question = '',
    String answer = '',
    String category = '通用',
    int? knowledgeId,
    String locale = '',
  }) async {
    final data = _asMap(
      await _client.call(
        'resolveUnmatchedQuestion',
        _args({
          'id': id,
          'mode': mode,
          'question': question,
          'answer': answer,
          'category': category,
          'knowledgeId': knowledgeId,
          'locale': locale,
        }),
      ),
    );
    return (
      ok: asBool(data['ok']),
      status: asString(data['status']),
      knowledgeId: asNullableInt(data['knowledgeId']),
      message: asString(data['message']),
    );
  }

  /// 从近 N 天真实对话提炼 FAQ 候选（仅管理员）：
  /// 只生成待审核候选不直接入知识库，未配置大模型时
  /// 本地规则提炼并如实标注。
  Future<FaqExtractResult> extractFaqCandidates({int days = 30}) async {
    final data = _asMap(
      await _client.call('extractFaqCandidates', _args({'days': days})),
    );
    return FaqExtractResult.fromJson(data);
  }

  /// FAQ 候选清单（仅管理员）：待审核/已通过/已驳回，
  /// 含提炼来源标注与来源对话。
  Future<FaqCandidatePage> listFaqCandidates({
    String status = 'pending',
    String search = '',
  }) async {
    final data = _asMap(
      await _client.call(
        'listFaqCandidates',
        _args({'status': status, 'search': search}),
      ),
    );
    return FaqCandidatePage.fromJson(data);
  }

  /// 审核 FAQ 候选（仅管理员）：approve 可先改问题/
  /// 答案/分类/适用语言才加入知识库，reject 不再重复提炼。
  Future<({bool ok, String status, int? knowledgeId, String message})>
  reviewFaqCandidate({
    required int id,
    required String decision,
    String question = '',
    String answer = '',
    String category = '',
    String locale = '',
  }) async {
    final data = _asMap(
      await _client.call(
        'reviewFaqCandidate',
        _args({
          'id': id,
          'decision': decision,
          'question': question,
          'answer': answer,
          'category': category,
          'locale': locale,
        }),
      ),
    );
    return (
      ok: asBool(data['ok']),
      status: asString(data['status']),
      knowledgeId: asNullableInt(data['knowledgeId']),
      message: asString(data['message']),
    );
  }

  /// AI 知识自学状态（仅管理员，服务端 v4.9.9）：每日
  /// 自动提炼配置、最近 7 次运行记录、待审核候选数、
  /// 未匹配待处理数与大模型配置状态（未配置时明示
  /// 本地规则提炼非 AI 生成）。
  Future<AiLearningStatus> getAiLearningStatus() async {
    final data = _asMap(await _client.call('getAiLearningStatus', _args({})));
    return AiLearningStatus.fromJson(data);
  }

  /// 保存 AI 知识自学配置（仅管理员，服务端 v4.9.9）：
  /// 开关、每日时刻（HH:MM，工作时间时区）、回看天数
  /// 1–30；默认关闭，开启后到点由通知轮询懒扫描提炼
  /// 待审核候选，绝不自动发布。
  Future<({bool ok, bool enabled, String runTime, int days, String message})>
  saveAiLearningConfig({
    required bool enabled,
    required String runTime,
    required int days,
  }) async {
    final data = _asMap(
      await _client.call(
        'saveAiLearningConfig',
        _args({'enabled': enabled, 'runTime': runTime, 'days': days}),
      ),
    );
    return (
      ok: asBool(data['ok']),
      enabled: asBool(data['enabled']),
      runTime: asString(data['runTime']),
      days: asInt(data['days']),
      message: asString(data['message']),
    );
  }

  /// AI 判定依据审计链（客服登录可见，服务端 v4.9.10）：
  /// 本会话每次 AI 接待判定的结果、引用来源、命中知识
  /// 条目、置信强弱、匹配分、工具成败、模型状态与
  /// 转人工原因，最近 50 条截断明示；访客不可见，
  /// 不含访客原文与工具参数/结果。置信认检索重叠口径，
  /// 未配置大模型时明示本地降级/未调用，不冒充 AI 生成。
  Future<AiDecisionLogPage> listAiDecisionLogs({
    required int conversationId,
  }) async {
    final data = _asMap(
      await _client.call(
        'listAiDecisionLogs',
        _args({'conversationId': conversationId}),
      ),
    );
    return AiDecisionLogPage.fromJson(data);
  }

  /// AI 判定链时间线（客服登录可见，服务端 v4.9.15
  /// 候选，客户端 v0.31.0 候选）：本会话 AI 判定/
  /// 办事动作卡/引导流程运行/知识自学候选/动作卡
  /// 执行回收按时刻串成一条链，回 items 每条
  /// {key/kind decision|action_card|flow_run|
  /// learning_candidate|recovery/at/title/detail/
  /// sourceLabel/confidence/reason/status/refId}、
  /// total、truncated、limit、note（截断与口径照单
  /// 展示）。访客不可见由服务端拦截；旧服务端无此
  /// 接口报未知接口，界面如实提示不拖垮页面。
  Future<AiDecisionChain> getAiDecisionChain({
    required int conversationId,
  }) async {
    final data = _asMap(
      await _client.call(
        'getAiDecisionChain',
        _args({'conversationId': conversationId}),
      ),
    );
    return AiDecisionChain.fromJson(data);
  }

  /// AI 办事动作卡清单（客服登录可见，服务端 v4.9.13，
  /// v4.9.14 新增记客户信息 record_customer_info）：
  /// 默认只列待客服确认（status=pending），status=all
  /// 含已执行/已拒绝/只读已执行；访客与未登录服务端
  /// 拒绝。参数摘要已脱敏，记客户信息卡另下发
  /// customerInfoFields 脱敏字段与预计写入位置（真实
  /// 值永不下发），来源为本地规则识别（非 AI 生成），
  /// 写动作未确认不执行、记客户信息未确认不写入。
  /// 服务端 v4.9.15 候选起卡片可能新增
  /// recoveredCount/lastRecoveredAt（executing 超
  /// 10 分钟被回收回 pending 的次数与最近回收时刻），
  /// 旧服务端缺失按 0/null 兼容不展示回收提示。
  /// 服务端 v4.9.16 候选起新增查订单物流只读卡
  /// query_order_logistics（无新 action，访客经
  /// visitorSend 触发、客服经本清单 status=all 查看）：
  /// status 新增 failed，卡片新增 queryStatus
  /// （success/failure/not_configured/missing_param/
  /// rate_limited/duplicate）、toolKind（http/mcp/
  /// none）、toolName（MCP 为服务器名/工具名，已
  /// 脱敏）、queryKind、maskedOrderNo/
  /// maskedTrackingNo（脱敏，原文永不下发）、
  /// resultSummary（脱敏摘要，失败为空、原因在
  /// failureReason）；其它动作类型这些字段为空串，
  /// 旧服务端缺失按空串兼容。只读卡 confirm/reject
  /// 服务端明确报错，客户端不给按钮、不误调。
  Future<AiActionCardPage> listAiActionCards({
    required int conversationId,
    String status = 'pending',
  }) async {
    final data = _asMap(
      await _client.call(
        'listAiActionCards',
        _args({'conversationId': conversationId, 'status': status}),
      ),
    );
    return AiActionCardPage.fromJson(data);
  }

  /// 客服确认执行动作卡（服务端 v4.9.13，v4.9.14
  /// 记客户信息确认才写入客户资料；只读卡查工单
  /// 状态/查订单物流不可确认，服务端明确报错，
  /// 界面不给按钮）：建工单/打标签/
  /// 记客户信息复用现有校验；仅管理员/接待客服/无
  /// 接待人公共池可确认，非接待客服服务端拒绝；
  /// 已处理不可再处理，执行失败卡片回待确认并明示
  /// 原因（服务端错误原样抛出）。
  Future<({bool ok, AiActionCard card, String message})> confirmAiActionCard({
    required int id,
  }) async {
    final data = _asMap(
      await _client.call('confirmAiActionCard', _args({'id': id})),
    );
    return (
      ok: asBool(data['ok']),
      card: AiActionCard.fromJson(asMap(data['card'])),
      message: asString(data['message']),
    );
  }

  /// 客服拒绝动作卡（服务端 v4.9.13）：拒绝后不执行
  /// （记客户信息拒绝后不写入资料）；权限与重复处理
  /// 口径同确认，服务端错误原样抛出。
  Future<({bool ok, AiActionCard card, String message})> rejectAiActionCard({
    required int id,
  }) async {
    final data = _asMap(
      await _client.call('rejectAiActionCard', _args({'id': id})),
    );
    return (
      ok: asBool(data['ok']),
      card: AiActionCard.fromJson(asMap(data['card'])),
      message: asString(data['message']),
    );
  }

  // ==================== 导出导入组（v0.18.0） ====================

  /// 导出客户名单 CSV（仅管理员，按搜索/字段/组织筛选，
  /// 上限 5000 位截断明示）。
  Future<CsvExportResult> exportCustomersCsv({
    String search = '',
    int fieldId = 0,
    String fieldValue = '',
    int organizationId = 0,
  }) async {
    final data = _asMap(
      await _client.call(
        'exportCustomersCsv',
        _args({
          'search': search,
          'fieldId': fieldId,
          'fieldValue': fieldValue,
          'organizationId': organizationId,
        }),
      ),
    );
    return CsvExportResult.fromJson(data);
  }

  /// 整份导入客户 CSV 更新已有档案（仅管理员；只更新等级/
  /// 标签合并/字段值/组织归属，无对话客户不建假客户）。
  Future<
    ({
      int total,
      int updated,
      int unchanged,
      int notFound,
      int invalid,
      int fieldValuesSkipped,
    })
  >
  importCustomersCsv({required String csv}) async {
    final data = _asMap(
      await _client.call('importCustomersCsv', _args({'csv': csv})),
    );
    return (
      total: asInt(data['total']),
      updated: asInt(data['updated']),
      unchanged: asInt(data['unchanged']),
      notFound: asInt(data['notFound']),
      invalid: asInt(data['invalid']),
      fieldValuesSkipped: asInt(data['fieldValuesSkipped']),
    );
  }

  /// 导出知识库 CSV（仅管理员；图片不进 CSV，imageCount
  /// 为带图条数须另行迁移）。
  Future<CsvExportResult> exportKnowledgeCsv({bool includeDemo = false}) async {
    final data = _asMap(
      await _client.call(
        'exportKnowledgeCsv',
        _args({'includeDemo': includeDemo}),
      ),
    );
    return CsvExportResult.fromJson(data);
  }

  /// 整份导入知识库 CSV（仅管理员；mode=skip 重复跳过、
  /// overwrite 覆盖；记导入记录可整批撤销）。
  Future<
    ({
      int importId,
      int total,
      int imported,
      int skipped,
      int overwritten,
      int invalid,
    })
  >
  importKnowledgeCsv({
    required String csv,
    String fileName = '知识库 CSV 导入',
    String mode = 'skip',
  }) async {
    final data = _asMap(
      await _client.call(
        'importKnowledgeCsv',
        _args({'csv': csv, 'fileName': fileName, 'mode': mode}),
      ),
    );
    return (
      importId: asInt(data['importId']),
      total: asInt(data['total']),
      imported: asInt(data['imported']),
      skipped: asInt(data['skipped']),
      overwritten: asInt(data['overwritten']),
      invalid: asInt(data['invalid']),
    );
  }

  /// 整批撤销一次知识库导入（仅管理员；导入后被人工改过
  /// 或已删除的条目保留现状并计数）。
  Future<
    ({int importId, int removed, int restored, int keptEdited, int alreadyGone})
  >
  undoKnowledgeImport({required int importId}) async {
    final data = _asMap(
      await _client.call('undoKnowledgeImport', _args({'importId': importId})),
    );
    return (
      importId: asInt(data['importId']),
      removed: asInt(data['removed']),
      restored: asInt(data['restored']),
      keptEdited: asInt(data['keptEdited']),
      alreadyGone: asInt(data['alreadyGone']),
    );
  }

  /// 按条件导出对话 CSV（仅管理员；上限 5000 条截断明示）。
  Future<CsvExportResult> exportConversationsCsv({
    String? status,
    String channel = '',
    String tag = '',
    String assignee = '',
    String keyword = '',
    String keyField = '',
    String from = '',
    String to = '',
    bool includeDemo = false,
  }) async {
    final data = _asMap(
      await _client.call(
        'exportConversationsCsv',
        _args({
          'status': status,
          'channel': channel,
          'tag': tag,
          'assignee': assignee,
          'keyword': keyword,
          'keyField': keyField,
          'from': from,
          'to': to,
          'includeDemo': includeDemo,
        }),
      ),
    );
    return CsvExportResult.fromJson(data);
  }

  /// 导出单会话完整聊天记录 txt（客服登录；上限 5000 条
  /// 截断明示，演示会话不能导出）。
  Future<({String text, String filename, int count, int total, bool truncated})>
  exportConversationTranscript({required int id}) async {
    final data = _asMap(
      await _client.call('exportConversationTranscript', _args({'id': id})),
    );
    return (
      text: asString(data['text']),
      filename: asString(data['filename']),
      count: asInt(data['count']),
      total: asInt(data['total']),
      truncated: asBool(data['truncated']),
    );
  }

  /// 导出可见快捷话术 CSV（scope=all/team/personal，
  /// 个人只导本人；上限 2000 条截断明示）。
  Future<CsvExportResult> exportPhrases({String scope = 'all'}) async {
    final data = _asMap(
      await _client.call('exportPhrases', _args({'scope': scope})),
    );
    return CsvExportResult.fromJson(data);
  }

  /// 批量导入快捷话术（单批最多 200 条，调用方分批；
  /// 团队话术仅管理员，个人归本人；相同自动跳过）。
  Future<({int added, int skipped})> importPhrases({
    required String scope,
    required List<Map<String, String>> items,
  }) async {
    final data = _asMap(
      await _client.call(
        'importPhrases',
        _args({'scope': scope, 'items': items}),
      ),
    );
    return (added: asInt(data['added']), skipped: asInt(data['skipped']));
  }

  /// 按筛选导出工单 CSV（仅管理员；上限 5000 张截断明示）。
  Future<CsvExportResult> exportTicketsCsv({
    String? status,
    String search = '',
    bool includeDemo = false,
  }) async {
    final data = _asMap(
      await _client.call(
        'exportTicketsCsv',
        _args({'status': status, 'search': search, 'includeDemo': includeDemo}),
      ),
    );
    return CsvExportResult.fromJson(data);
  }

  /// 整份导入工单 CSV（仅管理员；全字段相同自动跳过，
  /// 负责人不在团队导入为未认领并计数）。
  Future<
    ({int total, int imported, int skipped, int invalid, int ownerCleared})
  >
  importTicketsCsv({required String csv}) async {
    final data = _asMap(
      await _client.call('importTicketsCsv', _args({'csv': csv})),
    );
    return (
      total: asInt(data['total']),
      imported: asInt(data['imported']),
      skipped: asInt(data['skipped']),
      invalid: asInt(data['invalid']),
      ownerCleared: asInt(data['ownerCleared']),
    );
  }

  // ==================== 报表与客户组（v0.19.0） ====================

  /// 客服绩效明细（管理员全员、普通客服只看自己）。
  Future<AgentPerformanceReport> agentPerformanceReport({
    String range = '7d',
    String timeZone = 'Asia/Shanghai',
  }) async => AgentPerformanceReport.fromJson(
    _asMap(
      await _client.call(
        'agentPerformanceReport',
        _args({'range': range, 'timeZone': timeZone}),
      ),
    ),
  );

  /// 导出客服绩效明细 CSV（同报表范围口径）。
  Future<CsvExportResult> exportAgentPerformanceCsv({
    String range = '7d',
    String timeZone = 'Asia/Shanghai',
  }) async => CsvExportResult.fromJson(
    _asMap(
      await _client.call(
        'exportAgentPerformanceCsv',
        _args({'range': range, 'timeZone': timeZone}),
      ),
    ),
  );

  /// 客户组织清单（全员可读；维护仅管理员）。
  Future<CustomerOrganizationsResult> listCustomerOrganizations({
    String search = '',
  }) async => CustomerOrganizationsResult.fromJson(
    _asMap(
      await _client.call(
        'listCustomerOrganizations',
        _args({'search': search}),
      ),
    ),
  );

  /// 新建/修改客户组织（仅管理员；编辑须回填 note，
  /// 省略会清空备注，故此处始终显式传）。
  Future<({int id, String name, String note})> saveCustomerOrganization({
    int? id,
    required String name,
    String note = '',
  }) async {
    final data = _asMap(
      await _client.call(
        'saveCustomerOrganization',
        _args({'id': id, 'name': name, 'note': note}),
      ),
    );
    return (
      id: asInt(data['id']),
      name: asString(data['name']),
      note: asString(data['note']),
    );
  }

  /// 删除客户组织（仅管理员；只解除归属不删客户数据）。
  Future<({bool ok, int removedMembers})> deleteCustomerOrganization({
    required int id,
  }) async {
    final data = _asMap(
      await _client.call('deleteCustomerOrganization', _args({'id': id})),
    );
    return (
      ok: asBool(data['ok']),
      removedMembers: asInt(data['removedMembers']),
    );
  }

  /// 客户归入组织/解除归属（仅管理员；organizationId=0
  /// 解除，正数迁移，重复归入幂等）。
  Future<
    ({bool ok, bool changed, int? organizationId, String? organizationName})
  >
  assignCustomerOrganization({
    required String customerKey,
    required int organizationId,
  }) async {
    final data = _asMap(
      await _client.call(
        'assignCustomerOrganization',
        _args({'customerKey': customerKey, 'organizationId': organizationId}),
      ),
    );
    final org = data['organization'] is Map
        ? Map<String, dynamic>.from(data['organization'] as Map)
        : null;
    return (
      ok: asBool(data['ok']),
      changed: asBool(data['changed']),
      organizationId: org == null ? null : asInt(org['id']),
      organizationName: org == null ? null : asString(org['name']),
    );
  }

  /// 预览客户数据擦除范围（仅管理员，只读不删）。
  Future<CustomerErasure> previewCustomerErasure({
    required String customerKey,
  }) async => CustomerErasure.fromJson(
    _asMap(
      await _client.call(
        'previewCustomerErasure',
        _args({'customerKey': customerKey}),
      ),
    ),
  );

  /// 执行客户数据擦除（仅管理员，不可撤销；须输入客户
  /// 姓名确认，有拦截项服务端拒绝且不删任何数据）。
  Future<CustomerErasure> eraseCustomerData({
    required String customerKey,
    required String confirmName,
  }) async => CustomerErasure.fromJson(
    _asMap(
      await _client.call(
        'eraseCustomerData',
        _args({'customerKey': customerKey, 'confirmName': confirmName}),
      ),
    ),
  );

  /// 设置/改期本人跟进提醒（remindAt 未来 365 天内）。
  Future<ConversationReminder> setConversationReminder({
    required int conversationId,
    required String remindAt,
    String note = '',
  }) async {
    final data = _asMap(
      await _client.call(
        'setConversationReminder',
        _args({
          'conversationId': conversationId,
          'remindAt': remindAt,
          'note': note,
        }),
      ),
    );
    return ConversationReminder.fromJson(
      data['reminder'] is Map
          ? Map<String, dynamic>.from(data['reminder'] as Map)
          : {},
    );
  }

  /// 取消本人对本会话的提醒（按 conversationId，幂等）。
  Future<({bool ok, bool cancelled})> cancelConversationReminder({
    required int conversationId,
  }) async {
    final data = _asMap(
      await _client.call(
        'cancelConversationReminder',
        _args({'conversationId': conversationId}),
      ),
    );
    return (ok: asBool(data['ok']), cancelled: asBool(data['cancelled']));
  }

  /// 完成本人一条提醒（按提醒 id）。
  Future<bool> completeConversationReminder({required int id}) async {
    final data = _asMap(
      await _client.call('completeConversationReminder', _args({'id': id})),
    );
    return asBool(data['ok']);
  }

  /// 本人未完成跟进提醒清单（最多 100，截断明示）。
  Future<MyRemindersResult> listMyReminders() async =>
      MyRemindersResult.fromJson(_asMap(await _client.call('listMyReminders')));

  /// 预约回访清单（status/mineOnly/search；联系方式按
  /// 服务端脱敏口径下发，照单展示）。
  Future<CallbackRequestsResult> listCallbackRequests({
    String status = 'active',
    bool mineOnly = false,
    String search = '',
  }) async => CallbackRequestsResult.fromJson(
    _asMap(
      await _client.call(
        'listCallbackRequests',
        _args({'status': status, 'mineOnly': mineOnly, 'search': search}),
      ),
    ),
  );

  /// 认领待认领预约回访（本人重复认领幂等）。
  Future<CallbackRequest> claimCallbackRequest({required int id}) async {
    final data = _asMap(
      await _client.call('claimCallbackRequest', _args({'id': id})),
    );
    return CallbackRequest.fromJson(
      data['callback'] is Map
          ? Map<String, dynamic>.from(data['callback'] as Map)
          : {},
    );
  }

  /// 释放已认领预约回访（认领人或管理员）。
  Future<CallbackRequest> releaseCallbackRequest({required int id}) async {
    final data = _asMap(
      await _client.call('releaseCallbackRequest', _args({'id': id})),
    );
    return CallbackRequest.fromJson(
      data['callback'] is Map
          ? Map<String, dynamic>.from(data['callback'] as Map)
          : {},
    );
  }

  /// 完成已认领预约回访（认领人或管理员，outcome 选填）。
  Future<CallbackRequest> completeCallbackRequest({
    required int id,
    String outcome = '',
  }) async {
    final data = _asMap(
      await _client.call(
        'completeCallbackRequest',
        _args({'id': id, 'outcome': outcome}),
      ),
    );
    return CallbackRequest.fromJson(
      data['callback'] is Map
          ? Map<String, dynamic>.from(data['callback'] as Map)
          : {},
    );
  }

  /// 客服侧取消预约回访（绝不传 visitorToken，避免串
  /// 访客身份；待认领仅管理员、已认领认领人或管理员）。
  Future<CallbackRequest> cancelCallbackRequest({
    required int conversationId,
    int? id,
  }) async {
    final data = _asMap(
      await _client.call(
        'cancelCallbackRequest',
        _args({'conversationId': conversationId, 'id': id}),
      ),
    );
    return CallbackRequest.fromJson(
      data['callback'] is Map
          ? Map<String, dynamic>.from(data['callback'] as Map)
          : {},
    );
  }

  // ==================== 工作台进阶组（客户端 v0.20.0） ====================

  /// 保存筛选视图清单（服务端 v4.4.2）：团队共享全员可见 +
  /// 本人个人视图（管理员也看不到他人个人视图）。
  Future<List<SavedView>> listSavedViews() async {
    final data = _asMap(await _client.call('listSavedViews', _args({})));
    final items = data['items'];
    return items is List
        ? items
              .whereType<Map>()
              .map((e) => SavedView.fromJson(Map<String, dynamic>.from(e)))
              .toList()
        : <SavedView>[];
  }

  /// 保存/更新筛选视图：id=0 新建、id>0 更新，更新不许改
  /// scope；shared 仅管理员；同范围同名拒绝；各上限 20 个；
  /// 标签只认单个、渠道只认服务端枚举（all/网站/微信/APP/
  /// 对话链接），不合口径服务端原样拒绝。
  Future<SavedView> saveSavedView({
    int id = 0,
    required String name,
    String scope = 'personal',
    String bucket = 'all',
    String channel = 'all',
    String search = '',
    String tag = '',
    bool awaitingOnly = false,
    bool starredOnly = false,
    bool followedOnly = false,
    String sort = 'recent',
  }) async {
    final data = _asMap(
      await _client.call(
        'saveSavedView',
        _args({
          'id': id,
          'name': name,
          'scope': scope,
          'bucket': bucket,
          'channel': channel,
          'search': search,
          'tag': tag,
          'awaitingOnly': awaitingOnly,
          'starredOnly': starredOnly,
          'followedOnly': followedOnly,
          'sort': sort,
        }),
      ),
    );
    return SavedView.fromJson(
      data['view'] is Map ? Map<String, dynamic>.from(data['view'] as Map) : {},
    );
  }

  /// 删除保存筛选视图：个人只认本人，共享只认管理员。
  Future<bool> deleteSavedView({required int id}) async {
    final data = _asMap(
      await _client.call('deleteSavedView', _args({'id': id})),
    );
    return _ok(data);
  }

  /// 重复会话合并（服务端 v4.3.2，不可撤销）：只认会员
  /// 标识或联系方式强标识相同；演示不合并；保留会话须未
  /// 结束；源会话有未结束通话/未结转账/数据保全时拒绝。
  Future<MergeConversationsResult> mergeConversations({
    required int sourceId,
    required int targetId,
  }) async {
    final data = _asMap(
      await _client.call(
        'mergeConversations',
        _args({'sourceId': sourceId, 'targetId': targetId}),
      ),
    );
    return MergeConversationsResult.fromJson(data);
  }

  /// 标签全量用量（管理员，服务端 v4.2.8）。
  Future<TagUsageList> listTagUsage() async {
    final data = _asMap(await _client.call('listTagUsage', _args({})));
    return TagUsageList.fromJson(data);
  }

  /// 标签重命名/合并（管理员）：四处引用同批改，改到已有
  /// 标签即合并去重；意图: 系统标签不可改名。
  Future<TagGovernResult> renameTag({
    required String fromTag,
    required String toTag,
  }) async {
    final data = _asMap(
      await _client.call(
        'renameTag',
        _args({'fromTag': fromTag, 'toTag': toTag}),
      ),
    );
    return TagGovernResult.fromJson(data);
  }

  /// 标签删除（管理员）：会掏空宏/触发器/质检规则时整批
  /// 拒绝并点名，不半执行；意图: 系统标签不可删除。
  Future<TagGovernResult> deleteTag({required String tag}) async {
    final data = _asMap(await _client.call('deleteTag', _args({'tag': tag})));
    return TagGovernResult.fromJson(data);
  }

  /// 编辑并确认交接摘要（服务端 v3.7.9 权限口径）：只有
  /// 当前接待客服、转接发起人、待接手指定客服/技能组成员
  /// 或管理员可编辑；无交接不能凭空创建；五字段不能全空。
  Future<HandoffSummaryUpdateResult> updateHandoffSummary({
    required int conversationId,
    required HandoffSummary summary,
    bool confirm = true,
  }) async {
    final data = _asMap(
      await _client.call(
        'updateHandoffSummary',
        _args({
          'conversationId': conversationId,
          'summary': summary.toJson(),
          'confirm': confirm,
        }),
      ),
    );
    return HandoffSummaryUpdateResult.fromJson(data);
  }

  /// 翻译本会话一条文本消息：未开启 disabled、未配置
  /// Webhook not_configured、失败 failed、语言不确定
  /// uncertain、与目标同语言 same_locale 均译文为空
  /// 只显示原文不编造；未送达/已撤回/非文本服务端
  /// 拒绝。响应另带 localeSource（window/text/
  /// uncertain）、localeUncertain、machineTranslated
  /// （服务端 v4.9.18，旧服务端缺失兼容）。
  /// 客服模式只带 sessionToken，绝不传 visitorToken。
  Future<TranslateMessageResult> translateMessage({
    required int conversationId,
    required int messageId,
    String targetLocale = 'zh-CN',
  }) async {
    final data = _asMap(
      await _client.call(
        'translateMessage',
        _args({
          'conversationId': conversationId,
          'messageId': messageId,
          'targetLocale': targetLocale,
        }),
      ),
    );
    return TranslateMessageResult.fromJson(data);
  }

  /// 回复译文预览（服务端 v4.9.18 新增
  /// previewReplyTranslation）：把客服待发送回复译成
  /// 访客语言供确认，预览本身不发送、不落消息；
  /// status ok 才有译文，disabled/not_configured/
  /// failed/uncertain/same_locale/rate_limited 均
  /// 译文为空、只能发送原文。响应带 originalText/
  /// sourceLocale/targetLocale/localeSource/
  /// localeUncertain/autoReplyEnabled。旧服务端无此
  /// action 时抛错，调用方如实提示可发原文。
  Future<PreviewReplyTranslationResult> previewReplyTranslation({
    required int conversationId,
    required String text,
  }) async {
    final data = _asMap(
      await _client.call(
        'previewReplyTranslation',
        _args({'conversationId': conversationId, 'text': text}),
      ),
    );
    return PreviewReplyTranslationResult.fromJson(data);
  }

  /// 账号状态总览：授权/试用维护、在线坐席、AI 额度、
  /// 未读系统通知合并严重度与可执行提示。
  Future<AccountStatusOverview> getAccountStatusOverview() async {
    final data = _asMap(
      await _client.call('getAccountStatusOverview', _args({})),
    );
    return AccountStatusOverview.fromJson(data);
  }

  // ============ 渠道状态与管理员杂项（客户端 v0.22.0） ============

  /// 微信客服渠道状态：未启用/未配置（列明缺项）/已配置
  /// 未验证；无企业微信资质如实标注，不下发密钥。
  Future<WechatKfStatus> getWechatKfStatus() async {
    final data = _asMap(await _client.call('getWechatKfStatus', _args({})));
    return WechatKfStatus.fromJson(data);
  }

  /// 测试微信客服连接（管理员）：未配置直接回报未配置不发
  /// 请求；凭据填齐后真实向企业微信换 access_token 验证。
  Future<ChannelTestResult> testWechatKfConnection() async {
    final data = _asMap(
      await _client.call('testWechatKfConnection', _args({})),
    );
    return ChannelTestResult.fromJson(data);
  }

  /// 应用集成状态：离线推送回调与图片文字提取各自
  /// 未启用/未配置/已配置；不直连 APNs/FCM、不内置 OCR。
  Future<AppIntegrationStatus> getAppIntegrationStatus() async {
    final data = _asMap(
      await _client.call('getAppIntegrationStatus', _args({})),
    );
    return AppIntegrationStatus.fromJson(data);
  }

  /// 测试离线推送回调（管理员）：未启用/未配置不发请求；
  /// 已配置真实发一条 push_test 签名回调。
  Future<ChannelTestResult> testPushCallback() async {
    final data = _asMap(await _client.call('testPushCallback', _args({})));
    return ChannelTestResult.fromJson(data);
  }

  /// 重新提取访客图片文字（客服）：OCR 未启用/未配置如实
  /// 回状态不发请求（未配置明示请人工查看原图）；已配置
  /// 读回原图调用 OCR Webhook，失败不编造，已有成功
  /// 文字时保留原文字。服务端 v4.9.17 响应带识别摘要
  /// 下发字段（ocrSummary/ocrSourceLabel/
  /// ocrHighlights/ocrActionCardIds，与 getConversation
  /// 消息字段同口径），非接待客服服务端拒绝。
  Future<ExtractImageTextResult> extractImageText({
    required int conversationId,
    required int messageId,
  }) async {
    final data = _asMap(
      await _client.call(
        'extractImageText',
        _args({'conversationId': conversationId, 'messageId': messageId}),
      ),
    );
    return ExtractImageTextResult.fromJson(data);
  }

  /// 测试远程 MCP 服务器（管理员）：握手后拉工具清单；
  /// 未配置/非公网 https/连接失败如实返回。已保存服务器
  /// 服务端用保存的地址/凭据，改地址不能带走凭据。
  Future<McpTestResult> testMcpServer({required McpServerConfig server}) async {
    final data = _asMap(
      await _client.call('testMcpServer', _args({'server': server.toJson()})),
    );
    return McpTestResult.fromJson(data);
  }

  /// 按数据保留设置立即清理过期数据（管理员，高风险）：
  /// 超期附件删文件留占位、已结束超期对话整删；保全锁定
  /// 与含转账/通话记录的跳过；保留天数 0 不删任何数据。
  Future<CleanupExpiredResult> cleanupExpiredData() async {
    final data = _asMap(await _client.call('cleanupExpiredData', _args({})));
    return CleanupExpiredResult.fromJson(data);
  }

  /// 移除授权码（管理员，高风险）：回到试用/标准版功能
  /// 范围，坐席与档位随之变化，业务数据不受影响。
  Future<RemoveLicenceResult> removeLicence() async {
    final data = _asMap(await _client.call('removeLicence', _args({})));
    return RemoveLicenceResult.fromJson(data);
  }

  /// 邮件转工单配置与最近 20 封入站记录（管理员）；
  /// 入站密钥永不回读，只给是否已设标记。
  Future<InboundEmailConfig> getInboundEmailConfig() async {
    final data = _asMap(await _client.call('getInboundEmailConfig', _args({})));
    return InboundEmailConfig.fromJson(data);
  }

  /// 保存邮件转工单配置（管理员）：secret 留空保留原密钥，
  /// generateSecret 生成新密钥只在本次响应回一次，
  /// clearSecret 清除并停用入站；启用必须已设密钥。
  Future<SaveInboundEmailResult> saveInboundEmailConfig({
    required bool enabled,
    String secret = '',
    bool generateSecret = false,
    bool clearSecret = false,
    String defaultOwner = '',
    String defaultPriority = '普通',
  }) async {
    final data = _asMap(
      await _client.call(
        'saveInboundEmailConfig',
        _args({
          'enabled': enabled,
          'secret': secret,
          'generateSecret': generateSecret,
          'clearSecret': clearSecret,
          'defaultOwner': defaultOwner,
          'defaultPriority': defaultPriority,
        }),
      ),
    );
    return SaveInboundEmailResult.fromJson(data);
  }

  /// 管理员确认转账/红包已收款（专业版资金）：填渠道收款
  /// 交易号，awaiting_payment 置待领取；未确认不可领取。
  Future<ChatTransfer> confirmChatTransferCollection({
    required int transferId,
    required String collectionRef,
  }) async {
    final data = _asMap(
      await _client.call(
        'confirmChatTransferCollection',
        _args({'transferId': transferId, 'collectionRef': collectionRef}),
      ),
    );
    final t = data['transfer'];
    return ChatTransfer.fromJson(
      t is Map ? Map<String, dynamic>.from(t) : const {},
    );
  }

  /// 交易资金汇总（专业版资金，只读）：订单/售后/账本/
  /// 聊天转账红包按状态分组笔数与金额，全量口径。
  Future<FundsSummary> getFundsSummary({
    String from = '',
    String to = '',
  }) async {
    final data = _asMap(
      await _client.call(
        'getFundsSummary',
        _args({'from': from, 'to': to, 'timeZone': 'Asia/Shanghai'}),
      ),
    );
    return FundsSummary.fromJson(data);
  }

  /// 管理员本地资金对账自检（专业版资金，只读）：核对
  /// 订单/售后/账本/转账一致性；渠道账单对账需商户资质，
  /// 未配置不伪造（note 原样展示）。
  Future<ReconcileFundsResult> reconcileFunds() async {
    final data = _asMap(await _client.call('reconcileFunds', _args({})));
    return ReconcileFundsResult.fromJson(data);
  }
}
