/// 设置分组：版本更新（仅管理员）。
///
/// 检查与安装的是**服务端部署包**，不是 Flutter 桌面客户端自身
/// （API.md 缺口 G6：checkUpdate / applyUpdate 只针对 product=server；
/// 桌面端自我更新没有服务端接口，本期不做，文案必须写明）。
///
/// 更新方式按“后台静默下载 + 右下角 toast 提示 + 立即重启”做：
/// - 检查出新版本后不弹强制弹窗打断客服，只在设置页内展示更新卡片，
///   并在右下角出一条可关闭的 toast（SnackBar），带“立即更新”；
/// - 正忙可先关掉提示/点“稍后提醒”，退出重开不会丢失更新（服务端
///   更新包已下载，再次检查即可继续安装）；
/// - applyUpdate 有进行中对话时服务端只下载不安装，文案原样显示，
///   待对话结束后再点一次完成安装；
/// - 更新失败时给“下载安装包覆盖安装”的退路（文字说明 + 重试），
///   不伪造成功。
///
/// 更新服务配置（updateServerUrl / updateChannel / updateAutoInstall）
/// 写 settings 草稿，由设置页统一保存。
library;

import 'package:flutter/material.dart';

import '../../api/api_client.dart';
import '../../models/models.dart';
import '../../state/auth_state.dart';
import '../../theme/app_theme.dart';
import 'settings_widgets.dart';

class UpdateSettingsPanel extends StatefulWidget {
  const UpdateSettingsPanel({
    super.key,
    required this.auth,
    required this.draft,
    required this.onChanged,
    required this.onNeedLogin,
  });

  final AuthState auth;
  final Map<String, dynamic> draft;
  final VoidCallback onChanged;
  final VoidCallback onNeedLogin;

  @override
  State<UpdateSettingsPanel> createState() => _UpdateSettingsPanelState();
}

class _UpdateSettingsPanelState extends State<UpdateSettingsPanel> {
  VersionInfo? _versionInfo;
  String? _loadError;
  bool _loading = true;

  CheckUpdateResult? _checkResult;
  bool _checking = false;
  bool _applying = false;
  bool _dismissed = false;
  String? _applyMessage;

  late final TextEditingController _updateServerUrlController;

  @override
  void initState() {
    super.initState();
    _updateServerUrlController = TextEditingController(
      text: asString(widget.draft['updateServerUrl']),
    );
    _loadVersionInfo();
  }

  @override
  void dispose() {
    _updateServerUrlController.dispose();
    super.dispose();
  }

  void _set(String key, dynamic value) {
    widget.draft[key] = value;
    widget.onChanged();
  }

