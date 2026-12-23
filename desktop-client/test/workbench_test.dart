/// 工作台会话聊天 widget 测试：用 http MockClient，不联网调真实服务器。
///
/// 覆盖：会话列表（桶/筛选/未读角标/演示隐藏）、聊天区（气泡、AI 标识
/// 与依据、触发器胶囊、系统消息、时间分隔、发送流程）、顶部概览条、
/// 实时访客监控页。纯逻辑（本地筛选/未读求和/时间分隔/本地分页）
/// 另有单元测试。
library;

import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:juzhong_kefu/api/actions.dart';
import 'package:juzhong_kefu/api/api_client.dart';
import 'package:juzhong_kefu/api/token_storage.dart';
import 'package:juzhong_kefu/config/app_config.dart';
import 'package:juzhong_kefu/models/models.dart';
import 'package:juzhong_kefu/state/conversation_state.dart';
import 'package:juzhong_kefu/theme/app_theme.dart';
import 'package:juzhong_kefu/ui/chat/chat_format.dart';
import 'package:juzhong_kefu/ui/visitors_page.dart';
import 'package:juzhong_kefu/ui/workbench_page.dart';

/// 固定基准时间（消息时间分隔测试用）。
final _now = DateTime.now();
String _iso(DateTime t) => t.toUtc().toIso8601String();

Map<String, dynamic> _convJson({
  required int id,
  required String visitorName,
  String channel = '网站',
  String status = 'waiting',
  String assignee = '',
  int unread = 0,
  String lastMessage = '',
  String searchText = '',
  String tags = '',
  bool isDemo = false,
  String handoffQuestion = '',
  String handoffAiAnswer = '',
  String handoffReason = '',
  String aiSummary = '',
}) {
  return {
    'id': id,
    'visitorName': visitorName,
    'contact': '',
    'channel': channel,
    'status': status,
    'priority': '普通',
    'assignee': assignee,
    'unread': unread,
    'tags': tags,
    'note': '',
    'satisfaction': null,
    'sourcePage': '',
    'routingGroup': '',
    'memberId': '',
    'isDemo': isDemo,
    'snoozedUntil': null,
    'handoffQuestion': handoffQuestion,
    'handoffAiAnswer': handoffAiAnswer,
    'handoffReason': handoffReason,
    'handoffAt': null,
    'aiSummary': aiSummary,
    'aiSummaryUpdatedAt': null,
    'handledAt': null,
    'occupancy': null,
    'lastMessage': lastMessage,
    'lastMessageSourceRef': '',
    'searchText': searchText,
    'createdAt': _iso(_now.subtract(const Duration(hours: 2))),
    'updatedAt': _iso(_now.subtract(const Duration(minutes: 5))),
  };
}

Map<String, dynamic> _msgJson({
  required int id,
  required String sender,
  required String body,
  String kind = 'text',
  String imageUrl = '',
  String sourceRef = '',
  DateTime? createdAt,
}) {
  return {
    'id': id,
    'conversationId': 1,
    'sender': sender,
    'body': body,
    'kind': kind,
    'imageUrl': imageUrl,
    'deliveryStatus': 'sent',
    'failureReason': '',
    'sourceRef': sourceRef,
    'sensitiveHits': '',
    'createdAt': _iso(createdAt ?? _now),
  };
}

///  canned Mock 服务：按 action 返回固定数据，并记录收到的 action 名
///（供断言“点了某桶后是否按该桶拉取”等）。
class MockServer {
  MockServer({this.messageCount = 6});

  /// getConversation 返回的消息条数（分页测试用，默认 6 条）。
  final int messageCount;

  final List<String> actions = [];
  final List<Map<String, dynamic>> argsList = [];

  http.Client get client => MockClient((request) async {
    final body = jsonDecode(request.body) as Map<String, dynamic>;
    final action = body['action'] as String;
    final args = Map<String, dynamic>.from(body['args'] as Map);
    actions.add(action);
    argsList.add(args);
    return http.Response(
      jsonEncode({'data': _respond(action, args)}),
      200,
      headers: {'content-type': 'application/json'},
    );
  });

