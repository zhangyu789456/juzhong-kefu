/// 托盘 / 通知 / 角标 / 离线 / 自启 / 更新的单元测试。
///
/// 只测纯逻辑与门面联动（用 fake 托盘/通知/角标，不依赖真实托盘环境、
/// 不弹真实系统通知、不碰真实 ~/.config/autostart）。
library;

import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:juzhong_kefu/models/conversation.dart';
import 'package:juzhong_kefu/models/misc.dart';
import 'package:juzhong_kefu/native/autostart_service.dart';
import 'package:juzhong_kefu/native/connectivity_service.dart';
import 'package:juzhong_kefu/native/native_service.dart';
import 'package:juzhong_kefu/native/notification_service.dart';
import 'package:juzhong_kefu/native/tray_service.dart';
import 'package:juzhong_kefu/native/unread_badge.dart';
import 'package:juzhong_kefu/native/update_service.dart';

// ---------------------------------------------------------------------------
// Fake
// ---------------------------------------------------------------------------

class FakeTrayService implements TrayService {
  int unread = 0;
  bool _online = true;
  int setUnreadCalls = 0;
  int setOnlineCalls = 0;

  @override
  int get unreadCount => unread;

  @override
  bool get online => _online;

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
  Future<void> setUnreadCount(int count) async {
    unread = count;
    setUnreadCalls++;
  }

  @override
  Future<void> setOnline(bool value) async {
    _online = value;
    setOnlineCalls++;
  }

  @override
  Future<void> setHotkeyLabel(String label) async {}

  @override
  Future<void> dispose() async {}
}

class FakeNotificationService implements NotificationService {
  final List<({String title, String body, int? conversationId})> shown = [];
  bool _enabled = true;

  @override
  bool get enabled => _enabled;

  @override
  void Function(int? conversationId)? onNotificationTap;

  @override
  Future<void> init() async {}

  @override
  Future<void> setEnabled(bool value) async {
    _enabled = value;
  }

  @override
  Future<void> showNewMessage({
    required String title,
    required String body,
    int? conversationId,
  }) async {
    shown.add((title: title, body: body, conversationId: conversationId));
  }

  @override
  Future<void> showSystemNotice({
    required String title,
    required String body,
    int? conversationId,
  }) async {
    shown.add((title: title, body: body, conversationId: conversationId));
  }

  @override
  Future<void> clearAll() async {
    shown.clear();
  }

  @override
  Future<void> dispose() async {}
}

class FakeBadgeService implements UnreadBadgeService {
  int _unread = 0;

  @override
  int get unreadCount => _unread;

  @override
  String get currentTitle => formatWindowTitle(_unread);

  @override
  Future<void> setUnreadCount(int count) async {
    _unread = count < 0 ? 0 : count;
  }
}

class FakeAutostartService implements AutostartService {
  bool enabled = false;

  @override
  Future<void> enable() async {
    enabled = true;
  }

  @override
  Future<void> disable() async {
    enabled = false;
  }

  @override
  Future<bool> isEnabled() async => enabled;
}

/// 可手动推进的假时钟。
class FakeClock {
  DateTime now = DateTime(2026, 12, 10, 20, 0, 0);

  void advance(Duration d) {
    now = now.add(d);
  }
}

Conversation conv({
  required int id,
  int unread = 0,
  String lastMessage = '',
  String visitorName = '访客',
  bool isDemo = false,
}) {
  return Conversation(
    id: id,
    visitorName: visitorName,
    unread: unread,
    lastMessage: lastMessage,
    isDemo: isDemo,
  );
}

// ---------------------------------------------------------------------------
// 托盘 tooltip / 菜单
// ---------------------------------------------------------------------------

