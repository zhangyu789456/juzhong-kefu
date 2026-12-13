/// 设置分组：基础与聊天窗口。
///
/// 编辑 settings 草稿里的 brandName / welcome / offlineMessage /
/// aiMode / aiName / widgetColor / quickButtons / 提醒开关。
/// 本面板只改草稿（[draft]），由设置页统一提交 saveSettings。
library;

import 'package:flutter/material.dart';

import '../../models/json_helpers.dart';
import 'settings_widgets.dart';

class BasicSettingsPanel extends StatefulWidget {
  const BasicSettingsPanel({
    super.key,
    required this.draft,
    required this.onChanged,
  });

  final Map<String, dynamic> draft;
  final VoidCallback onChanged;

  @override
  State<BasicSettingsPanel> createState() => _BasicSettingsPanelState();
}

class _BasicSettingsPanelState extends State<BasicSettingsPanel> {
  late final TextEditingController _brandController;
  late final TextEditingController _welcomeController;
  late final TextEditingController _offlineController;
  late final TextEditingController _aiNameController;
  late final TextEditingController _colorController;
  late final List<TextEditingController> _quickButtonControllers;

  @override
  void initState() {
    super.initState();
    final d = widget.draft;
    _brandController = TextEditingController(text: asString(d['brandName'], '聚众客服'));
    _welcomeController = TextEditingController(
      text: asString(d['welcome'], '您好，我是智能客服小助手，有什么可以帮您？'),
    );
    _offlineController = TextEditingController(text: asString(d['offlineMessage']));
    _aiNameController = TextEditingController(text: asString(d['aiName'], 'AI 客服'));
    _colorController = TextEditingController(text: asString(d['widgetColor'], '#2563eb'));
    _quickButtonControllers = asStringList(d['quickButtons'])
        .map((s) => TextEditingController(text: s))
        .toList();
  }

  @override
  void dispose() {
    _brandController.dispose();
    _welcomeController.dispose();
    _offlineController.dispose();
    _aiNameController.dispose();
    _colorController.dispose();
    for (final c in _quickButtonControllers) {
      c.dispose();
    }
    super.dispose();
  }

  void _set(String key, dynamic value) {
    widget.draft[key] = value;
    widget.onChanged();
  }

  void _syncQuickButtons() {
    _set(
      'quickButtons',
      _quickButtonControllers.map((c) => c.text).toList(),
    );
  }

  Color? _parseColor(String text) {
    final hex = text.trim().replaceFirst('#', '');
    if (hex.length != 6) return null;
    final value = int.tryParse(hex, radix: 16);
    if (value == null) return null;
    return Color(0xFF000000 | value);
  }

