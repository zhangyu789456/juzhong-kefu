/// 通话状态机单元测试（CallController）：
///
/// 用 http 的 MockClient 模拟服务端动作，不联网调真实服务器。
/// 覆盖：主叫拨号→接听→挂断、60 秒响铃超时记 missed、来电扫描→
/// 接听/拒绝、已有通话时拒绝新呼叫、权限被拒时不发起通话。
library;

import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import 'package:juzhong_kefu/api/actions.dart';
import 'package:juzhong_kefu/api/api_client.dart';
import 'package:juzhong_kefu/api/token_storage.dart';
import 'package:juzhong_kefu/state/call_state.dart';
import 'package:juzhong_kefu/ui/call/transfer_helpers.dart';
import 'package:juzhong_kefu/ui/call/webrtc_engine.dart';

/// 可用但可控的假引擎（isAvailable=true，便于测媒体就绪/权限被拒路径）。
class FakeAvailableEngine implements WebRtcEngine {
  bool denyPermission = false;
  bool prepared = false;
  bool _muted = false;
  bool _cameraOff = false;

  @override
  bool get isAvailable => true;

  @override
  String get unavailableReason => '';

  @override
  MediaState get mediaState => prepared ? MediaState.ready : MediaState.unknown;

  @override
  bool get hasRemoteMedia => false;

  @override
  bool get isMuted => _muted;

  @override
  bool get isCameraOff => _cameraOff;

  @override
  Stream<String> get onIceCandidate => const Stream<String>.empty();

  @override
  Stream<void> get onRemoteMediaChanged => const Stream<void>.empty();

  @override
  Future<void> prepare({required bool video}) async {
    if (denyPermission) {
      throw const WebRtcPermissionDeniedException(
        '无法访问麦克风/摄像头：请在系统设置中允许聚众客服使用麦克风与摄像头后重试。',
      );
    }
    prepared = true;
  }

  @override
  Future<String> createOffer() async => '{"type":"offer","sdp":"fake"}';

  @override
  Future<String> handleRemoteOffer(String offerJson) async =>
      '{"type":"answer","sdp":"fake"}';

  @override
  Future<void> handleRemoteAnswer(String answerJson) async {}

  @override
  Future<void> addIceCandidate(String candidateJson) async {}

  @override
  void setMuted(bool muted) {
    _muted = muted;
  }

  @override
  void setCameraEnabled(bool enabled) {
    _cameraOff = !enabled;
  }

  @override
  Widget buildLocalVideoView() => const SizedBox.shrink();

  @override
  Widget buildRemoteVideoView() => const SizedBox.shrink();

  @override
  Future<void> dispose() async {}
}

Map<String, dynamic> _callJson({
  int id = 11,
  int conversationId = 7,
  String type = 'voice',
  String callerRole = 'agent',
  String status = 'ringing',
  String? startedAt,
  int durationSeconds = 0,
}) {
  return {
    'id': id,
    'conversationId': conversationId,
    'type': type,
    'callerRole': callerRole,
    'callerName': callerRole == 'agent' ? '客服小聚' : '访客A',
    'calleeName': callerRole == 'agent' ? '访客A' : '客服小聚',
    'status': status,
    'startedAt': startedAt,
    'endedAt': null,
    'durationSeconds': durationSeconds,
    'createdAt': '2026-12-10T12:00:00.000Z',
  };
}

/// 按动作名路由的 MockClient；[seen] 记录收到的动作名（顺序）。
MockClient makeMock({
  required Map<String, Map<String, dynamic> Function(Map<String, dynamic>)>
  handlers,
  List<String>? seen,
}) {
  return MockClient((request) async {
    final body = jsonDecode(request.body) as Map<String, dynamic>;
    final action = body['action'] as String;
    seen?.add(action);
    final handler = handlers[action];
    if (handler == null) {
      return http.Response(
        jsonEncode({'error': '未知动作 $action'}),
        500,
        headers: {'content-type': 'application/json'},
      );
    }
    final data = handler(body['args'] as Map<String, dynamic>);
    return http.Response(
      jsonEncode({'data': data}),
      200,
      headers: {'content-type': 'application/json'},
    );
  });
}

JuzhongApi makeApi(MockClient mock) {
  final client = ApiClient(
    baseUrl: 'https://example.invalid',
    tokenStorage: InMemoryTokenStorage(),
    httpClient: mock,
  );
  return JuzhongApi(client);
}

