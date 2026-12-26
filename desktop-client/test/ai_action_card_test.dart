/// AI 办事动作卡对齐测试（客户端 v0.29.0 候选对齐
/// 服务端 v4.9.13 候选，v0.30.0 候选补服务端
/// v4.9.14 候选记客户信息卡）：接口封装与模型口径、
/// 动作卡渲染/确认/拒绝走接口、处理中防重复点击、
/// 服务端拒绝原样展示、审计新结果/来源中文标注；
/// 记客户信息脱敏字段解析、旧响应兼容、界面展示
/// 脱敏字段与预计写入、确认按钮文案、审计
/// record_customer_info 中文标注；v0.31.0 候选判定
/// 依据区升级判定链时间线后，动作卡事件以
/// kind=action_card 展示；v0.32.0 候选补服务端
/// v4.9.16 查订单物流只读卡（结局/工具/脱敏单号/
/// 结果摘要/失败原因、只读无确认拒绝按钮、审计
/// action_readonly 标注）。用 MockClient，不联网。
library;

import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:juzhong_kefu/api/actions.dart';
import 'package:juzhong_kefu/api/api_client.dart';
import 'package:juzhong_kefu/api/token_storage.dart';
import 'package:juzhong_kefu/models/models.dart';
import 'package:juzhong_kefu/ui/chat/ai_action_cards_section.dart';
import 'package:juzhong_kefu/ui/chat/ai_decision_section.dart';

class _Call {
  final String action;
  final Map<String, dynamic> args;
  const _Call(this.action, this.args);
}

Map<String, dynamic> _card({
  int id = 5,
  String actionType = 'create_ticket',
  String actionLabel = '建工单',
  String status = 'pending',
  String paramSummary = '新建工单「设备坏了」（优先级：普通，关联本会话）',
  String executedResult = '',
  String failureReason = '',
  String decidedBy = '',
}) => {
  'id': id,
  'conversationId': 7,
  'visitorMessageId': 31,
  'actionType': actionType,
  'actionLabel': actionLabel,
  'status': status,
  'paramSummary': paramSummary,
  'basis': '访客消息命中本地规则「建工单」',
  'riskNote': '将新建工单并关联本会话；未确认不执行，确认前请核对。',
  'sourceType': 'local_rule',
  'sourceLabel': '本地规则识别（非 AI 生成）',
  'decidedBy': decidedBy,
  'decidedAt': decidedBy.isEmpty ? null : '2026-12-23T03:05:00.000Z',
  'executedResult': executedResult,
  'failureReason': failureReason,
  'createdAt': '2026-12-23T03:00:00.000Z',
};

Map<String, dynamic> _recordCard({
  int id = 9,
  String status = 'pending',
  String executedResult = '',
  String decidedBy = '',
}) => {
  'id': id,
  'conversationId': 7,
  'visitorMessageId': 32,
  'actionType': 'record_customer_info',
  'actionLabel': '记客户信息',
  'customerInfoFields': [
    {
      'field': 'phone',
      'label': '手机号',
      'maskedValue': '138****8000',
      'targetLabel': '客户字段「手机号」',
    },
    {
      'field': 'email',
      'label': '邮箱',
      'maskedValue': 'a***@example.com',
      'targetLabel': '联系方式',
    },
    {
      'field': 'wechat',
      'label': '微信号',
      'maskedValue': 'w***t',
      'targetLabel': '客户备注（追加）',
    },
    {
      'field': 'name',
      'label': '称呼',
      'maskedValue': '王**',
      'targetLabel': '访客称呼',
    },
    {
      'field': 'preference',
      'label': '偏好/备注',
      'maskedValue': '上午联系',
      'targetLabel': '客户字段「偏好」',
    },
  ],
  'status': status,
  'paramSummary': '记入客户资料：手机号 138****8000、邮箱 a***@example.com',
  'basis': '访客消息命中本地规则「记客户信息」（手机号、邮箱、微信号、称呼、偏好/备注）',
  'riskNote':
      '将把访客自报信息写入客户资料（联系方式/称呼可能覆盖现有值，偏好追加到备注）；'
      '未确认不写入。卡片与审计只显示脱敏值，真实值仅存服务端受控字段、执行或拒绝后清除；'
      '确认前请核对是否为访客本人信息。',
  'sourceType': 'local_rule',
  'sourceLabel': '本地规则识别（非 AI 生成）',
  'decidedBy': decidedBy,
  'decidedAt': decidedBy.isEmpty ? null : '2026-12-23T03:06:00.000Z',
  'executedResult': executedResult,
  'failureReason': '',
  'createdAt': '2026-12-23T03:01:00.000Z',
};

