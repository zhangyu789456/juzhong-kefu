/// 通话状态机（API.md §3.14、§4.3）。
///
/// 覆盖的完整流程（只凭登录会话鉴权，客服侧不传 visitorToken，
/// 见 API.md §1.5）：
/// - 主叫：startCall → dialing（响铃）→ 对方接听（getCallSignals
///   返回 call.status=accepted）→ active → endCall → ended；
/// - 被叫：listCallHistory 每 2 秒扫描最近会话的 ringing 通话 →
///   incoming 弹窗 → acceptCall / rejectCall；
/// - 响铃 60 秒无应答：调用方调 endCall，服务端记 missed，
///   界面提示转文字留言；
/// - 通话中：getCallSignals 每 1 秒增量拉取对方信令（afterId 游标，
///   fromRole=visitor），offer/answer/ice-candidate/bye 按序处理，
///   同时用返回的 call.status 同步接听/拒绝/结束/未接听；
/// - 音视频采集走 [WebRtcEngine]；引擎不可用时信令流程照常，
///   但 [mediaNotice] 明确标注“音视频待验证”，[isMediaConnected]
///   保持 false，绝不伪造通话接通。
///
/// 计时说明：响铃/通话计时用本地 1 秒定时器；通话开始时刻以服务端
/// 接听时刻（call.startedAt）为准，本地计时仅作展示。
library;

import 'dart:async';

import 'package:flutter/foundation.dart';

import '../api/actions.dart';
import '../api/api_client.dart';
import '../models/call.dart';
import '../ui/call/transfer_helpers.dart';
import '../ui/call/webrtc_engine.dart';

/// 通话阶段。
enum CallPhase {
  /// 空闲（无通话）。
  idle,

  /// 主叫响铃中（已 startCall，等对方接听）。
  dialing,

  /// 来电响铃中（等本客服接听/拒绝）。
  incoming,

  /// 通话进行中（已接听）。
  active,

  /// 已结束（挂断/拒绝/未接听后，展示结束摘要直至下一次通话）。
  ended,
}

/// 通话控制器：持有一次通话的全部状态，供通话界面订阅。
class CallController extends ChangeNotifier {
  CallController({
    required this.api,
    WebRtcEngine? engine,
    this.myName = '',
    this.ringTimeout = const Duration(seconds: 60),
    this.signalInterval = const Duration(seconds: 1),
    this.scanInterval = const Duration(seconds: 2),
  }) : _engine = engine ?? StubWebRtcEngine();

  final JuzhongApi api;
  final WebRtcEngine _engine;

  /// 本客服姓名（用于展示“我发起的通话”等文案）。
  final String myName;

  /// 响铃超时（API.md §4.3：60 秒）。
  final Duration ringTimeout;

  /// 信令轮询间隔（API.md §4.3：1 秒）。
  final Duration signalInterval;

  /// 来电扫描间隔（API.md §4.3：2 秒）。
  final Duration scanInterval;

  /// 当前通话（dialing / incoming / active / ended 阶段均有值）。
  CallSession? currentCall;

  /// 当前阶段。
  CallPhase phase = CallPhase.idle;

  /// 通话进行时长（active 阶段每秒递增；startedAt 以服务端为准）。
  Duration elapsed = Duration.zero;

  /// 响铃等待时长（dialing / incoming 阶段每秒递增）。
  Duration ringElapsed = Duration.zero;

  /// 最近一次错误（服务端中文错误原文或本地文案，直接展示）。
  String? error;

  /// 麦克风/摄像头权限是否被拒（为 true 时界面须明确提示去系统设置开启）。
  bool permissionDenied = false;

  /// 音视频状态说明：引擎不可用时为“音视频待验证”提示；就绪时为空。
  String? get mediaNotice {
    if (!_engine.isAvailable) {
      return '音视频待验证：${_engine.unavailableReason}。信令已接通，通话状态以服务端为准。';
    }
    return null;
  }

  /// 音视频是否真的接通（对端媒体已到达）。引擎不可用时恒为 false。
  bool get isMediaConnected => _engine.hasRemoteMedia;

  /// 本地是否已静音。
  bool get isMuted => _engine.isMuted;

  /// 本地摄像头是否已关闭。
  bool get isCameraOff => _engine.isCameraOff;

  /// 是否正处在一次通话中（响铃/来电/进行中）。
  bool get isInCall =>
      phase == CallPhase.dialing ||
      phase == CallPhase.incoming ||
      phase == CallPhase.active;

