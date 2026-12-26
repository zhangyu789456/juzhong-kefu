/// AI 引导流程效果统计对齐测试（客户端 v0.28.0 候选，对齐服务端
/// v4.9.12 候选 getAiFlowStats）：每条运行/完成/卡住/转人工/
/// 完成率/最常卡步与最近运行记录，无样本完成率明示暂无样本
/// 不拿 0 冒充，统计失败不拖垮流程列表。用 MockClient，不联网。
library;

import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:juzhong_kefu/api/actions.dart';
import 'package:juzhong_kefu/api/api_client.dart';
import 'package:juzhong_kefu/api/token_storage.dart';
import 'package:juzhong_kefu/models/models.dart';
import 'package:juzhong_kefu/ui/ai_flows_tab.dart';

JuzhongApi _api({
  Map<String, Map<String, dynamic>> dataByAction = const {},
  Map<String, String> errorByAction = const {},
}) {
  final mock = MockClient((request) async {
    final body = jsonDecode(request.body) as Map<String, dynamic>;
    final action = body['action'] as String;
    final err = errorByAction[action];
    if (err != null) {
      return http.Response(
        jsonEncode({'error': err}),
        500,
        headers: {'content-type': 'application/json'},
      );
    }
    return http.Response(
      jsonEncode({
        'data': dataByAction[action] ?? {'ok': true},
      }),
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

const _flows = {
  'items': [
    {
      'id': 1,
      'name': '退货流程',
      'triggerKeywords': ['退货'],
      'steps': [
        {'title': '查订单', 'body': '请提供订单号'},
        {'title': '寄回', 'body': '寄回商品'},
      ],
      'enabled': true,
      'sortOrder': 0,
      'hits': 3,
    },
    {
      'id': 2,
      'name': '新流程',
      'triggerKeywords': ['安装'],
      'steps': [
        {'title': '开机', 'body': '长按电源'},
      ],
      'enabled': true,
      'sortOrder': 1,
      'hits': 0,
    },
  ],
};

const _stats = {
  'items': [
    {
      'flowId': 1,
      'flowName': '退货流程',
      'runs': 3,
      'completed': 1,
      'stuck': 1,
      'transferred': 1,
      'inProgress': 0,
      'completionRate': 33.3,
      'topStuckStep': 2,
      'lastRunAt': '2026-12-23T01:00:00.000Z',
    },
    {
      'flowId': 2,
      'flowName': '新流程',
      'runs': 0,
      'completed': 0,
      'stuck': 0,
      'transferred': 0,
      'inProgress': 0,
      'completionRate': null,
      'topStuckStep': 0,
      'lastRunAt': null,
    },
  ],
  'totals': {
    'runs': 3,
    'completed': 1,
    'stuck': 1,
    'transferred': 1,
    'completionRate': 33.3,
  },
  'recentRuns': [
    {
      'id': 9,
      'flowId': 1,
      'flowName': '退货流程',
      'conversationId': 42,
      'matchedKeyword': '退货',
      'totalSteps': 2,
      'currentStep': 2,
      'stuckStep': 2,
      'status': 'stuck',
      'createdAt': '2026-12-23T01:00:00.000Z',
      'updatedAt': '2026-12-23T01:05:00.000Z',
    },
  ],
  'note': '完成率认访客明确反馈完成，没反馈不算完成。',
};

void main() {
  test('模型解析统计与无样本完成率为空', () {
    final s = AiFlowStats.fromJson(_stats);
    expect(s.items.length, 2);
    expect(s.statFor(1)?.completionRate, 33.3);
    expect(s.statFor(1)?.completionRateLabel, '完成率 33.3%');
    expect(s.statFor(2)?.completionRate, isNull);
    expect(s.statFor(2)?.completionRateLabel, '完成率暂无样本');
    expect(s.totalRuns, 3);
    expect(s.recentRuns.single.statusLabel, '卡住');
    expect(s.note, contains('没反馈不算完成'));

    final empty = AiFlowStats.fromJson(const {});
    expect(empty.totalCompletionRate, isNull);
    expect(empty.totalCompletionRateLabel, '完成率暂无样本');
  });

  testWidgets('流程页展示每条统计、总计与最近运行记录', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: AiFlowsTab(
            api: _api(
              dataByAction: {'listAiFlows': _flows, 'getAiFlowStats': _stats},
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.textContaining('运行 3 · 完成 1 · 卡住 1 · 转人工 1'), findsWidgets);
    expect(find.textContaining('完成率 33.3%'), findsWidgets);
    expect(find.textContaining('最常卡第 2 步'), findsOneWidget);
    expect(find.textContaining('完成率暂无样本'), findsOneWidget);
    expect(find.textContaining('总计：运行 3'), findsOneWidget);
    expect(find.textContaining('会话 #42'), findsOneWidget);
    expect(find.textContaining('卡在第 2 步'), findsOneWidget);
    expect(find.textContaining('没反馈不算完成'), findsOneWidget);
  });

  testWidgets('统计失败如实展示且流程列表仍可用', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: AiFlowsTab(
            api: _api(
              dataByAction: {'listAiFlows': _flows},
              errorByAction: {'getAiFlowStats': '只有管理员可以进行此操作'},
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('退货流程'), findsOneWidget);
    expect(find.textContaining('效果统计暂不可用：只有管理员可以进行此操作'), findsOneWidget);
  });
}
