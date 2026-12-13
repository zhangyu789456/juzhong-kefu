/// fromJson 容错解析助手。
///
/// 服务端时间字段一律 UTC 毫秒存库、接口返回 ISO 8601 字符串
/// （如 2026-12-10T08:00:00.000Z），客户端按本地时区渲染
/// （API.md 约定）。数字字段可能以 int 或 double 形式出现；
/// 字段缺失或类型不符时返回默认值而不抛错，避免一条脏数据
/// 拖垮整个列表解析。
library;

String asString(dynamic v, [String fallback = '']) {
  if (v == null) return fallback;
  if (v is String) return v;
  return v.toString();
}

String? asNullableString(dynamic v) {
  if (v == null) return null;
  if (v is String) return v;
  return v.toString();
}

int asInt(dynamic v, [int fallback = 0]) {
  if (v == null) return fallback;
  if (v is int) return v;
  if (v is double) return v.toInt();
  if (v is num) return v.toInt();
  if (v is String) return int.tryParse(v) ?? fallback;
  return fallback;
}

int? asNullableInt(dynamic v) {
  if (v == null) return null;
  if (v is int) return v;
  if (v is double) return v.toInt();
  if (v is num) return v.toInt();
  if (v is String) return int.tryParse(v);
  return null;
}

double asDouble(dynamic v, [double fallback = 0]) {
  if (v == null) return fallback;
  if (v is num) return v.toDouble();
  if (v is String) return double.tryParse(v) ?? fallback;
  return fallback;
}

double? asNullableDouble(dynamic v) {
  if (v == null) return null;
  if (v is num) return v.toDouble();
  if (v is String) return double.tryParse(v);
  return null;
}

bool asBool(dynamic v, [bool fallback = false]) {
  if (v == null) return fallback;
  if (v is bool) return v;
  if (v is num) return v != 0;
  if (v is String) {
    final s = v.toLowerCase();
    if (s == 'true' || s == '1') return true;
    if (s == 'false' || s == '0') return false;
  }
  return fallback;
}

List<String> asStringList(dynamic v) {
  if (v == null) return <String>[];
  if (v is List) {
    return v.map((e) => e.toString()).toList();
  }
  if (v is String && v.isNotEmpty) return <String>[v];
  return <String>[];
}

List<Map<String, dynamic>> asMapList(dynamic v) {
  if (v == null) return <Map<String, dynamic>>[];
  if (v is List) {
    return v.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
  }
  return <Map<String, dynamic>>[];
}

Map<String, dynamic> asMap(dynamic v) {
  if (v is Map) return Map<String, dynamic>.from(v);
  return <String, dynamic>{};
}

/// 解析 ISO 8601 时间字符串；解析失败或为 null 时返回 null。
/// 调用方用 .toLocal() 按本地时区渲染。
DateTime? asDateTime(dynamic v) {
  if (v == null) return null;
  if (v is DateTime) return v;
  if (v is String && v.isNotEmpty) return DateTime.tryParse(v);
  return null;
}

String? dateTimeToJson(DateTime? dt) => dt?.toUtc().toIso8601String();