  /// 60 秒未接听后的提示（转文字留言）。
  String? missedHint;

  /// 结束摘要（如“通话结束，时长 03:25”），ended 阶段展示。
  String? endSummary;

  /// 最近一次未接来电（missed 时记下，供资料区/统计页提示）。
  CallSession? lastMissedCall;

  /// 收到对方信令条数（仅计数，不展示 SDP 内容）。
  int signalsReceived = 0;

  /// 来电时回调（工作台可据此响提示音/弹横幅）。
  void Function(CallSession call)? onIncomingCall;

  /// 接听来电后回调（工作台据此切到对应会话）。
  void Function(int conversationId)? onSwitchConversation;

  Timer? _elapsedTimer;
  Timer? _signalTimer;
  Timer? _ringTimer;
  Timer? _scanTimer;
  int _afterId = 0;
  List<int> _watchedConversationIds = const [];
  bool _busy = false;

  WebRtcEngine get engine => _engine;

  // ==================== 主叫 ====================

  /// 发起语音/视频通话（工作台顶栏与聊天区入口调用）。
  ///
  /// 顺序：先开本地媒体（引擎可用时；权限被拒则直接失败、不调
  /// startCall，避免响铃后无声）；再调 startCall；成功后进入
  /// dialing，启动信令轮询与 60 秒响铃超时。引擎不可用时只走信令，
  /// [mediaNotice] 标注待验证。
  Future<void> startOutgoingCall({
    required int conversationId,
    required String type,
    String? peerName,
  }) async {
    if (isInCall) {
      error = '已有进行中的通话，请先挂断';
      notifyListeners();
      return;
    }
    error = null;
    permissionDenied = false;
    missedHint = null;
    endSummary = null;
    if (_engine.isAvailable) {
      try {
        await _engine.prepare(video: type == 'video');
      } on WebRtcPermissionDeniedException catch (e) {
        permissionDenied = true;
        error = e.message;
        notifyListeners();
        return;
      } on WebRtcUnavailableException catch (e) {
        error = e.message;
        notifyListeners();
        return;
      } catch (e) {
        error = '打开麦克风/摄像头失败：$e';
        notifyListeners();
        return;
      }
    }
    try {
      final call = await api.startCall(
        conversationId: conversationId,
        type: type,
        callerRole: 'agent',
      );
      if (call.id == 0) {
        error = '发起通话失败：服务端未返回通话记录';
        notifyListeners();
        return;
      }
      currentCall = call;
      phase = CallPhase.dialing;
      ringElapsed = Duration.zero;
      elapsed = Duration.zero;
      _afterId = 0;
      _startTimers();
      // 主叫方先发 offer（引擎可用时）；信令失败不中断响铃，
      // 对方仍可凭服务端状态接听，媒体协商在接听后继续。
      if (_engine.isAvailable) {
        try {
          final offer = await _engine.createOffer();
          await api.sendCallSignal(
            sessionId: call.id,
            sender: 'agent',
            kind: 'offer',
            payload: offer,
          );
        } catch (_) {
          // offer 发送失败不中断响铃；信令轮询会继续同步状态。
        }
      }
      notifyListeners();
    } on ApiException catch (e) {
      error = e.message;
      notifyListeners();
    }
  }

  // ==================== 被叫 / 来电扫描 ====================

  /// 设置要扫描来电的会话 id 列表（工作台传入最近会话），并启动
  /// 2 秒扫描。只在 phase==idle 时扫描；已有通话时不弹新来电。
  void startIncomingScan(List<int> conversationIds) {
    _watchedConversationIds = List.of(conversationIds);
    _scanTimer?.cancel();
    if (conversationIds.isEmpty) return;
    _scanTimer = Timer.periodic(scanInterval, (_) {
      unawaited(scanOnce());
    });
  }

  void stopIncomingScan() {
    _scanTimer?.cancel();
    _scanTimer = null;
  }

  /// 扫描一次：逐个会话调 listCallHistory，找 status=ringing 且
  /// callerRole 与己方不同（即访客来电）的通话，命中即进 incoming。
  /// 供定时器与测试调用。
  Future<void> scanOnce() async {
    if (phase != CallPhase.idle || _busy) return;
    _busy = true;
    try {
      for (final conversationId in _watchedConversationIds) {
        if (phase != CallPhase.idle) break;
        List<CallSession> history;
        try {
          history = await api.listCallHistory(conversationId: conversationId);
        } on ApiException {
          continue;
        }
        for (final call in history) {
          if (call.isRinging && call.callerRole != 'agent') {
            currentCall = call;
            phase = CallPhase.incoming;
            ringElapsed = Duration.zero;
            elapsed = Duration.zero;
            error = null;
            missedHint = null;
            endSummary = null;
            _startRingTimer();
            _startElapsedTimer();
            onIncomingCall?.call(call);
            notifyListeners();
            return;
          }
        }
      }
    } finally {
      _busy = false;
    }
  }

