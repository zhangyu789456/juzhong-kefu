/// 聚众客服 Flutter 原生桌面客户端 —— 入口。
///
/// 启动流程：
/// 1. 初始化窗口（window_manager）：默认 1280×800，标题“聚众客服”。
/// 2. main() 里建唯一的 [AuthState] + [NativeService]（有服务器地址
///    时就建，保证登录页拿到的就是这一个实例，绝不自建）并传给
///    JuzhongApp，下发给登录页 / 工作台 / 设置页——三页共用同一个
///    登录态。旧问题已修：工作台不再新建 AuthState，设置页不再靠
///    restore() 恢复；remember=false 登录时令牌只在 SessionManager
///    的内存存储里，同一 AuthState 内三页都能用。
/// 3. [NativeService] 接线：init()、轮询后 reportConversations、
///    轮询失败 reportPollFailure、有地址后 startConnectivityMonitoring、
///    登录后 setUpdateAdmin；托盘“设置/检查更新/退出”与通知点开会话
///    经 ValueNotifier 发给工作台；更新 toast 由工作台按
///    UpdateToastData 渲染。
/// 4. 未配置服务器地址 → 服务器设置页（/health 校验）；已配置 →
///    尝试 restore() 恢复会话，成功直接进工作台，失败进登录页；
///    登录成功 → 工作台。离线时（ConnectivityMonitor 报告
///    networkDown/serverDown）显示离线页，恢复后自动回工作台。
///
/// 互挤说明（服务端缺口，不伪造）：服务端 finishLogin 不踢其他会话，
/// 互挤只是产品规则、服务端未实现；桌面端不声称已实现互挤，被挤/
/// 过期回登录页只提示“登录已过期，或账号已在其他设备登录，请重新
/// 登录”（AuthState.handleAuthError + 登录页的下线提示标记）。
library;

import 'dart:async';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:window_manager/window_manager.dart';

import 'config/app_config.dart';
import 'native/connectivity_service.dart';
import 'native/hotkey_service.dart';
import 'native/native_service.dart';
import 'native/offline_page.dart';
import 'native/update_service.dart';
import 'state/auth_state.dart';
import 'theme/app_theme.dart';
import 'ui/login_page.dart';
import 'ui/server_setup_page.dart';
import 'ui/settings/local_preferences.dart';
import 'ui/settings/settings_widgets.dart';
import 'ui/workbench_page.dart';

/// 应用内页面（骨架阶段用最简单的状态切换做路由，后续可换 go_router）。
enum AppScreen { serverSetup, login, workbench }

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();

  // 桌面窗口初始化；失败时不阻塞启动（例如无显示环境下跑测试）。
  try {
    await windowManager.ensureInitialized();
    await windowManager.waitUntilReadyToShow(
      const WindowOptions(
        // QQ/微信式小窗登录：先以登录小窗打开，登录后展开工作台大窗。
        size: Size(460, 780),
        minimumSize: Size(420, 600),
        center: true,
        title: '聚众客服',
      ),
      () async {
        await windowManager.show();
        await windowManager.focus();
      },
    );
  } catch (_) {
    // 忽略：无窗口环境下仍可跑逻辑/测试。
  }

  final config = await AppConfig.load();
  // 有服务器地址时立即建共享服务（登录页拿到的就是这一个 AuthState，
  // 不会因 main 的异步启动而自建一个导致令牌分家）。
  AuthState? auth;
  NativeService? native;
  final serverUrl = config.serverUrl;
  if (serverUrl != null) {
    auth = AuthState.create(baseUrl: serverUrl);
    native = NativeService(
      settings: await NativeSettings.load(),
      updateService: DesktopUpdateService(auth.api),
    );
  }
  runApp(JuzhongApp(config: config, auth: auth, native: native));
}

class JuzhongApp extends StatefulWidget {
  const JuzhongApp({super.key, required this.config, this.auth, this.native});

  final AppConfig config;

  /// main() 建好的唯一 AuthState（有服务器地址时非空）。
  final AuthState? auth;

  /// main() 建好的唯一 NativeService（有服务器地址时非空）。
  final NativeService? native;

  @override
  State<JuzhongApp> createState() => _JuzhongAppState();
}

class _JuzhongAppState extends State<JuzhongApp> {
  late AppScreen _screen;
  bool _booting = false;