void main() {
  group('buildTrayTooltip', () {
    test('无未读在线时就是品牌名', () {
      expect(buildTrayTooltip(unreadCount: 0, online: true), '聚众客服');
    });

    test('有未读时显示条数', () {
      expect(
        buildTrayTooltip(unreadCount: 3, online: true),
        '聚众客服 - 3 条未读',
      );
    });

    test('离线追加（离线）标记', () {
      expect(
        buildTrayTooltip(unreadCount: 0, online: false),
        '聚众客服（离线）',
      );
      expect(
        buildTrayTooltip(unreadCount: 2, online: false),
        '聚众客服 - 2 条未读（离线）',
      );
    });
  });

  group('buildTrayMenuItems', () {
    test('菜单结构：显示主窗口 / 未读行 / 状态行 / 设置 / 检查更新 / 退出', () {
      final items = buildTrayMenuItems(unreadCount: 5, online: true);
      expect(items.map((e) => e.label), [
        '显示主窗口',
        '未读消息：5 条',
        '状态：已连接',
        '',
        '设置',
        '检查更新…',
        '',
        '退出',
      ]);
      // 展示行不可点，动作行可点。
      expect(items[1].enabled, isFalse);
      expect(items[2].enabled, isFalse);
      expect(items[0].action, TrayMenuAction.showWindow);
      expect(items[4].action, TrayMenuAction.openSettings);
      expect(items[5].action, TrayMenuAction.checkUpdate);
      expect(items[7].action, TrayMenuAction.quit);
      expect(items[3].isSeparator, isTrue);
    });

    test('无未读且离线时的展示行文案', () {
      final items = buildTrayMenuItems(unreadCount: 0, online: false);
      expect(items[1].label, '暂无未读消息');
      expect(items[2].label, '状态：离线');
    });
  });

  group('formatWindowTitle', () {
    test('无未读不加括号', () {
      expect(formatWindowTitle(0), '聚众客服');
      expect(formatWindowTitle(-1), '聚众客服');
    });

    test('有未读加 (n) 前缀', () {
      expect(formatWindowTitle(7), '(7) 聚众客服');
    });
  });

  // ---------------------------------------------------------------------------
  // 通知策略与文案
  // ---------------------------------------------------------------------------

  group('MessageNotificationPolicy', () {
    test('同一会话 30 秒内只弹一次', () {
      final clock = FakeClock();
      final policy = MessageNotificationPolicy(now: () => clock.now);
      expect(
        policy.shouldNotify(conversationId: 1, lastMessage: '你好'),
        isTrue,
      );
      policy.recordShown(conversationId: 1, lastMessage: '你好');
      expect(
        policy.shouldNotify(conversationId: 1, lastMessage: '你好吗'),
        isFalse,
      );
      clock.advance(const Duration(seconds: 31));
      expect(
        policy.shouldNotify(conversationId: 1, lastMessage: '你好吗'),
        isTrue,
      );
    });

    test('全局 10 秒内不重复弹（换会话也不行）', () {
      final clock = FakeClock();
      final policy = MessageNotificationPolicy(now: () => clock.now);
      policy.recordShown(conversationId: 1, lastMessage: 'a');
      expect(
        policy.shouldNotify(conversationId: 2, lastMessage: 'b'),
        isFalse,
      );
      clock.advance(const Duration(seconds: 11));
      expect(
        policy.shouldNotify(conversationId: 2, lastMessage: 'b'),
        isTrue,
      );
    });

    test('同一会话同一条最后消息不重复弹', () {
      final clock = FakeClock();
      final policy = MessageNotificationPolicy(now: () => clock.now);
      policy.recordShown(conversationId: 1, lastMessage: '同款');
      clock.advance(const Duration(seconds: 60));
      expect(
        policy.shouldNotify(conversationId: 1, lastMessage: '同款'),
        isFalse,
      );
      expect(
        policy.shouldNotify(conversationId: 1, lastMessage: '新消息'),
        isTrue,
      );
    });
  });

  group('buildNewMessageNotification', () {
    test('单个对话：访客名 + 摘要；标题不带未读数（总数为 1）', () {
      final (title: title, body: body) = buildNewMessageNotification(
        changed: [(visitorName: '张三', lastMessage: '请问怎么退款？', delta: 1)],
        totalUnread: 1,
      );
      expect(title, '聚众客服');
      expect(body, '张三：请问怎么退款？');
    });

    test('多个对话：聚合一条，标题带未读总数', () {
      final (title: title, body: body) = buildNewMessageNotification(
        changed: [
          (visitorName: '张三', lastMessage: 'a', delta: 2),
          (visitorName: '李四', lastMessage: 'b', delta: 1),
        ],
        totalUnread: 3,
      );
      expect(title, '聚众客服（3 条未读）');
      expect(body, '2 个对话共收到 3 条新消息');
    });

    test('超长摘要截断到 100 字加省略号', () {
      expect(truncateMessage('a' * 101), '${'a' * 100}…');
      expect(truncateMessage('短'), '短');
    });
  });

  // ---------------------------------------------------------------------------
  // 离线文案
  // ---------------------------------------------------------------------------

  group('offlineCopy', () {
    test('网络断了与服务器挂了文案不同，且都写清责任方', () {
      final net = offlineCopy(ConnectivityState.networkDown);
      final server = offlineCopy(ConnectivityState.serverDown);
      expect(net.title, '网络已断开');
      expect(server.title, '无法连接到服务器');
      expect(net.hint, contains('本机网络'));
      expect(server.hint, contains('本机网络正常'));
      expect(net.hint, isNot(server.hint));
    });
  });

  group('ConnectivityMonitor（fake 探测）', () {
    test('离线时自动重试，恢复后变在线并停掉重试', () async {
      var calls = 0;
      Future<ProbeOutcome> probe(String _) async {
        calls++;
        if (calls < 3) {
          return const ProbeOutcome(
            ConnectivityState.serverDown,
            '服务器拒绝连接',
          );
        }
        return const ProbeOutcome(ConnectivityState.online, '');
      }

      final monitor = ConnectivityMonitor(
        baseUrl: 'https://example.invalid',
        probe: probe,
        retryInterval: const Duration(milliseconds: 100),
      );
      final states = <ConnectivityState>[];
      monitor.onStateChanged.listen(states.add);
      await monitor.start();
      expect(monitor.state, ConnectivityState.serverDown);
      expect(monitor.lastOutcome?.detail, '服务器拒绝连接');

      // 等自动重试把服务“探活”。
      await Future<void>.delayed(const Duration(milliseconds: 500));
      expect(monitor.state, ConnectivityState.online);
      expect(calls, greaterThanOrEqualTo(3));
      expect(states, contains(ConnectivityState.online));
      await monitor.dispose();
    });

    test('retryNow 立即再探一次', () async {
      var calls = 0;
      Future<ProbeOutcome> probe(String _) async {
        calls++;
        return const ProbeOutcome(ConnectivityState.online, '');
      }

      final monitor = ConnectivityMonitor(
        baseUrl: 'https://example.invalid',
        probe: probe,
      );
      await monitor.start();
      await monitor.retryNow();
      expect(calls, 2);
      await monitor.dispose();
    });
  });

  // ---------------------------------------------------------------------------
  // 开机自启
  // ---------------------------------------------------------------------------

  group('LinuxAutostartService（临时目录）', () {
    test('desktop 文件内容含 Exec 与自启标记', () {
      final content = buildAutostartDesktopContent(
        executablePath: '/opt/juzhong-kefu/juzhong_kefu',
      );
      expect(content, contains('[Desktop Entry]'));
      expect(content, contains('Exec=/opt/juzhong-kefu/juzhong_kefu'));
      expect(content, contains('Name=聚众客服'));
      expect(content, contains('X-GNOME-Autostart-enabled=true'));
    });

    test('enable 写文件、isEnabled 为真、disable 删文件', () async {
      final dir = await Directory.systemTemp.createTemp('autostart-test-');
      try {
        final service = LinuxAutostartService(
          autostartDirOverride: dir,
          executablePathOverride: '/opt/juzhong-kefu/juzhong_kefu',
        );
        expect(await service.isEnabled(), isFalse);
        await service.enable();
        expect(await service.isEnabled(), isTrue);
        final file = File('${dir.path}/juzhong-kefu.desktop');
        expect(await file.exists(), isTrue);
        expect(
          await file.readAsString(),
          contains('Exec=/opt/juzhong-kefu/juzhong_kefu'),
        );
        await service.disable();
        expect(await service.isEnabled(), isFalse);
        expect(await file.exists(), isFalse);
      } finally {
        await dir.delete(recursive: true);
      }
    });
  });

  // ---------------------------------------------------------------------------
  // 在线更新文案（G6）
  // ---------------------------------------------------------------------------

  group('formatCheckResult（G6：只查服务端，绝不伪造客户端更新）', () {
    const checkBase = ServerUpdateCheck(
      status: 'update_available',
      currentVersion: '1.7.0',
      latestVersion: '1.8.0',
      notes: ['修复已知问题'],
      message: '',
      forced: false,
      isAdmin: true,
    );

    test('有新版时标题/正文写明是服务端，按钮只给管理员', () {
      final result = formatCheckResult(checkBase);
      expect(result.title, contains('服务端'));
      expect(result.body, contains('服务端最新版本：1.8.0'));
      expect(result.body, contains('桌面客户端暂不支持自我更新'));
      expect(result.showUpdateButton, isTrue);

      final agentResult = formatCheckResult(
        const ServerUpdateCheck(
          status: 'update_available',
          currentVersion: '1.7.0',
          latestVersion: '1.8.0',
          notes: [],
          message: '',
          forced: false,
          isAdmin: false,
        ),
      );
      expect(agentResult.showUpdateButton, isFalse);
    });

    test('强制更新醒目标记且文案写明无“忽略本次”', () {
      final result = formatCheckResult(
        const ServerUpdateCheck(
          status: 'update_available',
          currentVersion: '1.7.0',
          latestVersion: '1.8.0',
          notes: [],
          message: '',
          forced: true,
          isAdmin: true,
        ),
      );
      expect(result.title, contains('强制更新'));
      expect(result.body, contains('无“忽略本次”选项'));
    });

    test('未配置与已是最新都写明 G6 说明，不给更新按钮', () {
      final notConfigured = formatCheckResult(
        const ServerUpdateCheck(
          status: 'not_configured',
          currentVersion: '1.7.0',
          latestVersion: '',
          notes: [],
          message: '未配置更新服务，当前为内置版本',
          forced: false,
          isAdmin: true,
        ),
      );
      expect(notConfigured.title, '未配置更新服务');
      expect(notConfigured.body, contains('不是桌面客户端本身'));
      expect(notConfigured.showUpdateButton, isFalse);

      final upToDate = formatCheckResult(
        const ServerUpdateCheck(
          status: 'up_to_date',
          currentVersion: '1.7.0',
          latestVersion: '',
          notes: [],
          message: '',
          forced: false,
          isAdmin: true,
        ),
      );
      expect(upToDate.title, '服务端已是最新版本');
      expect(upToDate.showUpdateButton, isFalse);
    });

    test('检查失败原样展示服务端 message', () {
      final result = formatCheckResult(
        const ServerUpdateCheck(
          status: 'error',
          currentVersion: '',
          latestVersion: '',
          notes: [],
          message: '检查更新失败，请确认更新服务地址可访问后重试',
          forced: false,
          isAdmin: true,
        ),
      );
      expect(result.title, '检查更新失败');
      expect(result.body, contains('检查更新失败'));
    });
  });

  group('formatApplyResult', () {
    test('成功时追加诚实说明：更新的是服务端，需手动重启部署服务', () {
      final result = formatApplyResult(
        const OkMessageResult(ok: true, message: '更新包已下载并校验通过。'),
      );
      expect(result.ok, isTrue);
      expect(result.message, contains('更新包已下载并校验通过。'));
      expect(result.message, contains('不是桌面客户端本身'));
      expect(result.message, contains('手动重启部署服务'));
    });

    test('服务端 ok:false 时原样展示，不改写', () {
      final result = formatApplyResult(
        const OkMessageResult(ok: false, message: '有进行中的对话，请等对话结束后再更新。'),
      );
      expect(result.ok, isFalse);
      expect(result.message, '有进行中的对话，请等对话结束后再更新。');
    });
  });

  // ---------------------------------------------------------------------------
  // NativeSettings 默认值
  // ---------------------------------------------------------------------------

  group('NativeSettings', () {
    test('通知与最小化到托盘默认都开', () async {
      SharedPreferences.setMockInitialValues({});
      final prefs = await SharedPreferences.getInstance();
      final settings = NativeSettings(prefs);
      expect(settings.notificationsEnabled, isTrue);
      expect(settings.minimizeToTray, isTrue);
      await settings.setNotificationsEnabled(false);
      expect(settings.notificationsEnabled, isFalse);
      await settings.setMinimizeToTray(false);
      expect(settings.minimizeToTray, isFalse);
    });
  });

  // ---------------------------------------------------------------------------
  // NativeService.reportConversations 联动
  // ---------------------------------------------------------------------------

  group('NativeService.reportConversations', () {
    late FakeTrayService tray;
    late FakeNotificationService notifications;
    late FakeBadgeService badge;
    late FakeClock clock;
    late NativeService native;

    setUp(() {
      tray = FakeTrayService();
      notifications = FakeNotificationService();
      badge = FakeBadgeService();
      clock = FakeClock();
      native = NativeService(
        tray: tray,
        notifications: notifications,
        badge: badge,
        autostart: FakeAutostartService(),
        notificationPolicy: MessageNotificationPolicy(
          now: () => clock.now,
        ),
      );
    });

    test('未读总数同步到托盘与标题栏，演示数据不计入', () async {
      await native.reportConversations([
        conv(id: 1, unread: 2, lastMessage: 'a'),
        conv(id: 2, unread: 3, lastMessage: 'b'),
        conv(id: 3, unread: 99, lastMessage: 'demo', isDemo: true),
      ], windowFocused: true);
      expect(tray.unread, 5);
      expect(badge.unreadCount, 5);
      expect(badge.currentTitle, '(5) 聚众客服');
    });

    test('窗口在前台时不弹通知', () async {
      await native.reportConversations([
        conv(id: 1, unread: 1, lastMessage: '你好'),
      ], windowFocused: true);
      expect(notifications.shown, isEmpty);
    });

    test('窗口在后台且未读增加时弹一条，点通知带会话 id', () async {
      await native.reportConversations([
        conv(id: 1, unread: 1, lastMessage: '请问怎么退款？', visitorName: '张三'),
      ], windowFocused: false);
      expect(notifications.shown, hasLength(1));
      expect(notifications.shown.first.title, '聚众客服');
      expect(notifications.shown.first.body, '张三：请问怎么退款？');
      expect(notifications.shown.first.conversationId, 1);
    });

    test('多个对话同时新增时只弹一条聚合通知（conversationId 为 null）', () async {
      await native.reportConversations([
        conv(id: 1, unread: 2, lastMessage: 'a'),
        conv(id: 2, unread: 1, lastMessage: 'b'),
      ], windowFocused: false);
      expect(notifications.shown, hasLength(1));
      expect(notifications.shown.first.body, '2 个对话共收到 3 条新消息');
      expect(notifications.shown.first.conversationId, isNull);
    });

    test('未读没增加时不弹；同会话 30 秒内不重复弹', () async {
      await native.reportConversations([
        conv(id: 1, unread: 1, lastMessage: '你好'),
      ], windowFocused: false);
      expect(notifications.shown, hasLength(1));
      // 未读没变 → 不弹。
      await native.reportConversations([
        conv(id: 1, unread: 1, lastMessage: '你好'),
      ], windowFocused: false);
      expect(notifications.shown, hasLength(1));
      // 未读增加但在节流窗内 → 不弹。
      await native.reportConversations([
        conv(id: 1, unread: 2, lastMessage: '在吗'),
      ], windowFocused: false);
      expect(notifications.shown, hasLength(1));
      // 31 秒后 → 弹。
      clock.advance(const Duration(seconds: 31));
      await native.reportConversations([
        conv(id: 1, unread: 3, lastMessage: '在吗在吗'),
      ], windowFocused: false);
      expect(notifications.shown, hasLength(2));
    });

    test('通知开关关了不弹；服务端 notifyMessage 关了也不弹', () async {
      SharedPreferences.setMockInitialValues({
        'native_notifications_enabled': false,
      });
      final settings = NativeSettings(
        await SharedPreferences.getInstance(),
      );
      final off = NativeService(
        tray: FakeTrayService(),
        notifications: notifications,
        badge: FakeBadgeService(),
        autostart: FakeAutostartService(),
        notificationPolicy: MessageNotificationPolicy(now: () => clock.now),
        settings: settings,
      );
      await off.reportConversations([
        conv(id: 1, unread: 1, lastMessage: '你好'),
      ], windowFocused: false);
      expect(notifications.shown, isEmpty);

      final on = NativeService(
        tray: FakeTrayService(),
        notifications: notifications,
        badge: FakeBadgeService(),
        autostart: FakeAutostartService(),
        notificationPolicy: MessageNotificationPolicy(now: () => clock.now),
      );
      await on.reportConversations([
        conv(id: 1, unread: 1, lastMessage: '你好'),
      ], windowFocused: false, notifyMessageEnabled: false);
      expect(notifications.shown, isEmpty);
    });

    test('reportPollFailure 把托盘标离线', () async {
      await native.reportPollFailure();
      expect(tray.online, isFalse);
    });

    test('开机自启透传', () async {
      expect(await native.isAutostartEnabled(), isFalse);
      await native.enableAutostart();
      expect(await native.isAutostartEnabled(), isTrue);
      await native.disableAutostart();
      expect(await native.isAutostartEnabled(), isFalse);
    });
  });
}
