/// 聚众客服服务端动作的类型化封装（共 143 个动作）。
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

/// 143 个服务端动作的类型化封装。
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

  /// 开关双重认证。短信/邮箱验证码未配置时开启会被明确拒绝、
  /// 开关保持关闭；关闭同样先验证密码。
  Future<TwoFactorResult> setTwoFactorEnabled({
    required bool enabled,
    String? currentPassword,
  }) async {
    final data = await _client.call(
      'setTwoFactorEnabled',
      _args({'enabled': enabled, 'currentPassword': currentPassword}),
    );
    return TwoFactorResult.fromJson(_asMap(data));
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
  Future<AgentSendResult> agentSend({
    required int conversationId,
    required String body,
    String? agentName,
    String? simulateFailure,
    bool? confirmSensitive,
  }) async {
    final data = await _client.call(
      'agentSend',
      _args({
        'conversationId': conversationId,
        'body': body,
        'agentName': agentName,
        'simulateFailure': simulateFailure,
        'confirmSensitive': confirmSensitive,
      }),
    );
    return AgentSendResult.fromJson(_asMap(data));
  }

  /// 发送图片/小聚表情消息。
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
  Future<List<Knowledge>> listKnowledge() async {
    final data = await _client.call('listKnowledge');
    return _asMapList(data, 'items').map((m) => Knowledge.fromJson(m)).toList();
  }

  /// 新增/修改知识条目（id 缺省=新增）。返回条目 id。
  Future<int> saveKnowledge({
    int? id,
    required String question,
    required String answer,
    String? category,
    bool? enabled,
  }) async {
    final data = await _client.call(
      'saveKnowledge',
      _args({
        'id': id,
        'question': question,
        'answer': answer,
        'category': category,
        'enabled': enabled,
      }),
    );
    return asInt(_asMap(data)['id']);
  }

  /// 删除知识条目。管理员。
  Future<bool> deleteKnowledge({required int id}) async {
    final data = await _client.call('deleteKnowledge', _args({'id': id}));
    return _ok(data);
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
  }) async {
    final args = _args({
      'id': id,
      'title': title,
      'description': description,
      'contact': contact,
      'priority': priority,
      'status': status,
      'agentName': agentName,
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
    String? agent,
    String? group,
    String? from,
    String? to,
  }) async {
    final data = await _client.call(
      'listQaQueue',
      _args({
        'status': status,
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
    int limit = 100,
  }) async => _asMap(
    await _client.call('listCustomers', {
      'search': search,
      'fieldId': fieldId,
      'fieldValue': fieldValue,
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
}
