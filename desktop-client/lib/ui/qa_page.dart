/// 质检中心页（API.md §3.13.2 敏感词、§3.13.3 抽检质检）。
///
/// 全部动作均为管理员权限；普通客服打开本页时只显示
/// “仅管理员可查看”，不调用任何质检接口、不编造内容。
///
/// - 抽检规则管理：listQaSampleRules / saveQaSampleRule /
///   deleteQaSampleRule / runQaSampling（按规则或全部启用规则执行）。
/// - 质检队列：listQaQueue（按状态/客服/技能组/日期筛选），
///   复核评分 reviewQuality：同意 AI 分或修正分数 + 评语必填，
///   复核前后分数都保留（AI 原分不动，复核分覆盖最终结论）；
///   无模型时 AI 分为空，必须填修正分。
/// - 服务评分报表：getQualityReport（按客服/技能组/时间段，
///   评分分布/解决率/平均分/敏感词命中）与 CSV 导出
///   exportQualityReportCsv（服务端给文件名，客户端保存为文件）。
/// - 敏感词管理：listSensitiveWords / saveSensitiveWord /
///   setSensitiveWordEnabled / deleteSensitiveWord /
///   listSensitiveLogs（命中检测为子串规则匹配，不依赖大模型）。
/// - 手动单条抽检：sampleConversation。
///
/// 质检类接口无分页参数（缺口 G11），队列与报表不做“循环分页”
/// 假装取全量；配置类接口不轮询，进入页面与写操作后拉取。
library;

import 'dart:convert';

import 'package:file_picker/file_picker.dart';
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

String _fmtDate(DateTime? dt) {
  if (dt == null) return '';
  final l = dt.toLocal();
  String two(int n) => n.toString().padLeft(2, '0');
  return '${l.year}-${two(l.month)}-${two(l.day)}';
}

