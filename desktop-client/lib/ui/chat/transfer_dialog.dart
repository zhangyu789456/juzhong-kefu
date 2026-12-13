/// 会话转接面板：选技能组 → 选组内客服或进公共池；原因必填、摘要必填、
/// 待办选填（API.md §3.6 transferConversation：toGroup 与 toAgent
/// 至少填一个，目标不存在时服务端直接拒绝）。
library;

import 'package:flutter/material.dart';

import '../../api/api_client.dart';
import '../../models/skill_group.dart';
import '../../state/conversation_state.dart';
import '../../theme/app_theme.dart';

/// 弹出转接面板；成功发起返回 true，否则 null/false。
Future<bool?> showTransferDialog(
  BuildContext context,
  ConversationState state,
) {
  return showDialog<bool>(
    context: context,
    builder: (ctx) => _TransferDialog(state: state),
  );
}

class _TransferDialog extends StatefulWidget {
  const _TransferDialog({required this.state});

  final ConversationState state;

  @override
  State<_TransferDialog> createState() => _TransferDialogState();
}

class _TransferDialogState extends State<_TransferDialog> {
  String? _selectedGroup; // null = 不指定技能组
  String? _selectedAgent; // null = 进组内公共池
  final _reasonController = TextEditingController();
  final _summaryController = TextEditingController();
  final _todoController = TextEditingController();
  String? _error;
  bool _sending = false;

  @override
  void initState() {
    super.initState();
    // 摘要默认带入 AI 摘要或转人工原问题，客服可改。
    final conv = widget.state.selectedConversation;
    final preset = conv?.aiSummary.isNotEmpty == true
        ? conv!.aiSummary
        : conv?.handoffQuestion ?? '';
    _summaryController.text = preset;
  }

  @override
  void dispose() {
    _reasonController.dispose();
    _summaryController.dispose();
    _todoController.dispose();
    super.dispose();
  }

  List<SkillGroup> get _groups => widget.state.skillGroups;

  List<String> get _membersOfSelectedGroup {
    if (_selectedGroup == null) return const [];
    final g = _groups.where((g) => g.name == _selectedGroup).firstOrNull;
    return g?.members ?? const [];
  }

  Future<void> _submit() async {
    final reason = _reasonController.text.trim();
    final summary = _summaryController.text.trim();
    final todo = _todoController.text.trim();
    if (_selectedGroup == null && _selectedAgent == null) {
      setState(() => _error = '请选择技能组或目标客服（至少填一个）');
      return;
    }
    if (reason.isEmpty || reason.length > 200) {
      setState(() => _error = '转接原因必填（1–200 字）');
      return;
    }
    if (summary.isEmpty || summary.length > 500) {
      setState(() => _error = '交接摘要必填（1–500 字）');
      return;
    }
    setState(() {
      _error = null;
      _sending = true;
    });
    try {
      await widget.state.transferConversation(
        toGroup: _selectedGroup,
        toAgent: _selectedAgent,
        reason: reason,
        summary: summary,
        todo: todo.isEmpty ? null : todo,
      );
      if (!mounted) return;
      Navigator.of(context).pop(true);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final members = _membersOfSelectedGroup;
    return AlertDialog(
      title: const Text('转接会话'),
      content: SizedBox(
        width: 480,
        child: SingleChildScrollView(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              const Text(
                '技能组',
                style: TextStyle(fontSize: 13, fontWeight: FontWeight.w500),
              ),
              const SizedBox(height: 4),
              DropdownButtonFormField<String?>(
                initialValue: _selectedGroup,
                decoration: const InputDecoration(
                  hintText: '选择技能组（不选则只转给指定客服）',
                ),
                items: [
                  const DropdownMenuItem<String?>(
                    value: null,
                    child: Text('不指定技能组'),
                  ),
                  for (final g in _groups)
                    DropdownMenuItem<String?>(
                      value: g.name,
                      child: Text(
                        g.questionTypes.isEmpty
                            ? g.name
                            : '${g.name}（${g.questionTypes}）',
                      ),
                    ),
                ],
                onChanged: (v) => setState(() {
                  _selectedGroup = v;
                  _selectedAgent = null;
                }),
              ),
              const SizedBox(height: 12),
              const Text(
                '目标客服',
                style: TextStyle(fontSize: 13, fontWeight: FontWeight.w500),
              ),
              const SizedBox(height: 4),
              DropdownButtonFormField<String?>(
                initialValue: _selectedAgent,
                decoration: const InputDecoration(
                  hintText: '不选则进入组内公共池，由组内成员接手',
                ),
                items: [
                  const DropdownMenuItem<String?>(
                    value: null,
                    child: Text('进入公共池（组内成员接手）'),
                  ),
                  for (final m in members)
                    DropdownMenuItem<String?>(value: m, child: Text(m)),
                ],
                onChanged: (v) => setState(() => _selectedAgent = v),
              ),
              if (_selectedGroup != null && members.isEmpty)
                const Padding(
                  padding: EdgeInsets.only(top: 4),
                  child: Text(
                    '该技能组暂无成员，转接后进入公共池，全员可接。',
                    style: TextStyle(fontSize: 12, color: AppColors.textHint),
                  ),
                ),
              const SizedBox(height: 12),
              TextField(
                controller: _reasonController,
                maxLength: 200,
                decoration: const InputDecoration(
                  labelText: '转接原因（必填）',
                  hintText: '例如：需要售后专员处理退款',
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _summaryController,
                maxLines: 4,
                maxLength: 500,
                decoration: const InputDecoration(
                  labelText: '交接摘要（必填）',
                  hintText: '把已了解的情况、已给的答复写给接手人',
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _todoController,
                maxLength: 500,
                decoration: const InputDecoration(
                  labelText: '待办事项（选填）',
                  hintText: '接手人接下来要做的事',
                ),
              ),
              if (_error != null)
                Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: Text(
                    _error!,
                    style: const TextStyle(
                      fontSize: 13,
                      color: AppColors.danger,
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: _sending ? null : () => Navigator.of(context).pop(false),
          child: const Text('取消'),
        ),
        ElevatedButton(
          onPressed: _sending ? null : _submit,
          child: Text(_sending ? '提交中…' : '发起转接'),
        ),
      ],
    );
  }
}
