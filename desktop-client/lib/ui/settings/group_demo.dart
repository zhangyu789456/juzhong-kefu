/// 设置分组：演示数据（仅管理员）。
///
/// demoSummary 展示条数；loadStarter 载入常用模板（去重）；
/// loadDemo 载入演示数据（去重）；clearDemo 一键清除（只删带
/// isDemo 标记的行，二次确认，返回清除条数）。
library;

import 'package:flutter/material.dart';

import '../../api/api_client.dart';
import '../../models/models.dart';
import '../../state/auth_state.dart';
import '../../theme/app_theme.dart';
import 'settings_widgets.dart';

class DemoSettingsPanel extends StatefulWidget {
  const DemoSettingsPanel({
    super.key,
    required this.auth,
    required this.onNeedLogin,
  });

  final AuthState auth;
  final VoidCallback onNeedLogin;

  @override
  State<DemoSettingsPanel> createState() => _DemoSettingsPanelState();
}

class _DemoSettingsPanelState extends State<DemoSettingsPanel> {
  DemoSummary? _summary;
  String? _loadError;
  bool _loading = true;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _reload();
  }

  Future<void> _reload() async {
    setState(() {
      _loading = true;
      _loadError = null;
    });
    try {
      final summary = await widget.auth.api.demoSummary();
      if (!mounted) return;
      setState(() {
        _summary = summary;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      if (e is ApiException && widget.auth.handleAuthError(e)) {
        widget.onNeedLogin();
        return;
      }
      setState(() {
        _loadError = e is ApiException ? e.message : '加载失败：$e';
        _loading = false;
      });
    }
  }

  /// [action] 返回成功后要展示的文案（null 时用默认文案）。
  Future<void> _run(Future<String?> Function() action) async {
    setState(() => _busy = true);
    try {
      final message = await action();
      if (!mounted) return;
      showSettingsSnackBar(context, message ?? '操作成功');
      await _reload();
    } catch (e) {
      if (!mounted) return;
      if (e is ApiException && widget.auth.handleAuthError(e)) {
        widget.onNeedLogin();
        return;
      }
      showSettingsSnackBar(
        context,
        e is ApiException ? e.message : '操作失败：$e',
        isError: true,
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _loadStarter() async {
    await _run(() async {
      final result = await widget.auth.api.loadStarter();
      return '已载入：知识库 ${result.knowledgeAdded} 条、话术 ${result.phrasesAdded} 条（重复点击不重复添加）';
    });
  }

  Future<void> _loadDemo() async {
    await _run(() async {
      await widget.auth.api.loadDemo();
      return '演示数据已载入';
    });
  }

  Future<void> _clearDemo() async {
    final confirmed = await showConfirmDialog(
      context,
      title: '清除演示数据',
      content:
          '确定清除全部演示数据吗？只删除带演示标记的行及其消息与工单处理记录；用户改过内容的模板/演示工单已清除标记，不会被误删。',
      confirmLabel: '清除',
      danger: true,
    );
    if (confirmed != true) return;
    await _run(() async {
      final result = await widget.auth.api.clearDemo();
      return '已清除：会话 ${result.conversations} 条、消息 ${result.messages} 条、'
          '工单 ${result.tickets} 条、知识 ${result.knowledge} 条、'
          '话术 ${result.phrases} 条';
    });
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const Center(child: CircularProgressIndicator());
    }
    if (_loadError != null) {
      return Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              _loadError!,
              style: const TextStyle(color: AppColors.danger),
            ),
            const SizedBox(height: 12),
            OutlinedButton(onPressed: _reload, child: const Text('重试')),
          ],
        ),
      );
    }
    final s = _summary!;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SettingsSectionCard(
          title: '演示数据',
          subtitle: '演示数据默认隐藏、不进统计；清除时只删带演示标记的行。',
          children: [
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                StatusChip(
                  kind: StatusKind.draft,
                  label: '会话 ${s.conversations}',
                ),
                StatusChip(
                  kind: StatusKind.draft,
                  label: '工单 ${s.tickets}',
                ),
                StatusChip(
                  kind: StatusKind.draft,
                  label: '知识 ${s.knowledge}',
                ),
                StatusChip(
                  kind: StatusKind.draft,
                  label: '话术 ${s.phrases}',
                ),
                StatusChip(
                  kind: StatusKind.inProgress,
                  label: '合计 ${s.total}',
                ),
              ],
            ),
            const SizedBox(height: 16),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: _busy ? null : _loadStarter,
                    icon: const Icon(Icons.menu_book_outlined, size: 16),
                    label: const Text('载入常用模板'),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: _busy ? null : _loadDemo,
                    icon: const Icon(Icons.science_outlined, size: 16),
                    label: const Text('载入演示数据'),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: AppColors.danger,
                      foregroundColor: Colors.white,
                    ),
                    onPressed: _busy ? null : _clearDemo,
                    icon: const Icon(Icons.delete_sweep_outlined, size: 16),
                    label: const Text('清除演示数据'),
                  ),
                ),
              ],
            ),
          ],
        ),
      ],
    );
  }
}
