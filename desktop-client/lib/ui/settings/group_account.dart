/// 设置分组：账号与安全（全部角色可见；验证码通道配置仅管理员）。
///
/// 本人操作走 §3.1 的账号安全动作：改绑手机/邮箱、改密码、双重认证
/// 均先调 verifyAccountPassword 验证当前密码；双重认证未配置
/// 验证码渠道时服务端拒绝、开关保持关闭。头像走 setAvatar /
/// removeAvatar（Base64 ≤2MB）。服务器地址更换走 /health 检测后
/// 保存并退出登录、重新登录。
///
/// 验证码通道配置（verifySms*/verifyEmail*）是管理员级服务端配置，
/// 写 settings 草稿、由设置页统一提交。
library;

import 'dart:convert';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';

import '../../api/api_client.dart';
import '../../api/token_storage.dart';
import '../../config/app_config.dart';
import '../../models/models.dart';
import '../../state/auth_state.dart';
import '../../theme/app_theme.dart';
import 'settings_widgets.dart';

/// 默认头像选择：file_picker 选一张图片（JPG/PNG/WebP/GIF）。
Future<AvatarPick?> _defaultPickAvatar() async {
  final result = await FilePicker.platform.pickFiles(
    type: FileType.image,
    withData: true,
  );
  final file = result?.files.single;
  final bytes = file?.bytes;
  if (file == null || bytes == null) return null;
  final ext = file.extension?.toLowerCase() ?? '';
  const mimeByExt = {
    'jpg': 'image/jpeg',
    'jpeg': 'image/jpeg',
    'png': 'image/png',
    'webp': 'image/webp',
    'gif': 'image/gif',
  };
  final mime = mimeByExt[ext];
  if (mime == null) return null;
  return AvatarPick(bytes: bytes, mimeType: mime, fileName: file.name);
}

class AccountSettingsPanel extends StatefulWidget {
  const AccountSettingsPanel({
    super.key,
    required this.auth,
    required this.config,
    required this.draft,
    required this.onChanged,
    required this.onNeedLogin,
    required this.onReloadSettings,
    this.onPickAvatar,
  });

  final AuthState auth;
  final AppConfig config;
  final Map<String, dynamic> draft;
  final VoidCallback onChanged;
  final VoidCallback onNeedLogin;

  /// 头像上传/删除成功后重载 settings（刷新 avatarUrls）。
  final Future<void> Function() onReloadSettings;

  /// 头像选择实现（测试注入；默认 file_picker）。
  final Future<AvatarPick?> Function()? onPickAvatar;

  @override
  State<AccountSettingsPanel> createState() => _AccountSettingsPanelState();
}

class _AccountSettingsPanelState extends State<AccountSettingsPanel> {
  MySummary? _summary;
  String? _presence;
  bool _twoFactor = false;
  bool _busy = false;

  late final TextEditingController _serverUrlController;
  late final TextEditingController _smsUrlController;
  late final TextEditingController _smsTokenController;
  late final TextEditingController _smsTemplateController;
  late final TextEditingController _smsSignController;
  late final TextEditingController _emailUrlController;
  late final TextEditingController _emailTokenController;
  late final TextEditingController _emailFromController;

  @override
  void initState() {
    super.initState();
    final d = widget.draft;
    _serverUrlController = TextEditingController(
      text: widget.auth.baseUrl,
    );
    _smsUrlController = TextEditingController(text: asString(d['verifySmsUrl']));
    _smsTokenController = TextEditingController();
    _smsTemplateController = TextEditingController(
      text: asString(d['verifySmsTemplateId']),
    );
    _smsSignController = TextEditingController(
      text: asString(d['verifySmsSignName']),
    );
    _emailUrlController = TextEditingController(
      text: asString(d['verifyEmailUrl']),
    );
    _emailTokenController = TextEditingController();
    _emailFromController = TextEditingController(
      text: asString(d['verifyEmailFrom']),
    );
    _twoFactor = asBool(d['twoFactorEnabled']);
    _loadMine();
  }

  @override
  void dispose() {
    _serverUrlController.dispose();
    _smsUrlController.dispose();
    _smsTokenController.dispose();
    _smsTemplateController.dispose();
    _smsSignController.dispose();
    _emailUrlController.dispose();
    _emailTokenController.dispose();
    _emailFromController.dispose();
    super.dispose();
  }

