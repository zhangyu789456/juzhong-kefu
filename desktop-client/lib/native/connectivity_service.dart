/// 离线与重连：网络断开 / 服务器不可达的探测与自动重连。
///
/// 行为对照 Electron 旧客户端 `desktop-client/electron/main.js` 的
/// showOffline / offlineTimer（只对照行为，不抄代码）：
/// - 离线时每 5 秒探一次 `GET /health`，恢复后自动回到工作台；
/// - 离线页显示原因（见 [OfflinePage]），提供“立即重试”与“更换服务器地址”。
///
/// **轮询失败要区分“服务器挂了”与“网络断了”**（Electron 版只笼统写
/// “无法连接到服务器”，本实现按探测阶段区分，文案写清楚）：
/// - 域名解析失败 / TCP 建连超时 / 网络不可达 → [ConnectivityState.networkDown]
///   （“网络断了”：请检查本机网络、DNS 与代理）；
/// - TCP 建连被拒 → [ConnectivityState.serverDown]
///   （服务器拒绝连接：服务可能未启动或端口未开放）；
/// - TCP 通但 `/health` 非 200 / 非 JSON / `ok != true` → serverDown
///   （服务器挂了或 Nginx 未代理到后端——历史上该域名曾出现 /health
///   返回 HTML 的情况，按失败处理，不要只看 HTTP 200）。
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;

/// 连接状态。
enum ConnectivityState {
  /// 能正常访问服务端。
  online,

  /// 本机网络问题：DNS 解析失败、建连超时、网络不可达。
  networkDown,

  /// 服务器问题：拒绝连接、/health 异常、无响应。
  serverDown,
}

/// 一次健康探测的结果。
class ProbeOutcome {
  final ConnectivityState state;

  /// 给用户看的原因文案（已区分网络/服务器，见本文件头注释）。
  final String detail;

  const ProbeOutcome(this.state, this.detail);
}

/// 健康探测函数类型（可注入 fake，便于测试 [ConnectivityMonitor]）。
typedef HealthProbe = Future<ProbeOutcome> Function(String baseUrl);

/// 默认探测：先 TCP 建连区分网络/服务器，再 GET /health 验服务。
///
/// [httpClient] 可注入（测试用）；不传则每次探测新建一个短命 client。
Future<ProbeOutcome> defaultHealthProbe(
  String baseUrl, {
  http.Client? httpClient,
}) async {
  final uri = Uri.tryParse(baseUrl);
  if (uri == null || !uri.hasScheme || uri.host.isEmpty) {
    return const ProbeOutcome(
      ConnectivityState.serverDown,
      '服务器地址格式不正确，请在设置页检查地址',
    );
  }
  final port = uri.hasPort
      ? uri.port
      : (uri.scheme == 'https' ? 443 : 80);

  // 第 1 步：TCP 建连。失败原因决定是“网络断了”还是“服务器挂了”。
  try {
    final socket = await Socket.connect(
      uri.host,
      port,
      timeout: const Duration(seconds: 3),
    );
    await socket.close();
  } on SocketException catch (e) {
    final code = e.osError?.errorCode;
    final message = e.message;
    if (code == 111) {
      // ECONNREFUSED：主机通、端口没人听 → 服务没起来。
      return const ProbeOutcome(
        ConnectivityState.serverDown,
        '服务器拒绝连接，服务可能未启动或端口未开放',
      );
    }
    if (message.contains('Failed host lookup') || code == -2 || code == -3) {
      return const ProbeOutcome(
        ConnectivityState.networkDown,
        '无法解析服务器域名，请检查网络连接与 DNS 设置',
      );
    }
    return ProbeOutcome(
      ConnectivityState.networkDown,
      '无法连接到服务器：${_shortError(e)}，请检查网络连接',
    );
  } on TimeoutException {
    return const ProbeOutcome(
      ConnectivityState.networkDown,
      '连接服务器超时，请检查网络连接',
    );
  }

  // 第 2 步：TCP 通了，验 /health。任何异常都算服务器侧问题。
  final client = httpClient ?? http.Client();
  final closeClient = httpClient == null;
  try {
    final response = await client
        .get(Uri.parse('$baseUrl/health'))
        .timeout(const Duration(seconds: 3));
    if (response.statusCode != 200) {
      return ProbeOutcome(
        ConnectivityState.serverDown,
        '服务器返回 HTTP ${response.statusCode}，服务可能未正常启动',
      );
    }
    dynamic decoded;
    try {
      decoded = jsonDecode(response.body);
    } catch (_) {
      return const ProbeOutcome(
        ConnectivityState.serverDown,
        '服务器返回的不是聚众客服数据（可能是 Nginx 未代理到后端），请联系管理员检查部署',
      );
    }
    if (decoded is! Map<String, dynamic> || decoded['ok'] != true) {
      return const ProbeOutcome(
        ConnectivityState.serverDown,
        '服务器报告不健康，请稍后重试或联系管理员',
      );
    }
    if (decoded['version'] is! String ||
        (decoded['version'] as String).isEmpty) {
      return const ProbeOutcome(
        ConnectivityState.serverDown,
        '服务器未返回版本号，服务可能未正常启动',
      );
    }
    return const ProbeOutcome(ConnectivityState.online, '');
  } on TimeoutException {
    return const ProbeOutcome(
      ConnectivityState.serverDown,
      '服务器无响应（/health 超时），服务可能挂了',
    );
  } catch (e) {
    return ProbeOutcome(
      ConnectivityState.serverDown,
      '服务器连接异常：${_shortError(e)}',
    );
  } finally {
    if (closeClient) client.close();
  }
}