Map<String, dynamic> _orderCard({
  int id = 21,
  String status = 'executed',
  String queryStatus = 'success',
  String toolKind = 'http',
  String toolName = '查订单物流',
  String queryKind = 'order_logistics',
  String maskedOrderNo = 'JZ****01',
  String maskedTrackingNo = 'SF****99',
  String resultSummary = '订单状态：已发货；物流：运输中，预计明日送达',
  String failureReason = '',
}) => {
  'id': id,
  'conversationId': 7,
  'visitorMessageId': 41,
  'actionType': 'query_order_logistics',
  'actionLabel': '查订单物流',
  'customerInfoFields': [],
  'status': status,
  'queryStatus': queryStatus,
  'toolKind': toolKind,
  'toolName': toolName,
  'queryKind': queryKind,
  'maskedOrderNo': maskedOrderNo,
  'maskedTrackingNo': maskedTrackingNo,
  'resultSummary': resultSummary,
  'paramSummary': '查订单与物流：订单号 JZ****01 · 运单号 SF****99',
  'basis': '访客消息命中本地规则「查订单物流」',
  'riskNote': '只读查询，只经已配置只读工具；单号脱敏展示，原文不下发。',
  'sourceType': 'local_rule',
  'sourceLabel': '本地规则识别（非 AI 生成）',
  'decidedBy': '系统（只读自动执行）',
  'decidedAt': '2026-12-23T04:05:00.000Z',
  'executedResult': resultSummary,
  'failureReason': failureReason,
  'recoveredCount': 0,
  'lastRecoveredAt': null,
  'createdAt': '2026-12-23T04:00:00.000Z',
};

http.Response _ok(Map<String, dynamic> data) => http.Response(
  jsonEncode({'data': data}),
  200,
  headers: {'content-type': 'application/json'},
);

http.Response _err(String message) => http.Response(
  jsonEncode({'error': message}),
  400,
  headers: {'content-type': 'application/json'},
);

JuzhongApi _apiWith(MockClient mock) => JuzhongApi(
  ApiClient(
    baseUrl: 'https://kefu.example.com',
    tokenStorage: InMemoryTokenStorage(),
    httpClient: mock,
  ),
);

