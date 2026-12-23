/// 增量同步 + SSE 单测：纯合并缓存、ConversationState 接入
/// （增量/截断重拉/老服务端降级/参数拒绝降级）、SSE 客户端
/// （ready/invalidate/404 降级/心跳看门狗）与 SSE 驱动刷新。
/// 全部用 MockClient 模拟服务端，不联网。
library;

import 'dart:async';
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:juzhong_kefu/api/actions.dart';
import 'package:juzhong_kefu/api/api_client.dart';
import 'package:juzhong_kefu/api/incremental_sync.dart';
import 'package:juzhong_kefu/api/sse_client.dart';
import 'package:juzhong_kefu/api/token_storage.dart';
import 'package:juzhong_kefu/models/models.dart';
import 'package:juzhong_kefu/state/conversation_state.dart';

Conversation conv(
  int id, {
  String lastMessage = '',
  String searchText = '',
  int updatedAtMs = 0,
  int unread = 0,
  String status = 'waiting',
}) => Conversation(
  id: id,
  visitorName: '访客$id',
  status: status,
  unread: unread,
  lastMessage: lastMessage,
  searchText: searchText,
  updatedAt: DateTime.fromMillisecondsSinceEpoch(updatedAtMs, isUtc: true),
);

Map<String, dynamic> convJson(
  int id, {
  String lastMessage = '',
  String searchText = '',
  int updatedAtMs = 0,
  int unread = 0,
  String status = 'waiting',
}) => {
  'id': id,
  'visitorName': '访客$id',
  'status': status,
  'unread': unread,
  'lastMessage': lastMessage,
  'searchText': searchText,
  'updatedAt': DateTime.fromMillisecondsSinceEpoch(
    updatedAtMs,
    isUtc: true,
  ).toIso8601String(),
};

Map<String, dynamic> msgJson(int id, String body) => {
  'id': id,
  'conversationId': 1,
  'sender': 'visitor',
  'body': body,
  'kind': 'text',
  'createdAt': '2026-12-11T00:00:00.000Z',
};

