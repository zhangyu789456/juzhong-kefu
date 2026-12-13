/// 原生能力：系统托盘。
///
/// 用 tray_manager 实现（Linux 上基于 AppIndicator / StatusNotifier），
/// 行为对照 Electron 旧客户端 `desktop-client/electron/main.js` 的
/// createTray / updateTray（只对照行为，不抄代码）：
/// - 托盘图标：用 assets 里已有的小聚主形象 `assets/images/mascot-main.png`
///  （384×384 PNG，系统托盘会自行缩放；本项目没有单独的托盘小图标）。
/// - 左键点击托盘图标 → 显示并聚焦主窗口。
/// - 右键菜单：显示主窗口 / 未读消息数（仅展示，不可点）/ 连接状态
///   （仅展示）/ 设置 / 检查更新 / 退出。
/// - 未读数变化时托盘提示（tooltip）更新；离线时 tooltip 追加“（离线）”。
///
/// Linux 限制（见 [UnreadBadgeService]）：GNOME/KDE 任务栏没有 Flutter
/// 可用的系统级未读角标接口，托盘 tooltip + 窗口标题 `(n) 聚众客服`
/// 是本客户端的未读数双通道；不要把托盘 tooltip 宣传成系统角标。
///
/// 另外注意 tray_manager 0.5.3 的 Linux 插件只实现
/// destroy / setIcon / setTitle / setContextMenu 四个方法，
/// **没有 setToolTip**（Windows/macOS 才有）：Linux 下调 setToolTip
/// 会抛 MissingPluginException，本实现会吞掉该异常并只记一次日志，
/// tooltip 因此在 Linux 上实际不显示——未读数在 Linux 上仍通过
/// 窗口标题 `(n) 聚众客服` + 右键菜单里的“未读消息：n 条”行传达。
/// （setTitle 对应 AppIndicator 的 label，会在部分面板上把文字
/// 直接画在图标旁边，Electron 版不这么做，本实现也不用它。）
library;

import 'package:flutter/foundation.dart';
import 'package:tray_manager/tray_manager.dart';
import 'package:window_manager/window_manager.dart';

/// 托盘菜单动作（纯数据模型，与插件无关，便于单元测试）。
enum TrayMenuAction { showWindow, openSettings, checkUpdate, quit }

/// 托盘右键菜单的一项（纯数据，供 [buildTrayMenuItems] 生成、测试断言）。
class TrayMenuItemData {
  final String label;
  final bool enabled;
  final TrayMenuAction? action;

  const TrayMenuItemData({
    required this.label,
    this.enabled = true,
    this.action,
  });

  /// 是否为分隔线。
  bool get isSeparator => label.isEmpty;
}

/// 生成托盘 tooltip（Electron 版 `updateTray` 的同款文案）。
///
/// - 有未读：`聚众客服 - n 条未读`
/// - 离线时追加 `（离线）`；无未读且在线时就是 `聚众客服`。
String buildTrayTooltip({required int unreadCount, required bool online}) {
  final status = online ? '' : '（离线）';
  if (unreadCount > 0) return '聚众客服 - $unreadCount 条未读$status';
  return '聚众客服$status';
}

/// 生成托盘右键菜单项（Electron 版 `updateTray` 的同款菜单结构）。
///
/// [hotkeyLabel] 为全局唤出快捷键的展示文案（如 `Ctrl+Alt+J`），
/// 非空时“显示主窗口”一行会带上它，提醒用户可以按快捷键唤出窗口。
List<TrayMenuItemData> buildTrayMenuItems({
  required int unreadCount,
  required bool online,
  String hotkeyLabel = '',
}) {
  return [
    TrayMenuItemData(
      label: hotkeyLabel.isEmpty
          ? '显示主窗口'
          : '显示主窗口 ($hotkeyLabel)',
      action: TrayMenuAction.showWindow,
    ),
    TrayMenuItemData(
      label: unreadCount > 0 ? '未读消息：$unreadCount 条' : '暂无未读消息',
      enabled: false,
    ),
    TrayMenuItemData(
      label: '状态：${online ? '已连接' : '离线'}',
      enabled: false,
    ),
    const TrayMenuItemData(label: ''),
    const TrayMenuItemData(label: '设置', action: TrayMenuAction.openSettings),
    const TrayMenuItemData(
      label: '检查更新…',
      action: TrayMenuAction.checkUpdate,
    ),
    const TrayMenuItemData(label: ''),
    const TrayMenuItemData(label: '退出', action: TrayMenuAction.quit),
  ];
}