  Map<String, dynamic> _respond(String action, Map<String, dynamic> args) {
    switch (action) {
      case 'getSession':
        return {
          'user': {
            'id': 1,
            'username': 'agent1',
            'name': '客服A',
            'role': 'agent',
            'agentName': '客服A',
          },
        };
      case 'listConversations':
        return {
          'conversations': [
            _convJson(
              id: 1,
              visitorName: '访客甲',
              channel: '网站',
              status: 'waiting',
              unread: 2,
              lastMessage: '你好，请问怎么退款？',
              searchText: '你好 请问怎么退款',
              tags: '退款',
              handoffQuestion: '怎么退款？',
              handoffAiAnswer: '退款请在订单页申请。',
              handoffReason: '访客要求人工',
              aiSummary: '要点：咨询退款流程。',
            ),
            _convJson(
              id: 2,
              visitorName: '访客乙',
              channel: '公众号',
              status: 'active',
              assignee: '客服A',
              lastMessage: '好的，谢谢',
              searchText: '好的 谢谢',
            ),
            _convJson(
              id: 3,
              visitorName: '演示访客',
              status: 'waiting',
              lastMessage: '演示消息',
              searchText: '演示消息',
              isDemo: true,
            ),
          ],
        };
      case 'getConversation':
        final aiAt = _now.subtract(const Duration(minutes: 9));
        final messages = <Map<String, dynamic>>[];
        if (messageCount <= 6) {
          messages.addAll([
            _msgJson(
              id: 1,
              sender: 'visitor',
              body: '你好，请问怎么退款？',
              createdAt: _now.subtract(const Duration(minutes: 10)),
            ),
            _msgJson(
              id: 2,
              sender: 'ai',
              body: '退款请在订单页申请。',
              sourceRef: '知识库：退款政策',
              createdAt: aiAt,
            ),
            _msgJson(
              id: 3,
              sender: 'visitor',
              body: '好的',
              createdAt: _now.subtract(const Duration(minutes: 8)),
            ),
            _msgJson(
              id: 4,
              sender: 'system',
              body: '客服 客服A 已接入',
              createdAt: _now.subtract(const Duration(minutes: 7)),
            ),
            _msgJson(
              id: 5,
              sender: 'agent',
              body: '您好，我来帮您处理',
              createdAt: _now.subtract(const Duration(minutes: 6)),
            ),
            _msgJson(
              id: 6,
              sender: 'visitor',
              body: '[表情]',
              kind: 'image',
              imageUrl: 'sticker:happy',
              createdAt: _now.subtract(const Duration(minutes: 5)),
            ),
          ]);
        } else {
          for (var i = 0; i < messageCount; i++) {
            messages.add(
              _msgJson(
                id: 100 + i,
                sender: i.isEven ? 'visitor' : 'agent',
                body: '历史消息 $i',
                createdAt: _now.subtract(Duration(minutes: messageCount - i)),
              ),
            );
          }
        }
        return {
          'conversation': _convJson(
            id: 1,
            visitorName: '访客甲',
            channel: '网站',
            status: 'waiting',
            unread: 2,
            lastMessage: '你好，请问怎么退款？',
            searchText: '你好 请问怎么退款',
            tags: '退款',
            handoffQuestion: '怎么退款？',
            handoffAiAnswer: '退款请在订单页申请。',
            handoffReason: '访客要求人工',
            aiSummary: '要点：咨询退款流程。',
          ),
          'messages': messages,
          'latestTransfer': null,
          'events': [],
        };
      case 'listTriggerLogs':
        return {
          'items': [
            {
              'id': 1,
              'ruleId': 1,
              'ruleName': '退款自动回复',
              'conversationId': 1,
              'event': 'message_received',
              'eventLabel': '收到访客消息',
              'matchedConditions': '关键词：退款',
              'actions': [
                {'type': 'auto_reply', 'ok': true, 'detail': '已回复'},
              ],
              'status': 'success',
              // 与 AI 消息同一时刻，供触发器胶囊时间邻近匹配。
              'createdAt': _iso(_now.subtract(const Duration(minutes: 9))),
            },
          ],
        };
      case 'stats':
        return {
          'range': 'all',
          'total': 10,
          'todayCount': 5,
          'bot': 1,
          'waiting': 2,
          'active': 1,
          'closed': 6,
          'aiResolvedRate': 0.5,
          'satisfactionAvg': 4.5,
          'satisfactionCount': 2,
          'avgFirstResponseSeconds': 30,
          'firstResponseCount': 5,
          'handoffCount': 2,
          'handoffRate': 0.2,
          'messageTotal': 100,
          'ticketOpen': 3,
          'callsTotal': 0,
          'callsMissed': 0,
          'slaResolveRate': 1.0,
          'slaResolvedCount': 1,
          'slaOverdueOpen': 0,
          'memberStats': {
            'totalMembers': 0,
            'byLevel': [],
            'memberConvs': 0,
            'memberConvRate': 0,
          },
          'byChannel': [],
          'trend': [],
          'byAgent': [],
          'comparisons': {},
        };
      case 'listNotifications':
        return {
          'items': [
            {
              'id': 1,
              'agentName': '客服B',
              'conversationId': 1,
              'type': 'takeover',
              'title': '会话被抢接',
              'body': '访客甲的会话被客服B抢接',
              'isRead': false,
              'createdAt': _iso(_now.subtract(const Duration(minutes: 3))),
            },
          ],
        };
      case 'listPhrases':
        return {
          'items': [
            {
              'id': 1,
              'title': '问候',
              'body': '您好，请问有什么可以帮您？',
              'category': '通用',
              'scope': 'team',
              'owner': '',
              'isDemo': false,
            },
          ],
        };
      case 'listMacros':
        return {
          'items': [
            {
              'id': 1,
              'name': '退款流程',
              'replyBody': '',
              'addTags': '',
              'assignee': '',
              'setStatus': '',
            },
          ],
        };
      case 'listSkillGroups':
        return {
          'items': [
            {
              'id': 1,
              'name': '售后组',
              'description': '',
              'questionTypes': '退款',
              'members': ['客服A'],
            },
          ],
        };
      case 'getSettings':
        return {
          'settings': {
            'brandName': '聚众客服',
            'aiName': 'AI 客服',
            'memberLevelNames': ['普通', '银卡', '金卡', '钻石卡'],
            'memberLevels': {},
            'avatarUrls': {},
          },
        };
      case 'getAiQuality':
        return {'quality': null};
      case 'getCustomerTimeline':
        return {'events': []};
      case 'agentSend':
        return {
          'ok': true,
          'delivered': true,
          'failureReason': '',
          'needConfirm': false,
          'hits': [],
        };
      case 'listVisitors':
        return {
          'visitors': [
            {
              'visitorId': 'v-1',
              'name': '访客丙',
              'currentUrl': 'https://example.com/product',
              'currentTitle': '商品页',
              'referrerDomain': 'baidu.com',
              'sourceType': 'search',
              'device': 'desktop',
              'browser': 'Chrome',
              'region': '',
              'firstSeenAt': _iso(_now.subtract(const Duration(minutes: 10))),
              'lastSeenAt': _iso(_now),
              'pageEnteredAt': _iso(_now.subtract(const Duration(seconds: 90))),
              'staySeconds': 90,
              'totalSeconds': 200,
              'hasConversation': false,
              'conversationId': null,
              'pendingInvite': null,
              'lastInvite': null,
            },
          ],
          'onlineCount': 1,
          'unchattedCount': 1,
        };
      case 'getVisitorHistory':
        return {
          'visitor': {
            'visitorId': 'v-1',
            'name': '访客丙',
            'firstSeenAt': _iso(_now.subtract(const Duration(days: 1))),
            'lastSeenAt': _iso(_now),
            'visitCount': 2,
            'online': true,
          },
          'events': [
            {
              'id': 1,
              'type': 'page_view',
              'detail': '商品页',
              'createdAt': _iso(_now.subtract(const Duration(minutes: 2))),
            },
          ],
        };
      case 'inviteVisitor':
        return {'inviteId': 7, 'alreadyInvited': false};
      case 'markNotificationsRead':
        return {'ok': true, 'readCount': 1};
      case 'searchAll':
        return {
          'keyword': args['keyword'],
          'total': 3,
          'truncated': false,
          'items': [
            {
              'kind': 'message',
              'id': 11,
              'conversationId': 1,
              'title': '访客甲',
              'snippet': '你好，请问怎么退款？',
              'meta': '访客',
              'isDemo': false,
              'createdAt': _iso(_now),
            },
            {
              'kind': 'ticket',
              'id': 21,
              'conversationId': null,
              'title': '退款工单',
              'snippet': '客户申请退款到银行卡',
              'meta': '待处理',
              'isDemo': false,
              'createdAt': _iso(_now),
            },
            {
              'kind': 'knowledge',
              'id': 31,
              'conversationId': null,
              'title': '退款政策',
              'snippet': '退款请在订单页申请',
              'meta': '通用',
              'isDemo': false,
              'createdAt': _iso(_now),
            },
          ],
        };
      default:
        return {'ok': true};
    }
  }
}

