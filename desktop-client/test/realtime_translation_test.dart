/// 双向实时互译对齐测试（客户端 v0.34.0 候选，对齐
/// 服务端 v4.9.18 候选）：translateMessage 新字段、
/// previewReplyTranslation 预览确认发送、消息机器翻译
/// 标注与原文切换、自动互译明示、未配置/语言不确定
/// 只显示/发送原文、设置开关判脏、判定审计中文标注。
/// 用 MockClient，不联网、不对真实服务端冒烟。
library;

import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:juzhong_kefu/api/actions.dart';
import 'package:juzhong_kefu/api/api_client.dart';
import 'package:juzhong_kefu/api/token_storage.dart';
import 'package:juzhong_kefu/models/models.dart';
import 'package:juzhong_kefu/state/conversation_state.dart';
import 'package:juzhong_kefu/ui/chat/composer.dart';
import 'package:juzhong_kefu/ui/chat/message_bubble.dart';
import 'package:juzhong_kefu/ui/settings/settings_widgets.dart';
import 'package:juzhong_kefu/ui/workbench_advanced.dart';

class _Call {
  const _Call(this.action, this.args);
  final String action;
  final Map<String, dynamic> args;
}

JuzhongApi _api(
  List<_Call> calls, {
  Map<String, Map<String, dynamic>> responses = const {},
}) {
  final client = MockClient((req) async {
    final body = jsonDecode(req.body) as Map<String, dynamic>;
    final action = body['action'] as String;
    final args = body['args'] is Map
        ? Map<String, dynamic>.from(body['args'] as Map)
        : <String, dynamic>{};
    calls.add(_Call(action, args));
    return http.Response(
      jsonEncode({
        'ok': true,
        'data': responses[action] ?? {'ok': true},
      }),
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

const _previewOk = {
  'status': 'ok',
  'translatedText': '返金処理が完了しました',
  'originalText': '退款已处理',
  'sourceLocale': 'zh-CN',
  'targetLocale': 'ja',
  'localeSource': 'window',
  'localeUncertain': false,
  'autoReplyEnabled': false,
  'message': '',
};

Future<ConversationState> _pumpComposer(
  WidgetTester tester,
  List<_Call> calls, {
  required Map<String, Map<String, dynamic>> responses,
  bool autoReply = false,
}) async {
  SharedPreferences.setMockInitialValues({});
  tester.view.physicalSize = const Size(1600, 900);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  final state = ConversationState(
    api: _api(calls, responses: responses),
    myAgentName: '客服A',
  );
  state.selectedId = 5;
  if (autoReply) {
    state.settings = const Settings(translationAutoReplyEnabled: true);
  }
  await tester.pumpWidget(
    MaterialApp(
      home: Scaffold(
        body: Align(
          alignment: Alignment.bottomCenter,
          child: ChatComposer(state: state, enabled: true),
        ),
      ),
    ),
  );
  await tester.pumpAndSettle();
  return state;
}

Map<String, Map<String, dynamic>> _composerResponses(
  Map<String, dynamic> preview,
) => {
  'listScheduledMessages': {'items': <dynamic>[]},
  'previewReplyTranslation': preview,
  'agentSend': {
    'ok': true,
    'delivered': true,
    'translationStatus': 'ok',
    'translationMessage': '',
  },
  'getConversation': {'conversation': null, 'messages': <dynamic>[]},
  'listConversations': {'conversations': <dynamic>[]},
};

void main() {
  group('模型口径（旧服务端缺失兼容）', () {
    test(
      'translateMessage 新字段 localeSource/localeUncertain/machineTranslated',
      () {
        final r = TranslateMessageResult.fromJson(const {
          'status': 'ok',
          'translatedText': '我想退货',
          'targetLocale': 'zh-CN',
          'message': '',
          'sourceLocale': 'ja',
          'cached': false,
          'localeSource': 'text',
          'localeUncertain': false,
          'machineTranslated': true,
        });
        expect(r.isOk, isTrue);
        expect(r.localeSource, 'text');
        expect(r.localeSourceLabel, '按文本识别');
        expect(r.localeUncertain, isFalse);
        expect(r.machineTranslated, isTrue);

        final uncertain = TranslateMessageResult.fromJson(const {
          'status': 'uncertain',
          'translatedText': '',
          'targetLocale': 'zh-CN',
          'message': '访客语言不确定',
          'localeSource': 'uncertain',
          'localeUncertain': true,
          'machineTranslated': false,
        });
        expect(uncertain.isOk, isFalse);
        expect(uncertain.isUncertain, isTrue);
        expect(uncertain.noticeText, contains('只显示原文'));

        final old = TranslateMessageResult.fromJson(const {
          'status': 'not_configured',
          'translatedText': '',
          'targetLocale': 'zh-CN',
          'message': '未配置翻译 Webhook',
        });
        expect(old.localeSource, '');
        expect(old.localeUncertain, isFalse);
        expect(old.machineTranslated, isFalse);
        expect(old.isNotConfigured, isTrue);
        expect(old.noticeText, contains('只显示原文'));
      },
    );

    test('previewReplyTranslation 模型与各状态口径', () {
      final ok = PreviewReplyTranslationResult.fromJson(_previewOk);
      expect(ok.canSendTranslated, isTrue);
      expect(ok.sourceLocaleLabel, '简体中文');
      expect(ok.targetLocaleLabel, '日本語');
      expect(ok.localeSourceLabel, '访客窗口语言');

      for (final status in [
        'disabled',
        'not_configured',
        'failed',
        'uncertain',
        'same_locale',
        'rate_limited',
      ]) {
        final r = PreviewReplyTranslationResult.fromJson({
          'status': status,
          'translatedText': '',
          'originalText': '退款已处理',
          'message': '',
        });
        expect(r.canSendTranslated, isFalse, reason: status);
        expect(r.noticeText, contains('原文'), reason: status);
      }

      final old = PreviewReplyTranslationResult.fromJson(const {});
      expect(old.status, '');
      expect(old.autoReplyEnabled, isFalse);
      expect(old.localeUncertain, isFalse);
    });

    test('消息模型互译字段与旧响应兼容', () {
      final m = Message.fromJson(const {
        'id': 1,
        'conversationId': 5,
        'sender': 'visitor',
        'body': '我想退货',
        'kind': 'text',
        'translationOriginalBody': '返品したいです',
        'translationSourceLocale': 'ja',
        'translationTargetLocale': 'zh-CN',
        'machineTranslated': true,
      });
      expect(m.hasMachineTranslation, isTrue);
      expect(m.hasTranslationOriginal, isTrue);
      expect(m.toJson()['translationOriginalBody'], '返品したいです');
      expect(m.toJson()['machineTranslated'], isTrue);

      final old = Message.fromJson(const {
        'id': 2,
        'conversationId': 5,
        'sender': 'visitor',
        'body': 'hello',
        'kind': 'text',
      });
      expect(old.hasMachineTranslation, isFalse);
      expect(old.hasTranslationOriginal, isFalse);
      expect(old.translationOriginalBody, '');
    });

    test('设置 translationAutoReplyEnabled 解析/带回/判脏清单', () {
      final s = Settings.fromJson(const {'translationAutoReplyEnabled': true});
      expect(s.translationAutoReplyEnabled, isTrue);
      expect(s.toJson()['translationAutoReplyEnabled'], isTrue);
      expect(Settings.fromJson(const {}).translationAutoReplyEnabled, isFalse);
      expect(
        SettingsGroup.basic.draftKeys,
        contains('translationAutoReplyEnabled'),
      );
    });

    test('agentSend 结果 translationStatus/translationMessage', () {
      final r = AgentSendResult.fromJson(const {
        'ok': true,
        'delivered': true,
        'translationStatus': 'not_configured',
        'translationMessage': '未配置实时互译，已按原文发送',
      });
      expect(r.translationStatus, 'not_configured');
      expect(r.translationMessage, contains('按原文发送'));
      final old = AgentSendResult.fromJson(const {
        'ok': true,
        'delivered': true,
      });
      expect(old.translationStatus, '');
      expect(old.translationMessage, '');
    });

    test('判定审计/时间线 translation 中文标注「实时互译」', () {
      final log = AiDecisionLog.fromJson(const {
        'outcome': 'translation',
        'sourceType': 'translation',
      });
      expect(log.isTranslation, isTrue);
      expect(log.outcomeLabel, '实时互译');
      expect(log.sourceTypeLabel, '实时互译');

      final item = AiDecisionChainItem.fromJson(const {
        'kind': 'translation',
        'title': 'translation',
        'detail': 'status=not_configured translation',
        'status': 'translation',
      });
      expect(item.isTranslation, isTrue);
      expect(item.kindLabel, '实时互译');
      expect(item.displayTitle, '实时互译');
      expect(item.displayDetail, contains('实时互译'));
      expect(item.statusLabel, '实时互译');
    });
  });

  group('接口封装参数', () {
    test('previewReplyTranslation 与 agentSend 翻译元数据', () async {
      final calls = <_Call>[];
      final api = _api(
        calls,
        responses: {
          'previewReplyTranslation': _previewOk,
          'agentSend': {
            'ok': true,
            'delivered': true,
            'translationStatus': 'ok',
            'translationMessage': '',
          },
        },
      );
      final preview = await api.previewReplyTranslation(
        conversationId: 5,
        text: '退款已处理',
      );
      expect(preview.isOk, isTrue);
      expect(calls.last.action, 'previewReplyTranslation');
      expect(calls.last.args, {'conversationId': 5, 'text': '退款已处理'});

      await api.agentSend(
        conversationId: 5,
        body: preview.translatedText,
        translationOriginalBody: preview.originalText,
        translationSourceLocale: preview.sourceLocale,
        translationTargetLocale: preview.targetLocale,
        translationConfirmed: true,
      );
      expect(calls.last.action, 'agentSend');
      expect(calls.last.args['body'], '返金処理が完了しました');
      expect(calls.last.args['translationOriginalBody'], '退款已处理');
      expect(calls.last.args['translationSourceLocale'], 'zh-CN');
      expect(calls.last.args['translationTargetLocale'], 'ja');
      expect(calls.last.args['translationConfirmed'], isTrue);

      // 不带翻译参数时请求与旧版一致（不带空字段）。
      await api.agentSend(conversationId: 5, body: '您好');
      expect(calls.last.args.containsKey('translationConfirmed'), isFalse);
      expect(calls.last.args.containsKey('translationOriginalBody'), isFalse);
    });
  });

  group('工作台展示', () {
    testWidgets('访客译文消息标注机器翻译并可切换原文/译文', (tester) async {
      await tester.pumpWidget(
        const MaterialApp(
          home: Scaffold(
            body: MessageBubble(
              message: Message(
                id: 1,
                conversationId: 5,
                sender: 'visitor',
                body: '我想退货',
                translationOriginalBody: '返品したいです',
                translationSourceLocale: 'ja',
                translationTargetLocale: 'zh-CN',
                machineTranslated: true,
              ),
              isMine: false,
              avatarName: '访客甲',
            ),
          ),
        ),
      );
      expect(find.text('机器翻译'), findsOneWidget);
      expect(find.textContaining('日本語 → 简体中文'), findsOneWidget);
      expect(find.text('我想退货'), findsOneWidget);
      await tester.tap(find.text('查看原文'));
      await tester.pumpAndSettle();
      expect(find.text('返品したいです'), findsOneWidget);
      await tester.tap(find.text('查看译文'));
      await tester.pumpAndSettle();
      expect(find.text('我想退货'), findsOneWidget);
    });

    testWidgets('客服译文消息同样可查看原文', (tester) async {
      await tester.pumpWidget(
        const MaterialApp(
          home: Scaffold(
            body: MessageBubble(
              message: Message(
                id: 2,
                conversationId: 5,
                sender: 'agent',
                body: '返金処理が完了しました',
                translationOriginalBody: '退款已处理',
                translationSourceLocale: 'zh-CN',
                translationTargetLocale: 'ja',
                machineTranslated: true,
              ),
              isMine: true,
              avatarName: '客服A',
            ),
          ),
        ),
      );
      expect(find.text('机器翻译'), findsOneWidget);
      await tester.tap(find.text('查看原文'));
      await tester.pumpAndSettle();
      expect(find.text('退款已处理'), findsOneWidget);
    });

    testWidgets('翻译弹窗语言不确定明示只显示原文', (tester) async {
      final calls = <_Call>[];
      await tester.pumpWidget(
        MaterialApp(
          home: Builder(
            builder: (ctx) => Scaffold(
              body: TextButton(
                onPressed: () => showTranslateDialog(
                  ctx,
                  api: _api(
                    calls,
                    responses: {
                      'translateMessage': {
                        'status': 'uncertain',
                        'translatedText': '',
                        'targetLocale': 'zh-CN',
                        'message': '访客语言不确定，未翻译',
                        'sourceLocale': '',
                        'localeSource': 'uncertain',
                        'localeUncertain': true,
                        'machineTranslated': false,
                      },
                    },
                  ),
                  conversationId: 5,
                  message: const Message(
                    id: 11,
                    conversationId: 5,
                    body: 'ok 👍',
                  ),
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
      expect(find.textContaining('语言不确定'), findsWidgets);
      expect(find.textContaining('只显示原文'), findsOneWidget);
    });

    testWidgets('翻译弹窗未配置实时互译明示只显示原文', (tester) async {
      final calls = <_Call>[];
      await tester.pumpWidget(
        MaterialApp(
          home: Builder(
            builder: (ctx) => Scaffold(
              body: TextButton(
                onPressed: () => showTranslateDialog(
                  ctx,
                  api: _api(
                    calls,
                    responses: {
                      'translateMessage': {
                        'status': 'not_configured',
                        'translatedText': '',
                        'targetLocale': 'zh-CN',
                        'message': '未配置实时互译，消息按原文显示',
                        'sourceLocale': 'ja',
                        'localeSource': 'window',
                        'localeUncertain': false,
                        'machineTranslated': false,
                      },
                    },
                  ),
                  conversationId: 5,
                  message: const Message(
                    id: 11,
                    conversationId: 5,
                    body: '返品したいです',
                  ),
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
      expect(find.textContaining('未配置实时互译'), findsOneWidget);
      expect(find.textContaining('原文'), findsWidgets);
    });
  });

  group('回复区预览确认发送', () {
    testWidgets('预览后确认发送译文带元数据与 translationConfirmed', (tester) async {
      final calls = <_Call>[];
      await _pumpComposer(
        tester,
        calls,
        responses: _composerResponses(_previewOk),
      );
      await tester.enterText(find.byType(TextField).first, '退款已处理');
      await tester.pumpAndSettle();
      await tester.tap(find.text('译成访客语言'));
      await tester.pumpAndSettle();
      expect(find.text('译成访客语言预览'), findsOneWidget);
      expect(find.textContaining('机器翻译'), findsOneWidget);
      final previewCall = calls.firstWhere(
        (c) => c.action == 'previewReplyTranslation',
      );
      expect(previewCall.args, {'conversationId': 5, 'text': '退款已处理'});

      await tester.tap(find.text('确认发送译文'));
      await tester.pumpAndSettle();
      final send = calls.firstWhere((c) => c.action == 'agentSend');
      expect(send.args['body'], '返金処理が完了しました');
      expect(send.args['translationOriginalBody'], '退款已处理');
      expect(send.args['translationSourceLocale'], 'zh-CN');
      expect(send.args['translationTargetLocale'], 'ja');
      expect(send.args['translationConfirmed'], isTrue);
    });

    testWidgets('预览取消不发送且保留输入', (tester) async {
      final calls = <_Call>[];
      await _pumpComposer(
        tester,
        calls,
        responses: _composerResponses(_previewOk),
      );
      await tester.enterText(find.byType(TextField).first, '退款已处理');
      await tester.pumpAndSettle();
      await tester.tap(find.text('译成访客语言'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('取消'));
      await tester.pumpAndSettle();
      expect(calls.where((c) => c.action == 'agentSend'), isEmpty);
      expect(find.text('退款已处理'), findsOneWidget);
    });

    testWidgets('未配置实时互译预览如实提示且可发送原文', (tester) async {
      final calls = <_Call>[];
      await _pumpComposer(
        tester,
        calls,
        responses: _composerResponses(const {
          'status': 'not_configured',
          'translatedText': '',
          'originalText': '退款已处理',
          'sourceLocale': 'zh-CN',
          'targetLocale': 'ja',
          'localeSource': 'window',
          'localeUncertain': false,
          'autoReplyEnabled': false,
          'message': '未配置实时互译，未生成译文',
        }),
      );
      await tester.enterText(find.byType(TextField).first, '退款已处理');
      await tester.pumpAndSettle();
      await tester.tap(find.text('译成访客语言'));
      await tester.pumpAndSettle();
      expect(find.textContaining('未配置实时互译'), findsOneWidget);
      expect(find.text('确认发送译文'), findsNothing);
      await tester.tap(find.text('发送原文'));
      await tester.pumpAndSettle();
      final send = calls.firstWhere((c) => c.action == 'agentSend');
      expect(send.args['body'], '退款已处理');
      expect(send.args.containsKey('translationConfirmed'), isFalse);
    });

    testWidgets('语言不确定预览如实提示且可发送原文', (tester) async {
      final calls = <_Call>[];
      await _pumpComposer(
        tester,
        calls,
        responses: _composerResponses(const {
          'status': 'uncertain',
          'translatedText': '',
          'originalText': '退款已处理',
          'sourceLocale': 'zh-CN',
          'targetLocale': '',
          'localeSource': 'uncertain',
          'localeUncertain': true,
          'autoReplyEnabled': false,
          'message': '访客语言不确定，未生成译文',
        }),
      );
      await tester.enterText(find.byType(TextField).first, '退款已处理');
      await tester.pumpAndSettle();
      await tester.tap(find.text('译成访客语言'));
      await tester.pumpAndSettle();
      expect(find.textContaining('语言不确定'), findsWidgets);
      expect(find.text('确认发送译文'), findsNothing);
      expect(find.text('发送原文'), findsOneWidget);
    });

    testWidgets('自动互译开启时回复区明示条', (tester) async {
      final calls = <_Call>[];
      await _pumpComposer(
        tester,
        calls,
        responses: _composerResponses(_previewOk),
        autoReply: true,
      );
      expect(find.textContaining('自动互译已开启，回复将自动译成访客语言'), findsOneWidget);
    });
  });
}