  void _set(String key, dynamic value) {
    widget.draft[key] = value;
    widget.onChanged();
  }

  Future<void> _loadMine() async {
    try {
      final summary = await widget.auth.api.mySummary();
      if (!mounted) return;
      setState(() => _summary = summary);
    } catch (_) {
      // “我的”数据加载失败不阻塞设置页。
    }
    // 本人在线状态没有轻量读取接口：默认 online，
    // 用户改动时直接提交 setMyPresence。
    _presence ??= 'online';
  }

  Account? get _account => widget.auth.currentAccount;

  /// 头像用名：坐席姓名优先，否则显示姓名。
  String get _avatarName {
    final a = _account;
    if (a == null) return '';
    return a.agentName.isNotEmpty ? a.agentName : a.name;
  }

  /// 头像可访问地址：avatarUrls 里的值可能是相对路径。
  String? get _avatarUrl {
    final settings = Settings.fromJson(widget.draft);
    final raw = settings.avatarUrls[_avatarName];
    if (raw == null || raw.isEmpty) return null;
    if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
    return '${widget.auth.baseUrl}$raw';
  }

  bool _handleError(Object e) {
    if (e is ApiException && widget.auth.handleAuthError(e)) {
      widget.onNeedLogin();
      return true;
    }
    if (mounted) {
      showSettingsSnackBar(
        context,
        e is ApiException ? e.message : '操作失败：$e',
        isError: true,
      );
    }
    return false;
  }

  // ==================== 头像 ====================

