/// 报表与客户组测试（客户端 v0.19.0）：绩效报表、客户组织、
/// 数据擦除、跟进提醒、预约回访接口封装与参数、模型解析、
/// 绩效弹窗与擦除拦截界面。用 MockClient，不联网。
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
import 'package:juzhong_kefu/ui/reports_customers.dart';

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
  group('报表与客户接口', () {
    test('绩效报表无样本 null 不变 0、导出同范围', () async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'agentPerformanceReport': {
            'range': '30d',
            'scope': 'own',
            'rows': [
              {
                'name': '小王',
                'isUnassigned': false,
                'isCurrentAgent': true,
                'conversations': 3,
                'closed': 2,
                'closedRate': 66.7,
                'active': 1,
                'pending': 0,
                'messages': 20,
                'avgFirstResponseSeconds': null,
                'firstResponseCount': 0,
                'satisfactionAvg': null,
                'satisfactionCount': 0,
                'tickets': 1,
                'ticketsOpen': 1,
                'ticketsResolved': 0,
                'slaResolveRate': null,
                'slaResolvedCount': 0,
              },
            ],
          },
          'exportAgentPerformanceCsv': {
            'csv': '客服',
            'filename': 'perf.csv',
            'count': 1,
          },
        },
      );
      final report = await api.agentPerformanceReport(range: '30d');
      expect(report.scope, 'own');
      expect(report.rows.single.avgFirstResponseSeconds, isNull);
      expect(report.rows.single.satisfactionAvg, isNull);
      expect(calls.last.args['range'], '30d');
      final csv = await api.exportAgentPerformanceCsv(range: '30d');
      expect(csv.count, 1);
      expect(calls.last.action, 'exportAgentPerformanceCsv');
    });

    test('组织清单/保存回填备注/删除/归属参数', () async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'listCustomerOrganizations': {
            'items': [
              {
                'id': 7,
                'name': '甲公司',
                'note': '重点客户',
                'memberCount': 2,
                'conversationCount': 5,
                'openCount': 1,
                'unread': 3,
                'avgSatisfaction': null,
                'satisfactionCount': 0,
              },
            ],
            'total': 1,
            'truncated': false,
            'unassignedCount': 4,
            'customerTotal': 6,
          },
          'saveCustomerOrganization': {
            'id': 7,
            'name': '甲公司',
            'note': '重点客户',
          },
          'deleteCustomerOrganization': {'ok': true, 'removedMembers': 2},
          'assignCustomerOrganization': {
            'ok': true,
            'changed': true,
            'organization': {'id': 7, 'name': '甲公司'},
          },
        },
      );
      final list = await api.listCustomerOrganizations(search: '甲');
      expect(list.items.single.avgSatisfaction, isNull);
      expect(list.unassignedCount, 4);
      await api.saveCustomerOrganization(id: 7, name: '甲公司', note: '重点客户');
      expect(calls.last.args['note'], '重点客户');
      final deleted = await api.deleteCustomerOrganization(id: 7);
      expect(deleted.removedMembers, 2);
      final assigned = await api.assignCustomerOrganization(
        customerKey: 'name:张三',
        organizationId: 7,
      );
      expect(assigned.organizationName, '甲公司');
      expect(calls.last.args['organizationId'], 7);
    });

    test('擦除预览拦截项与执行确认姓名参数', () async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'previewCustomerErasure': {
            'ok': true,
            'name': '张三',
            'conversations': 2,
            'messages': 10,
            'tickets': 1,
            'blockers': ['有未结清转账'],
            'financeRetained': 1,
            'blocklistRetained': 0,
          },
          'eraseCustomerData': {
            'ok': true,
            'name': '张三',
            'conversations': 2,
            'messages': 10,
            'tickets': 1,
            'blockers': <String>[],
            'financeRetained': 1,
            'blocklistRetained': 0,
          },
        },
      );
      final preview = await api.previewCustomerErasure(
        customerKey: 'name:张三',
      );
      expect(preview.blockers, ['有未结清转账']);
      expect(preview.counts['conversations'], 2);
      final erased = await api.eraseCustomerData(
        customerKey: 'name:张三',
        confirmName: '张三',
      );
      expect(erased.blockers, isEmpty);
      expect(calls.last.args['confirmName'], '张三');
    });

    test('提醒设置/完成按 id/取消按会话、回访取消不带访客令牌', () async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'setConversationReminder': {
            'ok': true,
            'reminder': {
              'id': 9,
              'conversationId': 42,
              'note': '回访报价',
              'remindAt': '2026-12-24T01:00:00.000Z',
              'due': false,
            },
          },
          'listMyReminders': {
            'total': 1,
            'dueCount': 0,
            'truncated': false,
            'items': [
              {
                'id': 9,
                'conversationId': 42,
                'visitorName': '张三',
                'conversationStatus': 'closed',
                'note': '回访报价',
                'remindAt': '2026-12-24T01:00:00.000Z',
                'due': false,
              },
            ],
          },
          'cancelCallbackRequest': {
            'ok': true,
            'callback': {
              'id': 5,
              'conversationId': 42,
              'visitorName': '张三',
              'contact': '138***01',
              'topic': '报价',
              'preferredAt': '2026-12-24T01:00:00.000Z',
              'status': 'cancelled',
              'claimedBy': '',
              'outcome': '客服小王取消',
              'overdue': false,
            },
          },
        },
      );
      final reminder = await api.setConversationReminder(
        conversationId: 42,
        remindAt: '2026-12-24T01:00:00.000Z',
        note: '回访报价',
      );
      expect(reminder.id, 9);
      final mine = await api.listMyReminders();
      expect(mine.items.single.visitorName, '张三');
      await api.completeConversationReminder(id: 9);
      expect(calls.last.args['id'], 9);
      await api.cancelConversationReminder(conversationId: 42);
      expect(calls.last.args['conversationId'], 42);
      final cancelled = await api.cancelCallbackRequest(
        conversationId: 42,
        id: 5,
      );
      expect(cancelled.status, 'cancelled');
      expect(calls.last.args.containsKey('visitorToken'), isFalse);
    });

    test('质检报表按技能组解析', () {
      final report = QualityReport.fromJson({
        'overall': {'total': 2, 'distribution': {'5': 1, '1': 1}},
        'byAgent': [
          {'name': '小王', 'total': 2},
        ],
        'byGroup': [
          {'name': '售后组', 'total': 2, 'avgScore': null},
        ],
      });
      expect(report.byGroup.single.name, '售后组');
      expect(report.byGroup.single.avgScore, isNull);
      expect(report.overall.distribution['5'], 1);
    });
  });

  group('报表与客户界面', () {
    testWidgets('绩效弹窗显示无样本与范围口径', (tester) async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'agentPerformanceReport': {
            'range': '7d',
            'scope': 'own',
            'rows': [
              {
                'name': '小王',
                'isCurrentAgent': true,
                'conversations': 0,
                'closed': 0,
                'closedRate': null,
                'active': 0,
                'pending': 0,
                'messages': 0,
                'avgFirstResponseSeconds': null,
                'firstResponseCount': 0,
                'satisfactionAvg': null,
                'satisfactionCount': 0,
                'tickets': 0,
                'ticketsOpen': 0,
                'ticketsResolved': 0,
                'slaResolveRate': null,
                'slaResolvedCount': 0,
              },
            ],
          },
        },
      );
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: Builder(
              builder: (context) => ElevatedButton(
                onPressed: () => showPerformanceDialog(context, api),
                child: const Text('打开'),
              ),
            ),
          ),
        ),
      );
      await tester.tap(find.text('打开'));
      await tester.pumpAndSettle();
      expect(find.textContaining('只看你自己一行'), findsOneWidget);
      expect(find.textContaining('暂无样本'), findsWidgets);
    });

    testWidgets('擦除预览有拦截时擦除按钮禁用', (tester) async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'previewCustomerErasure': {
            'ok': true,
            'name': '张三',
            'conversations': 1,
            'messages': 3,
            'blockers': ['该客户有会话被数据保全锁定'],
            'financeRetained': 0,
            'blocklistRetained': 0,
          },
        },
      );
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: Builder(
              builder: (context) => ElevatedButton(
                onPressed: () => showEraseCustomerDialog(
                  context,
                  api,
                  customerKey: 'name:张三',
                ),
                child: const Text('打开'),
              ),
            ),
          ),
        ),
      );
      await tester.tap(find.text('打开'));
      await tester.pumpAndSettle();
      expect(find.textContaining('暂不能擦除'), findsOneWidget);
      final button = tester.widget<ElevatedButton>(
        find.widgetWithText(ElevatedButton, '擦除客户数据'),
      );
      expect(button.onPressed, isNull);
    });
  });
}
