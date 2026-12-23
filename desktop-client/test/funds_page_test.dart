/// 交易资金页测试（FundsPage）：
///
/// 用 http 的 MockClient 模拟服务端动作，不联网调真实服务器。
/// 覆盖：三列表渲染、管理员/普通客服角色置灰、支付配置查看
/// （打码商户号、密钥不回显）、>1000 元售后二次确认流程。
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
import 'package:juzhong_kefu/ui/funds_page.dart';

Map<String, dynamic> _txJson({
  int id = 1,
  String orderNo = 'JZ20261210001',
  String status = 'paid',
  int amountCents = 29900,
}) {
  return {
    'id': id,
    'orderNo': orderNo,
    'sellerName': '聚众小店',
    'buyerName': '访客A',
    'productName': '客服年费套餐',
    'amountCents': amountCents,
    'status': status,
    'createdAt': '2026-12-10T10:00:00.000Z',
  };
}

Map<String, dynamic> _afterSaleJson({
  int id = 4,
  String type = 'refund',
  String status = 'pending',
  int amountCents = 150000,
  String failureReason = '',
}) {
  return {
    'id': id,
    'transactionId': 3,
    'type': type,
    'amountCents': amountCents,
    'reason': '商品质量问题',
    'status': status,
    'operator': '客服小聚',
    'voucherNo': '',
    'providerRef': '',
    'failureReason': failureReason,
    'createdAt': '2026-12-10T11:00:00.000Z',
    'updatedAt': '2026-12-10T11:00:00.000Z',
  };
}

Map<String, dynamic> _ledgerJson({
  int id = 8,
  String refType = 'refund',
  String direction = 'out',
  String status = 'failed',
  int amountCents = 150000,
}) {
  return {
    'id': id,
    'refType': refType,
    'refId': 4,
    'direction': direction,
    'amountCents': amountCents,
    'reason': '售后退款打款失败',
    'operator': '客服小聚',
    'status': status,
    'createdAt': '2026-12-10T11:05:00.000Z',
  };
}

/// 默认 mock：三列表 + 支付配置均返回一条数据。
MockClient defaultMock({void Function(String action)? onAction}) {
  return MockClient((request) async {
    final body = jsonDecode(request.body) as Map<String, dynamic>;
    final action = body['action'] as String;
    onAction?.call(action);
    final data = switch (action) {
      'listTransactions' => {
        'items': [_txJson()],
      },
      'listAfterSales' => {
        'items': [_afterSaleJson()],
      },
      'listLedger' => {
        'items': [_ledgerJson()],
      },
      'getPayConfig' => {
        'provider': 'wechat',
        'merchantIdMasked': '1600****1234',
        'configured': true,
        'hasApiKey': true,
      },
      _ => {},
    };
    return http.Response(
      jsonEncode({'data': data}),
      200,
      headers: {'content-type': 'application/json'},
    );
  });
}


/// 找到 label 为 [label] 的按钮。
/// 注意：`ElevatedButton.icon` / `OutlinedButton.icon` 返回的是私有子类
/// （`_ElevatedButtonWithIcon`），`find.byType` 按精确类型匹配会找不到，
/// 故这里用 `is ButtonStyleButton` 判断。
Finder buttonWithLabel(String label) => find.ancestor(
  of: find.text(label),
  matching: find.byWidgetPredicate((w) => w is ButtonStyleButton),
);

Future<void> pumpFundsPage(
  WidgetTester tester, {
  required JuzhongApi api,
  required bool isAdmin,
}) async {
  await tester.pumpWidget(
    MaterialApp(
      theme: appTheme(),
      home: FundsPage(api: api, isAdmin: isAdmin),
    ),
  );
  await tester.pump();
  await tester.pump(const Duration(milliseconds: 100));
}

JuzhongApi makeApi(MockClient mock) {
  return JuzhongApi(
    ApiClient(
      baseUrl: 'https://example.invalid',
      tokenStorage: InMemoryTokenStorage(),
      httpClient: mock,
    ),
  );
}

