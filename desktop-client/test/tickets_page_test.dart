/// 工单页 widget 测试：用 MockClient，不联网调真实服务器。
///
/// 覆盖：默认隐藏演示工单、演示开关、关键词搜索、状态筛选、
/// SLA 胶囊、本地分页、认领（已被他人认领时显示“已被 XX 认领”）、
/// 状态单向流转（只提供下一步，不可回退）、待认领工单池筛选、
/// 关联对话的客户原话与打开对话入口。
/// 另附 TicketsState 纯函数（本地筛选/分页）单元测试。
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
import 'package:juzhong_kefu/ui/tickets_page.dart';

class _FakeTokenStorage implements TokenStorage {
  @override
  Future<String?> readToken() async => 'test-token';

  @override
  Future<void> writeToken(String value) async {}

  @override
  Future<void> clearToken() async {}
}

Map<String, dynamic> _ticketJson({
  required int id,
  required String title,
  String status = '待处理',
  String priority = '普通',
  String sla = 'normal',
  String owner = '',
  bool isDemo = false,
  int? conversationId,
}) {
  return {
    'id': id,
    'title': title,
    'description': '关于$title的描述',
    'contact': '13800000001',
    'priority': priority,
    'status': status,
    'conversationId': conversationId,
    'owner': owner,
    'isDemo': isDemo,
    'sla': sla,
    'slaFirstResponseDueAt': '2026-12-11T08:00:00.000Z',
    'slaResolveDueAt': '2026-12-12T08:00:00.000Z',
    'slaFirstResponseAt': null,
    'createdAt': '2026-12-10T08:00:00.000Z',
    'updatedAt': '2026-12-10T09:00:00.000Z',
    'events': [
      {
        'id': 1,
        'type': 'create',
        'operator': '客服小王',
        'detail': '创建工单',
        'createdAt': '2026-12-10T08:00:00.000Z',
      },
    ],
  };
}

final _threeTickets = [
  _ticketJson(
    id: 1,
    title: '退款问题',
    status: '待处理',
    priority: '高',
    sla: 'soon',
  ),
  _ticketJson(
    id: 2,
    title: '物流查询',
    status: '处理中',
    priority: '普通',
    sla: 'normal',
    owner: '客服小李',
  ),
  _ticketJson(
    id: 3,
    title: '演示工单',
    status: '已解决',
    priority: '低',
    sla: 'overdue',
    owner: '客服小李',
    isDemo: true,
  ),
];

/// 多次 pump，让 MockClient 的异步返回完成、setState 落定。
/// 不用 pumpAndSettle：页面有 10 秒轮询定时器，pumpAndSettle 永远等不到。
Future<void> _settle(WidgetTester tester, {int times = 4}) async {
  for (var i = 0; i < times; i++) {
    await tester.pump(const Duration(milliseconds: 50));
  }
}

JuzhongApi _apiWith({
  required List<Map<String, dynamic>> tickets,
  required List<Map<String, dynamic>> seen,
}) {
  final mock = MockClient((request) async {
    final body = jsonDecode(request.body) as Map<String, dynamic>;
    final action = body['action'] as String;
    final args = Map<String, dynamic>.from(body['args'] as Map);
    seen.add({'action': action, 'args': args});
    switch (action) {
      case 'listTickets':
        return http.Response(
          jsonEncode({
            'data': {'items': tickets},
          }),
          200,
          headers: const {'content-type': 'application/json'},
        );
      case 'claimTicket':
        return http.Response(
          jsonEncode({
            'data': {'ok': true, 'owner': args['agentName']},
          }),
          200,
          headers: const {'content-type': 'application/json'},
        );
      case 'updateTicketStatus':
        return http.Response(
          jsonEncode({
            'data': {'ok': true, 'status': args['status']},
          }),
          200,
          headers: const {'content-type': 'application/json'},
        );
      default:
        return http.Response(jsonEncode({'data': {'ok': true}}), 200, headers: const {'content-type': 'application/json'});
    }
  });
  final client = ApiClient(
    baseUrl: 'https://kefu.example.com',
    tokenStorage: _FakeTokenStorage(),
    httpClient: mock,
  );
  return JuzhongApi(client);
}

Future<void> _pumpPage(
  WidgetTester tester,
  JuzhongApi api, {
  String agentName = '客服小王',
  bool isAdmin = true,
  ValueChanged<int>? onOpenConversation,
}) async {
  await tester.pumpWidget(
    MaterialApp(
      theme: appTheme(),
      home: Scaffold(
        body: TicketsPage(
          api: api,
          agentName: agentName,
          isAdmin: isAdmin,
          onOpenConversation: onOpenConversation,
        ),
      ),
    ),
  );
  await _settle(tester);
}

