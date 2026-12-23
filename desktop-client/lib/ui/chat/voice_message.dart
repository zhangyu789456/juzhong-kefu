/// 语音消息：录音（record 插件）+ 内嵌播放（audioplayers）。
///
/// 路线与许可证见 VOICE-LIVEKIT-RESEARCH.md：record 6.2.1
/// （BSD-3-Clause，Windows 走 Media Foundation、Linux 走
/// parecord/ffmpeg）、audioplayers 6.7.1（MIT）。
/// 服务端 sendVoiceMessage 只收 webm/ogg/m4a/mp3/wav、单个
/// ≤5MB、时长 1–120 秒，声明 mime 与文件头魔数须一致。
/// 本机无麦克风，真实录音未验证；无权限/无设备/编码器不支持
/// 时如实报错，绝不假装录上。
library;

import 'dart:async';
import 'dart:io';

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/material.dart';
import 'package:path_provider/path_provider.dart';
import 'package:record/record.dart';

import '../../theme/app_theme.dart';

/// 服务端语音时长上限（秒）。
const int kVoiceMaxDurationSec = 120;

/// 录音格式选择结果：编码器 + 扩展名 + 上报 mime。
class VoiceFormat {
  const VoiceFormat(this.encoder, this.extension, this.mimeType);
  final AudioEncoder encoder;
  final String extension;
  final String mimeType;
}

/// 候选格式（优先体积小的 AAC，其次 WAV 兜底）。
/// 均为服务端白名单容器；opus/webm 在桌面 record 实现上
/// 支持不一，不列入，避免声明与魔数对不上被服务端拒绝。
const List<VoiceFormat> kVoiceFormatCandidates = [
  VoiceFormat(AudioEncoder.aacLc, 'm4a', 'audio/mp4'),
  VoiceFormat(AudioEncoder.wav, 'wav', 'audio/wav'),
];

/// 时长上报口径：向上取整并夹到 1–120 秒（服务端范围校验）。
int voiceDurationReportSec(Duration elapsed) {
  final sec = (elapsed.inMilliseconds / 1000).ceil();
  if (sec < 1) return 1;
  if (sec > kVoiceMaxDurationSec) return kVoiceMaxDurationSec;
  return sec;
}

/// 录音结果。
class VoiceRecording {
  const VoiceRecording({
    required this.bytes,
    required this.mimeType,
    required this.durationSec,
    required this.path,
  });
  final List<int> bytes;
  final String mimeType;
  final int durationSec;
  final String path;
}

/// 录音服务抽象（便于测试注入假实现）。
abstract class VoiceRecorderService {
  Future<bool> hasPermission();
  Future<VoiceFormat?> pickFormat();
  Future<void> start(VoiceFormat format);
  Future<VoiceRecording?> stop();
  Future<void> cancel();
  void dispose();
}

/// record 插件真实实现。
class RecordVoiceService implements VoiceRecorderService {
  RecordVoiceService({AudioRecorder? recorder})
    : _recorder = recorder ?? AudioRecorder();

  final AudioRecorder _recorder;
  VoiceFormat? _format;
  String? _path;
  DateTime? _startedAt;

  @override
  Future<bool> hasPermission() => _recorder.hasPermission();

  @override
  Future<VoiceFormat?> pickFormat() async {
    for (final f in kVoiceFormatCandidates) {
      if (await _recorder.isEncoderSupported(f.encoder)) return f;
    }
    return null;
  }

  @override
  Future<void> start(VoiceFormat format) async {
    final dir = await getTemporaryDirectory();
    final path =
        '${dir.path}/juzhong-voice-${DateTime.now().millisecondsSinceEpoch}'
        '.${format.extension}';
    await _recorder.start(
      RecordConfig(
        encoder: format.encoder,
        bitRate: 64000,
        sampleRate: 22050,
        numChannels: 1,
      ),
      path: path,
    );
    _format = format;
    _path = path;
    _startedAt = DateTime.now();
  }

