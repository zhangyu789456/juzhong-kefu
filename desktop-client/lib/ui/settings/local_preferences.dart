/// 本机偏好（LocalPreferences）：只存本机、不走服务端的配置。
///
/// 包括：记住的多账号、全局唤出快捷键、发送方式、会话被挤下线提示。
/// 键名以 `juzhong-` 开头，与 AppConfig（服务器地址/记住我/
/// 上次登录名）分开；AppConfig 不在本任务的文件归属内，故不用它。
///
/// - 多账号记忆：只存账号与显示名，**绝不存密码**；点账号只填入
///   账号名，仍需输入密码登录。
/// - 全局快捷键：只存设置，注册生效由托盘模块负责。
/// - 发送方式：存配置供聊天输入框读取。
library;

import 'dart:convert';

import 'package:shared_preferences/shared_preferences.dart';

/// 记住的账号（登录页并排展示，点自己的进入）。
class RememberedAccount {
  final String username;
  final String name;

  const RememberedAccount({required this.username, this.name = ''});

  factory RememberedAccount.fromJson(Map<String, dynamic> json) {
    return RememberedAccount(
      username: json['username'] is String ? json['username'] as String : '',
      name: json['name'] is String ? json['name'] as String : '',
    );
  }

  Map<String, dynamic> toJson() => {'username': username, 'name': name};
}

/// 发送方式：Enter 发送 / Ctrl+Enter 发送。
enum SendMode { enter, ctrlEnter }

/// 本机偏好读写（SharedPreferences）。
abstract final class LocalPreferences {
  static const _kRememberedAccounts = 'juzhong-remembered-accounts';
  static const _kHotkeyEnabled = 'juzhong-hotkey-enabled';
  static const _kHotkey = 'juzhong-hotkey';
  static const _kSendMode = 'juzhong-send-key-mode';
  static const _kSessionEndedNotice = 'juzhong-session-ended-notice';
  static const _kAutoLogin = 'juzhong-auto-login';

  /// 默认全局唤出快捷键。
  static const defaultHotkey = 'ctrl+alt+j';

  /// 默认发送方式：Enter 发送。
  static const defaultSendMode = SendMode.enter;

  /// 记住的账号上限（登录页并排展示）。
  static const maxRememberedAccounts = 5;

  // ==================== 多账号记忆 ====================

  static Future<List<RememberedAccount>> readRememberedAccounts() async {
    final prefs = await SharedPreferences.getInstance();
    final raw = prefs.getString(_kRememberedAccounts);
    if (raw == null || raw.isEmpty) return const [];
    try {
      final decoded = jsonDecode(raw);
      if (decoded is List) {
        return decoded
            .whereType<Map>()
            .map(
              (m) => RememberedAccount.fromJson(Map<String, dynamic>.from(m)),
            )
            .where((a) => a.username.isNotEmpty)
            .toList();
      }
    } catch (_) {
      // 脏数据直接丢弃，不阻塞登录页。
    }
    return const [];
  }

  /// 记住一个账号（去重、最近的在前、最多保留 [maxRememberedAccounts] 个）。
  static Future<void> saveRememberedAccount(RememberedAccount account) async {
    final prefs = await SharedPreferences.getInstance();
    // readRememberedAccounts 在无记录时返回 const []（不可修改），
    // 此处须复制一份可变列表再改。
    final list = (await readRememberedAccounts()).toList();
    list.removeWhere(
      (a) => a.username.toLowerCase() == account.username.toLowerCase(),
    );
    list.insert(0, account);
    final trimmed = list.take(maxRememberedAccounts).toList();
    await prefs.setString(
      _kRememberedAccounts,
      jsonEncode(trimmed.map((a) => a.toJson()).toList()),
    );
  }

  static Future<void> removeRememberedAccount(String username) async {
    final prefs = await SharedPreferences.getInstance();
    final list = (await readRememberedAccounts()).toList();
    list.removeWhere((a) => a.username.toLowerCase() == username.toLowerCase());
    await prefs.setString(
      _kRememberedAccounts,
      jsonEncode(list.map((a) => a.toJson()).toList()),
    );
  }

  // ==================== 自动登录 ====================

  /// 启动时是否自动恢复上次会话（默认开，保持既有行为）。
  static Future<bool> readAutoLogin() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getBool(_kAutoLogin) ?? true;
  }

  static Future<void> saveAutoLogin(bool enabled) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_kAutoLogin, enabled);
  }

  // ==================== 全局快捷键 ====================

  static Future<bool> readHotkeyEnabled() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getBool(_kHotkeyEnabled) ?? true;
  }

  static Future<void> saveHotkeyEnabled(bool enabled) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_kHotkeyEnabled, enabled);
  }

  /// 快捷键标准串，如 `ctrl+alt+j`（修饰键在前、主键在后，全小写）。
  static Future<String> readHotkey() async {
    final prefs = await SharedPreferences.getInstance();
    final value = prefs.getString(_kHotkey);
    if (value == null || value.isEmpty || !isValidHotkey(value)) {
      return defaultHotkey;
    }
    return value;
  }

  static Future<void> saveHotkey(String combo) async {
    if (!isValidHotkey(combo)) return;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_kHotkey, combo.toLowerCase());
  }

  /// 快捷键合法性：至少一个修饰键（ctrl/alt/shift/meta）+ 一个主键
  /// （字母/数字/F1–F12/方向键等），不接受单键与纯修饰键。
  static bool isValidHotkey(String combo) {
    final parts = combo
        .toLowerCase()
        .split('+')
        .map((p) => p.trim())
        .where((p) => p.isNotEmpty)
        .toList();
    if (parts.length < 2) return false;
    const modifiers = {'ctrl', 'alt', 'shift', 'meta', 'cmd'};
    final hasModifier = parts.any(modifiers.contains);
    final hasMainKey = parts.any((p) => !modifiers.contains(p));
    return hasModifier && hasMainKey;
  }

  /// 展示用：`ctrl+alt+j` → `Ctrl + Alt + J`。
  static String displayHotkey(String combo) {
    return combo
        .split('+')
        .map((p) {
          final t = p.trim();
          if (t.isEmpty) return t;
          return t[0].toUpperCase() + t.substring(1);
        })
        .join(' + ');
  }

  // ==================== 发送方式 ====================

  static Future<SendMode> readSendMode() async {
    final prefs = await SharedPreferences.getInstance();
    // 与聊天输入框 composer.dart 共用同一 key 与取值
    //（'enter' / 'ctrlEnter'，默认 enter），见 kSendKeyModeKey。
    return prefs.getString(_kSendMode) == 'ctrlEnter'
        ? SendMode.ctrlEnter
        : SendMode.enter;
  }

  static Future<void> saveSendMode(SendMode mode) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(
      _kSendMode,
      mode == SendMode.ctrlEnter ? 'ctrlEnter' : 'enter',
    );
  }

  // ==================== 会话被挤下线提示 ====================

  /// 会话因鉴权失败失效时由 AuthState 写入；登录页读到后展示
  /// “登录已过期，或账号已在其他设备登录”，读后清除。
  static Future<void> setSessionEndedNotice() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_kSessionEndedNotice, true);
  }

  static Future<bool> takeSessionEndedNotice() async {
    final prefs = await SharedPreferences.getInstance();
    final value = prefs.getBool(_kSessionEndedNotice) ?? false;
    if (value) await prefs.remove(_kSessionEndedNotice);
    return value;
  }
}
