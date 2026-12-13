/// shared_preferences 实现的持久令牌存储：用于“记住登录”。
///
/// 与 Web 端 localStorage["juzhong-session-token"] 对应；不记住登录时
/// 用 [InMemoryTokenStorage]（见 token_storage.dart），与 Web 端
/// sessionStorage 同键对应。
library;

import 'package:shared_preferences/shared_preferences.dart';

import 'token_storage.dart';

/// 持久化存储的键名，与 Web 端保持一致，便于排查。
const String kSessionTokenKey = 'juzhong-session-token';

class SharedPreferencesTokenStorage implements TokenStorage {
  const SharedPreferencesTokenStorage();

  @override
  Future<String?> readToken() async {
    final prefs = await SharedPreferences.getInstance();
    final token = prefs.getString(kSessionTokenKey);
    return (token == null || token.isEmpty) ? null : token;
  }

  @override
  Future<void> writeToken(String token) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(kSessionTokenKey, token);
  }

  @override
  Future<void> clearToken() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(kSessionTokenKey);
  }
}