void main() {
  group('动作卡接口与模型口径', () {
    test('列表默认 pending、status=all 透传，字段与标签口径', () async {
      final calls = <_Call>[];
      final api = _apiWith(
        MockClient((request) async {
          final body = jsonDecode(request.body) as Map<String, dynamic>;
          calls.add(
            _Call(
              body['action'] as String,
              Map<String, dynamic>.from(body['args'] as Map),
            ),
          );
          return _ok({
            'items': [
              _card(),
              _card(
                id: 6,
                actionType: 'query_ticket_status',
                actionLabel: '查工单状态',
                status: 'executed',
                paramSummary: '查询本会话关联工单的最新状态',
                executedResult: '工单 #9 状态：待处理',
                decidedBy: '系统（只读自动执行）',
              ),
              _card(id: 7, status: 'rejected', decidedBy: '客服甲'),
              _card(id: 8, status: 'executing'),
            ],
            'pendingCount': 1,
            'note': '写动作只生成待确认卡，客服确认才执行、拒绝不执行。',
          });
        }),
      );
      final page = await api.listAiActionCards(conversationId: 7);
      expect(calls.single.action, 'listAiActionCards');
      expect(calls.single.args['conversationId'], 7);
      expect(calls.single.args['status'], 'pending');
      expect(page.pendingCount, 1);
      final pending = page.items[0];
      expect(pending.isPending, isTrue);
      expect(pending.displayLabel, '建工单');
      expect(pending.statusLabel, '待客服确认');
      expect(pending.displaySourceLabel, '本地规则识别（非 AI 生成）');
      // 旧服务端响应无 customerInfoFields 时按空数组兼容。
      expect(pending.customerInfoFields, isEmpty);
      expect(pending.isRecordCustomerInfo, isFalse);
      expect(pending.confirmButtonLabel, '确认执行');
      expect(pending.rejectButtonLabel, '拒绝（不执行）');
      expect(page.items[1].statusLabel, '已执行');
      expect(page.items[1].executedResult, contains('工单 #9'));
      expect(page.items[2].statusLabel, '已拒绝');
      expect(page.items[3].statusLabel, '执行中');

      await api.listAiActionCards(conversationId: 7, status: 'all');
      expect(calls.last.args['status'], 'all');
    });

    test('确认/拒绝只传 id，回 ok/card/message', () async {
      final calls = <_Call>[];
      final api = _apiWith(
        MockClient((request) async {
          final body = jsonDecode(request.body) as Map<String, dynamic>;
          final action = body['action'] as String;
          calls.add(
            _Call(action, Map<String, dynamic>.from(body['args'] as Map)),
          );
          return _ok({
            'ok': true,
            'card': _card(
              status: action == 'confirmAiActionCard' ? 'executed' : 'rejected',
              executedResult: action == 'confirmAiActionCard' ? '已建工单 #9' : '',
              decidedBy: '客服甲',
            ),
            'message': action == 'confirmAiActionCard' ? '已建工单 #9' : '已拒绝，未执行',
          });
        }),
      );
      final confirmed = await api.confirmAiActionCard(id: 5);
      expect(calls[0].action, 'confirmAiActionCard');
      expect(calls[0].args, {'id': 5});
      expect(confirmed.ok, isTrue);
      expect(confirmed.card.status, 'executed');
      expect(confirmed.message, '已建工单 #9');
      final rejected = await api.rejectAiActionCard(id: 5);
      expect(calls[1].action, 'rejectAiActionCard');
      expect(calls[1].args, {'id': 5});
      expect(rejected.card.status, 'rejected');
      expect(rejected.message, '已拒绝，未执行');
    });

    test('审计新结果与 action_card 来源中文标注', () {
      const expected = {
        'action_pending': '动作卡待确认',
        'action_confirmed': '动作卡已确认',
        'action_rejected': '动作卡已拒绝',
        'action_executed': '动作卡已执行',
        'action_failed': '动作卡执行失败',
        'action_readonly': '只读动作已执行',
      };
      for (final entry in expected.entries) {
        final log = AiDecisionLog.fromJson({
          'outcome': entry.key,
          'sourceType': 'action_card',
          'sourceRef': '动作卡 create_ticket：新建工单',
          'toolName': 'create_ticket',
          'toolStatus': 'not_used',
          'modelStatus': 'not_called',
        });
        expect(log.outcomeLabel, entry.value);
        expect(log.sourceTypeLabel, '办事动作卡');
        expect(log.isActionCard, isTrue);
        expect(log.toolLabel, '未用工具：建工单');
        expect(log.modelLabel, '未调用大模型');
      }
    });

    test('记客户信息卡脱敏字段解析与动作标注', () {
      final card = AiActionCard.fromJson(_recordCard());
      expect(card.isRecordCustomerInfo, isTrue);
      expect(card.displayLabel, '记客户信息');
      expect(card.statusLabel, '待客服确认');
      expect(card.displaySourceLabel, '本地规则识别（非 AI 生成）');
      expect(card.confirmButtonLabel, '确认记入资料');
      expect(card.rejectButtonLabel, '拒绝（不记入）');
      expect(card.customerInfoFields.length, 5);
      final phone = card.customerInfoFields[0];
      expect(phone.field, 'phone');
      expect(phone.displayLabel, '手机号');
      expect(phone.maskedValue, '138****8000');
      expect(phone.targetLabel, '客户字段「手机号」');
      expect(phone.displayLine, '手机号 138****8000 → 预计写入：客户字段「手机号」');
      expect(
        card.customerInfoFields[1].displayLine,
        '邮箱 a***@example.com → 预计写入：联系方式',
      );
      expect(
        card.customerInfoFields[2].displayLine,
        '微信号 w***t → 预计写入：客户备注（追加）',
      );
      expect(card.customerInfoFields[3].displayLine, '称呼 王** → 预计写入：访客称呼');
      expect(card.customerInfoFields[4].displayLabel, '偏好/备注');
      // 字段 label 缺失时按类型兜底中文名。
      final bare = CustomerInfoField.fromJson({
        'field': 'wechat',
        'maskedValue': 'w***t',
        'targetLabel': '客户备注（追加）',
      });
      expect(bare.displayLabel, '微信号');
    });

    test('记客户信息动作名兜底与审计 toolName 中文标注', () {
      // actionLabel 缺失时按类型兜底「记客户信息」。
      final noLabel = AiActionCard.fromJson({
        ..._recordCard(),
        'actionLabel': '',
      });
      expect(noLabel.displayLabel, '记客户信息');
      // 审计无新枚举：outcome 复用 action_*，toolName
      // record_customer_info 中文标注「记客户信息」。
      for (final outcome in [
        'action_pending',
        'action_confirmed',
        'action_rejected',
        'action_executed',
        'action_failed',
      ]) {
        final log = AiDecisionLog.fromJson({
          'outcome': outcome,
          'sourceType': 'action_card',
          'sourceRef': '动作卡 record_customer_info：记入客户资料',
          'toolName': 'record_customer_info',
          'toolStatus': outcome == 'action_executed' ? 'success' : 'not_used',
          'modelStatus': 'not_called',
        });
        expect(log.isActionCard, isTrue);
        expect(log.sourceTypeLabel, '办事动作卡');
        expect(log.toolNameLabel, '记客户信息');
        expect(
          log.toolLabel,
          outcome == 'action_executed' ? '工具调用成功：记客户信息' : '未用工具：记客户信息',
        );
      }
    });
  });

  group('动作卡区渲染与处理', () {
    JuzhongApi sectionApi(
      List<_Call> calls, {
      String? decideError,
      Completer<void>? gate,
    }) {
      var decided = false;
      return _apiWith(
        MockClient((request) async {
          final body = jsonDecode(request.body) as Map<String, dynamic>;
          final action = body['action'] as String;
          calls.add(
            _Call(action, Map<String, dynamic>.from(body['args'] as Map)),
          );
          if (action == 'listAiActionCards') {
            return _ok({
              'items': [
                _card(
                  status: decided ? 'executed' : 'pending',
                  executedResult: decided ? '已建工单 #9' : '',
                  decidedBy: decided ? '客服甲' : '',
                  failureReason: '',
                ),
              ],
              'pendingCount': decided ? 0 : 1,
              'note': '写动作只生成待确认卡，客服确认才执行、拒绝不执行。',
            });
          }
          if (gate != null) await gate.future;
          if (decideError != null) return _err(decideError);
          decided = true;
          return _ok({
            'ok': true,
            'card': _card(
              status: action == 'confirmAiActionCard' ? 'executed' : 'rejected',
              executedResult: action == 'confirmAiActionCard' ? '已建工单 #9' : '',
              decidedBy: '客服甲',
            ),
            'message': action == 'confirmAiActionCard' ? '已建工单 #9' : '已拒绝，未执行',
          });
        }),
      );
    }

    testWidgets('待确认卡全字段渲染，确认走接口并刷新列表与回调', (tester) async {
      final calls = <_Call>[];
      var changed = 0;
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AiActionCardsSection(
              api: sectionApi(calls),
              conversationId: 7,
              onChanged: () => changed++,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(calls.single.action, 'listAiActionCards');
      expect(calls.single.args['status'], 'all');
      expect(find.text('办事动作卡'), findsOneWidget);
      expect(find.textContaining('待确认 1 张'), findsOneWidget);
      expect(find.text('建工单'), findsOneWidget);
      expect(find.text('待客服确认'), findsOneWidget);
      expect(find.text('本地规则识别（非 AI 生成）'), findsOneWidget);
      expect(find.textContaining('新建工单「设备坏了」'), findsOneWidget);
      expect(find.textContaining('依据：访客消息命中本地规则'), findsOneWidget);
      expect(find.textContaining('风险提示：'), findsOneWidget);

      await tester.tap(find.text('确认执行'));
      await tester.pumpAndSettle();
      expect(calls.map((c) => c.action), [
        'listAiActionCards',
        'confirmAiActionCard',
        'listAiActionCards',
      ]);
      expect(calls[1].args, {'id': 5});
      expect(find.text('已建工单 #9'), findsWidgets);
      expect(find.textContaining('执行结果：已建工单 #9'), findsOneWidget);
      expect(find.text('确认执行'), findsNothing);
      expect(changed, 1);
    });

    testWidgets('拒绝走接口且明示未执行', (tester) async {
      final calls = <_Call>[];
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AiActionCardsSection(
              api: sectionApi(calls),
              conversationId: 7,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('拒绝（不执行）'));
      await tester.pumpAndSettle();
      expect(calls[1].action, 'rejectAiActionCard');
      expect(find.text('已拒绝，未执行'), findsOneWidget);
    });

    testWidgets('处理中按钮禁用防重复点击', (tester) async {
      final calls = <_Call>[];
      final gate = Completer<void>();
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AiActionCardsSection(
              api: sectionApi(calls, gate: gate),
              conversationId: 7,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('确认执行'));
      await tester.pump();
      expect(find.text('执行中…'), findsOneWidget);
      final confirmBtn = tester.widget<FilledButton>(
        find.widgetWithText(FilledButton, '执行中…'),
      );
      final rejectBtn = tester.widget<OutlinedButton>(
        find.widgetWithText(OutlinedButton, '处理中…'),
      );
      expect(confirmBtn.onPressed, isNull);
      expect(rejectBtn.onPressed, isNull);
      // 再点禁用按钮不产生第二次请求。
      await tester.tap(find.text('执行中…'), warnIfMissed: false);
      await tester.pump();
      expect(calls.where((c) => c.action == 'confirmAiActionCard').length, 1);
      gate.complete();
      await tester.pumpAndSettle();
    });

    testWidgets('服务端拒绝原样展示并刷新列表', (tester) async {
      final calls = <_Call>[];
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AiActionCardsSection(
              api: sectionApi(
                calls,
                decideError: '该动作卡已处理（executed），不可重复确认或再处理',
              ),
              conversationId: 7,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('确认执行'));
      await tester.pumpAndSettle();
      expect(find.text('该动作卡已处理（executed），不可重复确认或再处理'), findsOneWidget);
      expect(calls.map((c) => c.action), [
        'listAiActionCards',
        'confirmAiActionCard',
        'listAiActionCards',
      ]);
    });

    testWidgets('记客户信息卡展示脱敏字段与预计写入，确认记入走接口并刷新', (tester) async {
      final calls = <_Call>[];
      var changed = 0;
      var decided = false;
      final api = _apiWith(
        MockClient((request) async {
          final body = jsonDecode(request.body) as Map<String, dynamic>;
          final action = body['action'] as String;
          calls.add(
            _Call(action, Map<String, dynamic>.from(body['args'] as Map)),
          );
          if (action == 'listAiActionCards') {
            return _ok({
              'items': [
                _recordCard(
                  status: decided ? 'executed' : 'pending',
                  executedResult: decided ? '已记入客户资料：手机号 138****8000' : '',
                  decidedBy: decided ? '客服甲' : '',
                ),
              ],
              'pendingCount': decided ? 0 : 1,
              'note': '记客户信息只生成待确认卡，客服确认才写入、拒绝不写入。',
            });
          }
          decided = true;
          return _ok({
            'ok': true,
            'card': _recordCard(
              status: 'executed',
              executedResult: '已记入客户资料：手机号 138****8000',
              decidedBy: '客服甲',
            ),
            'message': '已记入客户资料：手机号 138****8000',
          });
        }),
      );
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AiActionCardsSection(
              api: api,
              conversationId: 7,
              onChanged: () => changed++,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('记客户信息'), findsOneWidget);
      expect(find.text('待客服确认'), findsOneWidget);
      expect(find.text('本地规则识别（非 AI 生成）'), findsOneWidget);
      expect(find.text('手机号 138****8000 → 预计写入：客户字段「手机号」'), findsOneWidget);
      expect(find.text('邮箱 a***@example.com → 预计写入：联系方式'), findsOneWidget);
      expect(find.text('微信号 w***t → 预计写入：客户备注（追加）'), findsOneWidget);
      expect(find.text('称呼 王** → 预计写入：访客称呼'), findsOneWidget);
      expect(find.textContaining('以上为脱敏值，真实值不下发'), findsOneWidget);
      expect(find.textContaining('风险提示：'), findsOneWidget);
      expect(find.textContaining('未确认不写入'), findsOneWidget);
      // 确认按钮文案为「确认记入资料」，不是「确认执行」。
      expect(find.text('确认记入资料'), findsOneWidget);
      expect(find.text('确认执行'), findsNothing);
      expect(find.text('拒绝（不记入）'), findsOneWidget);

      await tester.tap(find.text('确认记入资料'));
      await tester.pumpAndSettle();
      expect(calls.map((c) => c.action), [
        'listAiActionCards',
        'confirmAiActionCard',
        'listAiActionCards',
      ]);
      expect(calls[1].args, {'id': 9});
      expect(find.textContaining('执行结果：已记入客户资料'), findsOneWidget);
      expect(find.text('确认记入资料'), findsNothing);
      expect(changed, 1);
    });

    testWidgets('记客户信息卡拒绝走接口且明示未记入，处理中防重复点击', (tester) async {
      final calls = <_Call>[];
      final gate = Completer<void>();
      var decided = false;
      final api = _apiWith(
        MockClient((request) async {
          final body = jsonDecode(request.body) as Map<String, dynamic>;
          final action = body['action'] as String;
          calls.add(
            _Call(action, Map<String, dynamic>.from(body['args'] as Map)),
          );
          if (action == 'listAiActionCards') {
            return _ok({
              'items': [
                _recordCard(
                  status: decided ? 'rejected' : 'pending',
                  decidedBy: decided ? '客服甲' : '',
                ),
              ],
              'pendingCount': decided ? 0 : 1,
              'note': '',
            });
          }
          await gate.future;
          decided = true;
          return _ok({
            'ok': true,
            'card': _recordCard(status: 'rejected', decidedBy: '客服甲'),
            'message': '已拒绝，未记入客户资料',
          });
        }),
      );
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AiActionCardsSection(api: api, conversationId: 7),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('拒绝（不记入）'));
      await tester.pump();
      // 处理中两按钮禁用，确认钮明示「记入中…」。
      final confirmBtn = tester.widget<FilledButton>(
        find.widgetWithText(FilledButton, '记入中…'),
      );
      final rejectBtn = tester.widget<OutlinedButton>(
        find.widgetWithText(OutlinedButton, '处理中…'),
      );
      expect(confirmBtn.onPressed, isNull);
      expect(rejectBtn.onPressed, isNull);
      await tester.tap(find.text('记入中…'), warnIfMissed: false);
      await tester.pump();
      expect(calls.where((c) => c.action == 'rejectAiActionCard').length, 1);
      gate.complete();
      await tester.pumpAndSettle();
      expect(find.text('已拒绝，未记入客户资料'), findsOneWidget);
      expect(find.text('已拒绝'), findsOneWidget);
    });

    testWidgets('判定链展示记客户信息动作卡事件', (tester) async {
      final api = _apiWith(
        MockClient((request) async {
          return _ok({
            'items': [
              {
                'key': 'card:9',
                'kind': 'action_card',
                'at': '2026-12-23T03:06:00.000Z',
                'title': '记客户信息已执行',
                'detail': '记入客户资料；已执行。',
                'sourceLabel': '本地规则识别（非 AI 生成）',
                'confidence': '',
                'reason': '客服已确认',
                'status': 'executed',
                'refId': 9,
              },
            ],
            'total': 1,
            'truncated': false,
            'limit': 50,
            'note': '动作卡事件单独标注。',
          });
        }),
      );
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: AiDecisionSection(api: api, conversationId: 7)),
        ),
      );
      await tester.tap(find.text('展开'));
      await tester.pumpAndSettle();
      expect(find.text('办事动作卡'), findsOneWidget);
      expect(find.text('记客户信息已执行'), findsOneWidget);
      expect(find.textContaining('来源：本地规则识别（非 AI 生成）'), findsOneWidget);
      expect(find.textContaining('状态：已执行'), findsOneWidget);
    });

    testWidgets('判定链展示动作卡事件与来源', (tester) async {
      final api = _apiWith(
        MockClient((request) async {
          return _ok({
            'items': [
              {
                'key': 'card:5',
                'kind': 'action_card',
                'at': '2026-12-23T03:05:00.000Z',
                'title': '建工单动作卡已执行',
                'detail': '新建工单；已执行。',
                'sourceLabel': '本地规则识别（非 AI 生成）',
                'confidence': '',
                'reason': '客服已确认',
                'status': 'executed',
                'refId': 5,
              },
            ],
            'total': 1,
            'truncated': false,
            'limit': 50,
            'note': '动作卡事件单独标注。',
          });
        }),
      );
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: AiDecisionSection(api: api, conversationId: 7)),
        ),
      );
      await tester.tap(find.text('展开'));
      await tester.pumpAndSettle();
      expect(find.text('办事动作卡'), findsOneWidget);
      expect(find.text('建工单动作卡已执行'), findsOneWidget);
      expect(find.textContaining('来源：本地规则识别（非 AI 生成）'), findsOneWidget);
      expect(find.textContaining('状态：已执行'), findsOneWidget);
    });
  });

  group('查订单物流只读卡（v0.32.0 对齐服务端 v4.9.16）', () {
    test('成功卡字段解析与中文标注', () {
      final card = AiActionCard.fromJson(_orderCard());
      expect(card.isQueryOrderLogistics, isTrue);
      expect(card.isReadOnly, isTrue);
      expect(card.canDecide, isFalse);
      expect(card.displayLabel, '查订单物流');
      expect(card.statusLabel, '已执行');
      expect(card.queryStatus, 'success');
      expect(card.queryStatusLabel, '成功');
      expect(card.toolKindLabel, '网页接口工具（HTTP）');
      expect(card.toolDisplayLine, '工具：网页接口工具（HTTP）「查订单物流」');
      expect(card.queryKindLabel, '查订单与物流');
      expect(card.maskedNumbersLine, '订单号 JZ****01 · 运单号 SF****99');
      expect(card.resultSummary, contains('已发货'));
      expect(card.displaySourceLabel, '本地规则识别（非 AI 生成）');
      expect(card.readOnlyNote, contains('无需客服确认'));
      // actionLabel 缺失时按类型兜底。
      final noLabel = AiActionCard.fromJson({
        ..._orderCard(),
        'actionLabel': '',
      });
      expect(noLabel.displayLabel, '查订单物流');
    });

    test('六种结局与工具/查询类型中文、失败卡状态', () {
      const outcomes = {
        'success': '成功',
        'failure': '失败',
        'not_configured': '未配置',
        'missing_param': '缺单号',
        'rate_limited': '限流',
        'duplicate': '重复',
      };
      for (final e in outcomes.entries) {
        final card = AiActionCard.fromJson(
          _orderCard(
            status: e.key == 'success' ? 'executed' : 'failed',
            queryStatus: e.key,
            resultSummary: e.key == 'success' ? '已发货' : '',
            failureReason: e.key == 'success' ? '' : '原因示例',
          ),
        );
        expect(card.queryStatusLabel, e.value);
        expect(card.canDecide, isFalse);
        if (e.key != 'success') {
          expect(card.statusLabel, '查询失败');
          expect(card.resultSummary, isEmpty);
          expect(card.failureReason, '原因示例');
          expect(card.readOnlyNote, contains('重新发送重试'));
        }
      }
      final mcp = AiActionCard.fromJson(
        _orderCard(toolKind: 'mcp', toolName: '订单 MCP/query_logistics'),
      );
      expect(mcp.toolKindLabel, 'MCP 工具');
      expect(mcp.toolDisplayLine, '工具：MCP 工具「订单 MCP/query_logistics」');
      final none = AiActionCard.fromJson(
        _orderCard(
          status: 'failed',
          queryStatus: 'not_configured',
          toolKind: 'none',
          toolName: '',
          resultSummary: '',
          failureReason: '未配置只读订单工具',
        ),
      );
      expect(none.toolDisplayLine, '工具：未用工具');
      expect(
        AiActionCard.fromJson(_orderCard(queryKind: 'order')).queryKindLabel,
        '查订单',
      );
      expect(
        AiActionCard.fromJson(
          _orderCard(queryKind: 'logistics'),
        ).queryKindLabel,
        '查物流',
      );
      // 只读卡即使异常为 pending 也不可确认/拒绝。
      expect(
        AiActionCard.fromJson(_orderCard(status: 'pending')).canDecide,
        isFalse,
      );
    });

    test('旧服务端缺失新字段兼容、其它动作字段为空串', () {
      final legacy = AiActionCard.fromJson(_card());
      expect(legacy.queryStatus, '');
      expect(legacy.toolKind, '');
      expect(legacy.toolName, '');
      expect(legacy.queryKind, '');
      expect(legacy.maskedOrderNo, '');
      expect(legacy.maskedTrackingNo, '');
      expect(legacy.resultSummary, '');
      expect(legacy.isQueryOrderLogistics, isFalse);
      expect(legacy.canDecide, isTrue);
    });

    test('审计 action_readonly 与查订单物流中文标注', () {
      final log = AiDecisionLog.fromJson({
        'outcome': 'action_readonly',
        'sourceType': 'action_card',
        'sourceRef': '查订单物流：queryStatus=success',
        'toolName': '订单 MCP/query_logistics',
        'toolStatus': 'success',
        'modelStatus': 'not_called',
      });
      expect(log.outcomeLabel, '只读动作已执行');
      expect(log.sourceTypeLabel, '办事动作卡');
      expect(log.toolLabel, '工具调用成功：订单 MCP/query_logistics');
      final bare = AiDecisionLog.fromJson({
        'outcome': 'action_readonly',
        'sourceType': 'action_card',
        'toolName': 'query_order_logistics',
        'toolStatus': 'not_used',
      });
      expect(bare.toolNameLabel, '查订单物流');
      expect(bare.toolLabel, '未用工具：查订单物流');
      // 判定链条目英文枚举补中文。
      final item = AiDecisionChainItem.fromJson({
        'key': 'card:21',
        'kind': 'action_card',
        'title': 'query_order_logistics',
        'detail': 'action_readonly queryStatus=not_configured',
        'status': 'failed',
        'refId': 21,
      });
      expect(item.displayTitle, '查订单物流');
      expect(item.displayDetail, contains('只读动作已执行'));
      expect(item.statusLabel, '失败');
    });

    testWidgets('动作卡区展示查订单物流成功/未配置/失败且无确认拒绝按钮', (tester) async {
      final calls = <_Call>[];
      final api = _apiWith(
        MockClient((request) async {
          final body = jsonDecode(request.body) as Map<String, dynamic>;
          calls.add(
            _Call(
              body['action'] as String,
              Map<String, dynamic>.from(body['args'] as Map),
            ),
          );
          return _ok({
            'items': [
              _orderCard(),
              _orderCard(
                id: 22,
                status: 'failed',
                queryStatus: 'not_configured',
                toolKind: 'none',
                toolName: '',
                queryKind: 'order',
                maskedTrackingNo: '',
                resultSummary: '',
                failureReason: '未配置只读订单工具，请管理员配置后重试',
              ),
              _orderCard(
                id: 23,
                status: 'failed',
                queryStatus: 'failure',
                toolKind: 'mcp',
                toolName: '订单 MCP/query_logistics',
                queryKind: 'logistics',
                maskedOrderNo: '',
                resultSummary: '',
                failureReason: '工具调用失败（超时），请稍后重试',
              ),
            ],
            'pendingCount': 0,
            'note': '查订单物流为只读动作直接执行，单号只下发脱敏值。',
          });
        }),
      );
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AiActionCardsSection(api: api, conversationId: 7),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(calls.single.action, 'listAiActionCards');
      expect(calls.single.args['status'], 'all');
      expect(find.text('查订单物流'), findsNWidgets(3));
      expect(find.text('结局：成功'), findsOneWidget);
      expect(find.text('结局：未配置'), findsOneWidget);
      expect(find.text('结局：失败'), findsOneWidget);
      expect(find.textContaining('查询类型：查订单与物流'), findsOneWidget);
      expect(find.textContaining('工具：网页接口工具（HTTP）「查订单物流」'), findsOneWidget);
      expect(find.textContaining('工具：未用工具'), findsOneWidget);
      expect(
        find.textContaining('工具：MCP 工具「订单 MCP/query_logistics」'),
        findsOneWidget,
      );
      expect(
        find.textContaining('脱敏单号：订单号 JZ****01 · 运单号 SF****99'),
        findsOneWidget,
      );
      expect(find.textContaining('查询结果摘要：订单状态：已发货'), findsOneWidget);
      expect(find.textContaining('失败原因：未配置只读订单工具'), findsOneWidget);
      expect(find.textContaining('失败原因：工具调用失败（超时）'), findsOneWidget);
      expect(find.textContaining('本地规则识别（非 AI 生成）'), findsWidgets);
      expect(find.textContaining('只读查询已由系统直接执行，无需客服确认'), findsOneWidget);
      expect(find.textContaining('只读查询已失败，无需客服确认'), findsNWidgets(2));
      // 只读卡绝不给确认/拒绝按钮，也未误调接口。
      expect(find.text('确认执行'), findsNothing);
      expect(find.textContaining('拒绝（'), findsNothing);
      expect(
        calls.where(
          (c) =>
              c.action == 'confirmAiActionCard' ||
              c.action == 'rejectAiActionCard',
        ),
        isEmpty,
      );
    });
  });
}
