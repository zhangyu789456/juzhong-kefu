// ignore_for_file: avoid_catches_without_on_clauses
/// flutter_webrtc 真实实现（即贴即用，见 lib/ui/call/WEBRTC-SETUP.md）。
///
/// 接入说明：pubspec.yaml 已加 flutter_webrtc ^1.7.0（与 Flutter 3.35.7
/// 无冲突，构建已验证）；工作台创建 CallController 时传
/// `engine: FlutterWebRtcEngine()`。不传时控制器默认用 StubWebRtcEngine
///（明确不可用，只走信令）。
///
/// 注意：服务端不提供 STUN/TURN 配置（API.md 无相关接口），
/// 这里只用 Google 公共 STUN 做 NAT 穿透；内外网复杂组网
/// 下直连可能失败，需另建 TURN 服务（不在本期范围）。
/// 录音/转写不在服务端接口内（API.md 缺口 G13），本引擎不录音。
///
/// 真机限制：真实麦克风/摄像头采集、双向通话质量、与访客端（Web）
/// 的互通均未验证（本机无摄像头/麦克风）；界面须按 mediaNotice
/// 明确标注“音视频待验证”，绝不伪造接通。
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_webrtc/flutter_webrtc.dart';

import 'webrtc_engine.dart';

/// 基于 flutter_webrtc 的真实引擎（Linux 已验证可构建，见
/// lib/ui/call/WEBRTC-SETUP.md §1）。
class FlutterWebRtcEngine implements WebRtcEngine {
  FlutterWebRtcEngine() {
    _localRenderer = RTCVideoRenderer();
    _remoteRenderer = RTCVideoRenderer();
  }

  late final RTCVideoRenderer _localRenderer;
  late final RTCVideoRenderer _remoteRenderer;

  MediaStream? _localStream;
  RTCPeerConnection? _pc;
  MediaState _mediaState = MediaState.unknown;
  bool _muted = false;
  bool _cameraOff = false;
  bool _renderersReady = false;

  final _iceController = StreamController<String>.broadcast();
  final _remoteMediaController = StreamController<void>.broadcast();

  @override
  bool get isAvailable => true;

  @override
  String get unavailableReason => '';

  @override
  MediaState get mediaState => _mediaState;

  @override
  bool get hasRemoteMedia =>
      _remoteRenderer.srcObject != null &&
      (_remoteRenderer.srcObject?.getVideoTracks().isNotEmpty ?? false);

  @override
  bool get isMuted => _muted;

  @override
  bool get isCameraOff => _cameraOff;

  @override
  Stream<String> get onIceCandidate => _iceController.stream;

  @override
  Stream<void> get onRemoteMediaChanged => _remoteMediaController.stream;

  /// Linux 音频设备探活：ALSA 设备节点或 PulseAudio/PipeWire 套接字
  /// 任一存在即视为有音频栈（见 [prepare] 的崩溃防护说明）。
  bool _hasLinuxAudioDevice() {
    if (Directory('/dev/snd').existsSync()) return true;
    if ((Platform.environment['PULSE_SERVER'] ?? '').isNotEmpty) return true;
    final runtimeDir = Platform.environment['XDG_RUNTIME_DIR'];
    if (runtimeDir != null && runtimeDir.isNotEmpty) {
      if (File('$runtimeDir/pulse/native').existsSync()) return true;
      if (File('$runtimeDir/pipewire-0').existsSync()) return true;
    }
    return false;
  }

  Future<void> _ensureRenderers() async {
    if (_renderersReady) return;
    await _localRenderer.initialize();
    await _remoteRenderer.initialize();
    _renderersReady = true;
  }

  Future<RTCPeerConnection> _ensurePeerConnection() async {
    final pc = _pc;
    if (pc != null) return pc;
    final created = await createPeerConnection({
      'iceServers': [
        {'urls': 'stun:stun.l.google.com:19302'},
      ],
      'sdpSemantics': 'unified-plan',
    });
    created.onIceCandidate = (candidate) {
      if (candidate.candidate != null) {
        _iceController.add(jsonEncode(candidate.toMap()));
      }
    };
    created.onTrack = (event) {
      if (event.streams.isNotEmpty) {
        _remoteRenderer.srcObject = event.streams.first;
        _remoteMediaController.add(null);
      }
    };
    created.onRemoveStream = (_) {
      _remoteRenderer.srcObject = null;
      _remoteMediaController.add(null);
    };
    _pc = created;
    return created;
  }