void _snack(BuildContext context, String message) {
  ScaffoldMessenger.of(
    context,
  ).showSnackBar(SnackBar(content: Text(message)));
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

Future<DateTime?> _pickDate(BuildContext context, DateTime? initial) async {
  final now = DateTime.now();
  return showDatePicker(
    context: context,
    initialDate: initial ?? now,
    firstDate: DateTime(now.year - 2),
    lastDate: now,
  );
}

String _sentimentLabel(String? s) => switch (s) {
  'positive' => '积极',
  'negative' => '消极',
  'neutral' => '中性',
  _ => '未判定',
};

String _reviewStatusLabel(String s) =>
    s == 'reviewed' ? '已复核' : '待复核';

/// 主按钮样式：像素参考主按钮高 46–52px，取 48px（DESIGN-SYSTEM
/// 的按钮默认 36px 只适用于次要按钮；ElevatedButton 均为主要操作）。
ButtonStyle _primaryButtonStyle() =>
    ElevatedButton.styleFrom(minimumSize: const Size(0, 48));

class QaPage extends StatefulWidget {
  const QaPage({
    super.key,
    required this.api,
    required this.isAdmin,
  });

  /// 服务端动作封装（由工作台注入）。
  final JuzhongApi api;

  /// 是否为管理员（质检全部动作均为管理员权限）。
  final bool isAdmin;

  @override
  State<QaPage> createState() => _QaPageState();
}

class _QaPageState extends State<QaPage> with SingleTickerProviderStateMixin {
  late final TabController _tabs;

  @override
  void initState() {
    super.initState();
    _tabs = TabController(length: 4, vsync: this);
  }

  @override
  void dispose() {
    _tabs.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (!widget.isAdmin) {
      return const _AdminOnlyGate(
        title: '质检中心',
        message: '仅管理员可查看质检中心。抽检规则、质检队列、服务评分报表与敏感词管理均为管理员权限。',
      );
    }
    return Padding(
      padding: const EdgeInsets.all(24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text(
            '质检中心',
            style: TextStyle(fontSize: 20, fontWeight: FontWeight.w600),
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
              Tab(text: '质检队列'),
              Tab(text: '抽检规则'),
              Tab(text: '服务评分'),
              Tab(text: '敏感词'),
            ],
          ),
          const SizedBox(height: 16),
          Expanded(
            child: TabBarView(
              controller: _tabs,
              children: [
                _QaQueueTab(api: widget.api),
                _QaRulesTab(api: widget.api),
                _QualityReportTab(api: widget.api),
                _SensitiveWordsTab(api: widget.api),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// 非管理员提示页：不调用接口、不编造内容。
class _AdminOnlyGate extends StatelessWidget {
  const _AdminOnlyGate({required this.title, required this.message});

  final String title;
  final String message;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.all(24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(title, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w600)),
          const SizedBox(height: 16),
          Expanded(
            child: Card(
              child: Center(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Image.asset(
                      'assets/images/mascot-main.png',
                      width: 120,
                      height: 120,
                    ),
                    const SizedBox(height: 16),
                    Text(
                      message,
                      style: const TextStyle(
                        fontSize: 14,
                        color: AppColors.textSecondary,
                      ),
                      textAlign: TextAlign.center,
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

// ==================== 质检队列 ====================

class _QaQueueTab extends StatefulWidget {
  const _QaQueueTab({required this.api});

  final JuzhongApi api;

  @override
  State<_QaQueueTab> createState() => _QaQueueTabState();
}

class _QaQueueTabState extends State<_QaQueueTab> {
  QaQueueResult? _result;
  bool _loading = false;
  String? _error;
  String _status = 'all';
  final _agentController = TextEditingController();
  final _groupController = TextEditingController();
  final _fromController = TextEditingController();
  final _toController = TextEditingController();
  final _sampleController = TextEditingController();
  DateTime? _from;
  DateTime? _to;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _agentController.dispose();
    _groupController.dispose();
    _fromController.dispose();
    _toController.dispose();
    _sampleController.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final result = await widget.api.listQaQueue(
        status: _status == 'all' ? 'all' : _status,
        agent: _agentController.text.trim().isEmpty
            ? null
            : _agentController.text.trim(),
        group: _groupController.text.trim().isEmpty
            ? null
            : _groupController.text.trim(),
        from: _from == null ? null : _fmtDate(_from),
        to: _to == null ? null : _fmtDate(_to),
      );
      if (!mounted) return;
      setState(() {
        _result = result;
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
        _error = '加载质检队列失败：$e';
        _loading = false;
      });
    }
  }

  Future<void> _sampleOne() async {
    final id = int.tryParse(_sampleController.text.trim());
    if (id == null) {
      _snack(context, '请填写要抽检的会话 id（数字）');
      return;
    }
    try {
      final r = await widget.api.sampleConversation(conversationId: id);
      if (!mounted) return;
      _snack(
        context,
        r.already ? '会话 #$id 已在质检队列中' : '会话 #$id 已加入质检队列',
      );
      _sampleController.clear();
      _load();
    } on ApiException catch (e) {
      if (!mounted) return;
      _snack(context, e.message);
    }
  }

  void _openReview(QaSample item) {
    showDialog<void>(
      context: context,
      builder: (ctx) => _ReviewDialog(
        api: widget.api,
        item: item,
        onDone: () {
          _snack(context, '复核已保存');
          _load();
        },
        onError: (msg) => _snack(context, msg),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final result = _result;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Wrap(
          spacing: 12,
          runSpacing: 12,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            SizedBox(
              width: 140,
              child: DropdownButtonFormField<String>(
                key: ValueKey(_status),
                initialValue: _status,
                decoration: const InputDecoration(labelText: '复核状态'),
                items: const [
                  DropdownMenuItem(value: 'all', child: Text('全部')),
                  DropdownMenuItem(value: 'pending_review', child: Text('待复核')),
                  DropdownMenuItem(value: 'reviewed', child: Text('已复核')),
                ],
                onChanged: (v) {
                  if (v != null) setState(() => _status = v);
                },
              ),
            ),
            SizedBox(
              width: 140,
              child: TextField(
                controller: _agentController,
                decoration: const InputDecoration(labelText: '客服'),
              ),
            ),
            SizedBox(
              width: 140,
              child: TextField(
                controller: _groupController,
                decoration: const InputDecoration(labelText: '技能组'),
              ),
            ),
            SizedBox(
              width: 150,
              child: TextField(
                controller: _fromController,
                readOnly: true,
                decoration: const InputDecoration(labelText: '开始日期'),
                onTap: () async {
                  final d = await _pickDate(context, _from);
                  if (d != null) {
                    setState(() {
                      _from = d;
                      _fromController.text = _fmtDate(d);
                    });
                  }
                },
              ),
            ),
            SizedBox(
              width: 150,
              child: TextField(
                controller: _toController,
                readOnly: true,
                decoration: const InputDecoration(labelText: '结束日期'),
                onTap: () async {
                  final d = await _pickDate(context, _to);
                  if (d != null) {
                    setState(() {
                      _to = d;
                      _toController.text = _fmtDate(d);
                    });
                  }
                },
              ),
            ),
            ElevatedButton.icon(
              style: _primaryButtonStyle(),
              onPressed: _load,
              icon: const Icon(Icons.search, size: 16),
              label: const Text('查询'),
            ),
            OutlinedButton.icon(
              onPressed: () {
                setState(() {
                  _status = 'all';
                  _agentController.clear();
                  _groupController.clear();
                  _from = null;
                  _to = null;
                  _fromController.clear();
                  _toController.clear();
                });
                _load();
              },
              icon: const Icon(Icons.clear, size: 16),
              label: const Text('清空筛选'),
            ),
          ],
        ),
        const SizedBox(height: 12),
        Row(
          children: [
            if (result != null)
              Text(
                '待复核 ${result.pending} · 已复核 ${result.reviewed} · 共 ${result.total} 条',
                style: const TextStyle(fontSize: 12, color: AppColors.textHint),
              ),
            const Spacer(),
            SizedBox(
              width: 150,
              child: TextField(
                controller: _sampleController,
                decoration: const InputDecoration(
                  hintText: '会话 id',
                  contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                ),
                keyboardType: TextInputType.number,
              ),
            ),
            const SizedBox(width: 8),
            OutlinedButton.icon(
              onPressed: _sampleOne,
              icon: const Icon(Icons.add_task_outlined, size: 16),
              label: const Text('手动抽检'),
            ),
          ],
        ),
        const SizedBox(height: 12),
        Expanded(child: _buildList(result)),
      ],
    );
  }

  Widget _buildList(QaQueueResult? result) {
    if (_loading && result == null) {
      return const Card(child: Center(child: CircularProgressIndicator()));
    }
    if (_error != null) {
      return Card(
        child: Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(_error!, style: const TextStyle(color: AppColors.danger)),
              const SizedBox(height: 8),
              OutlinedButton(onPressed: _load, child: const Text('重试')),
            ],
          ),
        ),
      );
    }
    final items = result?.items ?? const <QaSample>[];
    if (items.isEmpty) {
      return const Card(
        child: Center(
          child: Text('质检队列为空', style: TextStyle(color: AppColors.textHint)),
        ),
      );
    }
    return Card(
      child: ListView.separated(
        itemCount: items.length,
        separatorBuilder: (_, _) =>
            const Divider(height: 1, indent: 16, endIndent: 16),
        itemBuilder: (context, i) {
          final item = items[i];
          return ListTile(
            title: Row(
              children: [
                Expanded(
                  child: Text(
                    '会话 #${item.conversationId} · ${item.visitorName.isEmpty ? '访客' : item.visitorName}',
                    style: const TextStyle(fontWeight: FontWeight.w500),
                  ),
                ),
                StatusChip(
                  kind: item.reviewStatus == 'reviewed'
                      ? StatusKind.success
                      : StatusKind.pending,
                  label: _reviewStatusLabel(item.reviewStatus),
                ),
              ],
            ),
            subtitle: Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    '客服 ${item.assignee.isEmpty ? '—' : item.assignee}'
                    '${item.routingGroup.isEmpty ? '' : ' · 技能组 ${item.routingGroup}'}'
                    ' · ${item.source == 'sampled' ? '抽检' : '关闭时自动生成'}'
                    '${item.sampleRule.isEmpty ? '' : ' · 规则 ${item.sampleRule}'}',
                    style: const TextStyle(fontSize: 12, color: AppColors.textSecondary),
                  ),
                  const SizedBox(height: 4),
                  Wrap(
                    spacing: 6,
                    children: [
                      StatusChip(
                        kind: item.qualityScore == null
                            ? StatusKind.draft
                            : StatusKind.inProgress,
                        label: 'AI 分：${item.qualityScore?.toString() ?? '无'}',
                      ),
                      if (item.finalScore != null)
                        StatusChip(
                          kind: StatusKind.success,
                          label: '复核分：${item.finalScore}',
                        ),
                      StatusChip(
                        kind: StatusKind.draft,
                        label: '情绪：${_sentimentLabel(item.sentiment)}',
                      ),
                      if (item.sensitiveHits.isNotEmpty)
                        const StatusChip(
                          kind: StatusKind.failed,
                          label: '敏感词命中',
                        ),
                    ],
                  ),
                  if (item.reviewStatus == 'reviewed')
                    Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: Text(
                        '复核：${item.reviewer.isEmpty ? '—' : item.reviewer}'
                        '${item.reviewComment.isEmpty ? '' : ' · ${item.reviewComment}'}',
                        style: const TextStyle(fontSize: 12, color: AppColors.textHint),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                ],
              ),
            ),
            trailing: TextButton(
              onPressed: () => _openReview(item),
              child: Text(item.reviewStatus == 'reviewed' ? '查看复核' : '复核'),
            ),
          );
        },
      ),
    );
  }
}

/// 复核评分弹窗：同意 AI 分或修正分数 + 评语必填；复核前后分数都保留。
class _ReviewDialog extends StatefulWidget {
  const _ReviewDialog({
    required this.api,
    required this.item,
    required this.onDone,
    required this.onError,
  });

  final JuzhongApi api;
  final QaSample item;
  final VoidCallback onDone;
  final ValueChanged<String> onError;

  @override
  State<_ReviewDialog> createState() => _ReviewDialogState();
}

class _ReviewDialogState extends State<_ReviewDialog> {
  bool _agree = true;
  int? _finalScore;
  bool? _finalResolved;
  late final TextEditingController _comment;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _comment = TextEditingController(text: widget.item.reviewComment);
    // 已复核过的，再次打开时回显上次复核结论。
    if (widget.item.reviewStatus == 'reviewed') {
      _agree = widget.item.finalScore == widget.item.qualityScore;
      _finalScore = widget.item.finalScore;
      _finalResolved = widget.item.finalResolved;
    }
  }

  @override
  void dispose() {
    _comment.dispose();
    super.dispose();
  }

  /// 无 AI 分时必须填修正分；不同意 AI 结论时也必须填修正分。
  bool get _needsScore =>
      widget.item.qualityScore == null || !_agree;

  Future<void> _submit() async {
    final comment = _comment.text.trim();
    if (comment.isEmpty) {
      widget.onError('评语必填');
      return;
    }
    if (_needsScore && _finalScore == null) {
      widget.onError('请填写修正分数（1–5 分）');
      return;
    }
    setState(() => _saving = true);
    try {
      await widget.api.reviewQuality(
        conversationId: widget.item.conversationId,
        agree: _agree,
        comment: comment,
        finalScore: _agree ? null : _finalScore,
        finalResolved: _finalResolved,
      );
      if (!mounted) return;
      Navigator.of(context).pop();
      widget.onDone();
    } on ApiException catch (e) {
      if (!mounted) return;
      widget.onError(e.message);
    } catch (e) {
      if (!mounted) return;
      widget.onError('复核失败：$e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final item = widget.item;
    return AlertDialog(
      title: Text('复核会话 #${item.conversationId}'),
      content: SizedBox(
        width: 520,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              _ReviewRow(label: '访客', value: item.visitorName.isEmpty ? '—' : item.visitorName),
              _ReviewRow(label: '客服', value: item.assignee.isEmpty ? '—' : item.assignee),
              _ReviewRow(
                label: '来源',
                value:
                    '${item.source == 'sampled' ? '抽检入队' : '关闭时自动生成'}'
                    '${item.sampleRule.isEmpty ? '' : ' · 规则 ${item.sampleRule}'}'
                    '${item.sampledBy.isEmpty ? '' : ' · 抽检人 ${item.sampledBy}'}',
              ),
              _ReviewRow(
                label: 'AI 评分',
                value: item.qualityScore == null
                    ? '无（未配置大模型或未生成评分）'
                    : '${item.qualityScore} 分',
              ),
              _ReviewRow(
                label: 'AI 是否解决',
                value: item.resolved == null
                    ? '未判定'
                    : (item.resolved! ? '已解决' : '未解决'),
              ),
              _ReviewRow(label: '情绪', value: _sentimentLabel(item.sentiment)),
              _ReviewRow(
                label: '敏感词命中',
                value: item.sensitiveHits.isEmpty ? '无' : item.sensitiveHits,
              ),
              if (item.reviewStatus == 'reviewed') ...[
                const Divider(),
                const Text(
                  '已有复核结论（AI 原分保留，复核分覆盖最终结论）',
                  style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
                ),
                const SizedBox(height: 4),
                _ReviewRow(
                  label: '复核分',
                  value: item.finalScore == null ? '—' : '${item.finalScore} 分',
                ),
                _ReviewRow(
                  label: '复核结论',
                  value: item.finalResolved == null
                      ? '保留上次结论'
                      : (item.finalResolved! ? '已解决' : '未解决'),
                ),
                _ReviewRow(label: '复核人', value: item.reviewer.isEmpty ? '—' : item.reviewer),
                _ReviewRow(label: '复核时间', value: _fmtDateTime(item.reviewedAt)),
              ],
              const Divider(),
              const Text('复核', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
              const SizedBox(height: 8),
              RadioGroup<bool>(
                groupValue: _agree,
                onChanged: (v) => setState(() => _agree = v ?? true),
                child: const Row(
                  children: [
                    Expanded(
                      child: Row(
                        children: [
                          Radio<bool>(value: true),
                          Text('同意 AI 结论'),
                        ],
                      ),
                    ),
                    Expanded(
                      child: Row(
                        children: [
                          Radio<bool>(value: false),
                          Text('不同意，修正'),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              Row(
                children: [
                  Expanded(
                    child: DropdownButtonFormField<int>(
                      key: ValueKey(_finalScore),
                      initialValue: _finalScore,
                      decoration: InputDecoration(
                        labelText: _needsScore ? '修正分数 *' : '修正分数',
                      ),
                      items: [1, 2, 3, 4, 5]
                          .map((s) => DropdownMenuItem(value: s, child: Text('$s 分')))
                          .toList(),
                      onChanged: (v) => setState(() => _finalScore = v),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: DropdownButtonFormField<bool>(
                      key: ValueKey(_finalResolved),
                      initialValue: _finalResolved,
                      decoration: const InputDecoration(labelText: '是否解决'),
                      items: const [
                        DropdownMenuItem(value: null, child: Text('保留上次结论')),
                        DropdownMenuItem(value: true, child: Text('已解决')),
                        DropdownMenuItem(value: false, child: Text('未解决')),
                      ],
                      onChanged: (v) => setState(() => _finalResolved = v),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _comment,
                decoration: const InputDecoration(
                  labelText: '评语 *',
                  hintText: '复核评语（必填，1–500 字）',
                ),
                maxLines: 3,
                maxLength: 500,
              ),
              const Padding(
                padding: EdgeInsets.only(top: 4),
                child: Text(
                  '复核后 AI 原分保留不动，复核分作为最终结论；不填“是否解决”时保留上次结论。',
                  style: TextStyle(fontSize: 12, color: AppColors.textHint),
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
          style: _primaryButtonStyle(),
          onPressed: _saving ? null : _submit,
          child: _saving
              ? const SizedBox(
                  width: 16,
                  height: 16,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : const Text('提交复核'),
        ),
      ],
    );
  }
}

class _ReviewRow extends StatelessWidget {
  const _ReviewRow({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 96,
            child: Text(label, style: const TextStyle(fontSize: 14, color: AppColors.textSecondary)),
          ),
          Expanded(child: Text(value, style: const TextStyle(fontSize: 14))),
        ],
      ),
    );
  }
}

// ==================== 抽检规则 ====================

class _QaRulesTab extends StatefulWidget {
  const _QaRulesTab({required this.api});

  final JuzhongApi api;

  @override
  State<_QaRulesTab> createState() => _QaRulesTabState();
}

class _QaRulesTabState extends State<_QaRulesTab> {
  List<QaSampleRule> _rules = [];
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
      final rules = await widget.api.listQaSampleRules();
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
        _error = '加载抽检规则失败：$e';
        _loading = false;
      });
    }
  }

  Future<void> _runSampling({int? ruleId, String? ruleName}) async {
    try {
      final r = await widget.api.runQaSampling(ruleId: ruleId);
      if (!mounted) return;
      _snack(
        context,
        '${ruleName == null ? '全部启用规则' : '规则「$ruleName」'}：'
        '匹配 ${r.matched} 条，跳过 ${r.skipped} 条，入队 ${r.sampled.length} 条'
        '${r.message.isEmpty ? '' : '（${r.message}）'}',
      );
    } on ApiException catch (e) {
      if (!mounted) return;
      _snack(context, e.message);
    }
  }

  Future<void> _delete(QaSampleRule rule) async {
    final ok = await _confirm(
      context,
      title: '删除抽检规则',
      content: '确定删除抽检规则「${rule.name}」吗？已抽检的记录会保留。',
      confirmLabel: '删除',
      danger: true,
    );
    if (!ok) return;
    try {
      await widget.api.deleteQaSampleRule(id: rule.id);
      if (!mounted) return;
      _snack(context, '抽检规则已删除');
      _load();
    } on ApiException catch (e) {
      if (!mounted) return;
      _snack(context, e.message);
    }
  }

  void _openEditor({QaSampleRule? rule}) {
    showDialog<void>(
      context: context,
      builder: (ctx) => _QaRuleEditorDialog(
        api: widget.api,
        rule: rule,
        onSaved: () {
          _snack(context, rule == null ? '抽检规则已创建' : '抽检规则已保存');
          _load();
        },
        onError: (msg) => _snack(context, msg),
      ),
    );
  }

  String _ruleDesc(QaSampleRule r) => switch (r.type) {
    'agent' => '指定客服：${r.agentName}',
    'tag' => '指定标签：${r.tag}',
    _ => '随机抽检 ${r.ratio}%',
  };

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            const Text(
              '抽检规则',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
            ),
            const SizedBox(width: 8),
            const Text(
              '关闭会话时自动生成质检，抽检按规则入队复核',
              style: TextStyle(fontSize: 12, color: AppColors.textHint),
            ),
            const Spacer(),
            OutlinedButton.icon(
              onPressed: () => _runSampling(),
              icon: const Icon(Icons.play_arrow, size: 16),
              label: const Text('按全部启用规则执行抽检'),
            ),
            const SizedBox(width: 8),
            ElevatedButton.icon(
              style: _primaryButtonStyle(),
              onPressed: () => _openEditor(),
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
                            Text(_error!, style: const TextStyle(color: AppColors.danger)),
                            const SizedBox(height: 8),
                            OutlinedButton(onPressed: _load, child: const Text('重试')),
                          ],
                        ),
                      ),
                    )
                  : _rules.isEmpty
                      ? const Card(
                          child: Center(
                            child: Text('暂无抽检规则', style: TextStyle(color: AppColors.textHint)),
                          ),
                        )
                      : Card(
                          child: ListView.separated(
                            itemCount: _rules.length,
                            separatorBuilder: (_, _) =>
                                const Divider(height: 1, indent: 16, endIndent: 16),
                            itemBuilder: (context, i) {
                              final r = _rules[i];
                              return ListTile(
                                title: Row(
                                  children: [
                                    Expanded(
                                      child: Text(
                                        r.name,
                                        style: const TextStyle(fontWeight: FontWeight.w500),
                                      ),
                                    ),
                                    StatusChip(
                                      kind: r.enabled ? StatusKind.success : StatusKind.draft,
                                      label: r.enabled ? '启用' : '停用',
                                    ),
                                  ],
                                ),
                                subtitle: Text(
                                  '${_ruleDesc(r)} · 创建人 ${r.createdBy.isEmpty ? '—' : r.createdBy} · ${_fmtDateTime(r.createdAt)}',
                                  style: const TextStyle(fontSize: 12, color: AppColors.textSecondary),
                                ),
                                trailing: Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    TextButton(
                                      onPressed: () => _runSampling(ruleId: r.id, ruleName: r.name),
                                      child: const Text('执行抽检'),
                                    ),
                                    TextButton(
                                      onPressed: () => _openEditor(rule: r),
                                      child: const Text('编辑'),
                                    ),
                                    TextButton(
                                      onPressed: () => _delete(r),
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

class _QaRuleEditorDialog extends StatefulWidget {
  const _QaRuleEditorDialog({
    required this.api,
    required this.rule,
    required this.onSaved,
    required this.onError,
  });

  final JuzhongApi api;
  final QaSampleRule? rule;
  final VoidCallback onSaved;
  final ValueChanged<String> onError;

  @override
  State<_QaRuleEditorDialog> createState() => _QaRuleEditorDialogState();
}

class _QaRuleEditorDialogState extends State<_QaRuleEditorDialog> {
  late final TextEditingController _name;
  late final TextEditingController _agent;
  late final TextEditingController _tag;
  late String _type;
  late double _ratio;
  late bool _enabled;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    final r = widget.rule;
    _name = TextEditingController(text: r?.name ?? '');
    _agent = TextEditingController(text: r?.agentName ?? '');
    _tag = TextEditingController(text: r?.tag ?? '');
    _type = r?.type ?? 'random';
    _ratio = (r?.ratio ?? 10).toDouble();
    _enabled = r?.enabled ?? true;
  }

  @override
  void dispose() {
    _name.dispose();
    _agent.dispose();
    _tag.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final name = _name.text.trim();
    if (name.isEmpty) {
      widget.onError('规则名不能为空');
      return;
    }
    if (_type == 'agent' && _agent.text.trim().isEmpty) {
      widget.onError('指定客服类型须填写客服姓名');
      return;
    }
    if (_type == 'tag' && _tag.text.trim().isEmpty) {
      widget.onError('指定标签类型须填写标签');
      return;
    }
    setState(() => _saving = true);
    try {
      if (widget.rule == null) {
        await widget.api.saveQaSampleRule(
          name: name,
          type: _type,
          ratio: _type == 'random' ? _ratio.round() : null,
          agentName: _type == 'agent' ? _agent.text.trim() : null,
          tag: _type == 'tag' ? _tag.text.trim() : null,
          enabled: _enabled,
        );
      } else {
        await widget.api.saveQaSampleRule(
          id: widget.rule!.id,
          name: name,
          type: _type,
          ratio: _type == 'random' ? _ratio.round() : null,
          agentName: _type == 'agent' ? _agent.text.trim() : null,
          tag: _type == 'tag' ? _tag.text.trim() : null,
          enabled: _enabled,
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

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text(widget.rule == null ? '新建抽检规则' : '编辑抽检规则'),
      content: SizedBox(
        width: 440,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: _name,
                decoration: const InputDecoration(labelText: '规则名 *'),
                maxLength: 40,
              ),
              const SizedBox(height: 8),
              DropdownButtonFormField<String>(
                key: ValueKey(_type),
                initialValue: _type,
                decoration: const InputDecoration(labelText: '类型'),
                items: const [
                  DropdownMenuItem(value: 'random', child: Text('随机比例')),
                  DropdownMenuItem(value: 'agent', child: Text('指定客服')),
                  DropdownMenuItem(value: 'tag', child: Text('指定标签')),
                ],
                onChanged: (v) {
                  if (v != null) setState(() => _type = v);
                },
              ),
              if (_type == 'random') ...[
                const SizedBox(height: 16),
                Row(
                  children: [
                    const Text('抽检比例', style: TextStyle(fontSize: 14)),
                    Expanded(
                      child: Slider(
                        value: _ratio,
                        min: 0,
                        max: 100,
                        divisions: 20,
                        label: '${_ratio.round()}%',
                        onChanged: (v) => setState(() => _ratio = v),
                      ),
                    ),
                    Text('${_ratio.round()}%', style: const TextStyle(fontSize: 14)),
                  ],
                ),
              ],
              if (_type == 'agent') ...[
                const SizedBox(height: 8),
                TextField(
                  controller: _agent,
                  decoration: const InputDecoration(labelText: '客服姓名 *'),
                  maxLength: 30,
                ),
              ],
              if (_type == 'tag') ...[
                const SizedBox(height: 8),
                TextField(
                  controller: _tag,
                  decoration: const InputDecoration(labelText: '标签 *'),
                  maxLength: 60,
                ),
              ],
              const SizedBox(height: 8),
              Row(
                children: [
                  Switch(
                    value: _enabled,
                    onChanged: (v) => setState(() => _enabled = v),
                  ),
                  const Text('启用', style: TextStyle(fontSize: 14)),
                ],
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
          style: _primaryButtonStyle(),
          onPressed: _saving ? null : _save,
          child: _saving
              ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
              : const Text('保存'),
        ),
      ],
    );
  }
}

// ==================== 服务评分报表 ====================

class _QualityReportTab extends StatefulWidget {
  const _QualityReportTab({required this.api});

  final JuzhongApi api;

  @override
  State<_QualityReportTab> createState() => _QualityReportTabState();
}

class _QualityReportTabState extends State<_QualityReportTab> {
  QualityReport? _report;
  bool _loading = false;
  String? _error;
  bool _exporting = false;
  final _agentController = TextEditingController();
  final _groupController = TextEditingController();
  final _fromController = TextEditingController();
  final _toController = TextEditingController();
  DateTime? _from;
  DateTime? _to;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _agentController.dispose();
    _groupController.dispose();
    _fromController.dispose();
    _toController.dispose();
    super.dispose();
  }

  (String?, String?, String?, String?) get _filters => (
        _agentController.text.trim().isEmpty ? null : _agentController.text.trim(),
        _groupController.text.trim().isEmpty ? null : _groupController.text.trim(),
        _from == null ? null : _fmtDate(_from),
        _to == null ? null : _fmtDate(_to),
      );

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final (agent, group, from, to) = _filters;
      final report = await widget.api.getQualityReport(
        agent: agent,
        group: group,
        from: from,
        to: to,
      );
      if (!mounted) return;
      setState(() {
        _report = report;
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
        _error = '加载服务评分报表失败：$e';
        _loading = false;
      });
    }
  }

  Future<void> _exportCsv() async {
    setState(() => _exporting = true);
    try {
      final (agent, group, from, to) = _filters;
      final result = await widget.api.exportQualityReportCsv(
        agent: agent,
        group: group,
        from: from,
        to: to,
      );
      final filename = result.filename.isEmpty
          ? 'quality-report.csv'
          : result.filename;
      final path = await FilePicker.platform.saveFile(
        dialogTitle: '保存质检报表',
        fileName: filename,
        bytes: utf8.encode(result.csv),
      );
      if (!mounted) return;
      if (path == null) {
        _snack(context, '已取消导出');
      } else {
        _snack(context, '已导出 ${result.count} 条记录到 $path');
      }
    } on ApiException catch (e) {
      if (!mounted) return;
      _snack(context, e.message);
    } catch (e) {
      if (!mounted) return;
      _snack(context, '导出失败：$e');
    } finally {
      if (mounted) setState(() => _exporting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final report = _report;
    return SingleChildScrollView(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Wrap(
            spacing: 12,
            runSpacing: 12,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              SizedBox(
                width: 140,
                child: TextField(
                  controller: _agentController,
                  decoration: const InputDecoration(labelText: '客服'),
                ),
              ),
              SizedBox(
                width: 140,
                child: TextField(
                  controller: _groupController,
                  decoration: const InputDecoration(labelText: '技能组'),
                ),
              ),
              SizedBox(
                width: 150,
                child: TextField(
                  controller: _fromController,
                  readOnly: true,
                  decoration: const InputDecoration(labelText: '开始日期'),
                  onTap: () async {
                    final d = await _pickDate(context, _from);
                    if (d != null) {
                      setState(() {
                        _from = d;
                        _fromController.text = _fmtDate(d);
                      });
                    }
                  },
                ),
              ),
              SizedBox(
                width: 150,
                child: TextField(
                  controller: _toController,
                  readOnly: true,
                  decoration: const InputDecoration(labelText: '结束日期'),
                  onTap: () async {
                    final d = await _pickDate(context, _to);
                    if (d != null) {
                      setState(() {
                        _to = d;
                        _toController.text = _fmtDate(d);
                      });
                    }
                  },
                ),
              ),
              ElevatedButton.icon(
                style: _primaryButtonStyle(),
                onPressed: _load,
                icon: const Icon(Icons.search, size: 16),
                label: const Text('查询'),
              ),
              OutlinedButton.icon(
                onPressed: _exporting ? null : _exportCsv,
                icon: const Icon(Icons.download_outlined, size: 16),
                label: Text(_exporting ? '导出中…' : '导出 CSV'),
              ),
            ],
          ),
          const SizedBox(height: 16),
          if (_loading && report == null)
            const Card(
              child: SizedBox(
                height: 200,
                child: Center(child: CircularProgressIndicator()),
              ),
            )
          else if (_error != null)
            Card(
              child: SizedBox(
                height: 200,
                child: Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(_error!, style: const TextStyle(color: AppColors.danger)),
                      const SizedBox(height: 8),
                      OutlinedButton(onPressed: _load, child: const Text('重试')),
                    ],
                  ),
                ),
              ),
            )
          else if (report != null) ...[
            _buildOverall(report.overall),
            const SizedBox(height: 16),
            _buildByAgent(report.byAgent),
          ],
        ],
      ),
    );
  }

  Widget _buildOverall(QualityReportSection o) {
    final total = o.total;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('总体', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
            const SizedBox(height: 12),
            Wrap(
              spacing: 24,
              runSpacing: 8,
              children: [
                _ReportStat(label: '会话总数', value: '$total'),
                _ReportStat(label: '已复核', value: '${o.reviewed}'),
                _ReportStat(label: '待复核', value: '${o.pending}'),
                _ReportStat(
                  label: '平均分',
                  value: o.avgScore == null ? '无样本' : '${o.avgScore!.toStringAsFixed(2)} / 5',
                ),
                _ReportStat(
                  label: '解决率',
                  value: o.resolvedRate == null
                      ? '无样本'
                      : '${(o.resolvedRate! * 100).toStringAsFixed(1)}%（${o.resolvedCount}/${o.resolvedTotal}）',
                ),
                _ReportStat(label: '敏感词命中', value: '${o.sensitiveHitCount} 次'),
              ],
            ),
            const SizedBox(height: 16),
            const Text('评分分布', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
            const SizedBox(height: 8),
            for (var score = 5; score >= 1; score--)
              _DistributionRow(
                label: '$score 分',
                value: o.distribution['$score'] ?? 0,
                max: _maxDist(o.distribution),
              ),
          ],
        ),
      ),
    );
  }

  Widget _buildByAgent(List<QualityReportSection> byAgent) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('按客服', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
            const SizedBox(height: 12),
            if (byAgent.isEmpty)
              const Text('暂无客服评分数据', style: TextStyle(fontSize: 14, color: AppColors.textHint))
            else
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: DataTable(
                  columns: const [
                    DataColumn(label: Text('客服')),
                    DataColumn(label: Text('会话数'), numeric: true),
                    DataColumn(label: Text('已复核'), numeric: true),
                    DataColumn(label: Text('待复核'), numeric: true),
                    DataColumn(label: Text('平均分'), numeric: true),
                    DataColumn(label: Text('解决率'), numeric: true),
                    DataColumn(label: Text('敏感词命中'), numeric: true),
                  ],
                  rows: byAgent
                      .map(
                        (a) => DataRow(
                          cells: [
                            DataCell(Text(a.name)),
                            DataCell(Text('${a.total}')),
                            DataCell(Text('${a.reviewed}')),
                            DataCell(Text('${a.pending}')),
                            DataCell(
                              Text(a.avgScore == null ? '—' : a.avgScore!.toStringAsFixed(2)),
                            ),
                            DataCell(
                              Text(
                                a.resolvedRate == null
                                    ? '—'
                                    : '${(a.resolvedRate! * 100).toStringAsFixed(1)}%',
                              ),
                            ),
                            DataCell(Text('${a.sensitiveHitCount}')),
                          ],
                        ),
                      )
                      .toList(),
                ),
              ),
          ],
        ),
      ),
    );
  }

  int _maxDist(Map<String, int> dist) {
    var max = 0;
    for (final v in dist.values) {
      if (v > max) max = v;
    }
    return max;
  }
}

