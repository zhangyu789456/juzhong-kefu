/// 原生能力相关的本地偏好（SharedPreferences）。
///
/// 从 [NativeService] 抽出来单独成文件，避免 update_flow.dart 与
/// native_service.dart 互相导入（更新流程与门面都要读写这些偏好）。
library;

import 'package:shared_preferences/shared_preferences.dart';

import 'hotkey_service.dart';

class NativeSettings {
  NativeSettings(this._prefs);

  static const _kNotificationsEnabled = 'native_notifications_enabled';
  static const _kMinimizeToTray = 'native_minimize_to_tray';
  static const _kHotkey = 'native_hotkey';
  static const _kPendingServerUpdateVersion =
      'server_update_pending_version';

  final SharedPreferences _prefs;

  static Future<NativeSettings> load() async {
    return NativeSettings(await SharedPreferences.getInstance());
  }

  /// 新消息系统通知开关（默认开）。
  bool get notificationsEnabled =>
      _prefs.getBool(_kNotificationsEnabled) ?? true;

  Future<void> setNotificationsEnabled(bool value) =>
      _prefs.setBool(_kNotificationsEnabled, value);

  /// 关闭窗口时最小化到托盘（默认开）。
  bool get minimizeToTray => _prefs.getBool(_kMinimizeToTray) ?? true;

  Future<void> setMinimizeToTray(bool value) =>
      _prefs.setBool(_kMinimizeToTray, value);

  /// 全局唤出快捷键（默认 Ctrl+Alt+J；设置页可自定义，
  /// 见 [HotkeyService]）。
  HotkeyConfig get hotkey {
    final raw = _prefs.getString(_kHotkey);
    return HotkeyConfig.tryParse(raw ?? '') ??
        HotkeyConfig.defaultShowWindow;
  }

  Future<void> setHotkey(HotkeyConfig config) =>
      _prefs.setString(_kHotkey, config.toStorageString());

  /// 已下载待安装的服务端更新版本（更新流程“退出重开即完成”的记忆；
  /// 为空表示没有待安装的更新）。
  String? get pendingServerUpdateVersion =>
      _prefs.getString(_kPendingServerUpdateVersion);

  Future<void> setPendingServerUpdateVersion(String version) =>
      _prefs.setString(_kPendingServerUpdateVersion, version);

  Future<void> clearPendingServerUpdateVersion() =>
      _prefs.remove(_kPendingServerUpdateVersion);
}
