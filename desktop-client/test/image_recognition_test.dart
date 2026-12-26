/// 看图片办事安全版对齐测试（客户端 v0.33.0 候选对齐
/// 服务端 v4.9.17 候选，未推送）：消息识别摘要字段
/// （ocrSummary/ocrSourceLabel/ocrHighlights/
/// ocrActionCardIds）解析与旧响应兼容、非接待恒空
/// 不展示、摘要/未配置/失败气泡渲染与重新提取入口、
/// 动作卡 origin/originLabel/sourceMessageId 与
/// 「图片识别」徽标（待确认沿用确认/拒绝、只读卡
/// 无按钮）、判定审计 outcome=image_recognition /
/// sourceType=image_ocr 与判定链 kind=
/// image_recognition 中文展示、extractImageText
/// 摘要响应与 sendImageMessage ocrStatus=failed。
/// 用 MockClient，不联网。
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
import 'package:juzhong_kefu/theme/app_theme.dart';
import 'package:juzhong_kefu/ui/chat/ai_action_cards_section.dart';
import 'package:juzhong_kefu/ui/chat/ai_decision_section.dart';
import 'package:juzhong_kefu/ui/chat/message_bubble.dart';

http.Response _ok(Map<String, dynamic> data) => http.Response(
  jsonEncode({'data': data}),
  200,
  headers: {'content-type': 'application/json'},
);

JuzhongApi _apiWith(MockClient mock) => JuzhongApi(
  ApiClient(
    baseUrl: 'https://kefu.example.com',
    tokenStorage: InMemoryTokenStorage(),
    httpClient: mock,
  ),
);

Map<String, dynamic> _imageCard({
  int id = 11,
  String actionType = 'create_ticket',
  String actionLabel = '建工单',
  String status = 'pending',
}) => {
  'id': id,
  'conversationId': 7,
  'visitorMessageId': 31,
  'actionType': actionType,
  'actionLabel': actionLabel,
  'customerInfoFields': [],
  'status': status,
  'queryStatus': actionType == 'query_order_logistics' ? 'success' : '',
  'toolKind': actionType == 'query_order_logistics' ? 'http' : '',
  'toolName': actionType == 'query_order_logistics' ? '查订单物流' : '',
  'queryKind': actionType == 'query_order_logistics' ? 'order' : '',
  'maskedOrderNo': actionType == 'query_order_logistics' ? 'JZ****17' : '',
  'maskedTrackingNo': '',
  'resultSummary': actionType == 'query_order_logistics' ? '订单状态：已发货' : '',
  'paramSummary': '新建工单「设备故障退款」（优先级：普通，关联本会话，图片识别）',
  'basis': '图片识别文字命中本地规则「故障/退款/投诉建工单」（故障）',
  'riskNote': '将新建工单并关联本会话；未确认不执行。识别文字可能有误，确认前请对照原图核对。',
  'sourceType': 'image_ocr',
  'sourceLabel': '图片识别（OCR Webhook 识别文字，本地规则提议，非 AI 生成）',
  'origin': 'image_ocr',
  'originLabel': '图片识别',
  'sourceMessageId': 31,
  'decidedBy': '',
  'decidedAt': null,
  'executedResult': '',
  'failureReason': '',
  'recoveredCount': 0,
  'lastRecoveredAt': null,
  'createdAt': '2026-12-23T05:00:00.000Z',
};