  /// 唯一的登录态（登录页 / 工作台 / 设置页共用）。
  AuthState? _auth;

  /// 唯一的原生能力门面（托盘 / 通知 / 离线 / 更新流程）。
  NativeService? _native;

  /// 离线状态（ConnectivityMonitor 上报；只在曾经在线后才显示离线页，
  /// 避免启动探测完成前的闪烁）。
  ConnectivityState? _connectivity;
  bool _wasOnline = false;
  int _secondsUntilRetry = 0;
  StreamSubscription<int>? _countdownSub;

  /// 工作台请求通道（main → 工作台）。
  final _openConversationRequest = ValueNotifier<int?>(null);
  final _navRequest = ValueNotifier<int?>(null);
  final _settingsGroupRequest = ValueNotifier<SettingsGroup?>(null);

  @override
  void initState() {
    super.initState();
    _auth = widget.auth;
    _native = widget.native;
    // 未配服务器地址先去设置页，否则接线原生服务并尝试恢复会话。
    _screen = widget.config.serverUrl == null
        ? AppScreen.serverSetup
        : AppScreen.login;
    if (_native != null && _auth != null) {
      _wireNative(_native!);
      _bootWithServer();
    }
  }

  @override
  void dispose() {
    _countdownSub?.cancel();
    _openConversationRequest.dispose();
    _navRequest.dispose();
    _settingsGroupRequest.dispose();
    super.dispose();
  }

  void _go(AppScreen screen) {
    setState(() => _screen = screen);
    _resizeForScreen(screen);
  }

  /// 登录/服务器设置用小窗（QQ/微信式），工作台展开大窗。
  void _resizeForScreen(AppScreen screen) {
    unawaited(() async {
      try {
        if (screen == AppScreen.workbench) {
          await windowManager.setMinimumSize(const Size(960, 600));
          await windowManager.setSize(const Size(1280, 800));
        } else {
          await windowManager.setMinimumSize(const Size(420, 600));
          await windowManager.setSize(const Size(460, 780));
        }
        await windowManager.center();
      } catch (_) {
        // 无窗口环境（测试）忽略。
      }
    }());
  }

  /// 原生服务接线（回调 + init + 快捷键同步 + 离线监控）。
  void _wireNative(NativeService native) {
    native.onOpenConversation = (conversationId) {
      if (conversationId == null) return;
      if (_screen != AppScreen.workbench) _go(AppScreen.workbench);
      _openConversationRequest.value = conversationId;
    };
    native.onShowSettings = () {
      if (_screen != AppScreen.workbench) return;
      _navRequest.value = 6;
    };
    native.onCheckUpdateRequest = () {
      if (_screen != AppScreen.workbench) return;
      _settingsGroupRequest.value = SettingsGroup.update;
    };
    native.onQuitRequest = () async {
      try {
        await windowManager.destroy();
      } catch (_) {
        exit(0);
      }
    };
    native.onConnectivityChanged = (state) {
      if (!mounted) return;
      setState(() {
        _connectivity = state;
        if (state == ConnectivityState.online) {
          _wasOnline = true;
        }
      });
    };
    unawaited(_initNative(native));
  }

  Future<void> _initNative(NativeService native) async {
    await native.init();
    // 快捷键：设置页只写 LocalPreferences 的 'juzhong-hotkey'，
    // NativeSettings 读的是另一把 key（'native_hotkey'）；启动时
    // 把设置页存过的快捷键同步进 NativeService 注册生效。
    await _syncStoredHotkey(native);
    final serverUrl = widget.config.serverUrl;
    if (serverUrl != null) {
      await native.startConnectivityMonitoring(serverUrl);
    }
    _countdownSub?.cancel();
    final monitor = native.connectivityMonitor;
    if (monitor != null) {
      _countdownSub = monitor.countdown.listen((seconds) {
        if (mounted) setState(() => _secondsUntilRetry = seconds);
      });
    }
  }