  Future<void> _changeAvatar() async {
    final name = _avatarName;
    if (name.isEmpty) return;
    final pick =
        await (widget.onPickAvatar ?? _defaultPickAvatar)();
    if (pick == null) return;
    if (pick.bytes.lengthInBytes > 2 * 1024 * 1024) {
      if (!mounted) return;
      showSettingsSnackBar(context, '头像文件不能超过 2MB', isError: true);
      return;
    }
    setState(() => _busy = true);
    try {
      final ok = await widget.auth.api.setAvatar(
        name: name,
        dataBase64: base64Encode(pick.bytes),
        mimeType: pick.mimeType,
      );
      if (!mounted) return;
      if (!ok) {
        showSettingsSnackBar(context, '头像上传失败', isError: true);
        return;
      }
      showSettingsSnackBar(context, '头像已更新');
      await widget.onReloadSettings();
    } catch (e) {
      _handleError(e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _removeAvatar() async {
    final name = _avatarName;
    if (name.isEmpty) return;
    final confirmed = await showConfirmDialog(
      context,
      title: '删除头像',
      content: '确定删除上传的头像、恢复默认照片吗？',
      confirmLabel: '删除',
      danger: true,
    );
    if (confirmed != true) return;
    setState(() => _busy = true);
    try {
      await widget.auth.api.removeAvatar(name: name);
      if (!mounted) return;
      showSettingsSnackBar(context, '头像已删除，恢复默认照片');
      await widget.onReloadSettings();
    } catch (e) {
      _handleError(e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  // ==================== 当前密码验证 ====================

  /// 弹窗输入当前密码并调 verifyAccountPassword。
  /// 返回验证通过的当前密码，取消/失败返回 null。
  Future<String?> _askCurrentPassword() async {
    final controller = TextEditingController();
    String? dialogError;
    bool submitting = false;
    final formKey = GlobalKey<FormState>();
    return showDialog<String>(
      context: context,
      barrierDismissible: false,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: const Text('验证当前密码'),
          content: Form(
            key: formKey,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Text(
                  '敏感操作前须先验证当前密码。',
                  style: TextStyle(fontSize: 14, color: AppColors.textSecondary),
                ),
                const SizedBox(height: 12),
                TextFormField(
                  controller: controller,
                  obscureText: true,
                  decoration: const InputDecoration(
                    labelText: '当前密码',
                    prefixIcon: Icon(Icons.lock_outline),
                  ),
                  validator: (v) =>
                      (v == null || v.isEmpty) ? '请输入当前密码' : null,
                ),
                if (dialogError != null) ...[
                  const SizedBox(height: 12),
                  Text(
                    dialogError!,
                    style: const TextStyle(
                      fontSize: 13,
                      color: AppColors.danger,
                    ),
                  ),
                ],
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: submitting
                  ? null
                  : () => Navigator.of(dialogContext).pop(),
              child: const Text('取消'),
            ),
            ElevatedButton(
              onPressed: submitting
                  ? null
                  : () async {
                      if (!(formKey.currentState?.validate() ?? false)) {
                        return;
                      }
                      setDialogState(() => submitting = true);
                      try {
                        final result = await widget.auth.api
                            .verifyAccountPassword(
                              password: controller.text,
                            );
                        if (!result.ok) {
                          setDialogState(() {
                            dialogError = '当前密码不正确';
                            submitting = false;
                          });
                          return;
                        }
                        if (dialogContext.mounted) {
                          Navigator.of(dialogContext).pop(controller.text);
                        }
                      } on ApiException catch (e) {
                        if (widget.auth.handleAuthError(e)) {
                          if (dialogContext.mounted) {
                            Navigator.of(dialogContext).pop();
                          }
                          widget.onNeedLogin();
                          return;
                        }
                        setDialogState(() {
                          dialogError = e.message;
                          submitting = false;
                        });
                      }
                    },
              child: const Text('验证'),
            ),
          ],
        ),
      ),
    );
  }

  // ==================== 改绑手机/邮箱/密码 ====================

  Future<void> _changePhone() async {
    final currentPassword = await _askCurrentPassword();
    if (currentPassword == null || !mounted) return;
    final controller = TextEditingController(text: _account?.phone ?? '');
    String? dialogError;
    bool submitting = false;
    final formKey = GlobalKey<FormState>();
    final done = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: const Text('改绑手机号'),
          content: Form(
            key: formKey,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextFormField(
                  controller: controller,
                  keyboardType: TextInputType.phone,
                  decoration: const InputDecoration(
                    labelText: '新手机号',
                    hintText: '11 位手机号',
                  ),
                  validator: (v) {
                    if (v == null ||
                        !RegExp(r'^1[3-9]\d{9}$').hasMatch(v.trim())) {
                      return '请输入正确的 11 位手机号';
                    }
                    return null;
                  },
                ),
                if (dialogError != null) ...[
                  const SizedBox(height: 12),
                  Text(
                    dialogError!,
                    style: const TextStyle(
                      fontSize: 13,
                      color: AppColors.danger,
                    ),
                  ),
                ],
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: submitting
                  ? null
                  : () => Navigator.of(dialogContext).pop(false),
              child: const Text('取消'),
            ),
            ElevatedButton(
              onPressed: submitting
                  ? null
                  : () async {
                      if (!(formKey.currentState?.validate() ?? false)) {
                        return;
                      }
                      setDialogState(() => submitting = true);
                      try {
                        await widget.auth.api.changeAccountPhone(
                          currentPassword: currentPassword,
                          phone: controller.text.trim(),
                        );
                        if (dialogContext.mounted) {
                          Navigator.of(dialogContext).pop(true);
                        }
                      } on ApiException catch (e) {
                        if (widget.auth.handleAuthError(e)) {
                          if (dialogContext.mounted) {
                            Navigator.of(dialogContext).pop(false);
                          }
                          widget.onNeedLogin();
                          return;
                        }
                        setDialogState(() {
                          dialogError = e.message;
                          submitting = false;
                        });
                      }
                    },
              child: const Text('确认改绑'),
            ),
          ],
        ),
      ),
    );
    if (done == true && mounted) {
      await widget.auth.restore();
      if (!mounted) return;
      setState(() {});
      showSettingsSnackBar(context, '手机号已改绑');
    }
  }

  Future<void> _changeEmail() async {
    final currentPassword = await _askCurrentPassword();
    if (currentPassword == null || !mounted) return;
    final controller = TextEditingController(text: _account?.email ?? '');
    String? dialogError;
    bool submitting = false;
    final formKey = GlobalKey<FormState>();
    final done = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: const Text('改绑邮箱'),
          content: Form(
            key: formKey,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextFormField(
                  controller: controller,
                  keyboardType: TextInputType.emailAddress,
                  decoration: const InputDecoration(labelText: '新邮箱'),
                  validator: (v) {
                    if (v == null ||
                        !RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$')
                            .hasMatch(v.trim())) {
                      return '请输入正确的邮箱';
                    }
                    return null;
                  },
                ),
                if (dialogError != null) ...[
                  const SizedBox(height: 12),
                  Text(
                    dialogError!,
                    style: const TextStyle(
                      fontSize: 13,
                      color: AppColors.danger,
                    ),
                  ),
                ],
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: submitting
                  ? null
                  : () => Navigator.of(dialogContext).pop(false),
              child: const Text('取消'),
            ),
            ElevatedButton(
              onPressed: submitting
                  ? null
                  : () async {
                      if (!(formKey.currentState?.validate() ?? false)) {
                        return;
                      }
                      setDialogState(() => submitting = true);
                      try {
                        await widget.auth.api.changeAccountEmail(
                          currentPassword: currentPassword,
                          email: controller.text.trim(),
                        );
                        if (dialogContext.mounted) {
                          Navigator.of(dialogContext).pop(true);
                        }
                      } on ApiException catch (e) {
                        if (widget.auth.handleAuthError(e)) {
                          if (dialogContext.mounted) {
                            Navigator.of(dialogContext).pop(false);
                          }
                          widget.onNeedLogin();
                          return;
                        }
                        setDialogState(() {
                          dialogError = e.message;
                          submitting = false;
                        });
                      }
                    },
              child: const Text('确认改绑'),
            ),
          ],
        ),
      ),
    );
    if (done == true && mounted) {
      await widget.auth.restore();
      if (!mounted) return;
      setState(() {});
      showSettingsSnackBar(context, '邮箱已改绑');
    }
  }

  Future<void> _changePassword() async {
    final currentController = TextEditingController();
    final newController = TextEditingController();
    final confirmController = TextEditingController();
    String? dialogError;
    bool submitting = false;
    final formKey = GlobalKey<FormState>();
    final done = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: const Text('修改登录密码'),
          content: Form(
            key: formKey,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextFormField(
                  controller: currentController,
                  obscureText: true,
                  decoration: const InputDecoration(labelText: '当前密码'),
                  validator: (v) =>
                      (v == null || v.isEmpty) ? '请输入当前密码' : null,
                ),
                const SizedBox(height: 12),
                TextFormField(
                  controller: newController,
                  obscureText: true,
                  decoration: const InputDecoration(
                    labelText: '新密码（至少 8 位）',
                  ),
                  validator: (v) {
                    if (v == null || v.isEmpty) return '请输入新密码';
                    if (v.length < 8) return '新密码至少 8 位';
                    return null;
                  },
                ),
                const SizedBox(height: 12),
                TextFormField(
                  controller: confirmController,
                  obscureText: true,
                  decoration: const InputDecoration(labelText: '确认新密码'),
                  validator: (v) =>
                      v != newController.text ? '两次输入的新密码不一致' : null,
                ),
                if (dialogError != null) ...[
                  const SizedBox(height: 12),
                  Text(
                    dialogError!,
                    style: const TextStyle(
                      fontSize: 13,
                      color: AppColors.danger,
                    ),
                  ),
                ],
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: submitting
                  ? null
                  : () => Navigator.of(dialogContext).pop(false),
              child: const Text('取消'),
            ),
            ElevatedButton(
              onPressed: submitting
                  ? null
                  : () async {
                      if (!(formKey.currentState?.validate() ?? false)) {
                        return;
                      }
                      setDialogState(() => submitting = true);
                      try {
                        await widget.auth.api.changeAccountPassword(
                          currentPassword: currentController.text,
                          newPassword: newController.text,
                          confirmPassword: confirmController.text,
                        );
                        if (dialogContext.mounted) {
                          Navigator.of(dialogContext).pop(true);
                        }
                      } on ApiException catch (e) {
                        if (widget.auth.handleAuthError(e)) {
                          if (dialogContext.mounted) {
                            Navigator.of(dialogContext).pop(false);
                          }
                          widget.onNeedLogin();
                          return;
                        }
                        setDialogState(() {
                          dialogError = e.message;
                          submitting = false;
                        });
                      }
                    },
              child: const Text('修改密码'),
            ),
          ],
        ),
      ),
    );
    if (done == true && mounted) {
      showSettingsSnackBar(context, '密码已修改，其他设备的会话已失效');
    }
  }

  // ==================== 双重认证 ====================

  Future<void> _toggleTwoFactor(bool enabled) async {
    final currentPassword = await _askCurrentPassword();
    if (currentPassword == null || !mounted) return;
    setState(() => _busy = true);
    try {
      final result = await widget.auth.api.setTwoFactorEnabled(
        enabled: enabled,
        currentPassword: currentPassword,
      );
      if (!mounted) return;
      // 服务端拒绝时（如验证码通道未配置）ok=false，开关保持关闭：
      // 以服务端返回的 twoFactorEnabled 为准，不伪造开启态。
      setState(() => _twoFactor = result.twoFactorEnabled);
      _set('twoFactorEnabled', result.twoFactorEnabled);
      if (!result.ok) {
        showSettingsSnackBar(
          context,
          result.message.isNotEmpty ? result.message : '设置失败',
          isError: true,
        );
        return;
      }
      showSettingsSnackBar(
        context,
        result.message.isNotEmpty
            ? result.message
            : (enabled ? '双重认证已开启' : '双重认证已关闭'),
      );
    } catch (e) {
      _handleError(e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  // ==================== 在线状态 ====================

  Future<void> _setPresence(String presence) async {
    setState(() => _presence = presence);
    try {
      await widget.auth.api.setMyPresence(presence: presence);
    } catch (e) {
      _handleError(e);
    }
  }

  // ==================== 服务器地址 ====================

  Future<void> _changeServerUrl() async {
    final url = _serverUrlController.text.trim();
    if (url.isEmpty || url == widget.auth.baseUrl) return;
    final uri = Uri.tryParse(url);
    if (uri == null ||
        !uri.hasScheme ||
        !uri.hasAuthority ||
        (uri.scheme != 'https' && uri.scheme != 'http')) {
      showSettingsSnackBar(context, '地址格式不正确，例如 https://kefu.example.com', isError: true);
      return;
    }
    setState(() => _busy = true);
    try {
      final client = ApiClient(
        baseUrl: url,
        tokenStorage: InMemoryTokenStorage(),
      );
      final info = await client.checkHealth();
      client.close();
      if (!mounted) return;
      final confirmed = await showConfirmDialog(
        context,
        title: '更换服务器地址',
        content:
            '检测通过：服务端版本 ${info.version}。更换服务器地址后将退出登录，需要用新服务器的账号重新登录。确定更换吗？',
        confirmLabel: '更换并重新登录',
        danger: true,
      );
      if (confirmed != true) return;
      await widget.config.saveServerUrl(url);
      await widget.auth.logout();
      widget.onNeedLogin();
    } on ApiException catch (e) {
      if (!mounted) return;
      showSettingsSnackBar(context, e.message, isError: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _logout() async {
    final confirmed = await showConfirmDialog(
      context,
      title: '退出登录',
      content: '确定退出当前账号吗？',
      confirmLabel: '退出登录',
    );
    if (confirmed != true) return;
    await widget.auth.logout();
    widget.onNeedLogin();
  }

  // ==================== 界面 ====================

  @override
  Widget build(BuildContext context) {
    final account = _account;
    final isAdmin = widget.auth.isAdmin;
    final avatarUrl = _avatarUrl;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SettingsSectionCard(
          title: '我的账号',
          children: [
            Row(
              children: [
                CircleAvatar(
                  radius: 28,
                  backgroundColor: AppColors.primaryLightBg,
                  backgroundImage: avatarUrl != null
                      ? NetworkImage(avatarUrl)
                      : null,
                  onBackgroundImageError: avatarUrl != null
                      ? (_, _) {}
                      : null,
                  child: avatarUrl == null
                      ? Text(
                          account?.name.isNotEmpty == true
                              ? account!.name[0]
                              : '?',
                          style: const TextStyle(
                            fontSize: 20,
                            color: AppColors.primary,
                          ),
                        )
                      : null,
                ),
                const SizedBox(width: 16),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Text(
                            account?.name ?? '—',
                            style: const TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                          const SizedBox(width: 8),
                          StatusChip(
                            kind: isAdmin
                                ? StatusKind.inProgress
                                : StatusKind.draft,
                            label: isAdmin ? '管理员' : '普通客服',
                          ),
                        ],
                      ),
                      const SizedBox(height: 4),
                      Text(
                        '账号：${account?.username ?? '—'}',
                        style: const TextStyle(
                          fontSize: 13,
                          color: AppColors.textSecondary,
                        ),
                      ),
                      Text(
                        '手机：${account?.phone.isNotEmpty == true ? account!.phone : '未绑定'}'
                        ' · 邮箱：${account?.email.isNotEmpty == true ? account!.email : '未绑定'}',
                        style: const TextStyle(
                          fontSize: 13,
                          color: AppColors.textSecondary,
                        ),
                      ),
                      if (_summary != null)
                        Text(
                          '今日接待 ${_summary!.todayHandled} · 未关闭工单 ${_summary!.openTickets}',
                          style: const TextStyle(
                            fontSize: 12,
                            color: AppColors.textHint,
                          ),
                        ),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 16),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                OutlinedButton.icon(
                  onPressed: _busy ? null : _changeAvatar,
                  icon: const Icon(Icons.photo_camera_outlined, size: 16),
                  label: const Text('更换头像'),
                ),
                OutlinedButton.icon(
                  onPressed: _busy ? null : _removeAvatar,
                  icon: const Icon(Icons.delete_outline, size: 16),
                  label: const Text('删除头像'),
                ),
                OutlinedButton.icon(
                  onPressed: _busy ? null : _changePhone,
                  icon: const Icon(Icons.phone_iphone_outlined, size: 16),
                  label: const Text('改绑手机'),
                ),
                OutlinedButton.icon(
                  onPressed: _busy ? null : _changeEmail,
                  icon: const Icon(Icons.mail_outline, size: 16),
                  label: const Text('改绑邮箱'),
                ),
                OutlinedButton.icon(
                  onPressed: _busy ? null : _changePassword,
                  icon: const Icon(Icons.lock_outline, size: 16),
                  label: const Text('修改密码'),
                ),
              ],
            ),
            const SettingsHint('头像为 JPG/PNG/WebP/GIF，不超过 2MB；删除后恢复默认照片。'),
          ],
        ),
        const SizedBox(height: 16),
        SettingsSectionCard(
          title: '安全与状态',
          children: [
            SettingsSwitchRow(
              label: '双重认证',
              subtitle: '开启后登录须额外验证；短信/邮箱验证码通道未配置时无法开启',
              value: _twoFactor,
              onChanged: _busy ? null : _toggleTwoFactor,
            ),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              value: ['online', 'busy', 'offline'].contains(_presence)
                  ? _presence
                  : 'online',
              decoration: const InputDecoration(
                labelText: '我的在线状态',
                prefixIcon: Icon(Icons.circle_outlined),
              ),
              items: const [
                DropdownMenuItem(value: 'online', child: Text('在线')),
                DropdownMenuItem(value: 'busy', child: Text('忙碌')),
                DropdownMenuItem(value: 'offline', child: Text('离线')),
              ],
              onChanged: (v) {
                if (v != null) _setPresence(v);
              },
            ),
          ],
        ),
        const SizedBox(height: 16),
        const SettingsSectionCard(
          title: '登录规则',
          children: [
            Text(
              '· 同一账号在桌面端与网页版之间互挤：任一端登录后，另一端会被挤下线并提示“已在其他设备登录”。',
              style: TextStyle(fontSize: 13, color: AppColors.textSecondary),
            ),
            SizedBox(height: 4),
            Text(
              '· 手机端可与电脑同时在线，只占 1 个坐席。',
              style: TextStyle(fontSize: 13, color: AppColors.textSecondary),
            ),
            SizedBox(height: 4),
            Text(
              '· 本机可记住多个账号：登录页点自己的账号快速切换（仍需输入密码；密码不保存在本机）。',
              style: TextStyle(fontSize: 13, color: AppColors.textSecondary),
            ),
            SizedBox(height: 4),
            Text(
              '· 输错密码 5 次锁定 15 分钟，锁定提示以服务端返回为准。',
              style: TextStyle(fontSize: 13, color: AppColors.textSecondary),
            ),
            SizedBox(height: 8),
            SettingsHint(
              '说明：当前服务端版本登录时不删除其他会话，互挤能力待服务端支持；在服务端支持前，桌面端与网页版登录后可同时在线，以服务端实际行为为准。',
            ),
          ],
        ),
        if (isAdmin) ...[
          const SizedBox(height: 16),
          SettingsSectionCard(
            title: '验证码通道配置（管理员）',
            subtitle: '登录/注册/找回密码的验证码经以下服务发送；未配置时相关入口明确提示、不伪造发送。密钥留空保留原值。',
            children: [
              TextFormField(
                controller: _smsUrlController,
                decoration: const InputDecoration(
                  labelText: '短信验证码服务地址',
                  hintText: 'POST JSON {phone, code, purpose, templateId, signName}',
                ),
                onChanged: (v) => _set('verifySmsUrl', v),
              ),
              const SizedBox(height: 12),
              TextFormField(
                controller: _smsTokenController,
                obscureText: true,
                decoration: InputDecoration(
                  labelText: '短信服务 Token',
                  hintText: asBool(widget.draft['hasVerifySmsToken'])
                      ? '已配置，留空保留原值'
                      : '未配置',
                ),
                onChanged: (v) => _set('verifySmsToken', v),
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(
                    child: TextFormField(
                      controller: _smsTemplateController,
                      decoration: const InputDecoration(labelText: '短信模板 ID'),
                      onChanged: (v) => _set('verifySmsTemplateId', v),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: TextFormField(
                      controller: _smsSignController,
                      decoration: const InputDecoration(labelText: '短信签名'),
                      onChanged: (v) => _set('verifySmsSignName', v),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 16),
              DropdownButtonFormField<String>(
                value: asString(widget.draft['verifyEmailProvider'], 'webhook'),
                decoration: const InputDecoration(labelText: '邮箱验证码服务商'),
                items: const [
                  DropdownMenuItem(value: 'webhook', child: Text('Webhook')),
                  DropdownMenuItem(value: 'resend', child: Text('Resend')),
                ],
                onChanged: (v) {
                  if (v != null) _set('verifyEmailProvider', v);
                },
              ),
              const SizedBox(height: 12),
              TextFormField(
                controller: _emailUrlController,
                decoration: const InputDecoration(labelText: '邮箱验证码服务地址'),
                onChanged: (v) => _set('verifyEmailUrl', v),
              ),
              const SizedBox(height: 12),
              TextFormField(
                controller: _emailTokenController,
                obscureText: true,
                decoration: InputDecoration(
                  labelText: '邮箱服务 Token',
                  hintText: asBool(widget.draft['hasVerifyEmailToken'])
                      ? '已配置，留空保留原值'
                      : '未配置',
                ),
                onChanged: (v) => _set('verifyEmailToken', v),
              ),
              const SizedBox(height: 12),
              TextFormField(
                controller: _emailFromController,
                decoration: const InputDecoration(labelText: '发件人地址'),
                onChanged: (v) => _set('verifyEmailFrom', v),
              ),
            ],
          ),
        ],
        const SizedBox(height: 16),
        SettingsSectionCard(
          title: '服务器地址',
          subtitle: '更换地址后将退出登录，需要用新服务器的账号重新登录。',
          children: [
            TextFormField(
              controller: _serverUrlController,
              decoration: const InputDecoration(
                labelText: '服务器地址',
                prefixIcon: Icon(Icons.dns_outlined),
              ),
            ),
            const SizedBox(height: 12),
            Align(
              alignment: Alignment.centerRight,
              child: ElevatedButton(
                onPressed: _busy ? null : _changeServerUrl,
                child: const Text('检测并更换服务器'),
              ),
            ),
          ],
        ),
        const SizedBox(height: 16),
        Align(
          alignment: Alignment.centerRight,
          child: OutlinedButton.icon(
            onPressed: _busy ? null : _logout,
            icon: const Icon(Icons.logout, size: 16),
            label: const Text('退出登录'),
            style: OutlinedButton.styleFrom(
              foregroundColor: AppColors.danger,
              side: const BorderSide(color: AppColors.danger),
            ),
          ),
        ),
      ],
    );
  }
}