void main() {
  group('图片识别模型解析与旧响应兼容', () {
    test('消息识别摘要字段解析（脱敏要点/来源/高亮/关联卡）', () {
      final m = Message.fromJson({
        'id': 31,
        'conversationId': 7,
        'sender': 'visitor',
        'kind': 'image',
        'imageUrl': '/blobs/chat/a.png',
        'ocrText': '订单号 JZ202612170017 手机号 13800008517 设备故障要退款',
        'ocrStatus': 'done',
        'ocrAt': '2026-12-23T05:00:00.000Z',
        'ocrSummary': '订单号 JZ****17 手机号 138****8517 设备故障要退款',
        'ocrSourceLabel': 'OCR Webhook',
        'ocrHighlights': ['订单号 JZ****17', '手机号 138****8517'],
        'ocrActionCardIds': [11, 12],
      });
      expect(m.ocrSummary, contains('JZ****17'));
      expect(m.ocrSourceLabel, 'OCR Webhook');
      expect(m.ocrHighlights, ['订单号 JZ****17', '手机号 138****8517']);
      expect(m.ocrActionCardIds, [11, 12]);
      expect(m.ocrAt, isNotNull);
      expect(m.hasOcrSummary, isTrue);
      expect(m.canReExtractOcr, isFalse);
      expect(m.ocrActionCardsLine, contains('编号 11、12'));
      expect(m.toJson()['ocrActionCardIds'], [11, 12]);
    });

    test('旧服务端缺失摘要字段按空字符串/空数组兼容', () {
      final m = Message.fromJson({
        'id': 31,
        'conversationId': 7,
        'sender': 'visitor',
        'kind': 'image',
        'imageUrl': '/blobs/chat/a.png',
        'ocrText': '订单号 12345',
        'ocrStatus': 'done',
      });
      expect(m.ocrSummary, '');
      expect(m.ocrSourceLabel, '');
      expect(m.ocrHighlights, isEmpty);
      expect(m.ocrActionCardIds, isEmpty);
      expect(m.ocrAt, isNull);
      expect(m.hasOcrSummary, isFalse);
    });

    test('非接待恒空：摘要字段全空不展示，未配置/失败可重新提取', () {
      final empty = Message.fromJson({
        'id': 31,
        'conversationId': 7,
        'sender': 'visitor',
        'kind': 'image',
        'ocrText': '',
        'ocrStatus': '',
        'ocrSummary': '',
        'ocrSourceLabel': '',
        'ocrHighlights': [],
        'ocrActionCardIds': [],
      });
      expect(empty.hasOcrSummary, isFalse);

      final notConfigured = Message.fromJson({
        'id': 32,
        'conversationId': 7,
        'sender': 'visitor',
        'kind': 'image',
        'ocrStatus': 'not_configured',
        'ocrSummary': '未配置图片识别，请人工查看原图',
        'ocrSourceLabel': '未配置',
        'ocrHighlights': [],
        'ocrActionCardIds': [],
      });
      expect(notConfigured.isOcrNotConfigured, isTrue);
      expect(notConfigured.canReExtractOcr, isTrue);
      expect(notConfigured.ocrSummary, contains('请人工查看原图'));

      final failed = Message.fromJson({
        'id': 33,
        'conversationId': 7,
        'sender': 'visitor',
        'kind': 'image',
        'ocrStatus': 'failed',
        'ocrSummary': '图片识别失败，可重新提取或人工查看原图',
        'ocrSourceLabel': 'OCR Webhook',
      });
      expect(failed.isOcrFailed, isTrue);
      expect(failed.canReExtractOcr, isTrue);
    });

    test('extractImageText 摘要响应解析与旧响应兼容', () async {
      final api = _apiWith(
        MockClient((request) async {
          final body = jsonDecode(request.body) as Map<String, dynamic>;
          expect(body['action'], 'extractImageText');
          return _ok({
            'status': 'done',
            'ocrText': '订单号 JZ202612170017',
            'message': '图片文字已提取',
            'ocrSummary': '订单号 JZ****17',
            'ocrSourceLabel': 'OCR Webhook',
            'ocrHighlights': ['订单号 JZ****17'],
            'ocrActionCardIds': [11],
          });
        }),
      );
      final r = await api.extractImageText(conversationId: 7, messageId: 31);
      expect(r.ocrSummary, '订单号 JZ****17');
      expect(r.ocrSourceLabel, 'OCR Webhook');
      expect(r.ocrHighlights, ['订单号 JZ****17']);
      expect(r.ocrActionCardIds, [11]);

      final old = ExtractImageTextResult.fromJson({
        'status': 'not_configured',
        'ocrText': '',
        'message': '图片文字提取未配置 OCR Webhook 地址，未提取',
      });
      expect(old.ocrSummary, '');
      expect(old.ocrHighlights, isEmpty);
      expect(old.ocrActionCardIds, isEmpty);
    });

    test('sendImageMessage ocrStatus 新增 failed 与旧响应兼容', () {
      final failed = SendImageResult.fromJson({
        'ok': true,
        'messageId': 31,
        'imageUrl': '/blobs/chat/a.png',
        'ocrStatus': 'failed',
      });
      expect(failed.ocrStatus, 'failed');
      expect(failed.ocrStatusLabel, contains('重新提取'));
      final notConfigured = SendImageResult.fromJson({
        'ok': true,
        'messageId': 32,
        'imageUrl': '/blobs/chat/b.png',
        'ocrStatus': 'not_configured',
      });
      expect(notConfigured.ocrStatusLabel, contains('请人工查看原图'));
      final old = SendImageResult.fromJson({
        'ok': true,
        'messageId': 33,
        'imageUrl': 'sticker:happy',
      });
      expect(old.ocrStatus, '');
      expect(old.ocrStatusLabel, '');
    });

    test('动作卡 origin 解析：图片卡/访客卡/旧响应默认访客消息', () {
      final image = AiActionCard.fromJson(_imageCard());
      expect(image.origin, 'image_ocr');
      expect(image.originLabel, '图片识别');
      expect(image.displayOriginLabel, '图片识别');
      expect(image.sourceMessageId, 31);
      expect(image.isImageOcr, isTrue);
      expect(image.originBadgeLine, '图片识别 · 关联图片消息 #31');
      expect(image.displaySourceLabel, contains('OCR Webhook 识别文字'));
      expect(image.canDecide, isTrue);

      final visitor = AiActionCard.fromJson({
        ..._imageCard(id: 12),
        'sourceType': 'local_rule',
        'sourceLabel': '本地规则识别（非 AI 生成）',
        'origin': 'visitor_message',
        'originLabel': '访客消息',
        'sourceMessageId': 41,
      });
      expect(visitor.isImageOcr, isFalse);
      expect(visitor.displayOriginLabel, '访客消息');
      expect(visitor.originBadgeLine, '');

      final oldJson = _imageCard(id: 13)
        ..remove('origin')
        ..remove('originLabel')
        ..remove('sourceMessageId')
        ..['sourceType'] = 'local_rule'
        ..['sourceLabel'] = '本地规则识别（非 AI 生成）';
      final old = AiActionCard.fromJson(oldJson);
      expect(old.origin, 'visitor_message');
      expect(old.displayOriginLabel, '访客消息');
      expect(old.sourceMessageId, 0);
      expect(old.isImageOcr, isFalse);

      // origin 缺失但 sourceType=image_ocr 时按图片卡认（同服务端）。
      final bySourceType = AiActionCard.fromJson(
        _imageCard(id: 14)
          ..remove('origin')
          ..remove('originLabel')
          ..remove('sourceMessageId'),
      );
      expect(bySourceType.origin, 'image_ocr');
      expect(bySourceType.isImageOcr, isTrue);
      expect(bySourceType.originBadgeLine, '图片识别 · 关联图片消息 #31');

      // 图片识别只读卡（查订单物流）不可确认/拒绝。
      final readonly = AiActionCard.fromJson(
        _imageCard(
          id: 15,
          actionType: 'query_order_logistics',
          actionLabel: '查订单物流',
          status: 'executed',
        ),
      );
      expect(readonly.isImageOcr, isTrue);
      expect(readonly.isReadOnly, isTrue);
      expect(readonly.canDecide, isFalse);
    });

    test('审计与判定链图片识别中文标注', () {
      final log = AiDecisionLog.fromJson({
        'id': 51,
        'visitorMessageId': 31,
        'outcome': 'image_recognition',
        'sourceType': 'image_ocr',
        'sourceRef': '图片识别 status=done；生成动作卡 2 张',
        'confidence': '',
        'toolName': 'ocr_webhook',
        'toolStatus': 'success',
        'modelStatus': 'not_called',
        'createdAt': '2026-12-23T05:00:00.000Z',
      });
      expect(log.isImageRecognition, isTrue);
      expect(log.isActionCard, isFalse);
      expect(log.outcomeLabel, '图片识别');
      expect(log.sourceTypeLabel, '图片识别（OCR Webhook）');
      expect(log.toolNameLabel, '图片识别 Webhook');
      expect(log.toolLabel, contains('图片识别 Webhook'));

      final item = AiDecisionChainItem.fromJson({
        'key': 'image_recognition:51',
        'kind': 'image_recognition',
        'at': '2026-12-23T05:00:00.000Z',
        'title': '图片识别',
        'detail': '依据：图片识别 status=done；工具调用成功：ocr_webhook',
        'sourceLabel': '图片识别（OCR Webhook） · 未调用大模型（本地规则/审计记录）',
        'confidence': '',
        'reason': '',
        'status': 'image_recognition',
        'refId': 51,
      });
      expect(item.isImageRecognition, isTrue);
      expect(item.kindLabel, '图片识别');
      expect(item.displayTitle, '图片识别');
      expect(item.statusLabel, '图片识别');
      expect(item.displayDetail, contains('图片识别 Webhook'));
      expect(item.displayDetail, isNot(contains('ocr_webhook')));
    });
  });

  group('图片识别摘要气泡渲染', () {
    Future<void> pumpBubble(
      WidgetTester tester,
      Message message, {
      VoidCallback? onExtract,
    }) async {
      await tester.pumpWidget(
        MaterialApp(
          theme: appTheme(),
          home: Scaffold(
            body: SingleChildScrollView(
              child: MessageBubble(
                message: message,
                isMine: false,
                avatarName: '访客甲',
                displayImageUrl: 'https://kefu.example.com/blobs/a.png',
                onExtractImageText: onExtract,
              ),
            ),
          ),
        ),
      );
      await tester.pump();
    }

    testWidgets('已识别：脱敏要点/高亮/来源/关联卡/原文对照', (tester) async {
      await pumpBubble(
        tester,
        const Message(
          id: 31,
          conversationId: 7,
          sender: 'visitor',
          kind: 'image',
          imageUrl: '/blobs/chat/a.png',
          ocrText: '订单号 JZ202612170017 设备故障要退款',
          ocrStatus: 'done',
          ocrSummary: '订单号 JZ****17 设备故障要退款',
          ocrSourceLabel: 'OCR Webhook',
          ocrHighlights: ['订单号 JZ****17', '手机号 138****8517'],
          ocrActionCardIds: [11, 12],
        ),
        onExtract: () {},
      );
      expect(find.text('图片识别 · 来源：OCR Webhook'), findsOneWidget);
      expect(find.textContaining('识别摘要（脱敏）：订单号 JZ****17'), findsOneWidget);
      expect(find.text('订单号 JZ****17'), findsOneWidget);
      expect(find.text('手机号 138****8517'), findsOneWidget);
      expect(find.textContaining('脱敏展示，原文不进摘要'), findsOneWidget);
      expect(find.textContaining('已生成图片识别动作卡 2 张'), findsOneWidget);
      expect(find.textContaining('编号 11、12'), findsOneWidget);
      expect(find.textContaining('识别原文（对照原图核对）'), findsOneWidget);
      // 已完成不给重新提取按钮，避免重复调用 OCR Webhook。
      expect(find.text('重新提取'), findsNothing);
    });

    testWidgets('未配置：如实提示人工查看原图，可重新提取', (tester) async {
      var extracted = 0;
      await pumpBubble(
        tester,
        const Message(
          id: 32,
          conversationId: 7,
          sender: 'visitor',
          kind: 'image',
          imageUrl: '/blobs/chat/b.png',
          ocrStatus: 'not_configured',
          ocrSummary: '未配置图片识别，请人工查看原图',
          ocrSourceLabel: '未配置',
        ),
        onExtract: () => extracted++,
      );
      expect(find.text('图片识别 · 来源：未配置'), findsOneWidget);
      expect(find.text('未配置图片识别，请人工查看原图'), findsOneWidget);
      await tester.tap(find.text('重新提取'));
      expect(extracted, 1);
    });

    testWidgets('失败：明示可重新提取并走现有入口', (tester) async {
      var extracted = 0;
      await pumpBubble(
        tester,
        const Message(
          id: 33,
          conversationId: 7,
          sender: 'visitor',
          kind: 'image',
          imageUrl: '/blobs/chat/c.png',
          ocrStatus: 'failed',
          ocrSummary: '图片识别失败，可重新提取或人工查看原图',
          ocrSourceLabel: 'OCR Webhook',
        ),
        onExtract: () => extracted++,
      );
      expect(find.text('图片识别失败，可重新提取或人工查看原图'), findsOneWidget);
      await tester.tap(find.text('重新提取'));
      expect(extracted, 1);
    });

    testWidgets('非接待恒空与旧服务端：不展示摘要区，旧文案兜底', (tester) async {
      await pumpBubble(
        tester,
        const Message(
          id: 34,
          conversationId: 7,
          sender: 'visitor',
          kind: 'image',
          imageUrl: '/blobs/chat/d.png',
        ),
        onExtract: () {},
      );
      expect(find.textContaining('图片识别'), findsNothing);
      expect(find.text('重新提取'), findsNothing);

      await pumpBubble(
        tester,
        const Message(
          id: 35,
          conversationId: 7,
          sender: 'visitor',
          kind: 'image',
          imageUrl: '/blobs/chat/e.png',
          ocrText: '订单号 12345',
          ocrStatus: 'done',
        ),
        onExtract: () {},
      );
      expect(find.text('图片文字：订单号 12345'), findsOneWidget);
      expect(find.textContaining('识别摘要'), findsNothing);
    });
  });

  group('图片识别动作卡与判定时间线渲染', () {
    testWidgets('图片待确认卡徽标+确认沿用现有逻辑，只读卡无按钮', (tester) async {
      final calls = <String>[];
      var decided = false;
      final api = _apiWith(
        MockClient((request) async {
          final body = jsonDecode(request.body) as Map<String, dynamic>;
          final action = body['action'] as String;
          calls.add(action);
          if (action == 'listAiActionCards') {
            return _ok({
              'items': [
                _imageCard(status: decided ? 'executed' : 'pending'),
                _imageCard(
                  id: 12,
                  actionType: 'query_order_logistics',
                  actionLabel: '查订单物流',
                  status: 'executed',
                ),
              ],
              'pendingCount': decided ? 0 : 1,
              'note':
                  'origin=image_ocr 为图片识别卡（sourceMessageId 关联图片消息），'
                  'origin=visitor_message 为访客文本卡。',
            });
          }
          decided = true;
          return _ok({
            'ok': true,
            'card': _imageCard(status: 'executed'),
            'message': '已建工单 #9',
          });
        }),
      );
      await tester.pumpWidget(
        MaterialApp(
          theme: appTheme(),
          home: Scaffold(
            body: AiActionCardsSection(api: api, conversationId: 7),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('图片识别 · 关联图片消息 #31'), findsNWidgets(2));
      expect(
        find.text('图片识别（OCR Webhook 识别文字，本地规则提议，非 AI 生成）'),
        findsNWidgets(2),
      );
      // 只读查订单物流卡不给按钮，待确认建工单卡才给。
      expect(find.text('确认执行'), findsOneWidget);
      expect(find.text('拒绝（不执行）'), findsOneWidget);

      await tester.tap(find.text('确认执行'));
      await tester.pumpAndSettle();
      expect(calls, [
        'listAiActionCards',
        'confirmAiActionCard',
        'listAiActionCards',
      ]);
      expect(find.text('已建工单 #9'), findsOneWidget);
      expect(find.text('确认执行'), findsNothing);
    });

    testWidgets('判定时间线展示图片识别条目', (tester) async {
      final api = _apiWith(
        MockClient((request) async {
          final body = jsonDecode(request.body) as Map<String, dynamic>;
          expect(body['action'], 'getAiDecisionChain');
          return _ok({
            'items': [
              {
                'key': 'image_recognition:51',
                'kind': 'image_recognition',
                'at': '2026-12-23T05:00:00.000Z',
                'title': '图片识别',
                'detail': '依据：图片识别 status=done；工具调用成功：ocr_webhook',
                'sourceLabel': '图片识别（OCR Webhook） · 未调用大模型（本地规则/审计记录）',
                'confidence': '',
                'reason': '',
                'status': 'image_recognition',
                'refId': 51,
              },
              {
                'key': 'image_recognition:52',
                'kind': 'image_recognition',
                'at': '2026-12-23T05:01:00.000Z',
                'title': '图片识别',
                'detail': '依据：图片识别 status=not_configured；未配置图片识别，请人工查看原图',
                'sourceLabel': '图片识别（OCR Webhook） · 未调用大模型（本地规则/审计记录）',
                'confidence': '',
                'reason': '',
                'status': 'image_recognition',
                'refId': 52,
              },
            ],
            'total': 2,
            'truncated': false,
            'limit': 100,
            'note': '时间线合并本会话判定记录、图片识别事件、动作卡。',
          });
        }),
      );
      await tester.pumpWidget(
        MaterialApp(
          theme: appTheme(),
          home: Scaffold(body: AiDecisionSection(api: api, conversationId: 7)),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.textContaining('判定/图片识别/动作卡'), findsOneWidget);
      await tester.tap(find.text('展开'));
      await tester.pumpAndSettle();
      expect(find.text('图片识别'), findsWidgets);
      expect(find.textContaining('图片识别 Webhook'), findsOneWidget);
      expect(find.textContaining('请人工查看原图'), findsOneWidget);
      expect(find.textContaining('状态：图片识别'), findsWidgets);
    });
  });
}