  /// 接听来电：调 acceptCall，成功后进 active 并切到对应会话。
  /// 媒体在接听后打开；权限被拒时通话仍为已接听（服务端状态），
  /// 但 [permissionDenied] 置 true、界面须明确提示并建议挂断后
  /// 改用文字沟通，不得假装音视频已通。
  Future<void> acceptIncoming() async {
    final call = currentCall;
    if (call == null || phase != CallPhase.incoming) return;
    error = null;
    permissionDenied = false;
    try {
      final accepted = await api.acceptCall(sessionId: call.id);
      currentCall = accepted;
      phase = CallPhase.active;
      elapsed = _elapsedFromServer(accepted);
      _startTimers();
      onSwitchConversation?.call(accepted.conversationId);
      if (_engine.isAvailable) {
        try {
          await _engine.prepare(video: accepted.type == 'video');
        } on WebRtcPermissionDeniedException catch (e) {
          permissionDenied = true;
          error = e.message;
        } catch (e) {
          error = '打开麦克风/摄像头失败：$e';
        }
      }
      notifyListeners();
    } on ApiException catch (e) {
      error = e.message;
      notifyListeners();
    }
  }

  /// 拒绝来电。
  Future<void> rejectIncoming() async {
    final call = currentCall;
    if (call == null || phase != CallPhase.incoming) return;
    try {
      final rejected = await api.rejectCall(sessionId: call.id);
      _finishCall(rejected, summary: '已拒绝来电');
    } on ApiException catch (e) {
      error = e.message;
      notifyListeners();
    }
  }

  // ==================== 挂断 / 结束 ====================

  /// 挂断当前通话（通话中界面大红按钮）。
  /// accepted→ended 按接听时长出结束摘要；ringing→服务端记 missed。
  Future<void> endCurrentCall() async {
    final call = currentCall;
    if (call == null || !isInCall) return;
    final wasRinging = phase == CallPhase.dialing || phase == CallPhase.incoming;
    try {
      final ended = await api.endCall(sessionId: call.id);
      if (wasRinging) {
        _finishCall(ended, summary: '对方未接听，已记为未接来电');
        lastMissedCall = ended.status == 'missed' ? ended : null;
        missedHint = '对方未接听，可转文字留言继续沟通。';
      } else {
        _finishCall(ended);
      }
    } on ApiException catch (e) {
      error = e.message;
      notifyListeners();
    }
  }

  /// 信令轮询一次（1 秒定时器与测试调用）：增量拉取对方信令并
  /// 同步服务端通话状态。
  Future<void> pollSignalsOnce() async {
    final call = currentCall;
    if (call == null || !isInCall || _busy) return;
    _busy = true;
    try {
      final result = await api.getCallSignals(
        sessionId: call.id,
        afterId: _afterId,
        fromRole: 'visitor',
      );
      for (final signal in result.signals) {
        if (signal.id > _afterId) _afterId = signal.id;
        signalsReceived++;
        await _handleSignal(signal.kind, signal.payload);
      }
      final serverCall = result.call;
      if (serverCall != null) _syncServerCall(serverCall);
    } on ApiException catch (e) {
      // 轮询失败不中断通话，下次继续；只记录错误供界面提示。
      error = e.message;
      notifyListeners();
    } finally {
      _busy = false;
    }
  }

  /// 按会话拉取通话记录（资料区“通话记录”用）。
  Future<List<CallSession>> loadHistory(int conversationId) async {
    return api.listCallHistory(conversationId: conversationId);
  }

  // ==================== 通话中控制 ====================

  void toggleMute() {
    _engine.setMuted(!_engine.isMuted);
    notifyListeners();
  }

  void toggleCamera() {
    _engine.setCameraEnabled(_engine.isCameraOff);
    notifyListeners();
  }

  /// 关闭结束摘要卡片，回到 idle（供通话结束后的“关闭”按钮调用）。
  void dismissEnded() {
    if (phase != CallPhase.ended) return;
    phase = CallPhase.idle;
    endSummary = null;
    missedHint = null;
    currentCall = null;
    notifyListeners();
  }

  // ==================== 内部 ====================

