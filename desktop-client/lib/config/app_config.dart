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

  /// 内置服务器地址：不向用户展示、不可修改，只输账号密码登录。
  static const builtinServerUrl =
      'https://juzhong-kefu-production.up.railway.app';
  static const _kRememberMe = 'remember_me';
  static const _kLastUsername = 'last_username';

  final SharedPreferences _prefs;

  static Future<AppConfig> load() async {
    final prefs = await SharedPreferences.getInstance();
    return AppConfig._(prefs);
  }

  /// 服务器地址已内置隐藏，忽略历史本地保存值。
  String? get serverUrl => builtinServerUrl;

  /// 兼容旧调用：地址不可改，保存/清除均无操作。
  Future<bool> saveServerUrl(String url) async => true;

  Future<bool> clearServerUrl() async => true;

  bool get rememberMe => _prefs.getBool(_kRememberMe) ?? false;

  Future<bool> saveRememberMe(bool value) =>
      _prefs.setBool(_kRememberMe, value);

  String? get lastUsername => _prefs.getString(_kLastUsername);

  Future<bool> saveLastUsername(String value) =>
      _prefs.setString(_kLastUsername, value);
}
