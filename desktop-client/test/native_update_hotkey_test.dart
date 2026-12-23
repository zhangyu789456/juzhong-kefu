/// 全局快捷键与服务端更新流程（后台下载 + toast + 立即重启）的单元测试。
///
/// 只测纯逻辑与状态机（fake 快捷键服务 + MockClient 假服务端），
/// 不依赖真实 X11 抓取、不调真实服务器。
library;

import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:juzhong_kefu/api/actions.dart';
import 'package:juzhong_kefu/api/api_client.dart';
import 'package:juzhong_kefu/api/token_storage.dart';
import 'package:juzhong_kefu/native/autostart_service.dart';
import 'package:juzhong_kefu/native/hotkey_service.dart';
import 'package:juzhong_kefu/native/native_service.dart';
import 'package:juzhong_kefu/native/notification_service.dart';
import 'package:juzhong_kefu/native/tray_service.dart';
import 'package:juzhong_kefu/native/unread_badge.dart';
import 'package:juzhong_kefu/native/update_flow.dart';
import 'package:juzhong_kefu/native/update_service.dart';

/// 测试用内存令牌存储。
class FakeTokenStorage implements TokenStorage {
  String? token;

  FakeTokenStorage([this.token]);

  @override
  Future<String?> readToken() async => token;

  @override
  Future<void> writeToken(String value) async {
    token = value;
  }

  @override
  Future<void> clearToken() async {
    token = null;
  }
}

/// 测试用快捷键服务：只记录注册调用，不碰 X11。
class FakeHotkeyService implements HotkeyService {
  final List<HotkeyConfig> registered = [];
  void Function()? pressed;

  @override
  HotkeyConfig? current;

  @override
  bool get isAvailable => true;

  @override
  Future<void> register(
    HotkeyConfig config, {
    required void Function() onPressed,
  }) async {
    registered.add(config);
    pressed = onPressed;
    current = config;
  }

  @override
  Future<void> updateHotkey(
    HotkeyConfig config, {
    required void Function() onPressed,
  }) async {
    await register(config, onPressed: onPressed);
  }

  @override
  Future<void> unregister() async {
    current = null;
  }

  @override
  Future<void> dispose() async {}
}

/// 可手动推进的假时钟。
class FakeClock {
  DateTime now = DateTime(2026, 12, 10, 20, 0, 0);

  void advance(Duration d) {
    now = now.add(d);
  }
}

/// 用 MockClient 搭一个假服务端：checkUpdate / applyUpdate 按剧本返回。
DesktopUpdateService fakeUpdateService({
  bool forced = false,
  String downloadUrl = 'https://example.invalid/juzhong-kefu-1.8.0.tar.gz',
  List<Map<String, Object>> applyScript = const [],
}) {
  var applyCalls = 0;
  final mock = MockClient((request) async {
    final body = jsonDecode(request.body) as Map<String, dynamic>;
    if (body['action'] == 'checkUpdate') {
      return http.Response(
        jsonEncode({
          'data': {
            'status': 'update_available',
            'currentVersion': '1.7.0',
            'latestVersion': '1.8.0',
            'notes': ['修复已知问题', '性能优化'],
            'message': '',
            'forced': forced,
            'downloadUrl': downloadUrl,
            'sha256': '',
            'size': 123,
            'signature': '',
          },
        }),
        200,
        headers: {'content-type': 'application/json'},
      );
    }
    if (body['action'] == 'applyUpdate') {
      final script = applyScript.isEmpty
          ? [
              {
                'ok': false,
                'message': '更新包已下载并校验通过，有进行中的对话，请等对话结束后再安装。',
              },
              {'ok': true, 'message': '更新完成，服务已重启。'},
            ]
          : applyScript;
      final step = script[applyCalls < script.length
          ? applyCalls
          : script.length - 1];
      applyCalls++;
      return http.Response(
        jsonEncode({'data': step}),
        200,
        headers: {'content-type': 'application/json'},
      );
    }
    return http.Response(jsonEncode({'error': '未知动作'}), 500);
  });
  final client = ApiClient(
    baseUrl: 'https://example.invalid',
    tokenStorage: FakeTokenStorage('token'),
    httpClient: mock,
  );
  return DesktopUpdateService(JuzhongApi(client));
}

