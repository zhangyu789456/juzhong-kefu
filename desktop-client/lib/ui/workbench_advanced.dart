/// 工作台进阶组界面（v0.20.0）：保存筛选视图（工作台
/// 筛选区入口）、重复会话合并与交接摘要编辑（会话更多
/// 菜单）、消息翻译（气泡悬停）、标签治理与账号状态
/// 总览（管理页页签）。
///
/// 权限与服务端一致：个人视图只本人、共享视图仅管理员
/// 维护（界面按 canEdit/isAdmin 收起写入口，服务端仍
/// 拦截）；合并只认强标识相同且不可撤销，二次确认；
/// 标签治理仅管理员、系统标签不可改删；交接摘要无交接
/// 不造、五字段不能全空；翻译未开启/未配置/语言不确定如实显示
/// 服务端原话、只显示原文不编造译文（服务端
/// v4.9.18 localeSource/localeUncertain/
/// machineTranslated，译文标注「机器翻译」）。
library;

import 'package:flutter/material.dart';

import '../api/actions.dart';
import '../models/models.dart';
import '../state/conversation_state.dart';
import '../theme/app_theme.dart';

void _snack(BuildContext context, String msg) {
  if (!context.mounted) return;
  ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
}

const _hintStyle = TextStyle(fontSize: 12, color: AppColors.textHint);
const _subStyle = TextStyle(fontSize: 12, color: AppColors.textSecondary);

Future<bool> _confirm(
  BuildContext context, {
  required String title,
  required String body,
  String confirmLabel = '确认',
}) async {
  final ok = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: Text(title),
      content: Text(body),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(ctx, false),
          child: const Text('取消'),
        ),
        FilledButton(
          onPressed: () => Navigator.pop(ctx, true),
          child: Text(confirmLabel),
        ),
      ],
    ),
  );
  return ok ?? false;
}

// ================= 保存筛选视图 =================

/// 打开保存筛选视图弹窗；应用视图后回调同步搜索框文本。
Future<void> showSavedViewsDialog(
  BuildContext context, {
  required ConversationState state,
  required void Function(SavedView view) onApplied,
}) {
  return showDialog<void>(
    context: context,
    builder: (ctx) => _SavedViewsDialog(state: state, onApplied: onApplied),
  );
}

class _SavedViewsDialog extends StatefulWidget {
  const _SavedViewsDialog({required this.state, required this.onApplied});
  final ConversationState state;
  final void Function(SavedView view) onApplied;

  @override
  State<_SavedViewsDialog> createState() => _SavedViewsDialogState();
}

class _SavedViewsDialogState extends State<_SavedViewsDialog> {
  List<SavedView>? _views;
  String? _error;
  bool _busy = false;

