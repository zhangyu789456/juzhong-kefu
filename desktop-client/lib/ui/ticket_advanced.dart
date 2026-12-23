/// 工单进阶区块（客户端 v0.17.0 补齐）：等待客户回复、附件、
/// 处理工时、重复工单合并、SLA 试算、周期工单、批量处理。
///
/// 权限口径逐项核对服务端：等待/上传附件/合并认负责人权限
/// （管理员/负责人/未认领）；附件与工时清单任意登录客服可看；
/// 删附件认管理员/上传者/负责人，删工时只认登记人/管理员；
/// 周期工单全员可见、新建更新删除仅管理员且专业版；批量逐条
/// 返回成功与失败，不整批回滚；合并不可撤销须二次确认。
library;

import 'dart:convert';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api/actions.dart';
import '../api/api_client.dart';
import '../models/models.dart';
import '../theme/app_theme.dart';

const ticketAttachmentExts = [
  'pdf',
  'txt',
  'log',
  'csv',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'ppt',
  'pptx',
  'zip',
  'jpg',
  'jpeg',
  'png',
  'webp',
  'gif',
];

String _fmt(DateTime? dt) {
  if (dt == null) return '—';
  final l = dt.toLocal();
  String two(int n) => n.toString().padLeft(2, '0');
  return '${l.year}-${two(l.month)}-${two(l.day)} ${two(l.hour)}:${two(l.minute)}';
}

String _size(int bytes) {
  if (bytes < 1024) return '$bytes B';
  if (bytes < 1024 * 1024) return '${(bytes / 1024).toStringAsFixed(1)} KB';
  return '${(bytes / 1024 / 1024).toStringAsFixed(2)} MB';
}

void _snack(BuildContext context, String message) {
  ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(message)));
}

Future<bool> _confirm(
  BuildContext context,
  String title,
  String body,
  String okLabel,
) async {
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
        ElevatedButton(
          onPressed: () => Navigator.pop(ctx, true),
          child: Text(okLabel),
        ),
      ],
    ),
  );
  return ok ?? false;
}

Widget _sectionTitle(String text, [Widget? trailing]) => Padding(
  padding: const EdgeInsets.only(top: 16, bottom: 8),
  child: Row(
    children: [
      Expanded(
        child: Text(
          text,
          style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
        ),
      ),
      ?trailing,
    ],
  ),
);

const _hintStyle = TextStyle(fontSize: 12, color: AppColors.textHint);

/// 工单详情进阶区块：等待客户/附件/工时/合并/SLA 试算。
class TicketAdvancedSections extends StatefulWidget {
  const TicketAdvancedSections({
    super.key,
    required this.api,
    required this.ticket,
    required this.agentName,
    required this.isAdmin,
    required this.onChanged,
    this.allTickets = const [],
  });

  final JuzhongApi api;
  final Ticket ticket;
  final String agentName;
  final bool isAdmin;
  final VoidCallback onChanged;

  /// 合并目标候选（工单页当前列表）。
  final List<Ticket> allTickets;

  @override
  State<TicketAdvancedSections> createState() => _TicketAdvancedSectionsState();
}

class _TicketAdvancedSectionsState extends State<TicketAdvancedSections> {
  List<TicketAttachment> _attachments = const [];
  int _attachmentLimit = 20;
  List<TicketTimeLog> _timeLogs = const [];
  int _timeTotalMinutes = 0;
  bool _loading = false;
  bool _busy = false;
  String? _error;
  int? _loadedFor;

