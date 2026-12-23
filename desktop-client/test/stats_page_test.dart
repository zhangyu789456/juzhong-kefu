/// 统计页 widget 测试：用 MockClient，不联网调真实服务器。
///
/// 覆盖：关键指标一屏（对话总量/首次回复/满意率/AI 独立解决率）、
/// 12 张指标卡含环比（本期值/上期值/环比百分比与绝对差值）、
/// 上期为 0 时只显示绝对差值、时间范围切换调 stats(range)、
/// 趋势/渠道/客服排行/SLA/会员/AI 洞察区块、G11 口径说明。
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
import 'package:juzhong_kefu/ui/stats_page.dart';

class _FakeTokenStorage implements TokenStorage {
  @override
  Future<String?> readToken() async => 'test-token';

  @override
  Future<void> writeToken(String value) async {}

  @override
  Future<void> clearToken() async {}
}

Map<String, dynamic> _statsJson() {
  Map<String, dynamic> comp(num current, num previous, num delta, [num? pct]) {
    return {
      'current': current,
      'previous': previous,
      'delta': delta,
      if (pct != null) 'deltaPct': pct,
    };
  }

  return {
    'range': '7d',
    'total': 120,
    'todayCount': 25,
    'bot': 40,
    'waiting': 5,
    'active': 30,
    'closed': 85,
    'aiResolvedRate': 0.65,
    'satisfactionAvg': 4.5,
    'satisfactionCount': 20,
    'avgFirstResponseSeconds': 180,
    'firstResponseCount': 100,
    'handoffCount': 24,
    'handoffRate': 0.2,
    'messageTotal': 900,
    'ticketOpen': 8,
    'callsTotal': 12,
    'callsMissed': 2,
    'slaResolveRate': 0.9,
    'slaResolvedCount': 45,
    'slaOverdueOpen': 3,
    'memberStats': {
      'totalMembers': 50,
      'byLevel': [
        {'level': 0, 'name': '普通', 'count': 30},
        {'level': 1, 'name': '银卡', 'count': 12},
        {'level': 2, 'name': '金卡', 'count': 6},
        {'level': 3, 'name': '钻石卡', 'count': 2},
      ],
      'memberConvs': 60,
      'memberConvRate': 0.5,
    },
    'byChannel': [
      {'name': '网站', 'value': 80},
      {'name': '公众号', 'value': 40},
    ],
    'trend': [
      {'day': '12-04', 'count': 10},
      {'day': '12-05', 'count': 15},
      {'day': '12-06', 'count': 20},
    ],
    'byAgent': [
      {'name': '客服小王', 'value': 60},
      {'name': '客服小李', 'value': 40},
    ],
    'comparisons': {
      'todayCount': comp(25, 20, 5, 0.25),
      'total': comp(120, 100, 20, 0.2),
      'bot': comp(40, 35, 5, 0.1429),
      'waiting': comp(5, 8, -3, -0.375),
      'active': comp(30, 28, 2, 0.0714),
      'closed': comp(85, 70, 15, 0.2143),
      'messageTotal': comp(900, 800, 100, 0.125),
      'avgFirstResponseSeconds': comp(180, 240, -60, -0.25),
      'handoffRate': comp(0.2, 0.25, -0.05, -0.2),
      'aiResolvedRate': comp(0.65, 0.6, 0.05, 0.0833),
      'satisfactionAvg': comp(4.5, 4.2, 0.3, 0.0714),
      // 上期为 0：不给 deltaPct，只显示绝对差值。
      'ticketOpen': comp(8, 0, 8),
    },
  };
}

Map<String, dynamic> _insightsJson() {
  return {
    'topQuestions': [
      {'id': 1, 'question': '怎么退款？', 'category': '通用', 'hits': 42},
    ],
    'knowledgeGaps': [
      {'question': '发票怎么开？', 'count': 5},
    ],
    'aiResolvedRate': 0.65,
    'aiResolvedCount': 55,
    'closedCount': 85,
    'avgQualityScore': 4.2,
    'qualityCount': 30,
    'sentimentDistribution': {'positive': 20, 'neutral': 8, 'negative': 2},
  };
}

Future<void> _settle(WidgetTester tester, {int times = 5}) async {
  for (var i = 0; i < times; i++) {
    await tester.pump(const Duration(milliseconds: 50));
  }
}

