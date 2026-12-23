/// 触发器页（API.md §3.12）。
///
/// - 规则管理：listTriggerRules / createTriggerRule / updateTriggerRule /
///   deleteTriggerRule / moveTriggerRule；事件多选与条件/动作动态行；
///   仅管理员可新建、修改、删除与调整顺序（普通客服只读规则与日志）。
/// - 执行日志：listTriggerLogs（按规则/会话/状态筛选、清空二次确认
///   clearTriggerLogs，管理员）。
/// - 宏管理入口在设置页由登录与设置同事做，本页只做执行侧的
///   展示说明，不重复做宏管理；执行宏时复用 JuzhongApi.executeMacro
///   （回复 → 打标签 → 指派 → 改状态，宏回复计入 SLA 首次响应）。
///
/// 配置类接口不轮询，进入页面与写操作后拉取。
library;

import 'package:flutter/material.dart';

import '../api/actions.dart';
import '../api/api_client.dart';
import '../models/models.dart';
import '../theme/app_theme.dart';

String _fmtDateTime(DateTime? dt) {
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

/// 触发器事件（API.md §3.12）：4 个。
const _triggerEvents = {
  'message_received': '收到访客消息',
  'conversation_created': '新会话创建',
  'handoff': '转人工',
  'wait_timeout': '等待超时',
};

/// 触发器条件类型。
const _conditionTypes = {
  'keyword': '消息含关键词',
  'channel': '渠道',
  'tag': '客户标签',
  'customer_type': '客户类型',
  'wait_minutes': '等待超过 N 分钟',
  'status': '会话状态',
  'source_page': '来源页面含文字',
};

/// 触发器动作类型。
const _actionTypes = {
  'auto_reply': '自动回复',
  'add_tags': '打标签',
  'assign_agent': '指派客服',
  'assign_group': '指派技能组',
  'transfer_group': '转组（走接手流程）',
  'create_ticket': '建工单',
  'set_priority': '设会话优先级',
  'internal_note': '发内部提醒',
};

const _priorities = ['低', '普通', '高', '紧急'];

String _conditionSummary(TriggerCondition c) {
  final label = _conditionTypes[c.type] ?? c.type;
  return switch (c.type) {
    'keyword' => '$label：${c.keywords.join('、')}',
    'channel' => '$label：${c.channels.join('、')}',
    'tag' => '$label：${c.tags.join('、')}',
    'customer_type' => '$label：${c.value == 'returning' ? '老客户' : '首次客户'}',
    'wait_minutes' => '$label：${c.minutes ?? 0} 分钟',
    'status' => '$label：${c.statuses.join('、')}',
    'source_page' => '$label：${c.contains}',
    _ => label,
  };
}

String _actionSummary(TriggerAction a) {
  final label = _actionTypes[a.type] ?? a.type;
  return switch (a.type) {
    'auto_reply' => '$label：${a.body}',
    'add_tags' => '$label：${a.tags.join('、')}',
    'assign_agent' => '$label：${a.agent}',
    'assign_group' => '$label：${a.group}',
    'transfer_group' => '$label：${a.group}',
    'create_ticket' => '$label：${a.title}（${a.priority}）',
    'set_priority' => '$label：${a.priority}',
    'internal_note' => '$label：${a.text}',
    _ => label,
  };
}

/// 主按钮样式：像素参考主按钮高 46–52px，取 48px（DESIGN-SYSTEM
/// 的按钮默认 36px 只适用于次要按钮；ElevatedButton 均为主要操作）。
ButtonStyle _primaryButtonStyle() =>
    ElevatedButton.styleFrom(minimumSize: const Size(0, 48));

class TriggersPage extends StatefulWidget {
  const TriggersPage({super.key, required this.api, required this.isAdmin});

  /// 服务端动作封装（由工作台注入）。
  final JuzhongApi api;

  /// 是否为管理员（仅管理员可新建/修改/删除规则、调整顺序、清空日志）。
  final bool isAdmin;

  @override
  State<TriggersPage> createState() => _TriggersPageState();
}

class _TriggersPageState extends State<TriggersPage>
    with SingleTickerProviderStateMixin {
  late final TabController _tabs;

  @override
  void initState() {
    super.initState();
    _tabs = TabController(length: 2, vsync: this);
  }

  @override
  void dispose() {
    _tabs.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.all(24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              const Text(
                '触发器',
                style: TextStyle(fontSize: 20, fontWeight: FontWeight.w600),
              ),
              const SizedBox(width: 12),
              if (!widget.isAdmin)
                const Text(
                  '仅管理员可新建、修改、删除规则与调整顺序；规则与执行日志全员可读',
                  style: TextStyle(fontSize: 12, color: AppColors.textHint),
                ),
            ],
          ),
          const SizedBox(height: 16),
          TabBar(
            controller: _tabs,
            isScrollable: true,
            tabAlignment: TabAlignment.start,
            labelColor: AppColors.primary,
            unselectedLabelColor: AppColors.textSecondary,
            indicatorColor: AppColors.primary,
            tabs: const [
              Tab(text: '规则'),
              Tab(text: '执行日志'),
            ],
          ),
          const SizedBox(height: 16),
          Expanded(
            child: TabBarView(
              controller: _tabs,
              children: [
                _TriggerRulesTab(api: widget.api, isAdmin: widget.isAdmin),
                _TriggerLogsTab(api: widget.api, isAdmin: widget.isAdmin),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

// ==================== 规则 ====================

class _TriggerRulesTab extends StatefulWidget {
  const _TriggerRulesTab({required this.api, required this.isAdmin});

  final JuzhongApi api;
  final bool isAdmin;

  @override
  State<_TriggerRulesTab> createState() => _TriggerRulesTabState();
}

class _TriggerRulesTabState extends State<_TriggerRulesTab> {
  List<TriggerRule> _rules = [];
  bool _loading = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final rules = await widget.api.listTriggerRules();
      if (!mounted) return;
      setState(() {
        _rules = rules;
        _error = null;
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
        _error = '加载触发器规则失败：$e';
        _loading = false;
      });
    }
  }

  Future<void> _toggleEnabled(TriggerRule rule, bool enabled) async {
    try {
      await widget.api.updateTriggerRule(
        id: rule.id,
        name: rule.name,
        events: rule.events,
        conditions: rule.conditions,
        actions: rule.actions,
        enabled: enabled,
        matchMode: rule.matchMode,
      );
      _load();
    } on ApiException catch (e) {
      if (!mounted) return;
      _snack(context, e.message);
    }
  }

  Future<void> _move(TriggerRule rule, String direction) async {
    try {
      await widget.api.moveTriggerRule(id: rule.id, direction: direction);
      _load();
    } on ApiException catch (e) {
      if (!mounted) return;
      _snack(context, e.message);
    }
  }

  Future<void> _delete(TriggerRule rule) async {
    final ok = await _confirm(
      context,
      title: '删除触发器规则',
      content: '确定删除规则「${rule.name}」吗？执行日志会保留（规则名以快照形式在日志里）。',
      confirmLabel: '删除',
      danger: true,
    );
    if (!ok) return;
    try {
      await widget.api.deleteTriggerRule(id: rule.id);
      if (!mounted) return;
      _snack(context, '触发器规则已删除');
      _load();
    } on ApiException catch (e) {
      if (!mounted) return;
      _snack(context, e.message);
    }
  }

  void _openEditor({TriggerRule? rule}) {
    showDialog<void>(
      context: context,
      builder: (ctx) => _TriggerRuleEditorDialog(
        api: widget.api,
        rule: rule,
        onSaved: () {
          _snack(context, rule == null ? '触发器规则已创建' : '触发器规则已保存');
          _load();
        },
        onError: (msg) => _snack(context, msg),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            const Text(
              '触发器规则',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
            ),
            const SizedBox(width: 8),
            const Text(
              '按顺序执行；事件触发后按匹配模式判断条件，逐动作执行',
              style: TextStyle(fontSize: 12, color: AppColors.textHint),
            ),
            const Spacer(),
            OutlinedButton.icon(
              onPressed: _load,
              icon: const Icon(Icons.refresh, size: 16),
              label: const Text('刷新'),
            ),
            const SizedBox(width: 8),
            ElevatedButton.icon(
              style: _primaryButtonStyle(),
              onPressed: widget.isAdmin ? () => _openEditor() : null,
              icon: const Icon(Icons.add, size: 16),
              label: const Text('新建规则'),
            ),
          ],
        ),
        const SizedBox(height: 12),
        Expanded(
          child: _loading && _rules.isEmpty
              ? const Card(child: Center(child: CircularProgressIndicator()))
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
              : _rules.isEmpty
              ? const Card(
                  child: Center(
                    child: Text(
                      '暂无触发器规则',
                      style: TextStyle(color: AppColors.textHint),
                    ),
                  ),
                )
              : Card(
                  child: ListView.separated(
                    itemCount: _rules.length,
                    separatorBuilder: (_, _) =>
                        const Divider(height: 1, indent: 16, endIndent: 16),
                    itemBuilder: (context, i) {
                      final rule = _rules[i];
                      final isFirst = i == 0;
                      final isLast = i == _rules.length - 1;
                      return Padding(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 16,
                          vertical: 12,
                        ),
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    children: [
                                      Expanded(
                                        child: Text(
                                          rule.name,
                                          style: const TextStyle(
                                            fontSize: 14,
                                            fontWeight: FontWeight.w500,
                                          ),
                                        ),
                                      ),
                                      StatusChip(
                                        kind: rule.enabled
                                            ? StatusKind.success
                                            : StatusKind.draft,
                                        label: rule.enabled ? '启用' : '停用',
                                      ),
                                      const SizedBox(width: 6),
                                      StatusChip(
                                        kind: StatusKind.inProgress,
                                        label: rule.matchMode == 'any'
                                            ? '任一满足'
                                            : '全部满足',
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 6),
                                  Wrap(
                                    spacing: 6,
                                    children: rule.events
                                        .map(
                                          (e) => StatusChip(
                                            kind: StatusKind.draft,
                                            label: _triggerEvents[e] ?? e,
                                          ),
                                        )
                                        .toList(),
                                  ),
                                  const SizedBox(height: 6),
                                  for (final c in rule.conditions)
                                    Text(
                                      '条件：${_conditionSummary(c)}',
                                      style: const TextStyle(
                                        fontSize: 12,
                                        color: AppColors.textSecondary,
                                      ),
                                    ),
                                  for (final a in rule.actions)
                                    Text(
                                      '动作：${_actionSummary(a)}',
                                      style: const TextStyle(
                                        fontSize: 12,
                                        color: AppColors.textSecondary,
                                      ),
                                    ),
                                ],
                              ),
                            ),
                            const SizedBox(width: 12),
                            Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    IconButton(
                                      icon: const Icon(
                                        Icons.arrow_upward,
                                        size: 18,
                                      ),
                                      onPressed: widget.isAdmin && !isFirst
                                          ? () => _move(rule, 'up')
                                          : null,
                                      tooltip: '上移（先执行）',
                                    ),
                                    IconButton(
                                      icon: const Icon(
                                        Icons.arrow_downward,
                                        size: 18,
                                      ),
                                      onPressed: widget.isAdmin && !isLast
                                          ? () => _move(rule, 'down')
                                          : null,
                                      tooltip: '下移',
                                    ),
                                    Switch(
                                      value: rule.enabled,
                                      onChanged: widget.isAdmin
                                          ? (v) => _toggleEnabled(rule, v)
                                          : null,
                                    ),
                                  ],
                                ),
                                Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    TextButton(
                                      onPressed: widget.isAdmin
                                          ? () => _openEditor(rule: rule)
                                          : null,
                                      child: const Text('编辑'),
                                    ),
                                    TextButton(
                                      onPressed: widget.isAdmin
                                          ? () => _delete(rule)
                                          : null,
                                      child: const Text(
                                        '删除',
                                        style: TextStyle(
                                          color: AppColors.danger,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ],
                            ),
                          ],
                        ),
                      );
                    },
                  ),
                ),
        ),
        const SizedBox(height: 16),
        const _MacroInfoCard(),
      ],
    );
  }
}