  Ticket get t => widget.ticket;
  bool get _mine => t.owner == widget.agentName;
  bool get _canManage => widget.isAdmin || _mine || t.owner.isEmpty;
  bool get _open => t.status == '待处理' || t.status == '处理中';

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(covariant TicketAdvancedSections oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.ticket.id != widget.ticket.id ||
        oldWidget.ticket.updatedAt != widget.ticket.updatedAt) {
      _load();
    }
  }

  Future<void> _load() async {
    final id = t.id;
    if (_loading && _loadedFor == id) return;
    setState(() {
      _loading = true;
      _loadedFor = id;
    });
    try {
      final atts = await widget.api.listTicketAttachments(ticketId: id);
      final logs = await widget.api.listTicketTimeLogs(ticketId: id);
      if (!mounted || _loadedFor != id) return;
      setState(() {
        _attachments = atts.items;
        _attachmentLimit = atts.limit;
        _timeLogs = logs.items;
        _timeTotalMinutes = logs.totalMinutes;
        _error = null;
        _loading = false;
      });
    } on ApiException catch (e) {
      if (!mounted || _loadedFor != id) return;
      setState(() {
        _error = e.message;
        _loading = false;
      });
    } catch (e) {
      if (!mounted || _loadedFor != id) return;
      setState(() {
        _error = '加载附件/工时失败：$e';
        _loading = false;
      });
    }
  }

  Future<void> _run(Future<void> Function() task, String ok) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      await task();
      if (!mounted) return;
      _snack(context, ok);
      widget.onChanged();
      await _load();
    } on ApiException catch (e) {
      if (mounted) _snack(context, e.message);
    } catch (e) {
      if (mounted) _snack(context, '操作失败：$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _toggleWaiting() async {
    final waiting = !t.isWaitingCustomer;
    await _run(() async {
      await widget.api.setTicketWaitingCustomer(id: t.id, waiting: waiting);
    }, waiting ? '已标记等待客户回复，SLA 计时暂停' : '已恢复处理，暂停时长已顺延 SLA');
  }

  Future<void> _upload() async {
    final result = await FilePicker.platform.pickFiles(
      type: FileType.custom,
      allowedExtensions: ticketAttachmentExts,
      withData: true,
    );
    if (result == null || result.files.isEmpty || !mounted) return;
    final file = result.files.first;
    final bytes = file.bytes;
    if (bytes == null) {
      _snack(context, '无法读取文件');
      return;
    }
    if (bytes.length > 5 * 1024 * 1024) {
      _snack(context, '附件单个不超过 5MB');
      return;
    }
    await _run(() async {
      await widget.api.uploadTicketAttachment(
        ticketId: t.id,
        fileName: file.name,
        dataBase64: base64Encode(bytes),
      );
    }, '附件已上传');
  }

  Future<void> _openAttachment(TicketAttachment a) async {
    if (a.fileUrl.isEmpty) {
      _snack(context, '附件文件缺失，不可下载');
      return;
    }
    final url = a.fileUrl.startsWith('http')
        ? a.fileUrl
        : '${widget.api.client.baseUrl}${a.fileUrl.startsWith('/') ? '' : '/'}${a.fileUrl}';
    final ok = await launchUrl(
      Uri.parse(url),
      mode: LaunchMode.externalApplication,
    );
    if (!ok && mounted) _snack(context, '无法打开下载地址');
  }

  Future<void> _deleteAttachment(TicketAttachment a) async {
    if (!await _confirm(context, '删除附件', '删除「${a.fileName}」？删除后不可恢复。', '删除')) {
      return;
    }
    if (!mounted) return;
    await _run(() async {
      final deleted = await widget.api.deleteTicketAttachment(id: a.id);
      if (!deleted) throw ApiException('附件已不存在，未删除');
    }, '附件已删除');
  }

  Future<void> _addTimeLog() async {
    final minutesCtrl = TextEditingController();
    final noteCtrl = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('登记处理工时'),
        content: SizedBox(
          width: 360,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: minutesCtrl,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(labelText: '处理分钟数（1–1440）'),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: noteCtrl,
                maxLength: 200,
                decoration: const InputDecoration(
                  labelText: '工作说明（必填）',
                  hintText: '如：电话回访核对故障现象',
                ),
              ),
              const Text('登记人认登录身份；协助他人工单也可登记自己的工时。', style: _hintStyle),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('取消'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('登记'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    final minutes = int.tryParse(minutesCtrl.text.trim());
    if (minutes == null || minutes < 1 || minutes > 1440) {
      _snack(context, '分钟数须为 1–1440 的整数');
      return;
    }
    if (noteCtrl.text.trim().isEmpty) {
      _snack(context, '工作说明必填');
      return;
    }
    await _run(() async {
      await widget.api.addTicketTimeLog(
        ticketId: t.id,
        minutes: minutes,
        note: noteCtrl.text.trim(),
      );
    }, '工时已登记');
  }

  Future<void> _deleteTimeLog(TicketTimeLog log) async {
    if (!await _confirm(
      context,
      '删除工时登记',
      '删除 ${log.agentName} 的 ${log.minutes} 分钟工时？',
      '删除',
    )) {
      return;
    }
    if (!mounted) return;
    await _run(() async {
      final deleted = await widget.api.deleteTicketTimeLog(id: log.id);
      if (!deleted) throw ApiException('工时登记已不存在，未删除');
    }, '工时登记已删除');
  }

  Future<void> _merge() async {
    final candidates = widget.allTickets
        .where(
          (x) =>
              x.id != t.id &&
              (x.status == '待处理' || x.status == '处理中') &&
              !x.isMerged &&
              x.isDemo == t.isDemo,
        )
        .toList();
    if (candidates.isEmpty) {
      _snack(context, '没有可合并的保留工单（须待处理/处理中且演示口径一致）');
      return;
    }
    Ticket? target;
    final picked = await showDialog<Ticket>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          title: const Text('合并到保留工单'),
          content: SizedBox(
            width: 420,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  '本单将关闭并标记已合并，附件/工时/关注人等迁入保留单，合并不可撤销。',
                  style: _hintStyle,
                ),
                const SizedBox(height: 12),
                DropdownButtonFormField<Ticket>(
                  initialValue: target,
                  isExpanded: true,
                  decoration: const InputDecoration(labelText: '保留工单'),
                  items: candidates
                      .map(
                        (x) => DropdownMenuItem(
                          value: x,
                          child: Text(
                            '#${x.id} ${x.title}',
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                      )
                      .toList(),
                  onChanged: (v) => setLocal(() => target = v),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('取消'),
            ),
            ElevatedButton(
              onPressed: target == null
                  ? null
                  : () => Navigator.pop(ctx, target),
              child: const Text('下一步确认'),
            ),
          ],
        ),
      ),
    );
    if (picked == null || !mounted) return;
    if (!await _confirm(
      context,
      '确认合并（不可撤销）',
      '把工单 #${t.id}「${t.title}」合并到 #${picked.id}「${picked.title}」？本单只作历史留存。',
      '确认合并',
    )) {
      return;
    }
    if (!mounted) return;
    TicketMergeResult? result;
    await _run(() async {
      result = await widget.api.mergeTickets(
        sourceId: t.id,
        targetId: picked.id,
      );
    }, '合并完成');
    if (result != null && mounted) {
      _snack(
        context,
        '已迁入保留单：记录 ${result!.movedEvents}、附件 ${result!.movedAttachments}、'
        '工时 ${result!.movedTimeLogs}、关注人 ${result!.movedWatchers}',
      );
    }
  }

  Future<void> _slaPreview() async {
    var priority = t.priority;
    final result = await showDialog<SlaPreview>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          title: const Text('SLA 到期试算'),
          content: SizedBox(
            width: 360,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('按当前 SLA 设置试算现在建单的到期时刻，不建单不改设置。', style: _hintStyle),
                const SizedBox(height: 12),
                DropdownButtonFormField<String>(
                  initialValue: priority,
                  decoration: const InputDecoration(labelText: '优先级'),
                  items: const ['低', '普通', '高', '紧急']
                      .map((p) => DropdownMenuItem(value: p, child: Text(p)))
                      .toList(),
                  onChanged: (v) => setLocal(() => priority = v ?? '普通'),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('取消'),
            ),
            ElevatedButton(
              onPressed: () async {
                try {
                  final r = await widget.api.previewSlaDue(priority: priority);
                  if (ctx.mounted) Navigator.pop(ctx, r);
                } on ApiException catch (e) {
                  if (ctx.mounted) _snack(ctx, e.message);
                }
              },
              child: const Text('试算'),
            ),
          ],
        ),
      ),
    );
    if (result == null || !mounted) return;
    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('SLA 试算结果'),
        content: Text(
          '优先级：${result.priority}\n'
          '计时口径：${result.businessHoursOnly ? '只累计工作时间' : '自然小时'}'
          '${result.timezone.isEmpty ? '' : '（${result.timezone}）'}\n'
          '首次响应：${result.firstResponseHours} 小时，到期 ${_fmt(result.slaFirstResponseDueAt)}\n'
          '解决：${result.resolveHours} 小时，到期 ${_fmt(result.slaResolveDueAt)}',
        ),
        actions: [
          ElevatedButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('知道了'),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final pausedMin = t.slaPausedTotalMs ~/ 60000;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (_error != null) ...[
          const SizedBox(height: 12),
          Text(_error!, style: const TextStyle(color: AppColors.danger)),
        ],
        _sectionTitle(
          '等待客户回复',
          OutlinedButton(
            onPressed: _busy || t.isMerged || (!_open && !t.isWaitingCustomer)
                ? null
                : (_canManage ? _toggleWaiting : null),
            child: Text(t.isWaitingCustomer ? '恢复处理' : '标记等待客户'),
          ),
        ),
        Text(
          t.isMerged
              ? '本单已合并到工单 #${t.mergedIntoId}，只作历史留存。'
              : t.isWaitingCustomer
              ? '等待中（自 ${_fmt(t.waitingCustomerSince)}），SLA 计时已暂停；客户回消息会自动恢复。'
              : '未在等待。标记后 SLA 计时暂停，等待时长不算客服逾期。'
                    '${pausedMin > 0 ? '历次暂停累计 $pausedMin 分钟。' : ''}'
                    '${_canManage ? '' : '他人名下工单不可标记。'}',
          style: _hintStyle,
        ),
        _sectionTitle(
          '工单附件（${_attachments.length}/$_attachmentLimit）',
          OutlinedButton.icon(
            onPressed: _busy || t.isMerged || !_canManage ? null : _upload,
            icon: const Icon(Icons.attach_file, size: 16),
            label: const Text('上传附件'),
          ),
        ),
        if (_loading)
          const Text('加载中…', style: _hintStyle)
        else if (_attachments.isEmpty)
          const Text('暂无附件。支持 PDF/文档/表格/压缩包/图片，单个不超过 5MB。', style: _hintStyle)
        else
          for (final a in _attachments)
            ListTile(
              dense: true,
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.insert_drive_file_outlined, size: 18),
              title: Text(a.fileName, overflow: TextOverflow.ellipsis),
              subtitle: Text(
                '${_size(a.fileSize)} · ${a.uploadedBy} · ${_fmt(a.createdAt)}'
                '${a.fileUrl.isEmpty ? ' · 文件缺失不可下载' : ''}',
                style: _hintStyle,
              ),
              trailing: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  IconButton(
                    tooltip: '下载',
                    onPressed: a.fileUrl.isEmpty
                        ? null
                        : () => _openAttachment(a),
                    icon: const Icon(Icons.download_outlined, size: 18),
                  ),
                  if (widget.isAdmin ||
                      a.uploadedBy == widget.agentName ||
                      _mine)
                    IconButton(
                      tooltip: '删除附件',
                      onPressed: _busy ? null : () => _deleteAttachment(a),
                      icon: const Icon(Icons.delete_outline, size: 18),
                    ),
                ],
              ),
            ),
        _sectionTitle(
          '处理工时（合计 $_timeTotalMinutes 分钟）',
          OutlinedButton.icon(
            onPressed: _busy || t.isMerged ? null : _addTimeLog,
            icon: const Icon(Icons.timer_outlined, size: 16),
            label: const Text('登记工时'),
          ),
        ),
        if (_timeLogs.isEmpty)
          const Text('暂无工时登记。', style: _hintStyle)
        else
          for (final log in _timeLogs)
            ListTile(
              dense: true,
              contentPadding: EdgeInsets.zero,
              title: Text('${log.minutes} 分钟 · ${log.note}'),
              subtitle: Text(
                '${log.agentName} · ${_fmt(log.workedAt)}',
                style: _hintStyle,
              ),
              trailing: (widget.isAdmin || log.agentName == widget.agentName)
                  ? IconButton(
                      tooltip: '删除工时',
                      onPressed: _busy ? null : () => _deleteTimeLog(log),
                      icon: const Icon(Icons.delete_outline, size: 18),
                    )
                  : null,
            ),
        _sectionTitle('重复工单合并与 SLA 试算'),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            OutlinedButton.icon(
              onPressed: _busy || t.isMerged || !_open || !_canManage
                  ? null
                  : _merge,
              icon: const Icon(Icons.merge_outlined, size: 16),
              label: const Text('合并到保留工单'),
            ),
            OutlinedButton.icon(
              onPressed: _busy ? null : _slaPreview,
              icon: const Icon(Icons.schedule_outlined, size: 16),
              label: const Text('SLA 到期试算'),
            ),
          ],
        ),
        const SizedBox(height: 4),
        const Text('合并不可撤销；两张工单都须待处理/处理中，演示与真实不混并。', style: _hintStyle),
      ],
    );
  }
}

