/// 工单协作补齐测试（客户端 v0.9.0）：工单模板 / 关注人 /
/// 上门预约 / 工单审批 / 工单依赖接口封装与参数、Ticket
/// 新字段解析、本地分诊筛选、详情协作区块渲染、结单小结
/// 统计模型。用 MockClient，不联网调真实服务器。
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
import 'package:juzhong_kefu/ui/ticket_collab.dart';

class _Call {
  final String action;
  final Map<String, dynamic> args;
  const _Call(this.action, this.args);
}

/// 按 action 返回预置 data 的假服务端，记录每次调用。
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

Map<String, dynamic> _appointmentJson() => {
  'id': 11,
  'ticketId': 5,
  'serviceType': '上门维修',
  'startsAt': '2026-12-24T02:00:00.000Z',
  'endsAt': '2026-12-24T03:00:00.000Z',
  'address': '幸福路 1 号',
  'note': '',
  'addressHidden': false,
  'assigneeName': '客服小王',
  'status': 'scheduled',
  'createdBy': '客服小王',
  'updatedBy': '客服小王',
};

Map<String, dynamic> _approvalJson() => {
  'id': 21,
  'ticketId': 5,
  'type': '退款审批',
  'amount': 199.5,
  'reason': '商品破损全额退款',
  'detailHidden': false,
  'requesterName': '客服小王',
  'approverName': '主管老李',
  'status': 'pending',
  'decidedBy': '',
  'decisionNote': '',
  'decidedAt': null,
  'createdAt': '2026-12-22T02:00:00.000Z',
};

