/// 设置页（外壳）：分组导航 + 每组独立保存、判脏提示。
///
/// - 角色控制：管理员看全部 9 组；普通客服只看“账号与安全”。
/// - 草稿机制：getSettings 回读的完整原始 Map 为底（保留服务端
///   管理的字段，如 updateInstanceId / updateBlacklist），面板
///   只改草稿；每组独立保存时整包提交（服务端只接受完整对象，
///   Web 端按分组保存也是整包提交本组字段叠加已保存值，见 API.md
///   §3.3）；秘密字段（AppSecret/AppKey/Token）留空保留旧值，
///   填了新值才提交。
/// - 切换分组不丢草稿（IndexedStack 保活）；保存/放弃后刷新。
/// - 鉴权失败（ApiException.isAuthError）时回登录页；
///   “只有管理员可以进行此操作”只弹提示、不登出。
library;

import 'dart:convert';

import 'package:flutter/material.dart';

import '../../api/api_client.dart';
import '../../config/app_config.dart';
import '../../models/models.dart';
import '../../native/hotkey_service.dart';
import '../../state/auth_state.dart';
import '../../theme/app_theme.dart';
import 'group_account.dart';
import 'group_basic.dart';
import 'group_channel_ai.dart';
import 'group_channels.dart';
import 'group_demo.dart';
import 'group_http_tools.dart';
import 'group_members.dart';
import 'group_pay.dart';
import 'group_quick_login.dart';
import 'group_shortcuts.dart';
import 'group_sla.dart';
import 'group_update.dart';
import 'group_work_hours.dart';
import 'settings_widgets.dart';

/// 秘密字段：草稿里非空才提交，否则服务端保留旧值。
const _secretKeys = [
  'wechatAppSecret',
  'qqAppKey',
  'verifySmsToken',
  'verifyEmailToken',
  'wechatKfSecret',
  'wechatKfToken',
  'wechatKfEncodingAesKey',
  'pushCallbackToken',
  'ocrWebhookToken',
];

Map<String, dynamic> _deepCopy(Map<String, dynamic> map) =>
    jsonDecode(jsonEncode(map)) as Map<String, dynamic>;

class SettingsPage extends StatefulWidget {
  const SettingsPage({
    super.key,
    required this.auth,
    required this.config,
    this.onNeedLogin,
    this.onPickAvatar,
    this.initialGroup,
    this.onHotkeyChanged,
    this.onHotkeyDisabled,
    this.readAutostartEnabled,
    this.onAutostartChanged,
    this.hotkeyAvailable = true,
  });

  final AuthState auth;
  final AppConfig config;

  /// 需要回登录页时调用（鉴权失败 / 退出登录 / 更换服务器地址）。
  final VoidCallback? onNeedLogin;

  /// 头像选择实现（测试注入；默认 file_picker）。
  final Future<AvatarPick?> Function()? onPickAvatar;

  /// 初始选中的分组。
  final SettingsGroup? initialGroup;

  /// 快捷键改动后调用（工作台传入时接 NativeService.updateHotkey，
  /// 立即注册生效；不传时只存本机偏好，重启后由 main 同步注册）。
  final Future<void> Function(HotkeyConfig config)? onHotkeyChanged;

  /// 快捷键开关关闭时调用（工作台传入时接 NativeService
  /// .unregisterHotkey）。
  final Future<void> Function()? onHotkeyDisabled;

  /// 读当前开机自启状态（工作台传入时接 NativeService
  /// .isAutostartEnabled）。
  final Future<bool> Function()? readAutostartEnabled;

  /// 开机自启开关改动时调用（工作台传入时接 NativeService
  /// 的 enable/disableAutostart）。
  final Future<void> Function(bool enabled)? onAutostartChanged;

  /// 全局快捷键当前是否真实可用（Wayland/按键冲突时为 false，
  /// 设置页据此提示“当前桌面不支持全局快捷键”）。
  final bool hotkeyAvailable;

  @override
  State<SettingsPage> createState() => _SettingsPageState();
}

class _SettingsPageState extends State<SettingsPage> {
  late SettingsGroup _selected;
  Map<String, dynamic>? _original;
  Map<String, dynamic>? _draft;
  Settings _settings = const Settings();
  String? _loadError;
  bool _loading = true;
  bool _saving = false;

  /// 面板重建纪元：放弃更改 / 重载设置后递增，强制面板用新草稿重建。
  int _panelEpoch = 0;

  @override
  void initState() {
    super.initState();
    final visible = _visibleGroups;
    _selected =
        widget.initialGroup != null && visible.contains(widget.initialGroup)
        ? widget.initialGroup!
        : visible.first;
    _loadSettings();
  }

  List<SettingsGroup> get _visibleGroups {
    final all = SettingsGroup.values;
    if (widget.auth.isAdmin) return all;
    return all.where((g) => !g.adminOnly).toList();
  }