  Future<void> _loadVersionInfo() async {
    setState(() {
      _loading = true;
      _loadError = null;
    });
    try {
      final info = await widget.auth.api.getVersionInfo();
      if (!mounted) return;
      setState(() {
        _versionInfo = info;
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

  Future<void> _checkUpdate() async {
    setState(() {
      _checking = true;
      _dismissed = false;
      _applyMessage = null;
    });
    try {
      final result = await widget.auth.api.checkUpdate();
      if (!mounted) return;
      setState(() => _checkResult = result);
      if (result.status == 'update_available') {
        // 右下角 toast：可关闭，不打断正在进行的对话；带“立即更新”。
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text('发现服务端新版本 ${result.latestVersion}'),
            action: SnackBarAction(
              label: '立即更新',
              onPressed: _applyUpdate,
            ),
          ),
        );
      }
    } catch (e) {
      if (!mounted) return;
      if (e is ApiException && widget.auth.handleAuthError(e)) {
        widget.onNeedLogin();
        return;
      }
      setState(
        () => _checkResult = CheckUpdateResult(
          status: 'error',
          message: e is ApiException ? e.message : '检查更新失败：$e',
        ),
      );
    } finally {
      if (mounted) setState(() => _checking = false);
    }
  }

  /// 后台下载并安装服务端更新包。服务端有进行中对话时只下载不安装，
  /// 返回 ok:false + 说明，文案原样显示；成功后服务端自行重启。
  Future<void> _applyUpdate() async {
    setState(() {
      _applying = true;
      _applyMessage = null;
    });
    try {
      final result = await widget.auth.api.applyUpdate();
      if (!mounted) return;
      if (result.ok) {
        setState(() => _applyMessage = '服务端更新已安装，服务正在重启，稍后请重新连接');
        showSettingsSnackBar(context, '服务端更新已安装，服务正在重启');
        // 服务重启期间版本信息可能读不到，尽力刷新一次即可。
        await _loadVersionInfo();
      } else {
        setState(
          () => _applyMessage = result.message.isNotEmpty
              ? result.message
              : '更新未完成，请稍后重试',
        );
      }
    } catch (e) {
      if (!mounted) return;
      if (e is ApiException && widget.auth.handleAuthError(e)) {
        widget.onNeedLogin();
        return;
      }
      setState(
        () => _applyMessage = e is ApiException ? e.message : '更新失败：$e',
      );
    } finally {
      if (mounted) setState(() => _applying = false);
    }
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
            OutlinedButton(
              onPressed: _loadVersionInfo,
              child: const Text('重试'),
            ),
          ],
        ),
      );
    }
    final info = _versionInfo!;
    final updateChannel = asString(
      widget.draft['updateChannel'],
      'stable',
    );
    final check = _checkResult;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const _InfoStrip(
          text:
              '本页检查与安装的是服务端部署包版本，不是桌面客户端自身版本（桌面端自我更新没有服务端接口，本期不做）。',
        ),
        const SizedBox(height: 16),
        SettingsSectionCard(
          title: '服务端版本',
          children: [
            Row(
              children: [
                StatusChip(
                  kind: StatusKind.inProgress,
                  label: '当前 ${info.currentVersion}',
                ),
                if (info.updatedAt.isNotEmpty) ...[
                  const SizedBox(width: 8),
                  Text(
                    '更新于 ${info.updatedAt}',
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.textHint,
                    ),
                  ),
                ],
                const SizedBox(width: 8),
                StatusChip(
                  kind: info.updateServerConfigured
                      ? StatusKind.success
                      : StatusKind.draft,
                  label: info.updateServerConfigured ? '更新服务已配置' : '更新服务未配置',
                ),
              ],
            ),
            if (info.history.isNotEmpty) ...[
              const SizedBox(height: 12),
              for (final entry in info.history.take(3))
                Padding(
                  padding: const EdgeInsets.only(bottom: 4),
                  child: Text(
                    '${entry.version}（${entry.date}）'
                    '${entry.notes.isNotEmpty ? '：${entry.notes.first}' : ''}',
                    style: const TextStyle(
                      fontSize: 13,
                      color: AppColors.textSecondary,
                    ),
                  ),
                ),
            ],
            const SizedBox(height: 16),
            SizedBox(
              height: 48,
              child: ElevatedButton.icon(
                onPressed: _checking ? null : _checkUpdate,
                icon: _checking
                    ? const SizedBox(
                        width: 16,
                        height: 16,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Icon(Icons.system_update_outlined, size: 18),
                label: const Text('检查更新'),
              ),
            ),
          ],
        ),
        if (check != null && !_dismissed) ...[
          const SizedBox(height: 16),
          _CheckResultCard(
            result: check,
            applying: _applying,
            applyMessage: _applyMessage,
            onApply: _applyUpdate,
            onDismiss: () => setState(() => _dismissed = true),
            onRetry: _checkUpdate,
          ),
        ],
        const SizedBox(height: 16),
        SettingsSectionCard(
          title: '更新服务配置',
          subtitle: '更新服务地址须为公网 https；改动需点保存后生效。',
          children: [
            TextFormField(
              controller: _updateServerUrlController,
              decoration: const InputDecoration(
                labelText: '更新服务地址',
                hintText: 'https://updates.example.com',
                prefixIcon: Icon(Icons.cloud_outlined),
              ),
              onChanged: (v) => _set('updateServerUrl', v),
            ),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              value: ['stable', 'beta'].contains(updateChannel)
                  ? updateChannel
                  : 'stable',
              decoration: const InputDecoration(
                labelText: '更新通道',
                prefixIcon: Icon(Icons.alt_route_outlined),
              ),
              items: const [
                DropdownMenuItem(value: 'stable', child: Text('稳定版')),
                DropdownMenuItem(value: 'beta', child: Text('测试版')),
              ],
              onChanged: (v) {
                if (v != null) _set('updateChannel', v);
              },
            ),
            const SizedBox(height: 12),
            SettingsSwitchRow(
              label: '自动安装更新',
              subtitle: '开启后服务端在凌晨空闲时自动安装（须无进行中对话）',
              value: asBool(widget.draft['updateAutoInstall']),
              onChanged: (v) => setState(() => _set('updateAutoInstall', v)),
            ),
          ],
        ),
      ],
    );
  }
}

/// 信息条（蓝底）。
class _InfoStrip extends StatelessWidget {
  const _InfoStrip({required this.text});

