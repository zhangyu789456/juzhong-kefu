/// 设置分组：快捷登录（仅管理员）。
///
/// 编辑 settings 草稿里的 wechatAppId / wechatAppSecret /
/// wechatRedirectUri / qqAppId / qqAppKey / qqRedirectUri；
/// 渠道开关用 setQuickLoginEnabled 即时生效（同时同步草稿）；
/// 微信登录测试用 wechatLoginExchange（只换用户信息，不建会话）。
///
/// 秘密字段：回读只给 has* 标记、不给明文；输入框留空表示保留原值，
/// 填了新值才在保存时提交（见 settings_page.dart 的保存逻辑）。
/// redirect_uri 须为开放平台/互联平台上备案的网站地址。
library;

import 'package:flutter/material.dart';

import '../../api/api_client.dart';
import '../../models/json_helpers.dart';
import '../../state/auth_state.dart';
import 'settings_widgets.dart';

class QuickLoginSettingsPanel extends StatefulWidget {
  const QuickLoginSettingsPanel({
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
  State<QuickLoginSettingsPanel> createState() =>
      _QuickLoginSettingsPanelState();
}

class _QuickLoginSettingsPanelState extends State<QuickLoginSettingsPanel> {
  late final TextEditingController _wechatAppIdController;
  late final TextEditingController _wechatSecretController;
  late final TextEditingController _wechatRedirectController;
  late final TextEditingController _qqAppIdController;
  late final TextEditingController _qqKeyController;
  late final TextEditingController _qqRedirectController;
  late final TextEditingController _exchangeCodeController;

  bool _wechatEnabled = true;
  bool _qqEnabled = true;
  bool _toggling = false;

  @override
  void initState() {
    super.initState();
    final d = widget.draft;
    _wechatAppIdController = TextEditingController(
      text: asString(d['wechatAppId']),
    );
    _wechatSecretController = TextEditingController();
    _wechatRedirectController = TextEditingController(
      text: asString(d['wechatRedirectUri']),
    );
    _qqAppIdController = TextEditingController(text: asString(d['qqAppId']));
    _qqKeyController = TextEditingController();
    _qqRedirectController = TextEditingController(
      text: asString(d['qqRedirectUri']),
    );
    _exchangeCodeController = TextEditingController();
    _wechatEnabled = asBool(d['quickLoginWechatEnabled'], true);
    _qqEnabled = asBool(d['quickLoginQqEnabled'], true);
  }

  @override
  void dispose() {
    _wechatAppIdController.dispose();
    _wechatSecretController.dispose();
    _wechatRedirectController.dispose();
    _qqAppIdController.dispose();
    _qqKeyController.dispose();
    _qqRedirectController.dispose();
    _exchangeCodeController.dispose();
    super.dispose();
  }

  void _set(String key, dynamic value) {
    widget.draft[key] = value;
    widget.onChanged();
  }

  /// 渠道开关即时生效（setQuickLoginEnabled），同时同步草稿，
  /// 避免随后整包保存把开关值覆盖回旧值。
  Future<void> _toggleChannel(String provider, bool enabled) async {
    setState(() => _toggling = true);
    try {
      final result = await widget.auth.api.setQuickLoginEnabled(
        provider: provider,
        enabled: enabled,
      );
      if (!mounted) return;
      if (!result.ok) {
        showSettingsSnackBar(
          context,
          result.message.isNotEmpty ? result.message : '切换失败',
          isError: true,
        );
        return;
      }
      setState(() {
        if (provider == 'wechat') {
          _wechatEnabled = result.enabled;
          _set('quickLoginWechatEnabled', result.enabled);
        } else {
          _qqEnabled = result.enabled;
          _set('quickLoginQqEnabled', result.enabled);
        }
      });
      showSettingsSnackBar(
        context,
        result.message.isNotEmpty ? result.message : '已切换',
      );
    } on ApiException catch (e) {
      if (!mounted) return;
      if (widget.auth.handleAuthError(e)) {
        widget.onNeedLogin();
        return;
      }
      showSettingsSnackBar(context, e.message, isError: true);
    } finally {
      if (mounted) setState(() => _toggling = false);
    }
  }

  /// 微信登录测试：只换用户信息，不建立登录会话。
  Future<void> _testWechatExchange() async {
    final code = _exchangeCodeController.text.trim();
    if (code.isEmpty) {
      showSettingsSnackBar(context, '请先填写授权 code', isError: true);
      return;
    }
    try {
      final result = await widget.auth.api.wechatLoginExchange(code: code);
      if (!mounted) return;
      final detail = result.ok
          ? '换取成功：${result.nickname}（openid：${result.openid}）'
          : (result.error.isNotEmpty ? result.error : '换取失败，未配置或 code 无效');
      await showDialog<void>(
        context: context,
        builder: (context) => AlertDialog(
          title: const Text('微信登录测试'),
          content: Text(detail),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(context).pop(),
              child: const Text('关闭'),
            ),
          ],
        ),
      );
    } on ApiException catch (e) {
      if (!mounted) return;
      if (widget.auth.handleAuthError(e)) {
        widget.onNeedLogin();
        return;
      }
      showSettingsSnackBar(context, e.message, isError: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final d = widget.draft;
    final hasWechatSecret = asBool(d['hasWechatSecret']);
    final hasQqKey = asBool(d['hasQqAppKey']);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SettingsSectionCard(
          title: '微信快捷登录',
          subtitle: '微信开放平台网站应用的配置；密钥只存服务端，回读不显示明文。',
          children: [
            SettingsSwitchRow(
              label: '开启微信快捷登录',
              subtitle: '关闭后登录页不显示微信图标，服务端也拒绝登录',
              value: _wechatEnabled,
              onChanged: _toggling
                  ? null
                  : (v) => _toggleChannel('wechat', v),
            ),
            const SizedBox(height: 12),
            TextFormField(
              controller: _wechatAppIdController,
              decoration: const InputDecoration(labelText: '微信 AppID'),
              onChanged: (v) => _set('wechatAppId', v),
            ),
            const SizedBox(height: 12),
            TextFormField(
              controller: _wechatSecretController,
              obscureText: true,
              decoration: InputDecoration(
                labelText: '微信 AppSecret',
                hintText: hasWechatSecret ? '已配置，留空保留原值' : '未配置',
              ),
              onChanged: (v) => _set('wechatAppSecret', v),
            ),
            const SizedBox(height: 12),
            TextFormField(
              controller: _wechatRedirectController,
              decoration: const InputDecoration(
                labelText: '微信回调地址 redirect_uri',
                hintText: '须为开放平台上备案的网站地址',
              ),
              onChanged: (v) => _set('wechatRedirectUri', v),
            ),
          ],
        ),
        const SizedBox(height: 16),
        SettingsSectionCard(
          title: 'QQ 快捷登录',
          subtitle: 'QQ 互联网站应用的配置；密钥只存服务端，回读不显示明文。',
          children: [
            SettingsSwitchRow(
              label: '开启 QQ 快捷登录',
              subtitle: '关闭后登录页不显示 QQ 图标，服务端也拒绝登录',
              value: _qqEnabled,
              onChanged: _toggling ? null : (v) => _toggleChannel('qq', v),
            ),
            const SizedBox(height: 12),
            TextFormField(
              controller: _qqAppIdController,
              decoration: const InputDecoration(labelText: 'QQ AppID'),
              onChanged: (v) => _set('qqAppId', v),
            ),
            const SizedBox(height: 12),
            TextFormField(
              controller: _qqKeyController,
              obscureText: true,
              decoration: InputDecoration(
                labelText: 'QQ AppKey',
                hintText: hasQqKey ? '已配置，留空保留原值' : '未配置',
              ),
              onChanged: (v) => _set('qqAppKey', v),
            ),
            const SizedBox(height: 12),
            TextFormField(
              controller: _qqRedirectController,
              decoration: const InputDecoration(
                labelText: 'QQ 回调地址 redirect_uri',
                hintText: '须为 QQ 互联上备案的网站地址',
              ),
              onChanged: (v) => _set('qqRedirectUri', v),
            ),
          ],
        ),
        const SizedBox(height: 16),
        SettingsSectionCard(
          title: '微信登录测试',
          subtitle: '用授权 code 向微信开放平台换取用户信息，只做测试、不建立登录会话。未配置或渠道关闭时会明确报错。',
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: TextFormField(
                    controller: _exchangeCodeController,
                    decoration: const InputDecoration(
                      labelText: '授权 code',
                      hintText: '扫码授权后回调地址中的 code',
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                SizedBox(
                  height: 48,
                  child: ElevatedButton(
                    onPressed: _testWechatExchange,
                    child: const Text('测试换取'),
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