  Future<void> _handleSignal(String kind, String payload) async {
    if (!_engine.isAvailable) return;
    try {
      switch (kind) {
        case 'offer':
          final answer = await _engine.handleRemoteOffer(payload);
          final call = currentCall;
          if (call != null) {
            await api.sendCallSignal(
              sessionId: call.id,
              sender: 'agent',
              kind: 'answer',
              payload: answer,
            );
          }
        case 'answer':
          await _engine.handleRemoteAnswer(payload);
        case 'ice-candidate':
          await _engine.addIceCandidate(payload);
        case 'bye':
          await endCurrentCall();
      }
    } on WebRtcUnavailableException {
      // 信令-only 模式：忽略媒体协商失败。
    } catch (_) {
      // 单条信令处理失败不中断通话。
    }
  }

  void _syncServerCall(CallSession serverCall) {
    currentCall = serverCall;
    switch (serverCall.status) {
      case 'accepted':
        if (phase == CallPhase.dialing || phase == CallPhase.incoming) {
          phase = CallPhase.active;
          elapsed = _elapsedFromServer(serverCall);
          _ringTimer?.cancel();
          _ringTimer = null;
          notifyListeners();
        }
      case 'rejected':
        _finishCall(serverCall, summary: '对方已拒绝通话');
      case 'missed':
        lastMissedCall = serverCall;
        missedHint = '对方未接听，可转文字留言继续沟通。';
        _finishCall(serverCall, summary: '对方未接听，已记为未接来电');
      case 'ended':
        _finishCall(serverCall);
    }
  }

  void _finishCall(CallSession call, {String? summary}) {
    _stopTimers();
    currentCall = call;
    phase = CallPhase.ended;
    endSummary =
        summary ?? '通话结束，时长 ${formatCallDuration(_callDuration(call))}';
    notifyListeners();
  }

  Duration _callDuration(CallSession call) {
    // 服务端已算好的通话时长优先（endCall 返回的 durationSeconds）。
    if (call.durationSeconds > 0) {
      return Duration(seconds: call.durationSeconds);
    }
    if (call.startedAt != null) {
      final end = call.endedAt ?? DateTime.now();
      final d = end.difference(call.startedAt!);
      return d.isNegative ? Duration.zero : d;
    }
    return elapsed;
  }

  Duration _elapsedFromServer(CallSession call) {
    if (call.startedAt == null) return Duration.zero;
    final d = DateTime.now().difference(call.startedAt!);
    return d.isNegative ? Duration.zero : d;
  }

  void _startTimers() {
    _startElapsedTimer();
    _startSignalTimer();
    _startRingTimer();
  }

  void _startElapsedTimer() {
    _elapsedTimer?.cancel();
    _elapsedTimer = Timer.periodic(const Duration(seconds: 1), (_) {
      if (phase == CallPhase.active) {
        elapsed += const Duration(seconds: 1);
      } else if (phase == CallPhase.dialing || phase == CallPhase.incoming) {
        ringElapsed += const Duration(seconds: 1);
      }
      notifyListeners();
    });
  }

  void _startSignalTimer() {
    _signalTimer?.cancel();
    _signalTimer = Timer.periodic(signalInterval, (_) {
      unawaited(pollSignalsOnce());
    });
  }

  void _startRingTimer() {
    _ringTimer?.cancel();
    if (phase != CallPhase.dialing && phase != CallPhase.incoming) return;
    _ringTimer = Timer(ringTimeout, () {
      unawaited(_onRingTimeout());
    });
  }

  /// 响铃超时：60 秒无应答，调用方调 endCall，服务端记 missed。
  Future<void> _onRingTimeout() async {
    if (phase != CallPhase.dialing && phase != CallPhase.incoming) return;
    final call = currentCall;
    if (call == null) return;
    try {
      final ended = await api.endCall(sessionId: call.id);
      lastMissedCall = ended;
      missedHint = '对方 60 秒未接听，已记为未接来电，可转文字留言继续沟通。';
      _finishCall(ended, summary: '对方未接听，已记为未接来电');
    } on ApiException catch (e) {
      error = e.message;
      notifyListeners();
    }
  }

  void _stopTimers() {
    _elapsedTimer?.cancel();
    _elapsedTimer = null;
    _signalTimer?.cancel();
    _signalTimer = null;
    _ringTimer?.cancel();
    _ringTimer = null;
  }

  @override
  void dispose() {
    _stopTimers();
    stopIncomingScan();
    unawaited(_engine.dispose());
    super.dispose();
  }
}
