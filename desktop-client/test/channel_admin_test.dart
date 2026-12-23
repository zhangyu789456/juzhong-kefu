/// 渠道状态与管理员杂项组测试（客户端 v0.22.0）：微信客服
/// 状态/测试、应用集成/推送测试、图片文字提取、MCP 测试、
/// 清理过期数据、移除授权、邮件转工单、确认收款、资金
/// 汇总/对账接口封装与模型，设置模型新字段往返，气泡 OCR
/// 展示与渠道区块/汇总页签界面。用 MockClient，不联网。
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
import 'package:juzhong_kefu/state/auth_state.dart';
import 'package:juzhong_kefu/theme/app_theme.dart';
import 'package:juzhong_kefu/ui/chat/message_bubble.dart';
import 'package:juzhong_kefu/ui/funds_summary_tab.dart';
import 'package:juzhong_kefu/ui/settings/group_channel_admin.dart';

class _Call {
  final String action;
  final Map<String, dynamic> args;
  const _Call(this.action, this.args);
}

MockClient _mock(
  List<_Call> calls,
  Map<String, Map<String, dynamic>> dataByAction,
) {
  return MockClient((request) async {
    final body = jsonDecode(request.body) as Map<String, dynamic>;
    final action = body['action'] as String;
    calls.add(_Call(action, Map<String, dynamic>.from(body['args'] as Map)));
    return http.Response(
      jsonEncode({'data': dataByAction[action] ?? {'ok': true}}),
      200,
      headers: {'content-type': 'application/json'},
    );
  });
}

JuzhongApi _makeApi(
  List<_Call> calls, {
  Map<String, Map<String, dynamic>> dataByAction = const {},
}) {
  return JuzhongApi(
    ApiClient(
      baseUrl: 'https://kefu.example.com',
      tokenStorage: InMemoryTokenStorage(),
      httpClient: _mock(calls, dataByAction),
    ),
  );
}