class _ReportStat extends StatelessWidget {
  const _ReportStat({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: const TextStyle(fontSize: 12, color: AppColors.textHint)),
        const SizedBox(height: 2),
        Text(value, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w500)),
      ],
    );
  }
}

class _DistributionRow extends StatelessWidget {
  const _DistributionRow({
    required this.label,
    required this.value,
    required this.max,
  });

  final String label;
  final int value;
  final int max;

  @override
  Widget build(BuildContext context) {
    final ratio = max == 0 ? 0.0 : value / max;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        children: [
          SizedBox(width: 48, child: Text(label, style: const TextStyle(fontSize: 14))),
          Expanded(
            child: Container(
              height: 12,
              decoration: BoxDecoration(
                color: AppColors.draftBg,
                borderRadius: BorderRadius.circular(6),
              ),
              alignment: Alignment.centerLeft,
              child: FractionallySizedBox(
                widthFactor: ratio.clamp(0.02, 1.0),
                child: Container(
                  decoration: BoxDecoration(
                    color: AppColors.primary,
                    borderRadius: BorderRadius.circular(6),
                  ),
                ),
              ),
            ),
          ),
          const SizedBox(width: 8),
          SizedBox(
            width: 32,
            child: Text(value.toString(), style: const TextStyle(fontSize: 14), textAlign: TextAlign.right),
          ),
        ],
      ),
    );
  }
}

