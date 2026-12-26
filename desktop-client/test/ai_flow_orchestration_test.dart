/// AI 流程编排对齐测试（客户端 v0.35.0 候选，对齐
/// 服务端 v4.9.19 候选）：节点链查看、保存前校验
/// 问题展示、试运行面板与结果（标注试运行未发送）、
/// 渠道 AI 配置（普通客服只读、管理员可编辑、来源
/// 明示）、判定链新 outcome/sourceType 中文标注与
/// 未知值原文兼容、settings 阈值字段旧服务端兼容。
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
import 'package:juzhong_kefu/state/auth_state.dart';
import 'package:juzhong_kefu/ui/ai_flow_orchestration_widgets.dart';
import 'package:juzhong_kefu/ui/ai_flows_tab.dart';
import 'package:juzhong_kefu/ui/settings/group_channel_ai.dart';

final _calls = <(String, Map<String, dynamic>)>[];

http.Response _json(Object body, int code) => http.Response.bytes(
  utf8.encode(jsonEncode(body)),
  code,
  headers: const {'content-type': 'application/json; charset=utf-8'},
);

MockClient _mock(Map<String, Map<String, dynamic>> data) => MockClient((
  request,
) async {
  final body = jsonDecode(request.body) as Map<String, dynamic>;
  final action = body['action'] as String;
  _calls.add((action, Map<String, dynamic>.from(body['args'] as Map? ?? {})));
  final result = data[action];
  if (result == null) {
    return _json({'error': '未知接口: $action'}, 500);
  }
  if (result.containsKey('__error__')) {
    return _json({'error': result['__error__']}, 500);
  }
  return _json({'data': result}, 200);
});

JuzhongApi _api(Map<String, Map<String, dynamic>> data) => JuzhongApi(
  ApiClient(
    baseUrl: 'https://kefu.example.com',
    tokenStorage: InMemoryTokenStorage(),
    httpClient: _mock(data),
  ),
);

const _chain = {
  'nodes': [
    {
      'id': 'trigger',
      'kind': 'trigger',
      'label': '触发条件：退货流程',
      'detail': '访客消息含任一关键词触发：退货',
      'stepIndex': 0,
    },
    {
      'id': 'step:1',
      'kind': 'step',
      'label': '第 1 步：查订单',
      'detail': '请提供订单号',
      'stepIndex': 1,
    },
    {
      'id': 'handoff',
      'kind': 'handoff',
      'label': '转人工',
      'detail': '访客回复「转人工」时进人工队列',
      'stepIndex': 0,
    },
    {
      'id': 'end',
      'kind': 'end',
      'label': '结束',
      'detail': '走完最后一步后结束流程',
      'stepIndex': 0,
    },
  ],
  'edges': [
    {'from': 'trigger', 'to': 'step:1', 'label': '命中关键词'},
    {'from': 'step:1', 'to': 'end', 'label': '走完最后一步'},
    {'from': 'step:1', 'to': 'handoff', 'label': '回复转人工'},
  ],
  'linear': true,
  'branchSupported': false,
  'note': '当前流程为线性编号步骤（无分支/跳转字段），节点链按真实结构呈现。',
};

const _flow = {
  'id': 1,
  'name': '退货流程',
  'triggerKeywords': ['退货'],
  'steps': [
    {'title': '查订单', 'body': '请提供订单号'},
  ],
  'enabled': true,
  'sortOrder': 0,
  'hits': 3,
  'nodeChain': _chain,
};

