/// 登录态（AuthState）：持有 [SessionManager] + 当前账号 + 角色。
///
/// 职责：
/// - 组装 API 层：ApiClient → SessionManager → JuzhongApi
///   （ApiClient 的 tokenStorage 就是 SessionManager 本身；两者互相
///   依赖，用 [_SessionTokenBridge] 解环：先建 ApiClient，再建
///   SessionManager，最后把桥接到 SessionManager 上）。
/// - 提供 login / logout / restore；登录成功后按 remember（30 天 /
///   1 天）把 token 存到对应存储（SessionManager 内部处理）。
/// - 鉴权失败（[ApiException.isAuthError]）时清本地会话并通知调用方
///   回登录页；“只有管理员可以进行此操作”是角色不足、不是鉴权失败，
///   [handleAuthError] 对它返回 false，调用方只弹提示、不登出。
library;

import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

import '../api/actions.dart';
import '../api/api_client.dart';
import '../api/session.dart';
import '../api/shared_preferences_token_storage.dart';
import '../api/token_storage.dart';
import '../models/models.dart';
import '../ui/settings/local_preferences.dart';

/// 把 ApiClient 的 token 读写桥接到之后才建好的 SessionManager 上。
class _SessionTokenBridge implements TokenStorage {
  SessionManager? _session;

  set session(SessionManager value) => _session = value;

  @override
  Future<String?> readToken() =>
      _session?.readToken() ?? Future<String?>.value();

  @override
  Future<void> writeToken(String token) async {
    await _session?.writeToken(token);
  }

  @override
  Future<void> clearToken() async {
    await _session?.clearToken();
  }
}

/// 登录态：会话 + 当前账号 + 角色。
class AuthState extends ChangeNotifier {
  AuthState._(this.api, this.session);

  /// 类型化 API（170 个动作）。
  final JuzhongApi api;

  /// 会话管理（同时是 ApiClient 的 TokenStorage）。
  final SessionManager session;

  /// 本次运行是否曾经建立过会话（登录/恢复成功后为 true，
  /// 退出登录/清本地会话后为 false）。用于区分“从未登录”
  /// 与“登录后被挤下线/过期”，后者回登录页时要明确提示。

  /// 组装一个 AuthState。
  ///
  /// [baseUrl] 为服务器地址；[httpClient] 可注入测试用 MockClient；
  /// [persistentStorage]/[memoryStorage] 可注入测试用内存存储，
  /// 默认记住登录用 SharedPreferences、不记住用内存。
  factory AuthState.create({
    required String baseUrl,
    http.Client? httpClient,
    TokenStorage? persistentStorage,
    TokenStorage? memoryStorage,
  }) {
    final bridge = _SessionTokenBridge();
    final client = ApiClient(
      baseUrl: baseUrl,
      tokenStorage: bridge,
      httpClient: httpClient,
    );
    final session = SessionManager(
      client: client,
      persistentStorage:
          persistentStorage ?? const SharedPreferencesTokenStorage(),
      memoryStorage: memoryStorage ?? InMemoryTokenStorage(),
    );
    bridge.session = session;
    return AuthState._(JuzhongApi(client), session);
  }

  bool _hadSession = false;

  /// 是否曾经建立过会话（见 [_hadSession] 说明）。
  bool get hadSession => _hadSession;

  /// 服务器地址（ApiClient 已去掉末尾斜杠）。
  String get baseUrl => api.client.baseUrl;

  /// 当前登录账号；未登录或尚未恢复会话时为 null。
  Account? get currentAccount => session.currentAccount;

  /// 当前账号角色：admin / agent；未登录时为 null。
  String? get role => session.role;

  /// 是否为管理员。
  bool get isAdmin => session.isAdmin;

  /// 是否已登录（以当前账号是否恢复为准）。
  bool get isLoggedIn => currentAccount != null;

  /// 登录页状态（品牌名、默认密码是否未改、验证码与快捷登录配置）。
  Future<AuthStatus> authStatus() => api.authStatus();