  @override
  Future<VoiceRecording?> stop() async {
    final format = _format;
    final startedAt = _startedAt;
    final path = await _recorder.stop() ?? _path;
    _format = null;
    _startedAt = null;
    if (format == null || path == null) return null;
    final file = File(path);
    if (!await file.exists()) return null;
    final bytes = await file.readAsBytes();
    if (bytes.isEmpty) return null;
    final elapsed = startedAt == null
        ? const Duration(seconds: 1)
        : DateTime.now().difference(startedAt);
    return VoiceRecording(
      bytes: bytes,
      mimeType: format.mimeType,
      durationSec: voiceDurationReportSec(elapsed),
      path: path,
    );
  }

  @override
  Future<void> cancel() async {
    await _recorder.cancel();
    _format = null;
    _startedAt = null;
    final path = _path;
    _path = null;
    if (path != null) {
      try {
        await File(path).delete();
      } catch (_) {
        // 临时文件删不掉不阻塞取消。
      }
    }
  }

  @override
  void dispose() {
    unawaited(_recorder.dispose());
  }
}

/// 语音播放器（全局单例：一处播放时停掉另一处）。
class VoicePlayer {
  VoicePlayer._();
  static final VoicePlayer instance = VoicePlayer._();

  final AudioPlayer _player = AudioPlayer();
  String? _currentKey;

  /// 当前播放标识变化通知（气泡刷新播放/暂停图标）。
  final ValueNotifier<String?> playingKey = ValueNotifier<String?>(null);

  Future<void> toggle(String key, Source source) async {
    if (_currentKey == key &&
        _player.state == PlayerState.playing) {
      await _player.pause();
      playingKey.value = null;
      return;
    }
    if (_currentKey == key && _player.state == PlayerState.paused) {
      await _player.resume();
      playingKey.value = key;
      return;
    }
    await _player.stop();
    _currentKey = key;
    playingKey.value = key;
    _player.onPlayerComplete.first.then((_) {
      if (_currentKey == key) {
        _currentKey = null;
        playingKey.value = null;
      }
    });
    await _player.play(source);
  }

  Future<void> stop() async {
    _currentKey = null;
    playingKey.value = null;
    // 不等待播放器响应：无响应也不阻塞关对话框/切会话。
    unawaited(_player.stop().catchError((Object _) {}));
  }
}

/// 语音气泡播放按钮：内嵌播放，失败时回调外部打开兜底。
class VoicePlayButton extends StatelessWidget {
  const VoicePlayButton({
    super.key,
    required this.playKey,
    required this.url,
    this.onFallback,
  });

  final String playKey;
  final String url;
  final VoidCallback? onFallback;

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String?>(
      valueListenable: VoicePlayer.instance.playingKey,
      builder: (context, playing, _) {
        final isPlaying = playing == playKey;
        return IconButton(
          tooltip: isPlaying ? '暂停语音' : '播放语音',
          icon: Icon(
            isPlaying
                ? Icons.pause_circle_outline
                : Icons.play_circle_outline,
            size: 20,
            color: AppColors.primary,
          ),
          onPressed: () async {
            try {
              await VoicePlayer.instance.toggle(playKey, UrlSource(url));
            } catch (_) {
              // 内嵌播放失败（如格式不支持）：外部打开兜底，不假装播了。
              onFallback?.call();
            }
          },
        );
      },
    );
  }
}

/// 录音对话框：开始→计时→停止→试听→发送/重录/取消。
/// 返回待发送录音，取消返回 null。120 秒自动停录。
Future<VoiceRecording?> showVoiceRecordDialog(
  BuildContext context, {
  VoiceRecorderService? service,
}) {
  return showDialog<VoiceRecording>(
    context: context,
    barrierDismissible: false,
    builder: (context) => _VoiceRecordDialog(service: service),
  );
}

class _VoiceRecordDialog extends StatefulWidget {
  const _VoiceRecordDialog({this.service});
  final VoiceRecorderService? service;

