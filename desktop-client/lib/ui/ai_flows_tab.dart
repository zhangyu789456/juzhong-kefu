/// AI 引导流程页签（知识库页内，仅管理员可达）：
/// 名称/触发关键词/编号步骤/启用/排序/命中数维护，
/// 并展示效果统计（运行/完成/卡住/转人工/完成率/
/// 最常卡步与最近运行记录，服务端 v4.9.12 候选；
/// 无样本完成率明示暂无样本不拿 0 冒充）。
/// v0.35.0 候选对齐服务端 v4.9.19：每条流程可展开
/// 查看节点链（线性编号步骤无分支、note 照单展示，
/// 旧服务端无 nodeChain 明示）、保存前校验问题展示
/// （validateAiFlow，不过拦保存）、试运行面板
/// （dryRunAiFlow，标注「试运行，未发送」）。
/// 访客消息命中关键词时 AI 按编号步骤引导，优先于知识检索。
library;

import 'package:flutter/material.dart';

import '../api/actions.dart';
import '../api/api_client.dart';
import '../models/models.dart';
import '../theme/app_theme.dart';
import 'ai_flow_orchestration_widgets.dart';

class AiFlowsTab extends StatefulWidget {
  const AiFlowsTab({super.key, required this.api});
  final JuzhongApi api;
  @override
  State<AiFlowsTab> createState() => _AiFlowsTabState();
}

