/// 原生能力门面：托盘 / 通知 / 角标 / 离线重连 / 开机自启 / 在线更新
/// 的统一入口。
///
/// 接入说明（本文件只提供能力，main.dart / 工作台由负责同事接入，
/// 本任务不改 main.dart 与 lib/ui/）：
/// ```dart
/// final native = NativeService();
/// await native.init();                       // 启动时调一次
/// native.onOpenConversation = (id) { /* 工作台选中该会话 */ };
/// native.onShowSettings = () { /* 打开设置页 */ };
/// native.onCheckUpdateRequest = () { /* 打开设置页的更新区并检查 */ };
/// native.onQuitRequest = () { /* 保存状态后退出 */ };
/// // 工作台每次轮询成功后：
/// await native.reportConversations(conversations, windowFocused: focused);
/// // 工作台轮询失败时：
/// await native.reportPollFailure();
/// // 有服务器地址后：
/// await native.startConnectivityMonitoring(serverUrl);
/// ```
///
/// 未读通知的判定完全复用 Electron 版 `pollOnce` 的口径：
/// 演示数据不进角标、不弹通知；只有未读数增加才弹；窗口在前台时不弹。
library;

export 'native_settings.dart';

import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:window_manager/window_manager.dart';

import '../models/conversation.dart';
import 'autostart_service.dart';
import 'connectivity_service.dart';
import 'hotkey_service.dart';
import 'native_settings.dart';
import 'notification_service.dart';
import 'tray_service.dart';
import 'unread_badge.dart';
import 'update_flow.dart';
import 'update_service.dart';

/// 原生能力门面。
class NativeService {
  NativeService({
    TrayService? tray,
    NotificationService? notifications,
    UnreadBadgeService? badge,
    AutostartService? autostart,
    HotkeyService? hotkey,
    DesktopUpdateService? updateService,
    MessageNotificationPolicy? notificationPolicy,
    NativeSettings? settings,
  }) : _tray = tray ?? SystemTrayService(),
       _notifications = notifications ?? SystemNotificationService(),
       _badge = badge ?? WindowUnreadBadgeService(),
       _autostart = autostart ?? LinuxAutostartService(),
       _hotkey = hotkey ?? SystemHotkeyService(),
       _updateService = updateService,
       _policy = notificationPolicy ?? MessageNotificationPolicy(),
       _settings = settings,
       _updateFlow = updateService == null
           ? null
           : ServerUpdateFlow(
               updateService,
               isAdmin: false,
               settings: settings,
             );

  final TrayService _tray;
  final NotificationService _notifications;
  final UnreadBadgeService _badge;
  final AutostartService _autostart;
  final HotkeyService _hotkey;
  final DesktopUpdateService? _updateService;
  final MessageNotificationPolicy _policy;
  final NativeSettings? _settings;

  /// 服务端更新流程（后台下载 + toast + 立即重启；无 updateService 时为 null）。
  final ServerUpdateFlow? _updateFlow;

  ConnectivityMonitor? _connectivityMonitor;
  TrayWindowHandler? _trayWindowHandler;
  bool _initialized = false;

  /// 上次各会话未读数（用于发现“未读增加”，Electron 版 prevUnreadByConv 同款）。
  final Map<int, int> _prevUnreadByConv = {};

  /// 点通知时调用：传被点通知对应的会话 id（聚合通知传 null），
  /// 由工作台选中该会话；门面会先把窗口显示出来。
  void Function(int? conversationId)? onOpenConversation;

  /// 托盘菜单“设置”被点时调用。
  void Function()? onShowSettings;

  /// 托盘菜单“检查更新…”被点时调用。
  void Function()? onCheckUpdateRequest;

  /// 托盘菜单“退出”被点时调用（由接入方执行真正的退出流程）。
  void Function()? onQuitRequest;

  /// 离线状态变化时调用（接入方据此切离线页 / 回工作台）。
  void Function(ConnectivityState state)? onConnectivityChanged;

  TrayService get tray => _tray;
  NotificationService get notifications => _notifications;
  UnreadBadgeService get badge => _badge;
  AutostartService get autostart => _autostart;
  HotkeyService get hotkeyService => _hotkey;
  DesktopUpdateService? get updateService => _updateService;

  /// 服务端更新流程（后台下载 + toast + 立即重启；见 update_flow.dart）。
  ServerUpdateFlow? get updateFlow => _updateFlow;