void main() {
  group('渠道状态与管理员杂项接口', () {
    test('微信客服状态与测试连接如实未配置', () async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'getWechatKfStatus': {
            'status': 'unconfigured',
            'configured': false,
            'missing': ['企业 ID', 'Secret'],
            'message': '微信客服未配置',
            'callbackPath': '/wechat-kf/callback',
          },
          'testWechatKfConnection': {
            'ok': false,
            'status': 'unconfigured',
            'message': '微信客服未配置，未发请求',
          },
        },
      );
      final s = await api.getWechatKfStatus();
      expect(s.statusLabel, '未配置');
      expect(s.missing, ['企业 ID', 'Secret']);
      expect(s.callbackPath, '/wechat-kf/callback');
      final r = await api.testWechatKfConnection();
      expect(r.ok, isFalse);
      expect(r.message, contains('未配置'));
      expect(calls.map((c) => c.action), [
        'getWechatKfStatus',
        'testWechatKfConnection',
      ]);
    });

    test('应用集成状态与推送回调测试', () async {
      final api = _makeApi(
        <_Call>[],
        dataByAction: {
          'getAppIntegrationStatus': {
            'push': {
              'status': 'not_configured',
              'configured': false,
              'message': '未填写回调地址',
            },
            'ocr': {
              'status': 'disabled',
              'configured': false,
              'message': '未启用',
            },
          },
          'testPushCallback': {
            'ok': false,
            'status': 'not_configured',
            'message': '未发送测试回调',
          },
        },
      );
      final s = await api.getAppIntegrationStatus();
      expect(s.push.statusLabel, '未配置');
      expect(s.ocr.statusLabel, '未启用');
      final r = await api.testPushCallback();
      expect(r.ok, isFalse);
    });

    test('图片文字提取参数与结果', () async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'extractImageText': {
            'status': 'not_configured',
            'ocrText': '',
            'message': '未配置 OCR Webhook 地址，未提取',
          },
        },
      );
      final r = await api.extractImageText(conversationId: 7, messageId: 42);
      expect(r.status, 'not_configured');
      expect(r.ocrText, isEmpty);
      expect(calls.single.args['conversationId'], 7);
      expect(calls.single.args['messageId'], 42);
    });

    test('MCP 测试传服务器配置并解析工具清单', () async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'testMcpServer': {
            'ok': true,
            'configured': true,
            'error': '',
            'tools': [
              {
                'name': 'query_order',
                'description': '查订单',
                'params': [
                  {'name': 'orderNo', 'type': 'string', 'description': ''},
                ],
              },
            ],
          },
        },
      );
      final r = await api.testMcpServer(
        server: const McpServerConfig(
          id: 'mcp_1',
          name: '订单 MCP',
          url: 'https://mcp.example.com/mcp',
        ),
      );
      expect(r.ok, isTrue);
      expect(r.tools.single.name, 'query_order');
      expect(r.tools.single.paramNames, ['orderNo']);
      final sent = calls.single.args['server'] as Map;
      expect(sent['url'], 'https://mcp.example.com/mcp');
    });

    test('清理过期数据与移除授权结果模型', () async {
      final api = _makeApi(
        <_Call>[],
        dataByAction: {
          'cleanupExpiredData': {
            'ok': true,
            'attachmentsRemoved': 3,
            'conversationsRemoved': 2,
            'conversationsSkipped': 1,
            'legalHoldSkipped': 1,
            'attachmentsLegalHoldSkipped': 0,
            'conversationRetentionDays': 30,
            'attachmentRetentionDays': 0,
          },
          'removeLicence': {
            'ok': true,
            'message': '授权码已移除',
            'licence': {'tierLabel': '试用版', 'seatLimit': 5},
          },
        },
      );
      final c = await api.cleanupExpiredData();
      expect(c.conversationsRemoved, 2);
      expect(c.legalHoldSkipped, 1);
      final r = await api.removeLicence();
      expect(r.ok, isTrue);
      expect(r.licence['tierLabel'], '试用版');
    });

    test('邮件转工单配置读写与生成密钥只回一次', () async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'getInboundEmailConfig': {
            'enabled': false,
            'hasSecret': false,
            'defaultOwner': '',
            'defaultPriority': '普通',
            'updatedBy': '',
            'updatedAt': '',
            'recent': [],
            'total': 0,
          },
          'saveInboundEmailConfig': {
            'ok': true,
            'generatedSecret': 'jzkf_in_testsecret',
            'config': {
              'enabled': true,
              'hasSecret': true,
              'defaultOwner': '',
              'defaultPriority': '高',
              'updatedBy': '管理员',
              'updatedAt': '2026-12-23T00:00:00.000Z',
              'recent': [
                {
                  'id': 1,
                  'ticketId': 9,
                  'fromAddr': 'a@example.com',
                  'fromName': '客户甲',
                  'subject': '退款咨询',
                  'status': 'created',
                  'createdAt': '2026-12-23T00:00:00.000Z',
                },
              ],
              'total': 1,
            },
          },
        },
      );
      final cfg = await api.getInboundEmailConfig();
      expect(cfg.hasSecret, isFalse);
      final r = await api.saveInboundEmailConfig(
        enabled: true,
        generateSecret: true,
        defaultPriority: '高',
      );
      expect(r.generatedSecret, 'jzkf_in_testsecret');
      expect(r.config.recent.single.ticketId, 9);
      expect(calls.last.args['generateSecret'], isTrue);
    });

    test('确认收款参数与资金汇总/对账模型', () async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'confirmChatTransferCollection': {
            'transfer': {
              'id': 5,
              'conversationId': 7,
              'kind': 'transfer',
              'status': 'pending',
              'amountCents': 10000,
            },
          },
          'getFundsSummary': {
            'transactions': [
              {'status': 'paid', 'count': 2, 'amountCents': 30000},
            ],
            'afterSales': [],
            'ledger': [
              {
                'refType': 'transfer',
                'direction': 'in',
                'status': 'completed',
                'count': 1,
                'amountCents': 10000,
              },
            ],
            'chatTransfers': [],
            'totals': {
              'transactionCount': 2,
              'transactionAmountCents': 30000,
              'afterSaleCompletedCents': 0,
              'ledgerInCompletedCents': 10000,
              'ledgerOutCompletedCents': 0,
              'chatTransferPaidCents': 0,
            },
          },
          'reconcileFunds': {
            'ok': true,
            'checkedAt': '2026-12-23T00:00:00.000Z',
            'issueCount': 1,
            'truncated': false,
            'counts': {
              'transactions': 2,
              'afterSales': 0,
              'ledger': 1,
              'chatTransfers': 1,
            },
            'issues': [
              {
                'kind': 'ledger_orphan',
                'severity': 'error',
                'message': '账本 #1 关联记录不存在',
                'refType': 'transfer',
                'refId': 1,
                'amountCents': 10000,
              },
            ],
            'note': '渠道账单对账需商户资质',
          },
        },
      );
      final t = await api.confirmChatTransferCollection(
        transferId: 5,
        collectionRef: 'WX20261223001',
      );
      expect(t.status, 'pending');
      expect(calls.first.args['collectionRef'], 'WX20261223001');
      final s = await api.getFundsSummary();
      expect(s.transactionCount, 2);
      expect(s.ledger.single.dim2, 'in');
      final r = await api.reconcileFunds();
      expect(r.issueCount, 1);
      expect(r.issues.single.severity, 'error');
      expect(r.note, contains('商户资质'));
    });

    test('设置模型新字段往返不丢、秘密输出空串', () {
      final s = Settings.fromJson({
        'wechatKfEnabled': true,
        'wechatKfCorpId': 'ww123',
        'hasWechatKfSecret': true,
        'wechatKfOpenKfid': 'kf1',
        'pushCallbackEnabled': true,
        'pushCallbackUrl': 'https://push.example.com/cb',
        'ocrEnabled': true,
        'ocrWebhookUrl': 'https://ocr.example.com/extract',
        'mcpServers': [
          {
            'id': 'mcp_1',
            'name': '订单 MCP',
            'url': 'https://mcp.example.com/mcp',
            'authType': 'bearer',
            'hasAuth': true,
            'enabled': true,
          },
        ],
        'conversationRetentionDays': 30,
        'attachmentRetentionDays': 90,
      });
      final j = s.toJson();
      expect(j['wechatKfEnabled'], isTrue);
      expect(j['wechatKfCorpId'], 'ww123');
      expect(j['wechatKfSecret'], '');
      expect(j['pushCallbackToken'], '');
      expect(j['ocrWebhookToken'], '');
      expect((j['mcpServers'] as List).single['name'], '订单 MCP');
      expect(j['conversationRetentionDays'], 30);
      expect(j['attachmentRetentionDays'], 90);
    });

    test('消息模型认 OCR 字段', () {
      final m = Message.fromJson({
        'id': 1,
        'conversationId': 7,
        'sender': 'visitor',
        'kind': 'image',
        'imageUrl': '/blobs/chat/a.png',
        'ocrText': '订单号 12345',
        'ocrStatus': 'done',
      });
      expect(m.ocrText, '订单号 12345');
      expect(m.toJson()['ocrStatus'], 'done');
    });
  });

  group('渠道与资金界面', () {
    testWidgets('访客图片气泡展示提取文字与未配置状态', (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          theme: appTheme(),
          home: Scaffold(
            body: Column(
              children: [
                MessageBubble(
                  message: const Message(
                    id: 1,
                    conversationId: 7,
                    sender: 'visitor',
                    kind: 'image',
                    imageUrl: '/blobs/chat/a.png',
                    ocrText: '订单号 12345',
                    ocrStatus: 'done',
                  ),
                  isMine: false,
                  avatarName: '访客甲',
                  displayImageUrl: 'https://kefu.example.com/blobs/a.png',
                ),
                MessageBubble(
                  message: const Message(
                    id: 2,
                    conversationId: 7,
                    sender: 'visitor',
                    kind: 'image',
                    imageUrl: '/blobs/chat/b.png',
                    ocrStatus: 'not_configured',
                  ),
                  isMine: false,
                  avatarName: '访客甲',
                  displayImageUrl: 'https://kefu.example.com/blobs/b.png',
                ),
              ],
            ),
          ),
        ),
      );
      await tester.pump();
      expect(find.text('图片文字：订单号 12345'), findsOneWidget);
      expect(find.text('图片文字提取未配置 OCR Webhook'), findsOneWidget);
    });

    testWidgets('资金汇总页签展示汇总与对账入口', (tester) async {
      tester.view.physicalSize = const Size(1100, 2200);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final api = _makeApi(
        <_Call>[],
        dataByAction: {
          'getFundsSummary': {
            'transactions': [
              {'status': 'paid', 'count': 2, 'amountCents': 30000},
            ],
            'afterSales': [],
            'ledger': [],
            'chatTransfers': [],
            'totals': {
              'transactionCount': 2,
              'transactionAmountCents': 30000,
              'afterSaleCompletedCents': 0,
              'ledgerInCompletedCents': 0,
              'ledgerOutCompletedCents': 0,
              'chatTransferPaidCents': 0,
            },
          },
        },
      );
      await tester.pumpWidget(
        MaterialApp(
          theme: appTheme(),
          home: Scaffold(body: FundsSummaryTab(api: api, isAdmin: true)),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('资金汇总'), findsOneWidget);
      expect(find.text('本地资金对账'), findsOneWidget);
      expect(find.text('开始对账'), findsOneWidget);
      expect(find.textContaining('¥300.00'), findsWidgets);
    });

    testWidgets('渠道区块展示未配置口径与高风险入口', (tester) async {
      tester.view.physicalSize = const Size(1100, 2600);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final calls = <_Call>[];
      final auth = AuthState.create(
        baseUrl: 'https://kefu.example.com',
        httpClient: _mock(calls, {
          'getInboundEmailConfig': {
            'enabled': false,
            'hasSecret': false,
            'defaultOwner': '',
            'defaultPriority': '普通',
            'updatedBy': '',
            'updatedAt': '',
            'recent': [],
            'total': 0,
          },
        }),
        persistentStorage: InMemoryTokenStorage(),
        memoryStorage: InMemoryTokenStorage(),
      );
      await tester.pumpWidget(
        MaterialApp(
          theme: appTheme(),
          home: Scaffold(
            body: SingleChildScrollView(
              child: ChannelAdminSections(
                auth: auth,
                draft: <String, dynamic>{},
                onChanged: () {},
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('微信客服渠道'), findsOneWidget);
      expect(find.text('应用集成（推送回调 / 图片文字提取）'), findsOneWidget);
      expect(find.text('远程 MCP 服务器（0/10）'), findsOneWidget);
      expect(find.text('邮件转工单'), findsOneWidget);
      expect(find.text('数据保留与清理'), findsOneWidget);
      expect(find.text('移除授权码'), findsOneWidget);
      expect(find.textContaining('如实标注'), findsWidgets);
    });
  });
}
