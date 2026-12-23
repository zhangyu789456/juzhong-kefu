/// 登录页：真实接服务端 login 动作。
///
/// 包含：账号密码登录（记住我 30 天 / 不记住 1 天）、验证码登录、
/// 注册、忘记密码、默认 admin 首次登录强制改密、微信/QQ 快捷登录。
///
/// 快捷登录（API.md §5.3）：Flutter 桌面端没有可被微信/QQ 回调的
/// 浏览器页面，且 redirect_uri 须为开放平台/互联平台上备案的网站
/// 地址、不能填自定义 scheme，因此“系统浏览器自动回调”走不通；
/// 本页用 API.md 明确给出的手动填码兜底：点图标后用系统浏览器打开
/// 授权页，用户扫码/授权后把回调地址栏里的 code 粘贴回本页，再调
/// quickLogin。未配置凭证或渠道关闭时图标置灰并明确提示，绝不伪造
/// 成功。state 每次随机生成，quickLogin 时原样带回（服务端不校验
/// state 本身，但 code 与 state 的对应关系由本页持有，不跨页混用）。
library;

import 'dart:async';
import 'dart:io';
import 'dart:math';

import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;

import '../api/api_client.dart';
import '../config/app_config.dart';
import '../models/models.dart';
import '../state/auth_state.dart';
import '../theme/app_theme.dart';
import 'settings/local_preferences.dart';

/// 登录页内的子模式。
enum _LoginMode { password, code, register, forgot }

class LoginPage extends StatefulWidget {
  const LoginPage({
    super.key,
    required this.config,
    required this.onLoggedIn,
    required this.onGoSetup,
    this.authState,
    this.httpClient,
    this.onOpenUrl,
  });

  final AppConfig config;
  final VoidCallback onLoggedIn;
  final VoidCallback onGoSetup;

  /// 可注入的 AuthState（测试用 MockClient 时传入；不传则本页按
  /// config.serverUrl 自建，token 经 SharedPreferences 持久化，
  /// 工作台侧用同一存储恢复会话）。
  final AuthState? authState;

  /// 自建 AuthState 时用的 http.Client（测试注入）。
  final http.Client? httpClient;

  /// 打开系统浏览器的实现（测试注入；默认 Linux 下 xdg-open）。
  /// 返回 true 表示已尝试打开。
  final Future<bool> Function(String url)? onOpenUrl;

  @override
  State<LoginPage> createState() => _LoginPageState();
}

class _LoginPageState extends State<LoginPage> {
  late final AuthState _auth;
  bool _ownsAuth = false;

  final _formKey = GlobalKey<FormState>();
  late final TextEditingController _accountController;
  late final TextEditingController _passwordController;
  late final TextEditingController _codeTargetController;
  late final TextEditingController _codeController;
  late final TextEditingController _regAccountController;
  late final TextEditingController _regNameController;
  late final TextEditingController _regPasswordController;
  late final TextEditingController _regConfirmController;
  late final TextEditingController _regCodeController;
  late final TextEditingController _forgotTargetController;
  late final TextEditingController _forgotCodeController;
  late final TextEditingController _forgotNewController;
  late final TextEditingController _forgotConfirmController;

  _LoginMode _mode = _LoginMode.password;
  AuthStatus? _status;
  String? _statusError;
  bool _statusLoading = true;

  bool _rememberMe = false;
  bool _autoLogin = true;
  bool _obscurePassword = true;
  bool _busy = false;
  String? _error;
  String? _info;

  /// 本机记住的账号（只存账号与显示名，不存密码）。
  List<RememberedAccount> _rememberedAccounts = [];

  /// 当前选中的记住账号（高亮用）。
  String? _selectedRemembered;

  late final FocusNode _passwordFocusNode;

  /// 验证码发送冷却（秒），0 表示可发送。
  int _codeCooldown = 0;
  Timer? _cooldownTimer;

  @override
  void initState() {
    super.initState();
    if (widget.authState != null) {
      _auth = widget.authState!;
    } else {
      _auth = AuthState.create(
        baseUrl: widget.config.serverUrl ?? '',
        httpClient: widget.httpClient,
      );
      _ownsAuth = true;
    }
    _accountController = TextEditingController(
      text: widget.config.lastUsername ?? '',
    );
    _passwordController = TextEditingController();
    _codeTargetController = TextEditingController(
      text: widget.config.lastUsername ?? '',
    );
    _codeController = TextEditingController();
    _regAccountController = TextEditingController();
    _regNameController = TextEditingController();
    _regPasswordController = TextEditingController();
    _regConfirmController = TextEditingController();
    _regCodeController = TextEditingController();
    _forgotTargetController = TextEditingController();
    _forgotCodeController = TextEditingController();
    _forgotNewController = TextEditingController();
    _forgotConfirmController = TextEditingController();
    _rememberMe = widget.config.rememberMe;
    _passwordFocusNode = FocusNode();
    _loadStatus();
    _loadLocalState();
  }

  /// 读本机记住的账号与会话下线提示（登录页每次打开时读一次）。
  Future<void> _loadLocalState() async {
    final accounts = await LocalPreferences.readRememberedAccounts();
    final autoLogin = await LocalPreferences.readAutoLogin();
    final sessionEnded = await LocalPreferences.takeSessionEndedNotice();
    if (!mounted) return;
    setState(() {
      _autoLogin = autoLogin;
      _rememberedAccounts = accounts;
      if (sessionEnded) {
        _info = '登录已过期，或账号已在其他设备登录，请重新登录';
      }
    });
  }

  /// 选中一个记住的账号：填入账号名、聚焦密码框（仍需输入密码）。
  void _selectRememberedAccount(RememberedAccount account) {
    setState(() {
      _selectedRemembered = account.username;
      _accountController.text = account.username;
      _codeTargetController.text = account.username;
      _passwordController.clear();
      _error = null;
    });
    _passwordFocusNode.requestFocus();
  }

