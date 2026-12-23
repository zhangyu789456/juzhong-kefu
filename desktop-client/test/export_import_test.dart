/// 导出导入组测试（客户端 v0.18.0）：客户/知识/会话/话术/
/// 工单 CSV 导出导入、会话记录导出、知识导入撤销接口封装
/// 与参数、CsvExportResult/KnowledgeImportRecord 新字段解析、
/// 话术 CSV 记录级解析。用 MockClient，不联网。
library;

import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:juzhong_kefu/api/actions.dart';
import 'package:juzhong_kefu/api/api_client.dart';
import 'package:juzhong_kefu/api/token_storage.dart';
import 'package:juzhong_kefu/models/models.dart';
import 'package:juzhong_kefu/ui/export_import.dart';

class _Call {
  final String action;
  final Map<String, dynamic> args;
  const _Call(this.action, this.args);
}

JuzhongApi _makeApi(
  List<_Call> calls, {
  Map<String, Map<String, dynamic>> dataByAction = const {},
}) {
  final mock = MockClient((request) async {
    final body = jsonDecode(request.body) as Map<String, dynamic>;
    final action = body['action'] as String;
    calls.add(_Call(action, Map<String, dynamic>.from(body['args'] as Map)));
    return http.Response(
      jsonEncode({
        'data': dataByAction[action] ?? {'ok': true},
      }),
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
  group('导出导入接口', () {
    test('客户导出/导入动作名、参数与计数', () async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'exportCustomersCsv': {
            'csv': '姓名\r\n张三',
            'filename': 'customers.csv',
            'count': 3,
            'truncated': true,
          },
          'importCustomersCsv': {
            'total': 3,
            'updated': 1,
            'unchanged': 1,
            'notFound': 1,
            'invalid': 0,
            'fieldValuesSkipped': 2,
          },
        },
      );
      final exp = await api.exportCustomersCsv(search: '张', fieldId: 5);
      expect(exp.count, 3);
      expect(exp.truncated, isTrue);
      expect(calls.last.action, 'exportCustomersCsv');
      expect(calls.last.args['search'], '张');
      expect(calls.last.args['fieldId'], 5);
      final imp = await api.importCustomersCsv(csv: 'x');
      expect(imp.updated, 1);
      expect(imp.fieldValuesSkipped, 2);
      expect(calls.last.action, 'importCustomersCsv');
    });

    test('知识导出带图条数、导入模式与撤销计数', () async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'exportKnowledgeCsv': {
            'csv': '问题',
            'filename': 'k.csv',
            'count': 2,
            'truncated': false,
            'imageCount': 1,
          },
          'importKnowledgeCsv': {
            'importId': 9,
            'total': 2,
            'imported': 1,
            'skipped': 0,
            'overwritten': 1,
            'invalid': 0,
          },
          'undoKnowledgeImport': {
            'importId': 9,
            'removed': 1,
            'restored': 1,
            'keptEdited': 0,
            'alreadyGone': 0,
          },
        },
      );
      final exp = await api.exportKnowledgeCsv();
      expect(exp.imageCount, 1);
      final imp = await api.importKnowledgeCsv(
        csv: 'x',
        fileName: 'a.csv',
        mode: 'overwrite',
      );
      expect(imp.importId, 9);
      expect(calls.last.args['mode'], 'overwrite');
      expect(calls.last.args['fileName'], 'a.csv');
      final undo = await api.undoKnowledgeImport(importId: 9);
      expect(undo.removed, 1);
      expect(undo.restored, 1);
      expect(calls.last.args['importId'], 9);
    });

    test('会话 CSV 与单会话记录导出参数', () async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'exportConversationsCsv': {
            'csv': 'x',
            'filename': 'c.csv',
            'count': 1,
            'truncated': false,
          },
          'exportConversationTranscript': {
            'text': '记录',
            'filename': 't.txt',
            'count': 5000,
            'total': 6000,
            'truncated': true,
          },
        },
      );
      await api.exportConversationsCsv(keyword: '退款', status: 'closed');
      expect(calls.last.args['keyword'], '退款');
      expect(calls.last.args['status'], 'closed');
      final t = await api.exportConversationTranscript(id: 42);
      expect(t.truncated, isTrue);
      expect(t.total, 6000);
      expect(calls.last.args['id'], 42);
    });

    test('话术导出范围与分批导入参数', () async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'exportPhrases': {
            'csv': 'x',
            'filename': 'p.csv',
            'count': 2,
            'truncated': false,
          },
          'importPhrases': {'added': 1, 'skipped': 1},
        },
      );
      await api.exportPhrases(scope: 'team');
      expect(calls.last.args['scope'], 'team');
      final r = await api.importPhrases(
        scope: 'personal',
        items: [
          {'title': '问候', 'body': '您好', 'category': '通用'},
        ],
      );
      expect(r.added, 1);
      expect((calls.last.args['items'] as List).length, 1);
    });

    test('工单导出筛选与导入计数', () async {
      final calls = <_Call>[];
      final api = _makeApi(
        calls,
        dataByAction: {
          'exportTicketsCsv': {
            'csv': 'x',
            'filename': 't.csv',
            'count': 1,
            'truncated': false,
          },
          'importTicketsCsv': {
            'total': 2,
            'imported': 1,
            'skipped': 1,
            'invalid': 0,
            'ownerCleared': 1,
          },
        },
      );
      await api.exportTicketsCsv(status: '待处理', search: '退款');
      expect(calls.last.args['status'], '待处理');
      final imp = await api.importTicketsCsv(csv: 'x');
      expect(imp.ownerCleared, 1);
    });
  });

  group('模型与 CSV 解析', () {
    test('KnowledgeImportRecord 撤销字段解析', () {
      final r = KnowledgeImportRecord.fromJson({
        'id': 3,
        'fileName': 'a.csv',
        'canUndo': false,
        'legacyNoSnapshot': false,
        'undoneAt': '2026-12-22T02:00:00.000Z',
        'undoneBy': '管理员',
        'undoRemoved': 2,
        'undoRestored': 1,
        'undoKept': 1,
      });
      expect(r.undoneBy, '管理员');
      expect(r.undoRemoved, 2);
      expect(r.toJson()['undoKept'], 1);
    });

    test('话术 CSV 记录级解析：引号换行/逗号/公式前缀还原', () {
      const csv =
          '\uFEFF标题,分类,范围,内容\r\n'
          '"问候","通用","团队话术","您好，\r\n请问有什么可以帮您？"\r\n'
          '"公式","售后","个人话术","\'=1+1 不是公式"\r\n'
          '"空内容","通用","个人话术",""\r\n';
      final items = parsePhrasesCsv(csv);
      expect(items.length, 2);
      expect(items[0]['body'], '您好，\r\n请问有什么可以帮您？');
      expect(items[1]['body'], '=1+1 不是公式');
      expect(items[1]['category'], '售后');
    });
  });
}
