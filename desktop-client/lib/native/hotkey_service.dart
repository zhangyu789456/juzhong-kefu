/// 全局快捷键：按快捷键唤出主窗口（托盘三件套之一）。
///
/// 用 hotkey_manager 0.2.3 实现（Linux 走 keybinder-3.0 的 X11 抓取，
/// 本项目 Flutter 3.35.7 只能用 0.2.x；0.3.0+ 要求 Flutter 3.47+）。
/// 行为对照 RESEARCH.md §八建议 3（只借鉴“全局快捷键唤出窗口”的思路，
/// 不抄任何一家的文案、按键或实现细节）：
/// - 默认快捷键：Ctrl+Alt+J（J = 聚众的 J），唤出主窗口
///   （窗口已显示时聚焦，已隐藏/最小化到托盘时恢复显示）；
/// - 快捷键本身可在设置里自定义：设置 UI 由登录与设置同事做，
///   本文件负责注册与生效（[HotkeyService.updateHotkey] + 持久化，
///   见 [NativeSettings.hotkey]）；
/// - 注册失败（例如原生 Wayland 下无 X11 抓取、按键已被别的程序占用）
///   时不阻塞启动，[isAvailable] 为 false，调用方据此在设置页提示。
///
/// Linux 限制（必须如实说明）：
/// - X11（含 XWayland）下可用；原生 Wayland 下 keybinder 无法抓取，
///   须走 `org.freedesktop.portal.GlobalShortcuts`，本插件 0.2.x
///   不支持该路径，Wayland 会话里快捷键注册失败、托盘菜单与设置页
///   应提示“当前桌面不支持全局快捷键”，不要假装已生效。
/// - 按键冲突时注册失败，同样只记日志、不弹错。
library;

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:hotkey_manager/hotkey_manager.dart';

/// 快捷键配置（纯数据，可持久化、可单元测试）。
class HotkeyConfig {
  const HotkeyConfig({
    this.control = false,
    this.alt = false,
    this.shift = false,
    this.meta = false,
    required this.key,
  });

  /// 默认唤出快捷键：Ctrl+Alt+J。
  static const HotkeyConfig defaultShowWindow = HotkeyConfig(
    control: true,
    alt: true,
    key: PhysicalKeyboardKey.keyJ,
  );

  final bool control;
  final bool alt;
  final bool shift;
  final bool meta;

  /// 主键（字母/数字/F1–F12/少量符号键）。
  final PhysicalKeyboardKey key;

  /// 修饰键（按固定顺序 control/alt/shift/meta）。
  List<HotKeyModifier> get modifiers {
    final result = <HotKeyModifier>[];
    if (control) result.add(HotKeyModifier.control);
    if (alt) result.add(HotKeyModifier.alt);
    if (shift) result.add(HotKeyModifier.shift);
    if (meta) result.add(HotKeyModifier.meta);
    return result;
  }

  /// 持久化格式：`ctrl+alt+j`（全小写，`+` 连接，修饰键在前）。
  String toStorageString() {
    final parts = <String>[];
    if (control) parts.add('ctrl');
    if (alt) parts.add('alt');
    if (shift) parts.add('shift');
    if (meta) parts.add('meta');
    parts.add(_keyStorageName(key));
    return parts.join('+');
  }

  /// 展示格式：`Ctrl+Alt+J`。
  String get displayLabel {
    return toStorageString()
        .split('+')
        .map((s) => s.isEmpty ? s : '${s[0].toUpperCase()}${s.substring(1)}')
        .join('+');
  }

  /// 转 hotkey_manager 的 HotKey（系统级）。
  HotKey toHotKey() => HotKey(
    key: key,
    modifiers: modifiers,
    scope: HotKeyScope.system,
  );

  /// 解析持久化格式；格式不对或主键不在支持范围时返回 null。
  static HotkeyConfig? tryParse(String raw) {
    final parts = raw
        .trim()
        .toLowerCase()
        .split('+')
        .map((s) => s.trim())
        .where((s) => s.isNotEmpty)
        .toList();
    if (parts.isEmpty) return null;
    var control = false;
    var alt = false;
    var shift = false;
    var meta = false;
    for (final part in parts.sublist(0, parts.length - 1)) {
      switch (part) {
        case 'ctrl' || 'control':
          control = true;
        case 'alt':
          alt = true;
        case 'shift':
          shift = true;
        case 'meta' || 'super' || 'win':
          meta = true;
        default:
          return null;
      }
    }
    final key = _keyFromStorageName(parts.last);
    if (key == null) return null;
    // 至少要有一个修饰键，避免单字母键抢占正常输入。
    if (!control && !alt && !shift && !meta) return null;
    return HotkeyConfig(
      control: control,
      alt: alt,
      shift: shift,
      meta: meta,
      key: key,
    );
  }

