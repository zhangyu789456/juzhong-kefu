/// AI 引导流程页签（知识库页内，仅管理员可达）：
/// 名称/触发关键词/编号步骤/启用/排序/命中数维护。
/// 访客消息命中关键词时 AI 按编号步骤引导，优先于知识检索。
library;

import 'package:flutter/material.dart';

import '../api/actions.dart';
import '../api/api_client.dart';
import '../models/models.dart';
import '../theme/app_theme.dart';

class AiFlowsTab extends StatefulWidget {
  const AiFlowsTab({super.key, required this.api});
  final JuzhongApi api;
  @override
  State<AiFlowsTab> createState() => _AiFlowsTabState();
}

class _AiFlowsTabState extends State<AiFlowsTab> {
  List<AiFlow> _items = const [];
  bool _loading = true;
  String? _error;
  String _query = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  void _snack(String m) =>
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(m)));

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final items = await widget.api.listAiFlows();
      if (!mounted) return;
      setState(() {
        _items = items;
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
        _error = '加载 AI 引导流程失败：$e';
        _loading = false;
      });
    }
  }

  List<AiFlow> get _filtered {
    final q = _query.trim();
    if (q.isEmpty) return _items;
    return _items
        .where(
          (f) =>
              f.name.contains(q) ||
              f.triggerKeywords.any((k) => k.contains(q)) ||
              f.steps.any((s) => '${s.title} ${s.body}'.contains(q)),
        )
        .toList();
  }

  void _openEditor({AiFlow? item}) {
    showDialog<void>(
      context: context,
      builder: (ctx) => _AiFlowEditorDialog(
        api: widget.api,
        item: item,
        onSaved: () {
          _snack(item == null ? '引导流程已创建' : '引导流程已保存');
          _load();
        },
        onError: _snack,
      ),
    );
  }

  Future<void> _toggle(AiFlow f, bool enabled) async {
    try {
      await widget.api.saveAiFlow(
        id: f.id,
        name: f.name,
        triggerKeywords: f.triggerKeywords,
        steps: f.steps,
        enabled: enabled,
        sortOrder: f.sortOrder,
      );
      _load();
    } on ApiException catch (e) {
      if (mounted) _snack(e.message);
    }
  }

  Future<void> _delete(AiFlow f) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('删除 AI 引导流程'),
        content: Text('确定删除「${f.name}」吗？删除后访客命中关键词不再按步骤引导。'),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('取消'),
          ),
          ElevatedButton(
            style: ElevatedButton.styleFrom(
              backgroundColor: AppColors.danger,
              foregroundColor: Colors.white,
            ),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('删除'),
          ),
        ],
      ),
    );
    if (ok != true) return;
    try {
      await widget.api.deleteAiFlow(id: f.id);
      if (!mounted) return;
      _snack('引导流程已删除');
      _load();
    } on ApiException catch (e) {
      if (mounted) _snack(e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final items = _filtered;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Wrap(
          spacing: 12,
          runSpacing: 12,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            SizedBox(
              width: 260,
              child: TextField(
                decoration: const InputDecoration(
                  hintText: '搜索名称 / 关键词 / 步骤',
                  prefixIcon: Icon(Icons.search, size: 18),
                ),
                onChanged: (v) => setState(() => _query = v),
              ),
            ),
            FilledButton.icon(
              onPressed: () => _openEditor(),
              icon: const Icon(Icons.add, size: 18),
              label: const Text('新建引导流程'),
            ),
            const Text(
              '访客命中触发关键词时按编号步骤引导，优先于知识库检索；仅管理员维护。',
              style: TextStyle(fontSize: 12, color: AppColors.textHint),
            ),
          ],
        ),
        const SizedBox(height: 12),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : _error != null
              ? Card(
                  child: Center(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          _error!,
                          style: const TextStyle(color: AppColors.danger),
                        ),
                        const SizedBox(height: 8),
                        OutlinedButton(
                          onPressed: _load,
                          child: const Text('重试'),
                        ),
                      ],
                    ),
                  ),
                )
              : items.isEmpty
              ? const Card(
                  child: Center(
                    child: Text(
                      '暂无 AI 引导流程',
                      style: TextStyle(color: AppColors.textHint),
                    ),
                  ),
                )
              : Card(
                  child: ListView.separated(
                    itemCount: items.length,
                    separatorBuilder: (_, _) =>
                        const Divider(height: 1, indent: 16, endIndent: 16),
                    itemBuilder: (context, i) {
                      final f = items[i];
                      return ListTile(
                        title: Text(
                          f.name,
                          style: const TextStyle(fontWeight: FontWeight.w500),
                        ),
                        subtitle: Padding(
                          padding: const EdgeInsets.only(top: 4),
                          child: Text(
                            '关键词：${f.triggerKeywords.join('、')} · '
                            '${f.steps.length} 步 · 命中 ${f.hits} 次 · '
                            '排序 ${f.sortOrder} · ${f.enabled ? '启用' : '停用'}',
                            style: const TextStyle(
                              fontSize: 12,
                              color: AppColors.textSecondary,
                            ),
                          ),
                        ),
                        trailing: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Switch(
                              value: f.enabled,
                              onChanged: (v) => _toggle(f, v),
                            ),
                            TextButton(
                              onPressed: () => _openEditor(item: f),
                              child: const Text('编辑'),
                            ),
                            TextButton(
                              onPressed: () => _delete(f),
                              child: const Text(
                                '删除',
                                style: TextStyle(color: AppColors.danger),
                              ),
                            ),
                          ],
                        ),
                      );
                    },
                  ),
                ),
        ),
      ],
    );
  }
}

