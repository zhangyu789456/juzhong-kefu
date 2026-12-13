/// 设置分组：AI HTTP 工具。
///
/// 编辑 settings 草稿里的 httpTools（最多 20 个），每项可测试调用
/// （testHttpTool，服务端 13 秒超时、仅公网 https、响应截断）。
/// 本面板只改草稿（[draft]），由设置页统一提交 saveSettings；
/// 测试调用即时生效、不走保存。
///
/// 注意：httpTools[].authValue 回读时服务端可能已清洗为空；
/// 已配置鉴权值时留空表示保留（是否保留以服务端实现为准，
/// 见最终报告的未实测项）。
library;

import 'package:flutter/material.dart';

import '../../api/api_client.dart';
import '../../models/json_helpers.dart';
import '../../models/settings.dart';
import '../../state/auth_state.dart';
import '../../theme/app_theme.dart';
import 'settings_widgets.dart';

const _methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const _authTypes = ['none', 'apiKey', 'bearer'];
const _authTypeLabels = {
  'none': '无鉴权',
  'apiKey': 'ApiKey',
  'bearer': 'Bearer Token',
};

class HttpToolsSettingsPanel extends StatefulWidget {
  const HttpToolsSettingsPanel({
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
  State<HttpToolsSettingsPanel> createState() => _HttpToolsSettingsPanelState();
}

class _HttpToolsSettingsPanelState extends State<HttpToolsSettingsPanel> {
  List<HttpTool> get _tools => asMapList(
    widget.draft['httpTools'],
  ).map(HttpTool.fromJson).toList();

  void _setTools(List<HttpTool> tools) {
    widget.draft['httpTools'] = tools.map((t) => t.toJson()).toList();
    widget.onChanged();
  }

  Future<void> _testTool(HttpTool tool) async {
    try {
      final result = await widget.auth.api.testHttpTool(tool: tool);
      if (!mounted) return;
      await showDialog<void>(
        context: context,
        builder: (context) => AlertDialog(
          title: Text('测试 ${tool.name}'),
          content: SizedBox(
            width: 480,
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      StatusChip(
                        kind: result.ok ? StatusKind.success : StatusKind.failed,
                        label: result.ok ? '成功' : '失败',
                      ),
                      const SizedBox(width: 8),
                      Text(
                        'HTTP ${result.status}',
                        style: const TextStyle(
                          fontSize: 13,
                          color: AppColors.textSecondary,
                        ),
                      ),
                      if (result.truncated) ...[
                        const SizedBox(width: 8),
                        const StatusChip(
                          kind: StatusKind.pending,
                          label: '响应已截断',
                        ),
                      ],
                    ],
                  ),
                  const SizedBox(height: 12),
                  if (result.error.isNotEmpty)
                    Text(
                      result.error,
                      style: const TextStyle(
                        fontSize: 13,
                        color: AppColors.danger,
                      ),
                    )
                  else
                    SelectableText(
                      result.body.isEmpty ? '（空响应）' : result.body,
                      style: const TextStyle(fontSize: 13),
                    ),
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
    } catch (e) {
      if (!mounted) return;
      if (e is ApiException && widget.auth.handleAuthError(e)) {
        widget.onNeedLogin();
        return;
      }
      showSettingsSnackBar(
        context,
        e is ApiException ? e.message : '测试失败：$e',
        isError: true,
      );
    }
  }

  Future<void> _showToolDialog({HttpTool? tool, int? index}) async {
    final isNew = tool == null;
    final current = tool ??
        HttpTool(
          id: 'tool_${DateTime.now().millisecondsSinceEpoch}',
        );
    final nameController = TextEditingController(text: current.name);
    final descController = TextEditingController(text: current.description);
    final urlController = TextEditingController(text: current.url);
    final authValueController = TextEditingController();
    var method = current.method;
    var authType = current.authType;
    var enabled = current.enabled;
    String? dialogError;
    final formKey = GlobalKey<FormState>();
    final saved = await showDialog<HttpTool>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: Text(isNew ? '新建 AI HTTP 工具' : '编辑 AI HTTP 工具'),
          content: Form(
            key: formKey,
            child: SizedBox(
              width: 480,
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    TextFormField(
                      controller: nameController,
                      decoration: const InputDecoration(
                        labelText: '名称（1–60 字）',
                      ),
                      validator: (v) =>
                          (v == null || v.trim().isEmpty) ? '请输入名称' : null,
                    ),
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: descController,
                      maxLines: 2,
                      decoration: const InputDecoration(
                        labelText: '描述（可选，最多 300 字）',
                        hintText: '告诉 AI 这个工具是做什么用的',
                      ),
                    ),
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: urlController,
                      decoration: const InputDecoration(
                        labelText: '接口地址（仅公网 https）',
                        hintText: 'https://api.example.com/...',
                      ),
                      validator: (v) {
                        if (v == null || v.trim().isEmpty) {
                          return '请输入接口地址';
                        }
                        final uri = Uri.tryParse(v.trim());
                        if (uri == null || uri.scheme != 'https') {
                          return '仅支持公网 https 地址';
                        }
                        return null;
                      },
                    ),
                    const SizedBox(height: 12),
                    Row(
                      children: [
                        Expanded(
                          child: DropdownButtonFormField<String>(
                            value: _methods.contains(method) ? method : 'GET',
                            decoration: const InputDecoration(labelText: '方法'),
                            items: _methods
                                .map(
                                  (m) => DropdownMenuItem(
                                    value: m,
                                    child: Text(m),
                                  ),
                                )
                                .toList(),
                            onChanged: (v) =>
                                setDialogState(() => method = v ?? 'GET'),
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: DropdownButtonFormField<String>(
                            value: _authTypes.contains(authType)
                                ? authType
                                : 'none',
                            decoration: const InputDecoration(labelText: '鉴权方式'),
                            items: _authTypes
                                .map(
                                  (t) => DropdownMenuItem(
                                    value: t,
                                    child: Text(_authTypeLabels[t] ?? t),
                                  ),
                                )
                                .toList(),
                            onChanged: (v) => setDialogState(
                              () => authType = v ?? 'none',
                            ),
                          ),
                        ),
                      ],
                    ),
                    if (authType != 'none') ...[
                      const SizedBox(height: 12),
                      TextFormField(
                        controller: authValueController,
                        obscureText: true,
                        decoration: InputDecoration(
                          labelText: '鉴权值',
                          hintText: current.hasAuth
                              ? '已配置，留空保留原值'
                              : 'ApiKey / Bearer Token',
                        ),
                      ),
                    ],
                    const SizedBox(height: 12),
                    SettingsSwitchRow(
                      label: '启用',
                      value: enabled,
                      onChanged: (v) =>
                          setDialogState(() => enabled = v),
                    ),
                    if (dialogError != null) ...[
                      const SizedBox(height: 12),
                      Text(
                        dialogError,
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
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(dialogContext).pop(),
              child: const Text('取消'),
            ),
            ElevatedButton(
              onPressed: () {
                      if (!(formKey.currentState?.validate() ?? false)) {
                        return;
                      }
                      final next = HttpTool(
                        id: current.id,
                        name: nameController.text.trim(),
                        description: descController.text.trim(),
                        url: urlController.text.trim(),
                        method: method,
                        authType: authType,
                        // 留空保留原值（回读到的值原样带回）；填了新值才替换。
                        authValue: authValueController.text.isEmpty
                            ? current.authValue
                            : authValueController.text,
                        hasAuth:
                            current.hasAuth ||
                            authValueController.text.isNotEmpty,
                        params: current.params,
                        enabled: enabled,
                      );
                      Navigator.of(dialogContext).pop(next);
                    },
              child: Text(isNew ? '新建' : '保存'),
            ),
          ],
        ),
      ),
    );
    if (saved == null) return;
    final tools = _tools;
    if (isNew) {
      tools.add(saved);
    } else if (index != null) {
      tools[index] = saved;
    }
    setState(() => _setTools(tools));
  }

  Future<void> _deleteTool(int index) async {
    final tool = _tools[index];
    final confirmed = await showConfirmDialog(
      context,
      title: '删除 AI HTTP 工具',
      content: '确定删除“${tool.name}”吗？保存后生效。',
      confirmLabel: '删除',
      danger: true,
    );
    if (confirmed != true) return;
    final tools = _tools..removeAt(index);
    setState(() => _setTools(tools));
  }

  @override
  Widget build(BuildContext context) {
    final tools = _tools;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SettingsSectionCard(
          title: 'AI HTTP 工具（${tools.length}/20）',
          subtitle: '供 AI 在对话中调用的外部接口；仅公网 https 地址，内网地址会被服务端拦截。改动需点保存后生效。',
          trailing: ElevatedButton.icon(
            onPressed: tools.length >= 20 ? null : () => _showToolDialog(),
            icon: const Icon(Icons.add, size: 16),
            label: const Text('新建工具'),
          ),
          children: [
            if (tools.isEmpty)
              const SettingsHint('暂无 AI HTTP 工具。')
            else
              for (var i = 0; i < tools.length; i++)
                _ToolRow(
                  tool: tools[i],
                  onEdit: () => _showToolDialog(tool: tools[i], index: i),
                  onDelete: () => _deleteTool(i),
                  onTest: () => _testTool(tools[i]),
                ),
          ],
        ),
      ],
    );
  }
}