// ==================== 敏感词 ====================

class _SensitiveWordsTab extends StatefulWidget {
  const _SensitiveWordsTab({required this.api});

  final JuzhongApi api;

  @override
  State<_SensitiveWordsTab> createState() => _SensitiveWordsTabState();
}

class _SensitiveWordsTabState extends State<_SensitiveWordsTab> {
  List<SensitiveWord> _words = [];
  List<SensitiveLog> _logs = [];
  bool _loading = false;
  bool _logsLoading = false;
  String? _error;
  String? _logsError;
  final _convController = TextEditingController();
  final _fromController = TextEditingController();
  final _toController = TextEditingController();
  DateTime? _from;
  DateTime? _to;

  @override
  void initState() {
    super.initState();
    _loadWords();
    _loadLogs();
  }

  @override
  void dispose() {
    _convController.dispose();
    _fromController.dispose();
    _toController.dispose();
    super.dispose();
  }

  Future<void> _loadWords() async {
    setState(() => _loading = true);
    try {
      final words = await widget.api.listSensitiveWords();
      if (!mounted) return;
      setState(() {
        _words = words;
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
        _error = '加载敏感词失败：$e';
        _loading = false;
      });
    }
  }

  Future<void> _loadLogs() async {
    setState(() => _logsLoading = true);
    try {
      final conv = int.tryParse(_convController.text.trim());
      final logs = await widget.api.listSensitiveLogs(
        conversationId: conv,
        from: _from == null ? null : _fmtDate(_from),
        to: _to == null ? null : _fmtDate(_to),
      );
      if (!mounted) return;
      setState(() {
        _logs = logs;
        _logsError = null;
        _logsLoading = false;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _logsError = e.message;
        _logsLoading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _logsError = '加载命中日志失败：$e';
        _logsLoading = false;
      });
    }
  }

