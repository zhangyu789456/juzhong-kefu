/// 聊天区时间/时长格式化（本地时区渲染，API.md §1：时间字段一律
/// UTC 毫秒存库、接口返回 ISO 8601，客户端按本地时区渲染）。
library;

/// 消息时间分隔标签：今天只显示 HH:mm，其余显示 M月d日 HH:mm。
String formatDayLabel(DateTime time) {
  final now = DateTime.now();
  final today = DateTime(now.year, now.month, now.day);
  final day = DateTime(time.year, time.month, time.day);
  final hh = time.hour.toString().padLeft(2, '0');
  final mm = time.minute.toString().padLeft(2, '0');
  if (day == today) return '$hh:$mm';
  if (day == today.subtract(const Duration(days: 1))) return '昨天 $hh:$mm';
  if (time.year == now.year) return '${time.month}月${time.day}日 $hh:$mm';
  return '${time.year}年${time.month}月${time.day}日 $hh:$mm';
}

/// 列表行时间：今天 HH:mm，本年内 M月d日，否则 yyyy/M/d。
String formatListTime(DateTime? time) {
  if (time == null) return '';
  final now = DateTime.now();
  final today = DateTime(now.year, now.month, now.day);
  final day = DateTime(time.year, time.month, time.day);
  final hh = time.hour.toString().padLeft(2, '0');
  final mm = time.minute.toString().padLeft(2, '0');
  if (day == today) return '$hh:$mm';
  if (time.year == now.year) return '${time.month}/${time.day}';
  return '${time.year}/${time.month}/${time.day}';
}

/// 停留/通话秒数 → “3分12秒” / “45秒” / “1小时2分”。
String formatDuration(int seconds) {
  if (seconds < 60) return '$seconds秒';
  final minutes = seconds ~/ 60;
  if (minutes < 60) {
    final rest = seconds % 60;
    return rest == 0 ? '$minutes分钟' : '$minutes分$rest秒';
  }
  final hours = minutes ~/ 60;
  final restMin = minutes % 60;
  return restMin == 0 ? '$hours小时' : '$hours小时$restMin分钟';
}

/// 解析 AI 会话摘要：服务端生成的是“要点/待办/情绪”三段文本
///（API.md §3.13.1），但格式不固定；按行首关键词切分，
///切不出来时整段作为“摘要”返回，不丢内容。
Map<String, String> parseAiSummary(String summary) {
  final text = summary.trim();
  if (text.isEmpty) return const {};
  final sections = <String, String>{};
  var currentKey = '摘要';
  final buffer = StringBuffer();
  void flush() {
    final value = buffer.toString().trim();
    if (value.isNotEmpty) {
      sections[currentKey] = sections.containsKey(currentKey)
          ? '${sections[currentKey]}\n$value'
          : value;
    }
    buffer.clear();
  }

  for (final rawLine in text.split('\n')) {
    final line = rawLine.trim();
    if (line.isEmpty) continue;
    final key = _summarySectionKey(line);
    if (key != null) {
      flush();
      currentKey = key;
      final rest = line
          .replaceFirst(RegExp(r'^(要点|待办|情绪|总结|摘要)[：:．、\s]*'), '')
          .trim();
      if (rest.isNotEmpty) buffer.writeln(rest);
    } else {
      buffer.writeln(line);
    }
  }
  flush();
  return sections;
}

/// 行首是否以“要点/待办/情绪/总结/摘要”开头。
String? _summarySectionKey(String line) {
  for (final key in ['要点', '待办', '情绪', '总结', '摘要']) {
    if (line.startsWith(key)) return key == '总结' ? '摘要' : key;
  }
  return null;
}

/// 小聚表情：12 张 PNG 已打包进应用（assets/images/emoji-<名>.png，
/// pubspec.yaml 已注册），发送与展示都用真实图片；图片加载失败时
/// 调用方用中文标签兜底，不伪造。
const List<(String, String)> kStickers = [
  ('hello', '打招呼'),
  ('happy', '开心'),
  ('ok', '好的'),
  ('thanks', '谢谢'),
  ('sorry', '抱歉'),
  ('thinking', '思考'),
  ('confused', '困惑'),
  ('cheering', '加油'),
  ('bye', '再见'),
  ('love', '喜欢'),
  ('working', '工作中'),
  ('goodnight', '晚安'),
];

/// 表情名 → 中文标签；未知名原样返回。
String stickerLabel(String name) {
  for (final (key, label) in kStickers) {
    if (key == name) return label;
  }
  return name;
}

/// 表情名 → 打包进应用的图片资源路径。
String stickerAsset(String name) => 'assets/images/emoji-$name.png';