class _ToolRow extends StatelessWidget {
  const _ToolRow({
    required this.tool,
    required this.onEdit,
    required this.onDelete,
    required this.onTest,
  });

  final HttpTool tool;
  final VoidCallback onEdit;
  final VoidCallback onDelete;
  final VoidCallback onTest;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 8),
      decoration: const BoxDecoration(
        border: Border(bottom: BorderSide(color: AppColors.border)),
      ),
      child: Row(
        children: [
          StatusChip(
            kind: tool.enabled ? StatusKind.success : StatusKind.draft,
            label: tool.method,
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  tool.name,
                  style: const TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w500,
                  ),
                ),
                Text(
                  tool.url,
                  style: const TextStyle(
                    fontSize: 12,
                    color: AppColors.textHint,
                  ),
                  overflow: TextOverflow.ellipsis,
                ),
                if (tool.description.isNotEmpty)
                  Text(
                    tool.description,
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.textSecondary,
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
              ],
            ),
          ),
          TextButton(onPressed: onTest, child: const Text('测试')),
          TextButton(onPressed: onEdit, child: const Text('编辑')),
          TextButton(
            onPressed: onDelete,
            child: const Text('删除', style: TextStyle(color: AppColors.danger)),
          ),
        ],
      ),
    );
  }
}
