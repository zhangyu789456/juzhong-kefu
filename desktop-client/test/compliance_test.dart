/// 管理/合规台账组测试（客户端 v0.13.0）：访客隐私同意
/// 台账（v4.8.7）、开放 API 调用审计台账（v4.8.8）、
/// 数据保全锁定（v4.8.9）、访客个人数据副本导出台账
/// （v4.9.0）、事件通知投递失败重试（v4.9.8）。
///
/// 断言 action 名与参数、模型解析与缺失默认值、会话/设置
/// 下发字段，并以假服务端渲染合规页签（管理员/普通客服）。
/// 用 MockClient 模拟服务端，不联网。访客侧写入口
/// （exportMyData）不在客户端封装，测试明示无此方法调用。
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
import 'package:juzhong_kefu/ui/compliance_tabs.dart';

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
  group('合规模型解析', () {
    test('同意台账/保全/副本/审计/投递字段与标签', () {
      final consent = VisitorConsent.fromJson({
        'id': 1,
        'conversationId': 9,
        'visitorName': '小王',
        'contact': '138****0000',
        'policyVersion': '2026-12',
        'policyText': '说明',
        'policyUrl': 'https://example.com/privacy',
        'locale': 'zh-CN',
        'channel': '官网',
        'source': 'invite_accept',
        'createdAt': '2026-12-22T01:00:00.000Z',
      });
      expect(consent.sourceLabel, '接受主动邀请');
      expect(consent.contact, '138****0000');

      final usage = ApiKeyUsageResult.fromJson({
        'total': 3,
        'limit': 100,
        'offset': 0,
        'truncated': false,
        'summary': {'total': 5, 'success': 2, 'denied': 2, 'last24h': 4},
        'items': [
          {
            'id': 7,
            'apiKeyId': null,
            'keyName': '',
            'keyPrefix': '',
            'endpoint': '/open-api/v1/tickets',
            'scope': '',
            'statusCode': 401,
            'outcome': 'invalid_key',
            'outcomeLabel': '无效密钥',
            'itemCount': null,
            'ip': '1.2.3.4',
            'userAgent': 'crm/1.0',
            'createdAt': '2026-12-22T01:00:00.000Z',
          },
          {
            'id': 8,
            'apiKeyId': 2,
            'keyName': 'CRM 同步',
            'keyPrefix': 'jzkf_abcd',
            'endpoint': '/open-api/v1/tickets',
            'scope': 'tickets:read',
            'statusCode': 200,
            'outcome': 'success',
            'outcomeLabel': '成功下发',
            'itemCount': 12,
            'ip': '1.2.3.4',
            'userAgent': '',
            'createdAt': '2026-12-22T01:01:00.000Z',
          },
        ],
      });
      expect(usage.summaryDenied, 2);
      expect(usage.items.first.isDenied, isTrue);
      expect(usage.items.first.itemCount, isNull);
      expect(usage.items.last.isDenied, isFalse);
      expect(usage.items.last.itemCount, 12);

      final hold = LegalHoldItem.fromJson({
        'id': 1,
        'conversationId': 9,
        'visitorName': '小王',
        'contact': '',
        'channel': '',
        'conversationStatus': 'closed',
        'assignee': '',
        'status': 'active',
        'reason': '退款纠纷举证',
        'heldBy': '管理员',
        'heldAt': '2026-12-22T01:00:00.000Z',
        'releasedBy': '',
        'releasedAt': null,
        'releaseReason': '',
      });
      expect(hold.isActive, isTrue);
      expect(hold.releasedAt, isNull);

      final delivery = EventWebhookDelivery.fromJson({
        'id': 3,
        'webhookId': 1,
        'event': 'ticket_created',
        'ok': false,
        'httpStatus': 500,
        'message': '机器人限流',
        'attempts': 2,
        'status': 'pending_retry',
        'nextRetryAt': '2026-12-22T01:05:00.000Z',
        'lastAttemptAt': '2026-12-22T01:00:00.000Z',
        'refType': 'ticket',
        'refId': 42,
        'createdAt': '2026-12-22T01:00:00.000Z',
      });
      expect(delivery.canRetry, isTrue);
      expect(delivery.statusLabel, '待自动重试');
      expect(delivery.eventLabel, '新工单');

      final delivered = EventWebhookDelivery.fromJson({
        'id': 4,
        'status': 'delivered',
        'ok': true,
      });
      expect(delivered.canRetry, isFalse);
    });

    test('会话下发字段与缺失默认值（老服务端不冒充）', () {
      final conv = Conversation.fromJson({
        'id': 9,
        'privacyConsent': {
          'version': '2026-12',
          'agreedAt': '2026-12-22T01:00:00.000Z',
          'source': 'visitor_start',
        },
        'legalHold': {
          'heldAt': '2026-12-22T02:00:00.000Z',
          'heldBy': '',
          'reason': '',
        },
        'dataExport': {'count': 2, 'lastAt': '2026-12-22T03:00:00.000Z'},
      });
      expect(conv.privacyConsent?.version, '2026-12');
      expect(conv.legalHold?.reason, '');
      expect(conv.dataExport?.count, 2);
      expect(conv.toJson()['legalHold'], isNotNull);

      final legacy = Conversation.fromJson({'id': 1});
      expect(legacy.privacyConsent, isNull);
      expect(legacy.legalHold, isNull);
      expect(legacy.dataExport, isNull);
    });

    test('设置隐私同意四字段整包往返', () {
      final settings = Settings.fromJson({
        'privacyConsentEnabled': true,
        'privacyConsentVersion': '2026-12',
        'privacyConsentText': '说明文本',
        'privacyConsentUrl': 'https://example.com/privacy',
      });
      expect(settings.privacyConsentEnabled, isTrue);
      final json = settings.toJson();
      expect(json['privacyConsentEnabled'], isTrue);
      expect(json['privacyConsentVersion'], '2026-12');
      expect(json['privacyConsentText'], '说明文本');
      expect(json['privacyConsentUrl'], 'https://example.com/privacy');

      final legacy = Settings.fromJson({});
      expect(legacy.privacyConsentEnabled, isFalse);
      expect(legacy.toJson()['privacyConsentVersion'], '');
    });
  });

  group('合规 action 封装', () {
    test('五组 action 名与参数逐项核对', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(
        calls,
        responses: {
          'listVisitorConsents': {
            'total': 0,
            'truncated': false,
            'limit': 100,
            'items': [],
          },
          'exportVisitorConsentsCsv': {
            'csv': 'a',
            'filename': 'c.csv',
            'count': 1,
            'truncated': false,
          },
          'listApiKeys': {
            'items': [],
            'total': 0,
            'activeTotal': 0,
            'limit': 20,
          },
          'createApiKey': {
            'ok': true,
            'apiKey': 'jzkf_testplaintextonlyonce',
            'key': {
              'id': 7,
              'name': 'CRM 同步',
              'keyPrefix': 'jzkf_testplain',
              'scopes': ['tickets:read', 'stats:read'],
              'status': 'active',
            },
          },
          'revokeApiKey': {
            'ok': true,
            'alreadyRevoked': false,
            'key': {'id': 7, 'name': 'CRM 同步', 'status': 'revoked'},
          },
          'listApiKeyUsage': {
            'total': 0,
            'limit': 100,
            'offset': 0,
            'truncated': false,
            'summary': {'total': 0, 'success': 0, 'denied': 0, 'last24h': 0},
            'items': [],
          },
          'exportApiKeyUsageCsv': {
            'csv': 'a',
            'filename': 'u.csv',
            'count': 0,
            'truncated': true,
          },
          'setLegalHold': {
            'ok': true,
            'conversationId': 9,
            'changed': true,
            'legalHold': {
              'heldAt': '2026-12-22T01:00:00.000Z',
              'heldBy': '管理员',
              'reason': '举证',
            },
          },
          'releaseLegalHold': {
            'ok': true,
            'conversationId': 9,
            'changed': true,
          },
          'listLegalHolds': {
            'total': 0,
            'truncated': false,
            'limit': 100,
            'activeCount': 0,
            'releasedCount': 0,
            'grandTotal': 0,
            'items': [],
          },
          'exportLegalHoldsCsv': {
            'csv': 'a',
            'filename': 'h.csv',
            'count': 0,
            'truncated': false,
          },
          'listVisitorDataExports': {
            'total': 0,
            'truncated': false,
            'limit': 100,
            'items': [],
          },
          'exportVisitorDataExportsCsv': {
            'csv': 'a',
            'filename': 'e.csv',
            'count': 0,
            'truncated': false,
          },
          'listEventWebhooks': {
            'items': [],
            'total': 0,
            'limit': 20,
            'retryPending': 1,
            'retryExhausted': 0,
            'deliveries': [],
          },
          'saveEventWebhook': {
            'ok': true,
            'item': {'id': 1, 'name': '售后群', 'platform': 'dingtalk'},
          },
          'deleteEventWebhook': {'ok': true, 'deletedDeliveries': 3},
          'testEventWebhook': {
            'ok': false,
            'httpStatus': 500,
            'message': '机器人限流',
            'item': {'id': 1},
          },
          'retryEventWebhookDelivery': {
            'ok': true,
            'httpStatus': 200,
            'message': '重试已送达，请到群里确认',
            'attempts': 3,
            'exhausted': false,
            'dropped': false,
            'nextRetryAt': null,
          },
          'discardEventWebhookRetry': {'ok': true},
        },
      );

      await api.listVisitorConsents(search: '小王');
      final consentCsv = await api.exportVisitorConsentsCsv(search: '小王');
      expect(consentCsv.count, 1);
      await api.listApiKeys();
      final createdKey = await api.createApiKey(
        name: 'CRM 同步',
        scopes: ['tickets:read', 'stats:read'],
        expiresInDays: 90,
      );
      expect(createdKey.apiKey, 'jzkf_testplaintextonlyonce');
      expect(createdKey.key.status, 'active');
      final revokedKey = await api.revokeApiKey(7);
      expect(revokedKey.alreadyRevoked, isFalse);
      expect(revokedKey.key.statusLabel, '已吊销');
      await api.listApiKeyUsage(apiKeyId: 2, outcome: 'denied', search: 'crm');
      final usageCsv = await api.exportApiKeyUsageCsv(outcome: 'denied');
      expect(usageCsv.truncated, isTrue);
      final held = await api.setLegalHold(conversationId: 9, reason: '举证');
      expect(held.changed, isTrue);
      expect(held.legalHold.heldBy, '管理员');
      expect(
        await api.releaseLegalHold(conversationId: 9, releaseReason: '已结案'),
        isTrue,
      );
      await api.listLegalHolds(status: 'all', search: '9');
      await api.exportLegalHoldsCsv(status: 'released');
      await api.listVisitorDataExports(search: '小王');
      await api.exportVisitorDataExportsCsv();
      final webhooks = await api.listEventWebhooks();
      expect(webhooks.retryPending, 1);
      final channel = await api.saveEventWebhook(
        name: '售后群',
        platform: 'dingtalk',
        url: 'https://oapi.dingtalk.com/robot/send?access_token=x',
        events: ['ticket_created'],
      );
      expect(channel.name, '售后群');
      expect(await api.deleteEventWebhook(id: 1), 3);
      final test = await api.testEventWebhook(id: 1);
      expect(test.ok, isFalse);
      final retry = await api.retryEventWebhookDelivery(id: 3);
      expect(retry.ok, isTrue);
      expect(retry.attempts, 3);
      expect(await api.discardEventWebhookRetry(id: 3), isTrue);

      expect(calls.map((c) => c.action).toList(), [
        'listVisitorConsents',
        'exportVisitorConsentsCsv',
        'listApiKeys',
        'createApiKey',
        'revokeApiKey',
        'listApiKeyUsage',
        'exportApiKeyUsageCsv',
        'setLegalHold',
        'releaseLegalHold',
        'listLegalHolds',
        'exportLegalHoldsCsv',
        'listVisitorDataExports',
        'exportVisitorDataExportsCsv',
        'listEventWebhooks',
        'saveEventWebhook',
        'deleteEventWebhook',
        'testEventWebhook',
        'retryEventWebhookDelivery',
        'discardEventWebhookRetry',
      ]);
      // 访客侧写入口不封装：全程没有 exportMyData 调用。
      expect(calls.any((c) => c.action == 'exportMyData'), isFalse);
      final createCall = calls.firstWhere((c) => c.action == 'createApiKey');
      expect(createCall.args['name'], 'CRM 同步');
      expect(createCall.args['scopes'], ['tickets:read', 'stats:read']);
      expect(createCall.args['expiresInDays'], 90);
      final usageCall = calls.firstWhere((c) => c.action == 'listApiKeyUsage');
      expect(usageCall.args['apiKeyId'], 2);
      expect(usageCall.args['outcome'], 'denied');
      final saveCall = calls.firstWhere((c) => c.action == 'saveEventWebhook');
      expect(saveCall.args['events'], ['ticket_created']);
      expect(saveCall.args.containsKey('id'), isFalse);
    });
  });

  group('合规页签渲染', () {
    Widget wrap(Widget child) => MaterialApp(
      theme: appTheme(),
      home: Scaffold(
        body: Padding(padding: const EdgeInsets.all(16), child: child),
      ),
    );

    testWidgets('管理员见保全台账与解除入口', (tester) async {
      final calls = <CapturedCall>[];
      final api = makeApi(
        calls,
        responses: {
          'listLegalHolds': {
            'total': 1,
            'truncated': false,
            'limit': 100,
            'activeCount': 1,
            'releasedCount': 0,
            'grandTotal': 1,
            'items': [
              {
                'id': 1,
                'conversationId': 9,
                'visitorName': '小王',
                'contact': '138****0000',
                'channel': '官网',
                'conversationStatus': 'closed',
                'assignee': '',
                'status': 'active',
                'reason': '退款纠纷举证',
                'heldBy': '管理员',
                'heldAt': '2026-12-22T01:00:00.000Z',
                'releasedBy': '',
                'releasedAt': null,
                'releaseReason': '',
              },
            ],
          },
        },
      );
      await tester.pumpWidget(wrap(LegalHoldsTab(api: api, isAdmin: true)));
      await tester.pumpAndSettle();
      expect(find.textContaining('退款纠纷举证'), findsOneWidget);
      expect(find.text('解除保全'), findsOneWidget);
      expect(calls.single.action, 'listLegalHolds');
    });

    testWidgets('普通客服只见说明且不发请求', (tester) async {
      final calls = <CapturedCall>[];
      final api = makeApi(calls);
      await tester.pumpWidget(wrap(EventWebhooksTab(api: api, isAdmin: false)));
      await tester.pumpAndSettle();
      expect(find.textContaining('仅管理员可查看'), findsOneWidget);
      expect(calls, isEmpty);
    });

    testWidgets('事件通知投递待重试可立即重试', (tester) async {
      final calls = <CapturedCall>[];
      final api = makeApi(
        calls,
        responses: {
          'listEventWebhooks': {
            'items': [
              {
                'id': 1,
                'name': '售后群',
                'platform': 'dingtalk',
                'urlMasked': 'https://oapi.dingtalk.com/…',
                'hasSecret': true,
                'events': ['ticket_created'],
                'enabled': true,
                'createdBy': '管理员',
                'lastOk': false,
                'lastHttpStatus': 500,
                'lastMessage': '机器人限流',
                'lastSentAt': '2026-12-22T01:00:00.000Z',
                'createdAt': '2026-12-22T00:00:00.000Z',
                'updatedAt': '2026-12-22T00:00:00.000Z',
              },
            ],
            'total': 1,
            'limit': 20,
            'retryPending': 1,
            'retryExhausted': 0,
            'deliveries': [
              {
                'id': 3,
                'webhookId': 1,
                'event': 'ticket_created',
                'ok': false,
                'httpStatus': 500,
                'message': '机器人限流',
                'attempts': 2,
                'status': 'pending_retry',
                'nextRetryAt': '2026-12-22T01:05:00.000Z',
                'lastAttemptAt': '2026-12-22T01:00:00.000Z',
                'refType': 'ticket',
                'refId': 42,
                'createdAt': '2026-12-22T01:00:00.000Z',
              },
            ],
          },
        },
      );
      await tester.pumpWidget(wrap(EventWebhooksTab(api: api, isAdmin: true)));
      await tester.pumpAndSettle();
      expect(find.text('售后群'), findsOneWidget);
      expect(find.text('立即重试'), findsOneWidget);
      expect(find.text('放弃重试'), findsOneWidget);
    });
  });
}
