/// 设置分组：工单 SLA。
///
/// 编辑 settings 草稿里的 sla：低 / 普通 / 高 / 紧急四个优先级
/// 各自的首次响应时限与解决时限（小时）。
/// 本面板只改草稿（[draft]），由设置页统一提交 saveSettings。
library;

import 'package:flutter/material.dart';

import '../../models/json_helpers.dart';
import '../../theme/app_theme.dart';
import 'settings_widgets.dart';

const _levels = ['低', '普通', '高', '紧急'];

class SlaSettingsPanel extends StatefulWidget {
  const SlaSettingsPanel({
    super.key,
    required this.draft,
    required this.onChanged,
  });

  final Map<String, dynamic> draft;
  final VoidCallback onChanged;

  @override
  State<SlaSettingsPanel> createState() => _SlaSettingsPanelState();
}

class _SlaSettingsPanelState extends State<SlaSettingsPanel> {
  final _firstControllers = <String, TextEditingController>{};
  final _resolveControllers = <String, TextEditingController>{};

  @override
  void initState() {
    super.initState();
    final sla = widget.draft['sla'];
    const defaults = {
      '低': (24, 72),
      '普通': (8, 24),
      '高': (4, 8),
      '紧急': (1, 4),
    };
    for (final level in _levels) {
      final entry = sla is Map ? sla[level] : null;
      final fallback = defaults[level]!;
      final first = entry is Map
          ? asInt(entry['firstResponseHours'], fallback.$1)
          : fallback.$1;
      final resolve = entry is Map
          ? asInt(entry['resolveHours'], fallback.$2)
          : fallback.$2;
      _firstControllers[level] = TextEditingController(text: first.toString());
      _resolveControllers[level] = TextEditingController(
        text: resolve.toString(),
      );
    }
  }

  @override
  void dispose() {
    for (final c in _firstControllers.values) {
      c.dispose();
    }
    for (final c in _resolveControllers.values) {
      c.dispose();
    }
    super.dispose();
  }

  void _sync() {
    final sla = <String, dynamic>{};
    for (final level in _levels) {
      sla[level] = {
        'firstResponseHours':
            int.tryParse(_firstControllers[level]!.text.trim()) ?? 0,
        'resolveHours':
            int.tryParse(_resolveControllers[level]!.text.trim()) ?? 0,
      };
    }
    widget.draft['sla'] = sla;
    widget.onChanged();
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SettingsSectionCard(
          title: '工单 SLA 时限',
          subtitle: '按优先级设置首次响应与解决的时限（小时）；创建工单时按此时限计算到期时间。',
          children: [
            for (final level in _levels)
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: Row(
                  children: [
                    SizedBox(
                      width: 64,
                      child: StatusChip(kind: StatusKind.draft, label: level),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: TextFormField(
                        controller: _firstControllers[level],
                        keyboardType: TextInputType.number,
                        decoration: const InputDecoration(
                          labelText: '首次响应（小时）',
                        ),
                        onChanged: (_) => _sync(),
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: TextFormField(
                        controller: _resolveControllers[level],
                        keyboardType: TextInputType.number,
                        decoration: const InputDecoration(
                          labelText: '解决（小时）',
                        ),
                        onChanged: (_) => _sync(),
                      ),
                    ),
                  ],
                ),
              ),
          ],
        ),
      ],
    );
  }
}
