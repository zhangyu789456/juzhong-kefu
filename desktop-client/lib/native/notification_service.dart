/// 原生能力：本地通知（新消息系统通知）。
///
/// 用 local_notifier 实现（Linux 走系统通知服务 libnotify），行为对照
/// Electron 旧客户端 `desktop-client/electron/main.js` 的
/// showNewMessageNotification / pollOnce（只对照行为，不抄代码）：
/// - 只有未读数**增加**时才弹通知（不是每条消息都弹）；
/// - 单个对话有新增：`访客名：最后一条消息摘要（≤100 字）`；
/// - 多个对话同时有新增：`N 个对话共收到 M 条新消息`；
/// - 标题：有未读总数时 `聚众客服（N 条未读）`，否则 `聚众客服`；
/// - 点通知 → 显示主窗口，并打开对应会话（通过 [onNotificationTap]
///   回调进工作台选中该会话；聚合通知点开时传 null，只打开工作台）；
/// - 只在窗口**不在前台**时弹（窗口已聚焦时不打扰，Electron 同款）。
///
/// 去重与节流（见 [MessageNotificationPolicy]）：
/// - 同一会话 30 秒内只弹一次；
/// - 全局两次通知之间至少间隔 10 秒；
/// - 同一会话同一条最后消息不重复弹。
library;

import 'package:flutter/foundation.dart';
import 'package:local_notifier/local_notifier.dart';

/// 新消息通知的去重/节流策略（纯逻辑，不依赖插件，可单元测试）。
class MessageNotificationPolicy {
  MessageNotificationPolicy({
    this.perConversationMinInterval = const Duration(seconds: 30),
    this.globalMinInterval = const Duration(seconds: 10),
    DateTime Function()? now,
  }) : _now = now ?? DateTime.now;

  /// 同一会话两次通知的最小间隔。
  final Duration perConversationMinInterval;

  /// 全局两次通知的最小间隔。
  final Duration globalMinInterval;

  final DateTime Function() _now;

  final Map<int, DateTime> _lastShownByConversation = {};
  final Map<int, String> _lastBodyByConversation = {};
  DateTime? _lastShownAt;

  /// 是否允许为该会话弹一条通知。
  ///
  /// [lastMessage] 为该会话最后一条消息正文（用于“同一条消息不重复弹”）。
  bool shouldNotify({
    required int conversationId,
    required String lastMessage,
  }) {
    final now = _now();
    final lastAt = _lastShownAt;
    if (lastAt != null && now.difference(lastAt) < globalMinInterval) {
      return false;
    }
    final lastConvAt = _lastShownByConversation[conversationId];
    if (lastConvAt != null &&
        now.difference(lastConvAt) < perConversationMinInterval) {
      return false;
    }
    if (_lastBodyByConversation[conversationId] == lastMessage) {
      return false;
    }
    return true;
  }

  /// 记录一次已弹出的通知（调用方在真正弹出后调用）。
  void recordShown({
    required int conversationId,
    required String lastMessage,
  }) {
    final now = _now();
    _lastShownAt = now;
    _lastShownByConversation[conversationId] = now;
    _lastBodyByConversation[conversationId] = lastMessage;
  }
}

/// 截断消息摘要（Electron 版 truncate 同款：超 100 字加省略号）。
String truncateMessage(String body, [int maxLength = 100]) {
  if (body.length <= maxLength) return body;
  return '${body.substring(0, maxLength)}…';
}