  ConnectivityMonitor? get connectivityMonitor => _connectivityMonitor;

  /// 新消息通知开关（默认开；未加载 [NativeSettings] 时默认开）。
  bool get notificationsEnabled => _settings?.notificationsEnabled ?? true;

  /// 关闭窗口时最小化到托盘（默认开；未加载 [NativeSettings] 时默认开）。
  bool get minimizeToTray => _settings?.minimizeToTray ?? true;

  /// 当前全局唤出快捷键（默认 Ctrl+Alt+J；未加载设置时返回默认值）。
  HotkeyConfig get hotkeyConfig =>
      _settings?.hotkey ?? HotkeyConfig.defaultShowWindow;

  /// 登录/登出后调用：更新流程是否按管理员算（决定能否点“立即更新”）。
  void setUpdateAdmin(bool value) {
    _updateFlow?.isAdmin = value;
  }

  /// 换一个全局唤出快捷键（注销旧的、注册新的并持久化；设置页调用）。
  /// 注册失败时不抛错（[HotkeyService.isAvailable] 为 false，
  /// 设置页据此提示“当前桌面不支持全局快捷键”）。
  Future<void> updateHotkey(HotkeyConfig config) async {
    await _settings?.setHotkey(config);
    await _hotkey.register(
      config,
      onPressed: () => unawaited(showMainWindow()),
    );
    await _tray.setHotkeyLabel(config.displayLabel);
  }

  /// 注销全局唤出快捷键（设置页关掉快捷键开关时调用）。
  Future<void> unregisterHotkey() async {
    await _hotkey.unregister();
  }

  /// 初始化托盘、通知、快捷键与关闭拦截；已初始化时再次调用为 no-op。
  Future<void> init() async {
    if (_initialized) return;
    _initialized = true;

    _tray.onShowWindow = () => unawaited(showMainWindow());
    _tray.onOpenSettings = () => onShowSettings?.call();
    _tray.onCheckUpdate = () => onCheckUpdateRequest?.call();
    _tray.onQuit = () => onQuitRequest?.call();
    await _tray.init();
    await _tray.setHotkeyLabel(hotkeyConfig.displayLabel);

    _notifications.onNotificationTap = (conversationId) async {
      await showMainWindow();
      onOpenConversation?.call(conversationId);
    };
    await _notifications.init();
    await _notifications.setEnabled(notificationsEnabled);

    // 全局快捷键唤出主窗口（默认 Ctrl+Alt+J，可自定义；注册失败不阻塞启动）。
    await _hotkey.register(
      hotkeyConfig,
      onPressed: () => unawaited(showMainWindow()),
    );

    // 恢复上次未完成的“已下载、待安装”（退出重开后 toast 再次出现）。
    await _updateFlow?.restorePending();

    // 关闭窗口时最小化到托盘（可配置，默认开；真正退出只在托盘菜单里）。
    try {
      _trayWindowHandler = TrayWindowHandler(
        minimizeToTray: () => minimizeToTray,
        onHideToTray: () async => windowManager.hide(),
        onRealClose: () async => windowManager.destroy(),
      );
      windowManager.addListener(_trayWindowHandler!);
      await windowManager.setPreventClose(true);
    } catch (e) {
      debugPrint('[native] 关闭拦截初始化失败（无窗口环境时正常）：$e');
    }
  }

  /// 设置未读数：同步更新托盘提示与窗口标题（双通道）。
  Future<void> setUnreadCount(int count) async {
    await _tray.setUnreadCount(count);
    await _badge.setUnreadCount(count);
  }

