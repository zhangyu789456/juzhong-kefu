/// 聊天转账/红包测试：纯函数校验（金额上限/小数位/24 小时过期/
/// 状态文案）+ 卡片 widget 测试（领取/退回按钮按发起人角色展示，
/// 未配置支付渠道时入口置灰）+ 独立按钮组件测试（转账/红包/通话
/// 按钮、48px 主按钮）。
///
/// 用 http 的 MockClient 模拟服务端动作，不联网调真实服务器。
library;

import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import 'package:juzhong_kefu/api/actions.dart';
import 'package:juzhong_kefu/api/api_client.dart';
import 'package:juzhong_kefu/api/token_storage.dart';
import 'package:juzhong_kefu/models/chat_transfer.dart';
import 'package:juzhong_kefu/theme/app_theme.dart';
import 'package:juzhong_kefu/ui/call/call_buttons.dart';
import 'package:juzhong_kefu/ui/call/chat_transfer.dart';
import 'package:juzhong_kefu/ui/call/primary_button.dart';
import 'package:juzhong_kefu/ui/call/transfer_helpers.dart';

Map<String, dynamic> transferJson({
  int id = 5,
  String kind = 'transfer',
  int amountCents = 1000,
  String status = 'pending',
  String senderRole = 'visitor',
  String senderName = '访客A',
  String message = '',
  String? createdAt,
}) {
  return {
    'id': id,
    'conversationId': 7,
    'senderRole': senderRole,
    'senderName': senderName,
    'receiverName': '客服小聚',
    'kind': kind,
    'amountCents': amountCents,
    'message': message,
    'status': status,
    'providerRef': '',
    'failureReason': '',
    'createdAt': createdAt ?? DateTime.now().toUtc().toIso8601String(),
    'claimedAt': null,
  };
}

