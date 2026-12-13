/// 设置分组：支付配置（仅管理员）。
///
/// 走 getPayConfig / savePayConfig（不是 saveSettings）。
/// 商户号只回打码值、密钥永不返回明文；密钥留空保留旧值；
/// provider=none 时清除配置；未配置渠道时资金操作明确不可用，
/// 绝不伪造资金流动。
library;

import 'package:flutter/material.dart';

import '../../api/api_client.dart';
import '../../models/models.dart';
import '../../state/auth_state.dart';
import '../../theme/app_theme.dart';
import 'settings_widgets.dart';

class PaySettingsPanel extends StatefulWidget {
  const PaySettingsPanel({
    super.key,
    required this.auth,
    required this.onNeedLogin,
  });

  final AuthState auth;
  final VoidCallback onNeedLogin;

  @override
  State<PaySettingsPanel> createState() => _PaySettingsPanelState();
}

class _PaySettingsPanelState extends State<PaySettingsPanel> {
  PayConfig? _config;
  String? _loadError;
  bool _loading = true;
  bool _saving = false;

  late final TextEditingController _merchantController;
  late final TextEditingController _apiKeyController;
  String _provider = 'none';

  @override
  void initState() {
    super.initState();
    _merchantController = TextEditingController();
    _apiKeyController = TextEditingController();
    _reload();
  }

  @override
  void dispose() {
    _merchantController.dispose();
    _apiKeyController.dispose();
    super.dispose();
  }

  Future<void> _reload() async {
    setState(() {
      _loading = true;
      _loadError = null;
    });
    try {
      final config = await widget.auth.api.getPayConfig();
      if (!mounted) return;
      setState(() {
        _config = config;
        _provider = config.provider;
        _merchantController.text = config.merchantIdMasked;
        _apiKeyController.text = '';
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

  Future<void> _save() async {
    setState(() => _saving = true);
    try {
      final config = await widget.auth.api.savePayConfig(
        provider: _provider,
        merchantId: _merchantController.text.trim().isEmpty
            ? null
            : _merchantController.text.trim(),
        apiKey: _apiKeyController.text.isEmpty
            ? null
            : _apiKeyController.text,
      );
      if (!mounted) return;
      setState(() {
        _config = config;
        _provider = config.provider;
        _merchantController.text = config.merchantIdMasked;
        _apiKeyController.text = '';
      });
      showSettingsSnackBar(context, '支付配置已保存');
    } on ApiException catch (e) {
      if (!mounted) return;
      if (widget.auth.handleAuthError(e)) {
        widget.onNeedLogin();
        return;
      }
      showSettingsSnackBar(context, e.message, isError: true);
    } finally {
      if (mounted) setState(() => _saving = false);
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
            OutlinedButton(onPressed: _reload, child: const Text('重试')),
          ],
        ),
      );
    }
    final config = _config!;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SettingsSectionCard(
          title: '支付渠道',
          subtitle: '用于聊天转账/红包与售后打款。未配置时相关入口置灰、绝不伪造资金流动。',
          children: [
            Row(
              children: [
                StatusChip(
                  kind: config.configured
                      ? StatusKind.success
                      : StatusKind.draft,
                  label: config.configured ? '已配置' : '未配置',
                ),
                if (config.hasApiKey) ...[
                  const SizedBox(width: 8),
                  const StatusChip(kind: StatusKind.draft, label: '密钥已保存'),
                ],
              ],
            ),
            const SizedBox(height: 16),
            DropdownButtonFormField<String>(
              value: ['none', 'wechat', 'alipay'].contains(_provider)
                  ? _provider
                  : 'none',
              decoration: const InputDecoration(
                labelText: '支付渠道',
                prefixIcon: Icon(Icons.payments_outlined),
              ),
              items: const [
                DropdownMenuItem(value: 'none', child: Text('不配置')),
                DropdownMenuItem(value: 'wechat', child: Text('微信支付')),
                DropdownMenuItem(value: 'alipay', child: Text('支付宝')),
              ],
              onChanged: (v) => setState(() => _provider = v ?? 'none'),
            ),
            const SizedBox(height: 12),
            TextFormField(
              controller: _merchantController,
              enabled: _provider != 'none',
              decoration: InputDecoration(
                labelText: '商户号',
                hintText: _provider == 'wechat'
                    ? '微信商户号 mchid'
                    : _provider == 'alipay'
                        ? '支付宝 AppID'
                        : '请先选择支付渠道',
              ),
            ),
            const SizedBox(height: 12),
            TextFormField(
              controller: _apiKeyController,
              enabled: _provider != 'none',
              obscureText: true,
              maxLines: _provider == 'wechat' ? 4 : 1,
              decoration: InputDecoration(
                labelText: '密钥',
                hintText: config.hasApiKey
                    ? '已保存，留空保留原值'
                    : _provider == 'wechat'
                        ? 'JSON：{"appId": "...", "serialNo": "...", "privateKey": "..."}'
                        : '支付宝应用私钥',
              ),
            ),
            if (_provider == 'wechat')
              const Padding(
                padding: EdgeInsets.only(top: 8),
                child: SettingsHint(
                  '微信 apiKey 为 JSON（appId / serialNo / privateKey）；切换渠道须重填密钥。',
                ),
              ),
            const SizedBox(height: 16),
            Align(
              alignment: Alignment.centerRight,
              child: SizedBox(
                height: 48,
                child: ElevatedButton(
                  onPressed: _saving ? null : _save,
                  child: _saving
                      ? const SizedBox(
                          width: 16,
                          height: 16,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Text('保存支付配置'),
                ),
              ),
            ),
          ],
        ),
      ],
    );
  }
}
