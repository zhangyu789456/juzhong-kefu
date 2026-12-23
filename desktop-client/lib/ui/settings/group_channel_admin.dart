/// 设置分组「接入渠道」内的渠道状态与管理员杂项区块
/// （客户端 v0.22.0）：微信客服渠道、应用集成（离线推送
/// 回调/图片文字提取）、远程 MCP 服务器、邮件转工单、
/// 数据保留与清理、移除授权。
///
/// 口径：配置字段改 settings 草稿、由设置页统一保存；
/// 状态查询与连接测试按服务端已保存配置执行（改完先保存
/// 再测试）；未配置渠道如实显示未配置，不假装接通；
/// 清理过期数据与移除授权为高风险操作，二次确认。
/// 邮件转工单走专用动作即时保存，不走 settings 草稿。
library;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../api/api_client.dart';
import '../../models/channel_admin.dart';
import '../../models/json_helpers.dart';
import '../../state/auth_state.dart';
import '../../theme/app_theme.dart';
import 'settings_widgets.dart';

class ChannelAdminSections extends StatefulWidget {
  const ChannelAdminSections({
    super.key,
    required this.auth,
    required this.draft,
    required this.onChanged,
  });

  final AuthState auth;
  final Map<String, dynamic> draft;
  final VoidCallback onChanged;

  @override
  State<ChannelAdminSections> createState() => _ChannelAdminSectionsState();
}

class _ChannelAdminSectionsState extends State<ChannelAdminSections> {
  final _corpId = TextEditingController();
  final _kfSecret = TextEditingController();
  final _kfToken = TextEditingController();
  final _kfAes = TextEditingController();
  final _openKfid = TextEditingController();
  final _pushUrl = TextEditingController();
  final _pushToken = TextEditingController();
  final _ocrUrl = TextEditingController();
  final _ocrToken = TextEditingController();
  final _convRetention = TextEditingController();
  final _attRetention = TextEditingController();

  String _kfStatusText = '';
  String _integrationText = '';
  String _cleanupText = '';
  String _licenceText = '';
  bool _busy = false;

  // 邮件转工单（专用动作，即时保存）
  InboundEmailConfig? _inbound;
  String _inboundError = '';
  bool _inboundEnabled = false;
  final _inboundSecret = TextEditingController();
  final _inboundOwner = TextEditingController();
  String _inboundPriority = '普通';
  String _generatedSecret = '';

  Map<String, dynamic> get _d => widget.draft;

  @override
  void initState() {
    super.initState();
    _corpId.text = asString(_d['wechatKfCorpId']);
    _openKfid.text = asString(_d['wechatKfOpenKfid']);
    _pushUrl.text = asString(_d['pushCallbackUrl']);
    _ocrUrl.text = asString(_d['ocrWebhookUrl']);
    _convRetention.text = asInt(_d['conversationRetentionDays']).toString();
    _attRetention.text = asInt(_d['attachmentRetentionDays']).toString();
    _loadInbound();
  }

  @override
  void dispose() {
    for (final c in [
      _corpId, _kfSecret, _kfToken, _kfAes, _openKfid,
      _pushUrl, _pushToken, _ocrUrl, _ocrToken,
      _convRetention, _attRetention, _inboundSecret, _inboundOwner,
    ]) {
      c.dispose();
    }
    super.dispose();
  }

  void _set(String key, dynamic value) {
    _d[key] = value;
    widget.onChanged();
  }

