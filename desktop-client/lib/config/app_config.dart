/// 本地配置：服务器地址与轻量偏好，存在 SharedPreferences。
///
/// 注意区分两类本地数据：
/// - 普通配置（服务器地址、记住我、上次登录名）→ SharedPreferences；
/// - 敏感数据（sessionToken）→ flutter_secure_storage，由 API 层
///   TokenStorage 持有，不放这里。
library;

import 'package:shared_preferences/shared_preferences.dart';

class AppConfig {
  AppConfig._(this._prefs);

  static const _kServerUrl = 'server_url';
  static const _kRememberMe = 'remember_me';
  static const _kLastUsername = 'last_username';

  final SharedPreferences _prefs;

  static Future<AppConfig> load() async {
    final prefs = await SharedPreferences.getInstance();
    return AppConfig._(prefs);
  }

  /// 服务器地址，例如 https://kefu.example.com（不带末尾斜杠）。
  /// 未配置时为 null，启动时应先跳服务器设置页。
  String? get serverUrl {
    final raw = _prefs.getString(_kServerUrl)?.trim();
    if (raw == null || raw.isEmpty) return null;
    return raw.endsWith('/')
        ? raw.substring(0, raw.length - 1)
        : raw;
  }

  Future<bool> saveServerUrl(String url) =>
      _prefs.setString(_kServerUrl, url.trim());

  Future<bool> clearServerUrl() => _prefs.remove(_kServerUrl);

  bool get rememberMe => _prefs.getBool(_kRememberMe) ?? false;

  Future<bool> saveRememberMe(bool value) =>
      _prefs.setBool(_kRememberMe, value);

  String? get lastUsername => _prefs.getString(_kLastUsername);

  Future<bool> saveLastUsername(String value) =>
      _prefs.setString(_kLastUsername, value);
}