void main() {
  group('FundsPage 管理员', () {
    testWidgets('交易记录渲染 + 新增订单可用', (tester) async {
      await pumpFundsPage(
        tester,
        api: makeApi(defaultMock()),
        isAdmin: true,
      );
      expect(find.text('交易记录'), findsWidgets);
      expect(find.textContaining('客服年费套餐'), findsOneWidget);
      expect(find.textContaining('¥299.00'), findsOneWidget);
      expect(find.text('已付款'), findsOneWidget);
      final addButton = tester.widget<ButtonStyleButton>(
        buttonWithLabel('新增订单'),
      );
      expect(addButton.onPressed, isNotNull);
      await tester.pumpWidget(const SizedBox.shrink());
    });

    testWidgets('售后单渲染 + 执行打款可用', (tester) async {
      await pumpFundsPage(
        tester,
        api: makeApi(defaultMock()),
        isAdmin: true,
      );
      await tester.tap(find.text('售后单'));
      // Tab 切换动画需多帧推进才能结束（单次大步进 pump 不驱动动画完成），
      // 动画结束控制器才回调加载。
      for (var i = 0; i < 10; i++) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      await tester.pump();
      expect(find.textContaining('退款 ¥1500.00'), findsOneWidget);
      expect(find.text('原因：商品质量问题'), findsOneWidget);
      expect(find.text('待处理'), findsOneWidget);
      expect(buttonWithLabel('执行打款'), findsOneWidget);
      expect(buttonWithLabel('凭凭证确认'), findsOneWidget);
      await tester.pumpWidget(const SizedBox.shrink());
    });

    testWidgets('账本渲染：失败条目标红 + 导出可用', (tester) async {
      await pumpFundsPage(
        tester,
        api: makeApi(defaultMock()),
        isAdmin: true,
      );
      await tester.tap(find.text('资金账本'));
      // Tab 切换动画需多帧推进才能结束（单次大步进 pump 不驱动动画完成），
      // 动画结束控制器才回调加载。
      for (var i = 0; i < 10; i++) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      await tester.pump();
      expect(find.textContaining('退款 −¥1500.00'), findsOneWidget);
      expect(find.text('失败'), findsOneWidget);
      final exportButton = tester.widget<ButtonStyleButton>(
        buttonWithLabel('导出 CSV'),
      );
      expect(exportButton.onPressed, isNotNull);
      await tester.pumpWidget(const SizedBox.shrink());
    });

    testWidgets('支付配置：打码商户号、密钥只显示“已配置（不显示）”', (
      tester,
    ) async {
      await pumpFundsPage(
        tester,
        api: makeApi(defaultMock()),
        isAdmin: true,
      );
      await tester.tap(find.text('支付配置'));
      // Tab 切换动画需多帧推进才能结束（单次大步进 pump 不驱动动画完成），
      // 动画结束控制器才回调加载。
      for (var i = 0; i < 10; i++) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      await tester.pump();
      expect(find.text('1600****1234'), findsOneWidget);
      expect(find.text('微信支付'), findsOneWidget);
      expect(find.text('已配置（不显示）'), findsOneWidget);
      expect(find.text('前往设置页配置支付渠道'), findsOneWidget);
      await tester.pumpWidget(const SizedBox.shrink());
    });

    testWidgets('>1000 元售后：首次返回 needConfirm，二次确认后提交成功', (
      tester,
    ) async {
      var createCalls = 0;
      final mock = MockClient((request) async {
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        final action = body['action'] as String;
        final data = switch (action) {
          'listTransactions' => {
            'items': [_txJson()],
          },
          'listAfterSales' => {
            'items': [_afterSaleJson()],
          },
          'listLedger' => {
            'items': [],
          },
          'getPayConfig' => {
            'provider': 'none',
            'merchantIdMasked': '',
            'configured': false,
            'hasApiKey': false,
          },
          'createAfterSale' => () {
            createCalls++;
            if (createCalls == 1) {
              return {
                'ok': false,
                'needConfirm': true,
                'afterSale': null,
                'message': '金额超过 1000 元，请确认',
              };
            }
            return {
              'ok': true,
              'needConfirm': false,
              'afterSale': _afterSaleJson(id: 9, amountCents: 150000),
              'message': '创建成功',
            };
          }(),
          _ => {},
        };
        return http.Response(
          jsonEncode({'data': data}),
          200,
          headers: {'content-type': 'application/json'},
        );
      });
      await pumpFundsPage(tester, api: makeApi(mock), isAdmin: true);
      await tester.tap(find.text('售后单'));
      // Tab 切换动画需多帧推进才能结束（单次大步进 pump 不驱动动画完成），
      // 动画结束控制器才回调加载。
      for (var i = 0; i < 10; i++) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      await tester.pump();
      await tester.tap(buttonWithLabel('新建售后'));
      await tester.pump();
      // 弹窗内三个输入框：订单 id、金额、原因。
      final dialogFields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextField),
      );
      await tester.enterText(dialogFields.at(0), '3');
      await tester.enterText(dialogFields.at(1), '1500');
      await tester.enterText(dialogFields.at(2), '商品质量问题');
      await tester.tap(buttonWithLabel('提交'));
      await tester.pump();
      expect(find.text('金额超过 1000 元'), findsOneWidget);
      await tester.tap(buttonWithLabel('确认提交'));
      // Tab 切换动画需多帧推进才能结束（单次大步进 pump 不驱动动画完成），
      // 动画结束控制器才回调加载。
      for (var i = 0; i < 10; i++) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      await tester.pump();
      expect(createCalls, 2);
      expect(find.text('售后单已创建'), findsOneWidget);
      await tester.pumpWidget(const SizedBox.shrink());
    });
  });

  group('FundsPage 普通客服', () {
    testWidgets('新增订单/导出置灰，打款入口不可见', (tester) async {
      await pumpFundsPage(
        tester,
        api: makeApi(defaultMock()),
        isAdmin: false,
      );
      final addButton = tester.widget<ButtonStyleButton>(
        buttonWithLabel('新增订单'),
      );
      expect(addButton.onPressed, isNull);
      expect(
        find.text('普通客服仅可查看交易记录，新增订单仅管理员可用。'),
        findsOneWidget,
      );

      await tester.tap(find.text('售后单'));
      // Tab 切换动画需多帧推进才能结束（单次大步进 pump 不驱动动画完成），
      // 动画结束控制器才回调加载。
      for (var i = 0; i < 10; i++) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      await tester.pump();
      expect(buttonWithLabel('执行打款'), findsNothing);
      expect(find.text('打款与凭证确认仅管理员可用'), findsOneWidget);
      expect(buttonWithLabel('新建售后'), findsOneWidget);

      await tester.tap(find.text('资金账本'));
      // Tab 切换动画需多帧推进才能结束（单次大步进 pump 不驱动动画完成），
      // 动画结束控制器才回调加载。
      for (var i = 0; i < 10; i++) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      await tester.pump();
      final exportButton = tester.widget<ButtonStyleButton>(
        buttonWithLabel('导出 CSV'),
      );
      expect(exportButton.onPressed, isNull);
      await tester.pumpWidget(const SizedBox.shrink());
    });
  });
}