Future<void> _disposePage(WidgetTester tester) async {
  // 卸载页面，停掉 10 秒轮询定时器，避免测试结束时仍有待处理定时器。
  await tester.pumpWidget(const MaterialApp(home: SizedBox()));
}

void main() {
  group('TicketsState 纯函数', () {
    final tickets = _threeTickets.map(Ticket.fromJson).toList();

    test('filterTickets：默认隐藏演示工单', () {
      final out = filterTickets(tickets, TicketFilters(), '客服小王');
      expect(out.map((t) => t.id), [1, 2]);
    });

    test('filterTickets：演示开关打开后显示演示工单', () {
      final out = filterTickets(
        tickets,
        TicketFilters(showDemo: true),
        '客服小王',
      );
      expect(out.length, 3);
    });

    test('filterTickets：关键词匹配标题/负责人', () {
      expect(
        filterTickets(tickets, TicketFilters(query: '退款'), '客服小王')
            .map((t) => t.id),
        [1],
      );
      expect(
        filterTickets(
          tickets,
          TicketFilters(query: '客服小李', showDemo: true),
          '客服小王',
        ).map((t) => t.id),
        [2, 3],
      );
    });

    test('filterTickets：状态/优先级/SLA/只看我的', () {
      expect(
        filterTickets(tickets, TicketFilters(status: '处理中'), '客服小王')
            .map((t) => t.id),
        [2],
      );
      expect(
        filterTickets(tickets, TicketFilters(priority: '高'), '客服小王')
            .map((t) => t.id),
        [1],
      );
      expect(
        filterTickets(
          tickets,
          TicketFilters(sla: 'overdue', showDemo: true),
          '客服小王',
        ).map((t) => t.id),
        [3],
      );
      expect(
        filterTickets(
          tickets,
          TicketFilters(onlyMine: true, showDemo: true),
          '客服小李',
        ).map((t) => t.id),
        [2, 3],
      );
    });

    test('filterTickets：只看待认领（待认领工单池）', () {
      expect(
        filterTickets(
          tickets,
          TicketFilters(onlyUnclaimed: true),
          '客服小王',
        ).map((t) => t.id),
        [1],
      );
      expect(
        filterTickets(
          tickets,
          TicketFilters(onlyUnclaimed: true, showDemo: true),
          '客服小王',
        ).map((t) => t.id),
        [1],
      );
    });

    test('paginateTickets：每页 10 条，第 2 页取余数', () {
      final many = List.generate(
        13,
        (i) => Ticket(id: i + 1, title: '工单 ${i + 1}'),
      );
      expect(paginateTickets(many, 1, 10).length, 10);
      expect(paginateTickets(many, 2, 10).map((t) => t.id), [11, 12, 13]);
      expect(paginateTickets(many, 3, 10), isEmpty);
      expect(ticketPageCount(13, 10), 2);
      expect(ticketPageCount(0, 10), 1);
    });

    test('nextTicketStatus：单向流转，已关闭无下一步', () {
      expect(nextTicketStatus('待处理'), '处理中');
      expect(nextTicketStatus('处理中'), '已解决');
      expect(nextTicketStatus('已解决'), '已关闭');
      expect(nextTicketStatus('已关闭'), isNull);
      expect(canAdvanceTicketStatus('已关闭'), isFalse);
    });
  });

  group('TicketsPage', () {
    testWidgets('默认隐藏演示工单，打开开关后显示', (tester) async {
      final seen = <Map<String, dynamic>>[];
      final api = _apiWith(tickets: _threeTickets, seen: seen);
      await _pumpPage(tester, api);

      expect(find.text('退款问题'), findsOneWidget);
      expect(find.text('物流查询'), findsOneWidget);
      expect(find.text('演示工单'), findsNothing);
      expect(find.text('共 2 条 · 待认领 1 单'), findsOneWidget);

      // 两个 Checkbox：只看我负责 / 显示演示工单，第二个是演示开关。
      await tester.tap(find.byType(Checkbox).at(1));
      await _settle(tester);
      expect(find.text('演示工单'), findsOneWidget);
      expect(find.text('共 3 条 · 待认领 1 单'), findsOneWidget);

      await _disposePage(tester);
    });

    testWidgets('关键词搜索与状态筛选在本地生效', (tester) async {
      final seen = <Map<String, dynamic>>[];
      final api = _apiWith(tickets: _threeTickets, seen: seen);
      await _pumpPage(tester, api);

      await tester.enterText(find.byType(TextField).first, '退款');
      await _settle(tester);
      expect(find.text('退款问题'), findsOneWidget);
      expect(find.text('物流查询'), findsNothing);
      expect(find.text('共 1 条 · 待认领 1 单'), findsOneWidget);

      await tester.enterText(find.byType(TextField).first, '');
      await _settle(tester);
      expect(find.text('物流查询'), findsOneWidget);

      await _disposePage(tester);
    });

    testWidgets('SLA 胶囊：临期 / 正常 / 逾期', (tester) async {
      final seen = <Map<String, dynamic>>[];
      final api = _apiWith(tickets: _threeTickets, seen: seen);
      await _pumpPage(tester, api);

      expect(find.text('SLA 临期'), findsOneWidget);
      expect(find.text('SLA 正常'), findsOneWidget);
      expect(find.text('SLA 逾期'), findsNothing);

      await tester.tap(find.byType(Checkbox).at(1));
      await _settle(tester);
      expect(find.text('SLA 逾期'), findsOneWidget);

      await _disposePage(tester);
    });

    testWidgets('本地分页：13 条分两页', (tester) async {
      final seen = <Map<String, dynamic>>[];
      final many = List.generate(
        13,
        (i) => _ticketJson(id: i + 1, title: '工单 ${i + 1}'),
      );
      final api = _apiWith(tickets: many, seen: seen);
      await _pumpPage(tester, api);

      expect(find.text('第 1 / 2 页'), findsOneWidget);
      // ListView 只构建可见行：向下拖动列表露出第 10 行再断言。
      // 不用 scrollUntilVisible：它要求 scrollable 参数是 Scrollable
      // 类型，find.byType(ListView) 拿到的不是 Scrollable。
      await tester.drag(find.byType(ListView), const Offset(0, -600));
      await _settle(tester);
      expect(find.text('工单 10'), findsOneWidget);
      expect(find.text('工单 11'), findsNothing);

      // 先拖回顶部再翻页：否则列表的滚动偏移（约 436px）会带到
      // 只有 3 条的第 2 页，可视区超出内容而显示空白。
      await tester.drag(find.byType(ListView), const Offset(0, 600));
      await _settle(tester);

      await tester.tap(find.byTooltip('下一页'));
      await _settle(tester);
      expect(find.text('第 2 / 2 页'), findsOneWidget);
      expect(find.text('工单 11'), findsOneWidget);
      expect(find.text('工单 13'), findsOneWidget);
      expect(find.text('工单 1'), findsNothing);

      await _disposePage(tester);
    });

    testWidgets('认领：无负责人时可认领，调 claimTicket', (tester) async {
      final seen = <Map<String, dynamic>>[];
      final api = _apiWith(tickets: _threeTickets, seen: seen);
      await _pumpPage(tester, api);

      await tester.tap(find.text('退款问题'));
      await _settle(tester);
      expect(find.text('未认领'), findsWidgets);

      await tester.tap(find.text('认领'));
      await _settle(tester, times: 6);
      final claims = seen.where((s) => s['action'] == 'claimTicket');
      expect(claims, hasLength(1));
      expect(claims.first['args']['id'], 1);
      expect(claims.first['args']['agentName'], '客服小王');

      await _disposePage(tester);
    });

    testWidgets('已被他人认领时显示“已被 XX 认领”，不提供认领', (tester) async {
      final seen = <Map<String, dynamic>>[];
      final api = _apiWith(tickets: _threeTickets, seen: seen);
      await _pumpPage(tester, api);

      await tester.tap(find.text('物流查询'));
      await _settle(tester);
      expect(find.text('已被 客服小李 认领'), findsOneWidget);
      expect(find.text('认领'), findsNothing);
      expect(find.text('转交'), findsNothing);

      await _disposePage(tester);
    });

    testWidgets('状态单向流转：处理中只提供“改为已解决”', (tester) async {
      final seen = <Map<String, dynamic>>[];
      final api = _apiWith(tickets: _threeTickets, seen: seen);
      await _pumpPage(tester, api);

      await tester.tap(find.text('物流查询'));
      await _settle(tester);
      expect(find.text('改为已解决'), findsOneWidget);
      expect(find.text('改为待处理'), findsNothing);
      expect(find.text('改为处理中'), findsNothing);

      await tester.tap(find.text('改为已解决'));
      await _settle(tester, times: 6);
      final updates = seen.where((s) => s['action'] == 'updateTicketStatus');
      expect(updates, hasLength(1));
      expect(updates.first['args']['status'], '已解决');

      await _disposePage(tester);
    });

    testWidgets('待认领工单池：只看待认领只显示无负责人', (tester) async {
      final seen = <Map<String, dynamic>>[];
      final api = _apiWith(tickets: _threeTickets, seen: seen);
      await _pumpPage(tester, api);

      // 三个 Checkbox：只看我负责 / 显示演示工单 / 只看待认领。
      await tester.tap(find.byType(Checkbox).at(2));
      await _settle(tester);
      expect(find.text('退款问题'), findsOneWidget);
      expect(find.text('物流查询'), findsNothing);
      expect(find.text('共 1 条 · 待认领 1 单'), findsOneWidget);

      await _disposePage(tester);
    });

    testWidgets('关联对话：详情展示客户原话，打开对话调回调', (tester) async {
      final seen = <Map<String, dynamic>>[];
      final tickets = [
        _ticketJson(id: 1, title: '退款问题', conversationId: 42),
      ];
      final mock = MockClient((request) async {
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        final action = body['action'] as String;
        final args = Map<String, dynamic>.from(body['args'] as Map);
        seen.add({'action': action, 'args': args});
        if (action == 'listTickets') {
          return http.Response(
            jsonEncode({
              'data': {'items': tickets},
            }),
            200,
            headers: const {'content-type': 'application/json'},
          );
        }
        if (action == 'getConversation') {
          return http.Response(
            jsonEncode({
              'data': {
                'conversation': {
                  'id': 42,
                  'visitorName': '访客A',
                  'channel': '网站',
                  'status': 'active',
                },
                'messages': [
                  {
                    'id': 1,
                    'conversationId': 42,
                    'sender': 'visitor',
                    'body': '我的订单怎么还没发货？',
                    'kind': 'text',
                    'createdAt': '2026-12-10T08:05:00.000Z',
                  },
                  {
                    'id': 2,
                    'conversationId': 42,
                    'sender': 'agent',
                    'body': '正在为您查询',
                    'kind': 'text',
                    'createdAt': '2026-12-10T08:06:00.000Z',
                  },
                  {
                    'id': 3,
                    'conversationId': 42,
                    'sender': 'visitor',
                    'body': '已经三天了',
                    'kind': 'text',
                    'createdAt': '2026-12-10T08:07:00.000Z',
                  },
                ],
                'events': [],
              },
            }),
            200,
            headers: const {'content-type': 'application/json'},
          );
        }
        return http.Response(
          jsonEncode({'data': {'ok': true}}),
          200,
          headers: const {'content-type': 'application/json'},
        );
      });
      final api = JuzhongApi(
        ApiClient(
          baseUrl: 'https://kefu.example.com',
          tokenStorage: _FakeTokenStorage(),
          httpClient: mock,
        ),
      );
      int? openedId;
      await _pumpPage(
        tester,
        api,
        onOpenConversation: (id) => openedId = id,
      );

      await tester.tap(find.text('退款问题'));
      await _settle(tester, times: 6);
      expect(find.text('客户原话（关联会话）'), findsOneWidget);
      expect(find.text('我的订单怎么还没发货？'), findsOneWidget);
      expect(find.text('已经三天了'), findsOneWidget);
      // 客服消息不算客户原话，不展示。
      expect(find.text('正在为您查询'), findsNothing);
      final convCalls = seen.where((s) => s['action'] == 'getConversation');
      expect(convCalls, hasLength(1));
      expect(convCalls.first['args']['id'], 42);

      await tester.ensureVisible(find.text('打开对话'));
      await tester.tap(find.text('打开对话'));
      expect(openedId, 42);

      await _disposePage(tester);
    });

    testWidgets('详情展示 SLA 到期时间与处理记录时间线', (tester) async {
      final seen = <Map<String, dynamic>>[];
      final api = _apiWith(tickets: _threeTickets, seen: seen);
      await _pumpPage(tester, api);

      await tester.tap(find.text('退款问题'));
      await _settle(tester);
      expect(find.text('首次响应到期'), findsOneWidget);
      expect(find.text('解决到期'), findsOneWidget);
      expect(find.text('创建工单'), findsOneWidget);
      expect(find.text('创建'), findsOneWidget);

      await _disposePage(tester);
    });
  });
}
