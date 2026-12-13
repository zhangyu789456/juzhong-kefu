/// 设置分组：工作时间与上下线（v2.2.0，管理员）。
///
/// 编辑 settings 草稿里的 workHours（启用/时区/非工作时间提示/
/// 周一至周日单日单时段），由设置页统一提交 saveSettings；
/// 非工作时间访客留言自动转工单（接待中的会话豁免）。
/// 下方只读展示当前状态与坐席上下线记录（listPresenceEvents）。
library;

import 'package:flutter/material.dart';

import '../../state/auth_state.dart';
import '../../theme/app_theme.dart';
import 'settings_widgets.dart';

const _weekdayLabels = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const _timezones = [
  'Asia/Shanghai',
  'Asia/Hong_Kong',
  'Asia/Taipei',
  'Asia/Singapore',
  'Asia/Tokyo',
  'UTC',
];

class WorkHoursSettingsPanel extends StatefulWidget {
  const WorkHoursSettingsPanel({
    super.key,
    required this.auth,
    required this.draft,
    required this.onChanged,
  });

  final AuthState auth;
  final Map<String, dynamic> draft;
  final VoidCallback onChanged;

  @override
  State<WorkHoursSettingsPanel> createState() => _WorkHoursSettingsPanelState();
}

class _WorkHoursSettingsPanelState extends State<WorkHoursSettingsPanel> {
  late bool _enabled;
  late String _timezone;
  late final TextEditingController _message;
  // weekday -> (enabled, start, end)
  final _days = <int, (bool, TextEditingController, TextEditingController)>{};
  Map<String, dynamic>? _status;
  Map<String, dynamic>? _presence;
  String? _presenceError;

  Map<String, dynamic> get _wh {
    final v = widget.draft['workHours'];
    return v is Map ? Map<String, dynamic>.from(v) : {};
  }

  @override
  void initState() {
    super.initState();
    final wh = _wh;
    _enabled = wh['enabled'] == true;
    _timezone = '${wh['timezone'] ?? 'Asia/Shanghai'}';
    if (!_timezones.contains(_timezone)) _timezone = 'Asia/Shanghai';
    _message = TextEditingController(
      text: '${wh['offHoursMessage'] ?? '当前不在工作时间内，您的留言将自动生成工单，我们会在工作时间尽快处理。'}',
    );
    final days = wh['days'] is List ? wh['days'] as List : const [];
    for (var wd = 0; wd < 7; wd++) {
      Map<dynamic, dynamic>? entry;
      for (final d in days) {
        if (d is Map && d['weekday'] == wd) entry = d;
      }
      _days[wd] = (
        entry?['enabled'] == true || (entry == null && wd >= 1 && wd <= 5),
        TextEditingController(text: '${entry?['start'] ?? '09:00'}'),
        TextEditingController(text: '${entry?['end'] ?? '18:00'}'),
      );
    }
    _loadStatus();
  }

  @override
  void dispose() {
    _message.dispose();
    for (final d in _days.values) {
      d.$2.dispose();
      d.$3.dispose();
    }
    super.dispose();
  }

  Future<void> _loadStatus() async {
    try {
      final s = await widget.auth.api.getWorkHoursStatus();
      if (mounted) {
        setState(() {
          _status = s['workHours'] is Map
              ? Map<String, dynamic>.from(s['workHours'] as Map)
              : null;
        });
      }
    } catch (_) {
      // 旧服务器无此动作时静默，保存时服务端会报错明示。
    }
    try {
      final p = await widget.auth.api.listPresenceEvents(limit: 50);
      if (mounted) setState(() => _presence = p);
    } catch (e) {
      if (mounted) setState(() => _presenceError = '$e');
    }
  }

  void _sync() {
    widget.draft['workHours'] = {
      'enabled': _enabled,
      'timezone': _timezone,
      'offHoursMessage': _message.text.trim(),
      'days': [
        for (var wd = 0; wd < 7; wd++)
          {
            'weekday': wd,
            'enabled': _days[wd]!.$1,
            'start': _days[wd]!.$2.text.trim(),
            'end': _days[wd]!.$3.text.trim(),
          },
      ],
    };
    widget.onChanged();
  }