/// 宏执行侧展示说明：宏管理在设置页，本页不重复做。
class _MacroInfoCard extends StatelessWidget {
  const _MacroInfoCard();

  @override
  Widget build(BuildContext context) {
    return Card(
      child: const Padding(
        padding: EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              '宏（快捷操作）',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
            ),
            SizedBox(height: 8),
            Text(
              '宏由管理员在「设置」中维护（新建/修改/删除），全员可在会话中执行。执行时一键多步：回复 → 打标签（去重合并） → 指派 → 改状态；宏回复计入 SLA 首次响应。\n'
              '执行入口在会话窗口内，执行结果会返回已应用的步骤说明。',
              style: TextStyle(fontSize: 14, color: AppColors.textSecondary),
            ),
          ],
        ),
      ),
    );
  }
}

// ==================== 规则编辑器 ====================

/// 条件编辑行（动态行：类型决定值编辑器）。
class _ConditionDraft {
  String type;
  String text; // 逗号分隔列表 / 来源页面文字 / 客户类型值
  int minutes;
  String customerType;

  _ConditionDraft({
    this.type = 'keyword',
    this.text = '',
    this.minutes = 10,
    this.customerType = 'first',
  });

  factory _ConditionDraft.fromModel(TriggerCondition c) {
    return switch (c.type) {
      'keyword' => _ConditionDraft(type: c.type, text: c.keywords.join('，')),
      'channel' => _ConditionDraft(type: c.type, text: c.channels.join('，')),
      'tag' => _ConditionDraft(type: c.type, text: c.tags.join('，')),
      'customer_type' => _ConditionDraft(type: c.type, customerType: c.value),
      'wait_minutes' => _ConditionDraft(type: c.type, minutes: c.minutes ?? 10),
      'status' => _ConditionDraft(type: c.type, text: c.statuses.join('，')),
      'source_page' => _ConditionDraft(type: c.type, text: c.contains),
      _ => _ConditionDraft(type: c.type),
    };
  }

