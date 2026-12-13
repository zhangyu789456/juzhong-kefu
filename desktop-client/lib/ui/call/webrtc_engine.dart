/// WebRTC 音视频引擎抽象（API.md §3.14）。
///
/// 服务端只负责信令中转与状态机，音视频采集/编解码/传输由客户端
/// 的 WebRTC 实现负责。引擎与 [CallController] 之间只用本接口对话，
/// 因此：
///
/// - 信令状态机（startCall / acceptCall / rejectCall / endCall、
///   1 秒 getCallSignals 轮询、60 秒响铃超时）不依赖引擎是否可用，
///   始终真实走服务端；
/// - 音视频采集只在引擎可用时才发生；引擎不可用时控制器明确标注
///   “音视频待验证”，绝不伪造“已接通音视频”。
///
/// Linux 实测结论（2026-12-10，见 lib/ui/call/WEBRTC-SETUP.md）：
/// flutter_webrtc 1.7.0 可在 Linux 上编译链接（libwebrtc.so 随
/// bundle 产出），pub.dev 也标注 Linux 音视频可用。但本工程的
/// pubspec.yaml 不在本任务的修改范围内，故此处只交付接口 +
/// [StubWebRtcEngine]（明确不可用），真实实现见 WEBRTC-SETUP.md
/// 的即贴即用代码，由协调方加依赖后替换 [WebRtcEngineFactory]。
library;

import 'dart:async';

import 'package:flutter/material.dart';

/// 引擎不可用（未接入 flutter_webrtc 等原因）。
class WebRtcUnavailableException implements Exception {
  final String message;
  const WebRtcUnavailableException(this.message);

  @override
  String toString() => 'WebRtcUnavailableException($message)';
}

/// 权限被拒：用户/系统拒绝了麦克风或摄像头。
/// 调用方须向用户明确提示去系统设置开启权限，不得静默失败。
class WebRtcPermissionDeniedException implements Exception {
  final String message;
  const WebRtcPermissionDeniedException(this.message);

  @override
  String toString() => 'WebRtcPermissionDeniedException($message)';
}

/// 本地媒体状态。
enum MediaState {
  /// 尚未尝试采集。
  unknown,

  /// 引擎不可用（本机构建未接入 flutter_webrtc）。
  unavailable,

  /// 采集就绪（麦克风/摄像头已打开）。
  ready,

  /// 权限被拒。
  denied,

  /// 采集失败（无设备、被占用等）。
  error,
}

/// WebRTC 音视频引擎接口。
///
/// 实现约定（真实实现见 WEBRTC-SETUP.md）：
/// - [prepare] 打开本地音视频（getUserMedia），失败时按原因抛
///   [WebRtcPermissionDeniedException] 或 [WebRtcUnavailableException]；
/// - [createOffer] 由主叫方调用，返回 SDP offer 的 JSON 文本；
/// - [handleRemoteOffer] 由被叫方调用，返回 SDP answer 的 JSON 文本；
/// - ICE 候选通过 [onIceCandidate] 流出，收到对方候选时调
///   [addIceCandidate]；
/// - [hasRemoteMedia] 为 true 才表示对端音视频真的到了，UI 只凭
///   此标志展示“对方画面/声音”，不凭信令状态冒充。
abstract class WebRtcEngine {
  /// 引擎在本机构建上是否可用。
  bool get isAvailable;

  /// 不可用时的原因说明（展示给用户看的中文）。
  String get unavailableReason;

  /// 本地媒体状态。
  MediaState get mediaState;

  /// 对端媒体是否已到达（有远端音轨/视频轨）。
  bool get hasRemoteMedia;

  /// 是否已静音（本地麦克风关闭）。
  bool get isMuted;

  /// 摄像头是否已关闭。
  bool get isCameraOff;

  /// 本端发出的 ICE 候选（JSON 文本），调用方经 sendCallSignal 发出。
  Stream<String> get onIceCandidate;

  /// 远端媒体到达/断开时通知（UI 据此刷新画面占位）。
  Stream<void> get onRemoteMediaChanged;

  /// 打开本地音视频。video=false 时只采音频（语音通话）。
  /// 成功后 [mediaState] 为 ready。
  Future<void> prepare({required bool video});

  /// 创建 SDP offer（主叫方），返回 offer 的 JSON 文本。
  Future<String> createOffer();

  /// 处理对方的 SDP offer，返回 answer 的 JSON 文本。
  Future<String> handleRemoteOffer(String offerJson);

  /// 处理对方的 SDP answer。
  Future<void> handleRemoteAnswer(String answerJson);

  /// 加入对方的 ICE 候选（JSON 文本）。
  Future<void> addIceCandidate(String candidateJson);

  /// 静音/取消静音（开关本地麦克风音轨）。
  void setMuted(bool muted);

  /// 开关摄像头。
  void setCameraEnabled(bool enabled);

  /// 本地预览画面组件。占位实现返回小聚占位图；真实实现返回
  /// RTCVideoView（本地渲染器）。无画面时同样返回占位，不得
  /// 用空白冒充已接通。
  Widget buildLocalVideoView();

  /// 对端画面组件。占位实现返回小聚占位图；真实实现在
  /// [hasRemoteMedia] 为 true 时返回 RTCVideoView（远端渲染器），
  /// 否则返回占位。
  Widget buildRemoteVideoView();

  /// 释放本地流与 PeerConnection。
  Future<void> dispose();
}

/// 占位引擎：本机构建未接入 flutter_webrtc 时使用。
///
/// 所有媒体操作均明确失败，[isAvailable] 为 false，调用方据此
/// 在界面上标注“音视频待验证”，只走信令流程。
class StubWebRtcEngine implements WebRtcEngine {
  MediaState _mediaState = MediaState.unavailable;
  bool _muted = false;
  bool _cameraOff = false;

  @override
  bool get isAvailable => false;

  @override
  String get unavailableReason =>
      '本机构建未接入 flutter_webrtc，音视频采集待验证（Linux 构建已验证可用，接入步骤见 lib/ui/call/WEBRTC-SETUP.md）';

  @override
  MediaState get mediaState => _mediaState;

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

  Never _unavailable() {
    throw WebRtcUnavailableException(unavailableReason);
  }

  @override
  Future<void> prepare({required bool video}) async {
    _mediaState = MediaState.unavailable;
    _unavailable();
  }

  @override
  Future<String> createOffer() async => _unavailable();

  @override
  Future<String> handleRemoteOffer(String offerJson) async => _unavailable();

  @override
  Future<void> handleRemoteAnswer(String answerJson) async => _unavailable();

  @override
  Future<void> addIceCandidate(String candidateJson) async => _unavailable();

  @override
  void setMuted(bool muted) {
    _muted = muted;
  }

  @override
  void setCameraEnabled(bool enabled) {
    _cameraOff = !enabled;
  }

  @override
  Widget buildLocalVideoView() => const _MediaPlaceholder(label: '本地画面待验证');

  @override
  Widget buildRemoteVideoView() => const _MediaPlaceholder(label: '对方画面待验证');

  @override
  Future<void> dispose() async {}
}

/// 音视频占位图：小聚形象 + “待验证”说明。
/// 只出现在通话等待/无画面场景（DESIGN-SYSTEM.md §7），
/// 绝不用空白或假画面冒充已接通。
class _MediaPlaceholder extends StatelessWidget {
  const _MediaPlaceholder({required this.label});

  final String label;

  @override
  Widget build(BuildContext context) {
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
          Text(
            label,
            style: const TextStyle(fontSize: 12, color: Colors.white70),
          ),
        ],
      ),
    );
  }
}