void main() {
  group('工单模板接口', () {
    test('list/save/delete 动作名与参数', () async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'listTicketTemplates': {
            'total': 1,
            'items': [
              {
                'id': 3,
                'name': '退货退款',
                'title': '{日期} 退货退款',
                'description': '核对订单后退款',
                'priority': '高',
                'defaultOwner': '客服小王',
                'enabled': true,
                'useCount': 7,
                'lastUsedAt': null,
                'createdBy': '管理员',
              },
            ],
          },
          'saveTicketTemplate': {'id': 3},
        },
      );
      final items = await api.listTicketTemplates();
      expect(items.single.name, '退货退款');
      expect(items.single.useCount, 7);
      final id = await api.saveTicketTemplate(
        name: '退货退款',
        title: '{日期} 退货退款',
        priority: '高',
        enabled: false,
      );
      expect(id, 3);
      await api.deleteTicketTemplate(id: 3);
      expect(calls.map((c) => c.action), [
        'listTicketTemplates',
        'saveTicketTemplate',
        'deleteTicketTemplate',
      ]);
      expect(calls[1].args['enabled'], false);
      expect(calls[1].args.containsKey('id'), isFalse);
    });

    test('saveTicket 套用模板带 templateId', () async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'saveTicket': {'id': 9},
        },
      );
      await api.saveTicket(title: '', templateId: 3, agentName: '客服小王');
      expect(calls.single.args['templateId'], 3);
    });
  });

  group('关注人接口', () {
    test('本人关注 agentName 留空，返回名单', () async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'setTicketWatcher': {
            'ok': true,
            'watching': true,
            'watchers': ['客服小王'],
            'watchedByMe': true,
          },
        },
      );
      final r = await api.setTicketWatcher(ticketId: 5, watching: true);
      expect(calls.single.args, {
        'ticketId': 5,
        'agentName': '',
        'watching': true,
      });
      expect(r.watchers, ['客服小王']);
      expect(r.watchedByMe, isTrue);
    });
  });

  group('上门预约接口', () {
    test('list/save/status 参数与解析', () async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'listTicketAppointments': {
            'total': 1,
            'scheduledCount': 1,
            'limit': 5,
            'items': [_appointmentJson()],
          },
          'saveTicketAppointment': {
            'ok': true,
            'changed': true,
            'appointment': _appointmentJson(),
          },
          'setTicketAppointmentStatus': {
            'ok': true,
            'changed': true,
            'appointment': {..._appointmentJson(), 'status': 'completed'},
          },
        },
      );
      final items = await api.listTicketAppointments(ticketId: 5);
      expect(items.single.serviceType, '上门维修');
      expect(items.single.addressHidden, isFalse);
      final saved = await api.saveTicketAppointment(
        ticketId: 5,
        serviceType: '上门维修',
        startsAt: DateTime.utc(2026, 12, 24, 2),
        endsAt: DateTime.utc(2026, 12, 24, 3),
        address: '幸福路 1 号',
      );
      expect(saved.id, 11);
      expect(calls[1].args['startsAt'], '2026-12-24T02:00:00.000Z');
      final done = await api.setTicketAppointmentStatus(
        id: 11,
        status: 'completed',
      );
      expect(done.status, 'completed');
      expect(calls.map((c) => c.action), [
        'listTicketAppointments',
        'saveTicketAppointment',
        'setTicketAppointmentStatus',
      ]);
    });
  });

  group('工单审批接口', () {
    test('list/request/decide 参数与解析', () async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'listTicketApprovals': {
            'total': 1,
            'pendingCount': 1,
            'items': [_approvalJson()],
          },
          'requestTicketApproval': {
            'ok': true,
            'changed': true,
            'approval': _approvalJson(),
          },
          'decideTicketApproval': {
            'ok': true,
            'changed': true,
            'approval': {..._approvalJson(), 'status': 'approved'},
          },
        },
      );
      final items = await api.listTicketApprovals(ticketId: 5);
      expect(items.single.amount, 199.5);
      expect(items.single.detailHidden, isFalse);
      await api.requestTicketApproval(
        ticketId: 5,
        type: '退款审批',
        amount: 199.5,
        reason: '商品破损全额退款',
        approverName: '主管老李',
      );
      expect(calls[1].args['amount'], 199.5);
      final decided = await api.decideTicketApproval(
        id: 21,
        status: 'approved',
      );
      expect(decided.status, 'approved');
      expect(calls[2].args, {'id': 21, 'status': 'approved', 'note': ''});
    });
  });

  group('工单依赖接口', () {
    test('list/set 参数与解析', () async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'listTicketDependencies': {
            'total': 1,
            'openDependencyCount': 1,
            'dependencies': [
              {
                'id': 31,
                'ticketId': 5,
                'dependsOnTicketId': 4,
                'dependsOnTitle': '先修设备',
                'dependsOnStatus': '处理中',
                'dependsOnOwner': '客服小王',
                'satisfied': false,
                'createdBy': '客服小王',
              },
            ],
            'dependents': [],
          },
          'setTicketDependency': {
            'ok': true,
            'changed': true,
            'blocked': true,
            'dependencyCount': 1,
            'openDependencyCount': 1,
          },
        },
      );
      final deps = await api.listTicketDependencies(ticketId: 5);
      expect(deps.dependencies.single.dependsOnTitle, '先修设备');
      expect(deps.openDependencyCount, 1);
      final r = await api.setTicketDependency(
        ticketId: 5,
        dependsOnTicketId: 4,
        blocked: true,
      );
      expect(r.blocked, isTrue);
      expect(calls[1].args, {
        'ticketId': 5,
        'dependsOnTicketId': 4,
        'blocked': true,
      });
    });
  });

  group('Ticket 新字段与分诊筛选', () {
    Ticket ticket(Map<String, dynamic> extra) => Ticket.fromJson({
      'id': 5,
      'title': '退款工单',
      'status': '处理中',
      'owner': '客服小王',
      ...extra,
    });

    test('关注人/满意度/催单/预约/审批/依赖字段解析与默认值', () {
      final t = ticket({
        'watchers': ['仓库老张'],
        'watchedByMe': true,
        'satisfaction': 2,
        'satisfactionComment': '太慢了',
        'urgeCount': 3,
        'appointmentCount': 1,
        'nextAppointment': {
          'id': 11,
          'serviceType': '上门维修',
          'startsAt': '2026-12-24T02:00:00.000Z',
          'endsAt': '2026-12-24T03:00:00.000Z',
          'assigneeName': '客服小王',
        },
        'pendingApproval': {
          'id': 21,
          'type': '退款审批',
          'requesterName': '客服小王',
          'approverName': '主管老李',
          'createdAt': '2026-12-22T02:00:00.000Z',
        },
        'dependencyCount': 1,
        'openDependencyCount': 1,
        'dependentCount': 0,
      });
      expect(t.watchers, ['仓库老张']);
      expect(t.isLowSatisfaction, isTrue);
      expect(t.isBlocked, isTrue);
      expect(t.nextAppointment?.serviceType, '上门维修');
      expect(t.pendingApproval?.approverName, '主管老李');

      final plain = ticket({});
      expect(plain.watchers, isEmpty);
      expect(plain.satisfaction, isNull);
      expect(plain.isBlocked, isFalse);
    });

    test('六个分诊筛选各自命中', () {
      final watched = ticket({'watchedByMe': true});
      final urged = ticket({'urgeCount': 1});
      final appt = ticket({'appointmentCount': 1});
      final approval = ticket({
        'pendingApproval': {'id': 1, 'type': '退款审批'},
      });
      final blocked = ticket({'openDependencyCount': 1});
      final low = ticket({'satisfaction': 1});
      final all = [watched, urged, appt, approval, blocked, low];
      List<Ticket> f(TicketFilters filters) =>
          filterTickets(all, filters, '客服小王');
      expect(f(TicketFilters(onlyWatched: true)), [watched]);
      expect(f(TicketFilters(onlyUrged: true)), [urged]);
      expect(f(TicketFilters(onlyAppointment: true)), [appt]);
      expect(f(TicketFilters(onlyApproval: true)), [approval]);
      expect(f(TicketFilters(onlyBlocked: true)), [blocked]);
      expect(f(TicketFilters(onlyLowSatisfaction: true)), [low]);
    });
  });

  group('结单小结统计模型', () {
    test('分布与比率解析，无样本为 null', () {
      final w = WrapupStats.fromJson({
        'range': '30d',
        'scope': 'team',
        'closedTotal': 10,
        'wrapped': 8,
        'unwrapped': 2,
        'coverageRate': 0.8,
        'resolvedRate': null,
        'byCategory': [
          {'name': '退款售后', 'value': 5},
        ],
        'byOutcome': [
          {'name': '已解决', 'value': 6},
        ],
        'categories': ['退款售后'],
        'outcomes': ['已解决'],
      });
      expect(w.scope, 'team');
      expect(w.coverageRate, 0.8);
      expect(w.resolvedRate, isNull);
      expect(w.byCategory.single.value, 5);
    });
  });

  testWidgets('详情协作区块：关注人/满意度催单/预约/审批/依赖渲染', (tester) async {
    final calls = <_Call>[];
    final api = _makeApi(
      calls,
      dataByAction: {
        'listTicketAppointments': {
          'total': 1,
          'scheduledCount': 1,
          'limit': 5,
          'items': [_appointmentJson()],
        },
        'listTicketApprovals': {
          'total': 1,
          'pendingCount': 1,
          'items': [_approvalJson()],
        },
        'listTicketDependencies': {
          'total': 1,
          'openDependencyCount': 1,
          'dependencies': [
            {
              'id': 31,
              'ticketId': 5,
              'dependsOnTicketId': 4,
              'dependsOnTitle': '先修设备',
              'dependsOnStatus': '处理中',
              'dependsOnOwner': '客服小王',
              'satisfied': false,
              'createdBy': '客服小王',
            },
          ],
          'dependents': [],
        },
      },
    );
    final ticket = Ticket.fromJson({
      'id': 5,
      'title': '退款工单',
      'status': '处理中',
      'owner': '客服小王',
      'watchers': ['仓库老张'],
      'satisfaction': 2,
      'satisfactionComment': '太慢了',
      'urgeCount': 3,
      'openDependencyCount': 1,
      'updatedAt': '2026-12-22T02:00:00.000Z',
    });
    await tester.pumpWidget(
      MaterialApp(
        theme: appTheme(),
        home: Scaffold(
          body: SingleChildScrollView(
            child: TicketCollabSections(
              api: api,
              ticket: ticket,
              agentName: '主管老李',
              isAdmin: false,
              onChanged: () {},
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('关注人（抄送协作者）'), findsOneWidget);
    expect(find.text('仓库老张'), findsOneWidget);
    expect(find.textContaining('工单满意度 2/5'), findsOneWidget);
    expect(find.textContaining('访客已催单 3 次'), findsOneWidget);
    expect(find.textContaining('上门维修 · 待上门'), findsOneWidget);
    expect(find.textContaining('退款审批 · 待审批'), findsOneWidget);
    // 当前用户是指定审批人，可批准/驳回（禁止自批口径）。
    expect(find.text('批准'), findsOneWidget);
    expect(find.text('驳回'), findsOneWidget);
    expect(find.textContaining('前置 #4「先修设备」'), findsOneWidget);
    expect(find.textContaining('未配置在线支付'), findsOneWidget);
  });
}
