/// 工单进阶补齐测试（客户端 v0.17.0）：周期工单/等待客户/
/// 批量/附件/工时/合并/SLA 试算接口封装与参数、Ticket 新
/// 字段解析、详情进阶区块与周期/批量弹窗渲染。用 MockClient，
/// 不联网调真实服务器。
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
import 'package:juzhong_kefu/ui/ticket_advanced.dart';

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

Map<String, dynamic> _planJson() => {
  'id': 7,
  'title': '{月份} 巡检',
  'description': '每月巡检',
  'contact': '',
  'priority': '普通',
  'owner': '客服小王',
  'cadence': 'monthly',
  'intervalCount': 1,
  'cadenceText': '每月',
  'nextRunAt': '2027-01-01T01:00:00.000Z',
  'lastRunAt': null,
  'lastTicketId': null,
  'runCount': 2,
  'enabled': true,
  'createdBy': '管理员',
  'createdAt': '2026-12-22T02:00:00.000Z',
  'updatedAt': '2026-12-22T02:00:00.000Z',
};

void main() {
  group('工单进阶接口', () {
    test('周期工单 list/save/delete 动作名与参数', () async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'listRecurringTickets': {
            'proFeatures': false,
            'total': 1,
            'items': [_planJson()],
          },
          'saveRecurringTicket': {
            'id': 7,
            'generatedTicketId': 99,
            'nextRunAt': '2027-02-01T01:00:00.000Z',
          },
        },
      );
      final r = await api.listRecurringTickets();
      expect(r.proFeatures, isFalse);
      expect(r.items.single.cadenceText, '每月');
      expect(r.items.single.runCount, 2);
      final saved = await api.saveRecurringTicket(
        title: '{月份} 巡检',
        owner: '客服小王',
        nextRunAt: DateTime.utc(2026, 12, 1),
      );
      expect(saved.generatedTicketId, 99);
      expect(calls[1].action, 'saveRecurringTicket');
      expect(calls[1].args['cadence'], 'monthly');
      expect(calls[1].args['nextRunAt'], '2026-12-01T00:00:00.000Z');
      expect(await api.deleteRecurringTicket(id: 7), isTrue);
      expect(calls[2].args['id'], 7);
    });

    test('等待客户/批量/合并参数与结果解析', () async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'setTicketWaitingCustomer': {
            'ok': true,
            'waiting': true,
            'waitingCustomerSince': '2026-12-22T02:00:00.000Z',
            'slaPausedTotalMs': 60000,
            'slaResolveDueAt': '2026-12-25T02:00:00.000Z',
          },
          'batchUpdateTickets': {
            'ok': false,
            'succeeded': [1, 2],
            'failed': [
              {'id': 3, 'reason': '演示工单不能批量操作'},
            ],
          },
          'mergeTickets': {
            'ok': true,
            'sourceId': 3,
            'targetId': 5,
            'movedEvents': 4,
            'movedChildren': 1,
            'movedAttachments': 2,
            'movedTimeLogs': 1,
            'movedWatchers': 1,
            'movedFieldValues': 0,
            'movedAppointments': 0,
            'movedApprovals': 0,
            'movedDependencies': 0,
            'owner': '客服小王',
            'message': '已合并',
          },
        },
      );
      final w = await api.setTicketWaitingCustomer(id: 5, waiting: true);
      expect(w.waiting, isTrue);
      expect(w.slaPausedTotalMs, 60000);
      final b = await api.batchUpdateTickets(
        ids: [1, 2, 3],
        action: 'assign',
        toAgent: '客服小王',
      );
      expect(b.succeeded, [1, 2]);
      expect(b.failed.single.reason, contains('演示'));
      expect(calls[1].args['ids'], [1, 2, 3]);
      final m = await api.mergeTickets(sourceId: 3, targetId: 5);
      expect(m.movedAttachments, 2);
      expect(m.owner, '客服小王');
    });

    test('附件与工时增删查参数', () async {
      final calls = <_Call>[];
      final att = {
        'id': 31,
        'ticketId': 5,
        'fileName': '发票.pdf',
        'fileSize': 2048,
        'uploadedBy': '客服小王',
        'createdAt': '2026-12-22T02:00:00.000Z',
        'fileUrl': '/blobs/ticket-files/5/x.pdf?sig=1',
      };
      final log = {
        'id': 41,
        'ticketId': 5,
        'agentName': '客服小王',
        'minutes': 30,
        'note': '电话回访',
        'workedAt': '2026-12-22T02:00:00.000Z',
        'createdAt': '2026-12-22T02:05:00.000Z',
      };
      final api = _makeApi(
        calls,
        dataByAction: {
          'uploadTicketAttachment': {
            'ok': true,
            'attachment': att,
            'total': 1,
            'limit': 20,
          },
          'listTicketAttachments': {
            'total': 1,
            'limit': 20,
            'items': [att],
          },
          'deleteTicketAttachment': {
            'ok': true,
            'deleted': false,
            'ticketId': 0,
          },
          'addTicketTimeLog': {
            'ok': true,
            'log': log,
            'totalMinutes': 30,
            'total': 1,
            'limit': 500,
          },
          'listTicketTimeLogs': {
            'total': 1,
            'totalMinutes': 30,
            'limit': 500,
            'items': [log],
          },
          'deleteTicketTimeLog': {'ok': true, 'deleted': true, 'ticketId': 5},
        },
      );
      final up = await api.uploadTicketAttachment(
        ticketId: 5,
        fileName: '发票.pdf',
        dataBase64: 'JVBERi0=',
      );
      expect(up.attachment.fileName, '发票.pdf');
      expect(up.limit, 20);
      final list = await api.listTicketAttachments(ticketId: 5);
      expect(list.items.single.fileSize, 2048);
      expect(await api.deleteTicketAttachment(id: 31), isFalse);
      final added = await api.addTicketTimeLog(
        ticketId: 5,
        minutes: 30,
        note: '电话回访',
      );
      expect(added.totalMinutes, 30);
      expect(calls[3].args['workedAt'], '');
      final logs = await api.listTicketTimeLogs(ticketId: 5);
      expect(logs.items.single.minutes, 30);
      expect(await api.deleteTicketTimeLog(id: 41), isTrue);
    });

    test('SLA 试算解析', () async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'previewSlaDue': {
            'priority': '高',
            'from': '2026-12-22T02:00:00.000Z',
            'businessHoursOnly': true,
            'workHoursEnabled': true,
            'timezone': 'Asia/Shanghai',
            'firstResponseHours': 2,
            'resolveHours': 24,
            'slaFirstResponseDueAt': '2026-12-22T04:00:00.000Z',
            'slaResolveDueAt': '2026-12-25T02:00:00.000Z',
          },
        },
      );
      final r = await api.previewSlaDue(priority: '高');
      expect(r.businessHoursOnly, isTrue);
      expect(r.resolveHours, 24);
      expect(calls.single.args['from'], '');
    });

    test('Ticket 等待/合并/附件工时字段解析', () {
      final t = Ticket.fromJson({
        'id': 5,
        'title': '测试',
        'waitingCustomerSince': '2026-12-22T02:00:00.000Z',
        'slaPausedTotalMs': 120000,
        'mergedIntoId': 9,
        'mergedIntoTitle': '保留单',
        'attachmentCount': 3,
        'timeLogTotalMinutes': 45,
        'timeLogCount': 2,
      });
      expect(t.isWaitingCustomer, isTrue);
      expect(t.isMerged, isTrue);
      expect(t.attachmentCount, 3);
      expect(t.timeLogTotalMinutes, 45);
      expect(t.toJson()['mergedIntoId'], 9);
    });
  });

  group('工单进阶界面', () {
    testWidgets('详情区块渲染等待/附件/工时，他人名下禁用标记', (tester) async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'listTicketAttachments': {
            'total': 1,
            'limit': 20,
            'items': [
              {
                'id': 31,
                'ticketId': 5,
                'fileName': '发票.pdf',
                'fileSize': 2048,
                'uploadedBy': '客服小王',
                'createdAt': '2026-12-22T02:00:00.000Z',
                'fileUrl': '',
              },
            ],
          },
          'listTicketTimeLogs': {
            'total': 1,
            'totalMinutes': 30,
            'limit': 500,
            'items': [
              {
                'id': 41,
                'ticketId': 5,
                'agentName': '客服小王',
                'minutes': 30,
                'note': '电话回访',
                'workedAt': '2026-12-22T02:00:00.000Z',
                'createdAt': '2026-12-22T02:05:00.000Z',
              },
            ],
          },
        },
      );
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SingleChildScrollView(
              child: TicketAdvancedSections(
                api: api,
                ticket: const Ticket(id: 5, title: '测试工单', owner: '客服小王'),
                agentName: '客服小李',
                isAdmin: false,
                onChanged: () {},
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('等待客户回复'), findsWidgets);
      expect(find.textContaining('发票.pdf'), findsOneWidget);
      expect(find.textContaining('文件缺失不可下载'), findsOneWidget);
      expect(find.textContaining('30 分钟 · 电话回访'), findsOneWidget);
      final waitingBtn = tester.widget<OutlinedButton>(
        find.widgetWithText(OutlinedButton, '标记等待客户'),
      );
      expect(waitingBtn.onPressed, isNull);
    });

    testWidgets('周期弹窗标准版明示与普通客服无新建', (tester) async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'listRecurringTickets': {
            'proFeatures': false,
            'total': 1,
            'items': [_planJson()],
          },
        },
      );
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: RecurringTicketsDialog(
              api: api,
              isAdmin: false,
              onChanged: () {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.textContaining('不会自动生成工单'), findsOneWidget);
      expect(find.textContaining('巡检'), findsWidgets);
      expect(find.text('新建计划'), findsNothing);
    });

    testWidgets('批量弹窗勾选并展示逐条失败', (tester) async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'batchUpdateTickets': {
            'ok': false,
            'succeeded': [1],
            'failed': [
              {'id': 2, 'reason': '已被他人认领'},
            ],
          },
        },
      );
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: BatchTicketsDialog(
              api: api,
              tickets: const [
                Ticket(id: 1, title: '工单甲'),
                Ticket(id: 2, title: '工单乙', owner: '客服小王'),
              ],
              onChanged: () {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.textContaining('工单甲'));
      await tester.tap(find.textContaining('工单乙'));
      await tester.pump();
      await tester.enterText(find.byType(TextField), '客服小李');
      await tester.tap(find.text('执行批量处理'));
      await tester.pumpAndSettle();
      expect(find.textContaining('成功 1 张'), findsOneWidget);
      expect(find.textContaining('已被他人认领'), findsOneWidget);
    });
  });
}
