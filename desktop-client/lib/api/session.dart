/// 登录会话管理。
///
/// 职责：登录成功后保存 token、当前账号（accountOut）、角色、remember
/// 标志；提供登录态判断与退出登录。本身也是一个 [TokenStorage]，
/// 供 [ApiClient] 注入：记住登录走持久存储，不记住走内存
/// （与 Web 端 localStorage / sessionStorage 同键对应，见 API.md §1.4）。
///
/// 有效期（服务端）：remember=true → 30 天；remember=false → 1 天。
/// 失效情形：过期、退出登录、改密码/重置密码/停用/删除/强制下线
/// （服务端删会话，客户端收到 401 / “未登录”类错误时见
/// [ApiException.isAuthError]，调用方据此跳回登录页）。
library;

import '../models/account.dart';
import 'api_client.dart';
import 'token_storage.dart';

class SessionManager implements TokenStorage {
  final ApiClient _client;

  /// 持久存储（记住登录用，如 SharedPreferencesTokenStorage）。
  final TokenStorage persistentStorage;

  /// 会话级存储（不记住登录用，如 InMemoryTokenStorage）。
  final TokenStorage memoryStorage;

  Account? _currentAccount;
  bool _remember = true;
  String? _memoryToken;

  SessionManager({
    required ApiClient client,
    required this.persistentStorage,
    required this.memoryStorage,
  }) : _client = client;

  /// 当前登录账号（accountOut）；未登录或尚未恢复会话时为 null。
  Account? get currentAccount => _currentAccount;

  /// 当前账号角色：admin / agent；未登录时为 null。
  String? get role => _currentAccount?.role;

  /// 是否为管理员。
  bool get isAdmin => _currentAccount?.role == 'admin';

  /// 本次登录是否勾选“记住登录”。
  bool get remember => _remember;

  /// 是否已登录：以令牌是否存在为准（账号信息可能尚未恢复，
  /// 恢复后调 [restore] 用 getSession 补全账号）。
  Future<bool> get isLoggedIn async => (await readToken()) != null;

  /// 登录成功后调用：保存 token、当前账号、角色、remember 标志。
  ///
  /// remember=true 时 token 写持久存储；false 时只放内存，
  /// 进程退出即失效（服务端有效期 1 天）。
  Future<void> saveSession({
    required String token,
    required Account account,
    required bool remember,
  }) async {
    _remember = remember;
    _currentAccount = account;
    await writeToken(token);
  }

  /// 启动 / 恢复前台时调用：用已存 token 调 getSession 校验并
  /// 恢复当前账号。token 无效或过期时返回 false，调用方跳回登录页。
  /// getSession 未登录/过期返回 user:null 且不抛错（API.md §3.1）。
  Future<bool> restore() async {
    final token = await readToken();
    if (token == null || token.isEmpty) return false;
    try {
      final data = await _client.call('getSession');
      if (data is Map<String, dynamic> && data['user'] != null) {
        _currentAccount = Account.fromJson(
          data['user'] as Map<String, dynamic>,
        );
        return true;
      }
    } on ApiException {
      // 网络失败等不直接判登出，保留本地态，调用方按需重试。
      rethrow;
    }
    await clearLocal();
    return false;
  }

  /// 退出登录：调 logout 动作删服务端当前会话（只删当前会话，
  /// 其他设备会话不受影响），随后清本地。服务端调用失败时
  /// 仍清本地（本地登出不被网络失败阻塞）。
  Future<void> logout() async {
    try {
      await _client.call('logout');
    } catch (_) {
      // 忽略服务端登出失败，本地照常清除。
    }
    await clearLocal();
  }

  /// 只清本地会话（不调服务端）。用于 token 过期/被强制下线后
  /// 的本地清理，或 logout 内部使用。
  Future<void> clearLocal() async {
    _currentAccount = null;
    _memoryToken = null;
    await memoryStorage.clearToken();
    await persistentStorage.clearToken();
  }

  // -- TokenStorage 实现：供 ApiClient 注入，读内存优先再读持久 --

  @override
  Future<String?> readToken() async {
    if (_memoryToken != null && _memoryToken!.isNotEmpty) {
      return _memoryToken;
    }
    return persistentStorage.readToken();
  }

  @override
  Future<void> writeToken(String token) async {
    if (_remember) {
      _memoryToken = null;
      await memoryStorage.clearToken();
      await persistentStorage.writeToken(token);
    } else {
      _memoryToken = token;
      await persistentStorage.clearToken();
      await memoryStorage.writeToken(token);
    }
  }

  @override
  Future<void> clearToken() async => clearLocal();
}
