/// 工单自定义字段与未接来电回拨待办（客户端 v0.11.0 补齐）。
///
/// - 工单字段（服务端 v4.7.1）：全员可读、全档位可用；
///   定义维护仅管理员（文本/单选/数字、可必填、可停用，
///   最多 30 个）；填写在工单新建/编辑表单里，认工单
///   负责人权限，必填手工建单必须填写。
/// - 未接来电（服务端 v4.8.5）：访客来电未接通自动生成
///   待回拨；处理权限为管理员/接待快照本人/会话当前
///   接待人，无人指派任一客服可认领；联系方式非接待
///   客服服务端已脱敏。系统不自动拨号、不发短信，
///   回拨靠客服用自己的电话/会话联系访客。
library;

import 'package:flutter/material.dart';

import '../api/actions.dart';
import '../api/api_client.dart';
import '../models/models.dart';
import '../theme/app_theme.dart';

String _fmt(DateTime? dt) {
  if (dt == null) return '—';
  final l = dt.toLocal();
  String two(int n) => n.toString().padLeft(2, '0');
  return '${l.year}-${two(l.month)}-${two(l.day)} ${two(l.hour)}:${two(l.minute)}';
}

void _snack(BuildContext context, String message) {
  ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(message)));
}

Future<bool> _confirm(
  BuildContext context, {
  required String title,
  required String content,
  String confirmLabel = '确定',
  bool danger = false,
}) async {
  final ok = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: Text(title),
      content: Text(content),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(ctx).pop(false),
          child: const Text('取消'),
        ),
        ElevatedButton(
          onPressed: () => Navigator.of(ctx).pop(true),
          style: danger
              ? ElevatedButton.styleFrom(
                  backgroundColor: AppColors.danger,
                  foregroundColor: Colors.white,
                )
              : null,
          child: Text(confirmLabel),
        ),
      ],
    ),
  );
  return ok ?? false;
}

/// 工单自定义字段定义管理（v4.7.1）：全员可见，管理员
/// 可新建/编辑/停用/删除；普通客服只读并明示权限。
class TicketFieldDefsDialog extends StatefulWidget {
  const TicketFieldDefsDialog({
    super.key,
    required this.api,
    required this.isAdmin,
  });

  final JuzhongApi api;
  final bool isAdmin;

  @override
  State<TicketFieldDefsDialog> createState() => _TicketFieldDefsDialogState();
}