  ConversationState get state => widget.state;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final views = await state.api.listSavedViews();
      if (mounted) {
        setState(() {
          _views = views;
          _error = null;
        });
      }
    } catch (e) {
      if (mounted) setState(() => _error = '$e');
    }
  }

  /// 当前筛选组合（保存/更新视图用）。渠道不在服务端枚举
  /// （公众号/小程序）时返回 null 并说明，不硬凑保存。
  ({String bucket, String channel, String search, String tag})?
  _currentFilters() {
    const allowed = {'', '网站', '微信', 'APP', '对话链接'};
    if (!allowed.contains(state.channelFilter)) return null;
    return (
      bucket: state.bucket.apiValue,
      channel: state.channelFilter.isEmpty ? 'all' : state.channelFilter,
      search: state.keyword.trim(),
      tag: state.tagFilter,
    );
  }

  Future<void> _saveCurrent({required bool shared, SavedView? update}) async {
    final filters = _currentFilters();
    if (filters == null) {
      _snack(
        context,
        '当前渠道「${state.channelFilter}」不在可保存口径内，请先切到全部/网站/微信/APP/对话链接再保存',
      );
      return;
    }
    String? name = update?.name;
    if (update == null) {
      final controller = TextEditingController();
      name = await showDialog<String>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: Text(shared ? '保存为团队共享视图' : '保存为个人视图'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              TextField(
                controller: controller,
                autofocus: true,
                maxLength: 30,
                decoration: const InputDecoration(labelText: '视图名称'),
              ),
              if (shared)
                const Text('共享视图的关键词全员可见，不要填客户姓名/电话等客户信息。', style: _hintStyle),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('取消'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, controller.text.trim()),
              child: const Text('保存'),
            ),
          ],
        ),
      );
      if (name == null || name.isEmpty || !mounted) return;
    }
    final viewName = name ?? '';
    setState(() => _busy = true);
    try {
      final view = await state.api.saveSavedView(
        id: update?.id ?? 0,
        name: viewName,
        scope: update?.scope ?? (shared ? 'shared' : 'personal'),
        bucket: filters.bucket,
        channel: filters.channel,
        search: filters.search,
        tag: filters.tag,
        awaitingOnly: state.awaitingOnly,
        starredOnly: state.onlyStarred,
        followedOnly: state.followedOnly,
        sort: state.sortWaitingLongest ? 'waiting_longest' : 'recent',
      );
      if (!mounted) return;
      _snack(
        context,
        update == null ? '已保存视图「${view.name}」' : '已更新视图「${view.name}」',
      );
      await _load();
    } catch (e) {
      if (mounted) _snack(context, '保存失败：$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _delete(SavedView view) async {
    final ok = await _confirm(
      context,
      title: '删除视图',
      body: '删除${view.isShared ? '团队共享' : '个人'}视图「${view.name}」？不影响任何会话。',
      confirmLabel: '删除',
    );
    if (!ok || !mounted) return;
    setState(() => _busy = true);
    try {
      await state.api.deleteSavedView(id: view.id);
      if (!mounted) return;
      _snack(context, '已删除视图「${view.name}」');
      await _load();
    } catch (e) {
      if (mounted) _snack(context, '删除失败：$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final views = _views;
    return AlertDialog(
      title: const Text('保存筛选视图'),
      content: SizedBox(
        width: 640,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              '个人视图只本人可见（管理员也看不到他人个人视图）；'
              '团队共享视图全员可用、仅管理员维护。一键应用整组'
              '填回分桶/渠道/关键词/标签/待回复/星标/我关注/排序。',
              style: _subStyle,
            ),
            const SizedBox(height: 12),
            if (_error != null)
              Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    '加载失败：$_error',
                    style: const TextStyle(color: AppColors.danger),
                  ),
                  const SizedBox(height: 8),
                  OutlinedButton(onPressed: _load, child: const Text('重试')),
                ],
              )
            else if (views == null)
              const Center(child: CircularProgressIndicator())
            else if (views.isEmpty)
              const Text('暂无保存视图，把当前筛选组合保存下来即可一键分诊。', style: _hintStyle)
            else
              Flexible(
                child: ListView.builder(
                  shrinkWrap: true,
                  itemCount: views.length,
                  itemBuilder: (ctx, i) {
                    final v = views[i];
                    return ListTile(
                      dense: true,
                      leading: Icon(
                        v.isShared
                            ? Icons.groups_outlined
                            : Icons.person_outline,
                        size: 18,
                      ),
                      title: Text(
                        '${v.name}${v.isShared ? '（团队共享）' : ''}',
                        overflow: TextOverflow.ellipsis,
                      ),
                      subtitle: Text(v.summary, style: _hintStyle),
                      trailing: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          TextButton(
                            onPressed: _busy
                                ? null
                                : () async {
                                    await state.applySavedView(v);
                                    widget.onApplied(v);
                                    if (context.mounted) {
                                      Navigator.pop(context);
                                    }
                                  },
                            child: const Text('应用'),
                          ),
                          if (v.canEdit) ...[
                            TextButton(
                              onPressed: _busy
                                  ? null
                                  : () => _saveCurrent(
                                      shared: v.isShared,
                                      update: v,
                                    ),
                              child: const Text('更新为当前筛选'),
                            ),
                            IconButton(
                              icon: const Icon(Icons.delete_outline, size: 18),
                              tooltip: '删除视图',
                              onPressed: _busy ? null : () => _delete(v),
                            ),
                          ],
                        ],
                      ),
                    );
                  },
                ),
              ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: _busy ? null : () => _saveCurrent(shared: false),
          child: const Text('保存当前为个人视图'),
        ),
        if (state.isAdmin)
          TextButton(
            onPressed: _busy ? null : () => _saveCurrent(shared: true),
            child: const Text('保存当前为共享视图'),
          ),
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('关闭'),
        ),
      ],
    );
  }
}

// ================= 重复会话合并 =================