  @override
  Future<void> prepare({required bool video}) async {
    // 无音频设备时 libwebrtc 的 ADM 初始化会直接 abort 整个进程
    // （实测：无 /dev/snd 的 Linux 环境点语音通话即崩溃，Dart 层
    // try/catch 拦不住）。先探活：Linux 上既无 ALSA 设备也无
    // PulseAudio/PipeWire 套接字时，明确报错而不是进原生层送死。
    if (Platform.isLinux && !_hasLinuxAudioDevice()) {
      _mediaState = MediaState.error;
      throw const WebRtcUnavailableException(
        '未检测到音频设备，无法发起通话。请确认麦克风/声卡可用后重试。',
      );
    }
    await _ensureRenderers();
    try {
      final stream = await navigator.mediaDevices.getUserMedia({
        'audio': true,
        'video': video
            ? {'facingMode': 'user'}
            : false,
      });
      _localStream = stream;
      _localRenderer.srcObject = stream;
      final pc = await _ensurePeerConnection();
      for (final track in stream.getTracks()) {
        await pc.addTrack(track, stream);
      }
      _mediaState = MediaState.ready;
    } catch (e) {
      final message = e.toString().toLowerCase();
      if (message.contains('permission') ||
          message.contains('denied') ||
          message.contains('notallowed')) {
        _mediaState = MediaState.denied;
        throw const WebRtcPermissionDeniedException(
          '无法访问麦克风/摄像头：请在系统设置中允许聚众客服使用麦克风与摄像头后重试。',
        );
      }
      _mediaState = MediaState.error;
      throw WebRtcUnavailableException('打开麦克风/摄像头失败：$e');
    }
  }

  @override
  Future<String> createOffer() async {
    final pc = await _ensurePeerConnection();
    final offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    return jsonEncode(offer.toMap());
  }

  @override
  Future<String> handleRemoteOffer(String offerJson) async {
    final map = jsonDecode(offerJson) as Map<String, dynamic>;
    final pc = await _ensurePeerConnection();
    await pc.setRemoteDescription(
      RTCSessionDescription(map['sdp'] as String?, map['type'] as String?),
    );
    final answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    return jsonEncode(answer.toMap());
  }

  @override
  Future<void> handleRemoteAnswer(String answerJson) async {
    final map = jsonDecode(answerJson) as Map<String, dynamic>;
    final pc = await _ensurePeerConnection();
    await pc.setRemoteDescription(
      RTCSessionDescription(map['sdp'] as String?, map['type'] as String?),
    );
  }

  @override
  Future<void> addIceCandidate(String candidateJson) async {
    final map = jsonDecode(candidateJson) as Map<String, dynamic>;
    final pc = await _ensurePeerConnection();
    await pc.addCandidate(
      RTCIceCandidate(
        map['candidate'] as String?,
        map['sdpMid'] as String?,
        map['sdpMLineIndex'] as int?,
      ),
    );
  }

  @override
  void setMuted(bool muted) {
    _muted = muted;
    _localStream?.getAudioTracks().forEach((t) {
      t.enabled = !muted;
    });
  }

  @override
  void setCameraEnabled(bool enabled) {
    _cameraOff = !enabled;
    _localStream?.getVideoTracks().forEach((t) {
      t.enabled = enabled;
    });
  }

  @override
  Widget buildLocalVideoView() {
    if (!_renderersReady || _localRenderer.srcObject == null) {
      return _remotePlaceholder();
    }
    return RTCVideoView(_localRenderer, mirror: true);
  }

  @override
  Widget buildRemoteVideoView() {
    if (!hasRemoteMedia) return _remotePlaceholder();
    return RTCVideoView(_remoteRenderer);
  }

  Widget _remotePlaceholder() {
    return Container(
      color: const Color(0xFF0F172A),
      alignment: Alignment.center,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Image.asset(
            'assets/images/mascot-main.png',
            width: 96,
            height: 96,
            errorBuilder: (_, _, _) => const SizedBox(
              width: 96,
              height: 96,
              child: Icon(Icons.person, size: 48, color: Colors.white54),
            ),
          ),
          const SizedBox(height: 12),
          const Text(
            '对方画面待验证',
            style: TextStyle(fontSize: 12, color: Colors.white70),
          ),
        ],
      ),
    );
  }

  @override
  Future<void> dispose() async {
    await _iceController.close();
    await _remoteMediaController.close();
    await _localStream?.dispose();
    _localStream = null;
    await _pc?.close();
    _pc = null;
    await _localRenderer.dispose();
    await _remoteRenderer.dispose();
  }
}