/// 系统托盘操作接口。
abstract class TrayService {  /// 初始化托盘图标与菜单；已初始化时再次调用应为 no-op。
  Future<void> init();

  /// 设置未读数；0 表示清除。只更新 tooltip 与菜单，不改图标本身
  /// （Linux 任务栏角标支持有限，见本文件头注释）。
  Future<void> setUnreadCount(int count);

  /// 设置连接状态；离线时 tooltip 与菜单追加离线标记。
  Future<void> setOnline(bool online);

  /// 设置托盘菜单里“显示主窗口”一行带的快捷键提示
  /// （如 `Ctrl+Alt+J`；空串表示不显示）。
  Future<void> setHotkeyLabel(String label);

  /// 当前未读数（供菜单/提示复用）。
  int get unreadCount;

  /// 当前是否在线。
  bool get online;

  /// 托盘是否真实可用（无托盘宿主的无头环境下为 false）。
  bool get isAvailable;

  /// 点击托盘图标 / 菜单“显示主窗口”时调用（由接入方实现显示窗口）。
  void Function()? onShowWindow;

  /// 菜单“设置”被点时调用（由接入方打开设置页）。
  void Function()? onOpenSettings;

  /// 菜单“检查更新…”被点时调用（由接入方走 [DesktopUpdateService]）。
  void Function()? onCheckUpdate;

  /// 菜单“退出”被点时调用（由接入方执行真正的退出流程）。
  void Function()? onQuit;

  /// 销毁托盘图标。
  Future<void> dispose();
}

/// tray_manager 真实实现。
class SystemTrayService with TrayListener implements TrayService {
  SystemTrayService();

  /// 托盘图标：assets 里已有的小聚主形象（tray_manager 会按
  /// `data/flutter_assets/<path>` 解析打包后的路径）。
  static const String trayIconAsset = 'assets/images/mascot-main.png';

  bool _initialized = false;
  bool _available = false;

  /// Linux 下 setToolTip 不存在（见文件头注释）：第一次失败后不再尝试，
  /// 避免每次轮询都打一条日志。
  bool _tooltipSupported = true;

  int _unreadCount = 0;
  bool _online = true;
  String _hotkeyLabel = '';

  @override
  int get unreadCount => _unreadCount;

  @override
  bool get online => _online;

  @override
  bool get isAvailable => _available;

  @override
  void Function()? onShowWindow;

  @override
  void Function()? onOpenSettings;

  @override
  void Function()? onCheckUpdate;

  @override
  void Function()? onQuit;

  @override
  Future<void> init() async {
    if (_initialized) return;
    _initialized = true;
    try {
      trayManager.addListener(this);
      await trayManager.setIcon(trayIconAsset);
      await _refresh();
      _available = true;
    } catch (e) {
      // 无托盘宿主（如纯 Xvfb 无面板环境）时不阻塞启动；
      // tooltip/菜单的更新仍走本地状态，待有宿主时下次 init 生效。
      debugPrint('[tray] 托盘初始化失败（当前环境可能无系统托盘宿主）：$e');
      _available = false;
    }
  }

  @override
  Future<void> setUnreadCount(int count) async {
    _unreadCount = count < 0 ? 0 : count;
    await _refresh();
  }

  @override
  Future<void> setOnline(bool online) async {
    _online = online;
    await _refresh();
  }

  @override
  Future<void> setHotkeyLabel(String label) async {
    _hotkeyLabel = label;
    await _refresh();
  }

  Future<void> _refresh() async {
    if (!_initialized || !_available) return;
    // tooltip 与菜单分开 try/catch：Linux 下 setToolTip 不存在，
    // 绝不能让它抛错挡住 setContextMenu（右键菜单）。
    if (_tooltipSupported) {
      try {
        await trayManager.setToolTip(
          buildTrayTooltip(unreadCount: _unreadCount, online: _online),
        );
      } catch (e) {
        _tooltipSupported = false;
        debugPrint('[tray] 托盘 tooltip 不可用（Linux AppIndicator 无此接口）：$e');
      }
    }
    try {
      await trayManager.setContextMenu(
        Menu(
          items: buildTrayMenuItems(
            unreadCount: _unreadCount,
            online: _online,
            hotkeyLabel: _hotkeyLabel,
          ).map(_toMenuItem).toList(),
        ),
      );
    } catch (e) {
      debugPrint('[tray] 托盘菜单刷新失败：$e');
      _available = false;
    }
  }