/// 合并重复会话弹窗：当前会话为源，选保留会话（候选=
/// 强标识相同的未结束真实会话，也可手填会话编号）。
/// 成功返回 true，调用方刷新列表/详情。
Future<bool> showMergeConversationDialog(
  BuildContext context, {
  required ConversationState state,
  required Conversation source,
}) async {
  final result = await showDialog<bool>(
    context: context,
    builder: (ctx) => _MergeDialog(state: state, source: source),
  );
  return result ?? false;
}

class _MergeDialog extends StatefulWidget {
  const _MergeDialog({required this.state, required this.source});
  final ConversationState state;
  final Conversation source;

  @override
  State<_MergeDialog> createState() => _MergeDialogState();
}

class _MergeDialogState extends State<_MergeDialog> {
  final _idController = TextEditingController();
  int? _targetId;
  bool _busy = false;

  @override
  void dispose() {
    _idController.dispose();
    super.dispose();
  }

  List<Conversation> get _candidates {
    final src = widget.source;
    return widget.state.conversations.where((c) {
      if (c.id == src.id || c.isDemo || c.status == 'closed') return false;
      final sameMember = src.memberId.isNotEmpty && c.memberId == src.memberId;
      final sameContact = src.contact.isNotEmpty && c.contact == src.contact;
      return sameMember || sameContact;
    }).toList();
  }

  Future<void> _merge() async {
    final targetId = _targetId ?? int.tryParse(_idController.text.trim());
    if (targetId == null || targetId <= 0) {
      _snack(context, '请选择保留会话或填写保留会话编号');
      return;
    }
    final ok = await _confirm(
      context,
      title: '合并重复会话（不可撤销）',
      body:
          '把会话 #${widget.source.id} 并入保留会话 #$targetId：'
          '消息/内部备注/关联工单/关注/跟进提醒迁入，标签合并、'
          '未读相加；本会话关闭并标记已合并，不进列表/统计，'
          '访客侧留合并提示。只认会员标识或联系方式相同的'
          '同一客户，标识不同服务端会拒绝。',
      confirmLabel: '确认合并',
    );
    if (!ok || !mounted) return;
    setState(() => _busy = true);
    try {
      final r = await widget.state.api.mergeConversations(
        sourceId: widget.source.id,
        targetId: targetId,
      );
      if (!mounted) return;
      _snack(
        context,
        r.message.isNotEmpty
            ? r.message
            : '已合并：迁入消息 ${r.movedMessages}、备注 ${r.movedNotes}、工单 ${r.movedTickets}',
      );
      Navigator.pop(context, true);
    } catch (e) {
      if (mounted) _snack(context, '合并失败：$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final candidates = _candidates;
    return AlertDialog(
      title: const Text('合并重复会话'),
      content: SizedBox(
        width: 560,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              '当前会话 #${widget.source.id}（${widget.source.visitorName}）'
              '将并入保留会话。候选为会员标识/联系方式相同的'
              '未结束真实会话；演示会话不能合并。',
              style: _subStyle,
            ),
            const SizedBox(height: 12),
            if (candidates.isEmpty)
              const Text(
                '当前列表里没有强标识相同的候选会话，可在下方手填保留会话编号（标识不同服务端拒绝，防串话）。',
                style: _hintStyle,
              )
            else
              Flexible(
                child: RadioGroup<int>(
                  groupValue: _targetId,
                  onChanged: (v) => setState(() => _targetId = v),
                  child: ListView.builder(
                    shrinkWrap: true,
                    itemCount: candidates.length,
                    itemBuilder: (ctx, i) {
                      final c = candidates[i];
                      return RadioListTile<int>(
                        dense: true,
                        value: c.id,
                        title: Text(
                          '#${c.id} ${c.visitorName}（${c.channel}）',
                          overflow: TextOverflow.ellipsis,
                        ),
                        subtitle: Text(
                          '状态 ${c.status} · 接待 ${c.assignee.isEmpty ? '无人' : c.assignee} · 未读 ${c.unread}',
                          style: _hintStyle,
                        ),
                      );
                    },
                  ),
                ),
              ),
            const SizedBox(height: 8),
            TextField(
              controller: _idController,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(
                labelText: '或手填保留会话编号',
                hintText: '如 123',
              ),
              onChanged: (_) => setState(() => _targetId = null),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: _busy ? null : () => Navigator.pop(context, false),
          child: const Text('取消'),
        ),
        FilledButton(onPressed: _busy ? null : _merge, child: const Text('合并')),
      ],
    );
  }
}

// ================= 交接摘要编辑 =================

/// 编辑并确认交接摘要弹窗。成功返回 true。
Future<bool> showHandoffSummaryDialog(
  BuildContext context, {
  required ConversationState state,
  required Conversation conversation,
}) async {
  final result = await showDialog<bool>(
    context: context,
    builder: (ctx) => _HandoffDialog(state: state, conversation: conversation),
  );
  return result ?? false;
}

class _HandoffDialog extends StatefulWidget {
  const _HandoffDialog({required this.state, required this.conversation});
  final ConversationState state;
  final Conversation conversation;