  List<String> get _list => text
      .split(RegExp(r'[,，]'))
      .map((s) => s.trim())
      .where((s) => s.isNotEmpty)
      .toList();

  TriggerCondition toModel() => switch (type) {
    'keyword' => TriggerCondition.keyword(_list),
    'channel' => TriggerCondition.channel(_list),
    'tag' => TriggerCondition.tag(_list),
    'customer_type' => TriggerCondition.customerType(customerType),
    'wait_minutes' => TriggerCondition.waitMinutes(minutes),
    'status' => TriggerCondition.status(_list),
    'source_page' => TriggerCondition.sourcePage(text.trim()),
    _ => TriggerCondition(type: type),
  };

  String? validate() {
    switch (type) {
      case 'keyword':
      case 'channel':
      case 'tag':
      case 'status':
        if (_list.isEmpty) return '请填写至少一个值（多个用逗号分隔）';
      case 'source_page':
        if (text.trim().isEmpty) return '请填写来源页面包含的文字';
      case 'wait_minutes':
        if (minutes < 1 || minutes > 1440) return '等待分钟数须在 1–1440 之间';
    }
    return null;
  }
}

/// 动作编辑行（动态行：类型决定值编辑器）。
class _ActionDraft {
  String type;
  String body; // auto_reply 正文 / internal_note 文本
  String text; // 逗号分隔标签（add_tags）
  String agent;
  String group;
  String title;
  String priority;
  String description;

  _ActionDraft({
    this.type = 'auto_reply',
    this.body = '',
    this.text = '',
    this.agent = '',
    this.group = '',
    this.title = '',
    this.priority = '普通',
    this.description = '',
  });

  factory _ActionDraft.fromModel(TriggerAction a) {
    return switch (a.type) {
      'auto_reply' => _ActionDraft(type: a.type, body: a.body),
      'add_tags' => _ActionDraft(type: a.type, text: a.tags.join('，')),
      'assign_agent' => _ActionDraft(type: a.type, agent: a.agent),
      'assign_group' => _ActionDraft(type: a.type, group: a.group),
      'transfer_group' => _ActionDraft(type: a.type, group: a.group),
      'create_ticket' => _ActionDraft(
        type: a.type,
        title: a.title,
        priority: a.priority,
        description: a.description,
      ),
      'set_priority' => _ActionDraft(type: a.type, priority: a.priority),
      'internal_note' => _ActionDraft(type: a.type, body: a.text),
      _ => _ActionDraft(type: a.type),
    };
  }