/// 找到 label 为 [label] 的按钮。
/// 注意：`ElevatedButton.icon` / `OutlinedButton.icon` 返回的是私有子类
/// （`_ElevatedButtonWithIcon`），`find.byType` 按精确类型匹配会找不到，
/// 故这里用 `is ButtonStyleButton` 判断。
Finder buttonWithLabel(String label) => find.ancestor(
  of: find.text(label),
  matching: find.byWidgetPredicate((w) => w is ButtonStyleButton),
);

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
  group('validateTransferAmount（前端双校验）', () {
    test('红包上限 200 元', () {
      expect(validateTransferAmount(kind: 'redpacket', amount: 200), isNull);
      expect(
        validateTransferAmount(kind: 'redpacket', amount: 200.01),
        '红包单笔上限 200 元',
      );
    });

    test('转账上限 5000 元', () {
      expect(validateTransferAmount(kind: 'transfer', amount: 5000), isNull);
      expect(
        validateTransferAmount(kind: 'transfer', amount: 5000.01),
        '转账单笔上限 5000 元',
      );
    });

    test('金额须大于 0、最多两位小数', () {
      expect(validateTransferAmount(kind: 'transfer', amount: 0), '金额须大于 0');
      expect(validateTransferAmount(kind: 'transfer', amount: -5), '金额须大于 0');
      expect(validateTransferAmount(kind: 'transfer', amount: null), '请输入金额');
      expect(
        validateTransferAmount(kind: 'transfer', amount: 10.123),
        '金额最多两位小数',
      );
      expect(validateTransferAmount(kind: 'transfer', amount: 10.12), isNull);
    });
  });

  group('金额与过期 helper', () {
    test('formatYuan / yuanToCents 与服务端 round 一致', () {
      expect(formatYuan(12345), '¥123.45');
      expect(formatYuan(0), '¥0.00');
      expect(yuanToCents(10.12), 1012);
      expect(yuanToCents(200), 20000);
    });

    test('24 小时未领取判过期', () {
      final now = DateTime(2026, 12, 10, 12, 0);
      expect(
        isTransferExpired(DateTime(2026, 12, 9, 11, 59), now: now),
        isTrue,
      );
      expect(
        isTransferExpired(DateTime(2026, 12, 9, 12, 1), now: now),
        isFalse,
      );
      expect(isTransferExpired(null), isFalse);
    });

    test('状态文案齐全', () {
      expect(transferStatusLabel('pending'), '待领取');
      expect(transferStatusLabel('claimed'), '已领取待打款');
      expect(transferStatusLabel('returned'), '已退回');
      expect(transferStatusLabel('expired'), '已过期');
      expect(transferStatusLabel('paid'), '已完成');
      expect(transferStatusLabel('failed'), '打款失败');
    });
  });

  group('ChatTransferCard', () {
    testWidgets('访客发来的待领取转账：显示领取按钮，领取后回调 onChanged', (tester) async {
      var changed = false;
      final mock = MockClient((request) async {
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        expect(body['action'], 'claimChatTransfer');
        expect(body['args']['transferId'], 5);
        return http.Response(
          jsonEncode({
            'data': {'transfer': transferJson(status: 'claimed')},
          }),
          200,
          headers: {'content-type': 'application/json'},
        );
      });
      await tester.pumpWidget(
        MaterialApp(
          theme: appTheme(),
          home: Scaffold(
            body: ChatTransferCard(
              api: makeApi(mock),
              transfer: ChatTransfer.fromJson(transferJson()),
              myName: '客服小聚',
              isAdmin: false,
              payConfigured: true,
              onChanged: () => changed = true,
            ),
          ),
        ),
      );
      expect(find.text('¥10.00'), findsOneWidget);
      expect(find.text('待领取'), findsOneWidget);
      await tester.tap(find.text('领取'));
      await tester.pump();
      expect(changed, isTrue);
    });

    testWidgets('我发起的待领取红包：不能自领，只显示退回', (tester) async {
      final mock = MockClient((request) async {
        return http.Response(
          jsonEncode({'data': {}}),
          200,
          headers: {'content-type': 'application/json'},
        );
      });
      await tester.pumpWidget(
        MaterialApp(
          theme: appTheme(),
          home: Scaffold(
            body: ChatTransferCard(
              api: makeApi(mock),
              transfer: ChatTransfer.fromJson(
                transferJson(
                  kind: 'redpacket',
                  amountCents: 880,
                  senderRole: 'agent',
                  senderName: '客服小聚',
                  message: '恭喜发财',
                ),
              ),
              myName: '客服小聚',
              isAdmin: false,
              payConfigured: true,
            ),
          ),
        ),
      );
      expect(find.text('红包'), findsOneWidget);
      expect(find.text('¥8.80'), findsOneWidget);
      expect(find.text('恭喜发财'), findsOneWidget);
      expect(find.text('领取'), findsNothing);
      expect(find.text('退回'), findsOneWidget);
    });

    testWidgets('已领取待打款 + 管理员：显示执行打款；未配置渠道时置灰', (tester) async {
      final mock = MockClient((request) async {
        return http.Response(
          jsonEncode({'data': {}}),
          200,
          headers: {'content-type': 'application/json'},
        );
      });
      await tester.pumpWidget(
        MaterialApp(
          theme: appTheme(),
          home: Scaffold(
            body: ChatTransferCard(
              api: makeApi(mock),
              transfer: ChatTransfer.fromJson(transferJson(status: 'claimed')),
              myName: '客服小聚',
              isAdmin: true,
              payConfigured: false,
            ),
          ),
        ),
      );
      expect(find.text('已领取待打款'), findsOneWidget);
      final button = tester.widget<ButtonStyleButton>(buttonWithLabel('执行打款'));
      expect(button.onPressed, isNull);
      expect(find.text('未配置支付渠道，无法打款'), findsOneWidget);
    });

    testWidgets('打款失败卡片展示失败原因', (tester) async {
      final mock = MockClient((request) async {
        return http.Response(
          jsonEncode({'data': {}}),
          200,
          headers: {'content-type': 'application/json'},
        );
      });
      final json = transferJson(status: 'failed');
      json['failureReason'] = '商户余额不足';
      await tester.pumpWidget(
        MaterialApp(
          theme: appTheme(),
          home: Scaffold(
            body: ChatTransferCard(
              api: makeApi(mock),
              transfer: ChatTransfer.fromJson(json),
              myName: '客服小聚',
              isAdmin: true,
              payConfigured: true,
            ),
          ),
        ),
      );
      expect(find.text('打款失败'), findsOneWidget);
      expect(find.text('失败原因：商户余额不足'), findsOneWidget);
    });
  });

  group('TransferEntryButtons', () {
    testWidgets('未配置支付渠道时入口置灰、点击无回调', (tester) async {
      var called = false;
      await tester.pumpWidget(
        MaterialApp(
          theme: appTheme(),
          home: Scaffold(
            body: TransferEntryButtons(
              payConfigured: false,
              onSend: (_) => called = true,
            ),
          ),
        ),
      );
      final transferButton = tester.widget<ButtonStyleButton>(
        buttonWithLabel('转账'),
      );
      final redpacketButton = tester.widget<ButtonStyleButton>(
        buttonWithLabel('红包'),
      );
      expect(transferButton.onPressed, isNull);
      expect(redpacketButton.onPressed, isNull);
      await tester.tap(find.text('转账'));
      await tester.pump();
      expect(called, isFalse);
    });

    testWidgets('已配置时点击回调 kind', (tester) async {
      String? got;
      await tester.pumpWidget(
        MaterialApp(
          theme: appTheme(),
          home: Scaffold(
            body: TransferEntryButtons(
              payConfigured: true,
              onSend: (kind) => got = kind,
            ),
          ),
        ),
      );
      await tester.tap(find.text('红包'));
      await tester.pump();
      expect(got, 'redpacket');
    });
  });

  group('PrimaryButton（主按钮 48px）', () {
    test('高度为 48px、主蓝 #2563eb（不用合从 #2f6fe4）', () {
      expect(kPrimaryButtonHeight, 48.0);
      expect(AppColors.primary, const Color(0xFF2563EB));
    });

    testWidgets('渲染高度 48px、点击回调', (tester) async {
      var tapped = false;
      await tester.pumpWidget(
        MaterialApp(
          theme: appTheme(),
          home: Scaffold(
            body: PrimaryButton(
              onPressed: () => tapped = true,
              child: const Text('确认发送'),
            ),
          ),
        ),
      );
      final size = tester.getSize(buttonWithLabel('确认发送'));
      expect(size.height, 48.0);
      await tester.tap(buttonWithLabel('确认发送'));
      expect(tapped, isTrue);
    });

    testWidgets('onPressed 为 null 时置灰', (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          theme: appTheme(),
          home: const Scaffold(
            body: PrimaryButton(onPressed: null, child: Text('发送')),
          ),
        ),
      );
      final button = tester.widget<ButtonStyleButton>(buttonWithLabel('发送'));
      expect(button.onPressed, isNull);
    });
  });

  group('VoiceCallButton / VideoCallButton（独立通话按钮）', () {
    testWidgets('可用时点击回调', (tester) async {
      var voiceTapped = false;
      var videoTapped = false;
      await tester.pumpWidget(
        MaterialApp(
          theme: appTheme(),
          home: Scaffold(
            body: Row(
              children: [
                VoiceCallButton(onPressed: () => voiceTapped = true),
                VideoCallButton(onPressed: () => videoTapped = true),
              ],
            ),
          ),
        ),
      );
      await tester.tap(find.byIcon(Icons.phone_outlined));
      await tester.tap(find.byIcon(Icons.videocam_outlined));
      expect(voiceTapped, isTrue);
      expect(videoTapped, isTrue);
    });

    testWidgets('不可用时置灰、悬停提示原因', (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          theme: appTheme(),
          home: Scaffold(
            body: VoiceCallButton(
              enabled: false,
              disabledReason: '请先选择一个会话',
              onPressed: () {},
            ),
          ),
        ),
      );
      final button = tester.widget<IconButton>(find.byType(IconButton));
      expect(button.onPressed, isNull);
      expect(find.byTooltip('请先选择一个会话'), findsOneWidget);
    });
  });

  group('TransferActionButton / RedpacketActionButton（独立转账红包按钮）', () {
    testWidgets('已配置时点击回调', (tester) async {
      var tapped = false;
      await tester.pumpWidget(
        MaterialApp(
          theme: appTheme(),
          home: Scaffold(
            body: TransferActionButton(
              payConfigured: true,
              onPressed: () => tapped = true,
            ),
          ),
        ),
      );
      await tester.tap(buttonWithLabel('转账'));
      expect(tapped, isTrue);
    });

    testWidgets('未配置时置灰、提示“未配置支付渠道，请先在后台配置”', (tester) async {
      var tapped = false;
      await tester.pumpWidget(
        MaterialApp(
          theme: appTheme(),
          home: Scaffold(
            body: Column(
              children: [
                TransferActionButton(
                  payConfigured: false,
                  onPressed: () => tapped = true,
                ),
                RedpacketActionButton(
                  payConfigured: false,
                  onPressed: () => tapped = true,
                ),
              ],
            ),
          ),
        ),
      );
      final transfer = tester.widget<ButtonStyleButton>(buttonWithLabel('转账'));
      final redpacket = tester.widget<ButtonStyleButton>(buttonWithLabel('红包'));
      expect(transfer.onPressed, isNull);
      expect(redpacket.onPressed, isNull);
      expect(find.byTooltip('未配置支付渠道，请先在后台配置'), findsNWidgets(2));
      await tester.tap(buttonWithLabel('转账'));
      await tester.pump();
      expect(tapped, isFalse);
    });
  });
}
