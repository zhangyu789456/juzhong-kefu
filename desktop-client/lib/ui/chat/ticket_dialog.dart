/// 从会话建工单：标题必填；描述为空时服务端自动带入 AI 摘要要点
///（API.md §3.10 saveTicket 备注），客户端不在此自行拼凑；
/// 优先级默认与会话优先级一致。
library;

import 'package:flutter/material.dart';

import '../../api/api_client.dart';
import '../../state/conversation_state.dart';
import '../../theme/app_theme.dart';

/// 弹出建工单弹窗；成功返回工单 id，否则 null。
Future<int?> showCreateTicketDialog(
  BuildContext context,
  ConversationState state,
) {
  return showDialog<int>(
    context: context,
    builder: (ctx) => _TicketDialog(state: state),
  );
}

class _TicketDialog extends StatefulWidget {
  const _TicketDialog({required this.state});

  final ConversationState state;

  @override
  State<_TicketDialog> createState() => _TicketDialogState();
}

class _TicketDialogState extends State<_TicketDialog> {
  late final TextEditingController _titleController;
  late final TextEditingController _descController;
  late final TextEditingController _contactController;
  String _priority = '普通';
  String? _error;
  bool _sending = false;

  static const _priorities = ['低', '普通', '高', '紧急'];

  @override
  void initState() {
    super.initState();
    final conv = widget.state.selectedConversation;
    _titleController = TextEditingController(
      text: conv == null ? '客户跟进' : '会话 #${conv.id} ${conv.visitorName} 跟进',
    );
    _descController = TextEditingController();
    _contactController = TextEditingController(text: conv?.contact ?? '');
    _priority = conv?.priority ?? '普通';
    if (!_priorities.contains(_priority)) _priority = '普通';
  }

  @override
  void dispose() {
    _titleController.dispose();
    _descController.dispose();
    _contactController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final title = _titleController.text.trim();
    if (title.isEmpty || title.length > 200) {
      setState(() => _error = '工单标题必填（1–200 字）');
      return;
    }
    setState(() {
      _error = null;
      _sending = true;
    });
    try {
      final id = await widget.state.createTicket(
        title: title,
        description: _descController.text.trim().isEmpty
            ? null
            : _descController.text.trim(),
        contact: _contactController.text.trim().isEmpty
            ? null
            : _contactController.text.trim(),
        priority: _priority,
      );
      if (!mounted) return;
      Navigator.of(context).pop(id);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('新建工单'),
      content: SizedBox(
        width: 480,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: _titleController,
                maxLength: 200,
                decoration: const InputDecoration(labelText: '标题（必填）'),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _descController,
                maxLines: 5,
                maxLength: 3000,
                decoration: const InputDecoration(
                  labelText: '问题描述（选填）',
                  hintText: '留空时服务端自动带入 AI 摘要要点',
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _contactController,
                maxLength: 80,
                decoration: const InputDecoration(labelText: '联系方式'),
              ),
              const SizedBox(height: 12),
              DropdownButtonFormField<String>(
                initialValue: _priority,
                decoration: const InputDecoration(labelText: '优先级'),
                items: [
                  for (final p in _priorities)
                    DropdownMenuItem(value: p, child: Text(p)),
                ],
                onChanged: (v) => setState(() => _priority = v ?? '普通'),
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
          onPressed: _sending ? null : () => Navigator.of(context).pop(),
          child: const Text('取消'),
        ),
        ElevatedButton(
          onPressed: _sending ? null : _submit,
          child: Text(_sending ? '提交中…' : '创建工单'),
        ),
      ],
    );
  }
}