  bool _isDirty(SettingsGroup group) {
    final original = _original;
    final draft = _draft;
    if (original == null || draft == null) return false;
    for (final key in group.draftKeys) {
      if (jsonEncode(draft[key]) != jsonEncode(original[key])) return true;
    }
    return false;
  }

  bool get _currentGroupDirty => _isDirty(_selected);

  void _markChanged() => setState(() {});

  Future<void> _loadSettings() async {
    setState(() {
      _loading = true;
      _loadError = null;
    });
    try {
      final data = await widget.auth.api.client.call('getSettings');
      final raw = data is Map ? data['settings'] : null;
      if (raw is! Map) {
        throw const ApiException('设置读取失败：服务端返回格式不正确');
      }
      final map = Map<String, dynamic>.from(raw);
      if (!mounted) return;
      setState(() {
        _original = _deepCopy(map);
        _draft = _deepCopy(map);
        _settings = Settings.fromJson(map);
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      if (e is ApiException && widget.auth.handleAuthError(e)) {
        widget.onNeedLogin?.call();
        return;
      }
      setState(() {
        _loadError = e is ApiException ? e.message : '加载失败：$e';
        _loading = false;
      });
    }
  }

  /// 头像上传/删除后重载设置（刷新 avatarUrls）。
  Future<void> _reloadSettings() async {
    try {
      final data = await widget.auth.api.client.call('getSettings');
      final raw = data is Map ? data['settings'] : null;
      if (raw is! Map) return;
      final map = Map<String, dynamic>.from(raw);
      if (!mounted) return;
      setState(() {
        _original = _deepCopy(map);
        _draft = _deepCopy(map);
        _settings = Settings.fromJson(map);
        _panelEpoch++;
      });
    } catch (_) {
      // 重载失败时保留当前草稿，不阻塞头像操作本身。
    }
  }

  /// 保存前校验草稿（服务端 zod 约束的客户端侧检查）。
  String? _validateDraft() {
    final d = _draft!;
    final brand = asString(d['brandName']);
    if (brand.isEmpty || brand.length > 40) return '品牌名须为 1–40 字';
    final aiName = asString(d['aiName']);
    if (aiName.isEmpty || aiName.length > 30) return 'AI 客服名须为 1–30 字';
    if (asString(d['welcome']).length > 300) return '欢迎语最多 300 字';
    if (asString(d['offlineMessage']).length > 300) return '离线留言最多 300 字';
    final buttons = asStringList(d['quickButtons']);
    if (buttons.length > 8) return '快捷按钮最多 8 个';
    if (buttons.any((b) => b.isEmpty || b.length > 40)) {
      return '快捷按钮每项须为 1–40 字';
    }
    final color = asString(d['widgetColor']);
    if (color.isNotEmpty &&
        !RegExp(r'^#[0-9a-fA-F]{6}$').hasMatch(color.trim())) {
      return '挂件主色须为 #RRGGBB 格式';
    }
    final threshold = d['aiHandoffThreshold'];
    if (threshold != null &&
        (threshold is! num || threshold < 0 || threshold > 0.9)) {
      return '全局转人工阈值须为 0–0.9 的小数（默认 0.3）';
    }
    final seatLimit = asInt(d['seatLimit'], 0);
    if (seatLimit < 1 || seatLimit > 50) return '坐席上限须为 1–50';
    final unanswered = asInt(d['unansweredAlertMinutes'], 0);
    if (unanswered < 0 || unanswered > 1440) {
      return '久未回复提醒须为 0–1440 分钟（0=关闭）';
    }
    final occupancy = asInt(d['occupancyTimeoutMinutes'], 0);
    if (occupancy < 1 || occupancy > 120) return '会话占用超时须为 1–120 分钟';
    final levels = asStringList(d['memberLevelNames']);
    if (levels.length != 4 || levels.any((l) => l.isEmpty)) {
      return '会员等级名须填写 4 个';
    }
    final tools = asMapList(d['httpTools']);
    if (tools.length > 20) return 'AI HTTP 工具最多 20 个';
    final sla = d['sla'];
    if (sla is Map) {
      for (final level in ['低', '普通', '高', '紧急']) {
        final entry = sla[level];
        if (entry is Map) {
          if (asInt(entry['firstResponseHours'], 0) <= 0 ||
              asInt(entry['resolveHours'], 0) <= 0) {
            return '工单 SLA 时限须为大于 0 的小时数';
          }
        }
      }
    }
    return null;
  }

  /// 保存当前分组：整包提交（本组字段 + 其余已保存值 + 服务端管理字段）。
  Future<void> _saveGroup(SettingsGroup group) async {
    final validationError = _validateDraft();
    if (validationError != null) {
      showSettingsSnackBar(context, validationError, isError: true);
      return;
    }
    setState(() => _saving = true);
    try {
      final body = <String, dynamic>{
        ..._original!,
        ...Settings.fromJson(_draft!).toJson(),
      };
      // 双向实时互译自动模式（服务端 v4.9.18 新增字段）：
      // 旧服务端未下发且未开启时不整包带上，避免未知
      // 字段被旧服务端拒绝；管理员开启时照常提交。
      if (!_original!.containsKey('translationAutoReplyEnabled') &&
          body['translationAutoReplyEnabled'] != true) {
        body.remove('translationAutoReplyEnabled');
      }
      // 全局转人工阈值（服务端 v4.9.19 新增字段）：
      // 旧服务端未下发且为默认 0.3 时不整包带上，
      // 避免未知字段被旧服务端拒绝；管理员改过
      // （非默认值）照常提交，新服务端才生效。
      if (!_original!.containsKey('aiHandoffThreshold') &&
          body['aiHandoffThreshold'] == 0.3) {
        body.remove('aiHandoffThreshold');
      }
      // 秘密字段：草稿里填了新值才提交；留空时服务端保留旧值。
      for (final key in _secretKeys) {
        final v = _draft![key];
        if (v is String && v.isNotEmpty) body[key] = v;
      }
      await widget.auth.api.client.call('saveSettings', {'settings': body});
      if (!mounted) return;
      setState(() {
        _original = _deepCopy(_draft!);
        _settings = Settings.fromJson(_draft!);
      });
      showSettingsSnackBar(context, '${group.title}已保存');
    } catch (e) {
      if (!mounted) return;
      if (e is ApiException && widget.auth.handleAuthError(e)) {
        widget.onNeedLogin?.call();
        return;
      }
      showSettingsSnackBar(
        context,
        e is ApiException ? e.message : '保存失败：$e',
        isError: true,
      );
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  /// 放弃当前分组的未保存更改。
  void _discardGroup(SettingsGroup group) {
    setState(() {
      for (final key in group.draftKeys) {
        _draft![key] = _deepCopy(_original!)[key];
      }
      _panelEpoch++;
    });
  }

  Widget _buildPanel(SettingsGroup group) {
    final key = ValueKey('${group.name}_$_panelEpoch');
    final draft = _draft!;
    switch (group) {
      case SettingsGroup.basic:
        return BasicSettingsPanel(
          key: key,
          auth: widget.auth,
          draft: draft,
          onChanged: _markChanged,
        );
      case SettingsGroup.channels:
        return ChannelsSettingsPanel(
          key: key,
          auth: widget.auth,
          draft: draft,
          onChanged: _markChanged,
        );
      case SettingsGroup.channelAi:
        return ChannelAiSettingsPanel(key: key, auth: widget.auth);
      case SettingsGroup.members:
        return MembersSettingsPanel(
          key: key,
          auth: widget.auth,
          settings: _settings,
          onNeedLogin: () => widget.onNeedLogin?.call(),
        );
      case SettingsGroup.httpTools:
        return HttpToolsSettingsPanel(
          key: key,
          auth: widget.auth,
          draft: draft,
          onChanged: _markChanged,
          onNeedLogin: () => widget.onNeedLogin?.call(),
        );
      case SettingsGroup.quickLogin:
        return QuickLoginSettingsPanel(
          key: key,
          auth: widget.auth,
          draft: draft,
          onChanged: _markChanged,
          onNeedLogin: () => widget.onNeedLogin?.call(),
        );
      case SettingsGroup.pay:
        return PaySettingsPanel(
          key: key,
          auth: widget.auth,
          onNeedLogin: () => widget.onNeedLogin?.call(),
        );
      case SettingsGroup.sla:
        return SlaSettingsPanel(
          key: key,
          draft: draft,
          onChanged: _markChanged,
        );
      case SettingsGroup.workHours:
        return WorkHoursSettingsPanel(
          key: key,
          auth: widget.auth,
          draft: draft,
          onChanged: _markChanged,
        );
      case SettingsGroup.demo:
        return DemoSettingsPanel(
          key: key,
          auth: widget.auth,
          onNeedLogin: () => widget.onNeedLogin?.call(),
        );
      case SettingsGroup.account:
        return AccountSettingsPanel(
          key: key,
          auth: widget.auth,
          config: widget.config,
          draft: draft,
          onChanged: _markChanged,
          onNeedLogin: () => widget.onNeedLogin?.call(),
          onReloadSettings: _reloadSettings,
          onPickAvatar: widget.onPickAvatar,
        );
      case SettingsGroup.shortcuts:
        return ShortcutsSettingsPanel(
          key: key,
          onHotkeyChanged: widget.onHotkeyChanged,
          onHotkeyDisabled: widget.onHotkeyDisabled,
          readAutostartEnabled: widget.readAutostartEnabled,
          onAutostartChanged: widget.onAutostartChanged,
          hotkeyAvailable: widget.hotkeyAvailable,
        );
      case SettingsGroup.update:
        return UpdateSettingsPanel(
          key: key,
          auth: widget.auth,
          draft: draft,
          onChanged: _markChanged,
          onNeedLogin: () => widget.onNeedLogin?.call(),
        );
    }
  }

  @override
  Widget build(BuildContext context) {
    final account = widget.auth.currentAccount;
    return Scaffold(
      appBar: AppBar(
        title: Text(
          '设置 · ${account?.name ?? ''}'
          '${widget.auth.isAdmin ? '（管理员）' : '（普通客服）'}',
        ),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _loadError != null
          ? Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    _loadError!,
                    style: const TextStyle(color: AppColors.danger),
                  ),
                  const SizedBox(height: 12),
                  OutlinedButton(
                    onPressed: _loadSettings,
                    child: const Text('重试'),
                  ),
                ],
              ),
            )
          : Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                // 左侧分组导航。
                Container(
                  width: 200,
                  decoration: const BoxDecoration(
                    color: AppColors.cardBg,
                    border: Border(right: BorderSide(color: AppColors.border)),
                  ),
                  child: ListView(
                    padding: const EdgeInsets.symmetric(vertical: 8),
                    children: [
                      for (final group in _visibleGroups)
                        _NavItem(
                          group: group,
                          selected: _selected == group,
                          dirty: _isDirty(group),
                          onTap: () => setState(() => _selected = group),
                        ),
                    ],
                  ),
                ),
                // 右侧内容。
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Container(
                        padding: const EdgeInsets.fromLTRB(24, 16, 24, 12),
                        decoration: const BoxDecoration(
                          color: AppColors.cardBg,
                          border: Border(
                            bottom: BorderSide(color: AppColors.border),
                          ),
                        ),
                        child: Row(
                          children: [
                            Expanded(
                              child: Text(
                                _selected.title,
                                style: const TextStyle(
                                  fontSize: 20,
                                  fontWeight: FontWeight.w600,
                                  color: AppColors.textPrimary,
                                ),
                              ),
                            ),
                            if (_selected.draftKeys.isNotEmpty &&
                                _currentGroupDirty)
                              Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  const Text(
                                    '有未保存的更改',
                                    style: TextStyle(
                                      fontSize: 13,
                                      color: AppColors.warningText,
                                    ),
                                  ),
                                  const SizedBox(width: 12),
                                  OutlinedButton(
                                    onPressed: _saving
                                        ? null
                                        : () => _discardGroup(_selected),
                                    child: const Text('放弃更改'),
                                  ),
                                  const SizedBox(width: 8),
                                  SizedBox(
                                    height: 48,
                                    child: ElevatedButton(
                                      onPressed: _saving
                                          ? null
                                          : () => _saveGroup(_selected),
                                      child: _saving
                                          ? const SizedBox(
                                              width: 16,
                                              height: 16,
                                              child: CircularProgressIndicator(
                                                strokeWidth: 2,
                                              ),
                                            )
                                          : const Text('保存本组'),
                                    ),
                                  ),
                                ],
                              ),
                          ],
                        ),
                      ),
                      Expanded(
                        child: SingleChildScrollView(
                          padding: const EdgeInsets.all(24),
                          child: IndexedStack(
                            index: _visibleGroups.indexOf(_selected),
                            children: [
                              for (final group in _visibleGroups)
                                _buildPanel(group),
                            ],
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
    );
  }
}

class _NavItem extends StatelessWidget {
  const _NavItem({
    required this.group,
    required this.selected,
    required this.dirty,
    required this.onTap,
  });

  final SettingsGroup group;
  final bool selected;
  final bool dirty;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      child: Container(
        height: 44,
        padding: const EdgeInsets.symmetric(horizontal: 16),
        decoration: BoxDecoration(
          color: selected ? AppColors.primaryLightBg : null,
          border: Border(
            left: BorderSide(
              color: selected ? AppColors.primary : Colors.transparent,
              width: 3,
            ),
          ),
        ),
        child: Row(
          children: [
            Icon(
              group.icon,
              size: 20,
              color: selected ? AppColors.primary : AppColors.infoGrayBlue,
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Text(
                group.title,
                style: TextStyle(
                  fontSize: 14,
                  color: selected ? AppColors.primary : AppColors.textPrimary,
                  fontWeight: selected ? FontWeight.w500 : FontWeight.w400,
                ),
              ),
            ),
            if (dirty)
              Container(
                width: 8,
                height: 8,
                decoration: const BoxDecoration(
                  color: AppColors.warning,
                  shape: BoxShape.circle,
                ),
              ),
          ],
        ),
      ),
    );
  }
}