const _dryRun = {
  'dryRun': true,
  'label': '试运行，未发送',
  'maskedMessage': '我要退货，手机号 138****8517',
  'channel': '网站',
  'effective': {
    'aiMode': 'always',
    'aiModeSource': 'global',
    'handoffThreshold': 0.5,
    'thresholdSource': 'channel',
  },
  'stages': [
    {
      'stage': 'channel_ai',
      'label': '渠道 AI 配置',
      'hit': true,
      'reason': '「网站」渠道 AI 模式 always（来源：全局配置）',
      'detail': '',
    },
    {
      'stage': 'flow_match',
      'label': '引导流程命中',
      'hit': true,
      'reason': '命中流程「退货流程」触发关键词「退货」',
      'detail': '触发条件：退货流程 → 第 1 步：查订单 → 结束',
    },
  ],
  'wouldReply': '「退货流程」第 1/1 步：查订单：请提供订单号',
  'wouldTransfer': false,
  'handoffReason': '',
  'matchedFlow': {'id': 1, 'name': '退货流程', 'keyword': '退货'},
  'knowledge': null,
  'actionCards': [
    {
      'type': 'record_customer_info',
      'paramSummary': '将生成记客户信息待确认卡（手机号 138****8517）',
      'basis': '访客自报信息命中本地规则',
      'willExecute': false,
    },
  ],
  'nodeChain': _chain,
  'note': '试运行，未发送：隔离模拟，不真发消息、不执行写动作/工具/大模型。',
};

Map<String, dynamic> _channelConfig({required bool canEdit}) => {
  'global': {'aiMode': 'always', 'handoffThreshold': 0.3},
  'items': [
    {
      'channel': '网站',
      'enabled': true,
      'aiMode': 'inherit',
      'effectiveAiMode': 'always',
      'aiModeSource': 'global',
      'handoffThreshold': 0.5,
      'effectiveHandoffThreshold': 0.5,
      'thresholdSource': 'channel',
    },
    {
      'channel': '公众号',
      'enabled': true,
      'aiMode': 'off',
      'effectiveAiMode': 'off',
      'aiModeSource': 'channel',
      'handoffThreshold': null,
      'effectiveHandoffThreshold': 0.3,
      'thresholdSource': 'global',
    },
  ],
  'canEdit': canEdit,
};