void main() {
  group('formatCallDuration', () {
    test('mm:ss 与 h:mm:ss', () {
      expect(formatCallDuration(Duration.zero), '00:00');
      expect(formatCallDuration(const Duration(seconds: 65)), '01:05');
      expect(formatCallDuration(const Duration(seconds: 3725)), '1:02:05');
    });
  });

  group('CallController 主叫流程', () {
    late CallController controller;
    late List<String> seen;

    tearDown(() {
      controller.dispose();
    });

    test('拨号 → 对方接听（信令同步）→ 挂断出结束摘要', () async {
      seen = [];
      final mock = makeMock(
        seen: seen,
        handlers: {
          'startCall': (_) => {'call': _callJson(status: 'ringing')},
          'getCallSignals': (_) => {
            'call': _callJson(
              status: 'accepted',
              startedAt: DateTime.now().toUtc().toIso8601String(),
            ),
            'signals': [],
          },
          'endCall': (_) => {
            'call': _callJson(status: 'ended', durationSeconds: 125),
          },
        },
      );
      controller = CallController(
        api: makeApi(mock),
        signalInterval: const Duration(hours: 1),
        scanInterval: const Duration(hours: 1),
      );

      await controller.startOutgoingCall(conversationId: 7, type: 'voice');
      expect(controller.phase, CallPhase.dialing);
      expect(controller.currentCall?.id, 11);
      // 信令-only 模式：音视频待验证，但信令流程真实进行。
      expect(controller.isMediaConnected, isFalse);
      expect(controller.mediaNotice, contains('音视频待验证'));

      await controller.pollSignalsOnce();
      expect(controller.phase, CallPhase.active);

      await controller.endCurrentCall();
      expect(controller.phase, CallPhase.ended);
      expect(controller.endSummary, contains('通话结束'));
      expect(seen, contains('endCall'));
    });

    test('60 秒无应答记 missed 并提示转文字留言', () async {
      seen = [];
      final mock = makeMock(
        seen: seen,
        handlers: {
          'startCall': (_) => {'call': _callJson(status: 'ringing')},
          'endCall': (_) => {'call': _callJson(status: 'missed')},
        },
      );
      controller = CallController(
        api: makeApi(mock),
        ringTimeout: const Duration(milliseconds: 100),
        signalInterval: const Duration(hours: 1),
        scanInterval: const Duration(hours: 1),
      );

      await controller.startOutgoingCall(conversationId: 7, type: 'voice');
      expect(controller.phase, CallPhase.dialing);
      await Future.delayed(const Duration(milliseconds: 400));
      expect(controller.phase, CallPhase.ended);
      expect(controller.lastMissedCall?.status, 'missed');
      expect(controller.missedHint, contains('文字留言'));
      expect(seen, contains('endCall'));
    });

    test('已有通话时拒绝新呼叫', () async {
      final mock = makeMock(
        handlers: {
          'startCall': (_) => {'call': _callJson(status: 'ringing')},
        },
      );
      controller = CallController(
        api: makeApi(mock),
        signalInterval: const Duration(hours: 1),
        scanInterval: const Duration(hours: 1),
      );
      await controller.startOutgoingCall(conversationId: 7, type: 'voice');
      expect(controller.phase, CallPhase.dialing);
      await controller.startOutgoingCall(conversationId: 8, type: 'video');
      expect(controller.error, contains('已有进行中的通话'));
      expect(controller.phase, CallPhase.dialing);
    });

    test('权限被拒时不调 startCall、不响铃', () async {
      seen = [];
      final engine = FakeAvailableEngine()..denyPermission = true;
      final mock = makeMock(
        seen: seen,
        handlers: {
          'startCall': (_) => {'call': _callJson(status: 'ringing')},
        },
      );
      controller = CallController(
        api: makeApi(mock),
        engine: engine,
        signalInterval: const Duration(hours: 1),
        scanInterval: const Duration(hours: 1),
      );
      await controller.startOutgoingCall(conversationId: 7, type: 'voice');
      expect(controller.phase, CallPhase.idle);
      expect(controller.permissionDenied, isTrue);
      expect(controller.error, contains('麦克风/摄像头'));
      expect(seen, isNot(contains('startCall')));
    });

    test('媒体就绪时主叫先发 offer 信令', () async {
      seen = [];
      final engine = FakeAvailableEngine();
      final mock = makeMock(
        seen: seen,
        handlers: {
          'startCall': (_) => {'call': _callJson(status: 'ringing')},
          'sendCallSignal': (_) => {
            'signal': {
              'id': 1,
              'sessionId': 11,
              'sender': 'agent',
              'kind': 'offer',
              'payload': '{}',
              'createdAt': '2026-12-10T12:00:00.000Z',
            },
          },
        },
      );
      controller = CallController(
        api: makeApi(mock),
        engine: engine,
        signalInterval: const Duration(hours: 1),
        scanInterval: const Duration(hours: 1),
      );
      await controller.startOutgoingCall(conversationId: 7, type: 'voice');
      expect(engine.prepared, isTrue);
      expect(seen, contains('sendCallSignal'));
      expect(controller.phase, CallPhase.dialing);
    });
  });

  group('CallController 来电流程', () {
    late CallController controller;

    tearDown(() {
      controller.dispose();
    });

    MockClient incomingMock() {
      return makeMock(
        handlers: {
          'listRingingCalls': (_) => {
            'items': [
              _callJson(
                id: 22,
                conversationId: 7,
                callerRole: 'visitor',
                status: 'ringing',
              ),
            ],
          },
          'acceptCall': (_) => {
            'call': _callJson(
              id: 22,
              conversationId: 7,
              callerRole: 'visitor',
              status: 'accepted',
              startedAt: DateTime.now().toUtc().toIso8601String(),
            ),
          },
          'rejectCall': (_) => {
            'call': _callJson(
              id: 22,
              conversationId: 7,
              callerRole: 'visitor',
              status: 'rejected',
            ),
          },
          'endCall': (_) => {
            'call': _callJson(
              id: 22,
              conversationId: 7,
              callerRole: 'visitor',
              status: 'ended',
              durationSeconds: 30,
            ),
          },
        },
      );
    }

    test('扫描到来电 → 接听切 active 并回调切换会话', () async {
      int? switchedTo;
      controller = CallController(
        api: makeApi(incomingMock()),
        signalInterval: const Duration(hours: 1),
        scanInterval: const Duration(hours: 1),
      );
      controller.onSwitchConversation = (id) => switchedTo = id;

      controller.startIncomingScan([7]);
      await controller.scanOnce();
      expect(controller.phase, CallPhase.incoming);
      expect(controller.currentCall?.id, 22);

      await controller.acceptIncoming();
      expect(controller.phase, CallPhase.active);
      expect(switchedTo, 7);
    });

    test('扫描到来电 → 拒绝进 ended', () async {
      controller = CallController(
        api: makeApi(incomingMock()),
        signalInterval: const Duration(hours: 1),
        scanInterval: const Duration(hours: 1),
      );
      controller.startIncomingScan([7]);
      await controller.scanOnce();
      expect(controller.phase, CallPhase.incoming);
      await controller.rejectIncoming();
      expect(controller.phase, CallPhase.ended);
      expect(controller.endSummary, contains('已拒绝'));
    });

    test('非 ringing / 己方发起的通话不弹来电', () async {
      final mock = makeMock(
        handlers: {
          'listRingingCalls': (_) => {
            'items': [
              _callJson(
                id: 33,
                conversationId: 7,
                callerRole: 'agent',
                status: 'ringing',
              ),
              _callJson(
                id: 34,
                conversationId: 7,
                callerRole: 'visitor',
                status: 'ended',
                durationSeconds: 10,
              ),
            ],
          },
        },
      );
      controller = CallController(
        api: makeApi(mock),
        signalInterval: const Duration(hours: 1),
        scanInterval: const Duration(hours: 1),
      );
      controller.startIncomingScan([7]);
      await controller.scanOnce();
      expect(controller.phase, CallPhase.idle);
      expect(controller.currentCall, isNull);
    });

    test('对方挂断（信令同步 ended）进 ended', () async {
      final mock = makeMock(
        handlers: {
          'listRingingCalls': (_) => {
            'items': [
              _callJson(
                id: 22,
                conversationId: 7,
                callerRole: 'visitor',
                status: 'ringing',
              ),
            ],
          },
          'acceptCall': (_) => {
            'call': _callJson(
              id: 22,
              conversationId: 7,
              callerRole: 'visitor',
              status: 'accepted',
              startedAt: DateTime.now().toUtc().toIso8601String(),
            ),
          },
          'getCallSignals': (_) => {
            'call': _callJson(
              id: 22,
              conversationId: 7,
              callerRole: 'visitor',
              status: 'ended',
              durationSeconds: 42,
            ),
            'signals': [],
          },
        },
      );
      controller = CallController(
        api: makeApi(mock),
        signalInterval: const Duration(hours: 1),
        scanInterval: const Duration(hours: 1),
      );
      controller.startIncomingScan([7]);
      await controller.scanOnce();
      await controller.acceptIncoming();
      expect(controller.phase, CallPhase.active);
      await controller.pollSignalsOnce();
      expect(controller.phase, CallPhase.ended);
      expect(controller.endSummary, contains('00:42'));
    });
  });
}
