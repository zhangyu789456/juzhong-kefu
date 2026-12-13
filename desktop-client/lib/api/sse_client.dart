/// SSE 实时变更通知客户端（服务端 v1.8.0+，SSE_ENABLED=true 时）。
///
/// 协议：GET {baseUrl}/events?token=会话令牌，服务端先推
/// `event: ready`，有业务变更时 250ms 合并推一条 `event: invalidate`
/// （只带时间戳，不带业务数据），25 秒一条 `: ping` 心跳注释。
/// 客户端收到 invalidate 立即增量拉取，轮询放宽为兜底。
///
/// 降级口径（不报错、不卡 UI）：
/// - 服务端未开启 SSE 返回 404、老服务端无此路由、鉴权失败 401、
///   连接数满 503、网络不可达：全部视为“当前不可用”，回调
///   onConnectionChanged(false)，调用方保持原轮询间隔；本客户端
///   按退避间隔（2s→5s→10s→30s→60s 封顶）低频重试，服务端
///   后来开启 SSE 也能自动接上，不需要重启客户端。
/// - 已连上后断线：同样退避重连；心跳看门狗 60 秒无任何字节
///   （含 ping）判定假死并主动断开重连。
/// - 无 sessionToken 时不连接（等登录后由调用方重新 start）。
library;

import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;

import 'token_storage.dart';

class SseClient {
  SseClient({
    required this.baseUrl,
    required this.tokenStorage,
    required this.onInvalidate,
    this.onConnectionChanged,
    http.Client Function()? httpClientFactory,
    this.heartbeatTimeout = const Duration(seconds: 60),
    this.backoffSchedule = const [
      Duration(seconds: 2),
      Duration(seconds: 5),
      Duration(seconds: 10),
      Duration(seconds: 30),
      Duration(seconds: 60),
    ],
  }) : _httpClientFactory = httpClientFactory ?? http.Client.new;

  final String baseUrl;
  final TokenStorage tokenStorage;

  /// 收到 invalidate 信号时调用（调用方立即增量拉取）。
  final void Function() onInvalidate;

  /// 连接状态变化：true=已收到 ready；false=断开/不可用。
  final void Function(bool connected)? onConnectionChanged;

  /// 无字节超时（服务端心跳 25 秒，60 秒无动静判定假死）。
  final Duration heartbeatTimeout;

  /// 重连退避表，超出后用最后一档。
  final List<Duration> backoffSchedule;

  final http.Client Function() _httpClientFactory;

  bool _running = false;
  bool _connected = false;
  int _failures = 0;
  http.Client? _client;
  StreamSubscription<String>? _subscription;
  Timer? _reconnectTimer;
  Timer? _watchdog;

  bool get isConnected => _connected;
  bool get isRunning => _running;

  /// 开始订阅（幂等）。失败不抛错，内部退避重试。
  void start() {
    if (_running) return;
    _running = true;
    _failures = 0;
    unawaited(_connect());
  }

  /// 停止订阅并取消重连（幂等）。
  void stop() {
    _running = false;
    _reconnectTimer?.cancel();
    _reconnectTimer = null;
    _teardownConnection();
    _setConnected(false);
  }

  Future<void> _connect() async {
    if (!_running) return;
    String? token;
    try {
      token = await tokenStorage.readToken();
    } catch (_) {
      token = null;
    }
    if (!_running) return;
    if (token == null || token.isEmpty) {
      // 未登录：不连接，退避后再看（登录后 token 出现即可接上）。
      _scheduleReconnect();
      return;
    }
    final client = _httpClientFactory();
    _client = client;
    try {
      final uri = Uri.parse(
        '$baseUrl/events?token=${Uri.encodeQueryComponent(token)}',
      );
      final request = http.Request('GET', uri)
        ..headers['Accept'] = 'text/event-stream'
        ..headers['Cache-Control'] = 'no-cache';
      final response = await client.send(request);
      if (!_running) {
        client.close();
        return;
      }
      if (response.statusCode != 200) {
        // 404=服务端未开启 SSE / 老服务端无此路由；401/503 同理降级。
        // 排空响应体后关闭，静默退避重试，绝不向上抛错。
        unawaited(response.stream.drain<void>().catchError((_) {}));
        client.close();
        if (identical(_client, client)) _client = null;
        _setConnected(false);
        _scheduleReconnect();
        return;
      }
      _armWatchdog();
      var eventName = '';
      _subscription = response.stream
          .transform(utf8.decoder)
          .transform(const LineSplitter())
          .listen(
            (line) {
              _armWatchdog();
              if (line.isEmpty) {
                eventName = '';
              } else if (line.startsWith(':')) {
                // 心跳注释，忽略。
              } else if (line.startsWith('event:')) {
                eventName = line.substring('event:'.length).trim();
                if (eventName == 'ready') {
                  _failures = 0;
                  _setConnected(true);
                } else if (eventName == 'invalidate') {
                  onInvalidate();
                }
              }
              // data: 行不解析——invalidate 只作信号，数据走增量拉取。
            },
            onError: (_) => _onDisconnected(),
            onDone: _onDisconnected,
            cancelOnError: true,
          );
    } catch (_) {
      // 网络不可达 / 连接被拒等：静默降级 + 退避重试。
      if (identical(_client, client)) _client = null;
      client.close();
      _setConnected(false);
      _scheduleReconnect();
    }
  }

  void _onDisconnected() {
    if (!_running) return;
    _teardownConnection();
    _setConnected(false);
    _scheduleReconnect();
  }

  void _armWatchdog() {
    _watchdog?.cancel();
    _watchdog = Timer(heartbeatTimeout, _onDisconnected);
  }

  void _scheduleReconnect() {
    if (!_running) return;
    _reconnectTimer?.cancel();
    final idx = _failures < backoffSchedule.length
        ? _failures
        : backoffSchedule.length - 1;
    _failures++;
    _reconnectTimer = Timer(backoffSchedule[idx], () {
      unawaited(_connect());
    });
  }

  void _teardownConnection() {
    _watchdog?.cancel();
    _watchdog = null;
    unawaited(_subscription?.cancel());
    _subscription = null;
    _client?.close();
    _client = null;
  }

  void _setConnected(bool value) {
    if (_connected == value) return;
    _connected = value;
    onConnectionChanged?.call(value);
  }
}
