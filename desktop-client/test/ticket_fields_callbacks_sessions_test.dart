/// 工单自定义字段 / 未接来电回拨 / 登录会话管理 /
/// 待接手转接撤回测试（客户端 v0.11.0）。
///
/// 断言发出的 action 名与参数正确、模型解析与缺失默认值、
/// 工单搜索认字段名与值，并以假服务端渲染字段管理、
/// 未接来电清单两个对话框（管理员与普通客服权限差异）。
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
import 'package:juzhong_kefu/models/models.dart';
import 'package:juzhong_kefu/state/tickets_state.dart';
import 'package:juzhong_kefu/theme/app_theme.dart';
import 'package:juzhong_kefu/ui/ticket_fields_callbacks.dart';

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

const _fieldDefsResponse = {
  'items': [
    {
      'id': 1,
      'name': '订单号',
      'type': 'text',
      'options': <String>[],
      'required': true,
      'enabled': true,
      'sortOrder': 0,
      'valueCount': 3,
    },
    {
      'id': 2,
      'name': '保修状态',
      'type': 'select',
      'options': ['保修内', '保修外'],
      'required': false,
      'enabled': false,
      'sortOrder': 1,
      'valueCount': 1,
    },
  ],
};

const _missedResponse = {
  'items': [
    {
      'id': 7,
      'callId': 70,
      'lastCallId': 71,
      'conversationId': 42,
      'callType': 'video',
      'reason': 'expired',
      'status': 'pending',
      'repeatCount': 2,
      'assigneeName': '客服小王',
      'handledBy': '',
      'handledAt': null,
      'note': '',
      'visitorName': '访客甲',
      'contact': '138****0001',
      'conversationStatus': 'waiting',
      'conversationAssignee': '',
      'overdue': true,
      'waitingMinutes': 95,
      'createdAt': '2026-12-22T08:00:00.000Z',
      'updatedAt': '2026-12-22T08:30:00.000Z',
    },
  ],
  'total': 1,
  'truncated': false,
  'limit': 100,
  'counts': {'pending': 1, 'overdue': 1, 'done': 2, 'dismissed': 1, 'mine': 1},
};