  Future<void> _toggle(SensitiveWord w, bool enabled) async {
    try {
      await widget.api.setSensitiveWordEnabled(id: w.id, enabled: enabled);
      _loadWords();
    } on ApiException catch (e) {
      if (!mounted) return;
      _snack(context, e.message);
    }
  }

  Future<void> _delete(SensitiveWord w) async {
    final ok = await _confirm(
      context,
      title: '删除敏感词',
      content: '确定删除敏感词「${w.word}」吗？删除后不再拦截该词。',
      confirmLabel: '删除',
      danger: true,
    );
    if (!ok) return;
    try {
      await widget.api.deleteSensitiveWord(id: w.id);
      if (!mounted) return;
      _snack(context, '敏感词已删除');
      _loadWords();
    } on ApiException catch (e) {
      if (!mounted) return;
      _snack(context, e.message);
    }
  }

  void _openEditor({SensitiveWord? word}) {
    showDialog<void>(
      context: context,
      builder: (ctx) => _SensitiveWordEditorDialog(
        api: widget.api,
        word: word,
        onSaved: () {
          _snack(context, word == null ? '敏感词已添加' : '敏感词已保存');
          _loadWords();
        },
        onError: (msg) => _snack(context, msg),
      ),
    );
  }

  String _logActionLabel(String action) => switch (action) {
    'flagged' => '访客消息命中提醒',
    'warned' => '客服发送前提醒',
    'confirmed_send' => '客服确认坚持发送',
    _ => action,
  };

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              const Text('敏感词库', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
              const SizedBox(width: 8),
              Text(
                '共 ${_words.length} 个词 · 命中检测为子串规则匹配，不依赖大模型',
                style: const TextStyle(fontSize: 12, color: AppColors.textHint),
              ),
              const Spacer(),
              ElevatedButton.icon(
                style: _primaryButtonStyle(),
                onPressed: () => _openEditor(),
                icon: const Icon(Icons.add, size: 16),
                label: const Text('新增敏感词'),
              ),
            ],
          ),
          const SizedBox(height: 12),
          if (_loading)
            const Card(
              child: SizedBox(height: 120, child: Center(child: CircularProgressIndicator())),
            )
          else if (_error != null)
            Card(
              child: SizedBox(
                height: 120,
                child: Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(_error!, style: const TextStyle(color: AppColors.danger)),
                      const SizedBox(height: 8),
                      OutlinedButton(onPressed: _loadWords, child: const Text('重试')),
                    ],
                  ),
                ),
              ),
            )
          else if (_words.isEmpty)
            const Card(
              child: SizedBox(
                height: 120,
                child: Center(
                  child: Text('敏感词库为空', style: TextStyle(color: AppColors.textHint)),
                ),
              ),
            )
          else
            Card(
              child: Padding(
                padding: const EdgeInsets.all(8),
                child: Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: _words.map((w) {
                    return Container(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                      decoration: BoxDecoration(
                        color: w.enabled ? AppColors.dangerBg : AppColors.draftBg,
                        borderRadius: BorderRadius.circular(999),
                        border: Border.all(color: AppColors.border),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(
                            '${w.word}（${w.category}）',
                            style: TextStyle(
                              fontSize: 13,
                              color: w.enabled ? AppColors.danger : AppColors.textSecondary,
                            ),
                          ),
                          const SizedBox(width: 6),
                          InkWell(
                            onTap: () => _toggle(w, !w.enabled),
                            child: Icon(
                              w.enabled ? Icons.toggle_on : Icons.toggle_off,
                              size: 20,
                              color: w.enabled ? AppColors.success : AppColors.textHint,
                            ),
                          ),
                          InkWell(
                            onTap: () => _openEditor(word: w),
                            child: const Icon(Icons.edit_outlined, size: 16, color: AppColors.textSecondary),
                          ),
                          InkWell(
                            onTap: () => _delete(w),
                            child: const Icon(Icons.close, size: 16, color: AppColors.danger),
                          ),
                        ],
                      ),
                    );
                  }).toList(),
                ),
              ),
            ),
          const SizedBox(height: 24),
          const Text('命中日志', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
          const SizedBox(height: 12),
          Wrap(
            spacing: 12,
            runSpacing: 12,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              SizedBox(
                width: 140,
                child: TextField(
                  controller: _convController,
                  decoration: const InputDecoration(labelText: '会话 id'),
                  keyboardType: TextInputType.number,
                ),
              ),
              SizedBox(
                width: 150,
                child: TextField(
                  controller: _fromController,
                  readOnly: true,
                  decoration: const InputDecoration(labelText: '开始日期'),
                  onTap: () async {
                    final d = await _pickDate(context, _from);
                    if (d != null) {
                      setState(() {
                        _from = d;
                        _fromController.text = _fmtDate(d);
                      });
                    }
                  },
                ),
              ),
              SizedBox(
                width: 150,
                child: TextField(
                  controller: _toController,
                  readOnly: true,
                  decoration: const InputDecoration(labelText: '结束日期'),
                  onTap: () async {
                    final d = await _pickDate(context, _to);
                    if (d != null) {
                      setState(() {
                        _to = d;
                        _toController.text = _fmtDate(d);
                      });
                    }
                  },
                ),
              ),
              ElevatedButton.icon(
                style: _primaryButtonStyle(),
                onPressed: _loadLogs,
                icon: const Icon(Icons.search, size: 16),
                label: const Text('查询'),
              ),
            ],
          ),
          const SizedBox(height: 12),
          if (_logsLoading)
            const Card(
              child: SizedBox(height: 120, child: Center(child: CircularProgressIndicator())),
            )
          else if (_logsError != null)
            Card(
              child: SizedBox(
                height: 120,
                child: Center(
                  child: Text(_logsError!, style: const TextStyle(color: AppColors.danger)),
                ),
              ),
            )
          else if (_logs.isEmpty)
            const Card(
              child: SizedBox(
                height: 120,
                child: Center(
                  child: Text('暂无命中日志', style: TextStyle(color: AppColors.textHint)),
                ),
              ),
            )
          else
            Card(
              child: ListView.separated(
                shrinkWrap: true,
                physics: const NeverScrollableScrollPhysics(),
                itemCount: _logs.length,
                separatorBuilder: (_, _) =>
                    const Divider(height: 1, indent: 16, endIndent: 16),
                itemBuilder: (context, i) {
                  final log = _logs[i];
                  return ListTile(
                    title: Text(
                      '「${log.word}」· ${_logActionLabel(log.action)}',
                      style: const TextStyle(fontSize: 14),
                    ),
                    subtitle: Text(
                      '会话 #${log.conversationId} · ${log.sender == 'agent' ? '客服' : '访客'}'
                      '${log.operator.isEmpty ? '' : ' · ${log.operator}'}',
                      style: const TextStyle(fontSize: 12, color: AppColors.textSecondary),
                    ),
                    trailing: Text(
                      _fmtDateTime(log.createdAt),
                      style: const TextStyle(fontSize: 12, color: AppColors.textHint),
                    ),
                  );
                },
              ),
            ),
        ],
      ),
    );
  }
}