  @override
  bool operator ==(Object other) =>
      other is HotkeyConfig &&
      other.control == control &&
      other.alt == alt &&
      other.shift == shift &&
      other.meta == meta &&
      other.key == key;

  @override
  int get hashCode => Object.hash(control, alt, shift, meta, key);
}

/// 支持的主键名 → PhysicalKeyboardKey（字母/数字/F1–F12/常用符号键）。
PhysicalKeyboardKey? _keyFromStorageName(String name) {
  if (name.length == 1) {
    final code = name.codeUnitAt(0);
    if (code >= 97 && code <= 122) {
      // a–z。
      return _letterKeys[name];
    }
    if (code >= 48 && code <= 57) {
      // 0–9。
      return _digitKeys[name];
    }
  }
  return _namedKeys[name];
}

String _keyStorageName(PhysicalKeyboardKey key) {
  for (final entry in _letterKeys.entries) {
    if (entry.value == key) return entry.key;
  }
  for (final entry in _digitKeys.entries) {
    if (entry.value == key) return entry.key;
  }
  for (final entry in _namedKeys.entries) {
    if (entry.value == key) return entry.key;
  }
  // 兜底：用 debugName（如 "Key J" → "j"）。
  final debugName = key.debugName ?? '';  final match = RegExp(r'Key (\w+)').firstMatch(debugName);
  if (match != null) return match.group(1)!.toLowerCase();
  return debugName.toLowerCase();
}

/// 字母键常量（按 a–z 顺序，与 USB HID 用量一一对应）。
const List<PhysicalKeyboardKey> _letterKeyConstants = [
  PhysicalKeyboardKey.keyA,
  PhysicalKeyboardKey.keyB,
  PhysicalKeyboardKey.keyC,
  PhysicalKeyboardKey.keyD,
  PhysicalKeyboardKey.keyE,
  PhysicalKeyboardKey.keyF,
  PhysicalKeyboardKey.keyG,
  PhysicalKeyboardKey.keyH,
  PhysicalKeyboardKey.keyI,
  PhysicalKeyboardKey.keyJ,
  PhysicalKeyboardKey.keyK,
  PhysicalKeyboardKey.keyL,
  PhysicalKeyboardKey.keyM,
  PhysicalKeyboardKey.keyN,
  PhysicalKeyboardKey.keyO,
  PhysicalKeyboardKey.keyP,
  PhysicalKeyboardKey.keyQ,
  PhysicalKeyboardKey.keyR,
  PhysicalKeyboardKey.keyS,
  PhysicalKeyboardKey.keyT,
  PhysicalKeyboardKey.keyU,
  PhysicalKeyboardKey.keyV,
  PhysicalKeyboardKey.keyW,
  PhysicalKeyboardKey.keyX,
  PhysicalKeyboardKey.keyY,
  PhysicalKeyboardKey.keyZ,
];

/// 数字键常量（按 0–9 顺序）。
const List<PhysicalKeyboardKey> _digitKeyConstants = [
  PhysicalKeyboardKey.digit0,
  PhysicalKeyboardKey.digit1,
  PhysicalKeyboardKey.digit2,
  PhysicalKeyboardKey.digit3,
  PhysicalKeyboardKey.digit4,
  PhysicalKeyboardKey.digit5,
  PhysicalKeyboardKey.digit6,
  PhysicalKeyboardKey.digit7,
  PhysicalKeyboardKey.digit8,
  PhysicalKeyboardKey.digit9,
];

final Map<String, PhysicalKeyboardKey> _letterKeys = {
  for (var i = 0; i < 26; i++)
    String.fromCharCode(97 + i): _letterKeyConstants[i],
};

final Map<String, PhysicalKeyboardKey> _digitKeys = {
  for (var i = 0; i < 10; i++) '$i': _digitKeyConstants[i],
};