void main() {
  setUp(_calls.clear);

  group('模型口径', () {
    test('listAiFlows nodeChain 解析：线性无分支、主链与连线', () {
      final flow = AiFlow.fromJson(_flow);
      final chain = flow.nodeChain!;
      expect(chain.linear, isTrue);
      expect(chain.branchSupported, isFalse);
      expect(chain.structureLabel, '线性编号步骤 · 不支持分支/跳转');
      expect(chain.mainChainLabel, contains('触发条件：退货流程'));
      expect(chain.mainChainLabel, isNot(contains('转人工 →')));
      expect(chain.nodeLabel('step:1'), '第 1 步：查订单');
      expect(chain.nodes.first.kindLabel, '触发条件');
      expect(chain.note, contains('线性编号步骤'));
    });

    test('旧服务端无 nodeChain 按 null 兼容', () {
      final flow = AiFlow.fromJson({..._flow}..remove('nodeChain'));
      expect(flow.nodeChain, isNull);
    });

    test('validateAiFlow 问题分级与节点关联', () {
      final v = AiFlowValidation.fromJson({
        'valid': false,
        'issues': [
          {
            'code': 'empty_step',
            'severity': 'error',
            'message': '第 1 步为空（标题与说明都未填）',
            'nodeId': 'step:1',
          },
          {
            'code': 'broken_link',
            'severity': 'warning',
            'message': '断链示例',
            'nodeId': '',
          },
        ],
        'nodeChain': _chain,
      });
      expect(v.valid, isFalse);
      expect(v.errors.single.code, 'empty_step');
      expect(v.warnings.single.severityLabel, '提醒');
    });

    test('dryRunAiFlow 结果：未发送标注/来源/动作卡不执行', () {
      final r = AiFlowDryRun.fromJson(_dryRun);
      expect(r.label, '试运行，未发送');
      expect(r.effective.label, contains('沿用全局'));
      expect(r.effective.label, contains('渠道独立配置'));
      expect(r.actionCards.single.willExecute, isFalse);
      expect(r.actionCards.single.typeLabel, '记客户信息');
      expect(r.outcomeLabel, contains('不转人工'));
      expect(r.matchedFlow!.keyword, '退货');
    });

    test('渠道 AI 配置：配置值/生效值/来源分开明示', () {
      final cfg = ChannelAiConfig.fromJson(_channelConfig(canEdit: false));
      expect(cfg.canEdit, isFalse);
      expect(cfg.items.first.aiModeLine, contains('配置 沿用全局'));
      expect(cfg.items.first.thresholdLine, contains('生效 0.50'));
      expect(cfg.items.first.thresholdLine, contains('渠道独立配置'));
      expect(cfg.items.last.thresholdLine, contains('配置 沿用全局'));
      expect(aiModeLabel('weird_mode'), 'weird_mode');
      expect(aiConfigSourceLabel('weird'), 'weird');
    });

    test('判定日志新 outcome/sourceType 中文，未知原文兼容', () {
      for (final (outcome, label) in [
        ('flow_validation', '流程校验'),
        ('flow_dry_run', '流程试运行（未发送）'),
        ('channel_ai_config', '渠道 AI 配置'),
      ]) {
        final log = AiDecisionLog.fromJson({
          'outcome': outcome,
          'sourceType': 'admin_config',
        });
        expect(log.outcomeLabel, label);
        expect(log.isFlowOrchestration, isTrue);
      }
      expect(
        AiDecisionLog.fromJson({'sourceType': 'admin_config'}).sourceTypeLabel,
        '管理员配置',
      );
      expect(
        AiDecisionLog.fromJson({'sourceType': 'future_src'}).sourceTypeLabel,
        'future_src',
      );
      expect(
        AiDecisionLog.fromJson({'sourceType': 'none'}).sourceTypeLabel,
        '无命中来源',
      );
      expect(
        AiDecisionLog.fromJson({'outcome': 'future_out'}).outcomeLabel,
        'future_out',
      );
      final item = AiDecisionChainItem.fromJson({
        'kind': 'decision',
        'title': 'flow_dry_run',
        'detail': 'channel_ai_config admin_config',
        'status': 'flow_validation',
      });
      expect(item.displayTitle, contains('流程试运行'));
      expect(item.displayDetail, contains('渠道 AI 配置'));
      expect(item.displayDetail, contains('管理员配置'));
      expect(item.statusLabel, '流程校验');
    });

    test('settings 阈值字段：新字段解析、旧服务端缺失兼容、整包带回', () {
      final s = Settings.fromJson({
        'aiHandoffThreshold': 0.45,
        'channels': [
          {
            'name': '网站',
            'enabled': true,
            'aiMode': 'off',
            'aiHandoffThreshold': 0.5,
          },
          {'name': '公众号', 'enabled': true},
        ],
      });
      expect(s.aiHandoffThreshold, 0.45);
      expect(s.channels.first.aiMode, 'off');
      expect(s.channels.first.aiHandoffThreshold, 0.5);
      expect(s.channels.last.aiMode, 'inherit');
      expect(s.channels.last.aiHandoffThreshold, isNull);
      final json = s.toJson();
      expect(json['aiHandoffThreshold'], 0.45);
      expect((json['channels'] as List).first['aiHandoffThreshold'], 0.5);
      final old = Settings.fromJson({});
      expect(old.aiHandoffThreshold, 0.3);
    });
  });

  group('API 参数', () {
    test('validateAiFlow 带拟议 nodeLinks 预检', () async {
      final api = _api({
        'validateAiFlow': {'valid': true, 'issues': [], 'nodeChain': _chain},
      });
      final r = await api.validateAiFlow(
        name: '退货流程',
        triggerKeywords: ['退货'],
        steps: const [AiFlowStep(title: '查订单', body: '请提供订单号')],
        nodeLinks: const [AiFlowEdge(from: 'trigger', to: 'step:9')],
      );
      expect(r.valid, isTrue);
      final args = _calls.single.$2;
      expect((args['nodeLinks'] as List).single['to'], 'step:9');
    });

    test('dryRunAiFlow 草稿与渠道参数', () async {
      final api = _api({'dryRunAiFlow': _dryRun});
      await api.dryRunAiFlow(
        message: '我要退货',
        channel: '公众号',
        draft: (
          name: '退货流程',
          triggerKeywords: ['退货'],
          steps: const [AiFlowStep(title: '查订单', body: '请提供订单号')],
        ),
      );
      final args = _calls.single.$2;
      expect(args['channel'], '公众号');
      expect((args['draft'] as Map)['name'], '退货流程');
      expect(args.containsKey('flowId'), isFalse);
    });

    test('saveChannelAiConfig 阈值 null 显式传（沿用全局）', () async {
      final api = _api({
        'saveChannelAiConfig': {
          'channel': '网站',
          'effectiveAiMode': 'always',
          'aiModeSource': 'global',
          'effectiveHandoffThreshold': 0.3,
          'thresholdSource': 'global',
        },
      });
      final saved = await api.saveChannelAiConfig(
        channel: '网站',
        aiMode: 'inherit',
        handoffThreshold: null,
      );
      expect(_calls.single.$2.containsKey('handoffThreshold'), isTrue);
      expect(_calls.single.$2['handoffThreshold'], isNull);
      expect(saved.label, contains('沿用全局'));
    });
  });

  group('界面', () {
    Future<void> pumpTab(
      WidgetTester tester,
      Map<String, Map<String, dynamic>> data,
    ) async {
      tester.view.physicalSize = const Size(1400, 1000);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: AiFlowsTab(api: _api(data))),
        ),
      );
      await tester.pumpAndSettle();
    }

    testWidgets('流程展开查看节点链（线性无分支 note 照单）', (tester) async {
      await pumpTab(tester, {
        'listAiFlows': {
          'items': [_flow],
        },
        'getAiFlowStats': {
          'items': [],
          'totals': {
            'runs': 0,
            'completed': 0,
            'stuck': 0,
            'transferred': 0,
            'completionRate': null,
          },
          'recentRuns': [],
          'note': '',
        },
      });
      await tester.tap(find.text('退货流程'));
      await tester.pumpAndSettle();
      expect(find.textContaining('节点链：触发条件：退货流程'), findsOneWidget);
      expect(find.textContaining('不支持分支/跳转'), findsOneWidget);
      expect(find.textContaining('线性编号步骤（无分支/跳转字段）'), findsOneWidget);
      expect(find.textContaining('回复转人工'), findsWidgets);
    });

    testWidgets('试运行面板结果标注未发送、动作卡不执行', (tester) async {
      await pumpTab(tester, {
        'listAiFlows': {
          'items': [_flow],
        },
        'getAiFlowStats': {
          'items': [],
          'totals': {
            'runs': 0,
            'completed': 0,
            'stuck': 0,
            'transferred': 0,
            'completionRate': null,
          },
          'recentRuns': [],
          'note': '',
        },
        'dryRunAiFlow': _dryRun,
      });
      await tester.tap(find.text('试运行').first);
      await tester.pumpAndSettle();
      expect(find.text('AI 流程试运行（未发送）'), findsOneWidget);
      await tester.enterText(
        find.widgetWithText(TextField, '模拟访客消息 *'),
        '我要退货',
      );
      await tester.tap(find.text('开始试运行'));
      await tester.pumpAndSettle();
      expect(find.text('试运行，未发送'), findsWidgets);
      expect(find.textContaining('将由 AI/流程自动回复'), findsOneWidget);
      expect(find.textContaining('试运行不生成、不执行'), findsOneWidget);
      expect(find.textContaining('138****8517'), findsWidgets);
      final dry = _calls.firstWhere((c) => c.$1 == 'dryRunAiFlow');
      expect(dry.$2['message'], '我要退货');
    });

    testWidgets('编辑器保存前校验未通过拦保存并展示问题', (tester) async {
      await pumpTab(tester, {
        'listAiFlows': {
          'items': [_flow],
        },
        'getAiFlowStats': {
          'items': [],
          'totals': {
            'runs': 0,
            'completed': 0,
            'stuck': 0,
            'transferred': 0,
            'completionRate': null,
          },
          'recentRuns': [],
          'note': '',
        },
        'validateAiFlow': {
          'valid': false,
          'issues': [
            {
              'code': 'empty_step',
              'severity': 'error',
              'message': '第 1 步为空（标题与说明都未填）',
              'nodeId': 'step:1',
            },
          ],
          'nodeChain': _chain,
        },
        'saveAiFlow': {'id': 1},
      });
      await tester.tap(find.text('编辑'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('保存'));
      await tester.pumpAndSettle();
      expect(find.textContaining('保存前校验未通过'), findsWidgets);
      expect(find.textContaining('第 1 步为空'), findsOneWidget);
      expect(_calls.where((c) => c.$1 == 'saveAiFlow'), isEmpty);
      expect(_calls.where((c) => c.$1 == 'validateAiFlow'), isNotEmpty);
    });

    Future<AuthState> authWith(Map<String, Map<String, dynamic>> data) async {
      return AuthState.create(
        baseUrl: 'https://kefu.example.com',
        httpClient: _mock(data),
        persistentStorage: InMemoryTokenStorage(),
        memoryStorage: InMemoryTokenStorage(),
      );
    }

    testWidgets('渠道 AI 配置普通客服只读、来源明示', (tester) async {
      tester.view.physicalSize = const Size(1200, 1400);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final auth = await authWith({
        'getChannelAiConfig': _channelConfig(canEdit: false),
      });
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SingleChildScrollView(
              child: ChannelAiSettingsPanel(auth: auth),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.textContaining('全局配置：AI 模式 始终由 AI 接待'), findsOneWidget);
      expect(find.textContaining('渠道独立配置'), findsWidgets);
      expect(find.textContaining('普通客服，只读查看'), findsOneWidget);
      expect(find.textContaining('只读：普通客服不可修改'), findsWidgets);
      expect(find.byType(DropdownButtonFormField<String>), findsNothing);
    });

    testWidgets('渠道 AI 配置管理员可编辑保存', (tester) async {
      tester.view.physicalSize = const Size(1200, 1600);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final auth = await authWith({
        'getChannelAiConfig': _channelConfig(canEdit: true),
        'saveChannelAiConfig': {
          'channel': '网站',
          'effectiveAiMode': 'always',
          'aiModeSource': 'global',
          'effectiveHandoffThreshold': 0.5,
          'thresholdSource': 'channel',
        },
      });
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SingleChildScrollView(
              child: ChannelAiSettingsPanel(auth: auth),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byType(DropdownButtonFormField<String>), findsWidgets);
      await tester.tap(find.text('保存「网站」渠道配置'));
      await tester.pumpAndSettle();
      final save = _calls.firstWhere((c) => c.$1 == 'saveChannelAiConfig');
      expect(save.$2['channel'], '网站');
      expect(save.$2['aiMode'], 'inherit');
      expect(save.$2['handoffThreshold'], 0.5);
      expect(find.textContaining('渠道 AI 配置已保存'), findsOneWidget);
    });

    testWidgets('旧服务端无渠道配置接口如实提示', (tester) async {
      final auth = await authWith({});
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SingleChildScrollView(
              child: ChannelAiSettingsPanel(auth: auth),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.textContaining('暂不支持渠道 AI 配置'), findsOneWidget);
    });

    testWidgets('节点链组件旧数据空链明示', (tester) async {
      await tester.pumpWidget(
        const MaterialApp(
          home: Scaffold(body: AiFlowNodeChainView(chain: AiFlowNodeChain())),
        ),
      );
      expect(find.textContaining('暂无节点链数据'), findsOneWidget);
    });
  });
}