  List<String> get _tags => text
      .split(RegExp(r'[,，]'))
      .map((s) => s.trim())
      .where((s) => s.isNotEmpty)
      .toList();

  TriggerAction toModel() => switch (type) {
    'auto_reply' => TriggerAction.autoReply(body),
    'add_tags' => TriggerAction.addTags(_tags),
    'assign_agent' => TriggerAction.assignAgent(agent),
    'assign_group' => TriggerAction.assignGroup(group),
    'transfer_group' => TriggerAction.transferGroup(group),
    'create_ticket' => TriggerAction.createTicket(
      title: title,
      priority: priority,
      description: description,
    ),
    'set_priority' => TriggerAction.setPriority(priority),
    'internal_note' => TriggerAction.internalNote(body),
    _ => TriggerAction(type: type),
  };

  String? validate() {
    switch (type) {
      case 'auto_reply':
        if (body.trim().isEmpty) return '请填写自动回复内容';
      case 'add_tags':
        if (_tags.isEmpty) return '请填写至少一个标签';
      case 'assign_agent':
        if (agent.trim().isEmpty) return '请填写指派客服姓名';
      case 'assign_group':
      case 'transfer_group':
        if (group.trim().isEmpty) return '请填写技能组名';
      case 'create_ticket':
        if (title.trim().isEmpty) return '请填写工单标题';
      case 'internal_note':
        if (body.trim().isEmpty) return '请填写内部提醒内容';
    }
    return null;
  }
}

class _TriggerRuleEditorDialog extends StatefulWidget {
  const _TriggerRuleEditorDialog({
    required this.api,
    required this.rule,
    required this.onSaved,
    required this.onError,
  });

  final JuzhongApi api;
  final TriggerRule? rule;
  final VoidCallback onSaved;
  final ValueChanged<String> onError;

  @override
  State<_TriggerRuleEditorDialog> createState() =>
      _TriggerRuleEditorDialogState();
}

class _TriggerRuleEditorDialogState extends State<_TriggerRuleEditorDialog> {
  late final TextEditingController _name;
  late bool _enabled;
  late String _matchMode;
  late final Set<String> _events;
  late final List<_ConditionDraft> _conditions;
  late final List<_ActionDraft> _actions;
  bool _saving = false;
  bool _previewing = false;
  TriggerPreviewResult? _preview;
  String _previewSnapshot = '';

  @override
  void initState() {
    super.initState();
    final r = widget.rule;
    _name = TextEditingController(text: r?.name ?? '');
    _enabled = r?.enabled ?? true;
    _matchMode = r?.matchMode ?? 'all';
    _events = {...(r?.events ?? const <String>[])};
    _conditions = (r?.conditions ?? const <TriggerCondition>[])
        .map(_ConditionDraft.fromModel)
        .toList();
    _actions = (r?.actions ?? const <TriggerAction>[])
        .map(_ActionDraft.fromModel)
        .toList();
    if (_conditions.isEmpty) _conditions.add(_ConditionDraft());
    if (_actions.isEmpty) _actions.add(_ActionDraft());
  }

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  String? _validateDraft() {
    if (_name.text.trim().isEmpty) return '规则名不能为空';
    if (_events.isEmpty) return '请至少选择一个触发事件';
    if (_conditions.isEmpty || _conditions.length > 10) return '条件须为 1–10 条';
    if (_actions.isEmpty || _actions.length > 10) return '动作须为 1–10 条';
    for (final c in _conditions) {
      final err = c.validate();
      if (err != null) return '条件有误：$err';
    }
    for (final a in _actions) {
      final err = a.validate();
      if (err != null) return '动作有误：$err';
    }
    return null;
  }

  String _draftSnapshot() => [
    _name.text.trim(),
    '$_enabled',
    _matchMode,
    (_events.toList()..sort()).join(','),
    _conditions.map((c) => c.toModel().toJson().toString()).join('|'),
    _actions.map((a) => a.toModel().toJson().toString()).join('|'),
  ].join('#');

  /// 试运行（仅管理员、专业版）：零副作用，不保存规则。
  Future<void> _previewRun() async {
    final err = _validateDraft();
    if (err != null) {
      widget.onError(err);
      return;
    }
    setState(() => _previewing = true);
    try {
      final r = await widget.api.previewTriggerRule(
        excludeId: widget.rule?.id,
        name: _name.text.trim(),
        events: _events.toList(),
        conditions: _conditions.map((c) => c.toModel()).toList(),
        actions: _actions.map((a) => a.toModel()).toList(),
        enabled: _enabled,
        matchMode: _matchMode,
      );
      if (!mounted) return;
      setState(() {
        _preview = r;
        _previewSnapshot = _draftSnapshot();
      });
    } on ApiException catch (e) {
      if (mounted) widget.onError(e.message);
    } catch (e) {
      if (mounted) widget.onError('试运行失败：$e');
    } finally {
      if (mounted) setState(() => _previewing = false);
    }
  }