  @override
  State<_HandoffDialog> createState() => _HandoffDialogState();
}

class _HandoffDialogState extends State<_HandoffDialog> {
  late final _demand = TextEditingController(
    text: widget.conversation.handoffSummary?.demand ?? '',
  );
  late final _attempted = TextEditingController(
    text: widget.conversation.handoffSummary?.attempted ?? '',
  );
  late final _emotion = TextEditingController(
    text: widget.conversation.handoffSummary?.emotionIntent ?? '',
  );
  late final _keyInfo = TextEditingController(
    text: widget.conversation.handoffSummary?.keyInfo ?? '',
  );
  late final _todo = TextEditingController(
    text: widget.conversation.handoffSummary?.todo ?? '',
  );
  bool _confirmEdit = true;
  bool _busy = false;

  @override
  void dispose() {
    for (final c in [_demand, _attempted, _emotion, _keyInfo, _todo]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    final summary = HandoffSummary(
      demand: _demand.text.trim(),
      attempted: _attempted.text.trim(),
      emotionIntent: _emotion.text.trim(),
      keyInfo: _keyInfo.text.trim(),
      todo: _todo.text.trim(),
    );
    if (summary.isEmpty) {
      _snack(context, '交接摘要不能全为空，请至少填写客户诉求');
      return;
    }
    setState(() => _busy = true);
    try {
      final r = await widget.state.api.updateHandoffSummary(
        conversationId: widget.conversation.id,
        summary: summary,
        confirm: _confirmEdit,
      );
      if (!mounted) return;
      _snack(
        context,
        r.confirmedBy.isNotEmpty
            ? '交接摘要已保存并由 ${r.confirmedBy} 确认'
            : '交接摘要已保存（未确认）',
      );
      Navigator.pop(context, true);
    } catch (e) {
      if (mounted) _snack(context, '保存失败：$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Widget _field(String label, TextEditingController c, int maxLength) =>
      Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: TextField(
          controller: c,
          maxLength: maxLength,
          maxLines: 2,
          decoration: InputDecoration(labelText: label),
        ),
      );

  @override
  Widget build(BuildContext context) {
    final conv = widget.conversation;
    return AlertDialog(
      title: const Text('编辑交接摘要'),
      content: SizedBox(
        width: 560,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                '只有当前接待客服、转接发起人、待接手指定客服/'
                '技能组成员或管理员可编辑确认；保存后来源标为'
                '人工编辑并同步待接手转接快照，访客侧不下发。'
                '${conv.handoffSummaryConfirmedBy.isNotEmpty ? '当前已由 ${conv.handoffSummaryConfirmedBy} 确认。' : ''}',
                style: _subStyle,
              ),
              const SizedBox(height: 12),
              _field('客户诉求', _demand, 500),
              _field('已尝试方案', _attempted, 500),
              _field('情绪 / 意图', _emotion, 300),
              _field('关键信息', _keyInfo, 500),
              _field('待办', _todo, 500),
              CheckboxListTile(
                dense: true,
                contentPadding: EdgeInsets.zero,
                value: _confirmEdit,
                onChanged: (v) => setState(() => _confirmEdit = v ?? true),
                title: const Text('保存并确认（记录确认人与时间）'),
              ),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: _busy ? null : () => Navigator.pop(context, false),
          child: const Text('取消'),
        ),
        FilledButton(onPressed: _busy ? null : _save, child: const Text('保存')),
      ],
    );
  }
}

// ================= 消息翻译 =================

/// 翻译一条文本消息弹窗：选目标语言后调服务端，译文
/// 标注「机器翻译」与语言判定来源；未开启/未配置实时
/// 互译/语言不确定/同语言/失败如实显示服务端原话，
/// 明示只显示原文，不编造译文。
Future<void> showTranslateDialog(
  BuildContext context, {
  required JuzhongApi api,
  required int conversationId,
  required Message message,
}) {
  return showDialog<void>(
    context: context,
    builder: (ctx) => _TranslateDialog(
      api: api,
      conversationId: conversationId,
      message: message,
    ),
  );
}

class _TranslateDialog extends StatefulWidget {
  const _TranslateDialog({
    required this.api,
    required this.conversationId,
    required this.message,
  });
  final JuzhongApi api;
  final int conversationId;
  final Message message;