  Future<void> _removeRememberedAccount(RememberedAccount account) async {
    await LocalPreferences.removeRememberedAccount(account.username);
    if (!mounted) return;
    setState(() {
      _rememberedAccounts = _rememberedAccounts
          .where((a) => a.username != account.username)
          .toList();
      if (_selectedRemembered == account.username) {
        _selectedRemembered = null;
      }
    });
  }

  @override
  void dispose() {
    _cooldownTimer?.cancel();
    _accountController.dispose();
    _passwordController.dispose();
    _codeTargetController.dispose();
    _codeController.dispose();
    _regAccountController.dispose();
    _regNameController.dispose();
    _regPasswordController.dispose();
    _regConfirmController.dispose();
    _regCodeController.dispose();
    _forgotTargetController.dispose();
    _forgotCodeController.dispose();
    _forgotNewController.dispose();
    _forgotConfirmController.dispose();
    _passwordFocusNode.dispose();
    if (_ownsAuth) _auth.dispose();
    super.dispose();
  }

  // ==================== 登录页状态 ====================

  Future<void> _loadStatus() async {
    setState(() {
      _statusLoading = true;
      _statusError = null;
    });
    try {
      final status = await _auth.authStatus();
      if (!mounted) return;
      setState(() {
        _status = status;
        _statusLoading = false;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _statusError = e.message;
        _statusLoading = false;
      });
    }
  }

  void _setMode(_LoginMode mode) {
    setState(() {
      _mode = mode;
      _error = null;
      _info = null;
    });
  }

  void _showError(String message) {
    setState(() => _error = message);
  }

  void _showInfo(String message) {
    setState(() {
      _info = message;
      _error = null;
    });
  }

  // ==================== 登录成功后处理 ====================

  /// 登录成功后的公共收尾：记住我时把账号记入本机多账号列表；
  /// 默认管理员首次登录（mustChangePassword）强制改密；
  /// 通过后进工作台。
  Future<void> _afterLoginSuccess({String? knownPassword}) async {
    if (_rememberMe) {
      final user = _auth.currentAccount;
      if (user != null) {
        await LocalPreferences.saveRememberedAccount(
          RememberedAccount(username: user.username, name: user.name),
        );
      }
    }
    final user = _auth.currentAccount;
    if (user != null && user.mustChangePassword) {
      final changed = await _showForceChangePasswordDialog(
        knownPassword: knownPassword,
      );
      if (changed != true) return;
    }
    widget.onLoggedIn();
  }