  Future<void> _save() async {
    final err = _validateDraft();
    if (err != null) {
      widget.onError(err);
      return;
    }
    final name = _name.text.trim();
    final events = _events.toList();
    final conditions = _conditions.map((c) => c.toModel()).toList();
    final actions = _actions.map((a) => a.toModel()).toList();
    setState(() => _saving = true);
    try {
      if (widget.rule == null) {
        await widget.api.createTriggerRule(
          name: name,
          events: events,
          conditions: conditions,
          actions: actions,
          enabled: _enabled,
          matchMode: _matchMode,
        );
      } else {
        await widget.api.updateTriggerRule(
          id: widget.rule!.id,
          name: name,
          events: events,
          conditions: conditions,
          actions: actions,
          enabled: _enabled,
          matchMode: _matchMode,
        );
      }
      if (!mounted) return;
      Navigator.of(context).pop();
      widget.onSaved();
    } on ApiException catch (e) {
      if (!mounted) return;
      widget.onError(e.message);
    } catch (e) {
      if (!mounted) return;
      widget.onError('保存失败：$e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Widget _previewPanel(TriggerPreviewResult r) {
    final stale = _previewSnapshot != _draftSnapshot();
    return Container(
      margin: const EdgeInsets.only(top: 12),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppColors.pageBg,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            '试运行结果：最近 ${r.scanned} 个真实会话（共 ${r.totalConversations} 个，'
            '只模拟最近 ${r.sampleLimit} 个，演示会话排除）命中 ${r.matched} 个。'
            '零副作用：不发消息、不打标签、不指派、不建工单、不写日志、不保存规则。',
            style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
          ),
          if (stale)
            const Padding(
              padding: EdgeInsets.only(top: 6),
              child: Text(
                '表单已改动，以下结果已过期，请重新试运行。',
                style: TextStyle(fontSize: 12, color: AppColors.danger),
              ),
            ),
          for (final c in r.conditionStats)
            Text(
              '条件「${c.label}」命中 ${c.hit} 个',
              style: const TextStyle(fontSize: 12),
            ),
          if (r.actionSummaries.isNotEmpty)
            Text(
              '命中后将执行：${r.actionSummaries.join('；')}',
              style: const TextStyle(fontSize: 12),
            ),
          for (final w in r.warnings)
            Text(
              '警告：$w',
              style: const TextStyle(fontSize: 12, color: AppColors.danger),
            ),
          for (final sm in r.samples)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                '样本 #${sm.conversationId} ${sm.visitorName} · ${sm.channel} · ${sm.status}'
                '${sm.lastVisitorMessage.isEmpty ? '' : ' · 「${sm.lastVisitorMessage}」'}'
                ' · 命中 ${sm.matchedConditions.join('、')}',
                style: const TextStyle(
                  fontSize: 12,
                  color: AppColors.textSecondary,
                ),
              ),
            ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text(widget.rule == null ? '新建触发器规则' : '编辑触发器规则'),
      content: SizedBox(
        width: 640,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              TextField(
                controller: _name,
                decoration: const InputDecoration(labelText: '规则名 *'),
                maxLength: 60,
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  Switch(
                    value: _enabled,
                    onChanged: (v) => setState(() => _enabled = v),
                  ),
                  const Text('启用', style: TextStyle(fontSize: 14)),
                  const SizedBox(width: 24),
                  Expanded(
                    child: DropdownButtonFormField<String>(
                      key: ValueKey(_matchMode),
                      initialValue: _matchMode,
                      decoration: const InputDecoration(labelText: '条件匹配模式'),
                      items: const [
                        DropdownMenuItem(value: 'all', child: Text('全部满足')),
                        DropdownMenuItem(value: 'any', child: Text('任一满足')),
                      ],
                      onChanged: (v) {
                        if (v != null) setState(() => _matchMode = v);
                      },
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 16),
              const Text(
                '触发事件（多选，至少 1 个）',
                style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
              ),
              Wrap(
                spacing: 8,
                children: _triggerEvents.entries.map((e) {
                  final checked = _events.contains(e.key);
                  return FilterChip(
                    label: Text(e.value),
                    selected: checked,
                    onSelected: (v) {
                      setState(() {
                        if (v) {
                          _events.add(e.key);
                        } else {
                          _events.remove(e.key);
                        }
                      });
                    },
                  );
                }).toList(),
              ),
              const SizedBox(height: 16),
              _SectionHeader(
                title: '条件（1–10 条）',
                onAdd: _conditions.length >= 10
                    ? null
                    : () => setState(() => _conditions.add(_ConditionDraft())),
              ),
              for (var i = 0; i < _conditions.length; i++)
                _ConditionRow(
                  draft: _conditions[i],
                  onChanged: () => setState(() {}),
                  onDelete: _conditions.length <= 1
                      ? null
                      : () => setState(() => _conditions.removeAt(i)),
                ),
              const SizedBox(height: 16),
              _SectionHeader(
                title: '动作（1–10 条，按顺序执行）',
                onAdd: _actions.length >= 10
                    ? null
                    : () => setState(() => _actions.add(_ActionDraft())),
              ),
              for (var i = 0; i < _actions.length; i++)
                _ActionRow(
                  draft: _actions[i],
                  onChanged: () => setState(() {}),
                  onDelete: _actions.length <= 1
                      ? null
                      : () => setState(() => _actions.removeAt(i)),
                ),
              const Padding(
                padding: EdgeInsets.only(top: 8),
                child: Text(
                  '动作目标（客服/技能组）不存在时服务端会拒绝保存；单个动作失败记日志、不中断其余动作。',
                  style: TextStyle(fontSize: 12, color: AppColors.textHint),
                ),
              ),
              if (_preview != null) _previewPanel(_preview!),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: _saving ? null : () => Navigator.of(context).pop(),
          child: const Text('取消'),
        ),
        OutlinedButton(
          onPressed: (_saving || _previewing) ? null : _previewRun,
          child: _previewing
              ? const SizedBox(
                  width: 16,
                  height: 16,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : const Text('试运行（不保存）'),
        ),
        ElevatedButton(
          style: _primaryButtonStyle(),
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

class _SectionHeader extends StatelessWidget {
  const _SectionHeader({required this.title, required this.onAdd});

  final String title;
  final VoidCallback? onAdd;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Text(
          title,
          style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
        ),
        const Spacer(),
        TextButton.icon(
          onPressed: onAdd,
          icon: const Icon(Icons.add, size: 16),
          label: const Text('添加'),
        ),
      ],
    );
  }
}

class _ConditionRow extends StatefulWidget {
  const _ConditionRow({
    required this.draft,
    required this.onChanged,
    required this.onDelete,
  });

  final _ConditionDraft draft;
  final VoidCallback onChanged;
  final VoidCallback? onDelete;

  @override
  State<_ConditionRow> createState() => _ConditionRowState();
}

class _ConditionRowState extends State<_ConditionRow> {
  late final TextEditingController _text;
  late final TextEditingController _minutes;

  @override
  void initState() {
    super.initState();
    _text = TextEditingController(text: widget.draft.text);
    _minutes = TextEditingController(text: widget.draft.minutes.toString());
  }

  @override
  void dispose() {
    _text.dispose();
    _minutes.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final d = widget.draft;
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppColors.pageBg,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: AppColors.border),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: Column(
              children: [
                DropdownButtonFormField<String>(
                  key: ValueKey(d.type),
                  initialValue: d.type,
                  decoration: const InputDecoration(labelText: '条件类型'),
                  items: _conditionTypes.entries
                      .map(
                        (e) => DropdownMenuItem(
                          value: e.key,
                          child: Text(e.value),
                        ),
                      )
                      .toList(),
                  onChanged: (v) {
                    if (v != null) {
                      setState(() {
                        d.type = v;
                        _text.text = '';
                        d.text = '';
                      });
                      widget.onChanged();
                    }
                  },
                ),
                const SizedBox(height: 8),
                switch (d.type) {
                  'customer_type' => DropdownButtonFormField<String>(
                    key: ValueKey(d.customerType),
                    initialValue: d.customerType,
                    decoration: const InputDecoration(labelText: '客户类型'),
                    items: const [
                      DropdownMenuItem(value: 'first', child: Text('首次客户')),
                      DropdownMenuItem(value: 'returning', child: Text('老客户')),
                    ],
                    onChanged: (v) {
                      if (v != null) {
                        d.customerType = v;
                        widget.onChanged();
                      }
                    },
                  ),
                  'wait_minutes' => TextField(
                    controller: _minutes,
                    decoration: const InputDecoration(
                      labelText: '等待超过（分钟，1–1440）',
                    ),
                    keyboardType: TextInputType.number,
                    onChanged: (v) {
                      d.minutes = int.tryParse(v) ?? d.minutes;
                      widget.onChanged();
                    },
                  ),
                  'channel' => TextField(
                    controller: _text,
                    decoration: const InputDecoration(
                      labelText: '渠道（多个用逗号分隔）',
                      hintText: '网站、公众号、小程序、APP、对话链接',
                    ),
                    onChanged: (v) {
                      d.text = v;
                      widget.onChanged();
                    },
                  ),
                  'status' => TextField(
                    controller: _text,
                    decoration: const InputDecoration(
                      labelText: '会话状态（多个用逗号分隔）',
                      hintText: 'bot、waiting、active、closed、snoozed',
                    ),
                    onChanged: (v) {
                      d.text = v;
                      widget.onChanged();
                    },
                  ),
                  'source_page' => TextField(
                    controller: _text,
                    decoration: const InputDecoration(labelText: '来源页面包含的文字'),
                    onChanged: (v) {
                      d.text = v;
                      widget.onChanged();
                    },
                  ),
                  _ => TextField(
                    controller: _text,
                    decoration: InputDecoration(
                      labelText: d.type == 'keyword'
                          ? '关键词（多个用逗号分隔）'
                          : '标签（多个用逗号分隔）',
                    ),
                    onChanged: (v) {
                      d.text = v;
                      widget.onChanged();
                    },
                  ),
                },
              ],
            ),
          ),
          IconButton(
            icon: const Icon(
              Icons.delete_outline,
              size: 18,
              color: AppColors.danger,
            ),
            onPressed: widget.onDelete,
            tooltip: '删除该条件',
          ),
        ],
      ),
    );
  }
}