void main() {
  group('HotkeyConfig', () {
    test('默认 Ctrl+Alt+J：存储与展示格式', () {
      const config = HotkeyConfig.defaultShowWindow;
      expect(config.toStorageString(), 'ctrl+alt+j');
      expect(config.displayLabel, 'Ctrl+Alt+J');
    });

    test('解析往返：ctrl+alt+j / shift+meta+f5 / ctrl+shift+1', () {
      for (final raw in ['ctrl+alt+j', 'shift+meta+f5', 'ctrl+shift+1']) {
        final parsed = HotkeyConfig.tryParse(raw);
        expect(parsed, isNotNull);
        expect(parsed!.toStorageString(), raw);
      }
    });

    test('非法格式返回 null：无修饰键、未知按键、未知修饰键', () {
      expect(HotkeyConfig.tryParse('j'), isNull);
      expect(HotkeyConfig.tryParse('ctrl+alt+unknownkey'), isNull);
      expect(HotkeyConfig.tryParse('ctrl+foo+j'), isNull);
      expect(HotkeyConfig.tryParse(''), isNull);
    });

    test('转 hotkey_manager HotKey：系统级 + 修饰键齐全', () {
      final hotKey = HotkeyConfig.defaultShowWindow.toHotKey();
      expect(hotKey.key, PhysicalKeyboardKey.keyJ);
      expect(hotKey.modifiers, hasLength(2));
    });
  });

  group('buildTrayMenuItems（快捷键提示）', () {
    test('带快捷键时“显示主窗口”一行带提示', () {
      final items = buildTrayMenuItems(
        unreadCount: 0,
        online: true,
        hotkeyLabel: 'Ctrl+Alt+J',
      );
      expect(items.first.label, '显示主窗口 (Ctrl+Alt+J)');
    });

    test('不带快捷键时文案不变', () {
      final items = buildTrayMenuItems(unreadCount: 0, online: true);
      expect(items.first.label, '显示主窗口');
    });
  });

  group('NativeSettings hotkey', () {
    test('默认 Ctrl+Alt+J，设置后读回一致', () async {
      SharedPreferences.setMockInitialValues({});
      final settings = NativeSettings(
        await SharedPreferences.getInstance(),
      );
      expect(settings.hotkey, HotkeyConfig.defaultShowWindow);
      const custom = HotkeyConfig(
        control: true,
        shift: true,
        key: PhysicalKeyboardKey.keyK,
      );
      await settings.setHotkey(custom);
      expect(settings.hotkey, custom);
      expect(settings.hotkey.toStorageString(), 'ctrl+shift+k');
    });
  });

  group('NativeService hotkey 接线', () {
    test('init 注册默认快捷键，updateHotkey 换键并同步托盘菜单', () async {
      SharedPreferences.setMockInitialValues({});
      final settings = NativeSettings(
        await SharedPreferences.getInstance(),
      );
      final tray = _RecordingTrayService();
      final hotkey = FakeHotkeyService();
      final native = NativeService(
        tray: tray,
        notifications: _NoOpNotificationsForTest(),
        badge: _NoOpBadgeForTest(),
        autostart: _NoOpAutostartForTest(),
        hotkey: hotkey,
        settings: settings,
      );
      await native.init();
      expect(hotkey.registered, [HotkeyConfig.defaultShowWindow]);
      expect(tray.hotkeyLabels, ['Ctrl+Alt+J']);

      const custom = HotkeyConfig(
        control: true,
        shift: true,
        key: PhysicalKeyboardKey.keyK,
      );
      await native.updateHotkey(custom);
      expect(hotkey.registered.last, custom);
      expect(settings.hotkey, custom);
      expect(tray.hotkeyLabels.last, 'Ctrl+Shift+K');
      await native.dispose();
    });
  });

  group('ServerUpdateFlow（后台下载 + toast + 立即重启）', () {
    late FakeClock clock;
    late NativeSettings settings;
    late ServerUpdateFlow flow;

    setUp(() async {
      clock = FakeClock();
      SharedPreferences.setMockInitialValues({});
      settings = NativeSettings(await SharedPreferences.getInstance());
      flow = ServerUpdateFlow(
        fakeUpdateService(),
        isAdmin: true,
        settings: settings,
        now: () => clock.now,
        openUrl: (uri) async => true,
      );
    });

    test('check 有新版 → available，toast 写明是服务端、不打断对话', () async {
      await flow.check();
      expect(flow.state, UpdateFlowState.available);
      final toast = flow.currentToast!;
      expect(toast.title, contains('服务端新版本 1.8.0'));
      expect(toast.body, contains('不是桌面客户端本身'));
      expect(toast.body, contains('不打断正在进行的对话'));
      expect(toast.primaryLabel, '立即更新并重启服务');
      expect(toast.primaryAction, UpdateToastAction.startUpdate);
      expect(toast.showSnooze, isTrue);
      expect(toast.isForced, isFalse);
    });

    test('有进行中对话时只下载不安装 → downloaded，退出重开后恢复', () async {
      await flow.check();
      await flow.startUpdate(hasActiveConversations: true);
      expect(flow.state, UpdateFlowState.downloaded);
      expect(settings.pendingServerUpdateVersion, '1.8.0');
      final toast = flow.currentToast!;
      expect(toast.primaryLabel, '完成安装并重启服务');
      expect(toast.primaryAction, UpdateToastAction.finishInstall);

      // 模拟退出重开：新流程实例从持久化恢复。
      final reopened = ServerUpdateFlow(
        fakeUpdateService(),
        isAdmin: true,
        settings: settings,
        now: () => clock.now,
      );
      await reopened.restorePending();
      expect(reopened.state, UpdateFlowState.downloaded);
      expect(reopened.lastCheck?.latestVersion, '1.8.0');
    });

    test('对话结束后完成安装 → installed，待安装记忆清除', () async {
      await flow.check();
      await flow.startUpdate(hasActiveConversations: true);
      await flow.finishInstall(hasActiveConversations: false);
      expect(flow.state, UpdateFlowState.installed);
      expect(settings.pendingServerUpdateVersion, isNull);
      expect(flow.currentToast?.title, '服务端更新完成');
    });

    test('无进行中对话时一次调完 → installed', () async {
      final direct = ServerUpdateFlow(
        fakeUpdateService(
          applyScript: [
            {'ok': true, 'message': '更新完成，服务已重启。'},
          ],
        ),
        isAdmin: true,
        settings: settings,
        now: () => clock.now,
      );
      await direct.check();
      await direct.startUpdate(hasActiveConversations: false);
      expect(direct.state, UpdateFlowState.installed);
    });

    test('非管理员调更新 → failed，不调服务端', () async {
      final agent = ServerUpdateFlow(
        fakeUpdateService(),
        isAdmin: false,
        settings: settings,
        now: () => clock.now,
      );
      await agent.check();
      await agent.startUpdate(hasActiveConversations: false);
      expect(agent.state, UpdateFlowState.failed);
      expect(agent.failureMessage, contains('只有管理员'));
    });

    test('更新失败 → failed，toast 带“下载安装包”退路', () async {
      final failing = ServerUpdateFlow(
        fakeUpdateService(
          applyScript: [
            {'ok': false, 'message': '下载更新包失败，请检查更新服务。'},
          ],
        ),
        isAdmin: true,
        settings: settings,
        now: () => clock.now,
        openUrl: (uri) async {
          expect(
            uri.toString(),
            'https://example.invalid/juzhong-kefu-1.8.0.tar.gz',
          );
          return true;
        },
      );
      await failing.check();
      await failing.startUpdate(hasActiveConversations: false);
      expect(failing.state, UpdateFlowState.failed);
      final toast = failing.currentToast!;
      expect(toast.primaryLabel, '下载安装包');
      expect(toast.primaryAction, UpdateToastAction.openDownload);
      expect(await failing.openDownloadFallback(), isTrue);
    });

    test('无下载地址时退路返回 false（UI 应展示地址文本供手动复制）', () async {
      final noUrl = ServerUpdateFlow(
        fakeUpdateService(
          downloadUrl: '',
          applyScript: [
            {'ok': false, 'message': '下载更新包失败。'},
          ],
        ),
        isAdmin: true,
        settings: settings,
        now: () => clock.now,
      );
      await noUrl.check();
      await noUrl.startUpdate(hasActiveConversations: false);
      expect(noUrl.fallbackDownloadUrl, isEmpty);
      expect(await noUrl.openDownloadFallback(), isFalse);
    });

    test('稍后提醒：普通更新 24 小时、强制更新 1 小时内不弹 toast', () async {
      await flow.check();
      flow.dismiss();
      expect(flow.snoozedUntil, clock.now.add(const Duration(hours: 24)));
      expect(flow.currentToast, isNull);
      expect(flow.shouldRemind(), isFalse);
      clock.advance(const Duration(hours: 25));
      expect(flow.shouldRemind(), isTrue);

      final forced = ServerUpdateFlow(
        fakeUpdateService(forced: true),
        isAdmin: true,
        settings: settings,
        now: () => clock.now,
      );
      await forced.check();
      final toast = forced.currentToast!;
      expect(toast.isForced, isTrue);
      expect(toast.body, contains('没有“忽略本次”选项'));
      forced.dismiss();
      expect(forced.snoozedUntil, clock.now.add(const Duration(hours: 1)));
    });
  });

  group('buildUpdateToast（纯函数）', () {
    test('下载中/安装中是无按钮进度 toast，已完成不带按钮', () {
      final downloading = buildUpdateToast(
        state: UpdateFlowState.downloading,
        check: null,
        snoozedUntil: null,
        now: DateTime.now(),
      )!;
      expect(downloading.primaryAction, UpdateToastAction.none);
      expect(downloading.primaryLabel, isEmpty);

      final installed = buildUpdateToast(
        state: UpdateFlowState.installed,
        check: null,
        snoozedUntil: null,
        now: DateTime.now(),
      )!;
      expect(installed.title, '服务端更新完成');
    });

    test('idle/checking 不弹 toast', () {
      expect(
        buildUpdateToast(
          state: UpdateFlowState.idle,
          check: null,
          snoozedUntil: null,
          now: DateTime.now(),
        ),
        isNull,
      );
    });
  });
}