  /// 工作台每次轮询成功后调用：更新角标/托盘，发现新增未读时弹通知。
  ///
  /// - 演示数据（`isDemo`）不进角标、不弹通知（Electron 同款口径）；
  /// - 只有未读数增加的会话才计入通知；窗口在前台（[windowFocused]）
  ///   或通知开关关了、或服务端 `notifyMessage` 关了
  ///   （[notifyMessageEnabled]，默认 true）时不弹通知；
  /// - 去重/节流见 [MessageNotificationPolicy]。
  Future<void> reportConversations(
    List<Conversation> conversations, {
    required bool windowFocused,
    bool notifyMessageEnabled = true,
  }) async {
    var total = 0;
    final changed = <({int id, String visitorName, String lastMessage, int delta})>[];
    final next = <int, int>{};
    for (final c in conversations) {
      if (c.isDemo) continue;
      total += c.unread;
      next[c.id] = c.unread;
      final before = _prevUnreadByConv[c.id] ?? 0;
      if (c.unread > before) {
        changed.add((
          id: c.id,
          visitorName: c.visitorName.isEmpty ? '访客' : c.visitorName,
          lastMessage: c.lastMessage,
          delta: c.unread - before,
        ));
      }
    }
    _prevUnreadByConv
      ..clear()
      ..addAll(next);

    await setUnreadCount(total);
    await _tray.setOnline(true);

    if (changed.isEmpty ||
        windowFocused ||
        !notificationsEnabled ||
        !notifyMessageEnabled) {
      return;
    }
    final notifiable = changed
        .where(
          (c) => _policy.shouldNotify(
            conversationId: c.id,
            lastMessage: c.lastMessage,
          ),
        )
        .toList();
    if (notifiable.isEmpty) return;
    final (title: title, body: body) = buildNewMessageNotification(
      changed: notifiable
          .map(
            (c) => (
              visitorName: c.visitorName,
              lastMessage: c.lastMessage,
              delta: c.delta,
            ),
          )
          .toList(),
      totalUnread: total,
    );
    final conversationId = notifiable.length == 1 ? notifiable.first.id : null;
    await _notifications.showNewMessage(
      title: title,
      body: body,
      conversationId: conversationId,
    );
    for (final c in notifiable) {
      _policy.recordShown(conversationId: c.id, lastMessage: c.lastMessage);
    }
  }

  /// 工作台轮询失败时调用：托盘标离线，并启动离线探测/自动重连。
  Future<void> reportPollFailure() async {
    await _tray.setOnline(false);
    await _connectivityMonitor?.reportFailure();
  }

  /// 开始离线监控（有服务器地址后调用；恢复后通过 [onConnectivityChanged]
  /// 通知接入方回到工作台）。
  Future<void> startConnectivityMonitoring(String serverUrl) async {
    await stopConnectivityMonitoring();
    final monitor = ConnectivityMonitor(baseUrl: serverUrl);
    _connectivityMonitor = monitor;
    monitor.onStateChanged.listen((state) {
      unawaited(_tray.setOnline(state == ConnectivityState.online));
      onConnectivityChanged?.call(state);
    });
    await monitor.start();
  }

  /// 停止离线监控（回到工作台正常轮询后调用）。
  Future<void> stopConnectivityMonitoring() async {
    await _connectivityMonitor?.dispose();
    _connectivityMonitor = null;
  }

  /// 显示主窗口（托盘点击 / 点通知时用）。
  Future<void> showWindow() => showMainWindow();

  // ---------------- 开机自启（Linux，默认关） ----------------

  /// 开启开机自启（写 ~/.config/autostart/juzhong-kefu.desktop）。
  Future<void> enableAutostart() => _autostart.enable();

  /// 关闭开机自启。
  Future<void> disableAutostart() => _autostart.disable();

  /// 当前是否已开启开机自启。
  Future<bool> isAutostartEnabled() => _autostart.isEnabled();

  // ---------------- 在线更新（只针对服务端部署包，G6） ----------------

  /// 检查服务端更新（见 [DesktopUpdateService.checkServerUpdate]）。
  Future<ServerUpdateCheck> checkServerUpdate({required bool isAdmin}) {
    final service = _updateService;
    if (service == null) {
      throw StateError('NativeService 未配置 DesktopUpdateService，无法检查更新');
    }
    return service.checkServerUpdate(isAdmin: isAdmin);
  }

  /// 执行服务端更新，仅管理员（见 [DesktopUpdateService.applyServerUpdate]）。
  Future<ServerUpdateApplyResult> applyServerUpdate({
    required bool isAdmin,
    String? version,
  }) {
    final service = _updateService;
    if (service == null) {
      throw StateError('NativeService 未配置 DesktopUpdateService，无法执行更新');
    }
    return service.applyServerUpdate(isAdmin: isAdmin, version: version);
  }

  /// 销毁：移除窗口监听、注销快捷键、销毁托盘、清理通知与监控器。
  Future<void> dispose() async {
    if (_trayWindowHandler != null) {
      try {
        windowManager.removeListener(_trayWindowHandler!);
      } catch (_) {
        // 无窗口环境时忽略。
      }
      _trayWindowHandler = null;
    }
    await stopConnectivityMonitoring();
    await _hotkey.dispose();
    await _notifications.dispose();
    await _tray.dispose();
    _initialized = false;
  }
}
