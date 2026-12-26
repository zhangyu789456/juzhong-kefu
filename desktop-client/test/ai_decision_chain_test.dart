/// AI 判定链时间线测试（客户端 v0.31.0 候选，对齐
/// 服务端 v4.9.15 候选 getAiDecisionChain 与动作卡
/// 执行回收标注）：模型解析/kind 中文/按 at 升序/
/// 截断与 note、时间线渲染来源置信原因状态、回收
/// 标注、无记录明示、失败原样展示可重试、旧服务端
/// 无接口如实提示。服务端候选真实本地冒烟已做（2026-12-23 收尾
/// 验证：health 4.9.15、判定/动作卡/流程/回收
/// 条目与回收字段实测下发），本文件仍用
/// MockClient 假接口做模型/渲染回归，不联网。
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
import 'package:juzhong_kefu/ui/chat/ai_action_cards_section.dart';
import 'package:juzhong_kefu/ui/chat/ai_decision_section.dart';

class _Call {
  final String action;
  final Map<String, dynamic> args;
  const _Call(this.action, this.args);
}

/// 故意乱序下发，验证客户端按 at 升序排时间线。
const _chainData = <String, dynamic>{
  'items': [
    {
      'key': 'recovery:5:1',
      'kind': 'recovery',
      'at': '2026-12-23T03:20:00.000Z',
      'title': '动作卡执行超时已回收',
      'detail': '建工单卡执行超过 10 分钟，已回收回待确认。',
      'sourceLabel': '服务端回收',
      'confidence': '',
      'reason': 'executing 超时',
      'status': 'action_recovered',
      'refId': 5,
    },
    {
      'key': 'decision:9',
      'kind': 'decision',
      'at': '2026-12-23T03:00:00.000Z',
      'title': 'AI 已答',
      'detail': '命中知识库退款政策后作答。',
      'sourceLabel': '知识库：退款政策',
      'confidence': 'strong',
      'reason': '',
      'status': 'answered',
      'refId': 9,
    },
    {
      'key': 'learning:3',
      'kind': 'learning_candidate',
      'at': '2026-12-23T03:15:00.000Z',
      'title': '提炼待审核候选',
      'detail': '候选须人工审核，绝不自动发布。',
      'sourceLabel': '本地规则提炼（非 AI 生成）',
      'confidence': 'weak',
      'reason': '未匹配问题聚合',
      'status': 'pending',
      'refId': '3',
    },
    {
      'key': 'card:5',
      'kind': 'action_card',
      'at': '2026-12-23T03:05:00.000Z',
      'title': '建工单动作卡待确认',
      'detail': '写动作未确认不执行。',
      'sourceLabel': '本地规则识别（非 AI 生成）',
      'confidence': '',
      'reason': '访客消息命中本地规则「建工单」',
      'status': 'pending',
      'refId': 5,
    },
    {
      'key': 'flow:2',
      'kind': 'flow_run',
      'at': '2026-12-23T03:10:00.000Z',
      'title': '引导流程进行中',
      'detail': '已推进到第 2 步。',
      'sourceLabel': '引导流程：售后登记',
      'confidence': 'none',
      'reason': '触发词命中',
      'status': 'progressing',
      'refId': 2,
    },
  ],
  'total': 161,
  'truncated': true,
  'limit': 100,
  'note': '判定链按发生时刻升序，置信认检索重叠口径。',
};