class _StepDraft {
  final TextEditingController title;
  final TextEditingController body;
  _StepDraft({String title = '', String body = ''})
    : title = TextEditingController(text: title),
      body = TextEditingController(text: body);
  void dispose() {
    title.dispose();
    body.dispose();
  }
}

class _AiFlowEditorDialog extends StatefulWidget {
  const _AiFlowEditorDialog({
    required this.api,
    required this.item,
    required this.onSaved,
    required this.onError,
  });
  final JuzhongApi api;
  final AiFlow? item;
  final VoidCallback onSaved;
  final ValueChanged<String> onError;
  @override
  State<_AiFlowEditorDialog> createState() => _AiFlowEditorDialogState();
}

class _AiFlowEditorDialogState extends State<_AiFlowEditorDialog> {
  late final TextEditingController _name;
  late final TextEditingController _keywords;
  late final TextEditingController _sortOrder;
  late bool _enabled;
  late final List<_StepDraft> _steps;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    final f = widget.item;
    _name = TextEditingController(text: f?.name ?? '');
    _keywords = TextEditingController(
      text: (f?.triggerKeywords ?? const []).join('，'),
    );
    _sortOrder = TextEditingController(text: '${f?.sortOrder ?? 0}');
    _enabled = f?.enabled ?? true;
    _steps = (f?.steps ?? const <AiFlowStep>[])
        .map((s) => _StepDraft(title: s.title, body: s.body))
        .toList();
    if (_steps.isEmpty) _steps.add(_StepDraft());
  }

  @override
  void dispose() {
    _name.dispose();
    _keywords.dispose();
    _sortOrder.dispose();
    for (final s in _steps) {
      s.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    final name = _name.text.trim();
    final keywords = _keywords.text
        .split(RegExp(r'[,，、\n]'))
        .map((e) => e.trim())
        .where((e) => e.isNotEmpty)
        .toList();
    final steps = _steps
        .map(
          (s) =>
              AiFlowStep(title: s.title.text.trim(), body: s.body.text.trim()),
        )
        .where((s) => s.title.isNotEmpty || s.body.isNotEmpty)
        .toList();
    final sortOrder = int.tryParse(_sortOrder.text.trim());
    if (name.isEmpty) return widget.onError('流程名称不能为空');
    if (keywords.isEmpty || keywords.length > 20) {
      return widget.onError('触发关键词须为 1–20 个');
    }
    if (steps.isEmpty || steps.length > 20) {
      return widget.onError('引导步骤须为 1–20 步，每步至少填标题或说明');
    }
    if (sortOrder == null || sortOrder < 0 || sortOrder > 999) {
      return widget.onError('排序须为 0–999 的整数，越小越先匹配');
    }
    setState(() => _saving = true);
    try {
      await widget.api.saveAiFlow(
        id: widget.item?.id,
        name: name,
        triggerKeywords: keywords,
        steps: steps,
        enabled: _enabled,
        sortOrder: sortOrder,
      );
      if (!mounted) return;
      Navigator.of(context).pop();
      widget.onSaved();
    } on ApiException catch (e) {
      if (mounted) widget.onError(e.message);
    } catch (e) {
      if (mounted) widget.onError('保存失败：$e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text(widget.item == null ? '新建 AI 引导流程' : '编辑 AI 引导流程'),
      content: SizedBox(
        width: 560,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              TextField(
                controller: _name,
                decoration: const InputDecoration(labelText: '流程名称 *'),
                maxLength: 60,
              ),
              TextField(
                controller: _keywords,
                decoration: const InputDecoration(
                  labelText: '触发关键词 *',
                  helperText: '多个用逗号分隔，访客消息含任一关键词即命中',
                ),
              ),
              Row(
                children: [
                  Switch(
                    value: _enabled,
                    onChanged: (v) => setState(() => _enabled = v),
                  ),
                  const Text('启用', style: TextStyle(fontSize: 14)),
                  const SizedBox(width: 24),
                  SizedBox(
                    width: 140,
                    child: TextField(
                      controller: _sortOrder,
                      keyboardType: TextInputType.number,
                      decoration: const InputDecoration(
                        labelText: '排序',
                        helperText: '越小越先匹配',
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  const Text(
                    '编号步骤（1–20 步）',
                    style: TextStyle(fontWeight: FontWeight.w600),
                  ),
                  const Spacer(),
                  TextButton.icon(
                    onPressed: _steps.length >= 20
                        ? null
                        : () => setState(() => _steps.add(_StepDraft())),
                    icon: const Icon(Icons.add, size: 16),
                    label: const Text('加一步'),
                  ),
                ],
              ),
              for (var i = 0; i < _steps.length; i++)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Padding(
                        padding: const EdgeInsets.only(top: 14),
                        child: Text('${i + 1}.'),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Column(
                          children: [
                            TextField(
                              controller: _steps[i].title,
                              decoration: const InputDecoration(
                                labelText: '步骤标题',
                              ),
                              maxLength: 120,
                            ),
                            TextField(
                              controller: _steps[i].body,
                              decoration: const InputDecoration(
                                labelText: '步骤说明',
                              ),
                              maxLines: 2,
                              maxLength: 500,
                            ),
                          ],
                        ),
                      ),
                      IconButton(
                        tooltip: '删除这步',
                        onPressed: _steps.length <= 1
                            ? null
                            : () => setState(() {
                                _steps.removeAt(i).dispose();
                              }),
                        icon: const Icon(Icons.delete_outline, size: 18),
                      ),
                    ],
                  ),
                ),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: _saving ? null : () => Navigator.of(context).pop(),
          child: const Text('取消'),
        ),
        ElevatedButton(
          style: ElevatedButton.styleFrom(minimumSize: const Size(0, 48)),
          onPressed: _saving ? null : _save,
          child: _saving
              ? const SizedBox(
                  width: 16,
                  height: 16,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : const Text('保存'),
        ),
      ],
    );
  }
}
