/// 客户管理页 widget 测试（v2.2.0）：MockClient，不联网。
/// 覆盖：专业版列表/画像/字段填写保存；标准版字段定义入口置灰
/// 并明示、字段只读。
library;

import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:juzhong_kefu/api/actions.dart';
import 'package:juzhong_kefu/api/api_client.dart';
import 'package:juzhong_kefu/api/token_storage.dart';
import 'package:juzhong_kefu/theme/app_theme.dart';
import 'package:juzhong_kefu/ui/customers_page.dart';

class _FakeTokenStorage implements TokenStorage {
  @override
  Future<String?> readToken() async => 'test-token';
  @override
  Future<void> writeToken(String value) async {}
  @override
  Future<void> clearToken() async {}
}

final _customer = {
  'customerKey': 'contact:13800000001',
  'name': '张三',
  'contact': '13800000001',
  'memberId': '',
  'channel': '网页',
  'memberLevel': 2,
  'tags': ['重点客户'],
  'conversationCount': 3,
  'openCount': 1,
  'unread': 0,
  'avgSatisfaction': 4.5,
  'satisfactionCount': 2,
  'latestConversationId': 9,
  'latestStatus': 'active',
  'firstSeenAt': '2026-12-01T08:00:00.000Z',
  'lastActiveAt': '2026-12-12T08:00:00.000Z',
  'fieldValues': {'1': '意向高'},
};

JuzhongApi _api({required bool pro, required List<String> seen}) {
  final mock = MockClient((request) async {
    final body = jsonDecode(request.body) as Map<String, dynamic>;
    final action = body['action'] as String;
    seen.add(action);
    Map<String, dynamic> data;
    switch (action) {
      case 'listCustomerFieldDefs':
        data = {
          'proFeatures': pro,
          'items': [
            {
              'id': 1,
              'name': '意向等级',
              'type': 'select',
              'options': ['意向高', '意向低'],
              'enabled': true,
              'sortOrder': 0,
              'valueCount': 1,
            },
            {
              'id': 2,
              'name': '预算',
              'type': 'number',
              'options': <String>[],
              'enabled': true,
              'sortOrder': 1,
              'valueCount': 0,
            },
          ],
        };
      case 'listCustomers':
        data = {
          'items': [_customer],
          'total': 1,
          'proFeatures': pro,
        };
      case 'getCustomerProfile':
        data = {
          'customer': _customer,
          'conversations': [
            {
              'id': 9,
              'status': 'active',
              'channel': '网页',
              'assignee': '客服小王',
              'tags': '',
              'satisfaction': null,
              'satisfactionComment': '',
              'createdAt': '2026-12-12T08:00:00.000Z',
              'updatedAt': '2026-12-12T09:00:00.000Z',
            },
          ],
          'tickets': <dynamic>[],
          'ticketCount': 0,
          'openTicketCount': 0,
        };
      default:
        data = {'ok': true, 'customerKey': 'contact:13800000001'};
    }
    return http.Response(
      jsonEncode({'data': data}),
      200,
      headers: const {'content-type': 'application/json'},
    );
  });
  return JuzhongApi(
    ApiClient(
      baseUrl: 'https://kefu.example.com',
      tokenStorage: _FakeTokenStorage(),
      httpClient: mock,
    ),
  );
}

Future<void> _pump(WidgetTester tester, JuzhongApi api) async {
  tester.view.physicalSize = const Size(1400, 900);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(
    MaterialApp(
      theme: appTheme(),
      home: CustomersPage(api: api, isAdmin: true),
    ),
  );
  for (var i = 0; i < 5; i++) {
    await tester.pump(const Duration(milliseconds: 50));
  }
}

void main() {
  testWidgets('专业版：列表、画像、字段填写保存', (tester) async {
    final seen = <String>[];
    await _pump(tester, _api(pro: true, seen: seen));
    expect(find.text('张三'), findsOneWidget);
    expect(find.textContaining('意向等级：意向高'), findsOneWidget);
    await tester.tap(find.text('张三'));
    for (var i = 0; i < 5; i++) {
      await tester.pump(const Duration(milliseconds: 50));
    }
    expect(find.text('自定义字段'), findsOneWidget);
    expect(find.text('保存字段'), findsOneWidget);
    await tester.tap(find.text('保存字段'));
    for (var i = 0; i < 5; i++) {
      await tester.pump(const Duration(milliseconds: 50));
    }
    expect(seen, contains('setCustomerFieldValues'));
  });

  testWidgets('标准版：字段定义置灰明示、不可填写', (tester) async {
    final seen = <String>[];
    await _pump(tester, _api(pro: false, seen: seen));
    expect(find.text('字段定义（专业版）'), findsOneWidget);
    final btn = tester.widget<OutlinedButton>(
      find.ancestor(
        of: find.text('字段定义（专业版）'),
        matching: find.byWidgetPredicate((w) => w is OutlinedButton),
      ),
    );
    expect(btn.onPressed, isNull);
    expect(find.textContaining('当前为标准版'), findsOneWidget);
    await tester.tap(find.text('张三'));
    for (var i = 0; i < 5; i++) {
      await tester.pump(const Duration(milliseconds: 50));
    }
    expect(find.text('专业版可填写'), findsOneWidget);
    expect(find.text('保存字段'), findsNothing);
  });
}