JuzhongApi _makeApi(
  List<_Call> calls, {
  Map<String, dynamic> data = _chainData,
  String? error,
}) {
  final mock = MockClient((request) async {
    final body = jsonDecode(request.body) as Map<String, dynamic>;
    final action = body['action'] as String;
    calls.add(_Call(action, Map<String, dynamic>.from(body['args'] as Map)));
    if (error != null) {
      return http.Response(
        jsonEncode({'error': error}),
        400,
        headers: {'content-type': 'application/json'},
      );
    }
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
  group('判定链接口与模型', () {
    test('封装 getAiDecisionChain，kind 中文与升序排序', () async {
      final calls = <_Call>[];
      final chain = await _makeApi(calls).getAiDecisionChain(conversationId: 7);
      expect(calls.single.action, 'getAiDecisionChain');
      expect(calls.single.args['conversationId'], 7);
      expect(chain.total, 161);
      expect(chain.truncated, isTrue);
      expect(chain.limit, 100);
      expect(chain.note, contains('置信认检索重叠口径'));
      expect(chain.sortedItems.map((e) => e.kind), [
        'decision',
        'action_card',
        'flow_run',
        'learning_candidate',
        'recovery',
      ]);
      expect(chain.sortedItems.map((e) => e.kindLabel), [
        'AI 判定',
        '办事动作卡',
        '引导流程',
        '知识自学候选',
        '动作卡回收',
      ]);
      final decision = chain.sortedItems.first;
      expect(decision.confidenceLabel, '依据强');
      expect(decision.statusLabel, '已答');
      expect(decision.refId, '9');
      final recovery = chain.sortedItems.last;
      expect(recovery.isRecovery, isTrue);
      expect(recovery.statusLabel, '已超时回收');
      expect(recovery.reason, 'executing 超时');
    });

    test('未知 kind/置信/状态照单展示，无时刻排最后', () {
      final chain = AiDecisionChain.fromJson({
        'items': [
          {
            'key': 'x',
            'kind': 'future_kind',
            'at': null,
            'title': '',
            'confidence': '0.85',
            'status': '服务端新状态',
            'refId': null,
          },
          {'key': 'y', 'kind': 'decision', 'at': '2026-12-23T03:00:00.000Z'},
        ],
        'total': 2,
        'truncated': false,
        'limit': 50,
        'note': '',
      });
      expect(chain.sortedItems.first.key, 'y');
      final unknown = chain.sortedItems.last;
      expect(unknown.kindLabel, 'future_kind');
      expect(unknown.displayTitle, 'future_kind');
      expect(unknown.confidenceLabel, '0.85');
      expect(unknown.statusLabel, '服务端新状态');
      expect(unknown.refId, '');
    });

    test('旧服务端无接口错误识别', () {
      expect(
        isAiDecisionChainUnsupportedMessage('未知接口: getAiDecisionChain'),
        isTrue,
      );
      expect(isAiDecisionChainUnsupportedMessage('会话不存在'), isFalse);
    });

    test('服务端实测 status/outcome 枚举中文齐全', () {
      // v4.9.15 真实冒烟下发：decision 条目 status 为
      // outcome（含 action_pending/action_recovered）。
      for (final entry in {
        'action_pending': '动作卡待确认',
        'action_confirmed': '动作卡已确认',
        'action_rejected': '动作卡已拒绝',
        'action_executed': '动作卡已执行',
        'action_failed': '动作卡执行失败',
        'action_readonly': '只读动作已执行',
        'action_recovered': '已超时回收',
      }.entries) {
        expect(
          AiDecisionChainItem(status: entry.key).statusLabel,
          entry.value,
          reason: entry.key,
        );
      }
      expect(
        AiDecisionLog.fromJson({'outcome': 'action_recovered'}).outcomeLabel,
        '动作卡超时回收',
      );
      // limit 缺失按服务端 100 兜底。
      expect(AiDecisionChain.fromJson(const {}).limit, 100);
    });

    test('动作卡回收字段解析，旧响应缺失兼容', () {
      final recovered = AiActionCard.fromJson({
        'id': 5,
        'status': 'pending',
        'recoveredCount': 2,
        'lastRecoveredAt': '2026-12-23T03:20:00.000Z',
      });
      expect(recovered.hasRecovery, isTrue);
      expect(recovered.recoveryLabel, contains('回收 2 次'));
      expect(recovered.lastRecoveredAt, isNotNull);
      final legacy = AiActionCard.fromJson({'id': 6, 'status': 'pending'});
      expect(legacy.recoveredCount, 0);
      expect(legacy.lastRecoveredAt, isNull);
      expect(legacy.hasRecovery, isFalse);
      expect(legacy.recoveryLabel, '');
    });
  });

  group('判定链时间线渲染', () {
    testWidgets('默认折叠不请求，展开按升序展示全字段与截断 note', (tester) async {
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
      for (final label in ['AI 判定', '办事动作卡', '引导流程', '知识自学候选', '动作卡回收']) {
        expect(find.text(label), findsOneWidget, reason: label);
      }
      // 升序：判定标题在回收标题上方。
      final decisionY = tester.getTopLeft(find.text('AI 已答')).dy;
      final recoveryY = tester.getTopLeft(find.text('动作卡执行超时已回收')).dy;
      expect(decisionY, lessThan(recoveryY));
      expect(find.textContaining('来源：知识库：退款政策'), findsOneWidget);
      expect(find.textContaining('置信：依据强'), findsOneWidget);
      expect(find.textContaining('原因：executing 超时'), findsOneWidget);
      expect(find.textContaining('状态：已超时回收'), findsOneWidget);
      expect(find.textContaining('关联编号 #5'), findsWidgets);
      expect(find.textContaining('共 161 条判定链记录'), findsOneWidget);
      expect(find.textContaining('已截断，此处显示最近 100 条'), findsOneWidget);
      expect(find.textContaining('判定链按发生时刻升序'), findsOneWidget);
    });

    testWidgets('无记录明示', (tester) async {
      final calls = <_Call>[];
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AiDecisionSection(
              api: _makeApi(
                calls,
                data: const {
                  'items': [],
                  'total': 0,
                  'truncated': false,
                  'limit': 50,
                  'note': '',
                },
              ),
              conversationId: 7,
            ),
          ),
        ),
      );
      await tester.tap(find.text('展开'));
      await tester.pumpAndSettle();
      expect(find.textContaining('暂无 AI 判定链记录'), findsOneWidget);
      expect(find.textContaining('共 0 条判定链记录'), findsOneWidget);
    });

    testWidgets('加载失败原样展示并可重试', (tester) async {
      final calls = <_Call>[];
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AiDecisionSection(
              api: _makeApi(calls, error: '会话不存在'),
              conversationId: 404,
            ),
          ),
        ),
      );
      await tester.tap(find.text('展开'));
      await tester.pumpAndSettle();
      expect(find.textContaining('判定链加载失败：会话不存在'), findsOneWidget);
      expect(find.text('重试'), findsOneWidget);
      await tester.tap(find.text('重试'));
      await tester.pumpAndSettle();
      expect(calls.length, 2);
    });

    testWidgets('旧服务端无接口如实提示不拖垮页面', (tester) async {
      final calls = <_Call>[];
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: Column(
              children: [
                AiDecisionSection(
                  api: _makeApi(calls, error: '未知接口: getAiDecisionChain'),
                  conversationId: 7,
                ),
                const Text('工作台其余区域'),
              ],
            ),
          ),
        ),
      );
      await tester.tap(find.text('展开'));
      await tester.pumpAndSettle();
      expect(find.textContaining('当前服务端暂不支持判定链'), findsOneWidget);
      expect(find.textContaining('升级服务端至 v4.9.15'), findsOneWidget);
      expect(
        find.textContaining('服务端原话：未知接口: getAiDecisionChain'),
        findsOneWidget,
      );
      expect(find.text('工作台其余区域'), findsOneWidget);
      expect(find.text('重试'), findsOneWidget);
    });
  });

  group('动作卡回收标注渲染', () {
    testWidgets('回收次数与最近回收提示展示，待确认按钮仍可用', (tester) async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        data: const {
          'items': [
            {
              'id': 5,
              'conversationId': 7,
              'visitorMessageId': 31,
              'actionType': 'create_ticket',
              'actionLabel': '建工单',
              'status': 'pending',
              'paramSummary': '新建工单「设备坏了」',
              'basis': '访客消息命中本地规则「建工单」',
              'riskNote': '未确认不执行，确认前请核对。',
              'sourceType': 'local_rule',
              'sourceLabel': '本地规则识别（非 AI 生成）',
              'decidedBy': '',
              'decidedAt': null,
              'executedResult': '',
              'failureReason': '',
              'createdAt': '2026-12-23T03:00:00.000Z',
              'recoveredCount': 2,
              'lastRecoveredAt': '2026-12-23T03:20:00.000Z',
            },
          ],
          'pendingCount': 1,
          'note': '写动作只生成待确认卡。',
        },
      );
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AiActionCardsSection(api: api, conversationId: 7),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(calls.single.action, 'listAiActionCards');
      expect(find.textContaining('曾因执行超时被服务端回收 2 次'), findsOneWidget);
      expect(find.textContaining('最近回收：'), findsOneWidget);
      expect(find.text('待客服确认'), findsOneWidget);
      expect(find.text('确认执行'), findsOneWidget);
      expect(find.text('拒绝（不执行）'), findsOneWidget);
    });
  });
}
