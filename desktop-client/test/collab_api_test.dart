/// 团队协作与工作台补齐 API 测试：同事私聊 / 交接班记录 /
/// 会话消息置顶 / 定时发送及改期 / 结单小结共 14 个动作，
/// 断言发出的 action 名与参数（含默认值、id 缺省不传）正确，
/// 并断言 Conversation 置顶/结单小结新字段解析与缺失默认值。
///
/// 用 http 的 MockClient 模拟服务端动作（注入方式同
/// api_client_test.dart），不联网调真实服务器。
library;

import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import 'package:juzhong_kefu/api/actions.dart';
import 'package:juzhong_kefu/api/api_client.dart';
import 'package:juzhong_kefu/api/token_storage.dart';
import 'package:juzhong_kefu/models/conversation.dart';

/// 一次被捕获的动作调用（action 名 + args 原样）。
class CapturedCall {
  final String action;
  final Map<String, dynamic> args;

  const CapturedCall(this.action, this.args);
}

/// 造一个记录每次调用的假服务端；[data] 为每次返回的 data。
/// 无 token 注入，args 即封装层发出的参数原样。
JuzhongApi makeApi(
  List<CapturedCall> calls, {
  Map<String, dynamic> data = const {'ok': true},
}) {
  final mock = MockClient((request) async {
    final body = jsonDecode(request.body) as Map<String, dynamic>;
    calls.add(
      CapturedCall(
        body['action'] as String,
        Map<String, dynamic>.from(body['args'] as Map),
      ),
    );
    return http.Response(
      jsonEncode({'data': data}),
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

void main() {
  group('同事私聊', () {
    test('listStaffThreads 无参数，返回透传', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(calls, data: {'totalUnread': 2, 'peers': []});
      final result = await api.listStaffThreads();
      expect(calls, hasLength(1));
      expect(calls.single.action, 'listStaffThreads');
      expect(calls.single.args, isEmpty);
      expect(result['totalUnread'], 2);
    });

    test('listStaffMessages 传 peerName', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(calls);
      await api.listStaffMessages(peerName: '客服小王');
      expect(calls.single.action, 'listStaffMessages');
      expect(calls.single.args, {'peerName': '客服小王'});
    });

    test('sendStaffMessage 默认 confirmSensitive=false 显式发出', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(calls);
      await api.sendStaffMessage(recipientName: '客服小王', body: '跟一下退款单');
      expect(calls.single.action, 'sendStaffMessage');
      expect(calls.single.args, {
        'recipientName': '客服小王',
        'body': '跟一下退款单',
        'confirmSensitive': false,
      });
    });

    test(
      'sendStaffMessage 确认敏感词后带 confirmSensitive=true，needConfirm 透传',
      () async {
        final calls = <CapturedCall>[];
        final api = makeApi(
          calls,
          data: {
            'ok': false,
            'needConfirm': true,
            'hits': ['内部价'],
            'staffMessageId': 0,
            'message': null,
          },
        );
        final result = await api.sendStaffMessage(
          recipientName: '客服小王',
          body: '内部价别外传',
          confirmSensitive: true,
        );
        expect(calls.single.args['confirmSensitive'], isTrue);
        expect(result['needConfirm'], isTrue);
        expect(result['hits'], ['内部价']);
      },
    );
  });

  group('交接班记录', () {
    test('listShiftHandovers 默认 search 空、onlyUnacked=false', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(calls);
      await api.listShiftHandovers();
      expect(calls.single.action, 'listShiftHandovers');
      expect(calls.single.args, {'search': '', 'onlyUnacked': false});
    });

    test('listShiftHandovers 带筛选参数', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(calls);
      await api.listShiftHandovers(search: '回电', onlyUnacked: true);
      expect(calls.single.args, {'search': '回电', 'onlyUnacked': true});
    });

    test('saveShiftHandover 发布时不传 id，priority/validDays 用默认值', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(calls, data: {'id': 9, 'acksReset': 0});
      final result = await api.saveShiftHandover(
        title: '夜班交代',
        body: '两张工单等客户补照片',
      );
      expect(calls.single.action, 'saveShiftHandover');
      expect(calls.single.args, {
        'title': '夜班交代',
        'body': '两张工单等客户补照片',
        'priority': '普通',
        'validDays': 7,
      });
      expect(calls.single.args.containsKey('id'), isFalse);
      expect(result['id'], 9);
    });

    test('saveShiftHandover 编辑时传 id 与重要程度/有效期', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(calls);
      await api.saveShiftHandover(
        id: 9,
        title: '夜班交代（改）',
        body: '明早回电',
        priority: '重要',
        validDays: 3,
      );
      expect(calls.single.args, {
        'id': 9,
        'title': '夜班交代（改）',
        'body': '明早回电',
        'priority': '重要',
        'validDays': 3,
      });
    });

    test('ackShiftHandover / deleteShiftHandover 只传 id', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(calls);
      await api.ackShiftHandover(id: 9);
      await api.deleteShiftHandover(id: 9);
      expect(calls.map((c) => c.action), [
        'ackShiftHandover',
        'deleteShiftHandover',
      ]);
      expect(calls[0].args, {'id': 9});
      expect(calls[1].args, {'id': 9});
    });
  });

  group('置顶与定时发送', () {
    test('setMessagePinned 置顶与取消', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(calls);
      await api.setMessagePinned(
        conversationId: 7,
        messageId: 42,
        pinned: true,
      );
      await api.setMessagePinned(
        conversationId: 7,
        messageId: 42,
        pinned: false,
      );
      expect(calls.map((c) => c.action), [
        'setMessagePinned',
        'setMessagePinned',
      ]);
      expect(calls[0].args, {
        'conversationId': 7,
        'messageId': 42,
        'pinned': true,
      });
      expect(calls[1].args['pinned'], isFalse);
    });

    test('scheduleMessage 默认 confirmSensitive=false', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(calls);
      await api.scheduleMessage(
        conversationId: 7,
        body: '明天上午确认后回复您',
        sendAt: '2026-12-23T01:00:00.000Z',
      );
      expect(calls.single.action, 'scheduleMessage');
      expect(calls.single.args, {
        'conversationId': 7,
        'body': '明天上午确认后回复您',
        'sendAt': '2026-12-23T01:00:00.000Z',
        'confirmSensitive': false,
      });
    });

    test('listScheduledMessages / cancelScheduledMessage 参数', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(calls);
      await api.listScheduledMessages(conversationId: 7);
      await api.cancelScheduledMessage(id: 5, conversationId: 7);
      expect(calls[0].action, 'listScheduledMessages');
      expect(calls[0].args, {'conversationId': 7});
      expect(calls[1].action, 'cancelScheduledMessage');
      expect(calls[1].args, {'id': 5, 'conversationId': 7});
    });

    test('updateScheduledMessage 改期参数与敏感词确认', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(calls);
      await api.updateScheduledMessage(
        id: 5,
        conversationId: 7,
        body: '改到明早九点发',
        sendAt: '2026-12-23T01:00:00.000Z',
        confirmSensitive: true,
      );
      expect(calls.single.action, 'updateScheduledMessage');
      expect(calls.single.args, {
        'id': 5,
        'conversationId': 7,
        'body': '改到明早九点发',
        'sendAt': '2026-12-23T01:00:00.000Z',
        'confirmSensitive': true,
      });
    });
  });

  group('结单小结', () {
    test('setConversationWrapup 填写分类与结果', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(calls);
      await api.setConversationWrapup(
        conversationId: 7,
        category: '退款售后',
        outcome: '已解决',
      );
      expect(calls.single.action, 'setConversationWrapup');
      expect(calls.single.args, {
        'conversationId': 7,
        'category': '退款售后',
        'outcome': '已解决',
      });
    });

    test('setConversationWrapup 都空即清空（默认值显式发出）', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(calls);
      await api.setConversationWrapup(conversationId: 7);
      expect(calls.single.args, {
        'conversationId': 7,
        'category': '',
        'outcome': '',
      });
    });

    test('getWrapupStats 默认 7d，可传 30d/all', () async {
      final calls = <CapturedCall>[];
      final api = makeApi(calls);
      await api.getWrapupStats();
      await api.getWrapupStats(range: '30d');
      await api.getWrapupStats(range: 'all');
      expect(calls.map((c) => c.action), [
        'getWrapupStats',
        'getWrapupStats',
        'getWrapupStats',
      ]);
      expect(calls.map((c) => c.args['range']), ['7d', '30d', 'all']);
    });
  });

  group('Conversation 置顶/结单小结字段', () {
    test('完整下发时逐字段解析', () {
      final conv = Conversation.fromJson({
        'id': 7,
        'visitorName': '访客A',
        'status': 'closed',
        'pinnedMessages': [
          {
            'messageId': 42,
            'sender': 'visitor',
            'agentName': '',
            'kind': 'text',
            'body': '订单号 20261222001',
            'pinnedBy': '客服小王',
            'pinnedAt': '2026-12-22T02:00:00.000Z',
            'createdAt': '2026-12-22T01:59:00.000Z',
          },
        ],
        'pinnedMessageCount': 1,
        'wrapupCategory': '退款售后',
        'wrapupOutcome': '已解决',
        'wrapupBy': '客服小王',
        'wrapupAt': '2026-12-22T03:00:00.000Z',
      });
      expect(conv.pinnedMessages, hasLength(1));
      expect(conv.pinnedMessages.single['messageId'], 42);
      expect(conv.pinnedMessages.single['sender'], 'visitor');
      expect(conv.pinnedMessages.single['agentName'], '');
      expect(conv.pinnedMessages.single['kind'], 'text');
      expect(conv.pinnedMessages.single['body'], '订单号 20261222001');
      expect(conv.pinnedMessages.single['pinnedBy'], '客服小王');
      expect(
        conv.pinnedMessages.single['pinnedAt'],
        '2026-12-22T02:00:00.000Z',
      );
      expect(
        conv.pinnedMessages.single['createdAt'],
        '2026-12-22T01:59:00.000Z',
      );
      expect(conv.pinnedMessageCount, 1);
      expect(conv.wrapupCategory, '退款售后');
      expect(conv.wrapupOutcome, '已解决');
      expect(conv.wrapupBy, '客服小王');
      expect(conv.wrapupAt, '2026-12-22T03:00:00.000Z');
    });

    test('列表行只有计数、明细为空数组时计数不被明细长度覆盖', () {
      final conv = Conversation.fromJson({
        'id': 7,
        'pinnedMessages': <dynamic>[],
        'pinnedMessageCount': 3,
      });
      expect(conv.pinnedMessages, isEmpty);
      expect(conv.pinnedMessageCount, 3);
    });

    test('老服务端缺失全部新字段时给默认值', () {
      final conv = Conversation.fromJson({'id': 7, 'status': 'waiting'});
      expect(conv.pinnedMessages, isEmpty);
      expect(conv.pinnedMessageCount, 0);
      expect(conv.wrapupCategory, '');
      expect(conv.wrapupOutcome, '');
      expect(conv.wrapupBy, '');
      expect(conv.wrapupAt, isNull);
    });

    test('只下发明细未下发计数时按明细长度兜底，wrapupAt 空串归 null', () {
      final conv = Conversation.fromJson({
        'id': 7,
        'pinnedMessages': [
          {'messageId': 1, 'body': 'a'},
          {'messageId': 2, 'body': 'b'},
        ],
        'wrapupAt': '',
      });
      expect(conv.pinnedMessageCount, 2);
      expect(conv.wrapupAt, isNull);
    });

    test('withSearchText 保留置顶与结单小结字段（增量同步不丢）', () {
      final conv = Conversation.fromJson({
        'id': 7,
        'searchText': '旧文本',
        'pinnedMessages': [
          {'messageId': 42, 'body': '订单号'},
        ],
        'pinnedMessageCount': 1,
        'wrapupCategory': '订单物流',
        'wrapupOutcome': '部分解决',
        'wrapupBy': '客服小李',
        'wrapupAt': '2026-12-22T03:00:00.000Z',
      }).withSearchText('新文本');
      expect(conv.searchText, '新文本');
      expect(conv.pinnedMessages, hasLength(1));
      expect(conv.pinnedMessageCount, 1);
      expect(conv.wrapupCategory, '订单物流');
      expect(conv.wrapupOutcome, '部分解决');
      expect(conv.wrapupBy, '客服小李');
      expect(conv.wrapupAt, '2026-12-22T03:00:00.000Z');
    });
  });
}