class _TicketFieldDefsDialogState extends State<TicketFieldDefsDialog> {
  List<TicketFieldDef> _defs = const [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final defs = await widget.api.listTicketFieldDefs();
      if (!mounted) return;
      setState(() {
        _defs = defs;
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
        _error = '加载失败：$e';
        _loading = false;
      });
    }
  }

  Future<void> _edit({TicketFieldDef? def}) async {
    final saved = await showDialog<bool>(
      context: context,
      builder: (ctx) => _TicketFieldDefEditorDialog(api: widget.api, def: def),
    );
    if (saved == true && mounted) {
      _snack(context, def == null ? '工单字段已创建' : '工单字段已保存');
      await _load();
    }
  }

  Future<void> _delete(TicketFieldDef def) async {
    final ok = await _confirm(
      context,
      title: '删除工单字段「${def.name}」？',
      content:
          '删除不可恢复，该字段在 ${def.valueCount} 张工单上的填写值会一并删除。'
          '只想暂停填写请改用停用，停用保留存量值展示与搜索。',
      confirmLabel: '删除',
      danger: true,
    );
    if (!ok || !mounted) return;
    try {
      final deleted = await widget.api.deleteTicketFieldDef(id: def.id);
      if (!mounted) return;
      _snack(context, '已删除字段「${def.name}」，连带删除 $deleted 条填写值');
      await _load();
    } on ApiException catch (e) {
      if (mounted) _snack(context, e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('工单自定义字段'),
      content: SizedBox(
        width: 560,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text(
              '订单号/产品型号/故障类型/保修状态等结构化信息记在这里，'
              '建单/编辑时填写，可必填、可按字段搜索。全档位可用；'
              '定义维护仅管理员。',
              style: TextStyle(fontSize: 12, color: AppColors.textHint),
            ),
            const SizedBox(height: 12),
            if (_loading)
              const Padding(
                padding: EdgeInsets.all(24),
                child: Center(child: CircularProgressIndicator()),
              )
            else if (_error != null)
              Text(_error!, style: const TextStyle(color: AppColors.danger))
            else if (_defs.isEmpty)
              const Padding(
                padding: EdgeInsets.all(24),
                child: Center(child: Text('还没有工单字段，管理员可新建')),
              )
            else
              Flexible(
                child: ListView.separated(
                  shrinkWrap: true,
                  itemCount: _defs.length,
                  separatorBuilder: (_, _) => const Divider(height: 1),
                  itemBuilder: (context, i) {
                    final d = _defs[i];
                    return ListTile(
                      dense: true,
                      title: Row(
                        children: [
                          Flexible(child: Text(d.name)),
                          const SizedBox(width: 6),
                          StatusChip(
                            kind: StatusKind.draft,
                            label: d.typeLabel,
                          ),
                          if (d.required) ...[
                            const SizedBox(width: 6),
                            const StatusChip(
                              kind: StatusKind.pending,
                              label: '必填',
                            ),
                          ],
                          if (!d.enabled) ...[
                            const SizedBox(width: 6),
                            const StatusChip(
                              kind: StatusKind.failed,
                              label: '已停用',
                            ),
                          ],
                        ],
                      ),
                      subtitle: Text(
                        '${d.type == 'select' ? '选项：${d.options.join(' / ')} · ' : ''}'
                        '已填 ${d.valueCount} 张工单',
                      ),
                      trailing: widget.isAdmin
                          ? Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                IconButton(
                                  icon: const Icon(Icons.edit_outlined, size: 18),
                                  tooltip: '编辑',
                                  onPressed: () => _edit(def: d),
                                ),
                                IconButton(
                                  icon: const Icon(
                                    Icons.delete_outline,
                                    size: 18,
                                  ),
                                  tooltip: '删除',
                                  onPressed: () => _delete(d),
                                ),
                              ],
                            )
                          : null,
                    );
                  },
                ),
              ),
            if (!widget.isAdmin)
              const Padding(
                padding: EdgeInsets.only(top: 8),
                child: Text(
                  '字段定义由管理员维护；你在建单/编辑工单时填写即可。',
                  style: TextStyle(fontSize: 12, color: AppColors.textHint),
                ),
              ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('关闭'),
        ),
        if (widget.isAdmin)
          ElevatedButton.icon(
            onPressed: _loading ? null : () => _edit(),
            icon: const Icon(Icons.add, size: 16),
            label: const Text('新建字段'),
          ),
      ],
    );
  }
}

class _TicketFieldDefEditorDialog extends StatefulWidget {
  const _TicketFieldDefEditorDialog({required this.api, this.def});

  final JuzhongApi api;
  final TicketFieldDef? def;

  @override
  State<_TicketFieldDefEditorDialog> createState() =>
      _TicketFieldDefEditorDialogState();
}

