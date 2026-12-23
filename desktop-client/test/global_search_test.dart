/// 全文检索（searchAll）单元/widget 测试：模型解析与分组、高亮切分、
/// 控制器防抖/降级/键盘选中、结果面板渲染与点击。不联网。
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
import 'package:juzhong_kefu/ui/search/global_search_panel.dart';

Map<String, dynamic> _hitJson(
  String kind,
  int id, {
  int? conversationId,
  String title = '标题',
  String snippet = '片段含退款',
}) => {
  'kind': kind,
  'id': id,
  'conversationId': conversationId,
  'title': title,
  'snippet': snippet,
  'meta': 'meta',
  'isDemo': false,
  'createdAt': '2026-12-11T10:00:00.000Z',
};

JuzhongApi _apiWith(MockClient client) => JuzhongApi(
  ApiClient(
    baseUrl: 'https://kefu.example.com',
    tokenStorage: InMemoryTokenStorage(),
    httpClient: client,
  ),
);

void main() {
  group('SearchAllResult 模型', () {
    test('解析 + 分组顺序（会话消息→工单→知识库）+ 直达目标', () {
      final r = SearchAllResult.fromJson({
        'keyword': '退款',
        'total': 5,
        'truncated': true,
        'items': [
          _hitJson('knowledge', 31, title: '退款政策'),
          _hitJson('message', 11, conversationId: 7, title: '访客甲'),
          _hitJson('ticket', 21, title: '退款工单'),
          _hitJson('ticket', 22, conversationId: 9, title: '关联会话工单'),
        ],
      });
      expect(r.total, 5);
      expect(r.truncated, isTrue);
      expect(r.groups.map((g) => g.$1), [
        SearchHitKind.message,
        SearchHitKind.ticket,
        SearchHitKind.knowledge,
      ]);
      expect(r.orderedHits.map((h) => h.id), [11, 21, 22, 31]);
      // 直达：消息→会话；工单无会话→工单页；工单有会话→会话；知识→知识库页。
      expect(r.items[1].target.kind, 'conversation');
      expect(r.items[1].target.id, 7);
      expect(r.items[2].target.kind, 'ticket');
      expect(r.items[3].target.kind, 'conversation');
      expect(r.items[0].target.kind, 'knowledge');
    });

    test('空结果与缺字段容错', () {
      final r = SearchAllResult.fromJson({'keyword': 'x'});
      expect(r.items, isEmpty);
      expect(r.groups, isEmpty);
      expect(r.total, 0);
    });
  });

  group('highlightSpans', () {
    test('中文词高亮', () {
      final spans = highlightSpans('请问怎么退款到银行卡', '退款');
      expect(spans.where((s) => s.hit).map((s) => s.text), ['退款']);
      expect(spans.map((s) => s.text).join(), '请问怎么退款到银行卡');
    });

    test('多词 + 英文大小写不敏感 + 最长优先不重叠', () {
      final spans = highlightSpans('Refund 退款 policy', 'refund 退款');
      expect(spans.where((s) => s.hit).map((s) => s.text), ['Refund', '退款']);
      final overlap = highlightSpans('退款到银行卡', '退款 退款到');
      expect(overlap.where((s) => s.hit).map((s) => s.text), ['退款到']);
    });

    test('无命中整段非高亮', () {
      expect(highlightSpans('你好', '退款'), [(text: '你好', hit: false)]);
      expect(highlightSpans('', '退款'), isEmpty);
    });
  });

  test('旧服务器未知接口判定', () {
    expect(isSearchUnsupportedMessage('未知接口: searchAll'), isTrue);
    expect(isSearchUnsupportedMessage('未知接口: listFoo'), isFalse);
    expect(isSearchUnsupportedMessage('请先登录'), isFalse);
  });

  group('GlobalSearchController', () {
    testWidgets('防抖后查询、默认选中第一条、键盘循环移动', (tester) async {
      var calls = 0;
      Map<String, dynamic>? sentBody;
      final api = _apiWith(
        MockClient((request) async {
          calls++;
          sentBody = jsonDecode(request.body) as Map<String, dynamic>;
          return http.Response(
            jsonEncode({
              'data': {
                'keyword': '退款',
                'total': 2,
                'truncated': false,
                'items': [
                  _hitJson('message', 11, conversationId: 7),
                  _hitJson('ticket', 21),
                ],
              },
            }),
            200,
            headers: {'content-type': 'application/json'},
          );
        }),
      );
      final c = GlobalSearchController(api: api);
      addTearDown(c.dispose);
      c.onKeywordChanged('退');
      c.onKeywordChanged('退款');
      await tester.pump(const Duration(milliseconds: 200));
      expect(calls, 0, reason: '防抖期内不发请求');
      await tester.pump(const Duration(milliseconds: 200));
      await tester.pump();
      await tester.pump();
      await tester.pump();
      expect(calls, 1);
      expect(sentBody?['action'], 'searchAll');
      expect((sentBody?['args'] as Map)['keyword'], '退款');
      expect(c.error, isNull);
      expect(c.result?.items, hasLength(2));
      expect(c.selectedHit?.id, 11);
      expect(c.moveSelection(1), isTrue);
      expect(c.selectedHit?.id, 21);
      expect(c.moveSelection(1), isTrue);
      expect(c.selectedHit?.id, 11, reason: '到底循环回第一条');
      expect(c.moveSelection(-1), isTrue);
      expect(c.selectedHit?.id, 21, reason: '到头循环回最后一条');
      c.onKeywordChanged('');
      expect(c.visible, isFalse);
      expect(c.result, isNull);
    });

    testWidgets('旧服务器未知接口自动降级且不再重试', (tester) async {
      var calls = 0;
      final api = _apiWith(
        MockClient((request) async {
          calls++;
          return http.Response(
            jsonEncode({'error': '未知接口: searchAll'}),
            500,
            headers: {'content-type': 'application/json'},
          );
        }),
      );
      final c = GlobalSearchController(api: api);
      addTearDown(c.dispose);
      c.onKeywordChanged('退款');
      await tester.pump(const Duration(milliseconds: 400));
      await tester.pump();
      expect(c.unsupported, isTrue);
      expect(c.error, isNull, reason: '降级不报错');
      c.onKeywordChanged('物流');
      await tester.pump(const Duration(milliseconds: 400));
      expect(calls, 1, reason: '降级后不再发 searchAll');
    });

    testWidgets('其他错误进 error 状态可重试', (tester) async {
      var calls = 0;
      final api = _apiWith(
        MockClient((request) async {
          calls++;
          if (calls == 1) {
            return http.Response(
              jsonEncode({'error': '服务繁忙'}),
              500,
              headers: {'content-type': 'application/json'},
            );
          }
          return http.Response(
            jsonEncode({
              'data': {
                'keyword': '退款',
                'total': 0,
                'truncated': false,
                'items': <dynamic>[],
              },
            }),
            200,
            headers: {'content-type': 'application/json'},
          );
        }),
      );
      final c = GlobalSearchController(api: api);
      addTearDown(c.dispose);
      c.onKeywordChanged('退款');
      await tester.pump(const Duration(milliseconds: 400));
      await tester.pump();
      expect(c.error, '服务繁忙');
      c.retry();
      await tester.pump();
      await tester.pump();
      expect(c.error, isNull);
      expect(c.result?.items, isEmpty);
    });
  });

  testWidgets('面板分组渲染、高亮、点击直达回调', (tester) async {
    final api = _apiWith(
      MockClient(
        (request) async => http.Response(
          jsonEncode({
            'data': {
              'keyword': '退款',
              'total': 2,
              'truncated': false,
              'items': [
                _hitJson('message', 11, conversationId: 7, title: '访客甲'),
                _hitJson('knowledge', 31, title: '退款政策'),
              ],
            },
          }),
          200,
          headers: {'content-type': 'application/json'},
        ),
      ),
    );
    final c = GlobalSearchController(api: api);
    addTearDown(c.dispose);
    SearchHit? opened;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: GlobalSearchPanel(
            controller: c,
            onOpenHit: (hit) => opened = hit,
          ),
        ),
      ),
    );
    c.onKeywordChanged('退款');
    await tester.pump(const Duration(milliseconds: 400));
    await tester.pump();
    expect(find.text('会话消息（1）'), findsOneWidget);
    expect(find.text('知识库（1）'), findsOneWidget);
    // 高亮：片段里「退款」是独立 TextSpan 且加粗。
    final rich = tester.widgetList<Text>(find.byType(Text)).where((t) {
      final span = t.textSpan;
      return span is TextSpan &&
          (span.children ?? []).any(
            (s) =>
                s is TextSpan &&
                s.text == '退款' &&
                s.style?.fontWeight == FontWeight.w700,
          );
    });
    expect(rich, isNotEmpty);
    await tester.tap(find.textContaining('退款政策'));
    expect(opened?.kind, SearchHitKind.knowledge);
    expect(opened?.id, 31);
  });

  test('TicketsState.focusTicket 清筛选、翻页、选中（含演示工单）', () async {
    final api = _apiWith(
      MockClient((request) async {
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        if (body['action'] == 'listTickets') {
          return http.Response(
            jsonEncode({
              'data': {
                'items': [
                  for (var i = 1; i <= 15; i++)
                    {
                      'id': i,
                      'title': '工单$i',
                      'description': '',
                      'contact': '',
                      'priority': '普通',
                      'status': '待处理',
                      'conversationId': null,
                      'owner': '',
                      'isDemo': i == 15,
                      'createdAt': '2026-12-11T10:00:00.000Z',
                      'updatedAt': '2026-12-11T10:00:00.000Z',
                      'events': <dynamic>[],
                    },
                ],
              },
            }),
            200,
            headers: {'content-type': 'application/json'},
          );
        }
        return http.Response(
          jsonEncode({
            'data': {'ok': true},
          }),
          200,
          headers: {'content-type': 'application/json'},
        );
      }),
    );
    final state = TicketsState(api: api, agentName: '客服A');
    addTearDown(state.dispose);
    await state.refresh();
    state.setFilters(TicketFilters(query: '不存在的词'));
    state.focusTicket(15);
    expect(state.selectedId, 15);
    expect(state.filters.query, isEmpty);
    expect(state.filters.showDemo, isTrue, reason: '演示工单定位时自动显示演示');
    expect(state.page, 2);
    expect(state.pageItems.map((t) => t.id), contains(15));
  });
}
