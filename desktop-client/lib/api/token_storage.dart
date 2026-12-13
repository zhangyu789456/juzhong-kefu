/// 会话令牌存储抽象。
///
/// ApiClient 只依赖这个接口，不直接依赖 shared_preferences 的具体类，
/// 便于测试时注入内存实现、便于将来换成 flutter_secure_storage 等实现。
abstract class TokenStorage {
  /// 读取已保存的令牌；没有时返回 null。
  Future<String?> readToken();

  /// 保存令牌。
  Future<void> writeToken(String token);

  /// 清除令牌。
  Future<void> clearToken();
}

/// 内存令牌存储：用于“不记住登录”（会话级存储，进程退出即失效），
/// 以及单元测试。
class InMemoryTokenStorage implements TokenStorage {
  String? _token;

  @override
  Future<String?> readToken() async => _token;

  @override
  Future<void> writeToken(String token) async {
    _token = token;
  }

  @override
  Future<void> clearToken() async {
    _token = null;
  }
}