final Map<String, PhysicalKeyboardKey> _namedKeys = {
  'f1': PhysicalKeyboardKey.f1,
  'f2': PhysicalKeyboardKey.f2,
  'f3': PhysicalKeyboardKey.f3,
  'f4': PhysicalKeyboardKey.f4,
  'f5': PhysicalKeyboardKey.f5,
  'f6': PhysicalKeyboardKey.f6,
  'f7': PhysicalKeyboardKey.f7,
  'f8': PhysicalKeyboardKey.f8,
  'f9': PhysicalKeyboardKey.f9,
  'f10': PhysicalKeyboardKey.f10,
  'f11': PhysicalKeyboardKey.f11,
  'f12': PhysicalKeyboardKey.f12,
  'space': PhysicalKeyboardKey.space,
  'tab': PhysicalKeyboardKey.tab,
  'escape': PhysicalKeyboardKey.escape,
  'enter': PhysicalKeyboardKey.enter,
  'backquote': PhysicalKeyboardKey.backquote,
  'minus': PhysicalKeyboardKey.minus,
  'equal': PhysicalKeyboardKey.equal,
  'bracketleft': PhysicalKeyboardKey.bracketLeft,
  'bracketright': PhysicalKeyboardKey.bracketRight,
  'backslash': PhysicalKeyboardKey.backslash,
  'semicolon': PhysicalKeyboardKey.semicolon,
  'quote': PhysicalKeyboardKey.quote,
  'comma': PhysicalKeyboardKey.comma,
  'period': PhysicalKeyboardKey.period,
  'slash': PhysicalKeyboardKey.slash,
};

/// 全局快捷键服务接口。
abstract class HotkeyService {
  /// 注册唤出快捷键；已注册时先注销旧的再注册新的。
  /// 注册失败（Wayland/按键冲突等）时不抛错，[isAvailable] 为 false。
  Future<void> register(
    HotkeyConfig config, {
    required void Function() onPressed,
  });

  /// 换一个快捷键（注销旧的、注册新的；调用方负责持久化新配置）。
  Future<void> updateHotkey(
    HotkeyConfig config, {
    required void Function() onPressed,
  });

  /// 注销当前快捷键。
  Future<void> unregister();

  /// 当前注册的配置（未注册时为 null）。
  HotkeyConfig? get current;

  /// 快捷键是否真实可用（注册成功为 true；Wayland/冲突时为 false）。
  bool get isAvailable;

  Future<void> dispose();
}

/// hotkey_manager 真实实现。
class SystemHotkeyService implements HotkeyService {
  HotKey? _registered;
  HotkeyConfig? _current;
  bool _available = false;

  @override
  Future<void> updateHotkey(
    HotkeyConfig config, {
    required void Function() onPressed,
  }) async {
    await register(config, onPressed: onPressed);
  }

  @override
  HotkeyConfig? get current => _current;

  @override
  bool get isAvailable => _available;

  @override
  Future<void> register(
    HotkeyConfig config, {
    required void Function() onPressed,
  }) async {
    await unregister();
    try {
      final hotKey = config.toHotKey();
      await hotKeyManager.register(
        hotKey,
        keyDownHandler: (_) => onPressed(),
      );
      _registered = hotKey;
      _current = config;
      _available = true;
    } catch (e) {
      // Wayland 下无 X11 抓取、按键已被占用等：不阻塞启动，只记日志。
      _available = false;
      _current = null;
      debugPrint('[hotkey] 全局快捷键注册失败（${config.displayLabel}）：$e');
    }
  }

  @override
  Future<void> unregister() async {
    final registered = _registered;
    _registered = null;
    _current = null;
    _available = false;
    if (registered == null) return;
    try {
      await hotKeyManager.unregister(registered);
    } catch (e) {
      debugPrint('[hotkey] 注销快捷键失败：$e');
    }
  }

  @override
  Future<void> dispose() async {
    await unregister();
  }
}

/// 空实现：什么都不做，用于无快捷键环境与测试。
class NoOpHotkeyService implements HotkeyService {
  HotkeyConfig? _current;

  @override
  Future<void> updateHotkey(
    HotkeyConfig config, {
    required void Function() onPressed,
  }) async {
    await register(config, onPressed: onPressed);
  }

  @override
  HotkeyConfig? get current => _current;

  @override
  bool get isAvailable => false;

  @override
  Future<void> register(
    HotkeyConfig config, {
    required void Function() onPressed,
  }) async {
    _current = config;
  }

  @override
  Future<void> unregister() async {
    _current = null;
  }

  @override
  Future<void> dispose() async {}
}