  MenuItem _toMenuItem(TrayMenuItemData data) {
    if (data.isSeparator) return MenuItem.separator();
    return MenuItem(
      key: data.action?.name,
      label: data.label,
      disabled: !data.enabled,
      onClick: data.action == null
          ? null
          : (_) => _handleAction(data.action!),
    );
  }

  void _handleAction(TrayMenuAction action) {
    switch (action) {
      case TrayMenuAction.showWindow:
        onShowWindow?.call();
      case TrayMenuAction.openSettings:
        onOpenSettings?.call();
      case TrayMenuAction.checkUpdate:
        onCheckUpdate?.call();
      case TrayMenuAction.quit:
        onQuit?.call();
    }
  }

  /// 左键点击托盘图标 → 显示主窗口（Electron 版 createTray 同款行为）。
  @override
  void onTrayIconMouseDown() {
    onShowWindow?.call();
  }

  @override
  Future<void> dispose() async {
    if (!_initialized) return;
    _initialized = false;
    trayManager.removeListener(this);
    try {
      await trayManager.destroy();
    } catch (_) {
      // 托盘已随环境消失时忽略。
    }
  }
}

/// 关闭窗口时最小化到托盘的窗口监听器。
///
/// 接入方式（由 main.dart 接入，本文件只提供能力，不改 main.dart）：
/// ```dart
/// final trayHandler = TrayWindowHandler(
///   minimizeToTray: () => nativeService.minimizeToTray,
///   onHideToTray: () => windowManager.hide(),
/// );
/// windowManager.addListener(trayHandler);
/// await windowManager.setPreventClose(true);
/// ```
/// `setPreventClose(true)` 后点关闭按钮会触发 [onWindowClose] 而不是
/// 真正关闭；本监听器在“最小化到托盘开启”时隐藏窗口，否则放行关闭
/// （调用 [windowManager.destroy] 完成真正关闭）。
class TrayWindowHandler with WindowListener {
  TrayWindowHandler({
    required this.minimizeToTray,
    required this.onHideToTray,
    required this.onRealClose,
  });

  /// 当前是否开启“关闭时最小化到托盘”（默认开，由设置页开关控制）。
  final bool Function() minimizeToTray;

  /// 最小化到托盘时执行的操作（一般为 `windowManager.hide()`）。
  final Future<void> Function() onHideToTray;

  /// 真正关闭时执行的操作（一般为 `windowManager.destroy()`）。
  final Future<void> Function() onRealClose;

  @override
  void onWindowClose() async {
    if (minimizeToTray()) {
      await onHideToTray();
    } else {
      await onRealClose();
    }
  }
}

/// 空实现：什么都不做，用于无托盘环境与测试。
class NoOpTrayService implements TrayService {
  int _unreadCount = 0;
  bool _online = true;

  @override
  int get unreadCount => _unreadCount;

  @override
  bool get online => _online;

  @override
  bool get isAvailable => false;

  @override
  void Function()? onShowWindow;

  @override
  void Function()? onOpenSettings;

  @override
  void Function()? onCheckUpdate;

  @override
  void Function()? onQuit;

  @override
  Future<void> init() async {}

  @override
  Future<void> setUnreadCount(int count) async {
    _unreadCount = count < 0 ? 0 : count;
  }

  @override
  Future<void> setOnline(bool online) async {
    _online = online;
  }

  @override
  Future<void> setHotkeyLabel(String label) async {
    // 空实现：不记快捷键提示。
  }

  @override
  Future<void> dispose() async {}
}

/// 显示主窗口的默认动作（供 [NativeService] 与接入方复用）：
/// 已最小化时先恢复，再显示并聚焦。
Future<void> showMainWindow() async {
  try {
    if (await windowManager.isMinimized()) {
      await windowManager.restore();
    }
    await windowManager.show();
    await windowManager.focus();
  } catch (e) {
    debugPrint('[tray] 显示主窗口失败：$e');
  }
}