void main() {
  group('StatsPage', () {
    late List<Map<String, dynamic>> seen;
    late JuzhongApi api;

    setUp(() {
      seen = <Map<String, dynamic>>[];
      final mock = MockClient((request) async {
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        final action = body['action'] as String;
        final args = Map<String, dynamic>.from(body['args'] as Map);
        seen.add({'action': action, 'args': args});
        switch (action) {
          case 'stats':
            return http.Response(
              jsonEncode({'data': _statsJson()}),
              200,
              headers: const {'content-type': 'application/json'},
            );
          case 'getAiInsights':
            return http.Response(
              jsonEncode({'data': _insightsJson()}),
              200,
              headers: const {'content-type': 'application/json'},
            );
          default:
            return http.Response(jsonEncode({'data': {}}), 200, headers: const {'content-type': 'application/json'});
        }
      });
      final client = ApiClient(
        baseUrl: 'https://kefu.example.com',
        tokenStorage: _FakeTokenStorage(),
        httpClient: mock,
      );
      api = JuzhongApi(client);
    });

    Future<void> pumpPage(WidgetTester tester) async {
      await tester.pumpWidget(
        MaterialApp(
          theme: appTheme(),
          home: Scaffold(body: StatsPage(api: api)),
        ),
      );
      await _settle(tester);
    }

    Future<void> disposePage(WidgetTester tester) async {
      await tester.pumpWidget(const MaterialApp(home: SizedBox()));
    }

    testWidgets('12 张指标卡渲染，含环比本期/上期/百分比与差值', (tester) async {
      await pumpPage(tester);

      for (final label in [
        '今日对话',
        '对话总数',
        '机器人接待',
        '待接入',
        '接待中',
        '已结束',
        '消息总数',
        '平均首次响应',
        '转人工率',
        '满意度均分',
        '未关闭工单',
      ]) {
        expect(find.text(label), findsOneWidget, reason: label);
      }
      // “AI 独立解决率”在关键指标行与全部指标各出现一次。
      expect(find.text('AI 独立解决率'), findsWidgets);

      // 今日对话：本期 25，上期 20，+5（+25.0%）。
      expect(find.text('25'), findsWidgets);
      expect(find.text('上期 20'), findsOneWidget);
      expect(find.text('较上期 +5（+25.0%）'), findsOneWidget);
      // 平均首次响应：3 分 0 秒；转人工率 20.0%；AI 独立解决率 65.0%。
      // 3 分 0 秒 / 65.0% / 4.50 / 5 在关键指标行与全部指标各出现一次。
      expect(find.text('3 分 0 秒'), findsWidgets);
      expect(find.text('20.0%'), findsOneWidget);
      expect(find.text('65.0%'), findsWidgets);
      // 满意度均分 4.50 / 5。
      expect(find.text('4.50 / 5'), findsWidgets);

      await disposePage(tester);
    });

    testWidgets('关键指标一屏：对话总量/首次回复/满意率/AI 独立解决率', (tester) async {
      await pumpPage(tester);

      expect(find.text('关键指标'), findsOneWidget);
      expect(find.text('全部指标'), findsOneWidget);
      expect(find.text('对话总量'), findsOneWidget);
      expect(find.text('首次回复'), findsOneWidget);
      expect(find.text('满意率'), findsOneWidget);
      // 满意率展示的是满意度均分（/5），服务端未提供好评占比口径。
      expect(find.text('4.50 / 5'), findsWidgets);
      // 人工 / AI 满意度分开统计服务端未提供，AI 洞察页内注明，不编造数字。
      expect(
        find.textContaining('满意度拆分：服务端未提供人工 / AI 满意度分开统计的口径'),
        findsOneWidget,
      );

      await disposePage(tester);
    });

    testWidgets('上期为 0 时只显示绝对差值、不算百分比', (tester) async {
      await pumpPage(tester);

      expect(find.text('较上期 +8（上期为 0，未算百分比）'), findsOneWidget);
      expect(find.text('上期 0'), findsOneWidget);

      await disposePage(tester);
    });

    testWidgets('切换时间范围调 stats(range=30d)', (tester) async {
      await pumpPage(tester);
      expect(
        seen.where((s) => s['action'] == 'stats').first['args']['range'],
        '7d',
      );

      await tester.tap(find.text('近 30 天'));
      await _settle(tester);
      final ranges = seen
          .where((s) => s['action'] == 'stats')
          .map((s) => s['args']['range'])
          .toList();
      expect(ranges, contains('30d'));

      await disposePage(tester);
    });

    testWidgets('趋势/渠道/客服排行/SLA/会员/AI 洞察区块渲染', (tester) async {
      await pumpPage(tester);

      expect(find.text('对话趋势'), findsOneWidget);
      expect(find.text('渠道 / 来源平台分布'), findsOneWidget);
      expect(find.text('客服排行'), findsOneWidget);
      expect(find.text('SLA 达成率'), findsOneWidget);
      expect(find.text('会员统计'), findsOneWidget);
      expect(find.text('AI 洞察'), findsOneWidget);

      expect(find.text('网站'), findsOneWidget);
      expect(find.text('客服小王'), findsOneWidget);
      expect(find.text('90.0%'), findsOneWidget);
      expect(find.text('逾期未关闭 3 单'), findsOneWidget);
      expect(find.text('50 位会员'), findsOneWidget);
      expect(find.text('怎么退款？（42 次）'), findsOneWidget);
      expect(find.text('发票怎么开？（5 次未答上来）'), findsOneWidget);

      await disposePage(tester);
    });

    testWidgets('页内注明数据口径与 G11 读取上限', (tester) async {
      await pumpPage(tester);

      expect(find.text('数据口径'), findsOneWidget);
      expect(
        find.textContaining('服务端读取上限：对话 2000 条 / 消息 10000 条 / 工单 1000 条'),
        findsOneWidget,
      );
      expect(find.textContaining('欢迎语不算'), findsOneWidget);
      expect(find.textContaining('演示数据排除'), findsOneWidget);
      expect(
        find.textContaining('人工 / AI 满意度分开统计服务端未提供'),
        findsOneWidget,
      );
      expect(find.textContaining('渠道 / 客服拆开看：渠道即来源平台'), findsOneWidget);

      await disposePage(tester);
    });
  });
}
