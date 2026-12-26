/// 设置分组：渠道 AI 配置（客户端 v0.35.0 候选对齐
/// 服务端 v4.9.19 候选，未推送）。
///
/// getChannelAiConfig 登录客服只读：五渠道 AI 模式
/// 与转人工阈值的配置值/生效值/来源（渠道独立配置
/// 或沿用全局）明示；saveChannelAiConfig 仅管理员，
/// 可编辑与否认服务端下发 canEdit，普通客服只读
/// 不给编辑控件。改动走专用动作即时生效，不走
/// settings 草稿整包保存。旧服务端无此接口如实提示。
library;

import 'package:flutter/material.dart';

import '../../api/api_client.dart';
import '../../models/models.dart';
import '../../state/auth_state.dart';
import '../../theme/app_theme.dart';
import 'settings_widgets.dart';

class ChannelAiSettingsPanel extends StatefulWidget {
  const ChannelAiSettingsPanel({super.key, required this.auth});
  final AuthState auth;
  @override
  State<ChannelAiSettingsPanel> createState() => _ChannelAiSettingsPanelState();
}

class _ChannelAiSettingsPanelState extends State<ChannelAiSettingsPanel> {
  ChannelAiConfig? _config;
  String? _error;
  bool _loading = true;

  /// 每渠道编辑草稿：aiMode + 是否独立阈值 + 阈值文本。
  final _modeDraft = <String, String>{};
  final _ownThreshold = <String, bool>{};
  final _thresholdControllers = <String, TextEditingController>{};
  final _saving = <String>{};
  String? _message;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    for (final c in _thresholdControllers.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final cfg = await widget.auth.api.getChannelAiConfig();
      if (!mounted) return;
      setState(() {
        _config = cfg;
        _loading = false;
        for (final item in cfg.items) {
          _modeDraft[item.channel] = item.aiMode;
          _ownThreshold[item.channel] = item.handoffThreshold != null;
          _thresholdControllers[item.channel]?.dispose();
          _thresholdControllers[item.channel] = TextEditingController(
            text: (item.handoffThreshold ?? item.effectiveHandoffThreshold)
                .toStringAsFixed(2),
          );
        }
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = (e.message.contains('未知接口') || e.message.contains('未知动作'))
            ? '当前服务端暂不支持渠道 AI 配置（需服务端 v4.9.19 起），'
                  '各渠道沿用全局 AI 配置'
            : e.message;
      });
    } catch (e) {
      if (mounted) {
        setState(() {
          _loading = false;
          _error = '加载渠道 AI 配置失败：$e';
        });
      }
    }
  }

  Future<void> _save(ChannelAiConfigItem item) async {
    final own = _ownThreshold[item.channel] ?? false;
    double? threshold;
    if (own) {
      threshold = double.tryParse(
        _thresholdControllers[item.channel]?.text.trim() ?? '',
      );
      if (threshold == null || threshold < 0 || threshold > 0.9) {
        setState(() => _message = '「${item.channel}」转人工阈值须为 0–0.9 的小数');
        return;
      }
    }
    setState(() {
      _saving.add(item.channel);
      _message = null;
    });
    try {
      final saved = await widget.auth.api.saveChannelAiConfig(
        channel: item.channel,
        aiMode: _modeDraft[item.channel] ?? 'inherit',
        handoffThreshold: threshold,
      );
      if (!mounted) return;
      setState(() => _message = saved.label);
      await _load();
    } on ApiException catch (e) {
      if (mounted) setState(() => _message = e.message);
    } catch (e) {
      if (mounted) setState(() => _message = '保存失败：$e');
    } finally {
      if (mounted) setState(() => _saving.remove(item.channel));
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const Padding(
        padding: EdgeInsets.all(24),
        child: Center(child: CircularProgressIndicator()),
      );
    }
    final cfg = _config;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SettingsSectionCard(
          title: '渠道 AI 配置',
          subtitle:
              '每渠道可独立设置 AI 接待模式与转人工阈值，'
              '未独立配置的沿用全局；来源逐项明示。'
              '${cfg != null && !cfg.canEdit ? '当前账号为普通客服，只读查看，修改需管理员。' : ''}',
          children: [
            if (_error != null)
              Text(
                _error!,
                style: const TextStyle(fontSize: 13, color: AppColors.danger),
              )
            else if (cfg != null) ...[
              Text(
                '全局配置：AI 模式 ${aiModeLabel(cfg.global.aiMode)} · '
                '转人工阈值 ${aiThresholdLabel(cfg.global.handoffThreshold)}'
                '（知识问题重叠率低于阈值且匹配分<10 判低置信转人工）',
                style: const TextStyle(fontSize: 13),
              ),
              if (_message != null) ...[
                const SizedBox(height: 8),
                Text(
                  _message!,
                  style: const TextStyle(
                    fontSize: 12,
                    color: AppColors.textSecondary,
                  ),
                ),
              ],
              const SizedBox(height: 8),
              OutlinedButton.icon(
                onPressed: _load,
                icon: const Icon(Icons.refresh, size: 16),
                label: const Text('刷新'),
              ),
            ],
          ],
        ),
        if (cfg != null)
          for (final item in cfg.items) ...[
            const SizedBox(height: 16),
            SettingsSectionCard(
              title: '${item.channel}渠道${item.enabled ? '' : '（已关闭接入）'}',
              children: [
                Text(item.aiModeLine, style: const TextStyle(fontSize: 13)),
                const SizedBox(height: 4),
                Text(item.thresholdLine, style: const TextStyle(fontSize: 13)),
                if (cfg.canEdit) ...[
                  const SizedBox(height: 12),
                  DropdownButtonFormField<String>(
                    key: ValueKey(
                      'channel-ai-mode-${item.channel}-'
                      '${_modeDraft[item.channel]}',
                    ),
                    initialValue:
                        [
                          'inherit',
                          'always',
                          'offline',
                          'off',
                        ].contains(_modeDraft[item.channel])
                        ? _modeDraft[item.channel]
                        : 'inherit',
                    decoration: const InputDecoration(labelText: '本渠道 AI 模式'),
                    items: const [
                      DropdownMenuItem(value: 'inherit', child: Text('沿用全局')),
                      DropdownMenuItem(
                        value: 'always',
                        child: Text('始终由 AI 接待'),
                      ),
                      DropdownMenuItem(
                        value: 'offline',
                        child: Text('仅离线时由 AI 接待'),
                      ),
                      DropdownMenuItem(value: 'off', child: Text('关闭 AI 接待')),
                    ],
                    onChanged: (v) =>
                        setState(() => _modeDraft[item.channel] = v!),
                  ),
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text(
                      '本渠道独立转人工阈值',
                      style: TextStyle(fontSize: 14),
                    ),
                    subtitle: const Text(
                      '关闭则沿用全局阈值',
                      style: TextStyle(fontSize: 12),
                    ),
                    value: _ownThreshold[item.channel] ?? false,
                    onChanged: (v) =>
                        setState(() => _ownThreshold[item.channel] = v),
                  ),
                  if (_ownThreshold[item.channel] ?? false)
                    TextField(
                      controller: _thresholdControllers[item.channel],
                      keyboardType: const TextInputType.numberWithOptions(
                        decimal: true,
                      ),
                      decoration: const InputDecoration(
                        labelText: '转人工阈值（0–0.9，默认全局 0.3）',
                        helperText: '越高越容易转人工，越低越坚持 AI 回答',
                      ),
                    ),
                  const SizedBox(height: 12),
                  Align(
                    alignment: Alignment.centerLeft,
                    child: FilledButton(
                      onPressed: _saving.contains(item.channel)
                          ? null
                          : () => _save(item),
                      child: Text(
                        _saving.contains(item.channel)
                            ? '保存中…'
                            : '保存「${item.channel}」渠道配置',
                      ),
                    ),
                  ),
                ] else ...[
                  const SizedBox(height: 8),
                  const Text(
                    '只读：普通客服不可修改渠道 AI 配置',
                    style: TextStyle(fontSize: 12, color: AppColors.textHint),
                  ),
                ],
              ],
            ),
          ],
      ],
    );
  }
}