  /// 账号密码登录。
  ///
  /// 成功时保存会话（remember=true → 30 天持久存储，false → 1 天
  /// 会话级存储）并通知监听者；失败（ok:false，如输错 5 次锁定
  /// 15 分钟、坐席满）原样返回 [LoginResult]，调用方展示
  /// [LoginResult.message]；网络/服务端异常抛 [ApiException]。
  Future<LoginResult> loginWithPassword({
    required String account,
    required String password,
    required bool remember,
  }) async {
    final result = await api.login(
      account: account,
      password: password,
      remember: remember,
    );
    await _finishLogin(result, remember);
    return result;
  }

  /// 登录二步验证第二步：挑战令牌 + 验证器码/恢复码。
  Future<LoginResult> verifyTwoFactorLogin({
    required String challengeToken,
    required String code,
    required bool remember,
  }) async {
    final result = await api.verifyTwoFactorLogin(
      challengeToken: challengeToken,
      code: code,
    );
    await _finishLogin(result, remember);
    return result;
  }

  /// 验证码登录。
  Future<LoginResult> loginWithCode({
    required String target,
    required String code,
    required bool remember,
  }) async {
    final result = await api.loginWithCode(
      target: target,
      code: code,
      remember: remember,
    );
    await _finishLogin(result, remember);
    return result;
  }

  /// 微信/QQ 快捷登录（code 换会话）。
  Future<LoginResult> quickLogin({
    required String provider,
    required String code,
    required String state,
    required bool remember,
  }) async {
    final result = await api.quickLogin(
      provider: provider,
      code: code,
      state: state,
      remember: remember,
    );
    await _finishLogin(result, remember);
    return result;
  }

  Future<void> _finishLogin(LoginResult result, bool remember) async {
    if (result.ok && result.user != null && result.sessionToken.isNotEmpty) {
      await session.saveSession(
        token: result.sessionToken,
        account: result.user!,
        remember: remember,
      );
      _hadSession = true;
      notifyListeners();
    }
  }

  /// 启动 / 恢复前台时调用：用已存 token 调 getSession 校验并恢复
  /// 当前账号。成功返回 true；token 无效/过期返回 false。
  Future<bool> restore() async {
    final ok = await session.restore();
    if (ok) _hadSession = true;
    notifyListeners();
    return ok;
  }

  /// 退出登录：调 logout 删服务端当前会话后清本地，并通知监听者。
  Future<void> logout() async {
    await session.logout();
    _hadSession = false;
    notifyListeners();
  }

  /// 只清本地会话（不调服务端）。用于 token 过期/被强制下线后。
  Future<void> clearLocalSession() async {
    await session.clearLocal();
    _hadSession = false;
    notifyListeners();
  }

  /// 处理一次 API 调用抛出的错误。
  ///
  /// 是鉴权失败（[ApiException.isAuthError]，如“请先登录”、
  /// “登录已过期”）时清本地会话并返回 true，调用方应回登录页；
  /// 曾经建立过会话时额外写一条下线提示标记，登录页读到后展示
  /// “登录已过期，或账号已在其他设备登录，请重新登录”
  /// （服务端不区分过期与被挤下线，故文案覆盖两种情形，不编造
  /// 具体原因）。
  /// 其他错误（包括“只有管理员可以进行此操作”、“首次登录请先
  /// 修改初始密码”）返回 false，调用方只展示文案、不登出。
  bool handleAuthError(Object error) {
    if (error is ApiException && error.isAuthError) {
      // 曾经建立过会话时写下线提示标记。判断用 currentAccount 而不
      // 只依赖 _hadSession：会话也可能由 SessionManager 直接建立
      // （如直接 saveSession 的恢复流程），那时 _hadSession 仍为 false。
      final hadSession = _hadSession || session.currentAccount != null;
      // 不等待：本地清理很快完成；调用方随后即跳登录页。
      unawaited(clearLocalSession());
      if (hadSession) {
        unawaited(LocalPreferences.setSessionEndedNotice());
      }
      return true;
    }
    return false;
  }
}