String _shortError(Object e) {
  final text = e.toString();
  return text.length > 120 ? '${text.substring(0, 120)}…' : text;
}

/// 离线页展示用的文案（按状态区分网络/服务器，见本文件头注释）。
({String title, String hint}) offlineCopy(ConnectivityState state) {
  return switch (state) {
    ConnectivityState.online => (title: '已连接', hint: ''),
    ConnectivityState.networkDown => (
      title: '网络已断开',
      hint: '可能是本机网络断了、DNS 解析失败或代理配置有误。\n网络恢复后客户端会自动重连，也可以手动重试。',
    ),
    ConnectivityState.serverDown => (
      title: '无法连接到服务器',
      hint: '本机网络正常，但服务器无响应或返回异常，\n可能是服务停了、部署未启动或代理配置有误。\n服务恢复后客户端会自动重连，也可以手动重试。',
    ),
  };
}

/// 连接监控器：探测 + 离线自动重连倒计时。
///
/// - 在线时不轮询（调用方在工作台正常轮询失败时调 [reportFailure] 或
///   直接 [start] 后由本监控器接管探测）；
/// - 离线时每 [retryInterval]（默认 5 秒，Electron 同款）自动探一次，
///   恢复即发 [onStateChanged]；
/// - [countdown] 每秒广播距下次自动重试的秒数，供离线页显示倒计时。
class ConnectivityMonitor {
  ConnectivityMonitor({
    required this.baseUrl,
    HealthProbe? probe,
    this.retryInterval = const Duration(seconds: 5),
  }) : _probe = probe ?? defaultHealthProbe;

  /// 服务端地址（如 https://kefu.example.com）。
  final String baseUrl;

  /// 离线自动重试间隔（默认 5 秒）。
  final Duration retryInterval;

  final HealthProbe _probe;

  final _stateController = StreamController<ConnectivityState>.broadcast();
  final _countdownController = StreamController<int>.broadcast();

  /// 状态变化流（online / networkDown / serverDown）。
  Stream<ConnectivityState> get onStateChanged => _stateController.stream;

  /// 距下次自动重试的秒数流（仅离线时每秒广播）。
  Stream<int> get countdown => _countdownController.stream;

  ConnectivityState _state = ConnectivityState.online;
  bool _hasBroadcast = false;
  ProbeOutcome? _lastOutcome;
  Timer? _retryTimer;
  Timer? _countdownTimer;
  int _secondsLeft = 0;
  bool _running = false;
  bool _probing = false;

  ConnectivityState get state => _state;

  /// 最近一次探测结果（含给用户看的原因文案）。
  ProbeOutcome? get lastOutcome => _lastOutcome;

  /// 开始监控：立即探一次；离线则进入自动重试循环。
  Future<void> start() async {
    if (_running) return;
    _running = true;
    await _probeOnce();
  }

  /// 工作台轮询失败时调用：立即进入离线探测（不等下一次定时）。
  Future<void> reportFailure() async {
    if (!_running) {
      _running = true;
    }
    await _probeOnce();
  }

  /// 手动立即重试一次（离线页“立即重试”按钮用）。
  Future<void> retryNow() async {
    _stopTimers();
    await _probeOnce();
  }

  Future<void> _probeOnce() async {
    if (_probing) return;
    _probing = true;
    try {
      final outcome = await _probe(baseUrl);
      _lastOutcome = outcome;
      _setState(outcome.state);
      if (outcome.state == ConnectivityState.online) {
        _stopTimers();
      } else {
        _startRetryLoop();
      }
    } finally {
      _probing = false;
    }
  }

  void _startRetryLoop() {
    _stopTimers();
    _secondsLeft = retryInterval.inSeconds;
    _countdownController.add(_secondsLeft);
    _countdownTimer = Timer.periodic(const Duration(seconds: 1), (_) {
      _secondsLeft -= 1;
      if (_secondsLeft <= 0) {
        _countdownController.add(0);
        return;
      }
      _countdownController.add(_secondsLeft);
    });
    _retryTimer = Timer.periodic(retryInterval, (_) {
      unawaited(_probeOnce());
    });
  }

  void _setState(ConnectivityState next) {
    // 首次探测必须广播（哪怕与初始 online 相同）：监听方靠这次广播
    // 记录“曾经在线”，否则之后离线时离线页永远不显示（实测）。
    if (next == _state && _hasBroadcast) return;
    _state = next;
    _hasBroadcast = true;
    _stateController.add(next);
  }

  void _stopTimers() {
    _retryTimer?.cancel();
    _retryTimer = null;
    _countdownTimer?.cancel();
    _countdownTimer = null;
  }

  /// 停止监控（回到工作台正常轮询后调用）。
  Future<void> stop() async {
    _running = false;
    _stopTimers();
  }

  Future<void> dispose() async {
    await stop();
    await _stateController.close();
    await _countdownController.close();
  }
}