  @override
  State<_VoiceRecordDialog> createState() => _VoiceRecordDialogState();
}

class _VoiceRecordDialogState extends State<_VoiceRecordDialog> {
  late final VoiceRecorderService _service =
      widget.service ?? RecordVoiceService();
  Timer? _timer;
  int _elapsedSec = 0;
  bool _recording = false;
  bool _busy = false;
  String? _error;
  VoiceRecording? _result;

  @override
  void dispose() {
    _timer?.cancel();
    if (_recording) unawaited(_service.cancel());
    _service.dispose();
    super.dispose();
  }

  Future<void> _start() async {
    setState(() {
      _busy = true;
      _error = null;
      _result = null;
      _elapsedSec = 0;
    });
    try {
      if (!await _service.hasPermission()) {
        setState(() => _error = '麦克风未授权，请在系统设置中允许聚众客服使用麦克风后重试。');
        return;
      }
      final format = await _service.pickFormat();
      if (format == null) {
        setState(() => _error = '当前系统不支持可用的录音编码（需 AAC 或 WAV），无法录制语音。');
        return;
      }
      await _service.start(format);
      if (!mounted) return;
      setState(() => _recording = true);
      _timer = Timer.periodic(const Duration(seconds: 1), (_) {
        if (!mounted) return;
        setState(() => _elapsedSec++);
        if (_elapsedSec >= kVoiceMaxDurationSec) unawaited(_stop());
      });
    } catch (e) {
      if (mounted) setState(() => _error = '开始录音失败：$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _stop() async {
    _timer?.cancel();
    setState(() => _busy = true);
    try {
      final result = await _service.stop();
      if (!mounted) return;
      setState(() {
        _recording = false;
        _result = result;
        if (result == null) _error = '录音为空，请重新录制。';
      });
    } catch (e) {
      if (mounted) {
        setState(() {
          _recording = false;
          _error = '停止录音失败：$e';
        });
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final result = _result;
    return AlertDialog(
      title: const Text('语音消息'),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (_recording)
            Text(
              '录音中 $_elapsedSec 秒（最长 $kVoiceMaxDurationSec 秒，自动停止）',
              style: const TextStyle(fontSize: 14),
            )
          else if (result != null)
            Text(
              '已录制 ${result.durationSec} 秒，可试听后发送。',
              style: const TextStyle(fontSize: 14),
            )
          else
            const Text(
              '点「开始录音」录一段语音，停止后可试听再发送。',
              style: TextStyle(fontSize: 14),
            ),
          if (_error != null) ...[
            const SizedBox(height: 8),
            Text(
              _error!,
              style: const TextStyle(fontSize: 13, color: Colors.red),
            ),
          ],
        ],
      ),
      actions: [
        TextButton(
          onPressed: _busy
              ? null
              : () {
                  unawaited(VoicePlayer.instance.stop());
                  Navigator.of(context).pop();
                },
          child: const Text('取消'),
        ),
        if (result != null && !_recording) ...[
          IconButton(
            tooltip: '试听',
            icon: const Icon(Icons.play_circle_outline, size: 20),
            onPressed: () async {
              try {
                await VoicePlayer.instance.toggle(
                  'voice-preview-${result.path}',
                  DeviceFileSource(result.path),
                );
              } catch (_) {
                if (mounted) setState(() => _error = '试听播放失败，可直接发送或重录。');
              }
            },
          ),
          TextButton(
            onPressed: _busy ? null : _start,
            child: const Text('重录'),
          ),
          FilledButton(
            onPressed: _busy
                ? null
                : () {
                    unawaited(VoicePlayer.instance.stop());
                    Navigator.of(context).pop(result);
                  },
            child: const Text('发送'),
          ),
        ] else if (_recording)
          FilledButton(
            onPressed: _busy ? null : _stop,
            child: const Text('停止'),
          )
        else
          FilledButton(
            onPressed: _busy ? null : _start,
            child: const Text('开始录音'),
          ),
      ],
    );
  }
}