class _SensitiveWordEditorDialog extends StatefulWidget {
  const _SensitiveWordEditorDialog({
    required this.api,
    required this.word,
    required this.onSaved,
    required this.onError,
  });

  final JuzhongApi api;
  final SensitiveWord? word;
  final VoidCallback onSaved;
  final ValueChanged<String> onError;

  @override
  State<_SensitiveWordEditorDialog> createState() =>
      _SensitiveWordEditorDialogState();
}

class _SensitiveWordEditorDialogState
    extends State<_SensitiveWordEditorDialog> {
  late final TextEditingController _word;
  late final TextEditingController _category;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _word = TextEditingController(text: widget.word?.word ?? '');
    _category = TextEditingController(text: widget.word?.category ?? '违规');
  }

  @override
  void dispose() {
    _word.dispose();
    _category.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final word = _word.text.trim();
    if (word.isEmpty) {
      widget.onError('敏感词不能为空');
      return;
    }
    setState(() => _saving = true);
    try {
      await widget.api.saveSensitiveWord(
        id: widget.word?.id,
        word: word,
        category: _category.text.trim().isEmpty ? null : _category.text.trim(),
      );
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

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text(widget.word == null ? '新增敏感词' : '编辑敏感词'),
      content: SizedBox(
        width: 400,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: _word,
              decoration: const InputDecoration(labelText: '敏感词 *'),
              maxLength: 20,
            ),
            const SizedBox(height: 8),
            TextField(
              controller: _category,
              decoration: const InputDecoration(labelText: '分类'),
              maxLength: 20,
            ),
            const Padding(
              padding: EdgeInsets.only(top: 8),
              child: Text(
                '词唯一，重复会保存失败；命中检测为子串规则匹配。',
                style: TextStyle(fontSize: 12, color: AppColors.textHint),
              ),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: _saving ? null : () => Navigator.of(context).pop(),
          child: const Text('取消'),
        ),
        ElevatedButton(
          style: _primaryButtonStyle(),
          onPressed: _saving ? null : _save,
          child: _saving
              ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
              : const Text('保存'),
        ),
      ],
    );
  }
}
