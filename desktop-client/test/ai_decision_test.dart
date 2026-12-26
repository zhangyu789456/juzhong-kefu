/// AI 判定依据对齐测试（客户端 v0.26.0 候选对齐服务端
/// v4.9.10 候选 listAiDecisionLogs 模型口径保留；
/// v0.31.0 候选折叠区升级为服务端 v4.9.15 候选判定链
/// 时间线 getAiDecisionChain，判定链专项见
/// ai_decision_chain_test.dart）：折叠区默认不请求/
/// 展开加载/截断明示、错误原样展示可重试。用 MockClient，
/// 不联网。
library;

import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:juzhong_kefu/api/actions.dart';
import 'package:juzhong_kefu/api/api_client.dart';
import 'package:juzhong_kefu/api/token_storage.dart';
import 'package:juzhong_kefu/ui/chat/ai_decision_section.dart';

class _Call {
  final String action;
  final Map<String, dynamic> args;
  const _Call(this.action, this.args);
}

const _pageData = <String, dynamic>{
  'items': [
    {
      'id': 9,
      'visitorMessageId': 31,
      'outcome': 'transferred',
      'sourceType': 'none',
      'sourceRef': '',
      'knowledgeId': null,
      'confidence': 'none',
      'matchScore': 0,
      'questionOverlap': 0,
      'queryTokens': 4,
      'toolName': '',
      'toolStatus': 'not_used',
      'modelStatus': 'not_called',
      'handoffReason': '访客要求转人工',
      'createdAt': '2026-12-23T03:00:00.000Z',
    },
    {
      'id': 8,
      'visitorMessageId': 30,
      'outcome': 'answered',
      'sourceType': 'knowledge',
      'sourceRef': '知识库：退款政策',
      'knowledgeId': 12,
      'confidence': 'strong',
      'matchScore': 18,
      'questionOverlap': 3,
      'queryTokens': 4,
      'toolName': '查订单',
      'toolStatus': 'success',
      'modelStatus': 'local_fallback',
      'handoffReason': '',
      'createdAt': '2026-12-23T02:59:00.000Z',
    },
  ],
  'total': 61,
  'truncated': true,
  'limit': 50,
  'note': '置信强/弱认知识检索重叠口径，不是模型自报百分比。',
};

const _chainData = <String, dynamic>{
  'items': [
    {
      'key': 'decision:8',
      'kind': 'decision',
      'at': '2026-12-23T02:59:00.000Z',
      'title': 'AI 已答',
      'detail': '命中知识库退款政策后作答。',
      'sourceLabel': '知识库：退款政策',
      'confidence': 'strong',
      'reason': '',
      'status': 'answered',
      'refId': 8,
    },
    {
      'key': 'decision:9',
      'kind': 'decision',
      'at': '2026-12-23T03:00:00.000Z',
      'title': '转人工',
      'detail': '无命中来源，已转人工。',
      'sourceLabel': '无命中来源',
      'confidence': 'none',
      'reason': '访客要求转人工',
      'status': 'transferred',
      'refId': 9,
    },
  ],
  'total': 161,
  'truncated': true,
  'limit': 100,
  'note': '置信强/弱认知识检索重叠口径，不是模型自报百分比。',
};

JuzhongApi _makeApi(List<_Call> calls, {bool fail = false}) {
  final mock = MockClient((request) async {
    final body = jsonDecode(request.body) as Map<String, dynamic>;
    final action = body['action'] as String;
    calls.add(_Call(action, Map<String, dynamic>.from(body['args'] as Map)));
    if (fail) {
      return http.Response(
        jsonEncode({'error': '会话不存在'}),
        400,
        headers: {'content-type': 'application/json'},
      );
    }
    return http.Response(
      jsonEncode({
        'data': action == 'getAiDecisionChain' ? _chainData : _pageData,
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

void main() {
  group('AI 判定依据接口', () {
    test('模型口径：已答/转人工、强弱、工具、模型状态、截断', () async {
      final calls = <_Call>[];
      final api = _makeApi(calls);
      final page = await api.listAiDecisionLogs(conversationId: 7);
      expect(calls.single.action, 'listAiDecisionLogs');
      expect(calls.single.args['conversationId'], 7);
      expect(page.total, 61);
      expect(page.truncated, isTrue);
      expect(page.limit, 50);
      final transferred = page.items.first;
      expect(transferred.outcomeLabel, '转人工');
      expect(transferred.confidenceDetail, contains('无依据'));
      expect(transferred.sourceDetail, '依据：无命中来源');
      expect(transferred.modelLabel, '未调用大模型');
      expect(transferred.toolLabel, '未用工具');
      final answered = page.items.last;
      expect(answered.outcomeLabel, 'AI 已答');
      expect(answered.confidenceDetail, contains('依据强'));
      expect(answered.confidenceDetail, contains('问题重叠 3/4'));
      expect(answered.confidenceDetail, contains('匹配分 18'));
      expect(answered.sourceDetail, contains('知识条目 #12'));
      expect(answered.modelLabel, contains('本地知识匹配'));
      expect(answered.toolLabel, '工具调用成功：查订单');
    });
  });

  group('AI 判定依据折叠区', () {
    testWidgets('默认折叠不请求，展开加载并明示截断', (tester) async {
      final calls = <_Call>[];
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AiDecisionSection(api: _makeApi(calls), conversationId: 7),
          ),
        ),
      );
      expect(find.text('AI 判定依据'), findsOneWidget);
      expect(calls, isEmpty);
      await tester.tap(find.text('展开'));
      await tester.pumpAndSettle();
      expect(calls.single.action, 'getAiDecisionChain');
      expect(find.text('转人工'), findsOneWidget);
      expect(find.text('AI 已答'), findsOneWidget);
      expect(find.textContaining('原因：访客要求转人工'), findsOneWidget);
      expect(find.textContaining('共 161 条判定链记录'), findsOneWidget);
      expect(find.textContaining('已截断，此处显示最近 100 条'), findsOneWidget);
    });

    testWidgets('加载失败原样展示服务端错误并可重试', (tester) async {
      final calls = <_Call>[];
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AiDecisionSection(
              api: _makeApi(calls, fail: true),
              conversationId: 404,
            ),
          ),
        ),
      );
      await tester.tap(find.text('展开'));
      await tester.pumpAndSettle();
      expect(find.textContaining('会话不存在'), findsOneWidget);
      expect(find.text('重试'), findsOneWidget);
    });
  });
}