void main() {
  group('工单自定义字段 API', () {
    test('listTicketFieldDefs 解析定义与已填计数', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(
        calls,
        responses: {'listTicketFieldDefs': _fieldDefsResponse},
      );
      final defs = await api.listTicketFieldDefs();
      expect(calls.single.action, 'listTicketFieldDefs');
      expect(defs, hasLength(2));
      expect(defs.first.name, '订单号');
      expect(defs.first.required, isTrue);
      expect(defs.first.valueCount, 3);
      expect(defs.last.typeLabel, '单选');
      expect(defs.last.options, ['保修内', '保修外']);
      expect(defs.last.enabled, isFalse);
    });

    test('saveTicketFieldDef 参数齐全', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(
        calls,
        responses: {
          'saveTicketFieldDef': {'id': 9},
        },
      );
      final id = await api.saveTicketFieldDef(
        name: '故障类型',
        type: 'select',
        options: ['屏幕', '电池'],
        required: true,
      );
      expect(id, 9);
      expect(calls.single.args['name'], '故障类型');
      expect(calls.single.args['type'], 'select');
      expect(calls.single.args['options'], ['屏幕', '电池']);
      expect(calls.single.args['required'], isTrue);
      expect(calls.single.args.containsKey('id'), isFalse);
    });

    test('deleteTicketFieldDef 返回连带删除条数', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(
        calls,
        responses: {
          'deleteTicketFieldDef': {'ok': true, 'deletedValues': 4},
        },
      );
      expect(await api.deleteTicketFieldDef(id: 2), 4);
      expect(calls.single.args['id'], 2);
    });

    test('setTicketFieldValues 参数与返回解析', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(
        calls,
        responses: {
          'setTicketFieldValues': {
            'ok': true,
            'ticketId': 5,
            'fieldValues': [
              {
                'fieldId': 1,
                'name': '订单号',
                'type': 'text',
                'value': 'A1001',
              },
            ],
          },
        },
      );
      final values = await api.setTicketFieldValues(
        ticketId: 5,
        values: [(fieldId: 1, value: 'A1001'), (fieldId: 2, value: '')],
      );
      expect(values.single.value, 'A1001');
      expect(calls.single.args['ticketId'], 5);
      expect(calls.single.args['values'], [
        {'fieldId': 1, 'value': 'A1001'},
        {'fieldId': 2, 'value': ''},
      ]);
    });

    test('saveTicket 带 fieldValues，不带时不发该键', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(
        calls,
        responses: {
          'saveTicket': {'id': 6},
        },
      );
      await api.saveTicket(
        title: '售后',
        fieldValues: [(fieldId: 1, value: 'A1001')],
      );
      expect(calls.last.args['fieldValues'], [
        {'fieldId': 1, 'value': 'A1001'},
      ]);
      await api.saveTicket(title: '普通单');
      expect(calls.last.args.containsKey('fieldValues'), isFalse);
    });

    test('Ticket 解析 fieldValues 且搜索认字段名与值', () {
      final ticket = Ticket.fromJson({
        'id': 1,
        'title': '售后单',
        'fieldValues': [
          {'fieldId': 1, 'name': '订单号', 'type': 'text', 'value': 'A1001'},
        ],
      });
      expect(ticket.fieldValues.single.name, '订单号');
      final byValue = filterTickets(
        [ticket],
        TicketFilters(query: 'A1001'),
        '客服小王',
      );
      expect(byValue, hasLength(1));
      final byName = filterTickets(
        [ticket],
        TicketFilters(query: '订单号'),
        '客服小王',
      );
      expect(byName, hasLength(1));
      final noHit = filterTickets(
        [ticket],
        TicketFilters(query: '不存在'),
        '客服小王',
      );
      expect(noHit, isEmpty);
    });

    test('字段模型缺失字段走默认值不抛错', () {
      final def = TicketFieldDef.fromJson({'id': 3});
      expect(def.type, 'text');
      expect(def.enabled, isTrue);
      expect(def.options, isEmpty);
      final value = TicketFieldValue.fromJson({'fieldId': 3});
      expect(value.value, '');
    });
  });

  group('未接来电回拨 API', () {
    test('listMissedCallCallbacks 参数、计数与脱敏联系方式解析', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(
        calls,
        responses: {'listMissedCallCallbacks': _missedResponse},
      );
      final r = await api.listMissedCallCallbacks(
        status: 'pending',
        search: '访客甲',
      );
      expect(calls.single.args['status'], 'pending');
      expect(calls.single.args['search'], '访客甲');
      expect(r.pendingCount, 1);
      expect(r.overdueCount, 1);
      expect(r.mineCount, 1);
      final item = r.items.single;
      expect(item.callTypeLabel, '视频');
      expect(item.reasonLabel, '响铃超时');
      expect(item.statusLabel, '待回拨');
      expect(item.repeatCount, 2);
      expect(item.contact, '138****0001');
      expect(item.overdue, isTrue);
    });

    test('handleMissedCallCallback 参数与幂等标记', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(
        calls,
        responses: {
          'handleMissedCallCallback': {
            'ok': true,
            'id': 7,
            'status': 'done',
            'handledBy': '客服小王',
            'changed': false,
          },
        },
      );
      final r = await api.handleMissedCallCallback(
        id: 7,
        outcome: 'done',
        note: '已电话回访',
      );
      expect(calls.single.args['outcome'], 'done');
      expect(calls.single.args['note'], '已电话回访');
      expect(r.changed, isFalse);
      expect(r.handledBy, '客服小王');
    });
  });

  group('登录会话管理 API', () {
    test('listMySessions 解析当前设备标记', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(
        calls,
        responses: {
          'listMySessions': {
            'items': [
              {
                'id': 'abc123',
                'current': true,
                'ip': '203.0.113.8',
                'userAgent': 'Mozilla',
                'deviceLabel': 'Chrome · Windows',
                'createdAt': '2026-12-22T08:00:00.000Z',
                'lastSeenAt': '2026-12-22T09:00:00.000Z',
                'expiresAt': '2026-12-29T08:00:00.000Z',
              },
              {
                'id': 'def456',
                'current': false,
                'ip': '',
                'userAgent': '',
                'deviceLabel': '',
                'createdAt': '2026-12-21T08:00:00.000Z',
                'lastSeenAt': '2026-12-21T09:00:00.000Z',
                'expiresAt': '2026-12-28T08:00:00.000Z',
              },
            ],
            'total': 2,
          },
        },
      );
      final items = await api.listMySessions();
      expect(calls.single.action, 'listMySessions');
      expect(items.first.current, isTrue);
      expect(items.first.deviceLabel, 'Chrome · Windows');
      expect(items.last.current, isFalse);
    });

    test('revokeMySession / revokeOtherSessions 参数与文案', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(
        calls,
        responses: {
          'revokeMySession': {'ok': true, 'message': '已下线该会话'},
          'revokeOtherSessions': {
            'ok': true,
            'revoked': 2,
            'message': '已下线其他 2 个登录会话，当前设备保持登录',
          },
        },
      );
      expect(await api.revokeMySession(sessionId: 'def456'), '已下线该会话');
      expect(calls.last.args['sessionId'], 'def456');
      final r = await api.revokeOtherSessions();
      expect(r.revoked, 2);
      expect(r.message, contains('当前设备保持登录'));
    });
  });

  group('待接手转接撤回 API', () {
    test('cancelTransfer 参数与 fallback 解析', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(
        calls,
        responses: {
          'cancelTransfer': {
            'record': {
              'id': 11,
              'conversationId': 42,
              'fromAgent': '客服小王',
              'status': 'cancelled',
            },
            'changed': true,
            'fallback': 'waiting',
          },
        },
      );
      final r = await api.cancelTransfer(recordId: 11, reason: '转错人');
      expect(calls.single.action, 'cancelTransfer');
      expect(calls.single.args['recordId'], 11);
      expect(calls.single.args['reason'], '转错人');
      expect(r.record.status, 'cancelled');
      expect(r.changed, isTrue);
      expect(r.fallback, 'waiting');
    });
  });

  group('界面渲染', () {
    Future<void> pumpDialog(WidgetTester tester, Widget dialog) async {
      tester.view.physicalSize = const Size(1400, 1000);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await tester.pumpWidget(
        MaterialApp(
          theme: appTheme(),
          home: Scaffold(body: Center(child: dialog)),
        ),
      );
      await tester.pumpAndSettle();
    }

    testWidgets('字段管理：管理员可见新建/编辑，普通客服只读', (tester) async {
      final calls = <CapturedCall>[];
      final api = makeApi(
        calls,
        responses: {'listTicketFieldDefs': _fieldDefsResponse},
      );
      await pumpDialog(
        tester,
        TicketFieldDefsDialog(api: api, isAdmin: true),
      );
      expect(find.text('订单号'), findsOneWidget);
      expect(find.text('必填'), findsOneWidget);
      expect(find.text('已停用'), findsOneWidget);
      expect(find.text('新建字段'), findsOneWidget);

      await pumpDialog(
        tester,
        TicketFieldDefsDialog(api: api, isAdmin: false),
      );
      expect(find.text('新建字段'), findsNothing);
      expect(find.textContaining('字段定义由管理员维护'), findsOneWidget);
    });

    testWidgets('未接来电清单：逾期、脱敏联系方式与处理按钮', (tester) async {
      final calls = <CapturedCall>[];
      final api = makeApi(
        calls,
        responses: {'listMissedCallCallbacks': _missedResponse},
      );
      await pumpDialog(tester, MissedCallCallbacksDialog(api: api));
      expect(find.textContaining('待回拨 1'), findsOneWidget);
      expect(find.textContaining('视频来电响铃超时'), findsOneWidget);
      expect(find.textContaining('138****0001'), findsOneWidget);
      expect(find.text('逾期'), findsOneWidget);
      expect(find.widgetWithText(ElevatedButton, '已回拨'), findsOneWidget);
      expect(find.widgetWithText(OutlinedButton, '无需回拨'), findsOneWidget);
    });
  });
}
