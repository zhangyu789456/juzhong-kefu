import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:juzhong_kefu/ui/chat/voice_message.dart';
import 'package:record/record.dart';

class _FakeRecorder implements VoiceRecorderService {
  bool permission = true;
  VoiceFormat? format = kVoiceFormatCandidates.first;
  bool started = false;
  bool cancelled = false;

  @override
  Future<bool> hasPermission() async => permission;

  @override
  Future<VoiceFormat?> pickFormat() async => format;

  @override
  Future<void> start(VoiceFormat f) async => started = true;

  @override
  Future<VoiceRecording?> stop() async => const VoiceRecording(
    bytes: [1, 2, 3],
    mimeType: 'audio/mp4',
    durationSec: 3,
    path: '/tmp/fake.m4a',
  );

  @override
  Future<void> cancel() async => cancelled = true;

  @override
  void dispose() {}
}

void main() {
  group('语音时长上报口径', () {
    test('向上取整并夹到 1-120 秒', () {
      expect(voiceDurationReportSec(Duration.zero), 1);
      expect(voiceDurationReportSec(const Duration(milliseconds: 1500)), 2);
      expect(voiceDurationReportSec(const Duration(seconds: 60)), 60);
      expect(voiceDurationReportSec(const Duration(seconds: 999)), 120);
    });
  });

  group('录音格式候选', () {
    test('均为服务端白名单容器，AAC 优先 WAV 兜底', () {
      expect(kVoiceFormatCandidates.first.encoder, AudioEncoder.aacLc);
      expect(kVoiceFormatCandidates.first.mimeType, 'audio/mp4');
      expect(kVoiceFormatCandidates.last.encoder, AudioEncoder.wav);
      expect(kVoiceFormatCandidates.last.mimeType, 'audio/wav');
    });
  });

  testWidgets('录音对话框：开始→停止→可发送', (tester) async {
    final fake = _FakeRecorder();
    VoiceRecording? result;
    await tester.pumpWidget(
      MaterialApp(
        home: Builder(
          builder: (context) => TextButton(
            onPressed: () async {
              result = await showVoiceRecordDialog(context, service: fake);
            },
            child: const Text('打开'),
          ),
        ),
      ),
    );
    await tester.tap(find.text('打开'));
    await tester.pumpAndSettle();
    expect(find.text('开始录音'), findsOneWidget);
    await tester.tap(find.text('开始录音'));
    await tester.pump();
    expect(fake.started, isTrue);
    expect(find.text('停止'), findsOneWidget);
    await tester.tap(find.text('停止'));
    await tester.pumpAndSettle();
    expect(find.textContaining('已录制 3 秒'), findsOneWidget);
    await tester.tap(find.text('发送'));
    await tester.pumpAndSettle();
    expect(result?.durationSec, 3);
    expect(result?.mimeType, 'audio/mp4');
  });

  testWidgets('录音对话框：无麦克风权限如实提示不假装录上', (tester) async {
    final fake = _FakeRecorder()..permission = false;
    await tester.pumpWidget(
      MaterialApp(
        home: Builder(
          builder: (context) => TextButton(
            onPressed: () => showVoiceRecordDialog(context, service: fake),
            child: const Text('打开'),
          ),
        ),
      ),
    );
    await tester.tap(find.text('打开'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('开始录音'));
    await tester.pumpAndSettle();
    expect(find.textContaining('麦克风未授权'), findsOneWidget);
    expect(fake.started, isFalse);
  });
}
