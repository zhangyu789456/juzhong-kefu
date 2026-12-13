# WebRTC 接入说明（Linux 桌面端）

> 结论先行：**flutter_webrtc 在 Linux 上能用（构建级已验证）**，
> 但本机构建尚未接入——pubspec.yaml 不在本任务的修改范围内，
> 故通话状态机与界面按“信令真实走、音视频待验证”交付，
> 音视频采集明确标注，绝不伪造接通。

## 1. 验证结论（2026-12-10，本机实测）

| 检查项 | 结果 |
| --- | --- |
| pub.dev 声明 | flutter_webrtc 官方 README 标注 Linux 音视频 ✔️（与 Android/iOS/macOS/Windows/Web 同列） |
| 依赖解析 | `flutter pub add flutter_webrtc` 解析为 **^1.7.0**，与 Flutter 3.35.7 / Dart 3.9.2 无冲突 |
| Linux 构建 | 探针工程 `flutter build linux --release` **成功**；构建时下载了 `libwebrtc-linux-x64-release.zip`（m150.7871.09）并链接 |
| 产物 | release bundle 内含 `libwebrtc.so`（25 MB）与 `libflutter_webrtc_plugin.so`，`RTCVideoRenderer.initialize()` + `navigator.mediaDevices.getUserMedia` 调用可通过 analyze |
| 唯一警告 | CMake 提示 `libpulse NOT found`——仅影响**系统音频环回采集**（`getDisplayMedia({audio:true})`），麦克风/摄像头采集不受影响；如需屏幕共享带系统音，装 `libpulse-dev` 后重编 |
| 未验证 | **真实麦克风/摄像头采集未验证**：本机为无摄像头/麦克风的虚拟机，`getUserMedia` 运行时行为、对端真实通话质量、NAT 穿透均需在真机上验证 |

## 2. 接入步骤（协调方操作，约 5 分钟）

1. 在工程根目录执行（会改 `pubspec.yaml` 与 `pubspec.lock`）：
   ```sh
   flutter pub add flutter_webrtc
   ```
   当前解析版本为 `^1.7.0`。
2. 把本文档 §3 的代码保存为 `lib/ui/call/webrtc_engine_impl.dart`
   （与 `webrtc_engine.dart` 同目录；该文件已在探针工程中通过
   `flutter analyze`，无 issue）。
3. 创建 `CallController` 时传入真实引擎（其余代码不用改）：
   ```dart
   import 'package:juzhong_kefu/ui/call/webrtc_engine_impl.dart';

   final controller = CallController(
     api: api,
     engine: FlutterWebRtcEngine(),
     myName: account.agentName,
   );
   ```
   不传 `engine` 时控制器默认用 `StubWebRtcEngine`（明确不可用，
   只走信令）。
4. 重新构建验证：
   ```sh
   flutter analyze
   flutter build linux --release
   ```

## 3. 真实实现（即贴即用，已验证可编译）

```dart
// ignore_for_file: avoid_catches_without_on_clauses
/// flutter_webrtc 真实实现（即贴即用，需先按本文档 §2 加依赖）。
///
/// 本文件不在正式工程内编译：正式工程的 pubspec.yaml 未加
/// flutter_webrtc（不在本任务修改范围内），直接放进来会导致
/// analyze 报错。协调方按 §2 接入依赖后，把本文件复制为
/// lib/ui/call/webrtc_engine_impl.dart，并在创建 CallController
/// 时传入 FlutterWebRtcEngine() 即可：
///
///   final controller = CallController(
///     api: api,
///     engine: FlutterWebRtcEngine(),
///     myName: account.agentName,
///   );
///
/// 其余代码（状态机、界面、信令）不用改。
library;

import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_webrtc/flutter_webrtc.dart';

import 'webrtc_engine.dart';

/// 基于 flutter_webrtc 的真实引擎（Linux 已验证可构建，见
/// lib/ui/call/WEBRTC-SETUP.md §1）。
///
/// 注意：服务端不提供 STUN/TURN 配置（API.md 无相关接口），
/// 这里只用 Google 公共 STUN 做 NAT 穿透；内外网复杂组网
/// 下直连可能失败，需另建 TURN 服务（不在本期范围）。
/// 录音/转写不在服务端接口内（API.md 缺口 G13），本引擎不录音。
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
```

## 4. 已知限制（接入后仍需真机验证）

- 真实麦克风/摄像头采集、回声消除、双向通话质量：本机无设备，
  未验证。
- 与访客端（Web）的互通：信令格式为 SDP/ICE JSON 文本透传，
  与 Web 端一致；但 Web 端与 Flutter 端的实际互通未经过端到端测试。
- NAT 穿透：只配了公共 STUN，无 TURN；对称 NAT 下可能无法直连，
  需另建 TURN 服务。
- 录音/转写：服务端无接口（API.md 缺口 G13），本引擎不录音。
- Linux 权限：libwebrtc 直接访问 ALSA/PulseAudio 与 V4L2，
  无系统级授权弹窗；无设备或设备被占用时以异常形式返回，
  控制器据此提示（权限被拒文案按 denied 映射）。