// ---------------------------------------------------------------------------
// 本文件用的最小 fake（不复用 native_service_test.dart 的同名类）
// ---------------------------------------------------------------------------

class _RecordingTrayService implements TrayService {
  final List<String> hotkeyLabels = [];

  @override
  int get unreadCount => 0;

  @override
  bool get online => true;

  @override
  bool get isAvailable => true;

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
  Future<void> setUnreadCount(int count) async {}

  @override
  Future<void> setOnline(bool online) async {}

  @override
  Future<void> setHotkeyLabel(String label) async {
    hotkeyLabels.add(label);
  }

  @override
  Future<void> dispose() async {}
}

class _NoOpNotificationsForTest implements NotificationService {
  @override
  bool get enabled => true;

  @override
  void Function(int? conversationId)? onNotificationTap;

  @override
  Future<void> init() async {}

  @override
  Future<void> setEnabled(bool value) async {}

  @override
  Future<void> showNewMessage({
    required String title,
    required String body,
    int? conversationId,
  }) async {}

  @override
  Future<void> showSystemNotice({
    required String title,
    required String body,
    int? conversationId,
  }) async {}

  @override
  Future<void> clearAll() async {}

  @override
  Future<void> dispose() async {}
}

class _NoOpBadgeForTest implements UnreadBadgeService {
  @override
  int get unreadCount => 0;

  @override
  String get currentTitle => '聚众客服';

  @override
  Future<void> setUnreadCount(int count) async {}
}

class _NoOpAutostartForTest implements AutostartService {
  @override
  Future<void> enable() async {}

  @override
  Future<void> disable() async {}

  @override
  Future<bool> isEnabled() async => false;
}
