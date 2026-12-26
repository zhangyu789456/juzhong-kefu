/// 翻译源语言/缓存对齐测试（客户端 v0.27.0 候选，对齐服务端
/// v4.9.11 候选）：sourceLocale/cached 模型口径、弹窗展示源语言
/// 与译文缓存标注、未配置如实显示识别源语言。用 MockClient，不联网。
library;

import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:juzhong_kefu/api/actions.dart';
import 'package:juzhong_kefu/api/api_client.dart';
import 'package:juzhong_kefu/api/token_storage.dart';
import 'package:juzhong_kefu/models/message.dart';
import 'package:juzhong_kefu/models/workbench_advanced.dart';
import 'package:juzhong_kefu/ui/workbench_advanced.dart';

JuzhongApi _api(Map<String, dynamic> result) {
  final client = MockClient((req) async {
    return http.Response(
      jsonEncode({'ok': true, 'data': result}),
      200,
      headers: {'content-type': 'application/json'},
    );
  });
  return JuzhongApi(
    ApiClient(
      baseUrl: 'http://localhost:9',
      tokenStorage: InMemoryTokenStorage(),
      httpClient: client,
    ),
  );
}

Future<void> _openAndTranslate(
  WidgetTester tester,
  Map<String, dynamic> result,
) async {
  await tester.pumpWidget(
    MaterialApp(
      home: Builder(
        builder: (ctx) => Scaffold(
          body: TextButton(
            onPressed: () => showTranslateDialog(
              ctx,
              api: _api(result),
              conversationId: 5,
              message: const Message(id: 11, conversationId: 5, body: '返品したいです'),
            ),
            child: const Text('打开'),
          ),
        ),
      ),
    ),
  );
  await tester.tap(find.text('打开'));
  await tester.pumpAndSettle();
  await tester.tap(find.widgetWithText(FilledButton, '翻译'));
  await tester.pumpAndSettle();
}

void main() {
  test('模型解析 sourceLocale/cached，旧响应缺失按空/false', () {
    final r = TranslateMessageResult.fromJson(const {
      'status': 'ok',
      'translatedText': '我想退货',
      'targetLocale': 'zh-CN',
      'message': '',
      'sourceLocale': 'ja',
      'cached': true,
    });
    expect(r.isOk, isTrue);
    expect(r.sourceLocale, 'ja');
    expect(r.sourceLocaleLabel, '日本語');
    expect(r.cached, isTrue);

    final old = TranslateMessageResult.fromJson(const {
      'status': 'disabled',
      'translatedText': '',
      'targetLocale': 'zh-CN',
      'message': '未开启',
    });
    expect(old.sourceLocale, '');
    expect(old.cached, isFalse);
  });

  testWidgets('弹窗展示源语言与译文缓存标注', (tester) async {
    await _openAndTranslate(tester, const {
      'status': 'ok',
      'translatedText': '我想退货',
      'targetLocale': 'zh-CN',
      'message': '',
      'sourceLocale': 'ja',
      'cached': true,
    });
    expect(find.textContaining('源语言：日本語'), findsOneWidget);
    expect(find.textContaining('译文缓存'), findsOneWidget);
    expect(find.text('我想退货'), findsOneWidget);
  });

  testWidgets('未配置如实显示服务端原话与识别源语言，不编造译文', (tester) async {
    await _openAndTranslate(tester, const {
      'status': 'not_configured',
      'translatedText': '',
      'targetLocale': 'zh-CN',
      'message': '双向翻译已开启但未配置翻译 Webhook，消息按原文显示',
      'sourceLocale': 'ja',
      'cached': false,
    });
    expect(find.textContaining('未配置翻译 Webhook'), findsOneWidget);
    expect(find.textContaining('识别源语言：日本語'), findsOneWidget);
    expect(find.textContaining('译文缓存'), findsNothing);
  });
}