class _ActionRow extends StatefulWidget {
  const _ActionRow({
    required this.draft,
    required this.onChanged,
    required this.onDelete,
  });

  final _ActionDraft draft;
  final VoidCallback onChanged;
  final VoidCallback? onDelete;

  @override
  State<_ActionRow> createState() => _ActionRowState();
}

class _ActionRowState extends State<_ActionRow> {
  late final TextEditingController _body;
  late final TextEditingController _text;
  late final TextEditingController _agent;
  late final TextEditingController _group;
  late final TextEditingController _title;
  late final TextEditingController _description;

  @override
  void initState() {
    super.initState();
    final d = widget.draft;
    _body = TextEditingController(text: d.body);
    _text = TextEditingController(text: d.text);
    _agent = TextEditingController(text: d.agent);
    _group = TextEditingController(text: d.group);
    _title = TextEditingController(text: d.title);
    _description = TextEditingController(text: d.description);
  }

  @override
  void dispose() {
    _body.dispose();
    _text.dispose();
    _agent.dispose();
    _group.dispose();
    _title.dispose();
    _description.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final d = widget.draft;
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppColors.pageBg,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: AppColors.border),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: Column(
              children: [
                DropdownButtonFormField<String>(
                  key: ValueKey(d.type),
                  initialValue: d.type,
                  decoration: const InputDecoration(labelText: '动作类型'),
                  items: _actionTypes.entries
                      .map(
                        (e) => DropdownMenuItem(
                          value: e.key,
                          child: Text(e.value),
                        ),
                      )
                      .toList(),
                  onChanged: (v) {
                    if (v != null) {
                      setState(() => d.type = v);
                      widget.onChanged();
                    }
                  },
                ),
                const SizedBox(height: 8),
                switch (d.type) {
                  'auto_reply' => TextField(
                    controller: _body,
                    decoration: const InputDecoration(labelText: '自动回复内容'),
                    maxLines: 3,
                    maxLength: 2000,
                    onChanged: (v) {
                      d.body = v;
                      widget.onChanged();
                    },
                  ),
                  'add_tags' => TextField(
                    controller: _text,
                    decoration: const InputDecoration(labelText: '标签（多个用逗号分隔）'),
                    onChanged: (v) {
                      d.text = v;
                      widget.onChanged();
                    },
                  ),
                  'assign_agent' => TextField(
                    controller: _agent,
                    decoration: const InputDecoration(labelText: '指派客服姓名'),
                    onChanged: (v) {
                      d.agent = v;
                      widget.onChanged();
                    },
                  ),
                  'assign_group' || 'transfer_group' => TextField(
                    controller: _group,
                    decoration: const InputDecoration(labelText: '技能组名'),
                    onChanged: (v) {
                      d.group = v;
                      widget.onChanged();
                    },
                  ),
                  'create_ticket' => Column(
                    children: [
                      TextField(
                        controller: _title,
                        decoration: const InputDecoration(labelText: '工单标题'),
                        maxLength: 200,
                        onChanged: (v) {
                          d.title = v;
                          widget.onChanged();
                        },
                      ),
                      const SizedBox(height: 8),
                      Row(
                        children: [
                          Expanded(
                            child: DropdownButtonFormField<String>(
                              key: ValueKey(d.priority),
                              initialValue: d.priority,
                              decoration: const InputDecoration(
                                labelText: '优先级',
                              ),
                              items: _priorities
                                  .map(
                                    (p) => DropdownMenuItem(
                                      value: p,
                                      child: Text(p),
                                    ),
                                  )
                                  .toList(),
                              onChanged: (v) {
                                if (v != null) {
                                  d.priority = v;
                                  widget.onChanged();
                                }
                              },
                            ),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            flex: 2,
                            child: TextField(
                              controller: _description,
                              decoration: const InputDecoration(
                                labelText: '工单描述（可选）',
                              ),
                              maxLength: 1000,
                              onChanged: (v) {
                                d.description = v;
                                widget.onChanged();
                              },
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                  'set_priority' => DropdownButtonFormField<String>(
                    key: ValueKey(d.priority),
                    initialValue: d.priority,
                    decoration: const InputDecoration(labelText: '设为优先级'),
                    items: _priorities
                        .map((p) => DropdownMenuItem(value: p, child: Text(p)))
                        .toList(),
                    onChanged: (v) {
                      if (v != null) {
                        d.priority = v;
                        widget.onChanged();
                      }
                    },
                  ),
                  'internal_note' => TextField(
                    controller: _body,
                    decoration: const InputDecoration(labelText: '内部提醒内容'),
                    maxLines: 3,
                    maxLength: 500,
                    onChanged: (v) {
                      d.body = v;
                      widget.onChanged();
                    },
                  ),
                  _ => const SizedBox.shrink(),
                },
              ],
            ),
          ),
          IconButton(
            icon: const Icon(
              Icons.delete_outline,
              size: 18,
              color: AppColors.danger,
            ),
            onPressed: widget.onDelete,
            tooltip: '删除该动作',
          ),
        ],
      ),
    );
  }
}

// ==================== 执行日志 ====================

class _TriggerLogsTab extends StatefulWidget {
  const _TriggerLogsTab({required this.api, required this.isAdmin});