  @override
  Widget build(BuildContext context) {
    final st = _status;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SettingsSectionCard(
          title: '工作时间',
          subtitle:
              '启用后，非工作时间访客会看到提示，留言自动生成工单；'
              '正在接待中的会话不受影响。单日单时段，开始须早于结束。',
          children: [
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('启用工作时间'),
              value: _enabled,
              onChanged: (v) => setState(() {
                _enabled = v;
                _sync();
              }),
            ),
            Row(
              children: [
                const Text('时区', style: TextStyle(fontSize: 13)),
                const SizedBox(width: 12),
                DropdownButton<String>(
                  value: _timezone,
                  underline: const SizedBox.shrink(),
                  items: [
                    for (final tz in _timezones)
                      DropdownMenuItem(value: tz, child: Text(tz)),
                  ],
                  onChanged: (v) => setState(() {
                    _timezone = v ?? _timezone;
                    _sync();
                  }),
                ),
                const SizedBox(width: 24),
                if (st != null)
                  Text(
                    st['enabled'] == true
                        ? (st['inHours'] == true
                              ? '当前：工作时间内（${st['todayLabel']}）'
                              : '当前：非工作时间，下次 ${st['nextOpenLabel']}')
                        : '当前：未启用',
                    style: TextStyle(
                      fontSize: 13,
                      color: st['inHours'] == true
                          ? AppColors.success
                          : AppColors.warningText,
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 8),
            TextField(
              controller: _message,
              maxLength: 300,
              decoration: const InputDecoration(
                labelText: '非工作时间提示语',
                isDense: true,
              ),
              onChanged: (_) => _sync(),
            ),
            const SizedBox(height: 8),
            // 周一至周日展示（weekday 1..6,0）
            for (final wd in [1, 2, 3, 4, 5, 6, 0])
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 3),
                child: Row(
                  children: [
                    SizedBox(
                      width: 44,
                      child: Text(
                        _weekdayLabels[wd],
                        style: const TextStyle(fontSize: 13),
                      ),
                    ),
                    Switch(
                      value: _days[wd]!.$1,
                      onChanged: (v) => setState(() {
                        _days[wd] = (v, _days[wd]!.$2, _days[wd]!.$3);
                        _sync();
                      }),
                    ),
                    SizedBox(
                      width: 96,
                      child: TextField(
                        controller: _days[wd]!.$2,
                        enabled: _days[wd]!.$1,
                        decoration: const InputDecoration(
                          hintText: '09:00',
                          isDense: true,
                        ),
                        onChanged: (_) => _sync(),
                      ),
                    ),
                    const Padding(
                      padding: EdgeInsets.symmetric(horizontal: 8),
                      child: Text('至'),
                    ),
                    SizedBox(
                      width: 96,
                      child: TextField(
                        controller: _days[wd]!.$3,
                        enabled: _days[wd]!.$1,
                        decoration: const InputDecoration(
                          hintText: '18:00',
                          isDense: true,
                        ),
                        onChanged: (_) => _sync(),
                      ),
                    ),
                  ],
                ),
              ),
          ],
        ),
        const SizedBox(height: 16),
        SettingsSectionCard(
          title: '坐席上下线记录',
          subtitle: '登录/手动切换/退出/强制下线都会记录；今日在线时长按工作时间时区计算。',
          trailing: IconButton(
            tooltip: '刷新',
            onPressed: _loadStatus,
            icon: const Icon(Icons.refresh, size: 18),
          ),
          children: [_buildPresence()],
        ),
      ],
    );
  }

  Widget _buildPresence() {
    if (_presenceError != null) {
      return Text(
        '加载失败：$_presenceError（服务器低于 v2.2.0 时无此记录）',
        style: const TextStyle(fontSize: 13, color: AppColors.danger),
      );
    }
    final p = _presence;
    if (p == null) return const Text('加载中…');
    final summary = p['summary'] is List
        ? (p['summary'] as List)
              .whereType<Map>()
              .map((e) => Map<String, dynamic>.from(e))
              .toList()
        : <Map<String, dynamic>>[];
    final items = p['items'] is List
        ? (p['items'] as List)
              .whereType<Map>()
              .map((e) => Map<String, dynamic>.from(e))
              .toList()
        : <Map<String, dynamic>>[];
    const presenceLabels = {
      'online': '在线',
      'busy': '忙碌',
      'offline': '离线',
      'none': '未上线',
    };
    const sourceLabels = {
      'login': '登录',
      'manual': '手动',
      'logout': '退出',
      'forced': '强制',
      'settings': '设置调整',
    };
    String fmt(String iso) {
      final t = DateTime.tryParse(iso)?.toLocal();
      if (t == null) return iso;
      String pad(int n) => n.toString().padLeft(2, '0');
      return '${pad(t.month)}-${pad(t.day)} ${pad(t.hour)}:${pad(t.minute)}';
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Wrap(
          spacing: 16,
          runSpacing: 6,
          children: [
            for (final s in summary)
              Text(
                '${s['agentName']}：${presenceLabels['${s['currentPresence']}'] ?? s['currentPresence']}'
                ' · 今日在线 ${s['todayMinutes']} 分钟',
                style: const TextStyle(fontSize: 13),
              ),
          ],
        ),
        const SizedBox(height: 10),
        if (items.isEmpty)
          const Text(
            '暂无上下线记录',
            style: TextStyle(fontSize: 12, color: AppColors.textHint),
          ),
        for (final e in items.take(30))
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 2),
            child: Text(
              '${fmt('${e['createdAt']}')} · ${e['agentName']} → '
              '${presenceLabels['${e['presence']}'] ?? e['presence']}'
              '（${sourceLabels['${e['source']}'] ?? e['source']}）',
              style: const TextStyle(
                fontSize: 12,
                color: AppColors.textSecondary,
              ),
            ),
          ),
      ],
    );
  }
}