  @override
  State<_TranslateDialog> createState() => _TranslateDialogState();
}

class _TranslateDialogState extends State<_TranslateDialog> {
  String _locale = 'zh-CN';
  TranslateMessageResult? _result;
  String? _error;
  bool _busy = false;

  Future<void> _translate() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final r = await widget.api.translateMessage(
        conversationId: widget.conversationId,
        messageId: widget.message.id,
        targetLocale: _locale,
      );
      if (mounted) setState(() => _result = r);
    } catch (e) {
      if (mounted) setState(() => _error = '$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final r = _result;
    return AlertDialog(
      title: const Text('翻译消息'),
      content: SizedBox(
        width: 520,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              widget.message.hasMachineTranslation ? '原文（正文为机器翻译译文）' : '原文',
              style: _hintStyle,
            ),
            const SizedBox(height: 4),
            SelectableText(
              widget.message.hasTranslationOriginal
                  ? widget.message.translationOriginalBody
                  : widget.message.body,
            ),
            if (widget.message.hasMachineTranslation &&
                widget.message.hasTranslationOriginal) ...[
              const SizedBox(height: 8),
              const Text('译文（机器翻译）', style: _hintStyle),
              const SizedBox(height: 4),
              SelectableText(widget.message.body),
            ],
            const SizedBox(height: 12),
            Row(
              children: [
                const Text('译为：'),
                const SizedBox(width: 8),
                DropdownButton<String>(
                  value: _locale,
                  items: [
                    for (final (code, label) in translateLocales)
                      DropdownMenuItem(value: code, child: Text(label)),
                  ],
                  onChanged: _busy
                      ? null
                      : (v) => setState(() => _locale = v ?? 'zh-CN'),
                ),
                const SizedBox(width: 12),
                FilledButton(
                  onPressed: _busy ? null : _translate,
                  child: Text(_busy ? '翻译中…' : '翻译'),
                ),
              ],
            ),
            const SizedBox(height: 12),
            if (_error != null)
              Text(
                '翻译失败：$_error（消息按原文显示）',
                style: const TextStyle(color: AppColors.danger),
              )
            else if (r != null && r.isOk) ...[
              Text(
                '译文（机器翻译）'
                '${r.sourceLocale.isNotEmpty ? '（源语言：${r.sourceLocaleLabel}）' : ''}'
                '${r.localeSourceLabel.isNotEmpty ? ' · 判定：${r.localeSourceLabel}' : ''}'
                '${r.cached ? ' · 译文缓存（未再调用翻译服务）' : ''}',
                style: _hintStyle,
              ),
              const SizedBox(height: 4),
              SelectableText(r.translatedText),
            ] else if (r != null)
              Text(
                '${r.noticeText}'
                '${r.sourceLocale.isNotEmpty ? '（识别源语言：${r.sourceLocaleLabel}）' : ''}'
                '${r.localeSourceLabel.isNotEmpty ? '（判定：${r.localeSourceLabel}）' : ''}',
                style: const TextStyle(color: AppColors.warningText),
              )
            else
              const Text(
                '翻译经管理员自备的翻译 Webhook 完成；未开启、未配置实时互译或语言不确定时只显示原文。',
                style: _hintStyle,
              ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('关闭'),
        ),
      ],
    );
  }
}

// ================= 标签治理（管理页） =================

class TagGovernanceTab extends StatefulWidget {
  const TagGovernanceTab({super.key, required this.api, required this.isAdmin});
  final JuzhongApi api;
  final bool isAdmin;

  @override
  State<TagGovernanceTab> createState() => _TagGovernanceTabState();
}

class _TagGovernanceTabState extends State<TagGovernanceTab> {
  TagUsageList? _data;
  String? _error;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    if (widget.isAdmin) _load();
  }

