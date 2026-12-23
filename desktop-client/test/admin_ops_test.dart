/// 管理员专属组测试（审计日志/AI 额度/设置迁移包/
/// 知识版本与未匹配/FAQ 候选，MockClient 不联网）。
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
import 'package:juzhong_kefu/ui/admin_ops_tabs.dart';

http.Response _json(Object body) => http.Response.bytes(
  utf8.encode(jsonEncode(body)),
  200,
  headers: const {'content-type': 'application/json; charset=utf-8'},
);

Map<String, dynamic> _quotaJson() => {
  'mode': 'pack',
  'balance': 10000,
  'totalGranted': 10000,
  'totalUsed': 3,
  'lowBalance': false,
  'exhausted': false,
  'lowThreshold': 500,
  'packs': [
    {'code': 'pack99', 'name': '入门包', 'priceCents': 9900, 'credits': 10000},
  ],
  'updatedAt': '2026-12-22T00:00:00.000Z',
};

void main() {
  test('管理员组模型解析', () {
    final audit = AuditLogPage.fromJson({
      'total': 2,
      'truncated': true,
      'limit': 200,
      'items': [
        {
          'id': 1,
          'actorName': 'admin',
          'actorRole': 'admin',
          'action': 'adjustAiQuota',
          'actionLabel': '调整 AI 额度',
          'outcome': 'failure',
          'target': '',
          'detail': '余额不能为负',
          'ip': '127.0.0.1',
          'createdAt': '2026-12-22T00:00:00.000Z',
        },
      ],
    });
    expect(audit.truncated, isTrue);
    expect(audit.items.single.isFailure, isTrue);
    expect(audit.items.single.roleLabel, '管理员');

    final view = AiQuotaView.fromJson({
      'quota': _quotaJson(),
      'ledgerTotal': 1,
      'ledgerTruncated': false,
      'ledgerLimit': 50,
      'ledgerGrandTotal': 5,
      'ledger': [
        {
          'id': 1,
          'delta': 10000,
          'balanceAfter': 10000,
          'kind': 'grant',
          'feature': '',
          'packCode': 'pack99',
          'amountCents': 9900,
          'operator': 'admin',
          'note': '入门包',
          'createdAt': '2026-12-22T00:00:00.000Z',
        },
      ],
    });
    expect(view.quota.isPackMode, isTrue);
    expect(view.quota.packs.single.credits, 10000);
    expect(view.ledger.single.kindLabel, '发放');
    expect(view.ledgerGrandTotal, 5);

    final unmatched = UnmatchedQuestionPage.fromJson({
      'items': [
        {
          'id': 7,
          'question': '怎么退款',
          'reason': 'no_match',
          'status': 'pending',
          'count': 3,
          'firstAt': '2026-12-22T00:00:00.000Z',
          'lastAt': '2026-12-22T01:00:00.000Z',
          'relatedConversationIds': [11, 12],
          'resolvedKnowledgeId': null,
        },
      ],
      'counts': {'pending': 1, 'ignored': 0, 'resolved': 2},
      'total': 1,
      'truncated': false,
      'limit': 100,
    });
    expect(unmatched.items.single.reasonLabel, '无匹配');
    expect(unmatched.pending, 1);

    final faq = FaqCandidatePage.fromJson({
      'items': [
        {
          'id': 3,
          'question': '运费多少',
          'answer': '满 99 包邮',
          'category': '通用',
          'sourceType': 'local_rule',
          'sourceConversationIds': [11],
          'occurrences': 2,
          'status': 'pending',
          'reviewedBy': '',
          'reviewedAt': null,
          'knowledgeId': null,
          'updatedAt': '2026-12-22T00:00:00.000Z',
        },
      ],
      'counts': {'pending': 1, 'approved': 0, 'rejected': 0},
      'total': 1,
      'truncated': false,
      'limit': 100,
    });
    expect(faq.items.single.sourceLabel, '本地规则提炼');
  });

  test('管理员组 16 个 action 封装', () async {
    final seen = <String, Map<String, dynamic>>{};
    final mock = MockClient((request) async {
      final body = jsonDecode(request.body) as Map<String, dynamic>;
      final action = body['action'] as String;
      seen[action] = Map<String, dynamic>.from(body['args'] as Map? ?? {});
      return _json({
        'data': switch (action) {
          'listAuditLogs' => {
            'total': 0,
            'truncated': false,
            'limit': 200,
            'items': [],
          },
          'exportAuditLogsCsv' => {
            'csv': '时间\r\n',
            'filename': 'juzhong-audit-logs-2026-12-22.csv',
            'count': 0,
            'truncated': false,
          },
          'getAiQuota' => {
            'quota': _quotaJson(),
            'ledgerTotal': 0,
            'ledgerTruncated': false,
            'ledgerLimit': 50,
            'ledgerGrandTotal': 0,
            'ledger': [],
          },
          'grantAiQuotaPack' ||
          'adjustAiQuota' ||
          'setAiQuotaMode' => {'quota': _quotaJson()},
          'exportSettingsBundle' => {
            'filename': 'juzhong-kefu-settings.json',
            'content': '{"format":"x"}',
            'fieldCount': 77,
            'excluded': ['密钥'],
            'secretHints': ['微信 AppSecret'],
          },
          'importSettingsBundle' => {
            'ok': true,
            'settingsRevision': 9,
            'appliedFields': ['brandName'],
            'ignoredFields': ['agents'],
            'warnings': ['迁移包开启了开放注册'],
            'sourceVersion': '4.9.8',
          },
          'listKnowledgeVersions' || 'listDeletedKnowledge' => {
            'current': null,
            'total': 0,
            'truncated': false,
            'limit': 50,
            'items': [],
          },
          'restoreKnowledgeVersion' => {
            'id': 5,
            'recreated': true,
            'imageDropped': false,
          },
          'listUnmatchedQuestions' => {
            'items': [],
            'counts': {'pending': 0, 'ignored': 0, 'resolved': 0},
            'total': 0,
            'truncated': false,
            'limit': 100,
          },
          'resolveUnmatchedQuestion' => {
            'ok': true,
            'status': 'resolved',
            'knowledgeId': 5,
            'message': '已新建 FAQ',
          },
          'extractFaqCandidates' => {
            'sourceType': 'local_rule',
            'notice': '未配置大模型，本地规则提炼',
            'scannedConversations': 2,
            'scannedPairs': 3,
            'created': 1,
            'updated': 0,
            'skipped': 0,
            'truncated': false,
          },
          'listFaqCandidates' => {
            'items': [],
            'counts': {'pending': 0, 'approved': 0, 'rejected': 0},
            'total': 0,
            'truncated': false,
            'limit': 100,
          },
          'reviewFaqCandidate' => {
            'ok': true,
            'status': 'approved',
            'knowledgeId': 6,
            'message': '已加入知识库',
          },
          _ => throw StateError('unexpected $action'),
        },
      });
    });
    final api = JuzhongApi(
      ApiClient(
        baseUrl: 'http://localhost',
        tokenStorage: InMemoryTokenStorage(),
        httpClient: mock,
      ),
    );

    await api.listAuditLogs(search: '额度', outcome: 'failure');
    expect(seen['listAuditLogs']?['outcome'], 'failure');
    final csv = await api.exportAuditLogsCsv();
    expect(csv.filename, contains('audit'));
    final quota = await api.getAiQuota(search: '凭证123');
    expect(quota.quota.balance, 10000);
    await api.grantAiQuotaPack(
      packCode: 'pack99',
      paymentRef: '凭证123',
      clientRequestId: 'grant-1',
    );
    expect(seen['grantAiQuotaPack']?['clientRequestId'], 'grant-1');
    await api.adjustAiQuota(delta: -5, note: '纠错', clientRequestId: 'adj-1');
    expect(seen['adjustAiQuota']?['delta'], -5);
    await api.setAiQuotaMode(mode: 'own_model');
    final bundle = await api.exportSettingsBundle();
    expect(bundle.secretHints, ['微信 AppSecret']);
    final imported = await api.importSettingsBundle(content: bundle.content);
    expect(imported.warnings.single, contains('开放注册'));
    await api.listKnowledgeVersions(knowledgeId: 5);
    await api.listDeletedKnowledge();
    final restored = await api.restoreKnowledgeVersion(
      knowledgeId: 5,
      versionId: 9,
    );
    expect(restored.recreated, isTrue);
    await api.listUnmatchedQuestions(status: 'pending');
    final resolved = await api.resolveUnmatchedQuestion(
      id: 7,
      mode: 'create',
      answer: '七天无理由',
    );
    expect(resolved.knowledgeId, 5);
    final extracted = await api.extractFaqCandidates(days: 7);
    expect(extracted.sourceType, 'local_rule');
    expect(seen['extractFaqCandidates']?['days'], 7);
    await api.listFaqCandidates();
    final reviewed = await api.reviewFaqCandidate(
      id: 3,
      decision: 'approve',
      locale: 'en',
    );
    expect(reviewed.knowledgeId, 6);
    expect(seen['reviewFaqCandidate']?['locale'], 'en');
    expect(seen.length, 16);
  });

  testWidgets('普通客服打开管理员页签只见说明不发请求', (tester) async {
    var requests = 0;
    final mock = MockClient((request) async {
      requests++;
      return _json({'data': {}});
    });
    final api = JuzhongApi(
      ApiClient(
        baseUrl: 'http://localhost',
        tokenStorage: InMemoryTokenStorage(),
        httpClient: mock,
      ),
    );
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Column(
            children: [
              Expanded(child: AuditLogTab(api: api, isAdmin: false)),
              Expanded(child: AiQuotaTab(api: api, isAdmin: false)),
              Expanded(child: SettingsBundleTab(api: api, isAdmin: false)),
            ],
          ),
        ),
      ),
    );
    await tester.pump();
    expect(find.textContaining('仅管理员可查看'), findsNWidgets(3));
    expect(requests, 0);
  });
}