  Future<void> _run(Future<void> Function() fn) async {
    setState(() => _busy = true);
    try {
      await fn();
    } catch (e) {
      if (!mounted) return;
      showSettingsSnackBar(
        context,
        e is ApiException ? e.message : '操作失败：$e',
        isError: true,
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _loadInbound() async {
    try {
      final cfg = await widget.auth.api.getInboundEmailConfig();
      if (!mounted) return;
      setState(() {
        _inbound = cfg;
        _inboundEnabled = cfg.enabled;
        _inboundOwner.text = cfg.defaultOwner;
        _inboundPriority = cfg.defaultPriority;
        _inboundError = '';
      });
    } catch (e) {
      if (!mounted) return;
      setState(
        () => _inboundError = e is ApiException ? e.message : '加载失败：$e',
      );
    }
  }

  List<McpServerConfig> get _mcpServers =>
      asMapList(_d['mcpServers']).map(McpServerConfig.fromJson).toList();

  void _setMcpServers(List<McpServerConfig> servers) {
    _set('mcpServers', servers.map((s) => s.toJson()).toList());
  }

  Future<void> _showMcpDialog({McpServerConfig? server, int? index}) async {
    final isNew = server == null;
    final current =
        server ??
        McpServerConfig(
          id: 'mcp_${DateTime.now().millisecondsSinceEpoch}',
        );
    final nameC = TextEditingController(text: current.name);
    final descC = TextEditingController(text: current.description);
    final urlC = TextEditingController(text: current.url);
    final authC = TextEditingController();
    var authType = current.authType;
    var enabled = current.enabled;
    final saved = await showDialog<McpServerConfig>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: Text(isNew ? '新建 MCP 服务器' : '编辑 MCP 服务器'),
          content: SizedBox(
            width: 480,
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  TextField(
                    controller: nameC,
                    decoration: const InputDecoration(labelText: '名称（1–60 字）'),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: descC,
                    maxLines: 2,
                    decoration: const InputDecoration(
                      labelText: '描述（可选，最多 300 字）',
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: urlC,
                    decoration: const InputDecoration(
                      labelText: '远程地址（仅公网 https，不支持本地 stdio）',
                      hintText: 'https://mcp.example.com/...',
                    ),
                  ),
                  const SizedBox(height: 12),
                  DropdownButtonFormField<String>(
                    initialValue: authType == 'bearer' ? 'bearer' : 'none',
                    decoration: const InputDecoration(labelText: '鉴权方式'),
                    items: const [
                      DropdownMenuItem(value: 'none', child: Text('无鉴权')),
                      DropdownMenuItem(
                        value: 'bearer',
                        child: Text('Bearer Token'),
                      ),
                    ],
                    onChanged: (v) =>
                        setDialogState(() => authType = v ?? 'none'),
                  ),
                  if (authType == 'bearer') ...[
                    const SizedBox(height: 12),
                    TextField(
                      controller: authC,
                      obscureText: true,
                      decoration: InputDecoration(
                        labelText: '鉴权值',
                        hintText: current.hasAuth ? '已配置，留空保留原值' : 'Bearer Token',
                      ),
                    ),
                  ],
                  const SizedBox(height: 12),
                  SettingsSwitchRow(
                    label: '启用',
                    value: enabled,
                    onChanged: (v) => setDialogState(() => enabled = v),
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
            ElevatedButton(
              onPressed: () {
                if (nameC.text.trim().isEmpty) return;
                Navigator.of(dialogContext).pop(
                  current.copyWith(
                    name: nameC.text.trim(),
                    description: descC.text.trim(),
                    url: urlC.text.trim(),
                    authType: authType,
                    authValue: authC.text.isEmpty
                        ? current.authValue
                        : authC.text,
                    enabled: enabled,
                  ),
                );
              },
              child: Text(isNew ? '新建' : '保存'),
            ),
          ],
        ),
      ),
    );
    if (saved == null) return;
    final servers = _mcpServers;
    if (isNew) {
      servers.add(saved);
    } else if (index != null) {
      servers[index] = saved;
    }
    setState(() => _setMcpServers(servers));
  }

  Future<void> _testMcp(McpServerConfig server) => _run(() async {
    final r = await widget.auth.api.testMcpServer(server: server);
    if (!mounted) return;
    await showDialog<void>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text('测试 MCP「${server.name}」'),
        content: SizedBox(
          width: 480,
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                StatusChip(
                  kind: r.ok ? StatusKind.success : StatusKind.failed,
                  label: r.ok ? '连接成功' : (r.configured ? '连接失败' : '未配置'),
                ),
                const SizedBox(height: 12),
                if (r.error.isNotEmpty)
                  Text(
                    r.error,
                    style: const TextStyle(
                      fontSize: 13,
                      color: AppColors.danger,
                    ),
                  ),
                if (r.ok) ...[
                  Text(
                    '工具清单（${r.tools.length} 个）',
                    style: const TextStyle(fontWeight: FontWeight.w600),
                  ),
                  const SizedBox(height: 8),
                  if (r.tools.isEmpty)
                    const SettingsHint('服务器未返回任何工具。')
                  else
                    for (final t in r.tools)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: Text(
                          '${t.name}'
                          '${t.paramNames.isEmpty ? '' : '（${t.paramNames.join(', ')}）'}'
                          '${t.description.isEmpty ? '' : '\n${t.description}'}',
                          style: const TextStyle(fontSize: 13),
                        ),
                      ),
                ],
              ],
            ),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(),
            child: const Text('关闭'),
          ),
        ],
      ),
    );
  });

  Widget _secretField(
    TextEditingController controller,
    String label,
    String draftKey,
    bool hasValue,
  ) {
    return TextField(
      controller: controller,
      obscureText: true,
      decoration: InputDecoration(
        labelText: label,
        hintText: hasValue ? '已配置，留空保留原值' : '未配置',
      ),
      onChanged: (v) => _set(draftKey, v),
    );
  }

  @override
  Widget build(BuildContext context) {
    final servers = _mcpServers;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 16),
        SettingsSectionCard(
          title: '微信客服渠道',
          subtitle:
              '企业微信「微信客服」凭据，密钥只存服务端不回读。'
              '无企业微信资质时保持未启用/未配置，状态与测试如实标注；'
              '改完先保存本组，再查状态/测试连接。',
          children: [
            SettingsSwitchRow(
              label: '启用微信客服渠道',
              value: asBool(_d['wechatKfEnabled']),
              onChanged: (v) => setState(() => _set('wechatKfEnabled', v)),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _corpId,
              decoration: const InputDecoration(labelText: '企业 ID（CorpID）'),
              onChanged: (v) => _set('wechatKfCorpId', v.trim()),
            ),
            const SizedBox(height: 12),
            _secretField(
              _kfSecret,
              'Secret',
              'wechatKfSecret',
              asBool(_d['hasWechatKfSecret']),
            ),
            const SizedBox(height: 12),
            _secretField(
              _kfToken,
              '回调 Token',
              'wechatKfToken',
              asBool(_d['hasWechatKfToken']),
            ),
            const SizedBox(height: 12),
            _secretField(
              _kfAes,
              'EncodingAESKey',
              'wechatKfEncodingAesKey',
              asBool(_d['hasWechatKfEncodingAesKey']),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _openKfid,
              decoration: const InputDecoration(labelText: '客服账号 ID（open_kfid）'),
              onChanged: (v) => _set('wechatKfOpenKfid', v.trim()),
            ),
            const SizedBox(height: 12),
            Wrap(
              spacing: 8,
              children: [
                OutlinedButton(
                  onPressed: _busy
                      ? null
                      : () => _run(() async {
                          final s = await widget.auth.api.getWechatKfStatus();
                          if (!mounted) return;
                          setState(
                            () => _kfStatusText =
                                '${s.statusLabel}：${s.message}'
                                '${s.missing.isEmpty ? '' : '\n缺项：${s.missing.join('、')}'}'
                                '\n回调路径：${s.callbackPath}',
                          );
                        }),
                  child: const Text('查渠道状态'),
                ),
                OutlinedButton(
                  onPressed: _busy
                      ? null
                      : () => _run(() async {
                          final r = await widget.auth.api
                              .testWechatKfConnection();
                          if (!mounted) return;
                          setState(
                            () => _kfStatusText =
                                '${r.ok ? '连接成功' : '未接通'}：${r.message}',
                          );
                        }),
                  child: const Text('测试连接'),
                ),
              ],
            ),
            if (_kfStatusText.isNotEmpty) ...[
              const SizedBox(height: 8),
              Text(
                _kfStatusText,
                style: const TextStyle(
                  fontSize: 13,
                  color: AppColors.textSecondary,
                ),
              ),
            ],
          ],
        ),
        const SizedBox(height: 16),
        SettingsSectionCard(
          title: '应用集成（推送回调 / 图片文字提取）',
          subtitle:
              '本系统不直连 APNs/FCM、不内置 OCR：推送回调到管理员'
              '自备的推送服务转发，图片文字经自备 OCR Webhook 提取。'
              '未启用/未配置时不发送、不提取，如实标注。改完先保存再测试。',
          children: [
            SettingsSwitchRow(
              label: '启用离线推送回调',
              value: asBool(_d['pushCallbackEnabled']),
              onChanged: (v) =>
                  setState(() => _set('pushCallbackEnabled', v)),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _pushUrl,
              decoration: const InputDecoration(labelText: '推送回调地址'),
              onChanged: (v) => _set('pushCallbackUrl', v.trim()),
            ),
            const SizedBox(height: 12),
            _secretField(
              _pushToken,
              '推送回调签名 Token',
              'pushCallbackToken',
              asBool(_d['hasPushCallbackToken']),
            ),
            const SizedBox(height: 16),
            SettingsSwitchRow(
              label: '启用图片文字提取',
              value: asBool(_d['ocrEnabled']),
              onChanged: (v) => setState(() => _set('ocrEnabled', v)),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _ocrUrl,
              decoration: const InputDecoration(labelText: 'OCR Webhook 地址'),
              onChanged: (v) => _set('ocrWebhookUrl', v.trim()),
            ),
            const SizedBox(height: 12),
            _secretField(
              _ocrToken,
              'OCR Webhook Token',
              'ocrWebhookToken',
              asBool(_d['hasOcrWebhookToken']),
            ),
            const SizedBox(height: 12),
            Wrap(
              spacing: 8,
              children: [
                OutlinedButton(
                  onPressed: _busy
                      ? null
                      : () => _run(() async {
                          final s = await widget.auth.api
                              .getAppIntegrationStatus();
                          if (!mounted) return;
                          setState(
                            () => _integrationText =
                                '推送回调（${s.push.statusLabel}）：${s.push.message}\n'
                                '图片文字提取（${s.ocr.statusLabel}）：${s.ocr.message}',
                          );
                        }),
                  child: const Text('查集成状态'),
                ),
                OutlinedButton(
                  onPressed: _busy
                      ? null
                      : () => _run(() async {
                          final r = await widget.auth.api.testPushCallback();
                          if (!mounted) return;
                          setState(
                            () => _integrationText =
                                '${r.ok ? '测试回调已送达' : '测试回调未送达'}：${r.message}',
                          );
                        }),
                  child: const Text('测试推送回调'),
                ),
              ],
            ),
            if (_integrationText.isNotEmpty) ...[
              const SizedBox(height: 8),
              Text(
                _integrationText,
                style: const TextStyle(
                  fontSize: 13,
                  color: AppColors.textSecondary,
                ),
              ),
            ],
          ],
        ),
        const SizedBox(height: 16),
        SettingsSectionCard(
          title: '远程 MCP 服务器（${servers.length}/10）',
          subtitle:
              '仅远程 Streamable HTTP（公网 https），不支持本地 stdio。'
              '未配置/未启用时 AI 不调用；改动需保存本组后生效，'
              '测试按草稿配置即时执行。',
          trailing: ElevatedButton.icon(
            onPressed: servers.length >= 10 ? null : () => _showMcpDialog(),
            icon: const Icon(Icons.add, size: 16),
            label: const Text('新建服务器'),
          ),
          children: [
            if (servers.isEmpty)
              const SettingsHint('暂无 MCP 服务器，未配置时 AI 不调用 MCP 工具。')
            else
              for (var i = 0; i < servers.length; i++)
                Container(
                  padding: const EdgeInsets.symmetric(vertical: 8),
                  decoration: const BoxDecoration(
                    border: Border(
                      bottom: BorderSide(color: AppColors.border),
                    ),
                  ),
                  child: Row(
                    children: [
                      StatusChip(
                        kind: servers[i].enabled
                            ? StatusKind.success
                            : StatusKind.draft,
                        label: servers[i].enabled ? '已启用' : '已停用',
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              servers[i].name,
                              style: const TextStyle(
                                fontSize: 14,
                                fontWeight: FontWeight.w500,
                              ),
                            ),
                            Text(
                              servers[i].url.isEmpty
                                  ? '未填写地址'
                                  : servers[i].url,
                              style: const TextStyle(
                                fontSize: 12,
                                color: AppColors.textHint,
                              ),
                              overflow: TextOverflow.ellipsis,
                            ),
                          ],
                        ),
                      ),
                      TextButton(
                        onPressed: _busy ? null : () => _testMcp(servers[i]),
                        child: const Text('测试'),
                      ),
                      TextButton(
                        onPressed: () =>
                            _showMcpDialog(server: servers[i], index: i),
                        child: const Text('编辑'),
                      ),
                      TextButton(
                        onPressed: () async {
                          final ok = await showConfirmDialog(
                            context,
                            title: '删除 MCP 服务器',
                            content: '确定删除“${servers[i].name}”吗？保存后生效。',
                            confirmLabel: '删除',
                            danger: true,
                          );
                          if (ok != true) return;
                          final next = _mcpServers..removeAt(i);
                          setState(() => _setMcpServers(next));
                        },
                        child: const Text(
                          '删除',
                          style: TextStyle(color: AppColors.danger),
                        ),
                      ),
                    ],
                  ),
                ),
          ],
        ),
        const SizedBox(height: 16),
        SettingsSectionCard(
          title: '邮件转工单',
          subtitle:
              '入站邮件自动建工单/追加。入站密钥只存哈希不回读；'
              '启用必须已设密钥。本区即时保存，不走本组草稿保存。',
          children: [
            if (_inboundError.isNotEmpty)
              Text(
                _inboundError,
                style: const TextStyle(fontSize: 13, color: AppColors.danger),
              )
            else if (_inbound == null)
              const SettingsHint('加载中…')
            else ...[
              SettingsSwitchRow(
                label: '启用邮件转工单',
                subtitle: _inbound!.hasSecret ? '入站密钥已设置' : '入站密钥未设置',
                value: _inboundEnabled,
                onChanged: (v) => setState(() => _inboundEnabled = v),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _inboundSecret,
                obscureText: true,
                decoration: InputDecoration(
                  labelText: '入站密钥（至少 16 位）',
                  hintText: _inbound!.hasSecret ? '已设置，留空保留原密钥' : '未设置',
                ),
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _inboundOwner,
                      decoration: const InputDecoration(
                        labelText: '默认负责人（留空=未认领池）',
                      ),
                    ),
                  ),
                  const SizedBox(width: 12),
                  SizedBox(
                    width: 140,
                    child: DropdownButtonFormField<String>(
                      key: ValueKey('inbound-priority-$_inboundPriority'),
                      initialValue: _inboundPriority,
                      decoration: const InputDecoration(labelText: '默认优先级'),
                      items: const ['低', '普通', '高', '紧急']
                          .map(
                            (p) => DropdownMenuItem(value: p, child: Text(p)),
                          )
                          .toList(),
                      onChanged: (v) =>
                          setState(() => _inboundPriority = v ?? '普通'),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              Wrap(
                spacing: 8,
                children: [
                  FilledButton(
                    onPressed: _busy
                        ? null
                        : () => _run(() async {
                            final r = await widget.auth.api
                                .saveInboundEmailConfig(
                                  enabled: _inboundEnabled,
                                  secret: _inboundSecret.text.trim(),
                                  defaultOwner: _inboundOwner.text.trim(),
                                  defaultPriority: _inboundPriority,
                                );
                            if (!mounted) return;
                            setState(() {
                              _inbound = r.config;
                              _inboundSecret.clear();
                              _generatedSecret = '';
                            });
                            if (!context.mounted) return;
                            showSettingsSnackBar(context, '邮件转工单配置已保存');
                          }),
                    child: const Text('保存邮件配置'),
                  ),
                  OutlinedButton(
                    onPressed: _busy
                        ? null
                        : () async {
                            final ok = await showConfirmDialog(
                              context,
                              title: '生成新入站密钥',
                              content:
                                  '生成后旧密钥立即失效，邮件服务商须改用新密钥。'
                                  '新密钥只显示一次，请立即复制保存。',
                              confirmLabel: '生成新密钥',
                              danger: true,
                            );
                            if (ok != true || !mounted) return;
                            await _run(() async {
                              final r = await widget.auth.api
                                  .saveInboundEmailConfig(
                                    enabled: _inboundEnabled,
                                    generateSecret: true,
                                    defaultOwner: _inboundOwner.text.trim(),
                                    defaultPriority: _inboundPriority,
                                  );
                              if (!mounted) return;
                              setState(() {
                                _inbound = r.config;
                                _generatedSecret = r.generatedSecret;
                              });
                            });
                          },
                    child: const Text('生成新密钥'),
                  ),
                  OutlinedButton(
                    onPressed: _busy || !_inbound!.hasSecret
                        ? null
                        : () async {
                            final ok = await showConfirmDialog(
                              context,
                              title: '清除入站密钥',
                              content: '清除后邮件入站口停用，未设新密钥前不能启用。确定清除吗？',
                              confirmLabel: '清除密钥',
                              danger: true,
                            );
                            if (ok != true || !mounted) return;
                            await _run(() async {
                              final r = await widget.auth.api
                                  .saveInboundEmailConfig(
                                    enabled: false,
                                    clearSecret: true,
                                    defaultOwner: _inboundOwner.text.trim(),
                                    defaultPriority: _inboundPriority,
                                  );
                              if (!mounted) return;
                              setState(() {
                                _inbound = r.config;
                                _inboundEnabled = false;
                                _generatedSecret = '';
                              });
                            });
                          },
                    child: const Text('清除密钥'),
                  ),
                ],
              ),
              if (_generatedSecret.isNotEmpty) ...[
                const SizedBox(height: 12),
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: AppColors.warningBg,
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: AppColors.warning),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        '新入站密钥（只显示这一次，关闭后不可再看）',
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w600,
                          color: AppColors.warningText,
                        ),
                      ),
                      const SizedBox(height: 8),
                      SelectableText(
                        _generatedSecret,
                        style: const TextStyle(fontSize: 13),
                      ),
                      const SizedBox(height: 8),
                      OutlinedButton.icon(
                        onPressed: () async {
                          await Clipboard.setData(
                            ClipboardData(text: _generatedSecret),
                          );
                          if (!context.mounted) return;
                          showSettingsSnackBar(context, '入站密钥已复制');
                        },
                        icon: const Icon(Icons.copy, size: 16),
                        label: const Text('复制密钥'),
                      ),
                    ],
                  ),
                ),
              ],
              const SizedBox(height: 12),
              Text(
                '入站记录共 ${_inbound!.total} 封'
                '${_inbound!.updatedBy.isEmpty ? '' : ' · 最近由 ${_inbound!.updatedBy} 更新'}',
                style: const TextStyle(
                  fontSize: 13,
                  color: AppColors.textSecondary,
                ),
              ),
              if (_inbound!.recent.isEmpty)
                const SettingsHint('暂无入站邮件记录。')
              else
                for (final r in _inbound!.recent)
                  Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Text(
                      '${r.fromName.isEmpty ? r.fromAddr : '${r.fromName} <${r.fromAddr}>'}'
                      ' · ${r.subject.isEmpty ? '（无主题）' : r.subject}'
                      ' · ${r.status}'
                      '${r.ticketId == null ? '' : ' · 工单 #${r.ticketId}'}',
                      style: const TextStyle(
                        fontSize: 12,
                        color: AppColors.textSecondary,
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
            ],
          ],
        ),
        const SizedBox(height: 16),
        SettingsSectionCard(
          title: '数据保留与清理',
          subtitle:
              '保留天数 0=永久保留。超期已结束对话整删、超期聊天图片'
              '附件删文件留占位；数据保全锁定与含转账/通话记录的跳过。'
              '平时每小时自动执行，也可立即清理（按已保存天数）。',
          children: [
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _convRetention,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(
                      labelText: '已结束对话保留天数（0–3650）',
                    ),
                    onChanged: (v) {
                      final n = int.tryParse(v.trim());
                      if (n != null) _set('conversationRetentionDays', n);
                    },
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: TextField(
                    controller: _attRetention,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(
                      labelText: '聊天附件保留天数（0–3650）',
                    ),
                    onChanged: (v) {
                      final n = int.tryParse(v.trim());
                      if (n != null) _set('attachmentRetentionDays', n);
                    },
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            Align(
              alignment: Alignment.centerLeft,
              child: OutlinedButton.icon(
                onPressed: _busy
                    ? null
                    : () async {
                        final ok = await showConfirmDialog(
                          context,
                          title: '立即清理过期数据',
                          content:
                              '将按已保存的保留天数删除超期已结束对话与超期附件文件，'
                              '删除不可恢复。保全锁定与含转账/通话记录的会话会跳过。'
                              '保留天数为 0 时不删任何数据。确定立即清理吗？',
                          confirmLabel: '立即清理',
                          danger: true,
                        );
                        if (ok != true || !mounted) return;
                        await _run(() async {
                          final r = await widget.auth.api.cleanupExpiredData();
                          if (!mounted) return;
                          setState(
                            () => _cleanupText =
                                '清理完成：删除对话 ${r.conversationsRemoved} 个、'
                                '附件文件 ${r.attachmentsRemoved} 个；'
                                '跳过对话 ${r.conversationsSkipped} 个'
                                '（保全锁定 ${r.legalHoldSkipped} 个、'
                                '附件保全跳过 ${r.attachmentsLegalHoldSkipped} 个）。'
                                '当前保留：对话 ${r.conversationRetentionDays} 天、'
                                '附件 ${r.attachmentRetentionDays} 天'
                                '${r.conversationRetentionDays == 0 && r.attachmentRetentionDays == 0 ? '（永久保留，未删数据）' : ''}。',
                          );
                        });
                      },
                icon: const Icon(Icons.cleaning_services_outlined, size: 16),
                label: const Text('立即清理过期数据'),
              ),
            ),
            if (_cleanupText.isNotEmpty) ...[
              const SizedBox(height: 8),
              Text(
                _cleanupText,
                style: const TextStyle(
                  fontSize: 13,
                  color: AppColors.textSecondary,
                ),
              ),
            ],
          ],
        ),
        const SizedBox(height: 16),
        SettingsSectionCard(
          title: '授权管理',
          subtitle:
              '移除授权码后回到试用/标准版功能范围，坐席上限与档位'
              '随之变化，业务数据不受影响。重新录入授权码在上方'
              '「分配与坐席」区。',
          children: [
            Align(
              alignment: Alignment.centerLeft,
              child: OutlinedButton.icon(
                onPressed: _busy
                    ? null
                    : () async {
                        final ok = await showConfirmDialog(
                          context,
                          title: '移除授权码',
                          content:
                              '移除后专业版功能与授权坐席立即失效，回到试用/标准版范围。'
                              '业务数据不受影响，但没有授权码原文将无法恢复授权。'
                              '确定移除吗？',
                          confirmLabel: '移除授权',
                          danger: true,
                        );
                        if (ok != true || !mounted) return;
                        await _run(() async {
                          final r = await widget.auth.api.removeLicence();
                          if (!mounted) return;
                          setState(() {
                            _licenceText =
                                '${r.message}。当前档位：'
                                '${asString(r.licence['tierLabel'], '试用版')}，'
                                '请保存本组或刷新设置查看坐席变化。';
                            _d['licence'] = r.licence;
                          });
                          widget.onChanged();
                        });
                      },
                icon: const Icon(Icons.key_off_outlined, size: 16),
                label: const Text(
                  '移除授权码',
                  style: TextStyle(color: AppColors.danger),
                ),
              ),
            ),
            if (_licenceText.isNotEmpty) ...[
              const SizedBox(height: 8),
              Text(
                _licenceText,
                style: const TextStyle(
                  fontSize: 13,
                  color: AppColors.textSecondary,
                ),
              ),
            ],
          ],
        ),
      ],
    );
  }
}