  /// 把设置页存过的全局快捷键同步进 NativeService（只注册一次）。
  Future<void> _syncStoredHotkey(NativeService native) async {
    try {
      final enabled = await LocalPreferences.readHotkeyEnabled();
      if (!enabled) {
        await native.unregisterHotkey();
        return;
      }
      final stored = await LocalPreferences.readHotkey();
      final config = HotkeyConfig.tryParse(stored);
      if (config == null) return;
      if (config != native.hotkeyConfig) {
        await native.updateHotkey(config);
      }
    } catch (_) {
      // 同步失败不阻塞启动（默认 Ctrl+Alt+J 已在 init 时注册）。
    }
  }

  /// 有服务器地址时：恢复会话，成功直接进工作台，失败进登录页。
  Future<void> _bootWithServer() async {
    if (_booting) return;
    _booting = true;
    final auth = _auth;
    if (auth == null) {
      _booting = false;
      return;
    }
    try {
      // 自动登录关闭时不恢复会话，停在登录页手动登录。
      if (!await LocalPreferences.readAutoLogin()) {
        if (mounted) _go(AppScreen.login);
        return;
      }
      final restored = await auth.restore();
      if (!mounted) return;
      if (restored) {
        _native?.setUpdateAdmin(auth.isAdmin);
        _go(AppScreen.workbench);
      } else {
        _go(AppScreen.login);
      }
    } catch (_) {
      // 恢复失败（如网络不通）时留在登录页，工作台轮询/离线
      // 监控会继续处理；不阻塞启动。
      if (mounted) _go(AppScreen.login);
    } finally {
      _booting = false;
    }
  }

  /// 建共享服务（服务器设置页保存地址后调用；只建一次）。
  Future<void> _ensureServices(String serverUrl) async {
    if (_auth != null && _native != null) return;
    final auth = AuthState.create(baseUrl: serverUrl);
    final native = NativeService(
      settings: await NativeSettings.load(),
      updateService: DesktopUpdateService(auth.api),
    );
    _auth = auth;
    _native = native;
    _wireNative(native);
  }

  /// 换服务器地址后重建共享服务（旧 NativeService 先销毁，
  /// 旧 AuthState 的令牌不跨地址复用；重建后尝试恢复会话）。
  Future<void> _rebuildServices(String serverUrl) async {
    final oldNative = _native;
    _native = null;
    _auth = null;
    _connectivity = null;
    _wasOnline = false;
    await oldNative?.dispose();
    await _ensureServices(serverUrl);
    if (!mounted) return;
    _bootWithServer();
  }

  void _onLoggedIn() {
    _native?.setUpdateAdmin(_auth?.isAdmin ?? false);
    _go(AppScreen.workbench);
  }

  void _onLoggedOut() {
    _native?.setUpdateAdmin(false);
    _go(AppScreen.login);
  }

  /// 是否显示离线页：曾经在线、现在离线、且当前在工作台。
  bool get _showOffline =>
      _screen == AppScreen.workbench &&
      _wasOnline &&
      _connectivity != null &&
      _connectivity != ConnectivityState.online;

  @override
  Widget build(BuildContext context) {
    final auth = _auth;
    final native = _native;
    return MaterialApp(
      title: '聚众客服',
      debugShowCheckedModeBanner: false,
      theme: appTheme(),
      home: _showOffline
          ? OfflinePage(
              state: _connectivity!,
              secondsUntilRetry: _secondsUntilRetry,
              onRetry: () {
                unawaited(native?.connectivityMonitor?.retryNow());
              },
              onChangeServer: () => _go(AppScreen.serverSetup),
            )
          : switch (_screen) {
              AppScreen.serverSetup => ServerSetupPage(
                config: widget.config,
                onSaved: () {
                  final url = widget.config.serverUrl;
                  if (url == null || url.isEmpty) return;
                  if (_auth == null) {
                    unawaited(
                      _ensureServices(url).then((_) {
                        if (mounted) _bootWithServer();
                      }),
                    );
                  } else {
                    unawaited(_rebuildServices(url));
                  }
                },
              ),
              AppScreen.login => LoginPage(
                config: widget.config,
                authState: auth,
                onLoggedIn: _onLoggedIn,
                onGoSetup: () => _go(AppScreen.serverSetup),
              ),
              AppScreen.workbench => WorkbenchPage(
                config: widget.config,
                auth: auth,
                native: native,
                onLoggedOut: _onLoggedOut,
                openConversationRequest: _openConversationRequest,
                navRequest: _navRequest,
                settingsGroupRequest: _settingsGroupRequest,
              ),
            },
    );
  }
}
