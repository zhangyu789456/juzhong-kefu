/// 轮询定时器工具类（只提供定时器，不写任何业务轮询逻辑）。
///
/// 业务轮询的间隔口径见 API.md §4：
/// - 对话列表 / 对话详情 / 转账红包 / 访客监控：可见 3 秒，后台 12 秒，
///   切回可见立即拉取一次（后台仍轮询，refetchIntervalInBackground）。
/// - 工单 / 统计 / 通知：固定 10 秒。
/// - 通话信令（getCallSignals）：1 秒；来电扫描 2 秒；响铃超时 60 秒
///   由调用方另行计时。
/// - getSession：30 秒（不在本工具预设档位内，调用方用固定档）。
///
/// 使用方式：构造时传入 [onTick] 回调（由调用方执行一次拉取），
/// 选一档 start；[stop] 随时停止；[tickNow] 立即触发一次。
/// 自适应档用 WidgetsBindingObserver 监听 AppLifecycleState：
/// resumed → 前台间隔并立即拉一次；paused/inactive/detached/hidden
/// → 后台间隔。
library;

import 'dart:async';

import 'package:flutter/widgets.dart';

/// 轮询档位。
enum PollingMode {
  /// 自适应：可见 [foregroundInterval] / 后台 [backgroundInterval]。
  adaptive,

  /// 固定间隔。
  fixed,
}

class PollingTimer with WidgetsBindingObserver {
  /// 每次到时执行的回调（调用方在这里做一次拉取）。
  /// 回调返回的 Future 会被等待完成后再排下一次（避免重叠请求）。
  final Future<void> Function() onTick;

  /// 可见（前台）间隔，默认 3 秒（API.md §4.1）。
  /// SSE 连上后由调用方经 [setIntervals] 放宽到 15 秒兜底。
  Duration foregroundInterval;

  /// 后台间隔，默认 12 秒（API.md §4.1）；SSE 连上后放宽到 30 秒。
  Duration backgroundInterval;

  Timer? _timer;
  bool _running = false;
  bool _observing = false;
  bool _tickInFlight = false;
  bool _tickQueued = false;
  PollingMode _mode = PollingMode.fixed;
  Duration _currentInterval = const Duration(seconds: 3);

  PollingTimer({
    required this.onTick,
    this.foregroundInterval = const Duration(seconds: 3),
    this.backgroundInterval = const Duration(seconds: 12),
  });

  /// 是否正在运行。
  bool get isRunning => _running;

  /// 当前生效的间隔（自适应档随前后台切换；固定档即设定值）。
  Duration get currentInterval => _currentInterval;

  /// 自适应档：可见 3 秒 / 后台 12 秒（默认），并监听前后台切换。
  void startAdaptive() {
    _mode = PollingMode.adaptive;
    _start(_isForeground ? foregroundInterval : backgroundInterval);
    _beginObserving();
  }

  /// 固定间隔档（如 10 秒档、1 秒档通话信令、2 秒来电扫描）。
  void startFixed(Duration interval) {
    _mode = PollingMode.fixed;
    _start(interval);
  }

  /// 10 秒档：工单 / 统计 / 通知（API.md §4.1）。
  void startTenSeconds() => startFixed(const Duration(seconds: 10));

  /// 1 秒档：通话信令轮询（API.md §4.3）。
  void startOneSecond() => startFixed(const Duration(seconds: 1));

  /// 运行时调整自适应档间隔（如 SSE 连上放宽、断开恢复）。
  /// 正在运行的自适应档立即按新间隔重排（不额外触发拉取，
  /// 调用方需要时自行 tickNow）；固定档只记录、不影响当前定时器。
  void setIntervals({
    required Duration foreground,
    required Duration background,
  }) {
    foregroundInterval = foreground;
    backgroundInterval = background;
    if (_running && _mode == PollingMode.adaptive) {
      _start(_isForeground ? foregroundInterval : backgroundInterval);
    } else if (!_running) {
      _currentInterval = foregroundInterval;
    }
  }

  /// 立即触发一次回调（不等下一次到时；如切回可见、SSE invalidate）。
  /// 若上一次回调仍在执行中，不重叠执行，但记一笔排队：当前回调
  /// 结束后立即再跑一次，避免 SSE 信号落在拉取途中被吞掉。
  Future<void> tickNow() => _fire();

  /// 停止轮询（可随时再次 start）。
  void stop() {
    _timer?.cancel();
    _timer = null;
    _running = false;
    _tickQueued = false;
  }

  /// 停止并取消前后台监听；持有者 dispose 时调用。
  void dispose() {
    stop();
    _endObserving();
  }

  bool get _isForeground {
    final state = WidgetsBinding.instance.lifecycleState;
    return state == null || state == AppLifecycleState.resumed;
  }

  void _beginObserving() {
    if (_observing) return;
    WidgetsBinding.instance.addObserver(this);
    _observing = true;
  }

  void _endObserving() {
    if (!_observing) return;
    WidgetsBinding.instance.removeObserver(this);
    _observing = false;
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (!_running || _mode != PollingMode.adaptive) return;
    if (state == AppLifecycleState.resumed) {
      // 切回可见：立即拉取一次并恢复前台间隔。
      _start(foregroundInterval);
      unawaited(_fire());
    } else if (state == AppLifecycleState.paused ||
        state == AppLifecycleState.inactive ||
        state == AppLifecycleState.detached ||
        state == AppLifecycleState.hidden) {
      _start(backgroundInterval);
    }
  }

  void _start(Duration interval) {
    _timer?.cancel();
    _currentInterval = interval;
    _running = true;
    _timer = Timer.periodic(interval, (_) {
      unawaited(_fire());
    });
  }

  Future<void> _fire() async {
    if (_tickInFlight) {
      _tickQueued = true;
      return;
    }
    _tickInFlight = true;
    try {
      await onTick();
    } finally {
      _tickInFlight = false;
    }
    if (_tickQueued) {
      _tickQueued = false;
      await _fire();
    } else {
      _tickQueued = false;
    }
  }
}
