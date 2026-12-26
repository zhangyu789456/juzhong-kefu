/// AI 知识自学对齐测试（客户端 v0.25.0 候选，对齐服务端
/// v4.9.9 候选）：状态/保存配置接口封装与模型、自学页签
/// 渲染与保存、非法时刻本地拦截。用 MockClient，不联网。
library;

import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:juzhong_kefu/api/actions.dart';
import 'package:juzhong_kefu/api/api_client.dart';
import 'package:juzhong_kefu/api/token_storage.dart';
import 'package:juzhong_kefu/ui/ai_learning_tab.dart';

class _Call {
  final String action;
  final Map<String, dynamic> args;
  const _Call(this.action, this.args);
}

const _statusData = <String, dynamic>{
  'config': {
    'enabled': false,
    'runTime': '02:00',
    'days': 7,
    'updatedBy': '',
    'updatedAt': null,
  },
  'runs': [
    {
      'id': 3,
      'runDate': '2026-12-23',
      'trigger': 'auto',
      'sourceType': 'local_rule',
      'scannedConversations': 12,
      'scannedPairs': 9,
      'created': 2,
      'updated': 1,
      'skipped': 4,
      'skippedSensitive': 2,
      'notice': '本地规则提炼完成',
      'createdAt': '2026-12-23T02:01:00.000Z',
    },
  ],
  'pendingCandidates': 5,
  'unmatchedPending': 3,
  'modelConfigured': false,
  'sourceNote': '未配置大模型，提炼为本地规则整理真实问答对（非 AI 生成），审核通过后才加入知识库。',
};

JuzhongApi _makeApi(List<_Call> calls) {
  final mock = MockClient((request) async {
    final body = jsonDecode(request.body) as Map<String, dynamic>;
    final action = body['action'] as String;
    calls.add(_Call(action, Map<String, dynamic>.from(body['args'] as Map)));
    final data = switch (action) {
      'getAiLearningStatus' => _statusData,
      'saveAiLearningConfig' => {
        'ok': true,
        'enabled': true,
        'runTime': '03:30',
        'days': 14,
        'message': '已开启每日自动提炼',
      },
      _ => {'ok': true},
    };
    return http.Response(
      jsonEncode({'data': data}),
      200,
      headers: {'content-type': 'application/json'},
    );
  });
  return JuzhongApi(
    ApiClient(
      baseUrl: 'https://kefu.example.com',
      tokenStorage: InMemoryTokenStorage(),
      httpClient: mock,
    ),
  );
}

void main() {
  group('AI 知识自学接口', () {
    test('状态模型：默认关闭/计数/来源标注/运行记录', () async {
      final calls = <_Call>[];
      final api = _makeApi(calls);
      final s = await api.getAiLearningStatus();
      expect(s.config.enabled, isFalse);
      expect(s.config.runTime, '02:00');
      expect(s.config.days, 7);
      expect(s.pendingCandidates, 5);
      expect(s.unmatchedPending, 3);
      expect(s.modelConfigured, isFalse);
      expect(s.sourceNote, contains('非 AI 生成'));
      expect(s.runs.single.triggerLabel, '自动');
      expect(s.runs.single.sourceLabel, '本地规则提炼');
      expect(s.runs.single.skippedSensitive, 2);
      expect(calls.single.action, 'getAiLearningStatus');
    });

    test('保存配置参数原样上送', () async {
      final calls = <_Call>[];
      final api = _makeApi(calls);
      final r = await api.saveAiLearningConfig(
        enabled: true,
        runTime: '03:30',
        days: 14,
      );
      expect(r.ok, isTrue);
      expect(r.enabled, isTrue);
      expect(r.runTime, '03:30');
      expect(r.days, 14);
      expect(calls.single.action, 'saveAiLearningConfig');
      expect(calls.single.args['enabled'], isTrue);
      expect(calls.single.args['runTime'], '03:30');
      expect(calls.single.args['days'], 14);
    });
  });

  group('AI 知识自学页签', () {
    testWidgets('默认关闭渲染计数/来源/运行记录，保存走接口', (tester) async {
      final calls = <_Call>[];
      final api = _makeApi(calls);
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: AiLearningTab(api: api)),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('待审核候选 5'), findsOneWidget);
      expect(find.text('未匹配待处理 3'), findsOneWidget);
      expect(find.text('未配置大模型'), findsOneWidget);
      expect(find.text('每日自动提炼已关闭'), findsOneWidget);
      expect(find.textContaining('非 AI 生成'), findsOneWidget);
      expect(find.textContaining('敏感跳过 2'), findsOneWidget);
      expect(find.textContaining('绝不自动发布'), findsWidgets);

      await tester.tap(find.byType(Switch));
      await tester.enterText(
        find.widgetWithText(TextField, '每日提炼时刻'),
        '03:30',
      );
      await tester.enterText(find.widgetWithText(TextField, '回看天数'), '14');
      await tester.tap(find.text('保存自学配置'));
      await tester.pumpAndSettle();
      final save = calls.where((c) => c.action == 'saveAiLearningConfig');
      expect(save.single.args['enabled'], isTrue);
      expect(save.single.args['runTime'], '03:30');
      expect(save.single.args['days'], 14);
      expect(find.textContaining('已开启每日自动提炼'), findsOneWidget);
    });

    testWidgets('非法时刻本地拦截不发保存请求', (tester) async {
      final calls = <_Call>[];
      final api = _makeApi(calls);
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: AiLearningTab(api: api)),
        ),
      );
      await tester.pumpAndSettle();
      await tester.enterText(
        find.widgetWithText(TextField, '每日提炼时刻'),
        '25:00',
      );
      await tester.tap(find.text('保存自学配置'));
      await tester.pumpAndSettle();
      expect(
        calls.where((c) => c.action == 'saveAiLearningConfig'),
        isEmpty,
      );
      expect(find.textContaining('须为 HH:MM'), findsOneWidget);
    });
  });
}
