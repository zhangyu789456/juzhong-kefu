/// 管理类补齐测试（客户端 v0.10.0）：质检申诉复议 / 请假代班 /
/// 每日运营简报 / 月度绩效目标 / 成员邀请共 17 个动作，
/// 断言发出的 action 名与参数正确、模型解析与缺失默认值，
/// 并以假服务端渲染管理页五页签（管理员与普通客服权限差异）。
///
/// 用 http 的 MockClient 模拟服务端，不联网。
library;

import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import 'package:juzhong_kefu/api/actions.dart';
import 'package:juzhong_kefu/api/api_client.dart';
import 'package:juzhong_kefu/api/token_storage.dart';
import 'package:juzhong_kefu/models/management.dart';
import 'package:juzhong_kefu/ui/management_page.dart';

class CapturedCall {
  final String action;
  final Map<String, dynamic> args;

  const CapturedCall(this.action, this.args);
}

/// 假服务端：按 action 名返回 [responses] 里的数据，
/// 未配置的回 {ok:true}。
JuzhongApi makeApi(
  List<CapturedCall> calls, {
  Map<String, Map<String, dynamic>> responses = const {},
}) {
  final mock = MockClient((request) async {
    final body = jsonDecode(request.body) as Map<String, dynamic>;
    final action = body['action'] as String;
    calls.add(
      CapturedCall(action, Map<String, dynamic>.from(body['args'] as Map)),
    );
    return http.Response(
      jsonEncode({
        'data': responses[action] ?? {'ok': true},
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
  group('质检申诉复议', () {
    test('listMyQualityReviews 解析计数、申诉与可申诉标记', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(
        calls,
        responses: {
          'listMyQualityReviews': {
            'counts': {'total': 2, 'reviewed': 1, 'appealsPending': 1},
            'items': [
              {
                'conversationId': 11,
                'visitorName': '访客甲',
                'convStatus': 'closed',
                'qualityScore': 2,
                'resolved': false,
                'reviewStatus': 'reviewed',
                'finalScore': 2,
                'finalResolved': false,
                'reviewer': '主管',
                'reviewComment': '未解决',
                'reviewedAt': '2026-12-20T02:00:00.000Z',
                'createdAt': '2026-12-20T01:00:00.000Z',
                'appeal': {
                  'status': 'pending',
                  'appellant': '客服小王',
                  'reason': '已给出方案',
                  'originalScore': 2,
                  'createdAt': '2026-12-21T02:00:00.000Z',
                  'adjudicator': '',
                  'adjudicationComment': '',
                  'adjudicatedScore': null,
                  'adjudicatedAt': null,
                },
                'appealable': false,
                'appealDeadline': '2026-12-27T02:00:00.000Z',
              },
            ],
          },
        },
      );
      final result = await api.listMyQualityReviews();
      expect(calls.single.action, 'listMyQualityReviews');
      expect(calls.single.args, isEmpty);
      expect(result.total, 2);
      expect(result.appealsPending, 1);
      expect(result.items.single.appeal?.statusLabel, '待裁定');
      expect(result.items.single.effectiveScore, 2);
    });

    test('appealQuality 传会话与理由', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(calls);
      await api.appealQuality(conversationId: 11, reason: '已给出方案');
      expect(calls.single.action, 'appealQuality');
      expect(calls.single.args, {'conversationId': 11, 'reason': '已给出方案'});
    });

    test('adjudicateQualityAppeal 改判带新分，维持不带分', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(calls);
      await api.adjudicateQualityAppeal(
        conversationId: 11,
        decision: 'adjust',
        finalScore: 4,
        finalResolved: true,
        comment: '申诉成立',
      );
      expect(calls.single.args, {
        'conversationId': 11,
        'decision': 'adjust',
        'finalScore': 4,
        'finalResolved': true,
        'comment': '申诉成立',
      });
      await api.adjudicateQualityAppeal(
        conversationId: 12,
        decision: 'uphold',
        comment: '维持原判',
      );
      expect(calls.last.args.containsKey('finalScore'), isFalse);
    });

    test('listQaQueue 带 appealOnly 筛选并解析待裁定计数', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(
        calls,
        responses: {
          'listQaQueue': {
            'counts': {
              'pending': 0,
              'reviewed': 3,
              'total': 3,
              'appealsPending': 1,
            },
            'items': [
              {
                'conversationId': 11,
                'assignee': '客服小王',
                'reviewStatus': 'reviewed',
                'finalScore': 2,
                'appeal': {
                  'status': 'pending',
                  'appellant': '客服小王',
                  'reason': '已给出方案',
                  'originalScore': 2,
                  'createdAt': '2026-12-21T02:00:00.000Z',
                  'adjudicator': '',
                  'adjudicationComment': '',
                  'adjudicatedScore': null,
                  'adjudicatedAt': null,
                },
              },
            ],
          },
        },
      );
      final result = await api.listQaQueue(appealOnly: true);
      expect(calls.single.args, {'appealOnly': true});
      expect(result.appealsPending, 1);
      expect(result.items.single.appeal?.appellant, '客服小王');
    });
  });

  group('请假与代班', () {
    test('listAgentLeaves 解析状态与截断明示', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(
        calls,
        responses: {
          'listAgentLeaves': {
            'items': [
              {
                'id': 5,
                'agentName': '客服小王',
                'delegateName': '客服小李',
                'reason': '年假',
                'startsAt': '2026-12-24T01:00:00.000Z',
                'endsAt': '2026-12-25T10:00:00.000Z',
                'status': 'upcoming',
                'mine': true,
                'createdBy': '客服小王',
                'cancelledBy': '',
              },
            ],
            'total': 1,
            'truncated': false,
            'limit': 200,
          },
        },
      );
      final result = await api.listAgentLeaves();
      expect(result.items.single.statusLabel, '即将开始');
      expect(result.items.single.cancellable, isTrue);
      expect(result.items.single.mine, isTrue);
    });

    test('saveAgentLeave 本人登记 agentName 留空，cancel 传 id', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(calls);
      await api.saveAgentLeave(
        startsAt: '2026-12-24T01:00:00.000Z',
        endsAt: '2026-12-25T10:00:00.000Z',
        delegateName: '客服小李',
        reason: '年假',
      );
      expect(calls.single.action, 'saveAgentLeave');
      expect(calls.single.args['agentName'], '');
      expect(calls.single.args['delegateName'], '客服小李');
      await api.cancelAgentLeave(id: 5);
      expect(calls.last.action, 'cancelAgentLeave');
      expect(calls.last.args, {'id': 5});
    });
  });

  group('每日运营简报', () {
    test('读取/保存/预览动作与参数', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(
        calls,
        responses: {
          'getReportDigestSubscription': {
            'enabled': true,
            'sendTime': '08:30',
            'lastDigestDate': '2026-12-22',
            'lastDigestAt': '2026-12-22T00:30:00.000Z',
            'timezone': 'Asia/Shanghai',
            'scope': 'team',
          },
          'previewReportDigest': {
            'scope': 'team',
            'date': '2026-12-22',
            'yesterday': '2026-12-21',
            'timezone': 'Asia/Shanghai',
            'title': '每日运营简报',
            'body': '昨日新建会话 3 个',
            'metrics': {'yesterdayConversations': 3},
          },
        },
      );
      final sub = await api.getReportDigestSubscription();
      expect(sub.enabled, isTrue);
      expect(sub.scope, 'team');
      await api.saveReportDigestSubscription(enabled: false, sendTime: '09:00');
      expect(calls.last.action, 'saveReportDigestSubscription');
      expect(calls.last.args, {'enabled': false, 'sendTime': '09:00'});
      final preview = await api.previewReportDigest();
      expect(preview.body, contains('昨日新建会话'));
    });
  });

  group('月度绩效目标', () {
    test('listAgentGoals 解析四项与无样本 null', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(
        calls,
        responses: {
          'listAgentGoals': {
            'month': '2026-12',
            'scope': 'own',
            'rows': [
              {
                'name': '客服小王',
                'goalId': 7,
                'month': '2026-12',
                'conversations': {
                  'target': 100,
                  'actual': 80,
                  'attainment': 80.0,
                  'met': false,
                  'sampleCount': 80,
                },
                'satisfaction': {
                  'target': 4.5,
                  'actual': null,
                  'attainment': null,
                  'met': null,
                  'sampleCount': 0,
                },
                'firstResponse': {
                  'target': 60,
                  'actual': 45,
                  'attainment': 133.3,
                  'met': true,
                  'sampleCount': 80,
                },
                'sla': {
                  'target': null,
                  'actual': 90,
                  'attainment': null,
                  'met': null,
                  'sampleCount': 10,
                },
                'createdBy': '主管',
                'updatedAt': '2026-12-01T02:00:00.000Z',
              },
            ],
          },
        },
      );
      final result = await api.listAgentGoals(month: '2026-12');
      expect(calls.single.args, {
        'month': '2026-12',
        'timeZone': 'Asia/Shanghai',
      });
      final row = result.rows.single;
      expect(row.conversations.attainment, 80.0);
      expect(row.satisfaction.attainment, isNull);
      expect(row.firstResponse.met, isTrue);
    });

    test('saveAgentGoal 留空项显式传 null 覆盖旧值', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(calls);
      await api.saveAgentGoal(
        agentName: '客服小王',
        month: '2026-12',
        targetConversations: 120,
      );
      expect(calls.single.action, 'saveAgentGoal');
      expect(calls.single.args['targetConversations'], 120);
      expect(calls.single.args.containsKey('targetSatisfaction'), isTrue);
      expect(calls.single.args['targetSatisfaction'], isNull);
      await api.deleteAgentGoal(id: 7);
      expect(calls.last.action, 'deleteAgentGoal');
      await api.exportAgentGoalsCsv(month: '2026-12');
      expect(calls.last.action, 'exportAgentGoalsCsv');
    });
  });

  group('成员邀请链接', () {
    test('创建/清单/撤销/预览动作与令牌只在创建响应', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(
        calls,
        responses: {
          'createMemberInvite': {
            'ok': true,
            'invite': {
              'id': 3,
              'account': '13800000000',
              'name': '新客服',
              'role': 'agent',
              'status': 'pending',
              'createdByName': '主管',
              'expiresAt': '2026-12-25T02:00:00.000Z',
              'acceptedAt': null,
              'createdAt': '2026-12-22T02:00:00.000Z',
            },
            'token': 'tok-abc',
            'superseded': 1,
            'message': '邀请已生成',
          },
          'listMemberInvites': {'items': [], 'total': 1, 'pendingCount': 1},
          'getMemberInvite': {
            'ok': true,
            'name': '新客服',
            'role': 'agent',
            'accountMasked': '138****0000',
            'createdByName': '主管',
            'expiresAt': '2026-12-25T02:00:00.000Z',
            'message': '',
          },
        },
      );
      final created = await api.createMemberInvite(
        account: '13800000000',
        name: '新客服',
      );
      expect(calls.single.args, {
        'account': '13800000000',
        'name': '新客服',
        'role': 'agent',
        'expiresInDays': 3,
      });
      expect(created.token, 'tok-abc');
      expect(created.superseded, 1);
      final list = await api.listMemberInvites();
      expect(list.pendingCount, 1);
      await api.revokeMemberInvite(id: 3);
      expect(calls.last.args, {'id': 3});
      final preview = await api.getMemberInvite(token: 'tok-abc');
      expect(preview.accountMasked, '138****0000');
    });

    test('模型缺失字段默认值不抛错', () {
      expect(MemberInvite.fromJson({}).statusLabel, '待接受');
      expect(AgentLeave.fromJson({}).cancellable, isTrue);
      expect(const AgentGoalMetric().attainment, isNull);
      expect(ReportDigestSubscription.fromJson({}).sendTime, '09:00');
    });
  });

  group('管理页渲染', () {
    Map<String, Map<String, dynamic>> pageResponses() => {
      'listMyQualityReviews': {
        'counts': {'total': 0, 'reviewed': 0, 'appealsPending': 0},
        'items': [],
      },
      'listQaQueue': {
        'counts': {
          'pending': 0,
          'reviewed': 0,
          'total': 0,
          'appealsPending': 0,
        },
        'items': [],
      },
      'listAgentLeaves': {
        'items': [],
        'total': 0,
        'truncated': false,
        'limit': 200,
      },
      'getReportDigestSubscription': {
        'enabled': false,
        'sendTime': '09:00',
        'lastDigestDate': '',
        'lastDigestAt': null,
        'timezone': 'Asia/Shanghai',
        'scope': 'mine',
      },
      'listAgentGoals': {'month': '2026-12', 'scope': 'own', 'rows': []},
      'listMemberInvites': {'items': [], 'total': 0, 'pendingCount': 0},
    };

    testWidgets('管理员五页签可切换，邀请页有生成入口', (tester) async {
      tester.view.physicalSize = const Size(1400, 900);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final calls = <CapturedCall>[];
      final api = makeApi(calls, responses: pageResponses());
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: ManagementPage(api: api, isAdmin: true, agentName: '主管'),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('我的质检'), findsOneWidget);
      expect(find.text('申诉裁定队列（管理员）'), findsOneWidget);

      await tester.tap(find.text('请假与代班'));
      await tester.pumpAndSettle();
      expect(find.text('登记请假'), findsOneWidget);

      await tester.tap(find.text('每日运营简报'));
      await tester.pumpAndSettle();
      expect(find.text('订阅每日简报'), findsOneWidget);
      expect(find.textContaining('不发邮件/短信'), findsOneWidget);

      await tester.tap(find.text('月度绩效目标'));
      await tester.pumpAndSettle();
      expect(find.text('导出 CSV'), findsOneWidget);

      await tester.tap(find.text('成员邀请'));
      await tester.pumpAndSettle();
      expect(find.text('邀请成员'), findsOneWidget);
    });

    testWidgets('普通客服邀请页只显示权限说明，不调清单接口', (tester) async {
      tester.view.physicalSize = const Size(1400, 900);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final calls = <CapturedCall>[];
      final api = makeApi(calls, responses: pageResponses());
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: ManagementPage(api: api, isAdmin: false, agentName: '客服小王'),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('成员邀请'));
      await tester.pumpAndSettle();
      expect(find.textContaining('仅管理员可生成与撤销'), findsOneWidget);
      expect(calls.where((c) => c.action == 'listMemberInvites'), isEmpty);
      expect(calls.where((c) => c.action == 'listQaQueue'), isEmpty);
    });
  });
}
