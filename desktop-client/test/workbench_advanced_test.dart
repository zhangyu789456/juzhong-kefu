/// 工作台进阶组测试（客户端 v0.20.0）：保存筛选视图、会话
/// 合并、标签治理、交接摘要编辑、翻译、账号状态总览接口
/// 封装与参数、模型解析、本地筛选口径、标签页权限界面。
/// 用 MockClient，不联网。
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
import 'package:juzhong_kefu/state/conversation_state.dart';
import 'package:juzhong_kefu/ui/workbench_advanced.dart';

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
      jsonEncode({'data': dataByAction[action] ?? {'ok': true}}),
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
  group('工作台进阶接口', () {
    test('保存视图清单/保存/删除参数与模型', () async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'listSavedViews': {
            'items': [
              {
                'id': 3,
                'name': '晨间分诊',
                'scope': 'shared',
                'ownerName': '管理员',
                'bucket': 'waiting',
                'channel': 'all',
                'search': '',
                'tag': '退款',
                'awaitingOnly': true,
                'starredOnly': false,
                'followedOnly': false,
                'sort': 'waiting_longest',
                'mine': false,
                'canEdit': false,
                'createdAt': '2026-12-23T00:00:00.000Z',
                'updatedAt': '2026-12-23T00:00:00.000Z',
              },
            ],
          },
          'saveSavedView': {
            'ok': true,
            'view': {
              'id': 4,
              'name': '我的待回复',
              'scope': 'personal',
              'ownerName': '小王',
              'bucket': 'mine',
              'channel': '网站',
              'search': '订单',
              'tag': '',
              'awaitingOnly': true,
              'starredOnly': true,
              'followedOnly': true,
              'sort': 'recent',
              'mine': true,
              'canEdit': true,
              'createdAt': '2026-12-23T00:00:00.000Z',
              'updatedAt': '2026-12-23T00:00:00.000Z',
            },
          },
        },
      );
      final views = await api.listSavedViews();
      expect(views.single.isShared, isTrue);
      expect(views.single.summary, contains('等待最久在前'));
      final saved = await api.saveSavedView(
        name: '我的待回复',
        bucket: 'mine',
        channel: '网站',
        search: '订单',
        awaitingOnly: true,
        starredOnly: true,
        followedOnly: true,
      );
      expect(saved.canEdit, isTrue);
      expect(calls[1].args['scope'], 'personal');
      expect(calls[1].args['id'], 0);
      expect(await api.deleteSavedView(id: 4), isTrue);
      expect(calls[2].args['id'], 4);
    });

    test('会话合并/标签治理参数与计数', () async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'mergeConversations': {
            'ok': true,
            'sourceId': 9,
            'targetId': 5,
            'movedMessages': 7,
            'movedNotes': 1,
            'movedTickets': 2,
            'message': '已合并',
          },
          'listTagUsage': {
            'total': 2,
            'items': [
              {
                'tag': '退款',
                'system': false,
                'conversations': 3,
                'macros': 1,
                'triggerConditions': 0,
                'triggerActions': 1,
                'qaRules': 0,
              },
              {
                'tag': '意图:咨询',
                'system': true,
                'conversations': 5,
                'macros': 0,
                'triggerConditions': 0,
                'triggerActions': 0,
                'qaRules': 0,
              },
            ],
          },
          'renameTag': {
            'ok': true,
            'fromTag': '退款',
            'toTag': '退货退款',
            'conversations': 3,
            'macros': 1,
            'triggerRules': 1,
            'qaRules': 0,
            'skipped': 0,
          },
          'deleteTag': {
            'ok': true,
            'fromTag': '旧标签',
            'toTag': '',
            'conversations': 2,
            'macros': 0,
            'triggerRules': 0,
            'qaRules': 0,
            'skipped': 1,
          },
        },
      );
      final merged = await api.mergeConversations(sourceId: 9, targetId: 5);
      expect(merged.movedMessages, 7);
      final usage = await api.listTagUsage();
      expect(usage.items.last.system, isTrue);
      final renamed = await api.renameTag(fromTag: '退款', toTag: '退货退款');
      expect(renamed.summary, contains('会话 3'));
      final deleted = await api.deleteTag(tag: '旧标签');
      expect(deleted.skipped, 1);
      expect(calls.map((c) => c.action), [
        'mergeConversations',
        'listTagUsage',
        'renameTag',
        'deleteTag',
      ]);
    });

    test('交接摘要五字段/翻译未配置/账号状态解析', () async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'updateHandoffSummary': {
            'ok': true,
            'handoffSummary': {
              'demand': '要退款',
              'attempted': '已查订单',
              'emotionIntent': '焦急',
              'keyInfo': '订单号 A1',
              'todo': '回电确认',
            },
            'handoffSummarySource': 'manual',
            'confirmedBy': '小王',
            'confirmedAt': '2026-12-23T01:00:00.000Z',
          },
          'translateMessage': {
            'status': 'not_configured',
            'translatedText': '',
            'targetLocale': 'zh-CN',
            'message': '双向翻译已开启但未配置翻译 Webhook，消息按原文显示',
          },
          'getAccountStatusOverview': {
            'severity': 'warn',
            'headline': '维护即将到期',
            'hints': [
              {'level': 'warn', 'text': '维护剩 10 天', 'target': 'licence'},
            ],
            'accountStatus': 'expiring',
            'licence': {
              'status': 'active',
              'tier': 'pro',
              'tierLabel': '专业版',
              'trialDaysLeft': 0,
              'maintenanceUntil': '2027-01-02',
              'maintenanceDaysLeft': 10,
              'proFeatures': true,
              'message': '',
            },
            'seats': {'online': 3, 'limit': 20, 'unlimited': false},
            'aiQuota': {
              'mode': 'pack',
              'balance': 120,
              'totalGranted': 10000,
              'totalUsed': 9880,
              'lowBalance': true,
              'exhausted': false,
              'lowThreshold': 500,
              'packs': [],
              'updatedAt': '2026-12-23T00:00:00.000Z',
            },
            'unreadNotices': 2,
            'checkedAt': '2026-12-23T01:00:00.000Z',
          },
        },
      );
      final handoff = await api.updateHandoffSummary(
        conversationId: 5,
        summary: const HandoffSummary(demand: '要退款', todo: '回电确认'),
      );
      expect(handoff.confirmedBy, '小王');
      expect((calls[0].args['summary'] as Map)['demand'], '要退款');
      final translated = await api.translateMessage(
        conversationId: 5,
        messageId: 11,
      );
      expect(translated.isOk, isFalse);
      expect(translated.message, contains('未配置'));
      // 客服模式绝不传 visitorToken。
      expect(calls[1].args.containsKey('visitorToken'), isFalse);
      final overview = await api.getAccountStatusOverview();
      expect(overview.severity, 'warn');
      expect(overview.maintenanceDaysLeft, 10);
      expect(overview.aiQuotaLowBalance, isTrue);
      expect(overview.unreadNotices, 2);
    });

    test('会话模型认待回复/关注/星标/交接摘要/合并标记', () {
      final conv = Conversation.fromJson({
        'id': 5,
        'visitorName': '访客',
        'awaitingReply': true,
        'waitingSeconds': 900,
        'followingByMe': true,
        'starred': true,
        'handoffSummary': {
          'demand': '要退款',
          'attempted': '',
          'emotionIntent': '',
          'keyInfo': '',
          'todo': '回电',
        },
        'handoffSummarySource': 'manual',
        'handoffSummaryConfirmedBy': '小王',
        'mergedIntoId': null,
      });
      expect(conv.awaitingReply, isTrue);
      expect(conv.followingByMe, isTrue);
      expect(conv.serverStarred, isTrue);
      expect(conv.handoffSummary?.todo, '回电');
      expect(conv.mergedIntoId, isNull);
    });

    test('本地筛选待回复/我关注/等待最久排序', () {
      const convs = [
        Conversation(id: 1, waitingSeconds: 60),
        Conversation(
          id: 2,
          awaitingReply: true,
          followingByMe: true,
          waitingSeconds: 900,
        ),
        Conversation(id: 3, awaitingReply: true, waitingSeconds: 300),
      ];
      expect(
        filterConversationList(convs, awaitingOnly: true).map((c) => c.id),
        [2, 3],
      );
      expect(
        filterConversationList(convs, followedOnly: true).map((c) => c.id),
        [2],
      );
      expect(
        filterConversationList(convs, sortWaitingLongest: true).map(
          (c) => c.id,
        ),
        [2, 3, 1],
      );
    });
  });

  group('工作台进阶界面', () {
    testWidgets('标签治理普通客服只见说明不发请求', (tester) async {
      final calls = <_Call>[];
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: TagGovernanceTab(api: _makeApi(calls), isAdmin: false),
          ),
        ),
      );
      await tester.pump();
      expect(find.textContaining('仅管理员可用'), findsOneWidget);
      expect(calls, isEmpty);
    });

    testWidgets('账号状态总览展示严重度与额度', (tester) async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'getAccountStatusOverview': {
            'severity': 'ok',
            'headline': '账号状态正常',
            'hints': [],
            'accountStatus': 'trial',
            'licence': {
              'status': 'trial',
              'tier': 'trial',
              'tierLabel': '试用',
              'trialDaysLeft': 5,
              'maintenanceUntil': '',
              'maintenanceDaysLeft': null,
              'proFeatures': true,
              'message': '',
            },
            'seats': {'online': 1, 'limit': 5, 'unlimited': false},
            'aiQuota': {
              'mode': 'own_model',
              'balance': 0,
              'totalGranted': 0,
              'totalUsed': 0,
              'lowBalance': false,
              'exhausted': false,
              'lowThreshold': 500,
              'packs': [],
              'updatedAt': '2026-12-23T00:00:00.000Z',
            },
            'unreadNotices': 0,
            'checkedAt': '2026-12-23T01:00:00.000Z',
          },
        },
      );
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: AccountStatusTab(api: api)),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('账号状态正常'), findsOneWidget);
      expect(find.textContaining('自备模型'), findsOneWidget);
      expect(find.textContaining('试用剩余 5 天'), findsOneWidget);
    });
  });
}
