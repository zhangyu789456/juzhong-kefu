/// 服务器设置页。
///
/// 首次启动（未配置服务器地址）时出现；已配置时也可从登录页进入
/// 修改。输入地址后点“检测连接”调 GET /health：成功显示服务端
/// 版本与 AI 配置状态，失败显示中文原因（服务端未返回 JSON、
/// ok 不为 true 等一律按失败处理，不伪造成功）。只有对当前地址
/// 检测通过后，“保存并继续”才可用；保存后进登录页。
///
/// 注意：更换服务器地址会使旧服务器的会话失效，改地址后须重新
/// 登录（设置页里改地址时同样处理，见 settings/group_account.dart）。
library;

import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;

import '../api/api_client.dart';
import '../api/token_storage.dart';
import '../config/app_config.dart';
import '../theme/app_theme.dart';

class ServerSetupPage extends StatefulWidget {
  const ServerSetupPage({
    super.key,
    required this.config,
    required this.onSaved,
    this.httpClient,
  });

  final AppConfig config;
  final VoidCallback onSaved;

  /// 测试注入的 http.Client（不传则新建真实 Client）。
  final http.Client? httpClient;

  @override
  State<ServerSetupPage> createState() => _ServerSetupPageState();
}

class _ServerSetupPageState extends State<ServerSetupPage> {
  final _formKey = GlobalKey<FormState>();
  late final TextEditingController _urlController;
  String? _healthMessage;
  StatusKind? _healthKind;
  bool _checking = false;

  /// 最近一次检测通过的地址；只有与当前输入一致时才允许保存。
  String? _healthOkUrl;

  @override
  void initState() {
    super.initState();
    _urlController = TextEditingController(
      text: widget.config.serverUrl ?? '',
    );
  }

  @override
  void dispose() {
    _urlController.dispose();
    super.dispose();
  }

  String? _validateUrl(String? value) {
    final v = value?.trim() ?? '';
    if (v.isEmpty) return '请输入服务器地址';
    final uri = Uri.tryParse(v);
    if (uri == null || !uri.hasScheme || !uri.hasAuthority) {
      return '地址格式不正确，例如 https://kefu.example.com';
    }
    if (uri.scheme != 'https' && uri.scheme != 'http') {
      return '只支持 http / https 地址';
    }
    return null;
  }

  void _onUrlChanged(String value) {
    // 地址改动后，之前的检测结果失效，须重新检测。
    if (_healthOkUrl != null && _healthOkUrl != value.trim()) {
      setState(() {
        _healthOkUrl = null;
        _healthMessage = null;
        _healthKind = null;
      });
    }
  }

  Future<void> _checkHealth() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    final url = _urlController.text.trim();
    setState(() {
      _checking = true;
      _healthMessage = null;
      _healthKind = null;
    });
    try {
      final client = ApiClient(
        baseUrl: url,
        tokenStorage: InMemoryTokenStorage(),
        httpClient: widget.httpClient,
      );
      final info = await client.checkHealth();
      // 只有本页自己新建的 Client 才由本页关闭；外部注入的
      // （如测试用 MockClient）不关闭，避免影响复用。
      if (widget.httpClient == null) client.close();
      if (!mounted) return;
      setState(() {
        _healthKind = StatusKind.success;
        _healthOkUrl = url;
        _healthMessage =
            '连接成功：服务端版本 ${info.version}，'
            'AI ${info.llm ? '已配置' : '未配置（将使用知识库匹配）'}';
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _healthKind = StatusKind.failed;
        _healthOkUrl = null;
        _healthMessage = e.message;
      });
    } finally {
      if (mounted) setState(() => _checking = false);
    }
  }

  Future<void> _save() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    final url = _urlController.text.trim();
    if (_healthOkUrl != url) {
      setState(() {
        _healthKind = StatusKind.failed;
        _healthMessage = '请先点“检测连接”，检测通过后再保存';
      });
      return;
    }
    await widget.config.saveServerUrl(url);
    widget.onSaved();
  }

  @override
  Widget build(BuildContext context) {
    final currentUrl = widget.config.serverUrl;
    final canSave = _healthOkUrl != null &&
        _healthOkUrl == _urlController.text.trim();
    return Scaffold(
      body: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: Card(
            child: Container(
              width: 480,
              padding: const EdgeInsets.all(32),
              child: Form(
                key: _formKey,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Text(
                      '服务器设置',
                      style: TextStyle(
                        fontSize: 20,
                        fontWeight: FontWeight.w600,
                        color: AppColors.textPrimary,
                      ),
                    ),
                    const SizedBox(height: 8),
                    const Text(
                      '首次使用请填写聚众客服服务端地址（部署好的那台服务器，'
                      '例如 https://kefu.example.com）。地址保存在本机，可随时修改。',
                      style: TextStyle(
                        fontSize: 14,
                        color: AppColors.textSecondary,
                      ),
                    ),
                    if (currentUrl != null) ...[
                      const SizedBox(height: 8),
                      Text(
                        '当前地址：$currentUrl（更换地址后需要重新登录）',
                        style: const TextStyle(
                          fontSize: 12,
                          color: AppColors.textHint,
                        ),
                      ),
                    ],
                    const SizedBox(height: 24),
                    TextFormField(
                      controller: _urlController,
                      decoration: const InputDecoration(
                        labelText: '服务器地址',
                        hintText: 'https://kefu.example.com',
                        prefixIcon: Icon(Icons.dns_outlined),
                      ),
                      validator: _validateUrl,
                      onChanged: _onUrlChanged,
                    ),
                    if (_healthMessage != null) ...[
                      const SizedBox(height: 12),
                      Row(
                        children: [
                          StatusChip(
                            kind: _healthKind ?? StatusKind.draft,
                            label: _healthKind == StatusKind.success
                                ? '可达'
                                : '失败',
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              _healthMessage!,
                              style: const TextStyle(
                                fontSize: 12,
                                color: AppColors.textSecondary,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ],
                    const SizedBox(height: 24),
                    Row(
                      children: [
                        Expanded(
                          child: SizedBox(
                            height: 48,
                            child: OutlinedButton(
                              onPressed: _checking ? null : _checkHealth,
                              child: _checking
                                  ? const SizedBox(
                                      width: 16,
                                      height: 16,
                                      child: CircularProgressIndicator(
                                        strokeWidth: 2,
                                      ),
                                    )
                                  : const Text('检测连接'),
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: SizedBox(
                            height: 48,
                            child: ElevatedButton(
                              onPressed: canSave && !_checking ? _save : null,
                              child: const Text('保存并继续'),
                            ),
                          ),
                        ),
                      ],
                    ),
                    if (!canSave)
                      const Padding(
                        padding: EdgeInsets.only(top: 8),
                        child: Text(
                          '保存前须先检测连接通过。',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            fontSize: 12,
                            color: AppColors.textHint,
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
