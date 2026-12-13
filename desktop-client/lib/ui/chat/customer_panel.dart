/// 右侧客户信息栏（可收起）：插件式 Tab。
///
/// - 档案：客户信息、会员等级、标签、备注、AI 摘要卡片（可编辑）、
///   质检卡片、通话记录；
/// - 历史：客户时间线 + 会话事件（接入/抢接/释放）按时间倒序；
/// - 工单：本会话关联工单（listTickets 全量拉取后本地过滤）+ 新建；
/// - 知识库：本会话 AI 回答引用过的资料来源去重清单（可追溯）；
///   完整知识库在知识库模块，listKnowledge 仅管理员可读，本栏
///   不拉取完整知识库。
library;

import 'package:flutter/material.dart';

import '../../api/api_client.dart';
import '../../models/models.dart';
import '../../state/conversation_state.dart';
import '../../theme/app_theme.dart';
import '../call/call.dart';
import 'chat_format.dart';
import 'message_bubble.dart';
import 'ticket_dialog.dart';

class CustomerPanel extends StatefulWidget {
  const CustomerPanel({super.key, required this.state, required this.onClose});

  final ConversationState state;
  final VoidCallback onClose;

  @override
  State<CustomerPanel> createState() => _CustomerPanelState();
}

class _CustomerPanelState extends State<CustomerPanel> {
  int _tab = 0; // 0 档案 / 1 历史 / 2 工单 / 3 知识库
  bool _editingSummary = false;
  late final TextEditingController _summaryController;
  bool _savingSummary = false;

  static const _tabs = ['档案', '历史', '工单', '知识库'];

  @override
  void initState() {
    super.initState();
    _summaryController = TextEditingController(
      text: widget.state.selectedConversation?.aiSummary ?? '',
    );
  }

  @override
  void didUpdateWidget(covariant CustomerPanel oldWidget) {
    super.didUpdateWidget(oldWidget);
    final summary = widget.state.selectedConversation?.aiSummary ?? '';
    if (!_editingSummary && _summaryController.text != summary) {
      _summaryController.text = summary;
    }
  }

  @override
  void dispose() {
    _summaryController.dispose();
    super.dispose();
  }

  ConversationState get _state => widget.state;
  Conversation? get _conv => _state.selectedConversation;

  void _snack(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(message)));
  }

  Future<void> _editTags() async {
    final conv = _conv;
    if (conv == null) return;
    final controller = TextEditingController(text: conv.tags);
    final saved = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('编辑标签'),
        content: TextField(
          controller: controller,
          decoration: const InputDecoration(hintText: '多个标签用逗号分隔，如：退款, VIP'),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('取消'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.of(ctx).pop(controller.text.trim()),
            child: const Text('保存'),
          ),
        ],
      ),
    );
    if (saved == null) return;
    try {
      await _state.updateTags(saved);
    } on ApiException catch (e) {
      _snack(e.message);
    }
  }

  Future<void> _editNote() async {
    final conv = _conv;
    if (conv == null) return;
    final controller = TextEditingController(text: conv.note);
    final saved = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('编辑备注'),
        content: TextField(
          controller: controller,
          maxLines: 4,
          maxLength: 1000,
          decoration: const InputDecoration(hintText: '仅客服可见的客户备注'),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('取消'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.of(ctx).pop(controller.text.trim()),
            child: const Text('保存'),
          ),
        ],
      ),
    );
    if (saved == null) return;
    try {
      await _state.updateNote(saved);
    } on ApiException catch (e) {
      _snack(e.message);
    }
  }

  Future<void> _saveSummary() async {
    setState(() => _savingSummary = true);
    try {
      await _state.updateAiSummary(_summaryController.text.trim());
      if (mounted) setState(() => _editingSummary = false);
      _snack('AI 摘要已保存');
    } on ApiException catch (e) {
      _snack(e.message);
    } finally {
      if (mounted) setState(() => _savingSummary = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final conv = _conv;
    if (conv == null) {
      return const SizedBox.shrink();
    }
    return Container(
      width: 300,
      decoration: const BoxDecoration(
        color: AppColors.cardBg,
        border: Border(left: BorderSide(color: AppColors.border)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 8, 8),
            child: Row(
              children: [
                const Text(
                  '客户信息',
                  style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
                ),
                const Spacer(),
                IconButton(
                  icon: const Icon(Icons.close, size: 18),
                  tooltip: '收起信息栏',
                  onPressed: widget.onClose,
                ),
              ],
            ),
          ),
          // 插件式 Tab：档案 / 历史 / 工单 / 知识库。
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 0, 12, 8),
            child: Row(
              children: [
                for (var i = 0; i < _tabs.length; i++)
                  Expanded(
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 2),
                      child: ChoiceChip(
                        label: SizedBox(
                          width: double.infinity,
                          child: Text(
                            _tabs[i],
                            textAlign: TextAlign.center,
                            style: const TextStyle(fontSize: 12),
                          ),
                        ),
                        selected: _tab == i,
                        onSelected: (_) => setState(() => _tab = i),
                        padding: EdgeInsets.zero,
                        labelPadding: EdgeInsets.zero,
                        visualDensity: VisualDensity.compact,
                      ),
                    ),
                  ),
              ],
            ),
          ),
          const Divider(height: 1),
          Expanded(
            child: switch (_tab) {
              1 => _HistoryTab(state: _state),
              2 => _TicketsTab(state: _state, onSnack: _snack),
              3 => _KnowledgeTab(state: _state),
              _ => _ProfileTab(
                state: _state,
                conv: conv,
                editingSummary: _editingSummary,
                summaryController: _summaryController,
                savingSummary: _savingSummary,
                onEditTags: _editTags,
                onEditNote: _editNote,
                onStartEditSummary: () =>
                    setState(() => _editingSummary = true),
                onCancelEditSummary: () {
                  _summaryController.text = conv.aiSummary;
                  setState(() => _editingSummary = false);
                },
                onSaveSummary: _saveSummary,
              ),
            },
          ),
        ],
      ),
    );
  }
}