  /// 强制改密弹窗（不可点空白关闭；提供“退出登录”作逃生口）。
  /// 成功返回 true；退出登录返回 false；改密失败时留在弹窗内显示
  /// 服务端原样报错。
  Future<bool?> _showForceChangePasswordDialog({String? knownPassword}) {
    final currentController = TextEditingController(text: knownPassword ?? '');
    final newController = TextEditingController();
    final confirmController = TextEditingController();
    String? dialogError;
    bool submitting = false;
    final formKey = GlobalKey<FormState>();
    return showDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: const Text('首次登录，请修改初始密码'),
          content: Form(
            key: formKey,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text(
                  '您正在使用初始密码登录，为保障账号安全，请先设置新密码。',
                  style: TextStyle(
                    fontSize: 14,
                    color: AppColors.textSecondary,
                  ),
                ),
                const SizedBox(height: 16),
                TextFormField(
                  controller: currentController,
                  obscureText: true,
                  decoration: const InputDecoration(
                    labelText: '当前密码',
                    prefixIcon: Icon(Icons.lock_outline),
                  ),
                  validator: (v) => (v == null || v.isEmpty) ? '请输入当前密码' : null,
                ),
                const SizedBox(height: 12),
                TextFormField(
                  controller: newController,
                  obscureText: true,
                  decoration: const InputDecoration(
                    labelText: '新密码（至少 8 位）',
                    prefixIcon: Icon(Icons.lock_outline),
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
                  decoration: const InputDecoration(
                    labelText: '确认新密码',
                    prefixIcon: Icon(Icons.lock_outline),
                  ),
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
                  : () async {
                      await _auth.logout();
                      if (dialogContext.mounted) {
                        Navigator.of(dialogContext).pop(false);
                      }
                    },
              child: const Text('退出登录'),
            ),
            SizedBox(
              height: 48,
              child: ElevatedButton(
                onPressed: submitting
                    ? null
                    : () async {
                        if (!(formKey.currentState?.validate() ?? false)) {
                          return;
                        }
                        setDialogState(() => submitting = true);
                        try {
                          final ok = await _auth.api.changeAccountPassword(
                            currentPassword: currentController.text,
                            newPassword: newController.text,
                            confirmPassword: confirmController.text,
                          );
                          if (!ok) {
                            setDialogState(() {
                              dialogError = '修改密码失败，请重试';
                              submitting = false;
                            });
                            return;
                          }
                          if (dialogContext.mounted) {
                            Navigator.of(dialogContext).pop(true);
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
                    : const Text('修改并继续'),
              ),
            ),
          ],
        ),
      ),
    );
  }

  // ==================== 账号密码登录 ====================

  Future<void> _submitPasswordLogin() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    final account = _accountController.text.trim();
    final password = _passwordController.text;
    setState(() {
      _busy = true;
      _error = null;
      _info = null;
    });
    try {
      final result = await _auth.loginWithPassword(
        account: account,
        password: password,
        remember: _rememberMe,
      );
      if (result.needsTwoFactor) {
        final verified = await _showTwoFactorDialog(result.twoFactorChallenge);
        if (verified == null) return;
      } else if (!result.ok) {
        // 服务端业务失败（输错 5 次锁定 15 分钟、坐席满等）原样显示。
        _showError(result.message.isNotEmpty ? result.message : '登录失败，请重试');
        return;
      }
      await widget.config.saveRememberMe(_rememberMe);
      await LocalPreferences.saveAutoLogin(_autoLogin);
      await widget.config.saveLastUsername(account);
      await _afterLoginSuccess(knownPassword: password);
    } on ApiException catch (e) {
      _showError(e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  // ==================== 二步验证登录 ====================

  /// 登录第二步弹窗：输入验证器 6 位码或一次性恢复码。
  /// 输错且挑战仍有效时留在弹窗内重试（服务端回原挑战令牌）；
  /// 挑战过期/次数用尽显示服务端原话并关闭。取消返回 null。
  Future<LoginResult?> _showTwoFactorDialog(String challenge) {
    final codeController = TextEditingController();
    String? dialogError;
    bool submitting = false;
    String currentChallenge = challenge;
    return showDialog<LoginResult>(
      context: context,
      barrierDismissible: false,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: const Text('二步验证'),
          content: SizedBox(
            width: 360,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text(
                  '该账号已开启双重认证，请输入身份验证器 App 显示的 6 位验证码；验证器不在身边时可输入一次性恢复码。',
                  style: TextStyle(
                    fontSize: 14,
                    color: AppColors.textSecondary,
                  ),
                ),
                const SizedBox(height: 16),
                TextField(
                  controller: codeController,
                  autofocus: true,
                  decoration: const InputDecoration(
                    labelText: '验证码 / 恢复码',
                    prefixIcon: Icon(Icons.shield_outlined),
                  ),
                  onSubmitted: (_) {},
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
            SizedBox(
              height: 48,
              child: ElevatedButton(
                onPressed: submitting
                    ? null
                    : () async {
                        final code = codeController.text.trim();
                        if (code.isEmpty) {
                          setDialogState(() => dialogError = '请输入验证码');
                          return;
                        }
                        setDialogState(() => submitting = true);
                        try {
                          final result = await _auth.verifyTwoFactorLogin(
                            challengeToken: currentChallenge,
                            code: code,
                            remember: _rememberMe,
                          );
                          if (result.ok) {
                            if (dialogContext.mounted) {
                              Navigator.of(dialogContext).pop(result);
                            }
                            return;
                          }
                          if (result.needsTwoFactor &&
                              result.twoFactorChallenge.isNotEmpty) {
                            currentChallenge = result.twoFactorChallenge;
                            setDialogState(() {
                              dialogError = result.message.isNotEmpty
                                  ? result.message
                                  : '验证码不正确，请重新输入';
                              submitting = false;
                            });
                            return;
                          }
                          if (dialogContext.mounted) {
                            Navigator.of(dialogContext).pop();
                          }
                          _showError(
                            result.message.isNotEmpty
                                ? result.message
                                : '二步验证失败，请重新登录',
                          );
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
                    : const Text('验证并登录'),
              ),
            ),
          ],
        ),
      ),
    );
  }

  // ==================== 验证码 ====================

  void _startCooldown() {
    _cooldownTimer?.cancel();
    setState(() => _codeCooldown = 60);
    _cooldownTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (!mounted) {
        timer.cancel();
        return;
      }
      if (_codeCooldown <= 1) {
        timer.cancel();
        setState(() => _codeCooldown = 0);
      } else {
        setState(() => _codeCooldown--);
      }
    });
  }

  /// 发验证码。未配置通道时服务端返回 ok:false，文案原样显示，
  /// 不伪造“已发送”。
  Future<void> _sendCode(String target, String purpose) async {
    if (target.isEmpty) {
      _showError('请先填写手机号或邮箱');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final result = await _auth.api.sendVerificationCode(
        target: target,
        purpose: purpose,
      );
      if (!result.ok) {
        _showError(result.message.isNotEmpty ? result.message : '验证码发送失败');
        return;
      }
      _startCooldown();
      _showInfo(result.message.isNotEmpty ? result.message : '验证码已发送，请注意查收');
    } on ApiException catch (e) {
      _showError(e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  // ==================== 验证码登录 ====================

  Future<void> _submitCodeLogin() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    final target = _codeTargetController.text.trim();
    final code = _codeController.text.trim();
    setState(() {
      _busy = true;
      _error = null;
      _info = null;
    });
    try {
      final result = await _auth.loginWithCode(
        target: target,
        code: code,
        remember: _rememberMe,
      );
      if (result.needsTwoFactor) {
        final verified = await _showTwoFactorDialog(result.twoFactorChallenge);
        if (verified == null) return;
      } else if (!result.ok) {
        _showError(result.message.isNotEmpty ? result.message : '登录失败，请重试');
        return;
      }
      await widget.config.saveRememberMe(_rememberMe);
      await LocalPreferences.saveAutoLogin(_autoLogin);
      await widget.config.saveLastUsername(target);
      await _afterLoginSuccess();
    } on ApiException catch (e) {
      _showError(e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  // ==================== 注册 ====================

  bool get _codeChannelConfigured =>
      _status != null && (_status!.smsConfigured || _status!.emailConfigured);

  Future<void> _submitRegister() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    setState(() {
      _busy = true;
      _error = null;
      _info = null;
    });
    try {
      await _auth.api.register(
        account: _regAccountController.text.trim(),
        name: _regNameController.text.trim(),
        password: _regPasswordController.text,
        confirmPassword: _regConfirmController.text,
        code: _codeChannelConfigured ? _regCodeController.text.trim() : null,
      );
      // 注册成功：服务端失败时抛错，成功无固定返回。
      final account = _regAccountController.text.trim();
      _accountController.text = account;
      _setMode(_LoginMode.password);
      _showInfo('注册成功，请使用新账号登录');
    } on ApiException catch (e) {
      // 重复手机号/邮箱（“该手机号/邮箱已注册”）、姓名重复等原样显示。
      _showError(e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  // ==================== 忘记密码 ====================

  Future<void> _submitForgotPassword() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    setState(() {
      _busy = true;
      _error = null;
      _info = null;
    });
    try {
      final result = await _auth.api.resetPasswordWithCode(
        target: _forgotTargetController.text.trim(),
        code: _forgotCodeController.text.trim(),
        newPassword: _forgotNewController.text,
        confirmPassword: _forgotConfirmController.text,
      );
      if (!result.ok) {
        _showError(result.message.isNotEmpty ? result.message : '重置密码失败');
        return;
      }
      _accountController.text = _forgotTargetController.text.trim();
      _setMode(_LoginMode.password);
      _showInfo(result.message.isNotEmpty ? result.message : '密码已重置，请重新登录');
    } on ApiException catch (e) {
      _showError(e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  // ==================== 微信/QQ 快捷登录 ====================

  /// 生成随机 state（16 字节 hex），每次授权重新生成。
  String _newOAuthState() {
    final random = Random.secure();
    final bytes = List<int>.generate(16, (_) => random.nextInt(256));
    return bytes.map((b) => b.toRadixString(16).padLeft(2, '0')).join();
  }

  String? _wechatAuthUrl(String state) {
    final status = _status;
    if (status == null ||
        status.wechatAppId.isEmpty ||
        status.wechatRedirectUri.isEmpty) {
      return null;
    }
    final redirect = Uri.encodeComponent(status.wechatRedirectUri);
    return 'https://open.weixin.qq.com/connect/qrconnect'
        '?appid=${status.wechatAppId}'
        '&redirect_uri=$redirect'
        '&response_type=code&scope=snsapi_login&state=$state'
        '#wechat_redirect';
  }

  String? _qqAuthUrl(String state) {
    final status = _status;
    if (status == null ||
        status.qqAppId.isEmpty ||
        status.qqRedirectUri.isEmpty) {
      return null;
    }
    final redirect = Uri.encodeComponent(status.qqRedirectUri);
    return 'https://graph.qq.com/oauth2.0/authorize'
        '?response_type=code&client_id=${status.qqAppId}'
        '&redirect_uri=$redirect'
        '&state=$state&scope=get_user_info';
  }

  Future<bool> _openSystemBrowser(String url) async {
    try {
      if (widget.onOpenUrl != null) return widget.onOpenUrl!(url);
      if (Platform.isLinux) {
        final result = await Process.run('xdg-open', [url]);
        return result.exitCode == 0;
      }
      return false;
    } catch (_) {
      return false;
    }
  }

  /// 点快捷登录图标：渠道关闭时不显示（调用方控制）；未配置时明确
  /// 提示；已配置时用系统浏览器打开授权页 + 弹窗粘贴 code 完成登录。
  Future<void> _startQuickLogin(String provider) async {
    final status = _status;
    final configured = provider == 'wechat'
        ? (status?.wechatConfigured ?? false)
        : (status?.qqConfigured ?? false);
    if (!configured) {
      _showError('未配置，请先在后台配置');
      return;
    }
    final state = _newOAuthState();
    final url = provider == 'wechat'
        ? _wechatAuthUrl(state)
        : _qqAuthUrl(state);
    if (url == null) {
      _showError('未配置，请先在后台配置');
      return;
    }
    final opened = await _openSystemBrowser(url);
    if (!mounted) return;
    await _showQuickLoginCodeDialog(
      provider: provider,
      state: state,
      authUrl: url,
      browserOpened: opened,
    );
  }

  /// 授权后粘贴 code 的弹窗：说明桌面端无法直接接收浏览器回调
  /// （回调地址须为备案网站地址），请把回调地址栏中的 code 粘贴回来。
  Future<void> _showQuickLoginCodeDialog({
    required String provider,
    required String state,
    required String authUrl,
    required bool browserOpened,
  }) {
    final providerName = provider == 'wechat' ? '微信' : 'QQ';
    final codeController = TextEditingController();
    String? dialogError;
    bool submitting = false;
    final formKey = GlobalKey<FormState>();
    return showDialog<void>(
      context: context,
      barrierDismissible: false,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: Text('$providerName快捷登录'),
          content: Form(
            key: formKey,
            child: SizedBox(
              width: 420,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    browserOpened
                        ? '已在系统浏览器中打开$providerName授权页，请完成扫码/授权。'
                        : '未能自动打开系统浏览器，请手动复制下方地址到浏览器打开，完成扫码/授权。',
                    style: const TextStyle(
                      fontSize: 14,
                      color: AppColors.textSecondary,
                    ),
                  ),
                  const SizedBox(height: 8),
                  const Text(
                    '授权后浏览器会跳转到回调地址，地址栏形如 …?code=XXXX&state=YYYY。桌面端无法直接接收该回调（回调地址须为备案网站地址），请把 code 粘贴到下方完成登录。',
                    style: TextStyle(
                      fontSize: 13,
                      color: AppColors.textSecondary,
                    ),
                  ),
                  const SizedBox(height: 12),
                  SelectableText(
                    authUrl,
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.textHint,
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: codeController,
                    decoration: const InputDecoration(
                      labelText: '授权 code',
                      hintText: '粘贴回调地址中的 code 参数',
                      prefixIcon: Icon(Icons.vpn_key_outlined),
                    ),
                    validator: (v) =>
                        (v == null || v.trim().isEmpty) ? '请粘贴授权 code' : null,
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
                        if (!(formKey.currentState?.validate() ?? false)) {
                          return;
                        }
                        setDialogState(() => submitting = true);
                        try {
                          final result = await _auth.quickLogin(
                            provider: provider,
                            code: codeController.text.trim(),
                            state: state,
                            remember: _rememberMe,
                          );
                          if (!result.ok) {
                            setDialogState(() {
                              dialogError = result.message.isNotEmpty
                                  ? result.message
                                  : '快捷登录失败';
                              submitting = false;
                            });
                            return;
                          }
                          if (!dialogContext.mounted) return;
                          Navigator.of(dialogContext).pop();
                          await widget.config.saveRememberMe(_rememberMe);
                          await LocalPreferences.saveAutoLogin(_autoLogin);
                          final name = result.user?.username ?? '';
                          if (name.isNotEmpty) {
                            await widget.config.saveLastUsername(name);
                          }
                          await _afterLoginSuccess();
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
                    : const Text('完成登录'),
              ),
            ),
          ],
        ),
      ),
    );
  }

  // ==================== 界面 ====================

  @override
  @override
  Widget build(BuildContext context) {
    // 只输账号密码登录，服务器地址内置隐藏。
    return Scaffold(
      body: Container(
        decoration: const BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.topCenter,
            end: Alignment.bottomCenter,
            colors: [AppColors.primaryLightBg, AppColors.pageBg],
          ),
        ),
        child: Stack(
          children: [
            Center(
              child: SingleChildScrollView(
                padding: const EdgeInsets.symmetric(
                  horizontal: 24,
                  vertical: 16,
                ),
                child: Container(
                  width: 360,
                  padding: const EdgeInsets.fromLTRB(36, 36, 36, 28),
                  decoration: BoxDecoration(
                    color: AppColors.cardBg,
                    borderRadius: BorderRadius.circular(16),
                    border: Border.all(color: AppColors.border),
                    boxShadow: const [
                      BoxShadow(
                        color: Color(0x140F172A),
                        blurRadius: 24,
                        offset: Offset(0, 8),
                      ),
                    ],
                  ),
                  child: Form(
                    key: _formKey,
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        // 圆形头像（小聚）+ 在线绿点，QQ 式居中。
                        Center(
                          child: Stack(
                            children: [
                              Container(
                                width: 84,
                                height: 84,
                                decoration: BoxDecoration(
                                  shape: BoxShape.circle,
                                  border: Border.all(
                                    color: AppColors.border,
                                    width: 2,
                                  ),
                                ),
                                child: ClipOval(
                                  child: Image.asset(
                                    'assets/images/mascot-main.png',
                                    fit: BoxFit.cover,
                                  ),
                                ),
                              ),
                              Positioned(
                                right: 4,
                                bottom: 4,
                                child: Container(
                                  width: 16,
                                  height: 16,
                                  decoration: BoxDecoration(
                                    color: AppColors.success,
                                    shape: BoxShape.circle,
                                    border: Border.all(
                                      color: AppColors.cardBg,
                                      width: 2,
                                    ),
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 14),
                        Text(
                          _status?.brandName ?? '聚众客服',
                          textAlign: TextAlign.center,
                          style: const TextStyle(
                            fontSize: 20,
                            fontWeight: FontWeight.w600,
                            color: AppColors.textPrimary,
                          ),
                        ),
                        if (_rememberedAccounts.isNotEmpty &&
                            _mode == _LoginMode.password) ...[
                          const SizedBox(height: 16),
                          // 多账号记忆：圆形头像横排，点选切换（QQ 式），
                          // 长按移除；仍需输入密码。
                          Row(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              for (final account in _rememberedAccounts)
                                Padding(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 5,
                                  ),
                                  child: _RememberedAccountAvatar(
                                    account: account,
                                    selected:
                                        _selectedRemembered == account.username,
                                    onSelect: () =>
                                        _selectRememberedAccount(account),
                                    onRemove: () =>
                                        _removeRememberedAccount(account),
                                  ),
                                ),
                            ],
                          ),
                        ],
                        if (_statusLoading) ...[
                          const SizedBox(height: 16),
                          const Center(
                            child: SizedBox(
                              width: 20,
                              height: 20,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            ),
                          ),
                        ] else if (_statusError != null) ...[
                          const SizedBox(height: 14),
                          _MessageBanner(
                            message: '无法读取登录配置：$_statusError',
                            kind: _BannerKind.error,
                          ),
                          Center(
                            child: TextButton(
                              onPressed: _loadStatus,
                              child: const Text('重试'),
                            ),
                          ),
                        ] else if (_status?.defaultPasswordActive == true) ...[
                          const SizedBox(height: 14),
                          const _MessageBanner(
                            message: '默认管理员账号 admin 尚未修改初始密码，请登录后立即修改。',
                            kind: _BannerKind.warning,
                          ),
                        ],
                        const SizedBox(height: 22),
                        if (_error != null)
                          _MessageBanner(
                            message: _error!,
                            kind: _BannerKind.error,
                          ),
                        if (_info != null)
                          _MessageBanner(
                            message: _info!,
                            kind: _BannerKind.success,
                          ),
                        if (_error != null || _info != null)
                          const SizedBox(height: 12),
                        ..._buildModeForm(),
                        const SizedBox(height: 14),
                        _buildModeLinks(),
                        if (_mode == _LoginMode.password) ...[
                          const SizedBox(height: 18),
                          const Row(
                            children: [
                              Expanded(child: Divider()),
                              Padding(
                                padding: EdgeInsets.symmetric(horizontal: 12),
                                child: Text(
                                  '快捷登录',
                                  style: TextStyle(
                                    fontSize: 12,
                                    color: AppColors.textHint,
                                  ),
                                ),
                              ),
                              Expanded(child: Divider()),
                            ],
                          ),
                          const SizedBox(height: 12),
                          _buildQuickLoginRow(),
                        ],
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  List<Widget> _buildModeForm() {
    return switch (_mode) {
      _LoginMode.password => _passwordForm(),
      _LoginMode.code => _codeForm(),
      _LoginMode.register => _registerForm(),
      _LoginMode.forgot => _forgotForm(),
    };
  }

  List<Widget> _passwordForm() {
    return [
      TextFormField(
        controller: _accountController,
        decoration: InputDecoration(
          hintText: '手机号 / 邮箱 / 用户名',
          prefixIcon: const Icon(Icons.person_outline),
          // QQ 式账号下拉：从记住的账号里切换。
          suffixIcon: _rememberedAccounts.isEmpty
              ? null
              : PopupMenuButton<RememberedAccount>(
                  tooltip: '切换账号',
                  icon: const Icon(
                    Icons.keyboard_arrow_down,
                    color: AppColors.textHint,
                  ),
                  onSelected: _selectRememberedAccount,
                  itemBuilder: (context) => [
                    for (final account in _rememberedAccounts)
                      PopupMenuItem(
                        value: account,
                        child: Text(
                          account.name.isNotEmpty &&
                                  account.name != account.username
                              ? '${account.name}（${account.username}）'
                              : account.username,
                        ),
                      ),
                  ],
                ),
        ),
        validator: (v) => (v == null || v.trim().isEmpty) ? '请输入账号' : null,
      ),
      const SizedBox(height: 12),
      TextFormField(
        controller: _passwordController,
        focusNode: _passwordFocusNode,
        obscureText: _obscurePassword,
        decoration: InputDecoration(
          hintText: '请输入密码',
          prefixIcon: const Icon(Icons.lock_outline),
          suffixIcon: IconButton(
            icon: Icon(
              _obscurePassword
                  ? Icons.visibility_off_outlined
                  : Icons.visibility_outlined,
            ),
            onPressed: () =>
                setState(() => _obscurePassword = !_obscurePassword),
          ),
        ),
        validator: (v) => (v == null || v.isEmpty) ? '请输入密码' : null,
        onFieldSubmitted: (_) => _submitPasswordLogin(),
      ),
      const SizedBox(height: 8),
      Row(
        children: [
          // 窄窗/放大字号时两个勾选组自动换行，避免溢出（审计回归）。
          Expanded(
            child: Wrap(
              crossAxisAlignment: WrapCrossAlignment.center,
              spacing: 14,
              runSpacing: 4,
              children: [
                Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    SizedBox(
                      width: 24,
                      height: 24,
                      child: Checkbox(
                        value: _rememberMe,
                        onChanged: (v) =>
                            setState(() => _rememberMe = v ?? false),
                      ),
                    ),
                    const SizedBox(width: 4),
                    const Tooltip(
                      message: '勾选后登录有效期 30 天，不勾选为 1 天；不保存密码',
                      child: Text('记住登录', style: TextStyle(fontSize: 13)),
                    ),
                  ],
                ),
                Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    SizedBox(
                      width: 24,
                      height: 24,
                      child: Checkbox(
                        value: _autoLogin,
                        onChanged: (v) {
                          setState(() => _autoLogin = v ?? false);
                          LocalPreferences.saveAutoLogin(_autoLogin);
                        },
                      ),
                    ),
                    const SizedBox(width: 4),
                    const Text('自动登录', style: TextStyle(fontSize: 13)),
                  ],
                ),
              ],
            ),
          ),
          TextButton(
            onPressed: () => _setMode(_LoginMode.forgot),
            child: const Text('忘记密码？', style: TextStyle(fontSize: 13)),
          ),
        ],
      ),
      const SizedBox(height: 8),
      SizedBox(
        height: 48,
        child: ElevatedButton(
          onPressed: _busy ? null : _submitPasswordLogin,
          child: _busy
              ? const SizedBox(
                  width: 16,
                  height: 16,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : const Text('登录'),
        ),
      ),
    ];
  }

  List<Widget> _codeForm() {
    return [
      TextFormField(
        controller: _codeTargetController,
        decoration: const InputDecoration(
          labelText: '手机号 / 邮箱',
          hintText: '请输入手机号或邮箱',
          prefixIcon: Icon(Icons.phone_iphone_outlined),
        ),
        validator: (v) => (v == null || v.trim().isEmpty) ? '请输入手机号或邮箱' : null,
      ),
      const SizedBox(height: 12),
      Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: TextFormField(
              controller: _codeController,
              decoration: const InputDecoration(
                labelText: '验证码',
                hintText: '请输入验证码',
                prefixIcon: Icon(Icons.sms_outlined),
              ),
              validator: (v) =>
                  (v == null || v.trim().isEmpty) ? '请输入验证码' : null,
            ),
          ),
          const SizedBox(width: 8),
          SizedBox(
            height: 48,
            child: OutlinedButton(
              onPressed: (_busy || _codeCooldown > 0)
                  ? null
                  : () => _sendCode(_codeTargetController.text.trim(), 'login'),
              child: Text(
                _codeCooldown > 0 ? '${_codeCooldown}s 后重发' : '发送验证码',
              ),
            ),
          ),
        ],
      ),
      const SizedBox(height: 8),
      Row(
        children: [
          Checkbox(
            value: _rememberMe,
            onChanged: (v) => setState(() => _rememberMe = v ?? false),
          ),
          const Text('记住登录', style: TextStyle(fontSize: 13)),
        ],
      ),
      const SizedBox(height: 8),
      SizedBox(
        height: 48,
        child: ElevatedButton(
          onPressed: _busy ? null : _submitCodeLogin,
          child: _busy
              ? const SizedBox(
                  width: 16,
                  height: 16,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : const Text('验证码登录'),
        ),
      ),
    ];
  }

  List<Widget> _registerForm() {
    return [
      TextFormField(
        controller: _regAccountController,
        decoration: const InputDecoration(
          labelText: '手机号 / 邮箱',
          hintText: '注册账号须为手机号或邮箱',
          prefixIcon: Icon(Icons.person_outline),
        ),
        validator: (v) {
          if (v == null || v.trim().isEmpty) return '请输入手机号或邮箱';
          final t = v.trim();
          final isPhone = RegExp(r'^1[3-9]\d{9}$').hasMatch(t);
          final isEmail = RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(t);
          if (!isPhone && !isEmail) return '请输入正确的手机号或邮箱';
          return null;
        },
      ),
      const SizedBox(height: 12),
      TextFormField(
        controller: _regNameController,
        decoration: const InputDecoration(
          labelText: '姓名',
          hintText: '显示姓名（坐席姓名）',
          prefixIcon: Icon(Icons.badge_outlined),
        ),
        validator: (v) => (v == null || v.trim().isEmpty) ? '请输入姓名' : null,
      ),
      const SizedBox(height: 12),
      TextFormField(
        controller: _regPasswordController,
        obscureText: true,
        decoration: const InputDecoration(
          labelText: '密码（至少 8 位）',
          prefixIcon: Icon(Icons.lock_outline),
        ),
        validator: (v) {
          if (v == null || v.isEmpty) return '请输入密码';
          if (v.length < 8) return '密码至少 8 位';
          return null;
        },
      ),
      const SizedBox(height: 12),
      TextFormField(
        controller: _regConfirmController,
        obscureText: true,
        decoration: const InputDecoration(
          labelText: '确认密码',
          prefixIcon: Icon(Icons.lock_outline),
        ),
        validator: (v) =>
            v != _regPasswordController.text ? '两次输入的密码不一致' : null,
      ),
      const SizedBox(height: 12),
      if (_codeChannelConfigured)
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: TextFormField(
                controller: _regCodeController,
                decoration: const InputDecoration(
                  labelText: '验证码',
                  hintText: '请输入验证码',
                  prefixIcon: Icon(Icons.sms_outlined),
                ),
                validator: (v) =>
                    (v == null || v.trim().isEmpty) ? '请输入验证码' : null,
              ),
            ),
            const SizedBox(width: 8),
            SizedBox(
              height: 48,
              child: OutlinedButton(
                onPressed: (_busy || _codeCooldown > 0)
                    ? null
                    : () => _sendCode(
                        _regAccountController.text.trim(),
                        'register',
                      ),
                child: Text(
                  _codeCooldown > 0 ? '${_codeCooldown}s 后重发' : '发送验证码',
                ),
              ),
            ),
          ],
        )
      else
        const Text(
          '验证码通道未配置，注册仅需设置密码（管理员可在设置中配置短信/邮箱验证码服务）。',
          style: TextStyle(fontSize: 12, color: AppColors.textHint),
        ),
      const SizedBox(height: 16),
      SizedBox(
        height: 48,
        child: ElevatedButton(
          onPressed: _busy ? null : _submitRegister,
          child: _busy
              ? const SizedBox(
                  width: 16,
                  height: 16,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : const Text('注册'),
        ),
      ),
    ];
  }

  List<Widget> _forgotForm() {
    return [
      TextFormField(
        controller: _forgotTargetController,
        decoration: const InputDecoration(
          labelText: '手机号 / 邮箱',
          hintText: '请输入注册时绑定的手机号或邮箱',
          prefixIcon: Icon(Icons.phone_iphone_outlined),
        ),
        validator: (v) => (v == null || v.trim().isEmpty) ? '请输入手机号或邮箱' : null,
      ),
      const SizedBox(height: 12),
      Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: TextFormField(
              controller: _forgotCodeController,
              decoration: const InputDecoration(
                labelText: '验证码',
                hintText: '请输入验证码',
                prefixIcon: Icon(Icons.sms_outlined),
              ),
              validator: (v) =>
                  (v == null || v.trim().isEmpty) ? '请输入验证码' : null,
            ),
          ),
          const SizedBox(width: 8),
          SizedBox(
            height: 48,
            child: OutlinedButton(
              onPressed: (_busy || _codeCooldown > 0)
                  ? null
                  : () =>
                        _sendCode(_forgotTargetController.text.trim(), 'reset'),
              child: Text(
                _codeCooldown > 0 ? '${_codeCooldown}s 后重发' : '发送验证码',
              ),
            ),
          ),
        ],
      ),
      const SizedBox(height: 12),
      TextFormField(
        controller: _forgotNewController,
        obscureText: true,
        decoration: const InputDecoration(
          labelText: '新密码（至少 8 位）',
          prefixIcon: Icon(Icons.lock_outline),
        ),
        validator: (v) {
          if (v == null || v.isEmpty) return '请输入新密码';
          if (v.length < 8) return '新密码至少 8 位';
          return null;
        },
      ),
      const SizedBox(height: 12),
      TextFormField(
        controller: _forgotConfirmController,
        obscureText: true,
        decoration: const InputDecoration(
          labelText: '确认新密码',
          prefixIcon: Icon(Icons.lock_outline),
        ),
        validator: (v) => v != _forgotNewController.text ? '两次输入的新密码不一致' : null,
      ),
      const SizedBox(height: 16),
      SizedBox(
        height: 48,
        child: ElevatedButton(
          onPressed: _busy ? null : _submitForgotPassword,
          child: _busy
              ? const SizedBox(
                  width: 16,
                  height: 16,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : const Text('重置密码'),
        ),
      ),
    ];
  }

  Widget _buildModeLinks() {
    // QQ 式底行：左下注册账号，右下其他登录方式。
    TextButton link(String label, _LoginMode mode) => TextButton(
      onPressed: () => _setMode(mode),
      child: Text(label, style: const TextStyle(fontSize: 13)),
    );
    return switch (_mode) {
      _LoginMode.password => Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          link('注册账号', _LoginMode.register),
          link('验证码登录', _LoginMode.code),
        ],
      ),
      _LoginMode.code => Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          link('注册账号', _LoginMode.register),
          link('账号密码登录', _LoginMode.password),
        ],
      ),
      _LoginMode.register => Center(
        child: link('已有账号？去登录', _LoginMode.password),
      ),
      _LoginMode.forgot => Center(child: link('返回登录', _LoginMode.password)),
    };
  }

  Widget _buildQuickLoginRow() {
    final status = _status;
    if (_statusLoading) {
      return const SizedBox(
        height: 48,
        child: Center(
          child: SizedBox(
            width: 20,
            height: 20,
            child: CircularProgressIndicator(strokeWidth: 2),
          ),
        ),
      );
    }
    if (status == null) {
      return const Text(
        '快捷登录配置读取失败，请重试。',
        textAlign: TextAlign.center,
        style: TextStyle(fontSize: 12, color: AppColors.textHint),
      );
    }
    final buttons = <Widget>[];
    if (status.quickLoginWechatEnabled) {
      buttons.add(
        _QuickLoginButton(
          asset: 'assets/images/wechat-logo.png',
          label: '微信',
          enabled: status.wechatConfigured,
          disabledHint: '未配置，请先在后台配置',
          onPressed: () => _startQuickLogin('wechat'),
          onDisabledTap: () => _showError('未配置，请先在后台配置'),
        ),
      );
    }
    if (status.quickLoginQqEnabled) {
      if (buttons.isNotEmpty) buttons.add(const SizedBox(width: 24));
      buttons.add(
        _QuickLoginButton(
          asset: 'assets/images/qq-logo.png',
          label: 'QQ',
          enabled: status.qqConfigured,
          disabledHint: '未配置，请先在后台配置',
          onPressed: () => _startQuickLogin('qq'),
          onDisabledTap: () => _showError('未配置，请先在后台配置'),
        ),
      );
    }
    if (buttons.isEmpty) {
      return const Text(
        '快捷登录已在后台关闭。',
        textAlign: TextAlign.center,
        style: TextStyle(fontSize: 12, color: AppColors.textHint),
      );
    }
    return Row(mainAxisAlignment: MainAxisAlignment.center, children: buttons);
  }
}

enum _BannerKind { error, success, warning }

/// 登录页内的消息横幅（错误红底 / 成功绿底 / 警告黄底）。
class _MessageBanner extends StatelessWidget {
  const _MessageBanner({required this.message, required this.kind});

  final String message;
  final _BannerKind kind;

  @override
  Widget build(BuildContext context) {
    final (bg, fg) = switch (kind) {
      _BannerKind.error => (AppColors.dangerBg, AppColors.danger),
      _BannerKind.success => (AppColors.successBg, AppColors.success),
      _BannerKind.warning => (AppColors.warningBg, AppColors.warningText),
    };
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(8),
      ),
      child: Text(message, style: TextStyle(fontSize: 13, color: fg)),
    );
  }
}

/// 记住的账号头像（QQ 式圆形头像横排）：点选填入账号并聚焦密码框，
/// 长按从本机忘记该账号（不删服务端账号）。
class _RememberedAccountAvatar extends StatelessWidget {
  const _RememberedAccountAvatar({
    required this.account,
    required this.selected,
    required this.onSelect,
    required this.onRemove,
  });

  final RememberedAccount account;
  final bool selected;
  final VoidCallback onSelect;
  final VoidCallback onRemove;

  @override
  Widget build(BuildContext context) {
    final initial = account.name.isNotEmpty
        ? account.name[0]
        : account.username[0];
    return Tooltip(
      message: '${account.username}（长按移除）',
      child: InkWell(
        onTap: onSelect,
        onLongPress: onRemove,
        borderRadius: BorderRadius.circular(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                border: Border.all(
                  color: selected ? AppColors.primary : AppColors.border,
                  width: selected ? 2 : 1,
                ),
              ),
              child: CircleAvatar(
                radius: 20,
                backgroundColor: AppColors.primaryLightBg,
                child: Text(
                  initial,
                  style: const TextStyle(
                    fontSize: 15,
                    color: AppColors.primary,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ),
            const SizedBox(height: 4),
            SizedBox(
              width: 52,
              child: Text(
                account.name.isNotEmpty ? account.name : account.username,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: 11,
                  color: selected ? AppColors.primary : AppColors.textSecondary,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _QuickLoginButton extends StatelessWidget {
  const _QuickLoginButton({
    required this.asset,
    required this.label,
    required this.enabled,
    required this.disabledHint,
    required this.onPressed,
    required this.onDisabledTap,
  });

  final String asset;
  final String label;
  final bool enabled;
  final String disabledHint;
  final VoidCallback onPressed;
  final VoidCallback onDisabledTap;

  @override
  Widget build(BuildContext context) {
    final button = Opacity(
      opacity: enabled ? 1 : 0.4,
      child: Container(
        width: 48,
        height: 48,
        decoration: BoxDecoration(
          color: AppColors.cardBg,
          shape: BoxShape.circle,
          border: Border.all(color: AppColors.border),
        ),
        padding: const EdgeInsets.all(8),
        child: Image.asset(asset),
      ),
    );
    return Tooltip(
      message: enabled ? label : disabledHint,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          InkWell(
            onTap: enabled ? onPressed : onDisabledTap,
            borderRadius: BorderRadius.circular(24),
            child: button,
          ),
          const SizedBox(height: 4),
          Text(
            label,
            style: const TextStyle(
              fontSize: 12,
              color: AppColors.textSecondary,
            ),
          ),
          if (!enabled)
            const Text(
              '未配置',
              style: TextStyle(fontSize: 11, color: AppColors.textHint),
            ),
        ],
      ),
    );
  }
}