class _TicketFieldDefEditorDialogState
    extends State<_TicketFieldDefEditorDialog> {
  late final TextEditingController _name;
  late final TextEditingController _options;
  late String _type;
  late bool _required;
  late bool _enabled;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    final d = widget.def;
    _name = TextEditingController(text: d?.name ?? '');
    _options = TextEditingController(text: d?.options.join('\n') ?? '');
    _type = d?.type ?? 'text';
    _required = d?.required ?? false;
    _enabled = d?.enabled ?? true;
  }

  @override
  void dispose() {
    _name.dispose();
    _options.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final name = _name.text.trim();
    if (name.isEmpty) {
      _snack(context, '字段名称不能为空');
      return;
    }
    final options = _options.text
        .split(RegExp(r'[\n,，]'))
        .map((e) => e.trim())
        .where((e) => e.isNotEmpty)
        .toList();
    if (_type == 'select' && options.isEmpty) {
      _snack(context, '单选字段至少需要一个选项');
      return;
    }
    setState(() => _saving = true);
    try {
      await widget.api.saveTicketFieldDef(
        id: widget.def?.id,
        name: name,
        type: _type,
        options: _type == 'select' ? options : const [],
        required: _required,
        enabled: _enabled,
        sortOrder: widget.def?.sortOrder ?? 0,
      );
      if (!mounted) return;
      Navigator.of(context).pop(true);
    } on ApiException catch (e) {
      if (mounted) _snack(context, e.message);
    } catch (e) {
      if (mounted) _snack(context, '保存失败：$e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isNew = widget.def == null;
    return AlertDialog(
      title: Text(isNew ? '新建工单字段' : '编辑工单字段'),
      content: SizedBox(
        width: 440,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: _name,
                decoration: const InputDecoration(
                  labelText: '字段名称 *',
                  hintText: '如：订单号 / 故障类型 / 保修状态',
                ),
                maxLength: 30,
              ),
              const SizedBox(height: 8),
              DropdownButtonFormField<String>(
                key: ValueKey(_type),
                initialValue: _type,
                decoration: const InputDecoration(labelText: '字段类型'),
                items: const [
                  DropdownMenuItem(value: 'text', child: Text('文本')),
                  DropdownMenuItem(value: 'select', child: Text('单选')),
                  DropdownMenuItem(value: 'number', child: Text('数字')),
                ],
                onChanged: (v) {
                  if (v != null) setState(() => _type = v);
                },
              ),
              if (!isNew && (widget.def?.valueCount ?? 0) > 0)
                const Padding(
                  padding: EdgeInsets.only(top: 6),
                  child: Text(
                    '该字段已有工单填写值，服务端不允许修改类型、'
                    '不允许删除在用选项；可停用后新建字段。',
                    style: TextStyle(fontSize: 12, color: AppColors.textHint),
                  ),
                ),
              if (_type == 'select') ...[
                const SizedBox(height: 8),
                TextField(
                  controller: _options,
                  decoration: const InputDecoration(
                    labelText: '选项（每行一个）*',
                    hintText: '保修内\n保修外',
                  ),
                  maxLines: 4,
                ),
              ],
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('必填（客服手工建单必须填写）'),
                value: _required,
                onChanged: (v) => setState(() => _required = v),
              ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('启用（停用后不可新填，存量值保留展示）'),
                value: _enabled,
                onChanged: (v) => setState(() => _enabled = v),
              ),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: _saving ? null : () => Navigator.of(context).pop(false),
          child: const Text('取消'),
        ),
        ElevatedButton(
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

/// 未接来电回拨待办清单（v4.8.5）：待回拨最早在前，
/// 可切待回拨/已回拨/无需回拨/全部并搜索；处理时选
/// 已回拨或无需回拨并可留备注。权限服务端校验，
/// 他人指派的待办普通客服处理会被明示拒绝。
class MissedCallCallbacksDialog extends StatefulWidget {
  const MissedCallCallbacksDialog({
    super.key,
    required this.api,
    this.onOpenConversation,
  });

  final JuzhongApi api;

  /// 打开关联会话（工作台注入）；未注入只显示会话编号。
  final ValueChanged<int>? onOpenConversation;

  @override
  State<MissedCallCallbacksDialog> createState() =>
      _MissedCallCallbacksDialogState();
}

class _MissedCallCallbacksDialogState extends State<MissedCallCallbacksDialog> {
  String _status = 'pending';
  final _search = TextEditingController();
  MissedCallCallbacksResult? _result;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final r = await widget.api.listMissedCallCallbacks(
        status: _status,
        search: _search.text.trim(),
      );
      if (!mounted) return;
      setState(() {
        _result = r;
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
        _error = '加载失败：$e';
        _loading = false;
      });
    }
  }

  Future<void> _handle(MissedCallCallback item, String outcome) async {
    final noteController = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(outcome == 'done' ? '标记已回拨' : '标记无需回拨'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              '访客 ${item.visitorName.isEmpty ? '（未留名）' : item.visitorName}'
              '${item.contact.isEmpty ? '未留联系方式，只能在会话里回复' : '联系方式 ${item.contact}'}。'
              '系统不自动拨号、不发短信，请用自己的电话或会话联系访客后标记。',
              style: const TextStyle(fontSize: 13),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: noteController,
              decoration: const InputDecoration(
                labelText: '处理备注（可选，敏感号码自动打码）',
              ),
              maxLength: 500,
              maxLines: 2,
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('取消'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('确定'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    try {
      final r = await widget.api.handleMissedCallCallback(
        id: item.id,
        outcome: outcome,
        note: noteController.text.trim(),
      );
      if (!mounted) return;
      _snack(
        context,
        r.changed
            ? '已标记${outcome == 'done' ? '已回拨' : '无需回拨'}'
            : '该待办此前已处理，未重复变更',
      );
      await _load();
    } on ApiException catch (e) {
      if (mounted) _snack(context, e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final r = _result;
    return AlertDialog(
      title: const Text('未接来电回拨待办'),
      content: SizedBox(
        width: 640,
        height: 520,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              r == null
                  ? '访客来电没接通自动生成待办，先来先回拨；超 1 小时标逾期。'
                  : '待回拨 ${r.pendingCount} · 逾期 ${r.overdueCount} · '
                        '指派给我 ${r.mineCount} · 已回拨 ${r.doneCount} · '
                        '无需回拨 ${r.dismissedCount}'
                        '${r.truncated ? '（仅显示前 ${r.limit} 条）' : ''}',
              style: const TextStyle(fontSize: 12, color: AppColors.textHint),
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                SegmentedButton<String>(
                  segments: const [
                    ButtonSegment(value: 'pending', label: Text('待回拨')),
                    ButtonSegment(value: 'done', label: Text('已回拨')),
                    ButtonSegment(value: 'dismissed', label: Text('无需回拨')),
                    ButtonSegment(value: 'all', label: Text('全部')),
                  ],
                  selected: {_status},
                  onSelectionChanged: (v) {
                    setState(() => _status = v.first);
                    _load();
                  },
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: TextField(
                    controller: _search,
                    decoration: const InputDecoration(
                      hintText: '搜索访客名 / 联系方式 / 接待客服',
                      prefixIcon: Icon(Icons.search, size: 18),
                      isDense: true,
                    ),
                    onSubmitted: (_) => _load(),
                  ),
                ),
                IconButton(
                  icon: const Icon(Icons.refresh, size: 18),
                  tooltip: '刷新',
                  onPressed: _load,
                ),
              ],
            ),
            const SizedBox(height: 10),
            Expanded(
              child: _loading
                  ? const Center(child: CircularProgressIndicator())
                  : _error != null
                  ? Center(
                      child: Text(
                        _error!,
                        style: const TextStyle(color: AppColors.danger),
                      ),
                    )
                  : (r == null || r.items.isEmpty)
                  ? const Center(child: Text('暂无未接来电待办'))
                  : ListView.separated(
                      itemCount: r.items.length,
                      separatorBuilder: (_, _) => const Divider(height: 1),
                      itemBuilder: (context, i) => _buildItem(r.items[i]),
                    ),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('关闭'),
        ),
      ],
    );
  }

  Widget _buildItem(MissedCallCallback item) {
    final pending = item.status == 'pending';
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  '${item.visitorName.isEmpty ? '访客' : item.visitorName}'
                  ' · ${item.callTypeLabel}来电${item.reasonLabel}'
                  '${item.repeatCount > 1 ? ' · 未接 ${item.repeatCount} 次' : ''}',
                  style: const TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w500,
                  ),
                ),
              ),
              if (item.overdue)
                const Padding(
                  padding: EdgeInsets.only(right: 6),
                  child: StatusChip(kind: StatusKind.failed, label: '逾期'),
                ),
              StatusChip(
                kind: pending
                    ? StatusKind.pending
                    : item.status == 'done'
                    ? StatusKind.success
                    : StatusKind.draft,
                label: item.statusLabel,
              ),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            '${item.contact.isEmpty ? '未留联系方式，只能在会话里回复' : '联系方式 ${item.contact}'}'
            ' · ${item.assigneeName.isEmpty ? '公共池（任一客服可认领）' : '指派 ${item.assigneeName} 回拨'}'
            ' · 会话 #${item.conversationId}'
            '${pending ? ' · 已等待 ${item.waitingMinutes} 分钟' : ''}'
            ' · ${_fmt(item.createdAt)}',
            style: const TextStyle(fontSize: 12, color: AppColors.textHint),
          ),
          if (!pending)
            Text(
              '处理人 ${item.handledBy.isEmpty ? '系统' : item.handledBy}'
              ' · ${_fmt(item.handledAt)}'
              '${item.note.isEmpty ? '' : ' · 备注：${item.note}'}',
              style: const TextStyle(fontSize: 12, color: AppColors.textHint),
            ),
          if (pending || widget.onOpenConversation != null)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Wrap(
                spacing: 8,
                children: [
                  if (widget.onOpenConversation != null)
                    OutlinedButton(
                      onPressed: () {
                        Navigator.of(context).pop();
                        widget.onOpenConversation!(item.conversationId);
                      },
                      child: const Text('打开会话'),
                    ),
                  if (pending) ...[
                    ElevatedButton(
                      onPressed: () => _handle(item, 'done'),
                      child: const Text('已回拨'),
                    ),
                    OutlinedButton(
                      onPressed: () => _handle(item, 'dismissed'),
                      child: const Text('无需回拨'),
                    ),
                  ],
                ],
              ),
            ),
        ],
      ),
    );
  }
}