JuzhongApi _makeApi(MockServer server) {
  final client = ApiClient(
    baseUrl: 'https://kefu.example.com',
    tokenStorage: InMemoryTokenStorage(),
    httpClient: server.client,
  );
  return JuzhongApi(client);
}

const _testAccount = Account(
  id: 1,
  username: 'agent1',
  name: '客服A',
  role: 'agent',
  agentName: '客服A',
);

Future<AppConfig> _testConfig() async {
  SharedPreferences.setMockInitialValues({});
  return AppConfig.load();
}

void main() {
  group('本地筛选 / 未读求和 / 时间分隔（纯逻辑）', () {
    final convs = [
      Conversation.fromJson(
        _convJson(
          id: 1,
          visitorName: '访客甲',
          channel: '网站',
          unread: 2,
          lastMessage: '怎么退款？',
          searchText: '怎么退款',
        ),
      ),
      Conversation.fromJson(
        _convJson(
          id: 2,
          visitorName: '访客乙',
          channel: '公众号',
          status: 'active',
          unread: 3,
          lastMessage: '查物流',
          searchText: '查物流',
        ),
      ),
      Conversation.fromJson(
        _convJson(
          id: 3,
          visitorName: '演示访客',
          unread: 5,
          lastMessage: '演示',
          searchText: '演示',
          isDemo: true,
        ),
      ),
    ];

    test('默认隐藏演示对话，未读本地求和', () {
      expect(filterConversationList(convs), hasLength(2));
      expect(unreadTotalOf(convs), 10);
      expect(unreadTotalOf(filterConversationList(convs)), 5);
    });

    test('显示演示开关打开后出现演示对话', () {
      expect(filterConversationList(convs, showDemo: true), hasLength(3));
    });

    test('渠道筛选是本地精确匹配', () {
      expect(filterConversationList(convs, channel: '公众号'), hasLength(1));
      expect(
        filterConversationList(convs, channel: '公众号').first.visitorName,
        '访客乙',
      );
    });

    test('关键词搜 searchText 与访客名', () {
      expect(filterConversationList(convs, keyword: '退款'), hasLength(1));
      expect(filterConversationList(convs, keyword: '访客乙'), hasLength(1));
      expect(filterConversationList(convs, keyword: '不存在'), isEmpty);
    });

    test('时间分隔：首条显示；同日 30 分钟内不显示；满 30 分钟显示；跨天显示', () {
      final base = DateTime(2026, 12, 10, 10, 0);
      expect(showTimeSeparator(null, base), isTrue);
      expect(
        showTimeSeparator(base, base.add(const Duration(minutes: 29))),
        isFalse,
      );
      expect(
        showTimeSeparator(base, base.add(const Duration(minutes: 30))),
        isTrue,
      );
      expect(showTimeSeparator(base, DateTime(2026, 12, 11, 9, 0)), isTrue);
    });

    test('桶的 apiValue 与中文名', () {
      expect(ConversationBucket.mine.apiValue, 'mine');
      expect(ConversationBucket.waiting.label, '等待中');
      expect(ConversationBucket.snoozed.label, '已暂停');
      expect(ConversationBucket.closed.label, '已关闭');
    });

    test('AI 摘要解析：要点/待办/情绪三段，解析失败全文作摘要', () {
      final parsed = parseAiSummary('要点：咨询退款流程。\n待办：跟进退款。\n情绪：焦虑');
      expect(parsed['要点'], '咨询退款流程。');
      expect(parsed['待办'], '跟进退款。');
      expect(parsed['情绪'], '焦虑');
      final fallback = parseAiSummary('一段没有分段的摘要');
      expect(fallback['摘要'], '一段没有分段的摘要');
      expect(parseAiSummary(''), isEmpty);
    });

    test('星标与告警筛选（待接入超 15 分钟为告警）', () {
      expect(
        filterConversationList(convs, onlyStarred: true, starredIds: {1}),
        hasLength(1),
      );
      expect(
        filterConversationList(
          convs,
          onlyStarred: true,
          starredIds: {2},
        ).first.visitorName,
        '访客乙',
      );
      // 访客甲待接入已 2 小时 → 告警；访客乙接待中不告警。
      final alerts = filterConversationList(convs, onlyAlerts: true);
      expect(alerts, hasLength(1));
      expect(alerts.first.visitorName, '访客甲');
      expect(waitingMinutesOf(convs.first), greaterThanOrEqualTo(110));
    });
  });

  group('ConversationState（MockClient）', () {
    test('消息本地分页：40 条只先显示后 30 条，加载更多后全显', () async {
      final server = MockServer(messageCount: 40);
      final state = ConversationState(
        api: _makeApi(server),
        myAgentName: '客服A',
      );
      await state.refreshList();
      await state.selectConversation(1);
      expect(state.detail?.messages.length, 40);
      expect(state.visibleMessages.length, 30);
      expect(state.hasMoreMessages, isTrue);
      state.loadMoreMessages();
      expect(state.visibleMessages.length, 40);
      expect(state.hasMoreMessages, isFalse);
      state.dispose();
    });

    test('触发器胶囊：AI 消息按时间邻近匹配到规则名', () async {
      final server = MockServer();
      final state = ConversationState(
        api: _makeApi(server),
        myAgentName: '客服A',
      );
      await state.selectConversation(1);
      final ai = state.detail!.messages.firstWhere((m) => m.sender == 'ai');
      // selectConversation 内 _loadConversationExtras 是 unawaited
      // 异步加载，触发器日志到达前匹配不到；轮询等待最多 1 秒。
      for (var i = 0; i < 50 && state.triggerRuleNameFor(ai) == null; i++) {
        await Future<void>.delayed(const Duration(milliseconds: 20));
      }
      expect(state.triggerRuleNameFor(ai), '退款自动回复');
      state.dispose();
    });

    test('发送文字：agentSend 成功后刷新详情', () async {
      final server = MockServer();
      final state = ConversationState(
        api: _makeApi(server),
        myAgentName: '客服A',
      );
      await state.selectConversation(1);
      final outcome = await state.sendText('您好，我来帮您处理');
      expect(outcome.kind, SendOutcomeKind.sent);
      expect(server.actions.where((a) => a == 'agentSend'), hasLength(1));
      state.dispose();
    });
  });

  group('WorkbenchPage widget（MockClient）', () {
    late MockServer server;
    late JuzhongApi api;
    late AppConfig config;

    setUp(() async {
      server = MockServer();
      api = _makeApi(server);
      config = await _testConfig();
    });

    Future<void> pumpWorkbench(WidgetTester tester) async {
      // 1100 高：聊天区能同时容下转人工摘要卡片 + AI 摘要卡片 +
      // 6 条消息 + 两排工具条输入框（800 高时最早的 AI 消息会被
      // ListView.builder 挤出可视区而不参与构建）。
      tester.view.physicalSize = const Size(1280, 1100);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      await tester.pumpWidget(
        MaterialApp(
          theme: appTheme(),
          home: WorkbenchPage(
            config: config,
            onLoggedOut: () {},
            api: api,
            initialAccount: _testAccount,
          ),
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));
      await tester.pump(const Duration(milliseconds: 100));
    }

    testWidgets('会话列表渲染：桶、未读角标、演示默认隐藏', (tester) async {
      await pumpWorkbench(tester);
      expect(find.text('访客甲'), findsWidgets);
      expect(find.text('访客乙'), findsOneWidget);
      // 演示对话默认隐藏。
      expect(find.text('演示访客'), findsNothing);
      // 未读角标：访客甲 2 条未读 + 导航角标。
      expect(find.text('2'), findsWidgets);
      // 5 个桶齐全（“等待中”同时出现在顶部概览条，故为 findsWidgets）。
      for (final label in ['我的', '全部', '已暂停', '已关闭']) {
        expect(find.text(label), findsOneWidget);
      }
      expect(find.text('等待中'), findsWidgets);
    });

    testWidgets('顶部概览条显示 stats 全部范围真实数据', (tester) async {
      await pumpWorkbench(tester);
      expect(find.text('今日对话'), findsOneWidget);
      expect(find.text('等待中'), findsWidgets);
      expect(find.text('待处理工单'), findsOneWidget);
      // 数值 5 / 2 / 3 出现在概览条。
      expect(find.text('5'), findsWidgets);
      expect(find.text('3'), findsWidgets);
    });

    testWidgets('关键词搜索本地过滤列表 + 全文检索面板分组', (tester) async {
      await pumpWorkbench(tester);
      final searchField = find.byWidgetPredicate(
        (w) =>
            w is TextField && w.decoration?.hintText == '搜索会话 / 工单 / 知识库（全文检索）',
      );
      await tester.enterText(searchField, '退款');
      await tester.pump();
      expect(find.text('访客甲'), findsWidgets);
      expect(find.text('访客乙'), findsNothing);
      // 防抖 350ms 后调 searchAll，面板按会话消息/工单/知识库分组。
      await tester.pump(const Duration(milliseconds: 400));
      await tester.pump();
      expect(server.actions.where((a) => a == 'searchAll'), hasLength(1));
      expect(
        find.textContaining('全文检索（全部会话消息 / 工单 / 知识库）· 3 条'),
        findsOneWidget,
      );
      expect(find.text('会话消息（1）'), findsOneWidget);
      expect(find.text('工单（1）'), findsOneWidget);
      expect(find.text('知识库（1）'), findsOneWidget);
      // 键盘 ↓ 移到工单命中，Enter 直达工单页。
      await tester.sendKeyEvent(LogicalKeyboardKey.arrowDown);
      await tester.pump();
      await tester.sendKeyEvent(LogicalKeyboardKey.enter);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));
      expect(find.text('工单'), findsWidgets);
      expect(server.actions.where((a) => a == 'listTickets'), isNotEmpty);
    });

    testWidgets('点开会话：消息流含 AI 标识、依据、触发器胶囊与系统消息', (tester) async {
      await pumpWorkbench(tester);
      await tester.tap(find.text('访客甲').first);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));
      await tester.pump(const Duration(milliseconds: 100));
      // 转人工摘要卡片。
      expect(find.text('转人工摘要'), findsOneWidget);
      expect(find.text('怎么退款？'), findsWidgets);
      // AI 消息正文 + AI 回答标识 + 依据。
      expect(find.text('退款请在订单页申请。'), findsWidgets);
      expect(find.text('AI 回答'), findsOneWidget);
      expect(find.textContaining('知识库：退款政策'), findsOneWidget);
      // 触发器自动回复胶囊 + 规则名（与 AI 消息同一时刻的日志匹配）。
      expect(find.textContaining('触发器自动回复'), findsOneWidget);
      expect(find.textContaining('退款自动回复'), findsOneWidget);
      // 系统消息居中显示。
      expect(find.text('客服 客服A 已接入'), findsOneWidget);
      // 表情消息占位（无打包表情图时显示中文名）。
      expect(find.textContaining('小聚表情'), findsOneWidget);
      // 输入框可用（waiting 会话未被他人占用）。
      expect(find.text('接入'), findsOneWidget);
    });

    testWidgets('发送文字：调 agentSend，输入框清空', (tester) async {
      await pumpWorkbench(tester);
      await tester.tap(find.text('访客甲').first);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));
      final composerField = find.byWidgetPredicate(
        (w) => w is TextField && w.decoration?.hintText == '输入消息，Enter 发送…',
      );
      await tester.enterText(composerField, '您好，我来帮您处理');
      await tester.pump();
      await tester.tap(find.text('发送'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));
      expect(server.actions.where((a) => a == 'agentSend'), hasLength(1));
      final field = tester.widget<TextField>(composerField);
      expect(field.controller?.text ?? '', isEmpty);
    });

    testWidgets('Enter 发送：按 Enter 调 agentSend 并清空', (tester) async {
      await pumpWorkbench(tester);
      await tester.tap(find.text('访客甲').first);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));
      final composerField = find.byWidgetPredicate(
        (w) => w is TextField && w.decoration?.hintText == '输入消息，Enter 发送…',
      );
      await tester.enterText(composerField, '你好');
      await tester.pump();
      await tester.sendKeyEvent(LogicalKeyboardKey.enter);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));
      expect(server.actions.where((a) => a == 'agentSend'), hasLength(1));
      final field = tester.widget<TextField>(composerField);
      expect(field.controller?.text ?? '', isEmpty);
    });

    testWidgets('Ctrl+Enter 模式：Enter 换行不发送，Ctrl+Enter 发送', (tester) async {
      SharedPreferences.setMockInitialValues({
        'juzhong-send-key-mode': 'ctrlEnter',
      });
      await pumpWorkbench(tester);
      await tester.tap(find.text('访客甲').first);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));
      await tester.pump(const Duration(milliseconds: 100));
      final composerField = find.byWidgetPredicate(
        (w) =>
            w is TextField && w.decoration?.hintText == '输入消息，Ctrl+Enter 发送…',
      );
      await tester.enterText(composerField, '你好');
      await tester.pump();
      // 单独 Enter 只换行，不发送。
      await tester.sendKeyEvent(LogicalKeyboardKey.enter);
      await tester.pump();
      expect(server.actions.where((a) => a == 'agentSend'), isEmpty);
      // Ctrl+Enter 发送。
      await tester.sendKeyDownEvent(LogicalKeyboardKey.control);
      await tester.sendKeyEvent(LogicalKeyboardKey.enter);
      await tester.sendKeyUpEvent(LogicalKeyboardKey.control);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));
      expect(server.actions.where((a) => a == 'agentSend'), hasLength(1));
    });

    testWidgets('切换到“我的”桶时按 mine 拉取', (tester) async {
      await pumpWorkbench(tester);
      // actions 与 argsList 按下标一一对应，两表都要清，
      // 否则按 indexOf 取到的 args 会错位到别的 action。
      server.actions.clear();
      server.argsList.clear();
      await tester.tap(find.text('我的'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));
      expect(server.actions, contains('listConversations'));
      final idx = server.actions.indexOf('listConversations');
      expect(server.argsList[idx]['bucket'], 'mine');
    });

    testWidgets('导航 6 项 + 列表行含等待时长/渠道标识/告警', (tester) async {
      await pumpWorkbench(tester);
      for (final label in ['会话', '实时访客', '统计', '设置']) {
        expect(find.text(label), findsOneWidget);
      }
      // “工单”“知识库”同时出现在右侧档案栏 Tab 上。
      expect(find.text('工单'), findsWidgets);
      expect(find.text('知识库'), findsWidgets);
      // 分类收件箱筛选 chip。
      expect(find.text('已星标'), findsOneWidget);
      expect(find.text('仅看告警'), findsOneWidget);
      // 访客甲待接入已 2 小时：等待时长 + 告警 chip。
      expect(find.textContaining('已等'), findsWidgets);
      expect(find.text('告警'), findsWidgets);
      // 渠道小标识（网站取前两字）。
      expect(find.text('网站'), findsWidgets);
    });

    testWidgets('点开会话：顶部固定 AI 摘要卡片（可折叠/可编辑）', (tester) async {
      await pumpWorkbench(tester);
      await tester.tap(find.text('访客甲').first);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));
      await tester.pump(const Duration(milliseconds: 100));
      // “AI 会话摘要”同时出现在聊天区顶部卡片与右侧档案栏。
      expect(find.text('AI 会话摘要'), findsWidgets);
      expect(find.text('要点'), findsOneWidget);
      expect(find.text('咨询退款流程。'), findsWidgets);
    });

    testWidgets('星标切换：点星标后仅看星标只剩该会话', (tester) async {
      await pumpWorkbench(tester);
      // 点访客甲行内的星标（空心 → 实心）。
      final star = find.byIcon(Icons.star_border).first;
      await tester.tap(star);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));
      expect(find.byIcon(Icons.star), findsOneWidget);
      await tester.tap(find.text('已星标'));
      await tester.pump();
      expect(find.text('访客甲'), findsWidgets);
      expect(find.text('访客乙'), findsNothing);
    });
  });

  group('VisitorsPage widget（MockClient）', () {
    testWidgets('在线访客列表 + 邀请对话', (tester) async {
      final server = MockServer();
      final api = _makeApi(server);
      tester.view.physicalSize = const Size(1280, 800);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      await tester.pumpWidget(
        MaterialApp(
          theme: appTheme(),
          home: Scaffold(body: VisitorsPage(api: api)),
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));
      expect(find.text('访客丙'), findsOneWidget);
      expect(find.textContaining('商品页'), findsWidgets);
      expect(find.text('在线 1 人'), findsOneWidget);
      await tester.tap(find.text('邀请对话').first);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));
      expect(server.actions.where((a) => a == 'inviteVisitor'), hasLength(1));
      // 详情抽屉：点行打开，显示历史访问记录。
      await tester.tap(find.text('访客丙'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));
      expect(find.text('访客详情'), findsOneWidget);
      expect(find.text('历史访问记录'), findsOneWidget);
    });
  });
}
