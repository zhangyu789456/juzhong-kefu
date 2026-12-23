/// 设置/分配与资金组测试（客户端 v0.12.0）：
/// 敏感号码打码开关与历史补打（v4.8.0）、久未回复升级提醒
/// （v4.8.1）、坐席语言优先分配（v4.8.2）、系统通知已读
/// 回执与催读（v4.8.3）、知识库分语言（v4.9.1）、售后单
/// 作废释放额度（v4.9.4）。
///
/// 断言 action 名与参数、模型解析与缺失默认值，并以假服务端
/// 渲染系统通知回执面板。用 MockClient 模拟服务端，不联网。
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
import 'package:juzhong_kefu/theme/app_theme.dart';
import 'package:juzhong_kefu/ui/system_notices.dart';

class CapturedCall {
  final String action;
  final Map<String, dynamic> args;

  const CapturedCall(this.action, this.args);
}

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
  group('设置模型（打码/久未回复/坐席语言）', () {
    test('解析新字段且 toJson 带回', () {
      final s = Settings.fromJson({
        'piiMaskEnabled': false,
        'unansweredAlertMinutes': 30,
        'agents': [
          {
            'name': '小李',
            'group': '售后组',
            'languages': ['en', 'zh-CN', 'xx'],
          },
          {'name': '小王', 'group': '售后组'},
        ],
      });
      expect(s.piiMaskEnabled, isFalse);
      expect(s.unansweredAlertMinutes, 30);
      // 未知语言代码过滤，不冒充。
      expect(s.agents.first.languages, ['en', 'zh-CN']);
      expect(s.agents.last.languages, isEmpty);
      final json = s.toJson();
      expect(json['piiMaskEnabled'], isFalse);
      expect(json['unansweredAlertMinutes'], 30);
      expect((json['agents'] as List).first['languages'], ['en', 'zh-CN']);
    });

    test('旧服务端缺失时默认打码开、久未回复关', () {
      final s = Settings.fromJson({});
      expect(s.piiMaskEnabled, isTrue);
      expect(s.unansweredAlertMinutes, 0);
    });

    test('语言中文名与通用兜底', () {
      expect(visitorLocaleLabel('en'), '英语');
      expect(visitorLocaleLabel(''), '通用');
      expect(visitorLocaleLabel('xx'), 'xx');
    });
  });

  group('敏感号码历史补打 API', () {
    test('maskHistoricalPii 只回计数', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(
        calls,
        responses: {
          'maskHistoricalPii': {
            'ok': true,
            'scanned': 120,
            'maskedRows': 3,
            'idCards': 2,
            'bankCards': 1,
            'truncated': true,
          },
        },
      );
      final r = await api.maskHistoricalPii();
      expect(calls.single.action, 'maskHistoricalPii');
      expect(r.scanned, 120);
      expect(r.maskedRows, 3);
      expect(r.idCards, 2);
      expect(r.bankCards, 1);
      expect(r.truncated, isTrue);
    });
  });

  group('会话久未回复阶段与访客语言', () {
    test('解析 locale 与 unansweredAlertStage，缺失兜底', () {
      final c = Conversation.fromJson({
        'id': 1,
        'locale': 'en',
        'unansweredAlertStage': 2,
      });
      expect(c.locale, 'en');
      expect(c.unansweredAlertStage, 2);
      final old = Conversation.fromJson({'id': 2});
      expect(old.locale, 'zh-CN');
      expect(old.unansweredAlertStage, 0);
      // withSearchText 不丢新字段。
      expect(c.withSearchText('x').unansweredAlertStage, 2);
      expect(c.withSearchText('x').locale, 'en');
    });
  });

  group('系统通知 API', () {
    test('listSystemNotices 解析清单与未读数', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(
        calls,
        responses: {
          'listSystemNotices': {
            'items': [
              {
                'id': 5,
                'kind': 'manual',
                'severity': 'warn',
                'title': '退款口径变更',
                'body': '请按新口径执行',
                'audience': 'all',
                'createdBy': '管理员',
                'isRead': false,
                'createdAt': '2026-12-22T08:00:00.000Z',
                'expiresAt': null,
              },
            ],
            'unreadCount': 1,
            'total': 1,
            'truncated': false,
            'limit': 100,
          },
        },
      );
      final r = await api.listSystemNotices(kind: 'manual');
      expect(calls.single.args['kind'], 'manual');
      expect(r.unreadCount, 1);
      expect(r.items.single.isManual, isTrue);
      expect(r.items.single.isRead, isFalse);
    });

    test('publish/markRead/deactivate 参数', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(
        calls,
        responses: {
          'publishSystemNotice': {'id': 9},
          'markSystemNoticesRead': {'ok': true, 'readCount': 2},
          'deactivateSystemNotice': {'ok': true},
        },
      );
      final id = await api.publishSystemNotice(
        title: '停业安排',
        body: '春节停业',
        severity: 'critical',
        audience: 'all',
        expiresDays: 7,
      );
      expect(id, 9);
      expect(calls[0].args['severity'], 'critical');
      expect(calls[0].args['expiresDays'], 7);
      final n = await api.markSystemNoticesRead(ids: [9, 10]);
      expect(n, 2);
      expect(calls[1].args['ids'], [9, 10]);
      expect(await api.deactivateSystemNotice(id: 9), isTrue);
      expect(calls[2].args['id'], 9);
    });

    test('回执与催读解析', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(
        calls,
        responses: {
          'getSystemNoticeReceipts': {
            'id': 5,
            'title': '退款口径变更',
            'audience': 'all',
            'createdBy': '管理员',
            'createdAt': '2026-12-22T08:00:00.000Z',
            'expiresAt': null,
            'isActive': true,
            'eligibleCount': 2,
            'readCount': 1,
            'unreadCount': 1,
            'readRate': 50.0,
            'readers': [
              {
                'name': '客服甲',
                'role': 'agent',
                'readAt': '2026-12-22T09:00:00.000Z',
              },
            ],
            'unread': [
              {'name': '客服乙', 'role': 'agent'},
            ],
            'remindCount': 0,
            'lastRemindedAt': null,
            'remindCooldownUntil': null,
          },
          'remindSystemNoticeUnread': {
            'ok': true,
            'remindedCount': 1,
            'remindCount': 1,
            'lastRemindedAt': '2026-12-22T10:00:00.000Z',
            'remindCooldownUntil': '2026-12-22T14:00:00.000Z',
          },
        },
      );
      final receipts = await api.getSystemNoticeReceipts(id: 5);
      expect(receipts.eligibleCount, 2);
      expect(receipts.readRate, 50.0);
      expect(receipts.readers.single.name, '客服甲');
      expect(receipts.unread.single.name, '客服乙');
      final reminded = await api.remindSystemNoticeUnread(id: 5);
      expect(reminded.remindedCount, 1);
      expect(reminded.remindCount, 1);
    });
  });

  group('知识库分语言 API', () {
    test('listKnowledge locale 筛选与条目 locale 解析', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(
        calls,
        responses: {
          'listKnowledge': {
            'items': [
              {
                'id': 3,
                'question': 'Shipping?',
                'answer': '3 days',
                'category': '物流',
                'enabled': true,
                'hits': 2,
                'isDemo': false,
                'locale': 'en',
                'visibility': 'public',
                'expiresAt': null,
                'expired': false,
              },
            ],
          },
        },
      );
      final items = await api.listKnowledge(locale: 'en');
      expect(calls.single.args['locale'], 'en');
      expect(items.single.locale, 'en');
    });

    test('saveKnowledge 带 locale，空串=通用', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(
        calls,
        responses: {
          'saveKnowledge': {'id': 3},
        },
      );
      await api.saveKnowledge(id: 3, question: '运费', answer: '包邮', locale: '');
      expect(calls.single.args['locale'], '');
    });
  });

  group('售后单作废 API', () {
    test('cancelAfterSale 参数与作废留痕解析', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(
        calls,
        responses: {
          'cancelAfterSale': {
            'afterSale': {
              'id': 8,
              'transactionId': 4,
              'type': 'refund',
              'amountCents': 8000,
              'reason': '金额填错',
              'status': 'cancelled',
              'operator': '客服甲',
              'voucherNo': '',
              'providerRef': '',
              'failureReason': '',
              'cancelledBy': '管理员',
              'cancelReason': '金额填错重建',
              'cancelledAt': '2026-12-22T10:00:00.000Z',
              'createdAt': '2026-12-22T09:00:00.000Z',
              'updatedAt': '2026-12-22T10:00:00.000Z',
            },
            'message': '售后单已作废，额度已释放',
          },
        },
      );
      final result = await api.cancelAfterSale(
        afterSaleId: 8,
        reason: '金额填错重建',
      );
      expect(calls.single.action, 'cancelAfterSale');
      expect(calls.single.args['afterSaleId'], 8);
      expect(calls.single.args['reason'], '金额填错重建');
      expect(result.afterSale.status, 'cancelled');
      expect(result.afterSale.cancelledBy, '管理员');
      expect(result.afterSale.cancelReason, '金额填错重建');
      expect(result.message, contains('额度已释放'));
    });
  });

  group('系统通知面板渲染', () {
    testWidgets('管理员展开回执看到已读/未读名单与催读入口', (tester) async {
      final calls = <CapturedCall>[];
      final api = makeApi(
        calls,
        responses: {
          'listSystemNotices': {
            'items': [
              {
                'id': 5,
                'kind': 'manual',
                'severity': 'warn',
                'title': '退款口径变更',
                'body': '请按新口径执行',
                'audience': 'all',
                'createdBy': '管理员',
                'isRead': true,
                'createdAt': '2026-12-22T08:00:00.000Z',
                'expiresAt': null,
              },
            ],
            'unreadCount': 0,
            'total': 1,
            'truncated': false,
            'limit': 100,
          },
          'getSystemNoticeReceipts': {
            'id': 5,
            'title': '退款口径变更',
            'audience': 'all',
            'createdBy': '管理员',
            'createdAt': '2026-12-22T08:00:00.000Z',
            'expiresAt': null,
            'isActive': true,
            'eligibleCount': 2,
            'readCount': 1,
            'unreadCount': 1,
            'readRate': 50.0,
            'readers': [
              {
                'name': '客服甲',
                'role': 'agent',
                'readAt': '2026-12-22T09:00:00.000Z',
              },
            ],
            'unread': [
              {'name': '客服乙', 'role': 'agent'},
            ],
            'remindCount': 0,
            'lastRemindedAt': null,
            'remindCooldownUntil': null,
          },
        },
      );
      await tester.pumpWidget(
        MaterialApp(
          theme: appTheme(),
          home: Scaffold(body: SystemNoticesPanel(api: api, isAdmin: true)),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('退款口径变更'), findsOneWidget);
      expect(find.text('发布通知'), findsOneWidget);
      await tester.tap(find.text('已读回执'));
      await tester.pumpAndSettle();
      expect(find.textContaining('应读 2 人'), findsOneWidget);
      expect(find.textContaining('客服甲'), findsOneWidget);
      expect(find.textContaining('客服乙'), findsOneWidget);
      expect(find.text('催读未读成员'), findsOneWidget);
    });

    testWidgets('普通客服看不到发布与回执入口', (tester) async {
      final calls = <CapturedCall>[];
      final api = makeApi(
        calls,
        responses: {
          'listSystemNotices': {
            'items': [
              {
                'id': 5,
                'kind': 'manual',
                'severity': 'info',
                'title': '停业安排',
                'body': '',
                'audience': 'all',
                'createdBy': '管理员',
                'isRead': false,
                'createdAt': '2026-12-22T08:00:00.000Z',
                'expiresAt': null,
              },
            ],
            'unreadCount': 1,
            'total': 1,
            'truncated': false,
            'limit': 100,
          },
        },
      );
      await tester.pumpWidget(
        MaterialApp(
          theme: appTheme(),
          home: Scaffold(body: SystemNoticesPanel(api: api, isAdmin: false)),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('停业安排'), findsOneWidget);
      expect(find.text('发布通知'), findsNothing);
      expect(find.text('已读回执'), findsNothing);
      expect(find.text('标记已读'), findsOneWidget);
    });
  });
}