/// 档案 Tab：客户信息、会员等级、标签、备注、AI 摘要、质检。
class _ProfileTab extends StatelessWidget {
  const _ProfileTab({
    required this.state,
    required this.conv,
    required this.editingSummary,
    required this.summaryController,
    required this.savingSummary,
    required this.onEditTags,
    required this.onEditNote,
    required this.onStartEditSummary,
    required this.onCancelEditSummary,
    required this.onSaveSummary,
  });

  final ConversationState state;
  final Conversation conv;
  final bool editingSummary;
  final TextEditingController summaryController;
  final bool savingSummary;
  final VoidCallback onEditTags;
  final VoidCallback onEditNote;
  final VoidCallback onStartEditSummary;
  final VoidCallback onCancelEditSummary;
  final VoidCallback onSaveSummary;

  @override
  Widget build(BuildContext context) {
    final level = state.memberLevelOf(conv.visitorName);
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Row(
          children: [
            AvatarCircle(
              name: conv.visitorName,
              imageUrl: state.avatarUrlOf(conv.visitorName),
              isMascot: true,
              size: 48,
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    conv.visitorName.isEmpty ? '访客' : conv.visitorName,
                    style: const TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    conv.channel.isEmpty ? '未知渠道' : conv.channel,
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.textHint,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
        const SizedBox(height: 16),
        _InfoRow(label: '联系方式', value: conv.contact),
        _InfoRow(label: '会员标识', value: conv.memberId),
        _InfoRow(label: '来源页面', value: conv.sourcePage),
        _InfoRow(label: '指定技能组', value: conv.routingGroup),
        _InfoRow(
          label: '接待客服',
          value: conv.assignee.isEmpty ? '未指派' : conv.assignee,
        ),
        _InfoRow(
          label: '首次咨询',
          value: conv.createdAt == null ? '' : formatDayLabel(conv.createdAt!),
        ),
        if (conv.satisfaction != null)
          _InfoRow(label: '满意度', value: '${conv.satisfaction} / 5'),
        const SizedBox(height: 8),
        Row(
          children: [
            const Text(
              '会员等级',
              style: TextStyle(fontSize: 13, fontWeight: FontWeight.w500),
            ),
            const Spacer(),
            DropdownButton<int>(
              value: level,
              underline: const SizedBox.shrink(),
              items: [
                for (var i = 0; i < state.memberLevelNames.length; i++)
                  DropdownMenuItem(
                    value: i,
                    child: Text(state.memberLevelNames[i]),
                  ),
              ],
              onChanged: (v) async {
                if (v == null || v == level) return;
                final messenger = ScaffoldMessenger.of(context);
                try {
                  await state.setMemberLevel(conv.visitorName, v);
                  messenger.showSnackBar(
                    SnackBar(
                      content: Text('会员等级已改为${state.memberLevelNames[v]}'),
                    ),
                  );
                } on ApiException catch (e) {
                  messenger.showSnackBar(SnackBar(content: Text(e.message)));
                }
              },
            ),
          ],
        ),
        const SizedBox(height: 16),
        _SectionTitle(title: '标签', onEdit: onEditTags, editLabel: '编辑'),
        const SizedBox(height: 6),
        if (conv.tagList.isEmpty)
          const Text(
            '暂无标签',
            style: TextStyle(fontSize: 13, color: AppColors.textHint),
          )
        else
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              for (final tag in conv.tagList)
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 2,
                  ),
                  decoration: BoxDecoration(
                    color: AppColors.primaryLightBg,
                    borderRadius: BorderRadius.circular(999),
                    border: Border.all(
                      color: AppColors.primary.withValues(alpha: 0.3),
                    ),
                  ),
                  child: Text(
                    tag,
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.primary,
                    ),
                  ),
                ),
            ],
          ),
        const SizedBox(height: 16),
        _SectionTitle(title: '备注', onEdit: onEditNote, editLabel: '编辑'),
        const SizedBox(height: 6),
        Text(
          conv.note.isEmpty ? '暂无备注' : conv.note,
          style: const TextStyle(fontSize: 13, color: AppColors.textSecondary),
        ),
        const SizedBox(height: 16),
        _SectionTitle(
          title: 'AI 会话摘要',
          onEdit: editingSummary ? null : onStartEditSummary,
          editLabel: '编辑',
        ),
        const SizedBox(height: 6),
        Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: AppColors.pageBg,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: AppColors.border),
          ),
          child: editingSummary
              ? Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    TextField(
                      controller: summaryController,
                      maxLines: 6,
                      maxLength: 3000,
                      decoration: const InputDecoration(
                        hintText: '要点 / 待办 / 情绪三段文本',
                        border: InputBorder.none,
                      ),
                    ),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.end,
                      children: [
                        TextButton(
                          onPressed: onCancelEditSummary,
                          child: const Text('取消'),
                        ),
                        const SizedBox(width: 8),
                        ElevatedButton(
                          onPressed: savingSummary ? null : onSaveSummary,
                          child: Text(savingSummary ? '保存中…' : '保存'),
                        ),
                      ],
                    ),
                  ],
                )
              : Text(
                  conv.aiSummary.isEmpty
                      ? '暂无摘要（会话关闭时服务端自动生成）'
                      : conv.aiSummary,
                  style: const TextStyle(
                    fontSize: 13,
                    color: AppColors.textSecondary,
                  ),
                ),
        ),
        if (conv.aiSummaryUpdatedAt != null)
          Padding(
            padding: const EdgeInsets.only(top: 4),
            child: Text(
              '更新于 ${formatDayLabel(conv.aiSummaryUpdatedAt!)}',
              style: const TextStyle(fontSize: 11, color: AppColors.textHint),
            ),
          ),
        const SizedBox(height: 16),
        const _SectionTitle(title: 'AI 质检'),
        const SizedBox(height: 6),
        _QualityCard(quality: state.quality),
        const SizedBox(height: 16),
        CallHistorySection(api: state.api, conversationId: conv.id),
      ],
    );
  }
}