  final String text;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(
        color: AppColors.primaryLightBg,
        borderRadius: BorderRadius.circular(8),
      ),
      child: Text(
        text,
        style: const TextStyle(fontSize: 13, color: AppColors.primary),
      ),
    );
  }
}

class _CheckResultCard extends StatelessWidget {
  const _CheckResultCard({
    required this.result,
    required this.applying,
    required this.applyMessage,
    required this.onApply,
    required this.onDismiss,
    required this.onRetry,
  });

  final CheckUpdateResult result;
  final bool applying;
  final String? applyMessage;
  final VoidCallback onApply;
  final VoidCallback onDismiss;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final status = result.status;
    if (status == 'up_to_date') {
      return SettingsSectionCard(
        title: '检查结果',
        children: [
          Row(
            children: [
              const StatusChip(kind: StatusKind.success, label: '已是最新'),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  result.message.isNotEmpty
                      ? result.message
                      : '服务端已是最新版本 ${result.currentVersion}',
                  style: const TextStyle(
                    fontSize: 14,
                    color: AppColors.textSecondary,
                  ),
                ),
              ),
              TextButton(onPressed: onDismiss, child: const Text('关闭')),
            ],
          ),
        ],
      );
    }
    if (status == 'not_configured') {
      return SettingsSectionCard(
        title: '检查结果',
        children: [
          Row(
            children: [
              const StatusChip(kind: StatusKind.pending, label: '未配置'),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  result.message.isNotEmpty
                      ? result.message
                      : '未配置更新服务，当前为内置版本',
                  style: const TextStyle(
                    fontSize: 14,
                    color: AppColors.textSecondary,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          const SettingsHint('请在下方“更新服务配置”里填写更新服务地址后保存，再重新检查。'),
        ],
      );
    }
    if (status == 'error') {
      return SettingsSectionCard(
        title: '检查结果',
        children: [
          Row(
            children: [
              const StatusChip(kind: StatusKind.failed, label: '检查失败'),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  result.message.isNotEmpty ? result.message : '检查更新失败',
                  style: const TextStyle(
                    fontSize: 14,
                    color: AppColors.textSecondary,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          const SettingsHint(
            '退路：更新失败时可从部署包渠道重新下载服务端安装包手动覆盖安装；也可点“重试检查”。',
          ),
          const SizedBox(height: 12),
          Align(
            alignment: Alignment.centerRight,
            child: OutlinedButton(
              onPressed: onRetry,
              child: const Text('重试检查'),
            ),
          ),
        ],
      );
    }
    // update_available
    return SettingsSectionCard(
      title: '发现服务端新版本 ${result.latestVersion}',
      children: [
        if (result.forced) ...[
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            decoration: BoxDecoration(
              color: AppColors.dangerBg,
              borderRadius: BorderRadius.circular(8),
            ),
            child: const Text(
              '强制更新：请尽快更新，本次更新不提供“忽略”选项。',
              style: TextStyle(fontSize: 13, color: AppColors.danger),
            ),
          ),
          const SizedBox(height: 12),
        ],
        if (result.notes.isNotEmpty)
          for (final note in result.notes)
            Padding(
              padding: const EdgeInsets.only(bottom: 4),
              child: Text(
                '· $note',
                style: const TextStyle(
                  fontSize: 13,
                  color: AppColors.textSecondary,
                ),
              ),
            ),
        if (result.message.isNotEmpty) ...[
          const SizedBox(height: 8),
          Text(
            result.message,
            style: const TextStyle(
              fontSize: 13,
              color: AppColors.textSecondary,
            ),
          ),
        ],
        if (applyMessage != null) ...[
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            decoration: BoxDecoration(
              color: AppColors.primaryLightBg,
              borderRadius: BorderRadius.circular(8),
            ),
            child: Text(
              applyMessage!,
              style: const TextStyle(fontSize: 13, color: AppColors.primary),
            ),
          ),
        ],
        const SizedBox(height: 16),
        Row(
          children: [
            Expanded(
              child: SizedBox(
                height: 48,
                child: ElevatedButton(
                  onPressed: applying ? null : onApply,
                  child: applying
                      ? const SizedBox(
                          width: 16,
                          height: 16,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Text('后台下载并安装'),
                ),
              ),
            ),
            if (!result.forced) ...[
              const SizedBox(width: 8),
              SizedBox(
                height: 48,
                child: OutlinedButton(
                  onPressed: onDismiss,
                  child: const Text('稍后提醒'),
                ),
              ),
            ],
          ],
        ),
        const SettingsHint('有进行中的对话时服务端只下载不安装，待对话结束后再点一次完成安装；安装过程服务端会重启，稍后请重新连接。'),
      ],
    );
  }
}
