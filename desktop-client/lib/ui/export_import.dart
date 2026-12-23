/// 导出导入组共享件（v0.18.0）：文件保存/选择走客户端
/// 现有 FilePicker 路线（同 qa_page/funds_page 导出 CSV），
/// 导入前二次确认、结果计数明示，不静默吞错。
library;

import 'dart:convert';
import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';

import '../api/api_client.dart';
import '../models/models.dart';

void exportImportSnack(BuildContext context, String msg) {
  if (!context.mounted) return;
  ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
}

/// 保存服务端导出的 CSV（文件名服务端给，csv 带 BOM）。
/// 返回是否已保存；取消保存返回 false 不报错。
Future<bool> saveCsvExport(
  BuildContext context,
  CsvExportResult result, {
  required String fallbackName,
  String extraNote = '',
}) async {
  final path = await FilePicker.platform.saveFile(
    dialogTitle: '保存导出文件',
    fileName: result.filename.isEmpty ? fallbackName : result.filename,
    type: FileType.custom,
    allowedExtensions: const ['csv'],
  );
  if (path == null) return false;
  await File(path).writeAsString(result.csv);
  if (context.mounted) {
    exportImportSnack(
      context,
      '已导出 ${result.count} 条到 $path'
      '${result.truncated ? '（已达服务端上限，超出部分未导出）' : ''}'
      '$extraNote',
    );
  }
  return true;
}

/// 保存聊天记录 txt。
Future<bool> saveTextExport(
  BuildContext context, {
  required String text,
  required String filename,
  required int count,
  required int total,
  required bool truncated,
}) async {
  final path = await FilePicker.platform.saveFile(
    dialogTitle: '保存聊天记录',
    fileName: filename.isEmpty ? 'conversation.txt' : filename,
    type: FileType.custom,
    allowedExtensions: const ['txt'],
  );
  if (path == null) return false;
  await File(path).writeAsString(text);
  if (context.mounted) {
    exportImportSnack(
      context,
      '已导出聊天记录 $count 条到 $path'
      '${truncated ? '（共 $total 条，已达 5000 条上限截断）' : ''}',
    );
  }
  return true;
}

/// 选择要导入的 CSV 文件并读为文本（UTF-8，容错解码）。
/// 取消返回 null；超 8MB 本地先拦（服务端 csv 上限同口径）。
Future<({String name, String text})?> pickCsvText(BuildContext context) async {
  final result = await FilePicker.platform.pickFiles(
    type: FileType.custom,
    allowedExtensions: const ['csv'],
    withData: true,
  );
  if (result == null || result.files.isEmpty) return null;
  final file = result.files.single;
  if (file.size > 8 * 1024 * 1024) {
    if (context.mounted) {
      exportImportSnack(context, '文件超过 8MB 上限，请拆分后重试');
    }
    return null;
  }
  if (file.bytes == null) {
    if (context.mounted) exportImportSnack(context, '无法读取文件内容，请重试');
    return null;
  }
  return (
    name: file.name,
    text: utf8.decode(file.bytes!, allowMalformed: true),
  );
}

/// 导入二次确认（说明口径后才提交）。
Future<bool> confirmImport(
  BuildContext context, {
  required String title,
  required String body,
}) async {
  final ok = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: Text(title),
      content: Text(body),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(ctx).pop(false),
          child: const Text('取消'),
        ),
        FilledButton(
          onPressed: () => Navigator.of(ctx).pop(true),
          child: const Text('确认导入'),
        ),
      ],
    ),
  );
  return ok ?? false;
}

/// 统一跑导出：调接口 → 保存 → 失败原样提示。
Future<void> runCsvExport(
  BuildContext context,
  Future<CsvExportResult> Function() fetch, {
  required String fallbackName,
  String extraNote = '',
}) async {
  try {
    final result = await fetch();
    if (!context.mounted) return;
    await saveCsvExport(
      context,
      result,
      fallbackName: fallbackName,
      extraNote: extraNote,
    );
  } on ApiException catch (e) {
    if (context.mounted) exportImportSnack(context, e.message);
  } catch (e) {
    if (context.mounted) exportImportSnack(context, '导出失败：$e');
  }
}

/// 解析话术导出 CSV（标题,分类,范围,内容）为导入条目。
/// 记录级解析：引号内换行/逗号/双引号转义原样还原；
/// 公式开头防注入前缀（'= 等）服务端导出时加的单引号去掉。
List<Map<String, String>> parsePhrasesCsv(String csv) {
  final rows = parseCsvRecords(csv);
  final items = <Map<String, String>>[];
  for (var i = 0; i < rows.length; i++) {
    final row = rows[i];
    if (row.length < 4) continue;
    if (i == 0 && row[0].trim() == '标题') continue;
    final title = _unformula(row[0]).trim();
    final category = _unformula(row[1]).trim();
    final body = _unformula(row[3]).trim();
    if (title.isEmpty || body.isEmpty) continue;
    items.add({
      'title': title,
      'body': body,
      'category': category.isEmpty ? '通用' : category,
    });
  }
  return items;
}

String _unformula(String v) {
  if (v.length > 1 && v.startsWith("'") && '=+-@\t\r'.contains(v[1])) {
    return v.substring(1);
  }
  return v;
}

/// 通用 CSV 记录解析（RFC4180 子集：引号字段、"" 转义、
/// CRLF/LF、BOM）。
List<List<String>> parseCsvRecords(String csv) {
  var s = csv;
  if (s.startsWith('\uFEFF')) s = s.substring(1);
  final rows = <List<String>>[];
  var row = <String>[];
  var field = StringBuffer();
  var inQuotes = false;
  var i = 0;
  while (i < s.length) {
    final c = s[i];
    if (inQuotes) {
      if (c == '"') {
        if (i + 1 < s.length && s[i + 1] == '"') {
          field.write('"');
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      field.write(c);
      i++;
      continue;
    }
    if (c == '"' && field.isEmpty) {
      inQuotes = true;
      i++;
    } else if (c == ',') {
      row.add(field.toString());
      field = StringBuffer();
      i++;
    } else if (c == '\r' || c == '\n') {
      row.add(field.toString());
      field = StringBuffer();
      rows.add(row);
      row = <String>[];
      if (c == '\r' && i + 1 < s.length && s[i + 1] == '\n') i++;
      i++;
    } else {
      field.write(c);
      i++;
    }
  }
  if (field.isNotEmpty || row.isNotEmpty) {
    row.add(field.toString());
    rows.add(row);
  }
  return rows.where((r) => r.any((c) => c.trim().isNotEmpty)).toList();
}
