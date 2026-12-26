/// 设置分组：账号与安全（全部角色可见；验证码通道配置仅管理员）。
///
/// 本人操作走 §3.1 的账号安全动作：改绑手机/邮箱、改密码先验证
/// 当前密码；双重认证走身份验证器 TOTP 绑定（begin→confirm）、
/// 关闭验密码+验证码、恢复码重生，密钥/恢复码只显示一次。
/// 头像走 setAvatar /
/// removeAvatar（Base64 ≤2MB）。服务器地址更换走 /health 检测后
/// 保存并退出登录、重新登录。
///
/// 验证码通道配置（verifySms*/verifyEmail*）是管理员级服务端配置，
/// 写 settings 草稿、由设置页统一提交。
///
/// 登录会话管理（服务端 v4.9.2，客户端 v0.11.0 补齐）：
/// 「我的登录设备」只列本人未过期会话，可精准下线陌生
/// 会话或一键下线其他设备；当前设备不可自踢（用退出
/// 登录）；管理员也看不到他人登录设备。
library;

import 'dart:convert';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../api/api_client.dart';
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
    _smsUrlController = TextEditingController(
      text: asString(d['verifySmsUrl']),
    );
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
    final pick = await (widget.onPickAvatar ?? _defaultPickAvatar)();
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
                  style: TextStyle(
                    fontSize: 14,
                    color: AppColors.textSecondary,
                  ),
                ),
                const SizedBox(height: 12),
                TextFormField(
                  controller: controller,
                  obscureText: true,
                  decoration: const InputDecoration(
                    labelText: '当前密码',
                    prefixIcon: Icon(Icons.lock_outline),
                  ),
                  validator: (v) => (v == null || v.isEmpty) ? '请输入当前密码' : null,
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
                            .verifyAccountPassword(password: controller.text);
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
                        !RegExp(
                          r'^[^@\s]+@[^@\s]+\.[^@\s]+$',
                        ).hasMatch(v.trim())) {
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
                  validator: (v) => (v == null || v.isEmpty) ? '请输入当前密码' : null,
                ),
                const SizedBox(height: 12),
                TextFormField(
                  controller: newController,
                  obscureText: true,
                  decoration: const InputDecoration(labelText: '新密码（至少 8 位）'),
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

  /// 恢复码弹窗：明文只显示这一次，可复制，关闭不可再看。
  Future<void> _showRecoveryCodes(List<String> codes, String message) {
    return showDialog<void>(
      context: context,
      barrierDismissible: false,
      builder: (dialogContext) => AlertDialog(
        title: const Text('请保存恢复码'),
        content: SizedBox(
          width: 380,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                message.isNotEmpty ? message : '恢复码只显示这一次，关闭后不可再看。',
                style: const TextStyle(
                  fontSize: 14,
                  color: AppColors.textSecondary,
                ),
              ),
              const SizedBox(height: 12),
              SelectableText(
                codes.join('\n'),
                style: const TextStyle(fontSize: 15, height: 1.6),
              ),
              const SizedBox(height: 8),
              const Text(
                '每个恢复码只能用一次。验证器丢失时可用恢复码登录，'
                '或请管理员重置双重认证。',
                style: TextStyle(fontSize: 12, color: AppColors.textHint),
              ),
            ],
          ),
        ),
        actions: [
          TextButton.icon(
            onPressed: () async {
              await Clipboard.setData(ClipboardData(text: codes.join('\n')));
              if (dialogContext.mounted) {
                showSettingsSnackBar(dialogContext, '恢复码已复制');
              }
            },
            icon: const Icon(Icons.copy_outlined, size: 16),
            label: const Text('复制恢复码'),
          ),
          SizedBox(
            height: 48,
            child: ElevatedButton(
              onPressed: () => Navigator.of(dialogContext).pop(),
              child: const Text('已保存，关闭'),
            ),
          ),
        ],
      ),
    );
  }

  /// 开启双重认证：验密码 → 展示密钥/otpauth 链接 →
  /// 输验证器 6 位码确认 → 展示恢复码。
  Future<void> _enableTwoFactor() async {
    final currentPassword = await _askCurrentPassword();
    if (currentPassword == null || !mounted) return;
    setState(() => _busy = true);
    TwoFactorSetupResult setup;
    try {
      setup = await widget.auth.api.beginTwoFactorSetup(
        currentPassword: currentPassword,
      );
    } catch (e) {
      _handleError(e);
      return;
    } finally {
      if (mounted) setState(() => _busy = false);
    }
    if (!mounted) return;
    final codeController = TextEditingController();
    String? dialogError;
    bool submitting = false;
    final confirmed = await showDialog<TwoFactorRecoveryResult>(
      context: context,
      barrierDismissible: false,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: const Text('绑定身份验证器'),
          content: SizedBox(
            width: 420,
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text(
                    '在身份验证器 App（如 Microsoft Authenticator、'
                    'Google Authenticator）里手动添加下方密钥，'
                    '再输入 App 显示的 6 位验证码确认开启。'
                    '密钥 10 分钟内有效，只显示这一次。',
                    style: TextStyle(
                      fontSize: 14,
                      color: AppColors.textSecondary,
                    ),
                  ),
                  const SizedBox(height: 12),
                  const Text(
                    '手动输入密钥',
                    style: TextStyle(fontSize: 12, color: AppColors.textHint),
                  ),
                  SelectableText(
                    setup.secret,
                    style: const TextStyle(fontSize: 15, height: 1.5),
                  ),
                  const SizedBox(height: 8),
                  const Text(
                    'otpauth 链接',
                    style: TextStyle(fontSize: 12, color: AppColors.textHint),
                  ),
                  SelectableText(
                    setup.otpauthUrl,
                    style: const TextStyle(fontSize: 12, height: 1.4),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: codeController,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(
                      labelText: '验证器 6 位验证码',
                      prefixIcon: Icon(Icons.shield_outlined),
                    ),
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
          ),
          actions: [
            TextButton.icon(
              onPressed: () async {
                await Clipboard.setData(ClipboardData(text: setup.secret));
                if (dialogContext.mounted) {
                  showSettingsSnackBar(dialogContext, '密钥已复制');
                }
              },
              icon: const Icon(Icons.copy_outlined, size: 16),
              label: const Text('复制密钥'),
            ),
            TextButton(
              onPressed: submitting
                  ? null
                  : () => Navigator.of(dialogContext).pop(),
              child: const Text('取消'),
            ),
            SizedBox(
              height: 48,
              child: ElevatedButton(
                onPressed: submitting
                    ? null
                    : () async {
                        final code = codeController.text.trim();
                        if (code.isEmpty) {
                          setDialogState(() => dialogError = '请输入验证器 6 位验证码');
                          return;
                        }
                        setDialogState(() => submitting = true);
                        try {
                          final result = await widget.auth.api
                              .confirmTwoFactorSetup(code: code);
                          if (dialogContext.mounted) {
                            Navigator.of(dialogContext).pop(result);
                          }
                        } on ApiException catch (e) {
                          setDialogState(() {
                            dialogError = e.message;
                            submitting = false;
                          });
                        }
                      },
                child: submitting
                    ? const SizedBox(
                        width: 16,
                        height: 16,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Text('确认开启'),
              ),
            ),
          ],
        ),
      ),
    );
    if (confirmed == null || !mounted) return;
    setState(() => _twoFactor = confirmed.twoFactorEnabled);
    _set('twoFactorEnabled', confirmed.twoFactorEnabled);
    await _showRecoveryCodes(confirmed.recoveryCodes, confirmed.message);
    if (mounted) {
      showSettingsSnackBar(context, '双重认证已开启，其他设备会话已失效');
    }
  }

  /// 关闭/重生恢复码共用：验当前密码 + 验证器码/恢复码弹窗。
  Future<({String password, String code})?> _askPasswordAndCode(
    String title,
    String hint,
  ) {
    final passwordController = TextEditingController();
    final codeController = TextEditingController();
    final formKey = GlobalKey<FormState>();
    return showDialog<({String password, String code})>(
      context: context,
      barrierDismissible: false,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: Text(title),
          content: Form(
            key: formKey,
            child: SizedBox(
              width: 380,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    hint,
                    style: const TextStyle(
                      fontSize: 14,
                      color: AppColors.textSecondary,
                    ),
                  ),
                  const SizedBox(height: 16),
                  TextFormField(
                    controller: passwordController,
                    obscureText: true,
                    decoration: const InputDecoration(
                      labelText: '当前密码',
                      prefixIcon: Icon(Icons.lock_outline),
                    ),
                    validator: (v) =>
                        (v == null || v.isEmpty) ? '请输入当前密码' : null,
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: codeController,
                    decoration: const InputDecoration(
                      labelText: '验证器 6 位码 / 恢复码',
                      prefixIcon: Icon(Icons.shield_outlined),
                    ),
                    validator: (v) =>
                        (v == null || v.trim().isEmpty) ? '请输入验证码' : null,
                  ),
                ],
              ),
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(dialogContext).pop(),
              child: const Text('取消'),
            ),
            SizedBox(
              height: 48,
              child: ElevatedButton(
                onPressed: () {
                  if (!(formKey.currentState?.validate() ?? false)) return;
                  Navigator.of(dialogContext).pop((
                    password: passwordController.text,
                    code: codeController.text.trim(),
                  ));
                },
                child: const Text('确认'),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _disableTwoFactor() async {
    final input = await _askPasswordAndCode(
      '关闭双重认证',
      '关闭后登录不再需要验证码，其他设备会话将失效。'
          '请验证当前密码与验证器 6 位码（或一次性恢复码）。',
    );
    if (input == null || !mounted) return;
    setState(() => _busy = true);
    try {
      final result = await widget.auth.api.setTwoFactorEnabled(
        enabled: false,
        currentPassword: input.password,
        code: input.code,
      );
      if (!mounted) return;
      setState(() => _twoFactor = result.twoFactorEnabled);
      _set('twoFactorEnabled', result.twoFactorEnabled);
      showSettingsSnackBar(
        context,
        result.message.isNotEmpty ? result.message : '双重认证已关闭',
        isError: !result.ok,
      );
    } catch (e) {
      _handleError(e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _regenerateRecoveryCodes() async {
    final input = await _askPasswordAndCode(
      '重新生成恢复码',
      '整批换新 8 个恢复码，旧恢复码全部作废。'
          '请验证当前密码与验证器 6 位码。',
    );
    if (input == null || !mounted) return;
    setState(() => _busy = true);
    try {
      final result = await widget.auth.api.regenerateTwoFactorRecoveryCodes(
        currentPassword: input.password,
        code: input.code,
      );
      if (!mounted) return;
      await _showRecoveryCodes(result.recoveryCodes, result.message);
    } catch (e) {
      _handleError(e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _toggleTwoFactor(bool enabled) async {
    if (enabled) {
      await _enableTwoFactor();
    } else {
      await _disableTwoFactor();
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
                  onBackgroundImageError: avatarUrl != null ? (_, _) {} : null,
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
              subtitle: '开启后登录须输入身份验证器 6 位码或恢复码；换验证器须先关闭再重新绑定',
              value: _twoFactor,
              onChanged: _busy ? null : _toggleTwoFactor,
            ),
            if (_twoFactor) ...[
              const SizedBox(height: 8),
              Align(
                alignment: Alignment.centerLeft,
                child: OutlinedButton.icon(
                  onPressed: _busy ? null : _regenerateRecoveryCodes,
                  icon: const Icon(Icons.key_outlined, size: 16),
                  label: const Text('重新生成恢复码'),
                ),
              ),
            ],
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
        SettingsSectionCard(
          title: '双向实时互译（只读状态）',
          subtitle:
              '自动互译模式由管理员在「基础与聊天窗口」开启，普通客服'
              '只看状态；翻译未配置或语言不确定时只显示/发送原文。',
          children: [
            SettingsSwitchRow(
              label: '自动互译模式',
              subtitle: widget.draft.containsKey('translationAutoReplyEnabled')
                  ? (asBool(widget.draft['translationAutoReplyEnabled'])
                        ? '已开启：回复将自动译成访客语言'
                        : '未开启：回复按原文发送，可手动预览翻译')
                  : '服务端未下发此设置，按未开启显示',
              value: asBool(widget.draft['translationAutoReplyEnabled']),
              onChanged: null,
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
        const SizedBox(height: 16),
        _MySessionsSection(auth: widget.auth),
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
                  hintText:
                      'POST JSON {phone, code, purpose, templateId, signName}',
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

/// 我的登录设备（v4.9.2）：本人会话清单与精准下线。
/// 设备名由 User-Agent 推导、IP 经代理/NAT 时可能是出口
/// 地址，只能作辨认线索；下线只让该会话令牌失效，对方
/// 若已记住密码仍可重新登录，怀疑泄露请同时改密码并
/// 开启双重认证。
class _MySessionsSection extends StatefulWidget {
  const _MySessionsSection({required this.auth});

  final AuthState auth;

  @override
  State<_MySessionsSection> createState() => _MySessionsSectionState();
}

class _MySessionsSectionState extends State<_MySessionsSection> {
  List<MySession> _sessions = const [];
  bool _loading = true;
  String? _error;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final items = await widget.auth.api.listMySessions();
      if (!mounted) return;
      setState(() {
        _sessions = items;
        _loading = false;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.message;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = '加载失败：$e';
        _loading = false;
      });
    }
  }

  String _fmt(DateTime? dt) {
    if (dt == null) return '—';
    final l = dt.toLocal();
    String two(int n) => n.toString().padLeft(2, '0');
    return '${l.year}-${two(l.month)}-${two(l.day)} ${two(l.hour)}:${two(l.minute)}';
  }

  Future<bool> _confirm(String title, String content) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(title),
        content: Text(content),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('取消'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            style: ElevatedButton.styleFrom(
              backgroundColor: AppColors.danger,
              foregroundColor: Colors.white,
            ),
            child: const Text('下线'),
          ),
        ],
      ),
    );
    return ok ?? false;
  }

  Future<void> _revoke(MySession session) async {
    final ok = await _confirm(
      '下线这个登录会话？',
      '${session.deviceLabel.isEmpty ? '未知设备' : session.deviceLabel}'
          '${session.ip.isEmpty ? '' : '（${session.ip}）'}'
          ' 将立即失效，需要重新登录。当前设备不受影响。',
    );
    if (!ok || !mounted) return;
    setState(() => _busy = true);
    try {
      final message = await widget.auth.api.revokeMySession(
        sessionId: session.id,
      );
      if (!mounted) return;
      showSettingsSnackBar(context, message);
      await _load();
    } on ApiException catch (e) {
      if (mounted) showSettingsSnackBar(context, e.message, isError: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _revokeOthers() async {
    final others = _sessions.where((e) => !e.current).length;
    if (others == 0) {
      showSettingsSnackBar(context, '没有其他登录会话，当前只有这台设备');
      return;
    }
    final ok = await _confirm(
      '下线其他全部设备？',
      '将下线其他 $others 个登录会话，只保留当前设备。'
          '共享电脑忘了退出、怀疑密码泄露时用这个；'
          '对方若已记住密码仍可重新登录，请同时改密码。',
    );
    if (!ok || !mounted) return;
    setState(() => _busy = true);
    try {
      final r = await widget.auth.api.revokeOtherSessions();
      if (!mounted) return;
      showSettingsSnackBar(context, r.message);
      await _load();
    } on ApiException catch (e) {
      if (mounted) showSettingsSnackBar(context, e.message, isError: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return SettingsSectionCard(
      title: '我的登录设备',
      subtitle: '只显示你自己的登录会话，管理员也看不到；不认识的会话可直接下线，不必改密码全踢。',
      children: [
        if (_loading)
          const Padding(
            padding: EdgeInsets.all(16),
            child: Center(child: CircularProgressIndicator()),
          )
        else if (_error != null)
          Row(
            children: [
              Expanded(
                child: Text(
                  _error!,
                  style: const TextStyle(color: AppColors.danger),
                ),
              ),
              TextButton(onPressed: _load, child: const Text('重试')),
            ],
          )
        else if (_sessions.isEmpty)
          const Text('暂无登录会话记录')
        else
          for (final session in _sessions)
            ListTile(
              contentPadding: EdgeInsets.zero,
              dense: true,
              leading: Icon(
                session.current
                    ? Icons.devices_outlined
                    : Icons.device_unknown_outlined,
                size: 20,
              ),
              title: Row(
                children: [
                  Flexible(
                    child: Text(
                      session.deviceLabel.isEmpty
                          ? '未知设备'
                          : session.deviceLabel,
                    ),
                  ),
                  if (session.current) ...[
                    const SizedBox(width: 6),
                    const StatusChip(kind: StatusKind.success, label: '当前设备'),
                  ],
                ],
              ),
              subtitle: Text(
                '${session.ip.isEmpty ? 'IP 未记录' : session.ip}'
                ' · 登录 ${_fmt(session.createdAt)}'
                ' · 最近活跃 ${_fmt(session.lastSeenAt)}'
                ' · 到期 ${_fmt(session.expiresAt)}',
              ),
              trailing: session.current
                  ? null
                  : OutlinedButton(
                      onPressed: _busy ? null : () => _revoke(session),
                      child: const Text('下线'),
                    ),
            ),
        const SizedBox(height: 8),
        Wrap(
          spacing: 8,
          children: [
            OutlinedButton.icon(
              onPressed: _busy || _loading ? null : _revokeOthers,
              icon: const Icon(Icons.logout_outlined, size: 16),
              label: const Text('下线其他全部设备'),
            ),
            OutlinedButton.icon(
              onPressed: _loading ? null : _load,
              icon: const Icon(Icons.refresh, size: 16),
              label: const Text('刷新'),
            ),
          ],
        ),
        const SettingsHint(
          '设备名由浏览器标识推导，IP 经代理时可能是出口地址，只能作辨认线索；'
          '下线只让该会话失效，怀疑密码泄露请同时修改密码并开启双重认证。',
        ),
      ],
    );
  }
}
