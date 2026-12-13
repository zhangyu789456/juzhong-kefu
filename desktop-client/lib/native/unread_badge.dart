/// 任务栏未读角标。
///
/// **Linux 限制（必须如实说明，不要假装系统级角标已生效）：**
/// - GNOME / KDE 任务栏没有 Flutter 可用的通用“应用图标未读角标”接口；
///   Electron 版 `main.js` 的 `updateBadge` 在 Linux 上调
///   `app.setBadgeCount`，在多数 Linux 桌面上同样不显示任何角标
///   （该 API 只在 macOS Dock 上可靠；Windows 靠任务栏图标覆盖图）。
/// - 因此本客户端的未读数走**双通道**，不伪造第三种：
///   1. 窗口标题栏：`(n) 聚众客服`（本文件实现，窗口可见时用户一眼看到）；
///   2. 托盘：右键菜单里的“未读消息：n 条”行（见 [TrayService]；
///      另注意 tray_manager 0.5.3 的 Linux 插件没有 setToolTip，
///      托盘 tooltip 在 Linux 上实际不显示，Windows/macOS 上才有）。
/// - Windows 上如需任务栏覆盖图标，须另做原生 overlay icon（本期不做，
///   见 README“Linux 上受限的原生能力”）；macOS Dock 角标同理留待
///   macOS 平台接入时再做。
library;

import 'package:flutter/foundation.dart';
import 'package:window_manager/window_manager.dart';

/// 生成带未读数的窗口标题：有未读时 `(n) 聚众客服`，无未读时 `聚众客服`。
String formatWindowTitle(int unreadCount) {
  if (unreadCount <= 0) return '聚众客服';
  return '($unreadCount) 聚众客服';
}

/// 未读角标服务接口（标题栏通道 + 托盘通道由 [NativeService] 联动）。
abstract class UnreadBadgeService {
  /// 设置未读数；0 表示清除。更新窗口标题。
  Future<void> setUnreadCount(int count);

  /// 当前未读数。
  int get unreadCount;

  /// 当前窗口标题（便于测试与日志断言）。
  String get currentTitle;
}

/// window_manager 真实实现：改窗口标题。
class WindowUnreadBadgeService implements UnreadBadgeService {
  int _unreadCount = 0;

  @override
  int get unreadCount => _unreadCount;

  @override
  String get currentTitle => formatWindowTitle(_unreadCount);

  @override
  Future<void> setUnreadCount(int count) async {
    _unreadCount = count < 0 ? 0 : count;
    try {
      await windowManager.setTitle(currentTitle);
    } catch (e) {
      // 无窗口环境（如单元测试）下忽略。
      debugPrint('[badge] 设置窗口标题失败：$e');
    }
  }
}

/// 空实现：只记数，不动窗口（用于测试与无窗口环境）。
class NoOpUnreadBadgeService implements UnreadBadgeService {
  int _unreadCount = 0;

  @override
  int get unreadCount => _unreadCount;

  @override
  String get currentTitle => formatWindowTitle(_unreadCount);

  @override
  Future<void> setUnreadCount(int count) async {
    _unreadCount = count < 0 ? 0 : count;
  }
}