/// 生成新消息通知的标题与正文（Electron 版 showNewMessageNotification 同款）。
///
/// [changed] 为本次未读增加的会话：每项含 visitorName / lastMessage / delta。
/// 返回 `(title, body)`。
({String title, String body}) buildNewMessageNotification({
  required List<({String visitorName, String lastMessage, int delta})> changed,
  required int totalUnread,
}) {
  final title = totalUnread > 1 ? '聚众客服（$totalUnread 条未读）' : '聚众客服';
  final String body;
  if (changed.length == 1) {
    final first = changed.first;
    final summary = truncateMessage(first.lastMessage);
    body = summary.isEmpty ? '${first.visitorName}：发来新消息' : '${first.visitorName}：$summary';
  } else {
    final totalDelta = changed.fold<int>(0, (sum, c) => sum + c.delta);
    body = '${changed.length} 个对话共收到 $totalDelta 条新消息';
  }
  return (title: title, body: body);
}

/// 本地通知操作接口。
abstract class NotificationService {
  /// 初始化通知能力；已初始化时再次调用应为 no-op。
  Future<void> init();

  /// 通知总开关（默认开，对应设置里的“新消息提醒”）。
  bool get enabled;

  /// 设置通知总开关。
  Future<void> setEnabled(bool value);

  /// 推送一条新消息提醒。
  ///
  /// [conversationId] 为 null 时表示聚合通知（点开只显示主窗口，
  /// 不定位到具体会话）。
  Future<void> showNewMessage({
    required String title,
    required String body,
    int? conversationId,
  });

  /// 推送一条系统通知（如抢接、占用释放，来自 `listNotifications`）。
  Future<void> showSystemNotice({
    required String title,
    required String body,
    int? conversationId,
  });

  /// 清除全部已发通知。
  Future<void> clearAll();

  /// 点通知时调用：传被点通知对应的会话 id（聚合通知传 null），
  /// 由接入方显示窗口并在工作台选中该会话。
  void Function(int? conversationId)? onNotificationTap;

  /// 销毁（移除监听、清理已发通知引用）。
  Future<void> dispose();
}

/// local_notifier 真实实现。
///
/// 去重/节流不在这里做：[showNewMessage] 只负责“弹一条”；是否该弹由
/// [NativeService.reportConversations] 按 [MessageNotificationPolicy]
/// 判定（它手里有各会话的未读增量与最后消息，见 notification_service.dart）。
class SystemNotificationService implements NotificationService {
  SystemNotificationService();

  bool _initialized = false;
  bool _enabled = true;
  final List<LocalNotification> _shown = [];

  @override
  bool get enabled => _enabled;

  @override
  void Function(int? conversationId)? onNotificationTap;

  @override
  Future<void> init() async {
    if (_initialized) return;
    _initialized = true;
    try {
      await localNotifier.setup(appName: '聚众客服');
    } catch (e) {
      // Linux 下 setup 只记 appName，一般不会失败；失败也不阻塞启动。
      debugPrint('[notify] 通知初始化失败：$e');
    }
  }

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
    await _show(title: title, body: body, conversationId: conversationId);
  }

  @override
  Future<void> showSystemNotice({
    required String title,
    required String body,
    int? conversationId,
  }) async {
    await _show(title: title, body: body, conversationId: conversationId);
  }

  Future<void> _show({
    required String title,
    required String body,
    int? conversationId,
  }) async {
    if (!_enabled) return;
    if (!_initialized) await init();
    final notification = LocalNotification(title: title, body: body);
    notification.onClick = () {
      onNotificationTap?.call(conversationId);
    };
    try {
      await notification.show();
      _shown.add(notification);
    } catch (e) {
      // 无通知守护进程的无头环境（如纯 Xvfb）下 libnotify 会报错；
      // 不阻塞主流程，只记日志。
      debugPrint('[notify] 系统通知弹出失败（当前环境可能无通知服务）：$e');
    }
  }

  @override
  Future<void> clearAll() async {
    for (final n in _shown) {
      try {
        await n.close();
      } catch (_) {
        // 已自动消失的通知关闭失败时忽略。
      }
    }
    _shown.clear();
  }

  @override
  Future<void> dispose() async {
    await clearAll();
  }
}

/// 空实现：什么都不做，用于无通知环境与测试。
class NoOpNotificationService implements NotificationService {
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