  @override
  Widget build(BuildContext context) {
    final d = widget.draft;
    final aiMode = asString(d['aiMode'], 'always');
    final colorPreview = _parseColor(_colorController.text);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SettingsSectionCard(
          title: '品牌与欢迎',
          children: [
            TextFormField(
              controller: _brandController,
              decoration: const InputDecoration(
                labelText: '品牌名（1–40 字）',
                prefixIcon: Icon(Icons.storefront_outlined),
              ),
              onChanged: (v) => _set('brandName', v),
            ),
            const SizedBox(height: 12),
            TextFormField(
              controller: _welcomeController,
              maxLines: 3,
              decoration: const InputDecoration(
                labelText: '欢迎语（最多 300 字）',
                prefixIcon: Icon(Icons.waving_hand_outlined),
              ),
              onChanged: (v) => _set('welcome', v),
            ),
            const SizedBox(height: 12),
            TextFormField(
              controller: _offlineController,
              maxLines: 3,
              decoration: const InputDecoration(
                labelText: '离线留言',
                hintText: '客服不在线时访客看到的留言提示',
                prefixIcon: Icon(Icons.mark_email_unread_outlined),
              ),
              onChanged: (v) => _set('offlineMessage', v),
            ),
          ],
        ),
        const SizedBox(height: 16),
        SettingsSectionCard(
          title: 'AI 接待',
          children: [
            DropdownButtonFormField<String>(
              value: ['always', 'offline', 'off'].contains(aiMode)
                  ? aiMode
                  : 'always',
              decoration: const InputDecoration(
                labelText: 'AI 接待方式',
                prefixIcon: Icon(Icons.smart_toy_outlined),
              ),
              items: const [
                DropdownMenuItem(value: 'always', child: Text('始终由 AI 接待')),
                DropdownMenuItem(value: 'offline', child: Text('仅离线时由 AI 接待')),
                DropdownMenuItem(value: 'off', child: Text('关闭 AI 接待')),
              ],
              onChanged: (v) {
                if (v != null) _set('aiMode', v);
              },
            ),
            const SizedBox(height: 12),
            TextFormField(
              controller: _aiNameController,
              decoration: const InputDecoration(
                labelText: 'AI 客服名（1–30 字）',
                prefixIcon: Icon(Icons.support_agent_outlined),
              ),
              onChanged: (v) => _set('aiName', v),
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: TextFormField(
                    controller: _colorController,
                    decoration: const InputDecoration(
                      labelText: '挂件主色（#RRGGBB）',
                      prefixIcon: Icon(Icons.palette_outlined),
                    ),
                    onChanged: (v) => _set('widgetColor', v),
                  ),
                ),
                const SizedBox(width: 12),
                Container(
                  width: 40,
                  height: 40,
                  decoration: BoxDecoration(
                    color: colorPreview,
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(
                      color: Theme.of(context).dividerColor,
                    ),
                  ),
                ),
              ],
            ),
          ],
        ),
        const SizedBox(height: 16),
        SettingsSectionCard(
          title: '快捷按钮',
          subtitle: '访客聊天窗下方的快捷提问，最多 8 个，每项 1–40 字。',
          trailing: TextButton.icon(
            onPressed: _quickButtonControllers.length >= 8
                ? null
                : () {
                    setState(() {
                      _quickButtonControllers.add(TextEditingController());
                    });
                    _syncQuickButtons();
                  },
            icon: const Icon(Icons.add, size: 16),
            label: const Text('添加'),
          ),
          children: [
            if (_quickButtonControllers.isEmpty)
              const SettingsHint('暂无快捷按钮，点击右上角“添加”。')
            else
              for (var i = 0; i < _quickButtonControllers.length; i++)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Row(
                    children: [
                      Expanded(
                        child: TextFormField(
                          controller: _quickButtonControllers[i],
                          decoration: InputDecoration(
                            labelText: '快捷按钮 ${i + 1}',
                          ),
                          onChanged: (_) => _syncQuickButtons(),
                        ),
                      ),
                      IconButton(
                        icon: const Icon(Icons.delete_outline),
                        tooltip: '删除',
                        onPressed: () {
                          setState(() {
                            _quickButtonControllers.removeAt(i).dispose();
                          });
                          _syncQuickButtons();
                        },
                      ),
                    ],
                  ),
                ),
          ],
        ),
        const SizedBox(height: 16),
        SettingsSectionCard(
          title: '提醒',
          children: [
            SettingsSwitchRow(
              label: '访客来访提醒',
              value: asBool(d['notifyVisit'], true),
              onChanged: (v) => setState(() => _set('notifyVisit', v)),
            ),
            SettingsSwitchRow(
              label: '新消息提醒',
              value: asBool(d['notifyMessage'], true),
              onChanged: (v) => setState(() => _set('notifyMessage', v)),
            ),
            SettingsSwitchRow(
              label: '声音提醒',
              subtitle: '新消息到达时播放提示音',
              value: asBool(d['soundReminder'], true),
              onChanged: (v) => setState(() => _set('soundReminder', v)),
            ),
          ],
        ),
      ],
    );
  }
}