/// 周期工单计划弹窗：全员可见，管理员可新建/编辑/删除（专业版）。
class RecurringTicketsDialog extends StatefulWidget {
  const RecurringTicketsDialog({
    super.key,
    required this.api,
    required this.isAdmin,
    required this.onChanged,
  });

  final JuzhongApi api;
  final bool isAdmin;
  final VoidCallback onChanged;

  @override
  State<RecurringTicketsDialog> createState() => _RecurringTicketsDialogState();
}

class _RecurringTicketsDialogState extends State<RecurringTicketsDialog> {
  List<RecurringTicketPlan> _items = const [];
  bool _pro = true;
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
      final r = await widget.api.listRecurringTickets();
      if (!mounted) return;
      setState(() {
        _items = r.items;
        _pro = r.proFeatures;
        _loading = false;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.message;
        _loading = false;
      });
    }
  }

  Future<void> _edit([RecurringTicketPlan? plan]) async {
    final title = TextEditingController(text: plan?.title ?? '');
    final desc = TextEditingController(text: plan?.description ?? '');
    final contact = TextEditingController(text: plan?.contact ?? '');
    final owner = TextEditingController(text: plan?.owner ?? '');
    final interval = TextEditingController(text: '${plan?.intervalCount ?? 1}');
    var priority = plan?.priority ?? '普通';
    var cadence = plan?.cadence ?? 'monthly';
    var enabled = plan?.enabled ?? true;
    var nextRun =
        plan?.nextRunAt?.toLocal() ??
        DateTime.now().add(const Duration(days: 1));
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          title: Text(plan == null ? '新建周期工单计划' : '编辑周期工单计划'),
          content: SizedBox(
            width: 440,
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  TextField(
                    controller: title,
                    maxLength: 200,
                    decoration: const InputDecoration(
                      labelText: '标题（支持 {日期}/{月份}/{年份}）',
                    ),
                  ),
                  TextField(
                    controller: desc,
                    maxLines: 3,
                    decoration: const InputDecoration(labelText: '描述'),
                  ),
                  TextField(
                    controller: contact,
                    decoration: const InputDecoration(labelText: '联系方式'),
                  ),
                  TextField(
                    controller: owner,
                    decoration: const InputDecoration(labelText: '负责人（留空进公共池）'),
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        child: DropdownButtonFormField<String>(
                          initialValue: priority,
                          decoration: const InputDecoration(labelText: '优先级'),
                          items: const ['低', '普通', '高', '紧急']
                              .map(
                                (p) =>
                                    DropdownMenuItem(value: p, child: Text(p)),
                              )
                              .toList(),
                          onChanged: (v) =>
                              setLocal(() => priority = v ?? '普通'),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: DropdownButtonFormField<String>(
                          initialValue: cadence,
                          decoration: const InputDecoration(labelText: '周期'),
                          items: const [
                            DropdownMenuItem(value: 'daily', child: Text('每天')),
                            DropdownMenuItem(
                              value: 'weekly',
                              child: Text('每周'),
                            ),
                            DropdownMenuItem(
                              value: 'monthly',
                              child: Text('每月'),
                            ),
                          ],
                          onChanged: (v) =>
                              setLocal(() => cadence = v ?? 'monthly'),
                        ),
                      ),
                      const SizedBox(width: 12),
                      SizedBox(
                        width: 90,
                        child: TextField(
                          controller: interval,
                          keyboardType: TextInputType.number,
                          decoration: const InputDecoration(
                            labelText: '每 N 个周期',
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(child: Text('下次生成：${_fmt(nextRun)}')),
                      OutlinedButton(
                        onPressed: () async {
                          final d = await showDatePicker(
                            context: ctx,
                            initialDate: nextRun,
                            firstDate: DateTime.now().subtract(
                              const Duration(days: 365),
                            ),
                            lastDate: DateTime.now().add(
                              const Duration(days: 365),
                            ),
                          );
                          if (d != null) {
                            setLocal(
                              () => nextRun = DateTime(
                                d.year,
                                d.month,
                                d.day,
                                nextRun.hour,
                                nextRun.minute,
                              ),
                            );
                          }
                        },
                        child: const Text('选日期'),
                      ),
                    ],
                  ),
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('启用计划'),
                    value: enabled,
                    onChanged: (v) => setLocal(() => enabled = v),
                  ),
                  const Text(
                    '下次生成填过去时刻，保存即立即补建一张（错过多个周期只补一张）。',
                    style: _hintStyle,
                  ),
                ],
              ),
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('取消'),
            ),
            ElevatedButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('保存'),
            ),
          ],
        ),
      ),
    );
    if (ok != true || !mounted) return;
    final n = int.tryParse(interval.text.trim());
    if (title.text.trim().isEmpty || n == null || n < 1 || n > 30) {
      _snack(context, '标题必填，每 N 个周期须为 1–30');
      return;
    }
    try {
      final r = await widget.api.saveRecurringTicket(
        id: plan?.id,
        title: title.text.trim(),
        description: desc.text,
        contact: contact.text.trim(),
        priority: priority,
        owner: owner.text.trim(),
        cadence: cadence,
        intervalCount: n,
        nextRunAt: nextRun,
        enabled: enabled,
      );
      if (!mounted) return;
      _snack(
        context,
        r.generatedTicketId != null
            ? '计划已保存，已立即生成工单 #${r.generatedTicketId}'
            : '计划已保存，下次生成 ${_fmt(r.nextRunAt)}',
      );
      widget.onChanged();
      await _load();
    } on ApiException catch (e) {
      if (mounted) _snack(context, e.message);
    }
  }

  Future<void> _delete(RecurringTicketPlan plan) async {
    if (!await _confirm(
      context,
      '删除周期计划',
      '删除「${plan.title}」？已生成工单保留继续处理。',
      '删除',
    )) {
      return;
    }
    if (!mounted) return;
    try {
      await widget.api.deleteRecurringTicket(id: plan.id);
      if (!mounted) return;
      _snack(context, '计划已删除');
      await _load();
    } on ApiException catch (e) {
      if (mounted) _snack(context, e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('周期工单计划'),
      content: SizedBox(
        width: 640,
        child: _loading
            ? const Padding(
                padding: EdgeInsets.all(24),
                child: Center(child: CircularProgressIndicator()),
              )
            : _error != null
            ? Text(_error!, style: const TextStyle(color: AppColors.danger))
            : SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (!_pro)
                      const Text(
                        '当前为标准版/试用到期：计划保留可看，不会自动生成工单。',
                        style: TextStyle(color: AppColors.warningText),
                      ),
                    if (_items.isEmpty)
                      const Text('暂无周期工单计划。', style: _hintStyle),
                    for (final p in _items)
                      ListTile(
                        dense: true,
                        contentPadding: EdgeInsets.zero,
                        title: Text(
                          '${p.title}${p.enabled ? '' : '（已停用）'}',
                          overflow: TextOverflow.ellipsis,
                        ),
                        subtitle: Text(
                          '${p.cadenceText} · 下次 ${_fmt(p.nextRunAt)} · '
                          '负责人 ${p.owner.isEmpty ? '未认领' : p.owner} · '
                          '已生成 ${p.runCount} 张'
                          '${p.lastTicketId != null ? ' · 上次 #${p.lastTicketId}' : ''}',
                          style: _hintStyle,
                        ),
                        trailing: widget.isAdmin
                            ? Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  IconButton(
                                    tooltip: '编辑',
                                    onPressed: () => _edit(p),
                                    icon: const Icon(
                                      Icons.edit_outlined,
                                      size: 18,
                                    ),
                                  ),
                                  IconButton(
                                    tooltip: '删除',
                                    onPressed: () => _delete(p),
                                    icon: const Icon(
                                      Icons.delete_outline,
                                      size: 18,
                                    ),
                                  ),
                                ],
                              )
                            : null,
                      ),
                    if (!widget.isAdmin)
                      const Text('新建/编辑/删除周期计划仅管理员。', style: _hintStyle),
                  ],
                ),
              ),
      ),
      actions: [
        if (widget.isAdmin)
          ElevatedButton.icon(
            onPressed: () => _edit(),
            icon: const Icon(Icons.add, size: 16),
            label: const Text('新建计划'),
          ),
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('关闭'),
        ),
      ],
    );
  }
}