Future<void> waitFor(bool Function() cond, {String what = ''}) async {
  for (var i = 0; i < 100; i++) {
    if (cond()) return;
    await Future<void>.delayed(const Duration(milliseconds: 20));
  }
  fail('等待超时: $what');
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  group('ConversationListSyncCache 纯合并', () {
    test('全量后增量：变更行合并、removedIds 移除、排序与游标', () {
      final cache = ConversationListSyncCache();
      final t0 = DateTime(2026, 12, 11);
      expect(cache.needsFull(t0), isTrue);
      final full = cache.applyFull(
        ConversationListResult(
          conversations: [
            conv(1, lastMessage: 'a', searchText: 'a', updatedAtMs: 1000),
            conv(2, lastMessage: 'b', searchText: 'b', updatedAtMs: 2000),
            conv(3, lastMessage: 'c', searchText: 'c', updatedAtMs: 3000),
          ],
          sync: const ConversationListSync(serverTime: 5000, full: true),
        ),
        t0,
      );
      expect(full.map((c) => c.id), [3, 2, 1]);
      expect(cache.since, 5000);
      expect(cache.needsFull(t0.add(const Duration(seconds: 29))), isFalse);
      expect(cache.needsFull(t0.add(const Duration(seconds: 30))), isTrue);

      // 增量：1 有新消息（不带 searchText）、3 移出筛选、4 新会话。
      final merged = cache.applyIncremental(
        ConversationListResult(
          conversations: [
            conv(1, lastMessage: 'a2', updatedAtMs: 9000, unread: 1),
            conv(4, lastMessage: 'd', searchText: 'd', updatedAtMs: 8000),
          ],
          removedIds: const [3],
          sync: const ConversationListSync(serverTime: 9500),
        ),
      );
      expect(merged.map((c) => c.id), [1, 4, 2]);
      expect(merged.first.unread, 1);
      // searchText 保留旧值并拼上最新消息，本地搜索不丢内容。
      expect(merged.first.searchText, 'a a2');
      expect(cache.since, 9500);
    });

    test('游标只前进不后退；全量校准整表替换', () {
      final cache = ConversationListSyncCache();
      final t0 = DateTime(2026, 12, 11);
      cache.applyFull(
        ConversationListResult(
          conversations: [conv(1, updatedAtMs: 1000)],
          sync: const ConversationListSync(serverTime: 5000, full: true),
        ),
        t0,
      );
      cache.applyIncremental(
        const ConversationListResult(
          sync: ConversationListSync(serverTime: 4000),
        ),
      );
      expect(cache.since, 5000);
      final replaced = cache.applyFull(
        ConversationListResult(
          conversations: [conv(2, updatedAtMs: 2000)],
          sync: const ConversationListSync(serverTime: 6000, full: true),
        ),
        t0.add(const Duration(seconds: 31)),
      );
      expect(replaced.map((c) => c.id), [2]);
    });

    test('详情行更新同步进缓存且保留 searchText，不新增外来行', () {
      final cache = ConversationListSyncCache();
      cache.applyFull(
        ConversationListResult(
          conversations: [conv(1, searchText: '旧搜索', unread: 3)],
          sync: const ConversationListSync(serverTime: 1000, full: true),
        ),
        DateTime(2026, 12, 11),
      );
      cache.updateRowFromDetail(conv(1, unread: 0, status: 'active'));
      cache.updateRowFromDetail(conv(99, unread: 5));
      expect(cache.rows.single.id, 1);
      expect(cache.rows.single.unread, 0);
      expect(cache.rows.single.searchText, '旧搜索');
    });
  });

  group('ConversationDetailSyncCache 纯合并', () {
    Message msg(int id, String body) =>
        Message(id: id, conversationId: 1, sender: 'visitor', body: body);
    ConversationEvent evt(int id) =>
        ConversationEvent(id: id, conversationId: 1, type: 'accept');

    test('增量只合并新消息/事件，同 id 覆盖不重复，游标推进', () {
      final cache = ConversationDetailSyncCache();
      final t0 = DateTime(2026, 12, 11);
      final full = cache.apply(
        ConversationDetail(
          conversation: conv(1),
          messages: [msg(1, '一'), msg(2, '二')],
          events: [evt(1)],
          sync: const ConversationDetailSync(
            lastMessageId: 2,
            lastEventId: 1,
            full: true,
          ),
        ),
        full: true,
        now: t0,
      );
      expect(full.messages.map((m) => m.id), [1, 2]);
      expect(cache.lastMessageId, 2);
      expect(cache.needsFull(t0.add(const Duration(seconds: 31))), isTrue);

      // 重叠游标：2 重发（状态编辑）+ 3 新消息；事件 2 新增。
      final merged = cache.apply(
        ConversationDetail(
          conversation: conv(1, unread: 0),
          messages: [msg(2, '二（已编辑）'), msg(3, '三')],
          events: [evt(2)],
          sync: const ConversationDetailSync(lastMessageId: 3, lastEventId: 2),
        ),
        full: false,
        now: t0.add(const Duration(seconds: 3)),
      );
      expect(merged.messages.map((m) => m.body), ['一', '二（已编辑）', '三']);
      expect(merged.events.map((e) => e.id), [2, 1]);
      expect(cache.lastMessageId, 3);
      expect(cache.lastEventId, 2);
    });

    test('全量校准整表替换（删除/编辑以服务端为准）', () {
      final cache = ConversationDetailSyncCache();
      final t0 = DateTime(2026, 12, 11);
      cache.apply(
        ConversationDetail(
          conversation: conv(1),
          messages: [msg(1, '一'), msg(2, '二')],
          sync: const ConversationDetailSync(lastMessageId: 2, full: true),
        ),
        full: true,
        now: t0,
      );
      final replaced = cache.apply(
        ConversationDetail(
          conversation: conv(1),
          messages: [msg(2, '二')],
          sync: const ConversationDetailSync(lastMessageId: 2, full: true),
        ),
        full: true,
        now: t0.add(const Duration(seconds: 31)),
      );
      expect(replaced.messages.map((m) => m.id), [2]);
    });
  });

  group('ConversationState 增量接入（Mock 服务端）', () {
    /// 按脚本应答的假服务端；记录每次 action 的 args。
    ({ConversationState state, List<Map<String, dynamic>> seen}) makeState(
      Map<String, dynamic> Function(
        String action,
        Map<String, dynamic> args,
        int callIndex,
      )
      respond, {
      SseClient Function(void Function(), void Function(bool))? sseFactory,
    }) {
      final seen = <Map<String, dynamic>>[];
      final counts = <String, int>{};
      final mock = MockClient((request) async {
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        final action = body['action'] as String;
        final args = Map<String, dynamic>.from(body['args'] as Map);
        seen.add({'action': action, ...args});
        final idx = counts[action] = (counts[action] ?? 0) + 1;
        final data = respond(action, args, idx);
        if (data.containsKey('__error')) {
          return http.Response(
            jsonEncode({'error': data['__error']}),
            500,
            headers: {'content-type': 'application/json'},
          );
        }
        return http.Response(
          jsonEncode({'data': data}),
          200,
          headers: {'content-type': 'application/json'},
        );
      });
      final token = InMemoryTokenStorage();
      unawaited(token.writeToken('tok'));
      final api = JuzhongApi(
        ApiClient(
          baseUrl: 'http://localhost:9',
          tokenStorage: token,
          httpClient: mock,
        ),
      );
      final state = ConversationState(
        api: api,
        myAgentName: '客服A',
        sseClientFactory: sseFactory,
      );
      return (state: state, seen: seen);
    }

    test('列表：首拉全量带游标，次拉增量合并 + removedIds', () async {
      final env = makeState((action, args, idx) {
        if (action != 'listConversations') return {};
        if (idx == 1) {
          return {
            'conversations': [
              convJson(1, lastMessage: 'a', searchText: 'a', updatedAtMs: 1000),
              convJson(2, lastMessage: 'b', searchText: 'b', updatedAtMs: 2000),
            ],
            'removedIds': <int>[],
            'sync': {'serverTime': 5000, 'full': true, 'truncated': false},
          };
        }
        return {
          'conversations': [
            convJson(1, lastMessage: 'a2', updatedAtMs: 9000, unread: 2),
          ],
          'removedIds': [2],
          'sync': {'serverTime': 9500, 'full': false, 'truncated': false},
        };
      });
      addTearDown(env.state.dispose);

      await env.state.refreshList();
      expect(env.seen[0]['sinceUpdatedAt'], 0);
      expect(env.seen[0]['includeSearchText'], true);
      expect(env.state.conversations.map((c) => c.id), [2, 1]);
      expect(env.state.incrementalSyncSupported, isTrue);

      await env.state.refreshList(silent: true);
      expect(env.seen[1]['sinceUpdatedAt'], 5000);
      expect(env.seen[1]['includeSearchText'], false);
      expect(env.state.conversations.map((c) => c.id), [1]);
      expect(env.state.conversations.single.unread, 2);
      expect(env.state.conversations.single.searchText, 'a a2');
    });

    test('列表增量 truncated：立即全量重拉', () async {
      final env = makeState((action, args, idx) {
        if (action != 'listConversations') return {};
        if (idx == 1) {
          return {
            'conversations': [convJson(1, updatedAtMs: 1000)],
            'sync': {'serverTime': 5000, 'full': true, 'truncated': false},
          };
        }
        if (idx == 2) {
          return {
            'conversations': [convJson(1, updatedAtMs: 9000)],
            'removedIds': <int>[],
            'sync': {'serverTime': 9500, 'full': false, 'truncated': true},
          };
        }
        return {
          'conversations': [
            convJson(1, updatedAtMs: 9000),
            convJson(2, updatedAtMs: 8000),
          ],
          'removedIds': <int>[],
          'sync': {'serverTime': 9600, 'full': true, 'truncated': false},
        };
      });
      addTearDown(env.state.dispose);
      await env.state.refreshList();
      await env.state.refreshList(silent: true);
      expect(env.seen.length, 3);
      expect(env.seen[2]['sinceUpdatedAt'], 0);
      expect(env.seen[2]['includeSearchText'], true);
      expect(env.state.conversations.map((c) => c.id), [1, 2]);
    });

    test('详情：首拉全量，次拉带游标只合并新消息', () async {
      final env = makeState((action, args, idx) {
        if (action == 'listConversations') {
          return {
            'conversations': [
              convJson(1, searchText: '搜', updatedAtMs: 1000, unread: 1),
            ],
            'sync': {'serverTime': 5000, 'full': true, 'truncated': false},
          };
        }
        if (action == 'getConversation') {
          if (idx == 1) {
            return {
              'conversation': convJson(1, updatedAtMs: 1000, unread: 1),
              'messages': [msgJson(1, '一'), msgJson(2, '二')],
              'latestTransfer': null,
              'events': <dynamic>[],
              'sync': {'lastMessageId': 2, 'lastEventId': 0, 'full': true},
            };
          }
          return {
            'conversation': convJson(1, updatedAtMs: 9000, unread: 0),
            'messages': [msgJson(3, '三')],
            'latestTransfer': null,
            'events': <dynamic>[],
            'sync': {'lastMessageId': 3, 'lastEventId': 0, 'full': false},
          };
        }
        return {};
      });
      addTearDown(env.state.dispose);
      await env.state.refreshList();
      await env.state.selectConversation(1);
      expect(env.state.detail!.messages.map((m) => m.id), [1, 2]);

      await env.state.refreshDetail(silent: true);
      final detailCalls = env.seen
          .where((s) => s['action'] == 'getConversation')
          .toList();
      expect(detailCalls[0]['sinceMessageId'], 0);
      expect(detailCalls[1]['sinceMessageId'], 2);
      expect(env.state.detail!.messages.map((m) => m.body), ['一', '二', '三']);
      // 详情行回写列表且不冲掉 searchText。
      expect(env.state.conversations.single.unread, 0);
      expect(env.state.conversations.single.searchText, '搜');
    });

    test('老服务端无 sync：降级全量，之后不再带增量参数', () async {
      final env = makeState((action, args, idx) {
        if (action == 'listConversations') {
          return {
            'conversations': [convJson(1, updatedAtMs: 1000 * idx)],
          };
        }
        if (action == 'getConversation') {
          return {
            'conversation': convJson(1),
            'messages': [msgJson(1, '一')],
            'latestTransfer': null,
            'events': <dynamic>[],
          };
        }
        return {};
      });
      addTearDown(env.state.dispose);
      await env.state.refreshList();
      expect(env.state.incrementalSyncSupported, isFalse);
      expect(env.state.listError, isNull);
      await env.state.refreshList(silent: true);
      expect(env.seen[1].containsKey('sinceUpdatedAt'), isFalse);
      expect(env.seen[1].containsKey('includeSearchText'), isFalse);
      expect(env.state.conversations.single.id, 1);

      await env.state.selectConversation(1);
      final detailCall = env.seen.lastWhere(
        (s) => s['action'] == 'getConversation',
      );
      expect(detailCall.containsKey('sinceMessageId'), isFalse);
      expect(env.state.detail!.messages.single.body, '一');
    });

    test('老服务端拒绝增量参数：去参数重试全量并标记降级', () async {
      final env = makeState((action, args, idx) {
        if (action != 'listConversations') return {};
        if (args.containsKey('sinceUpdatedAt')) {
          return {'__error': '参数校验失败: sinceUpdatedAt 未知字段'};
        }
        return {
          'conversations': [convJson(7, updatedAtMs: 1000)],
        };
      });
      addTearDown(env.state.dispose);
      await env.state.refreshList();
      expect(env.seen.length, 2);
      expect(env.seen[1].containsKey('sinceUpdatedAt'), isFalse);
      expect(env.state.incrementalSyncSupported, isFalse);
      expect(env.state.listError, isNull);
      expect(env.state.conversations.single.id, 7);
      // 后续直接全量，不再试探。
      await env.state.refreshList(silent: true);
      expect(env.seen.length, 3);
      expect(env.seen[2].containsKey('sinceUpdatedAt'), isFalse);
    });

    test('SSE 连上：轮询放宽 15s，invalidate 立即增量拉取', () async {
      late StreamController<List<int>> sseBody;
      var listCalls = 0;
      final env = makeState(
        (action, args, idx) {
          if (action == 'listConversations') {
            listCalls++;
            return {
              'conversations': [convJson(1, updatedAtMs: 1000)],
              'removedIds': <int>[],
              'sync': {
                'serverTime': 5000 + idx,
                'full': idx == 1,
                'truncated': false,
              },
            };
          }
          return {};
        },
        sseFactory: (onInvalidate, onConnectionChanged) => SseClient(
          baseUrl: 'http://localhost:9',
          tokenStorage: InMemoryTokenStorage()..writeToken('tok'),
          onInvalidate: onInvalidate,
          onConnectionChanged: onConnectionChanged,
          httpClientFactory: () => MockClient.streaming((request, body) async {
            sseBody = StreamController<List<int>>();
            return http.StreamedResponse(sseBody.stream, 200);
          }),
        ),
      );
      addTearDown(() async {
        env.state.dispose();
        await sseBody.close();
      });

      await env.state.refreshList();
      expect(listCalls, 1);
      env.state.startPolling();
      // 等 SSE 建连并推 ready。
      await waitFor(() => true, what: 'sse 建连');
      await Future<void>.delayed(const Duration(milliseconds: 50));
      sseBody.add(utf8.encode('event: ready\ndata: {"version":"1.8.0"}\n\n'));
      await waitFor(() => env.state.sseConnected, what: 'sse ready');
      expect(env.state.pollInterval, const Duration(seconds: 15));

      sseBody.add(utf8.encode(': ping\n\n'));
      sseBody.add(utf8.encode('event: invalidate\ndata: {"at":1}\n\n'));
      await waitFor(() => listCalls == 2, what: 'invalidate 拉取');
      // invalidate 触发的是增量拉取（带上次游标）。
      expect(env.seen.last['sinceUpdatedAt'], 5001);
      expect(env.seen.last['includeSearchText'], false);

      env.state.stopPolling();
      expect(env.state.sseConnected, isFalse);
      expect(env.state.pollInterval, const Duration(seconds: 3));
    });

    test('SSE 404（未开启）：静默降级，轮询间隔不变不报错', () async {
      var sseAttempts = 0;
      final env = makeState(
        (action, args, idx) {
          if (action == 'listConversations') {
            return {
              'conversations': [convJson(1, updatedAtMs: 1000)],
              'sync': {'serverTime': 5000, 'full': true, 'truncated': false},
            };
          }
          return {};
        },
        sseFactory: (onInvalidate, onConnectionChanged) => SseClient(
          baseUrl: 'http://localhost:9',
          tokenStorage: InMemoryTokenStorage()..writeToken('tok'),
          onInvalidate: onInvalidate,
          onConnectionChanged: onConnectionChanged,
          backoffSchedule: const [Duration(milliseconds: 30)],
          httpClientFactory: () => MockClient.streaming((request, body) async {
            sseAttempts++;
            return http.StreamedResponse(
              Stream.value(
                utf8.encode('{"error":"SSE 未开启（服务端 SSE_ENABLED=false），请使用轮询"}'),
              ),
              404,
            );
          }),
        ),
      );
      addTearDown(env.state.dispose);
      await env.state.refreshList();
      env.state.startPolling();
      await Future<void>.delayed(const Duration(milliseconds: 150));
      expect(env.state.sseConnected, isFalse);
      expect(env.state.pollInterval, const Duration(seconds: 3));
      expect(env.state.listError, isNull);
      expect(sseAttempts, greaterThan(1)); // 退避低频重试，不狂连
      env.state.stopPolling();
    });
  });

  group('SseClient', () {
    test('心跳看门狗：长时间无字节判定假死并重连', () async {
      var attempts = 0;
      final states = <bool>[];
      late StreamController<List<int>> body;
      final client = SseClient(
        baseUrl: 'http://localhost:9',
        tokenStorage: InMemoryTokenStorage()..writeToken('tok'),
        onInvalidate: () {},
        onConnectionChanged: states.add,
        heartbeatTimeout: const Duration(milliseconds: 400),
        backoffSchedule: const [Duration(milliseconds: 20)],
        httpClientFactory: () => MockClient.streaming((request, b) async {
          attempts++;
          body = StreamController<List<int>>();
          return http.StreamedResponse(body.stream, 200);
        }),
      );
      addTearDown(() async {
        client.stop();
        await body.close();
      });
      client.start();
      await Future<void>.delayed(const Duration(milliseconds: 30));
      body.add(utf8.encode('event: ready\ndata: {}\n\n'));
      await waitFor(() => client.isConnected, what: 'ready');
      // 不再发任何字节（含 ping）：看门狗触发断开 + 重连。
      await waitFor(() => attempts > 1, what: '看门狗重连');
      expect(states, containsAllInOrder([true, false]));
      expect(attempts, greaterThan(1));
      client.stop();
    });

    test('无 token 不连接、不报错', () async {
      var attempts = 0;
      final client = SseClient(
        baseUrl: 'http://localhost:9',
        tokenStorage: InMemoryTokenStorage(),
        onInvalidate: () {},
        backoffSchedule: const [Duration(milliseconds: 20)],
        httpClientFactory: () => MockClient.streaming((request, b) async {
          attempts++;
          return http.StreamedResponse(const Stream.empty(), 200);
        }),
      );
      addTearDown(client.stop);
      client.start();
      await Future<void>.delayed(const Duration(milliseconds: 70));
      expect(attempts, 0);
      expect(client.isConnected, isFalse);
      client.stop();
    });
  });
}