/// 历史 Tab：客户时间线 + 会话事件（接入/抢接/释放），按时间倒序。
class _HistoryTab extends StatelessWidget {
  const _HistoryTab({required this.state});

  final ConversationState state;

  String _eventLabel(ConversationEvent e) {
    final type = switch (e.type) {
      'accept' => '接入',
      'takeover' => '抢接',
      'release' => '释放占用',
      _ => e.type.isEmpty ? '事件' : e.type,
    };
    final who = e.operator.isNotEmpty ? e.operator : '';
    final flow = [
      if (e.fromAgent.isNotEmpty) e.fromAgent,
      if (e.toAgent.isNotEmpty) e.toAgent,
    ].join(' → ');
    final parts = [
      type,
      who,
      flow,
      e.detail,
    ].where((s) => s.isNotEmpty).join(' · ');
    return parts;
  }

  @override
  Widget build(BuildContext context) {
    final rows = <_HistoryRow>[];
    for (final e in state.timeline) {
      rows.add(_HistoryRow(time: e.at, text: e.summary));
    }
    final detail = state.detail;
    if (detail != null) {
      for (final e in detail.events) {
        rows.add(_HistoryRow(time: e.createdAt, text: _eventLabel(e)));
      }
    }
    rows.sort((a, b) {
      final ta = a.time?.millisecondsSinceEpoch ?? 0;
      final tb = b.time?.millisecondsSinceEpoch ?? 0;
      return tb.compareTo(ta);
    });
    if (rows.isEmpty) {
      return const Padding(
        padding: EdgeInsets.all(16),
        child: Text(
          '暂无历史（需要联系方式或会员标识才会生成客户时间线；'
          '接入/抢接事件在会话产生后出现）',
          style: TextStyle(fontSize: 13, color: AppColors.textHint),
        ),
      );
    }
    return ListView.builder(
      padding: const EdgeInsets.all(16),
      itemCount: rows.length,
      itemBuilder: (context, i) {
        final row = rows[i];
        return Padding(
          padding: const EdgeInsets.only(bottom: 12),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 8,
                height: 8,
                margin: const EdgeInsets.only(top: 5),
                decoration: const BoxDecoration(
                  color: AppColors.primary,
                  shape: BoxShape.circle,
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(row.text, style: const TextStyle(fontSize: 13)),
                    if (row.time != null)
                      Text(
                        formatDayLabel(row.time!),
                        style: const TextStyle(
                          fontSize: 11,
                          color: AppColors.textHint,
                        ),
                      ),
                  ],
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}

class _HistoryRow {
  const _HistoryRow({required this.time, required this.text});

  final DateTime? time;
  final String text;
}

/// 工单 Tab：本会话关联工单 + 新建工单。
class _TicketsTab extends StatelessWidget {
  const _TicketsTab({required this.state, required this.onSnack});

  final ConversationState state;
  final void Function(String) onSnack;

  @override
  Widget build(BuildContext context) {
    final tickets = state.conversationTickets;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
          child: ElevatedButton.icon(
            onPressed: () async {
              final id = await showCreateTicketDialog(context, state);
              if (id != null) {
                onSnack('工单已创建（#$id）');
                await state.loadConversationTickets();
              }
            },
            icon: const Icon(Icons.add, size: 16),
            label: const Text('新建工单'),
          ),
        ),
        Expanded(
          child: tickets.isEmpty
              ? const Padding(
                  padding: EdgeInsets.all(16),
                  child: Text(
                    '本会话暂无关联工单',
                    style: TextStyle(fontSize: 13, color: AppColors.textHint),
                  ),
                )
              : ListView.builder(
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  itemCount: tickets.length,
                  itemBuilder: (context, i) {
                    final t = tickets[i];
                    return Container(
                      margin: const EdgeInsets.only(bottom: 8),
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: AppColors.pageBg,
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(color: AppColors.border),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Expanded(
                                child: Text(
                                  t.title.isEmpty ? '（无标题）' : t.title,
                                  style: const TextStyle(
                                    fontSize: 13,
                                    fontWeight: FontWeight.w600,
                                  ),
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ),
                              StatusChip(
                                kind: switch (t.status) {
                                  '已解决' || '已关闭' => StatusKind.success,
                                  '处理中' => StatusKind.inProgress,
                                  _ => StatusKind.pending,
                                },
                                label: t.status.isEmpty ? '待处理' : t.status,
                              ),
                            ],
                          ),
                          const SizedBox(height: 4),
                          Text(
                            [
                              if (t.priority.isNotEmpty) '优先级 ${t.priority}',
                              if (t.owner.isNotEmpty) '负责人 ${t.owner}',
                              if (t.sla == 'overdue')
                                'SLA 已逾期'
                              else if (t.sla == 'soon')
                                'SLA 即将到期',
                            ].join(' · '),
                            style: const TextStyle(
                              fontSize: 12,
                              color: AppColors.textHint,
                            ),
                          ),
                          if (t.createdAt != null)
                            Text(
                              formatDayLabel(t.createdAt!),
                              style: const TextStyle(
                                fontSize: 11,
                                color: AppColors.textHint,
                              ),
                            ),
                        ],
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }
}

/// 知识库 Tab：本会话 AI 回答引用过的资料来源（去重、可追溯）。
/// 不拉取完整知识库：listKnowledge 仅管理员可读，完整知识库在
/// 知识库模块查看；本栏只展示本会话实际引用过的来源。
class _KnowledgeTab extends StatelessWidget {
  const _KnowledgeTab({required this.state});

  final ConversationState state;

  @override
  Widget build(BuildContext context) {
    final refs = <String>[];
    for (final m in state.visibleMessages) {
      if (m.sender == 'ai' && m.sourceRef.isNotEmpty) {
        if (!refs.contains(m.sourceRef)) refs.add(m.sourceRef);
      }
    }
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        const Text(
          '本会话 AI 回答引用过的资料来源：',
          style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
        ),
        const SizedBox(height: 8),
        if (refs.isEmpty)
          const Text(
            '本会话暂无 AI 引用来源（AI 未作答，或回答未标注依据）',
            style: TextStyle(fontSize: 13, color: AppColors.textHint),
          )
        else
          for (final ref in refs)
            Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: AppColors.pageBg,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: AppColors.border),
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Icon(
                    Icons.article_outlined,
                    size: 16,
                    color: AppColors.primary,
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(ref, style: const TextStyle(fontSize: 13)),
                  ),
                ],
              ),
            ),
        const SizedBox(height: 8),
        const Text(
          '完整知识库请在知识库模块查看（仅管理员可管理条目）。',
          style: TextStyle(fontSize: 12, color: AppColors.textHint),
        ),
      ],
    );
  }
}