/// 工单批量处理弹窗：多选当前列表工单，批量指派/改状态/改优先级。
class BatchTicketsDialog extends StatefulWidget {
  const BatchTicketsDialog({
    super.key,
    required this.api,
    required this.tickets,
    required this.onChanged,
  });

  final JuzhongApi api;
  final List<Ticket> tickets;
  final VoidCallback onChanged;

  @override
  State<BatchTicketsDialog> createState() => _BatchTicketsDialogState();
}

class _BatchTicketsDialogState extends State<BatchTicketsDialog> {
  final Set<int> _selected = {};
  String _action = 'assign';
  String _status = '处理中';
  String _priority = '高';
  final _toAgent = TextEditingController();
  bool _busy = false;
  TicketBatchResult? _result;

  Future<void> _run() async {
    if (_selected.isEmpty) {
      _snack(context, '先勾选要批量处理的工单');
      return;
    }
    if (_selected.length > 50) {
      _snack(context, '单批最多 50 张');
      return;
    }
    if (_action == 'assign' && _toAgent.text.trim().isEmpty) {
      _snack(context, '批量指派须填负责人');
      return;
    }
    setState(() => _busy = true);
    try {
      final r = await widget.api.batchUpdateTickets(
        ids: _selected.toList(),
        action: _action,
        toAgent: _toAgent.text.trim(),
        status: _action == 'status' ? _status : null,
        priority: _action == 'priority' ? _priority : null,
      );
      if (!mounted) return;
      setState(() {
        _result = r;
        _busy = false;
      });
      widget.onChanged();
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _busy = false);
      _snack(context, e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final candidates = widget.tickets.where((t) => !t.isDemo).toList();
    return AlertDialog(
      title: const Text('工单批量处理'),
      content: SizedBox(
        width: 640,
        height: 520,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              '单批最多 50 张，逐条处理：演示/已合并/他人名下会逐条报失败，不整批回滚。',
              style: _hintStyle,
            ),
            const SizedBox(height: 12),
            Wrap(
              spacing: 12,
              runSpacing: 8,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                DropdownButton<String>(
                  value: _action,
                  items: const [
                    DropdownMenuItem(value: 'assign', child: Text('批量指派')),
                    DropdownMenuItem(value: 'status', child: Text('批量改状态')),
                    DropdownMenuItem(value: 'priority', child: Text('批量改优先级')),
                  ],
                  onChanged: (v) => setState(() => _action = v ?? 'assign'),
                ),
                if (_action == 'assign')
                  SizedBox(
                    width: 180,
                    child: TextField(
                      controller: _toAgent,
                      decoration: const InputDecoration(labelText: '指派给'),
                    ),
                  ),
                if (_action == 'status')
                  DropdownButton<String>(
                    value: _status,
                    items: const ['待处理', '处理中', '已解决', '已关闭']
                        .map((s) => DropdownMenuItem(value: s, child: Text(s)))
                        .toList(),
                    onChanged: (v) => setState(() => _status = v ?? '处理中'),
                  ),
                if (_action == 'priority')
                  DropdownButton<String>(
                    value: _priority,
                    items: const ['低', '普通', '高', '紧急']
                        .map((s) => DropdownMenuItem(value: s, child: Text(s)))
                        .toList(),
                    onChanged: (v) => setState(() => _priority = v ?? '高'),
                  ),
                Text('已选 ${_selected.length} 张', style: _hintStyle),
              ],
            ),
            const SizedBox(height: 8),
            Expanded(
              child: candidates.isEmpty
                  ? const Text('当前列表没有可批量处理的工单。', style: _hintStyle)
                  : ListView(
                      children: [
                        for (final t in candidates)
                          CheckboxListTile(
                            dense: true,
                            contentPadding: EdgeInsets.zero,
                            value: _selected.contains(t.id),
                            title: Text(
                              '#${t.id} ${t.title}',
                              overflow: TextOverflow.ellipsis,
                            ),
                            subtitle: Text(
                              '${t.status} · ${t.priority} · '
                              '负责人 ${t.owner.isEmpty ? '未认领' : t.owner}'
                              '${t.isMerged ? ' · 已合并' : ''}',
                              style: _hintStyle,
                            ),
                            onChanged: (v) => setState(() {
                              if (v ?? false) {
                                _selected.add(t.id);
                              } else {
                                _selected.remove(t.id);
                              }
                            }),
                          ),
                      ],
                    ),
            ),
            if (_result != null) ...[
              const SizedBox(height: 8),
              Text(
                '成功 ${_result!.succeeded.length} 张'
                '${_result!.failed.isEmpty ? '' : '，失败 ${_result!.failed.length} 张：'}',
              ),
              for (final f in _result!.failed)
                Text(
                  '#${f.id}：${f.reason}',
                  style: const TextStyle(fontSize: 12, color: AppColors.danger),
                ),
            ],
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('关闭'),
        ),
        ElevatedButton(
          onPressed: _busy ? null : _run,
          child: Text(_busy ? '处理中…' : '执行批量处理'),
        ),
      ],
    );
  }
}
