/// 自动化与知识组测试（客户端 v0.21.0）：触发器试运行、
/// AI 引导流程、知识图片上传、链接预览接口封装与模型、
/// 流程页签与预览卡界面。用 MockClient，不联网。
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
import 'package:juzhong_kefu/ui/chat/message_bubble.dart';

class _Call {
  final String action;
  final Map<String, dynamic> args;
  const _Call(this.action, this.args);
}

JuzhongApi _makeApi(
  List<_Call> calls, {
  Map<String, Map<String, dynamic>> dataByAction = const {},
}) {
  final mock = MockClient((request) async {
    final body = jsonDecode(request.body) as Map<String, dynamic>;
    final action = body['action'] as String;
    calls.add(_Call(action, Map<String, dynamic>.from(body['args'] as Map)));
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

void main() {
  group('自动化与知识接口', () {
    test('触发器试运行参数与结果模型', () async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'previewTriggerRule': {
            'scanned': 12,
            'totalConversations': 30,
            'matched': 2,
            'sampleLimit': 100,
            'conditionStats': [
              {'label': '关键词含「退款」', 'hit': 2},
            ],
            'samples': [
              {
                'conversationId': 9,
                'visitorName': '访客甲',
                'channel': '网站',
                'status': 'waiting',
                'matchedConditions': ['关键词含「退款」'],
                'lastVisitorMessage': '我要退款',
              },
            ],
            'actionSummaries': ['打标签 退款'],
            'warnings': ['规则当前未启用'],
          },
        },
      );
      final r = await api.previewTriggerRule(
        excludeId: 5,
        name: '退款打标',
        events: const ['message_received'],
        conditions: [
          TriggerCondition.keyword(const ['退款']),
        ],
        actions: [
          TriggerAction.addTags(const ['退款']),
        ],
        enabled: false,
        matchMode: 'all',
      );
      expect(r.matched, 2);
      expect(r.samples.single.visitorName, '访客甲');
      expect(r.warnings.single, contains('未启用'));
      expect(calls.single.action, 'previewTriggerRule');
      expect(calls.single.args['excludeId'], 5);
      expect(calls.single.args['enabled'], isFalse);
    });

    test('AI 引导流程清单/保存/删除参数', () async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'listAiFlows': {
            'items': [
              {
                'id': 2,
                'name': '退货流程',
                'triggerKeywords': ['退货', '退款'],
                'steps': [
                  {'title': '准备订单号', 'body': '在订单页复制'},
                ],
                'enabled': true,
                'sortOrder': 1,
                'hits': 7,
              },
            ],
          },
          'saveAiFlow': {'id': 3},
        },
      );
      final flows = await api.listAiFlows();
      expect(flows.single.hits, 7);
      expect(flows.single.steps.single.title, '准备订单号');
      final id = await api.saveAiFlow(
        name: '开发票',
        triggerKeywords: const ['发票'],
        steps: const [AiFlowStep(title: '填抬头', body: '发公司名')],
        sortOrder: 2,
      );
      expect(id, 3);
      expect(calls[1].args['triggerKeywords'], ['发票']);
      expect(await api.deleteAiFlow(id: 2), isTrue);
      expect(calls[2].args['id'], 2);
    });

    test('知识图片上传与 saveKnowledge 带图/移除', () async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'uploadKnowledgeImage': {
            'imageUrl': '/blobs/knowledge-images/a.png',
            'imagePreviewUrl': 'https://kefu.example.com/blobs/a.png?sig=1',
          },
          'saveKnowledge': {'id': 8},
          'listKnowledge': {
            'items': [
              {
                'id': 8,
                'question': '怎么退货',
                'answer': '看图',
                'category': '售后',
                'enabled': true,
                'hits': 1,
                'isDemo': false,
                'locale': '',
                'visibility': 'public',
                'expiresAt': null,
                'expired': false,
                'imageUrl': '/blobs/knowledge-images/a.png',
                'imagePreviewUrl': 'https://kefu.example.com/blobs/a.png?sig=1',
              },
            ],
          },
        },
      );
      final up = await api.uploadKnowledgeImage(
        dataBase64: 'aGVsbG8=',
        mimeType: 'image/png',
      );
      expect(up.imageUrl, startsWith('/blobs/knowledge-images/'));
      await api.saveKnowledge(
        question: '怎么退货',
        answer: '看图',
        imageUrl: up.imageUrl,
      );
      expect(calls[1].args['imageUrl'], up.imageUrl);
      await api.saveKnowledge(
        id: 8,
        question: '怎么退货',
        answer: '看图',
        imageUrl: '',
      );
      expect(calls[2].args['imageUrl'], '');
      final items = await api.listKnowledge();
      expect(items.single.imagePreviewUrl, contains('sig=1'));
    });

    test('链接预览参数/模型与首个链接提取', () async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'getLinkPreview': {
            'ok': true,
            'url': 'https://example.com/a',
            'host': 'example.com',
            'title': '示例标题',
            'description': '示例摘要',
            'image': '',
          },
        },
      );
      final p = await api.getLinkPreview(url: 'https://example.com/a');
      expect(p.ok, isTrue);
      expect(p.title, '示例标题');
      expect(calls.single.args['url'], 'https://example.com/a');
      expect(
        firstUrlInText('看 https://example.com/a。还有 http://b.example.com'),
        'https://example.com/a',
      );
      expect(firstUrlInText('没有链接'), isNull);
    });
  });

  group('自动化与知识界面', () {
    testWidgets('AI 引导流程页签清单与新建入口', (tester) async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'listAiFlows': {
            'items': [
              {
                'id': 2,
                'name': '退货流程',
                'triggerKeywords': ['退货'],
                'steps': [
                  {'title': '准备订单号', 'body': ''},
                ],
                'enabled': true,
                'sortOrder': 0,
                'hits': 3,
              },
            ],
          },
        },
      );
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: AiFlowsTab(api: api)),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('退货流程'), findsOneWidget);
      expect(find.text('新建引导流程'), findsOneWidget);
      expect(find.textContaining('命中 3 次'), findsOneWidget);
    });

    testWidgets('消息链接预览卡展示标题摘要，抓不到不显示', (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: MessageBubble(
              message: const Message(
                id: 1,
                conversationId: 1,
                sender: 'visitor',
                body: '看这个 https://example.com/a',
              ),
              isMine: false,
              avatarName: '访客',
              onLinkPreview: (url) async => const LinkPreview(
                ok: true,
                url: 'https://example.com/a',
                host: 'example.com',
                title: '示例标题',
                description: '示例摘要',
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('示例标题'), findsOneWidget);
      expect(find.text('示例摘要'), findsOneWidget);
    });
  });
}