class _AiFlowsTabState extends State<AiFlowsTab> {
  List<AiFlow> _items = const [];
  AiFlowStats? _stats;
  String? _statsError;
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
      AiFlowStats? stats;
      String? statsError;
      try {
        stats = await widget.api.getAiFlowStats();
      } on ApiException catch (e) {
        statsError = e.message;
      } catch (e) {
        statsError = '加载流程效果统计失败：$e';
      }
      if (!mounted) return;
      setState(() {
        _items = items;
        _stats = stats;
        _statsError = statsError;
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

  void _openDryRun({int? flowId}) {
    showDialog<void>(
      context: context,
      builder: (ctx) => AiFlowDryRunDialog(
        api: widget.api,
        flows: _items,
        initialFlowId: flowId,
      ),
    );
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
            OutlinedButton.icon(
              onPressed: () => _openDryRun(),
              icon: const Icon(Icons.play_arrow_outlined, size: 18),
              label: const Text('试运行'),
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
                      return ExpansionTile(
                        tilePadding: const EdgeInsets.symmetric(horizontal: 16),
                        childrenPadding: const EdgeInsets.fromLTRB(
                          16,
                          0,
                          16,
                          12,
                        ),
                        expandedCrossAxisAlignment: CrossAxisAlignment.start,
                        title: Text(
                          f.name,
                          style: const TextStyle(fontWeight: FontWeight.w500),
                        ),
                        subtitle: Padding(
                          padding: const EdgeInsets.only(top: 4),
                          child: Text(
                            '关键词：${f.triggerKeywords.join('、')} · '
                            '${f.steps.length} 步 · 命中 ${f.hits} 次 · '
                            '排序 ${f.sortOrder} · ${f.enabled ? '启用' : '停用'}'
                            '${_statLine(f.id)}',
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
                              onPressed: () => _openDryRun(flowId: f.id),
                              child: const Text('试运行'),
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
                        children: [
                          if (f.nodeChain != null)
                            AiFlowNodeChainView(chain: f.nodeChain!)
                          else
                            const Text(
                              '暂无节点链数据（旧服务端未下发 nodeChain，'
                              '升级服务端 v4.9.19 后可见）',
                              style: TextStyle(
                                fontSize: 12,
                                color: AppColors.textHint,
                              ),
                            ),
                        ],
                      );
                    },
                  ),
                ),
        ),
        const SizedBox(height: 12),
        _statsPanel(),
      ],
    );
  }

  String _statLine(int flowId) {
    final st = _stats?.statFor(flowId);
    if (st == null) return '';
    final stuck = st.topStuckStep > 0 ? ' · 最常卡第 ${st.topStuckStep} 步' : '';
    final last = st.lastRunAt == null ? '' : ' · 最近运行 ${_fmt(st.lastRunAt!)}';
    return '\n运行 ${st.runs} · 完成 ${st.completed} · 卡住 ${st.stuck} · '
        '转人工 ${st.transferred} · 进行中 ${st.inProgress} · '
        '${st.completionRateLabel}$stuck$last';
  }

  static String _fmt(DateTime dt) {
    final l = dt.toLocal();
    String two(int v) => v.toString().padLeft(2, '0');
    return '${l.year}-${two(l.month)}-${two(l.day)} '
        '${two(l.hour)}:${two(l.minute)}';
  }

  Widget _statsPanel() {
    final stats = _stats;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: [
            const Text('流程效果统计', style: TextStyle(fontWeight: FontWeight.w600)),
            const SizedBox(height: 6),
            if (_statsError != null)
              Text(
                '效果统计暂不可用：$_statsError',
                style: const TextStyle(fontSize: 12, color: AppColors.danger),
              )
            else if (stats == null)
              const Text(
                '效果统计加载中…',
                style: TextStyle(fontSize: 12, color: AppColors.textHint),
              )
            else ...[
              Text(
                '总计：运行 ${stats.totalRuns} · 完成 ${stats.totalCompleted} · '
                '卡住 ${stats.totalStuck} · 转人工 ${stats.totalTransferred} · '
                '${stats.totalCompletionRateLabel}',
                style: const TextStyle(
                  fontSize: 12,
                  color: AppColors.textSecondary,
                ),
              ),
              const SizedBox(height: 6),
              if (stats.recentRuns.isEmpty)
                const Text(
                  '暂无运行记录（访客命中流程后开始记录）',
                  style: TextStyle(fontSize: 12, color: AppColors.textHint),
                )
              else
                SizedBox(
                  height: 132,
                  child: ListView.builder(
                    itemCount: stats.recentRuns.length,
                    itemBuilder: (context, i) {
                      final r = stats.recentRuns[i];
                      final when = r.createdAt == null
                          ? ''
                          : ' · ${_fmt(r.createdAt!)}';
                      final stuck = r.status == 'stuck' && r.stuckStep > 0
                          ? ' · 卡在第 ${r.stuckStep} 步'
                          : '';
                      return Padding(
                        padding: const EdgeInsets.symmetric(vertical: 2),
                        child: Text(
                          '${r.flowName} · 会话 #${r.conversationId} · '
                          '触发词「${r.matchedKeyword}」 · '
                          '第 ${r.currentStep}/${r.totalSteps} 步 · '
                          '${r.statusLabel}$stuck$when',
                          style: const TextStyle(fontSize: 12),
                        ),
                      );
                    },
                  ),
                ),
              if (stats.note.isNotEmpty) ...[
                const SizedBox(height: 6),
                Text(
                  stats.note,
                  style: const TextStyle(
                    fontSize: 12,
                    color: AppColors.textHint,
                  ),
                ),
              ],
            ],
          ],
        ),
      ),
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
  bool _validating = false;
  AiFlowValidation? _validation;
  String? _validationNote;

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

  /// 当前草稿值（不做本地拦截，校验口径认服务端
  /// validateAiFlow；本地只查排序范围）。
  ({String name, List<String> keywords, List<AiFlowStep> steps})
  _draftValues() {
    return (
      name: _name.text.trim(),
      keywords: _keywords.text
          .split(RegExp(r'[,，、\n]'))
          .map((e) => e.trim())
          .where((e) => e.isNotEmpty)
          .toList(),
      steps: _steps
          .map(
            (s) => AiFlowStep(
              title: s.title.text.trim(),
              body: s.body.text.trim(),
            ),
          )
          .toList(),
    );
  }

  static bool _isUnsupported(String message) =>
      message.contains('未知接口') || message.contains('未知动作');

  /// 保存前校验（validateAiFlow，仅管理员）：问题逐项
  /// 展示；旧服务端无此接口如实明示，返回 null。
  Future<AiFlowValidation?> _validate() async {
    final d = _draftValues();
    setState(() {
      _validating = true;
      _validationNote = null;
    });
    try {
      final r = await widget.api.validateAiFlow(
        name: d.name,
        triggerKeywords: d.keywords,
        steps: d.steps,
      );
      if (mounted) setState(() => _validation = r);
      return r;
    } on ApiException catch (e) {
      if (mounted) {
        setState(() {
          _validation = null;
          _validationNote = _isUnsupported(e.message)
              ? '当前服务端暂不支持保存前校验（需服务端 v4.9.19 起），'
                    '保存时仍按原有规则校验'
              : '保存前校验失败：${e.message}';
        });
      }
      return null;
    } catch (e) {
      if (mounted) {
        setState(() => _validationNote = '保存前校验失败：$e');
      }
      return null;
    } finally {
      if (mounted) setState(() => _validating = false);
    }
  }

  void _openDraftDryRun() {
    final d = _draftValues();
    // 草稿试运行服务端要求名称/关键词/步骤齐全，
    // 不齐先跑校验明示问题，不硬凑草稿。
    if (d.name.isEmpty ||
        d.keywords.isEmpty ||
        d.steps.every((s) => s.title.isEmpty && s.body.isEmpty)) {
      _validate();
      widget.onError('草稿未填完整，先看保存前校验问题');
      return;
    }
    showDialog<void>(
      context: context,
      builder: (ctx) => AiFlowDryRunDialog(
        api: widget.api,
        draft: (
          name: d.name,
          triggerKeywords: d.keywords,
          steps: d.steps
              .where((s) => s.title.isNotEmpty || s.body.isNotEmpty)
              .toList(),
        ),
      ),
    );
  }

  Future<void> _save() async {
    final d = _draftValues();
    final name = d.name;
    final keywords = d.keywords;
    final steps = d.steps
        .where((s) => s.title.isNotEmpty || s.body.isNotEmpty)
        .toList();
    final sortOrder = int.tryParse(_sortOrder.text.trim());
    if (sortOrder == null || sortOrder < 0 || sortOrder > 999) {
      return widget.onError('排序须为 0–999 的整数，越小越先匹配');
    }
    // 保存前先校验：有错误拦保存并逐项展示问题；
    // 旧服务端无校验接口时明示后按原规则保存，
    // 服务端 saveAiFlow 仍会拒绝坏流程并明示原因。
    final validation = await _validate();
    if (validation != null && !validation.valid) {
      widget.onError('保存前校验未通过，请按下方问题修正');
      return;
    }
    if (validation == null) {
      // 无校验结果（旧服务端/校验失败）：本地兜底
      // 基本规则，避免明显坏草稿直接提交。
      if (name.isEmpty) return widget.onError('流程名称不能为空');
      if (keywords.isEmpty || keywords.length > 20) {
        return widget.onError('触发关键词须为 1–20 个');
      }
      if (steps.isEmpty || steps.length > 20) {
        return widget.onError('引导步骤须为 1–20 步，每步至少填标题或说明');
      }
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
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                children: [
                  OutlinedButton.icon(
                    onPressed: _validating || _saving ? null : _validate,
                    icon: const Icon(Icons.fact_check_outlined, size: 16),
                    label: Text(_validating ? '校验中…' : '保存前校验'),
                  ),
                  OutlinedButton.icon(
                    onPressed: _saving ? null : _openDraftDryRun,
                    icon: const Icon(Icons.play_arrow_outlined, size: 16),
                    label: const Text('试运行草稿'),
                  ),
                ],
              ),
              if (_validationNote != null) ...[
                const SizedBox(height: 8),
                Text(
                  _validationNote!,
                  style: const TextStyle(
                    fontSize: 12,
                    color: AppColors.warningText,
                  ),
                ),
              ],
              if (_validation != null) ...[
                const SizedBox(height: 8),
                AiFlowValidationView(result: _validation!),
              ],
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