  Future<void> _load() async {
    try {
      final data = await widget.api.listTagUsage();
      if (mounted) {
        setState(() {
          _data = data;
          _error = null;
        });
      }
    } catch (e) {
      if (mounted) setState(() => _error = '$e');
    }
  }

  Future<void> _rename(TagUsage item) async {
    final controller = TextEditingController(text: item.tag);
    final toTag = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('重命名标签「${item.tag}」'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            TextField(
              controller: controller,
              autofocus: true,
              maxLength: 30,
              decoration: const InputDecoration(labelText: '新标签名'),
            ),
            const Text('会话/宏/触发器/质检规则四处引用同批改；改到已有标签即合并去重。', style: _hintStyle),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('取消'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, controller.text.trim()),
            child: const Text('重命名'),
          ),
        ],
      ),
    );
    if (toTag == null || toTag.isEmpty || toTag == item.tag || !mounted) {
      return;
    }
    setState(() => _busy = true);
    try {
      final r = await widget.api.renameTag(fromTag: item.tag, toTag: toTag);
      if (!mounted) return;
      _snack(context, '已改名为「${r.toTag}」：${r.summary}');
      await _load();
    } catch (e) {
      if (mounted) _snack(context, '重命名失败：$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _delete(TagUsage item) async {
    final ok = await _confirm(
      context,
      title: '删除标签',
      body:
          '从会话/宏/触发器中一并移除标签「${item.tag}」？'
          '若会掏空宏唯一一步、触发器条件/动作或质检规则，'
          '服务端整批拒绝并点名，先改那些配置再删。',
      confirmLabel: '删除',
    );
    if (!ok || !mounted) return;
    setState(() => _busy = true);
    try {
      final r = await widget.api.deleteTag(tag: item.tag);
      if (!mounted) return;
      _snack(context, '已删除标签「${item.tag}」：${r.summary}');
      await _load();
    } catch (e) {
      if (mounted) _snack(context, '删除失败：$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (!widget.isAdmin) {
      return const Center(child: Text('标签治理仅管理员可用：查看全量标签用量、重命名合并与删除清理。'));
    }
    final data = _data;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Text(
              data == null ? '标签治理' : '标签治理（共 ${data.total} 个）',
              style: const TextStyle(fontWeight: FontWeight.w600),
            ),
            const SizedBox(width: 12),
            const Expanded(
              child: Text(
                '用量含真实会话/宏/触发器条件与动作/质检规则引用；'
                '意图: 系统标签不可改名删除。',
                style: _hintStyle,
              ),
            ),
            IconButton(
              icon: const Icon(Icons.refresh),
              tooltip: '刷新',
              onPressed: _busy ? null : _load,
            ),
          ],
        ),
        const SizedBox(height: 8),
        Expanded(
          child: _error != null
              ? Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        '加载失败：$_error',
                        style: const TextStyle(color: AppColors.danger),
                      ),
                      const SizedBox(height: 8),
                      OutlinedButton(onPressed: _load, child: const Text('重试')),
                    ],
                  ),
                )
              : data == null
              ? const Center(child: CircularProgressIndicator())
              : data.items.isEmpty
              ? const Center(child: Text('暂无标签', style: _hintStyle))
              : ListView.builder(
                  itemCount: data.items.length,
                  itemBuilder: (ctx, i) {
                    final item = data.items[i];
                    return ListTile(
                      dense: true,
                      title: Text(item.tag, overflow: TextOverflow.ellipsis),
                      subtitle: Text(
                        '会话 ${item.conversations} · 宏 ${item.macros} · '
                        '触发器条件 ${item.triggerConditions} · '
                        '触发器动作 ${item.triggerActions} · '
                        '质检规则 ${item.qaRules}'
                        '${item.system ? ' · 系统标签不可改删' : ''}',
                        style: _hintStyle,
                      ),
                      trailing: item.system
                          ? null
                          : Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                TextButton(
                                  onPressed: _busy ? null : () => _rename(item),
                                  child: const Text('重命名/合并'),
                                ),
                                IconButton(
                                  icon: const Icon(
                                    Icons.delete_outline,
                                    size: 18,
                                  ),
                                  tooltip: '删除标签',
                                  onPressed: _busy ? null : () => _delete(item),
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

// ================= 账号状态总览（管理页） =================

class AccountStatusTab extends StatefulWidget {
  const AccountStatusTab({super.key, required this.api});
  final JuzhongApi api;

  @override
  State<AccountStatusTab> createState() => _AccountStatusTabState();
}

class _AccountStatusTabState extends State<AccountStatusTab> {
  AccountStatusOverview? _data;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final data = await widget.api.getAccountStatusOverview();
      if (mounted) {
        setState(() {
          _data = data;
          _error = null;
        });
      }
    } catch (e) {
      if (mounted) setState(() => _error = '$e');
    }
  }

  Color _severityColor(String severity) => switch (severity) {
    'critical' => AppColors.danger,
    'warn' => AppColors.warningText,
    _ => AppColors.success,
  };

  @override
  Widget build(BuildContext context) {
    final data = _data;
    if (_error != null) {
      return Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              '加载失败：$_error',
              style: const TextStyle(color: AppColors.danger),
            ),
            const SizedBox(height: 8),
            OutlinedButton(onPressed: _load, child: const Text('重试')),
          ],
        ),
      );
    }
    if (data == null) {
      return const Center(child: CircularProgressIndicator());
    }
    return SingleChildScrollView(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(
                data.severity == 'ok'
                    ? Icons.check_circle_outline
                    : Icons.warning_amber_outlined,
                color: _severityColor(data.severity),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  data.headline.isEmpty ? '账号状态正常' : data.headline,
                  style: TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w600,
                    color: _severityColor(data.severity),
                  ),
                ),
              ),
              IconButton(
                icon: const Icon(Icons.refresh),
                tooltip: '刷新',
                onPressed: _load,
              ),
            ],
          ),
          const SizedBox(height: 12),
          Wrap(
            spacing: 12,
            runSpacing: 12,
            children: [
              _statusCard(
                '授权档位',
                data.tierLabel.isEmpty ? data.tier : data.tierLabel,
                [
                  if (data.licenceMessage.isNotEmpty) data.licenceMessage,
                  if (data.trialDaysLeft > 0) '试用剩余 ${data.trialDaysLeft} 天',
                  if (data.maintenanceUntil.isNotEmpty)
                    '维护到期 ${data.maintenanceUntil}'
                        '${data.maintenanceDaysLeft != null ? '（剩 ${data.maintenanceDaysLeft} 天）' : ''}',
                  data.proFeatures ? '专业版功能已开通' : '专业版功能未开通',
                ].join('\n'),
              ),
              _statusCard(
                '在线坐席',
                data.seatsUnlimited
                    ? '${data.seatsOnline} / 不限'
                    : '${data.seatsOnline} / ${data.seatsLimit}',
                data.accountStatus == 'seatsFull' ? '坐席已满' : '坐席用量正常',
              ),
              _statusCard(
                'AI 额度',
                data.aiQuotaMode == 'pack'
                    ? '余额 ${data.aiQuotaBalance} 条'
                    : '自备模型（只计量不扣费）',
                data.aiQuotaExhausted
                    ? '额度已用尽'
                    : data.aiQuotaLowBalance
                    ? '余额偏低'
                    : '额度正常',
              ),
              _statusCard('未读系统通知', '${data.unreadNotices} 条', '在工作台系统通知入口查看'),
            ],
          ),
          if (data.hints.isNotEmpty) ...[
            const SizedBox(height: 16),
            const Text('提示', style: TextStyle(fontWeight: FontWeight.w600)),
            const SizedBox(height: 8),
            for (final hint in data.hints)
              Padding(
                padding: const EdgeInsets.only(bottom: 6),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Icon(
                      hint.level == 'info'
                          ? Icons.info_outline
                          : Icons.warning_amber_outlined,
                      size: 16,
                      color: _severityColor(
                        hint.level == 'info' ? 'ok' : hint.level,
                      ),
                    ),
                    const SizedBox(width: 6),
                    Expanded(child: Text(hint.text)),
                  ],
                ),
              ),
          ],
        ],
      ),
    );
  }

  Widget _statusCard(String title, String value, String detail) {
    return Container(
      width: 260,
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppColors.cardBg,
        border: Border.all(color: AppColors.border),
        borderRadius: BorderRadius.circular(8),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(title, style: _hintStyle),
          const SizedBox(height: 4),
          Text(
            value,
            style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
          ),
          if (detail.isNotEmpty) ...[
            const SizedBox(height: 4),
            Text(detail, style: _subStyle),
          ],
        ],
      ),
    );
  }
}