  final JuzhongApi api;
  final bool isAdmin;

  @override
  State<_TriggerLogsTab> createState() => _TriggerLogsTabState();
}

class _TriggerLogsTabState extends State<_TriggerLogsTab> {
  List<TriggerRule> _rules = [];
  List<TriggerLog> _logs = [];
  bool _loading = false;
  String? _error;
  int? _ruleId;
  final _convController = TextEditingController();
  String _status = '全部';
  int _limit = 100;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _convController.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final rules = await widget.api.listTriggerRules();
      final conv = int.tryParse(_convController.text.trim());
      final logs = await widget.api.listTriggerLogs(
        ruleId: _ruleId,
        conversationId: conv,
        status: _status == '全部' ? null : _status,
        limit: _limit,
      );
      if (!mounted) return;
      setState(() {
        _rules = rules;
        _logs = logs;
        _error = null;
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
        _error = '加载执行日志失败：$e';
        _loading = false;
      });
    }
  }

  Future<void> _clearLogs() async {
    final ruleName = _ruleId == null
        ? null
        : _rules.where((r) => r.id == _ruleId).map((r) => r.name).firstOrNull;
    final ok = await _confirm(
      context,
      title: '清空执行日志',
      content: _ruleId == null
          ? '确定清空全部触发器执行日志吗？清空后不可恢复。'
          : '确定清空规则「${ruleName ?? _ruleId}」的执行日志吗？清空后不可恢复。',
      confirmLabel: '清空',
      danger: true,
    );
    if (!ok) return;
    try {
      final result = await widget.api.clearTriggerLogs(ruleId: _ruleId);
      if (!mounted) return;
      _snack(context, '已清空 ${result.deleted} 条执行日志');
      _load();
    } on ApiException catch (e) {
      if (!mounted) return;
      _snack(context, e.message);
    }
  }

  StatusKind _logStatusKind(String status) => switch (status) {
    'success' => StatusKind.success,
    'partial' => StatusKind.pending,
    _ => StatusKind.failed,
  };

  String _logStatusLabel(String status) => switch (status) {
    'success' => '成功',
    'partial' => '部分成功',
    'failed' => '失败',
    _ => status,
  };

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Wrap(
          spacing: 12,
          runSpacing: 12,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            SizedBox(
              width: 200,
              child: DropdownButtonFormField<int>(
                key: ValueKey(_ruleId),
                initialValue: _ruleId,
                decoration: const InputDecoration(labelText: '规则'),
                items: [
                  const DropdownMenuItem<int>(value: null, child: Text('全部规则')),
                  ..._rules.map(
                    (r) =>
                        DropdownMenuItem<int>(value: r.id, child: Text(r.name)),
                  ),
                ],
                onChanged: (v) => setState(() => _ruleId = v),
              ),
            ),
            SizedBox(
              width: 140,
              child: TextField(
                controller: _convController,
                decoration: const InputDecoration(labelText: '会话 id'),
                keyboardType: TextInputType.number,
              ),
            ),
            SizedBox(
              width: 130,
              child: DropdownButtonFormField<String>(
                key: ValueKey(_status),
                initialValue: _status,
                decoration: const InputDecoration(labelText: '状态'),
                items: const ['全部', 'success', 'partial', 'failed']
                    .map(
                      (s) => DropdownMenuItem(
                        value: s,
                        child: Text(switch (s) {
                          '全部' => '全部',
                          'success' => '成功',
                          'partial' => '部分成功',
                          _ => '失败',
                        }),
                      ),
                    )
                    .toList(),
                onChanged: (v) {
                  if (v != null) setState(() => _status = v);
                },
              ),
            ),
            SizedBox(
              width: 110,
              child: DropdownButtonFormField<int>(
                key: ValueKey(_limit),
                initialValue: _limit,
                decoration: const InputDecoration(labelText: '条数'),
                items: const [100, 200, 500]
                    .map((n) => DropdownMenuItem(value: n, child: Text('$n 条')))
                    .toList(),
                onChanged: (v) {
                  if (v != null) setState(() => _limit = v);
                },
              ),
            ),
            ElevatedButton.icon(
              onPressed: _load,
              icon: const Icon(Icons.search, size: 16),
              label: const Text('查询'),
            ),
            const Spacer(),
            OutlinedButton.icon(
              onPressed: widget.isAdmin ? _clearLogs : null,
              icon: const Icon(Icons.delete_sweep_outlined, size: 16),
              label: Text(_ruleId == null ? '清空全部日志' : '清空该规则日志'),
              style: OutlinedButton.styleFrom(
                foregroundColor: AppColors.danger,
                side: const BorderSide(color: AppColors.danger),
              ),
            ),
          ],
        ),
        const SizedBox(height: 12),
        Expanded(
          child: _loading && _logs.isEmpty
              ? const Card(child: Center(child: CircularProgressIndicator()))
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
              : _logs.isEmpty
              ? const Card(
                  child: Center(
                    child: Text(
                      '暂无执行日志',
                      style: TextStyle(color: AppColors.textHint),
                    ),
                  ),
                )
              : Card(
                  child: ListView.separated(
                    itemCount: _logs.length,
                    separatorBuilder: (_, _) =>
                        const Divider(height: 1, indent: 16, endIndent: 16),
                    itemBuilder: (context, i) {
                      final log = _logs[i];
                      return ListTile(
                        title: Row(
                          children: [
                            Expanded(
                              child: Text(
                                '${log.ruleName.isEmpty ? '规则 #${log.ruleId}' : log.ruleName}'
                                ' · ${log.eventLabel.isEmpty ? log.event : log.eventLabel}',
                                style: const TextStyle(
                                  fontWeight: FontWeight.w500,
                                ),
                              ),
                            ),
                            StatusChip(
                              kind: _logStatusKind(log.status),
                              label: _logStatusLabel(log.status),
                            ),
                          ],
                        ),
                        subtitle: Padding(
                          padding: const EdgeInsets.only(top: 4),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                '会话 #${log.conversationId}'
                                '${log.matchedConditions.isEmpty ? '' : ' · 命中条件：${log.matchedConditions}'}',
                                style: const TextStyle(
                                  fontSize: 12,
                                  color: AppColors.textSecondary,
                                ),
                              ),
                              for (final a in log.actions)
                                Text(
                                  '${_actionTypes[a.type] ?? a.type}：${a.ok ? '成功' : '失败'}'
                                  '${a.detail.isEmpty ? '' : '（${a.detail}）'}',
                                  style: TextStyle(
                                    fontSize: 12,
                                    color: a.ok
                                        ? AppColors.textSecondary
                                        : AppColors.danger,
                                  ),
                                ),
                            ],
                          ),
                        ),
                        trailing: Text(
                          _fmtDateTime(log.createdAt),
                          style: const TextStyle(
                            fontSize: 12,
                            color: AppColors.textHint,
                          ),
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