class _InfoRow extends StatelessWidget {
  const _InfoRow({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    if (value.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 72,
            child: Text(
              label,
              style: const TextStyle(fontSize: 13, color: AppColors.textHint),
            ),
          ),
          Expanded(
            child: Text(
              value,
              style: const TextStyle(fontSize: 13),
              overflow: TextOverflow.ellipsis,
              maxLines: 2,
            ),
          ),
        ],
      ),
    );
  }
}

class _SectionTitle extends StatelessWidget {
  const _SectionTitle({required this.title, this.onEdit, this.editLabel});

  final String title;
  final VoidCallback? onEdit;
  final String? editLabel;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Text(
          title,
          style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
        ),
        const Spacer(),
        if (onEdit != null)
          InkWell(
            onTap: onEdit,
            child: Text(
              editLabel ?? '编辑',
              style: const TextStyle(fontSize: 12, color: AppColors.primary),
            ),
          ),
      ],
    );
  }
}

/// 质检卡片：评分 / 情绪 / 是否解决 / 敏感词 / 复核状态。
/// 无记录时如实显示“暂无质检记录”，不编造分数。
class _QualityCard extends StatelessWidget {
  const _QualityCard({required this.quality});

  final QaSample? quality;

  @override
  Widget build(BuildContext context) {
    final q = quality;
    if (q == null) {
      return Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: AppColors.pageBg,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: AppColors.border),
        ),
        child: const Text(
          '暂无质检记录（会话关闭时自动生成，或由管理员抽检入队）',
          style: TextStyle(fontSize: 13, color: AppColors.textHint),
        ),
      );
    }
    String sentimentLabel(String? s) => switch (s) {
      'positive' => '积极',
      'negative' => '消极',
      'neutral' => '中性',
      _ => '未判定',
    };
    final score = q.effectiveScore;
    final resolved = q.effectiveResolved;
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppColors.pageBg,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              StatusChip(
                kind: score != null && score >= 4
                    ? StatusKind.success
                    : score != null && score <= 2
                    ? StatusKind.failed
                    : StatusKind.draft,
                label: score == null ? '未评分' : '评分 $score / 5',
              ),
              const SizedBox(width: 6),
              StatusChip(
                kind: resolved == true
                    ? StatusKind.success
                    : resolved == false
                    ? StatusKind.failed
                    : StatusKind.draft,
                label: resolved == null
                    ? '是否解决未判定'
                    : resolved
                    ? '已解决'
                    : '未解决',
              ),
            ],
          ),
          const SizedBox(height: 8),
          Text('情绪：${sentimentLabel(q.sentiment)}', style: _qaText),
          if (q.sensitiveHits.isNotEmpty)
            Text('敏感词：${q.sensitiveHits}', style: _qaText),
          Text(
            '来源：${q.source == 'sampled' ? '抽检' : '自动'}'
            '${q.sampleRule.isNotEmpty ? '（${q.sampleRule}）' : ''}',
            style: _qaText,
          ),
          Text(
            '复核：${q.reviewStatus == 'reviewed' ? '已复核' : '待复核'}'
            '${q.reviewer.isNotEmpty ? '（${q.reviewer}）' : ''}',
            style: _qaText,
          ),
          if (q.reviewComment.isNotEmpty)
            Text('复核意见：${q.reviewComment}', style: _qaText),
        ],
      ),
    );
  }

  static const _qaText = TextStyle(
    fontSize: 13,
    color: AppColors.textSecondary,
  );
}
