/// 管理员专属组页签（客户端 v0.16.0）：操作审计日志
/// （v4.3.3）、AI 额度管理、设置迁移包导出导入
/// （v4.3.1），以及知识库版本历史/已删除恢复、
/// 未匹配问题、FAQ 候选提炼审核。
///
/// 全部仅管理员：普通客服进入只见说明、不发请求
/// （服务端同样拦截）。在线支付未开通，额度包发放是
/// 客户付款后人工确认入账，不假装自动到账；迁移包
/// 不含密钥/授权/支付/坐席账号。微信/QQ 登录与在线
/// 支付未配置状态不变，本页不涉及。
library;

import 'dart:convert';
import 'dart:math';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';

import '../api/actions.dart';
import '../api/api_client.dart';
import '../models/models.dart';
import '../theme/app_theme.dart';

String _fmtIso(String iso) {
  final dt = DateTime.tryParse(iso);
  if (dt == null) return iso.isEmpty ? '—' : iso;
  final l = dt.toLocal();
  String two(int n) => n.toString().padLeft(2, '0');
  return '${l.year}-${two(l.month)}-${two(l.day)} '
      '${two(l.hour)}:${two(l.minute)}';
}

void _snack(BuildContext context, String message) {
  ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(message)));
}

String _errText(Object e) => e is ApiException ? e.message : '操作失败：$e';

Future<bool> _confirm(
  BuildContext context, {
  required String title,
  required String content,
  String confirmLabel = '确定',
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
          child: Text(confirmLabel),
        ),
      ],
    ),
  );
  return ok ?? false;
}

class _AdminOnly extends StatelessWidget {
  const _AdminOnly({required this.title});

  final String title;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Text(
          '$title仅管理员可查看，普通客服无入口。',
          style: const TextStyle(color: AppColors.textSecondary),
        ),
      ),
    );
  }
}

class _TabHeader extends StatelessWidget {
  const _TabHeader({
    required this.title,
    required this.subtitle,
    required this.onRefresh,
    this.extra,
  });

  final String title;
  final String subtitle;
  final VoidCallback onRefresh;
  final Widget? extra;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Text(
              title,
              style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
            ),
            const Spacer(),
            if (extra != null) ...[extra!, const SizedBox(width: 8)],
            OutlinedButton.icon(
              onPressed: onRefresh,
              icon: const Icon(Icons.refresh, size: 16),
              label: const Text('刷新'),
            ),
          ],
        ),
        const SizedBox(height: 4),
        Text(
          subtitle,
          style: const TextStyle(fontSize: 12, color: AppColors.textHint),
        ),
      ],
    );
  }
}

Widget _emptyCard(String text) => Card(
  child: Center(
    child: Padding(
      padding: const EdgeInsets.all(24),
      child: Text(text, style: const TextStyle(color: AppColors.textHint)),
    ),
  ),
);

Widget _errorCard(String error, VoidCallback onRetry) => Card(
  child: Center(
    child: Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Padding(
          padding: const EdgeInsets.all(16),
          child: Text(
            error,
            style: const TextStyle(color: AppColors.danger),
            textAlign: TextAlign.center,
          ),
        ),
        OutlinedButton(onPressed: onRetry, child: const Text('重试')),
        const SizedBox(height: 16),
      ],
    ),
  ),
);

// ==================== 操作审计日志 ====================

class AuditLogTab extends StatefulWidget {
  const AuditLogTab({super.key, required this.api, required this.isAdmin});

  final JuzhongApi api;
  final bool isAdmin;

  @override
  State<AuditLogTab> createState() => _AuditLogTabState();
}

class _AuditLogTabState extends State<AuditLogTab> {
  final _search = TextEditingController();
  String _outcome = 'all';
  AuditLogPage? _page;
  String? _error;
  bool _loading = false;

  @override
  void initState() {
    super.initState();
    if (widget.isAdmin) _load();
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
      final page = await widget.api.listAuditLogs(
        search: _search.text.trim(),
        outcome: _outcome,
      );
      if (!mounted) return;
      setState(() => _page = page);
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = _errText(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _export() async {
    try {
      final result = await widget.api.exportAuditLogsCsv(
        search: _search.text.trim(),
        outcome: _outcome,
      );
      final path = await FilePicker.platform.saveFile(
        dialogTitle: '保存审计日志 CSV',
        fileName: result.filename.isEmpty
            ? 'juzhong-audit-logs.csv'
            : result.filename,
        bytes: utf8.encode(result.csv),
      );
      if (!mounted) return;
      _snack(
        context,
        path == null
            ? '已取消导出'
            : '已导出 ${result.count} 行到 $path'
                  '${result.truncated ? '（超过 5000 条已截断，请缩小筛选再导）' : ''}',
      );
    } catch (e) {
      if (!mounted) return;
      _snack(context, _errText(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    if (!widget.isAdmin) return const _AdminOnly(title: '操作审计日志');
    final page = _page;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _TabHeader(
          title: '操作审计日志',
          subtitle:
              '敏感操作成功与失败都留痕（保存设置/导入迁移包/删除知识/导出/授权/'
              '调整 AI 额度/支付配置/清演示/备份/登录与越权失败等），不含消息正文、'
              '密码、密钥、令牌与导出内容；最新在前最多 200 条，保留 365 天。',
          onRefresh: _load,
          extra: OutlinedButton.icon(
            onPressed: _export,
            icon: const Icon(Icons.download_outlined, size: 16),
            label: const Text('导出 CSV'),
          ),
        ),
        const SizedBox(height: 12),
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _search,
                decoration: const InputDecoration(
                  labelText: '搜索操作人/动作/对象/详情/IP',
                  isDense: true,
                ),
                onSubmitted: (_) => _load(),
              ),
            ),
            const SizedBox(width: 8),
            SegmentedButton<String>(
              segments: const [
                ButtonSegment(value: 'all', label: Text('全部')),
                ButtonSegment(value: 'success', label: Text('成功')),
                ButtonSegment(value: 'failure', label: Text('失败')),
              ],
              selected: {_outcome},
              onSelectionChanged: (s) {
                setState(() => _outcome = s.first);
                _load();
              },
            ),
            const SizedBox(width: 8),
            ElevatedButton(onPressed: _load, child: const Text('查询')),
          ],
        ),
        const SizedBox(height: 12),
        Expanded(
          child: _loading && page == null
              ? const Center(child: CircularProgressIndicator())
              : _error != null
              ? _errorCard(_error!, _load)
              : page == null || page.items.isEmpty
              ? _emptyCard('暂无审计日志')
              : Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      '共 ${page.total} 条${page.truncated ? '，仅显示最新 ${page.limit} 条（已截断，请缩小筛选或导出 CSV）' : ''}',
                      style: const TextStyle(
                        fontSize: 12,
                        color: AppColors.textHint,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Expanded(
                      child: Card(
                        child: ListView.separated(
                          itemCount: page.items.length,
                          separatorBuilder: (_, _) => const Divider(
                            height: 1,
                            indent: 16,
                            endIndent: 16,
                          ),
                          itemBuilder: (context, i) {
                            final e = page.items[i];
                            return ListTile(
                              leading: Icon(
                                e.isFailure
                                    ? Icons.error_outline
                                    : Icons.check_circle_outline,
                                color: e.isFailure
                                    ? AppColors.danger
                                    : AppColors.success,
                                size: 20,
                              ),
                              title: Text(
                                '${e.actionLabel.isEmpty ? e.action : e.actionLabel}'
                                '${e.isFailure ? '（失败）' : ''}',
                                style: const TextStyle(
                                  fontWeight: FontWeight.w500,
                                ),
                              ),
                              subtitle: Text(
                                '${_fmtIso(e.createdAt)} · ${e.actorName}（${e.roleLabel}）'
                                '${e.target.isEmpty ? '' : ' · 对象 ${e.target}'}'
                                '${e.ip.isEmpty ? '' : ' · IP ${e.ip}'}'
                                '${e.detail.isEmpty ? '' : '\n${e.detail}'}',
                                style: const TextStyle(fontSize: 12),
                              ),
                            );
                          },
                        ),
                      ),
                    ),
                  ],
                ),
        ),
      ],
    );
  }
}

// ==================== AI 额度管理 ====================

class AiQuotaTab extends StatefulWidget {
  const AiQuotaTab({super.key, required this.api, required this.isAdmin});

  final JuzhongApi api;
  final bool isAdmin;

  @override
  State<AiQuotaTab> createState() => _AiQuotaTabState();
}

class _AiQuotaTabState extends State<AiQuotaTab> {
  final _search = TextEditingController();
  AiQuotaView? _view;
  String? _error;
  bool _loading = false;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    if (widget.isAdmin) _load();
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  String _requestId(String prefix) =>
      '$prefix-${DateTime.now().millisecondsSinceEpoch}-'
      '${Random().nextInt(1 << 30)}';

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final view = await widget.api.getAiQuota(search: _search.text.trim());
      if (!mounted) return;
      setState(() => _view = view);
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = _errText(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _run(Future<AiQuota> Function() action, String done) async {
    setState(() => _busy = true);
    try {
      await action();
      if (!mounted) return;
      _snack(context, done);
      await _load();
    } catch (e) {
      if (!mounted) return;
      _snack(context, _errText(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _grant(AiQuotaPack pack) async {
    final ref = TextEditingController();
    final note = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('发放${pack.name}'),
        content: SizedBox(
          width: 420,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                '${pack.priceCents ~/ 100} 元 / ${pack.credits} 条。'
                '在线支付未开通：请确认已收到客户付款后再发放，'
                '发放后切到额度扣减模式。',
                style: const TextStyle(fontSize: 13),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: ref,
                decoration: const InputDecoration(
                  labelText: '付款凭证号（选填，防重复入账）',
                  helperText: '凭证号只参与防重匹配，不在流水中回读',
                ),
                maxLength: 80,
              ),
              TextField(
                controller: note,
                decoration: const InputDecoration(labelText: '备注（选填）'),
                maxLength: 200,
              ),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('取消'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('确认发放'),
          ),
        ],
      ),
    );
    if (ok != true) return;
    final requestId = _requestId('grant');
    await _run(
      () => widget.api.grantAiQuotaPack(
        packCode: pack.code,
        paymentRef: ref.text.trim(),
        note: note.text.trim(),
        clientRequestId: requestId,
      ),
      '已发放${pack.name} ${pack.credits} 条',
    );
  }

  Future<void> _adjust() async {
    final delta = TextEditingController();
    final note = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('调整 AI 额度余额'),
        content: SizedBox(
          width: 420,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: delta,
                decoration: const InputDecoration(
                  labelText: '调整条数（正数补额，负数扣减，不能为 0）',
                ),
                keyboardType: const TextInputType.numberWithOptions(
                  signed: true,
                ),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: note,
                decoration: const InputDecoration(labelText: '调整原因（必填，记流水）'),
                maxLength: 200,
              ),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('取消'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('确认调整'),
          ),
        ],
      ),
    );
    if (ok != true) return;
    final value = int.tryParse(delta.text.trim());
    if (value == null || value == 0) {
      if (mounted) _snack(context, '调整条数须为非零整数');
      return;
    }
    if (note.text.trim().isEmpty) {
      if (mounted) _snack(context, '调整原因必填');
      return;
    }
    final requestId = _requestId('adjust');
    await _run(
      () => widget.api.adjustAiQuota(
        delta: value,
        note: note.text.trim(),
        clientRequestId: requestId,
      ),
      '额度已调整 $value 条',
    );
  }

  Future<void> _setMode(String mode) async {
    final label = mode == 'pack' ? '按额度包余额扣减' : '自备模型不扣费只计量';
    if (!await _confirm(
      context,
      title: '切换 AI 额度模式',
      content:
          '切换为「$label」？'
          '${mode == 'pack' ? '余额为 0 时 AI 将降级为知识库匹配加转人工。' : ''}',
      confirmLabel: '切换',
    )) {
      return;
    }
    await _run(() => widget.api.setAiQuotaMode(mode: mode), '已切换为$label');
  }

  @override
  Widget build(BuildContext context) {
    if (!widget.isAdmin) return const _AdminOnly(title: 'AI 额度管理');
    final view = _view;
    final quota = view?.quota;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _TabHeader(
          title: 'AI 额度管理',
          subtitle:
              '额度包 99 元/1 万条、299 元/3.5 万条、699 元/9 万条；'
              '在线支付未开通，客户付款后在此人工确认发放，不假装自动到账。',
          onRefresh: _load,
          extra: OutlinedButton.icon(
            onPressed: _busy ? null : _adjust,
            icon: const Icon(Icons.tune, size: 16),
            label: const Text('调整余额'),
          ),
        ),
        const SizedBox(height: 12),
        if (_loading && view == null)
          const Expanded(child: Center(child: CircularProgressIndicator()))
        else if (_error != null)
          Expanded(child: _errorCard(_error!, _load))
        else if (view == null || quota == null)
          Expanded(child: _emptyCard('暂无额度数据'))
        else
          Expanded(
            child: ListView(
              children: [
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Text(
                              quota.isPackMode
                                  ? '当前模式：按额度包扣减'
                                  : '当前模式：自备模型（只计量不扣费）',
                              style: const TextStyle(
                                fontSize: 15,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            const Spacer(),
                            SegmentedButton<String>(
                              segments: const [
                                ButtonSegment(
                                  value: 'own_model',
                                  label: Text('自备模型'),
                                ),
                                ButtonSegment(
                                  value: 'pack',
                                  label: Text('额度包扣减'),
                                ),
                              ],
                              selected: {quota.mode},
                              onSelectionChanged: _busy
                                  ? null
                                  : (s) => _setMode(s.first),
                            ),
                          ],
                        ),
                        const SizedBox(height: 8),
                        Text(
                          '余额 ${quota.balance} 条 · 累计发放 ${quota.totalGranted} 条'
                          ' · 累计已用 ${quota.totalUsed} 条'
                          '${quota.exhausted
                              ? ' · 余额已用尽，AI 已降级'
                              : quota.lowBalance
                              ? ' · 余额偏低（阈值 ${quota.lowThreshold} 条）'
                              : ''}',
                          style: TextStyle(
                            fontSize: 13,
                            color: quota.exhausted
                                ? AppColors.danger
                                : quota.lowBalance
                                ? AppColors.warningText
                                : AppColors.textSecondary,
                          ),
                        ),
                        const SizedBox(height: 12),
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: [
                            for (final pack in quota.packs)
                              ElevatedButton.icon(
                                onPressed: _busy ? null : () => _grant(pack),
                                icon: const Icon(Icons.add, size: 16),
                                label: Text(
                                  '发放${pack.name}（${pack.priceCents ~/ 100} 元/${pack.credits} 条）',
                                ),
                              ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: _search,
                        decoration: const InputDecoration(
                          labelText: '搜索流水备注/操作人/类型/功能/额度包/付款凭证号',
                          isDense: true,
                        ),
                        onSubmitted: (_) => _load(),
                      ),
                    ),
                    const SizedBox(width: 8),
                    ElevatedButton(onPressed: _load, child: const Text('查询')),
                  ],
                ),
                const SizedBox(height: 8),
                Text(
                  view.ledgerGrandTotal == 0
                      ? '暂无额度流水'
                      : '流水共 ${view.ledgerTotal} 条（全量 ${view.ledgerGrandTotal} 条）'
                            '${view.ledgerTruncated ? '，仅显示最新 ${view.ledgerLimit} 条，请搜索缩小范围核账' : ''}',
                  style: const TextStyle(
                    fontSize: 12,
                    color: AppColors.textHint,
                  ),
                ),
                const SizedBox(height: 8),
                if (view.ledger.isEmpty)
                  _emptyCard(view.ledgerGrandTotal == 0 ? '暂无额度流水' : '搜索无匹配流水')
                else
                  Card(
                    child: Column(
                      children: [
                        for (var i = 0; i < view.ledger.length; i++) ...[
                          if (i > 0)
                            const Divider(height: 1, indent: 16, endIndent: 16),
                          Builder(
                            builder: (context) {
                              final e = view.ledger[i];
                              return ListTile(
                                title: Text(
                                  '${e.kindLabel} ${e.delta > 0 ? '+' : ''}${e.delta} 条'
                                  ' · 余额 ${e.balanceAfter} 条',
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w500,
                                  ),
                                ),
                                subtitle: Text(
                                  '${_fmtIso(e.createdAt)}'
                                  '${e.operator.isEmpty ? '' : ' · ${e.operator}'}'
                                  '${e.feature.isEmpty ? '' : ' · 功能 ${e.feature}'}'
                                  '${e.packCode.isEmpty ? '' : ' · ${e.packCode}'}'
                                  '${e.amountCents > 0 ? ' · ${e.amountCents ~/ 100} 元' : ''}'
                                  '${e.note.isEmpty ? '' : '\n${e.note}'}',
                                  style: const TextStyle(fontSize: 12),
                                ),
                              );
                            },
                          ),
                        ],
                      ],
                    ),
                  ),
              ],
            ),
          ),
      ],
    );
  }
}

// ==================== 设置迁移包 ====================

class SettingsBundleTab extends StatefulWidget {
  const SettingsBundleTab({
    super.key,
    required this.api,
    required this.isAdmin,
  });

  final JuzhongApi api;
  final bool isAdmin;

  @override
  State<SettingsBundleTab> createState() => _SettingsBundleTabState();
}

class _SettingsBundleTabState extends State<SettingsBundleTab> {
  bool _busy = false;
  SettingsBundleExport? _lastExport;
  SettingsBundleImport? _lastImport;

  Future<void> _export() async {
    setState(() => _busy = true);
    try {
      final result = await widget.api.exportSettingsBundle();
      final path = await FilePicker.platform.saveFile(
        dialogTitle: '保存设置迁移包',
        fileName: result.filename.isEmpty
            ? 'juzhong-kefu-settings.json'
            : result.filename,
        bytes: utf8.encode(result.content),
      );
      if (!mounted) return;
      setState(() => _lastExport = result);
      _snack(
        context,
        path == null
            ? '已取消保存（导出已生成，共 ${result.fieldCount} 个字段）'
            : '已导出 ${result.fieldCount} 个设置字段到 $path',
      );
    } catch (e) {
      if (!mounted) return;
      _snack(context, _errText(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _import() async {
    final picked = await FilePicker.platform.pickFiles(
      dialogTitle: '选择设置迁移包 .json',
      type: FileType.custom,
      allowedExtensions: ['json'],
      withData: true,
    );
    final file = picked?.files.singleOrNull;
    if (file == null || file.bytes == null) return;
    String content;
    try {
      content = utf8.decode(file.bytes!);
    } catch (_) {
      if (mounted) _snack(context, '文件不是 UTF-8 文本，请选择导出生成的 .json 迁移包');
      return;
    }
    if (!mounted) return;
    if (!await _confirm(
      context,
      title: '导入设置迁移包',
      content:
          '将导入「${file.name}」中的运营配置并整包生效（校验不过整包拒绝、'
          '当前设置不动）。密钥/授权/支付/坐席账号不进包，本系统已有密钥保留；'
          '开放注册、自动更新、数据保留等高影响开关导入后会逐项明示。继续？',
      confirmLabel: '导入',
    )) {
      return;
    }
    setState(() => _busy = true);
    try {
      final result = await widget.api.importSettingsBundle(content: content);
      if (!mounted) return;
      setState(() => _lastImport = result);
      _snack(
        context,
        '导入成功：应用 ${result.appliedFields.length} 个字段'
        '${result.sourceVersion.isEmpty ? '' : '（源系统 v${result.sourceVersion}）'}，'
        '请查看下方提醒',
      );
    } catch (e) {
      if (!mounted) return;
      _snack(context, _errText(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (!widget.isAdmin) return const _AdminOnly(title: '设置迁移包');
    final exp = _lastExport;
    final imp = _lastImport;
    return ListView(
      children: [
        _TabHeader(
          title: '设置迁移包',
          subtitle:
              '品牌/欢迎语/渠道/嵌入/工作时间/SLA/AI 模式与工具结构等运营配置打包为 JSON，'
              '供换服务器或新部署导入。密钥与令牌、授权码与档位坐席、支付配置、坐席与成员账号、'
              '客户会员等级名单、渠道 ID 一律不进包。',
          onRefresh: () => setState(() {}),
        ),
        const SizedBox(height: 12),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    ElevatedButton.icon(
                      onPressed: _busy ? null : _export,
                      icon: const Icon(Icons.upload_outlined, size: 16),
                      label: const Text('导出迁移包'),
                    ),
                    OutlinedButton.icon(
                      onPressed: _busy ? null : _import,
                      icon: const Icon(Icons.download_outlined, size: 16),
                      label: const Text('导入迁移包'),
                    ),
                  ],
                ),
                if (exp != null) ...[
                  const SizedBox(height: 12),
                  Text(
                    '最近导出：${exp.filename} · ${exp.fieldCount} 个字段',
                    style: const TextStyle(fontSize: 13),
                  ),
                  if (exp.excluded.isNotEmpty)
                    Text(
                      '不进包：${exp.excluded.join('、')}',
                      style: const TextStyle(
                        fontSize: 12,
                        color: AppColors.textSecondary,
                      ),
                    ),
                  if (exp.secretHints.isNotEmpty)
                    Text(
                      '源系统已配置、到目标系统须重填密钥：${exp.secretHints.join('、')}',
                      style: const TextStyle(
                        fontSize: 12,
                        color: AppColors.warningText,
                      ),
                    ),
                ],
                if (imp != null) ...[
                  const Divider(height: 24),
                  Text(
                    '最近导入：应用 ${imp.appliedFields.length} 个字段'
                    '${imp.sourceVersion.isEmpty ? '' : '（源系统 v${imp.sourceVersion}）'}'
                    '${imp.ignoredFields.isEmpty ? '' : '，忽略 ${imp.ignoredFields.length} 个非迁移字段'}',
                    style: const TextStyle(fontSize: 13),
                  ),
                  for (final w in imp.warnings)
                    Padding(
                      padding: const EdgeInsets.only(top: 6),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Icon(
                            Icons.warning_amber_outlined,
                            size: 16,
                            color: AppColors.warningText,
                          ),
                          const SizedBox(width: 6),
                          Expanded(
                            child: Text(
                              w,
                              style: const TextStyle(fontSize: 12),
                            ),
                          ),
                        ],
                      ),
                    ),
                ],
              ],
            ),
          ),
        ),
      ],
    );
  }
}

// ==================== 知识库版本历史 ====================

/// 条目版本历史弹窗（仅管理员，知识库页本身管理员专属）：
/// 快照最新在前，恢复前二次确认；当前版自动留档可再撤销。
Future<void> showKnowledgeVersionsDialog(
  BuildContext context, {
  required JuzhongApi api,
  required int knowledgeId,
  required String question,
  VoidCallback? onRestored,
}) async {
  await showDialog<void>(
    context: context,
    builder: (ctx) => _KnowledgeVersionsDialog(
      api: api,
      knowledgeId: knowledgeId,
      question: question,
      onRestored: onRestored,
    ),
  );
}

class _KnowledgeVersionsDialog extends StatefulWidget {
  const _KnowledgeVersionsDialog({
    required this.api,
    required this.knowledgeId,
    required this.question,
    this.onRestored,
  });

  final JuzhongApi api;
  final int knowledgeId;
  final String question;
  final VoidCallback? onRestored;

  @override
  State<_KnowledgeVersionsDialog> createState() =>
      _KnowledgeVersionsDialogState();
}

class _KnowledgeVersionsDialogState extends State<_KnowledgeVersionsDialog> {
  KnowledgeVersionPage? _page;
  String? _error;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final page = await widget.api.listKnowledgeVersions(
        knowledgeId: widget.knowledgeId,
      );
      if (!mounted) return;
      setState(() => _page = page);
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = _errText(e));
    }
  }

  Future<void> _restore(KnowledgeVersion v) async {
    if (!await _confirm(
      context,
      title: '恢复此版本',
      content:
          '把条目内容改回 ${_fmtIso(v.createdAt)} 的快照？'
          '当前版会自动留档，恢复后仍可再撤销；命中数不回退。',
      confirmLabel: '恢复',
    )) {
      return;
    }
    setState(() => _busy = true);
    try {
      final r = await widget.api.restoreKnowledgeVersion(
        knowledgeId: widget.knowledgeId,
        versionId: v.versionId,
      );
      if (!mounted) return;
      _snack(
        context,
        r.recreated
            ? '已按原编号找回条目${r.imageDropped ? '（快照图片文件已缺失，未带图恢复）' : ''}'
            : '已恢复到该版本${r.imageDropped ? '（快照图片文件已缺失，未带图恢复）' : ''}',
      );
      widget.onRestored?.call();
      await _load();
    } catch (e) {
      if (!mounted) return;
      _snack(context, _errText(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final page = _page;
    return AlertDialog(
      title: Text('版本历史 · ${widget.question}'),
      content: SizedBox(
        width: 640,
        height: 480,
        child: _error != null
            ? _errorCard(_error!, _load)
            : page == null
            ? const Center(child: CircularProgressIndicator())
            : page.items.isEmpty
            ? _emptyCard('暂无历史版本（内容改动或删除前才会留档）')
            : Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    '共 ${page.total} 个快照${page.truncated ? '，仅显示最新 ${page.limit} 个' : ''}',
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.textHint,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Expanded(
                    child: ListView.separated(
                      itemCount: page.items.length,
                      separatorBuilder: (_, _) => const Divider(height: 1),
                      itemBuilder: (context, i) =>
                          _versionTile(page.items[i], _busy ? null : _restore),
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
}

Widget _versionTile(
  KnowledgeVersion v,
  Future<void> Function(KnowledgeVersion)? onRestore,
) {
  return ListTile(
    title: Text(
      v.question,
      style: const TextStyle(fontWeight: FontWeight.w500),
    ),
    subtitle: Text(
      '${v.isDelete ? '删除前快照' : '改动前快照'} · ${_fmtIso(v.createdAt)}'
      '${v.operator.isEmpty ? '' : ' · ${v.operator}'}'
      ' · 分类 ${v.category} · 命中 ${v.hits} 次'
      ' · ${v.enabled ? '启用' : '停用'}'
      ' · 适用语言 ${visitorLocaleLabel(v.locale)}'
      '${v.visibility == 'internal' ? ' · 仅内部' : ''}\n${v.answer}',
      style: const TextStyle(fontSize: 12),
      maxLines: 4,
      overflow: TextOverflow.ellipsis,
    ),
    trailing: TextButton(
      onPressed: onRestore == null ? null : () => onRestore(v),
      child: const Text('恢复此版'),
    ),
  );
}

// ==================== 已删除知识条目 ====================

class DeletedKnowledgeTab extends StatefulWidget {
  const DeletedKnowledgeTab({super.key, required this.api, this.onRestored});

  final JuzhongApi api;
  final VoidCallback? onRestored;

  @override
  State<DeletedKnowledgeTab> createState() => _DeletedKnowledgeTabState();
}

class _DeletedKnowledgeTabState extends State<DeletedKnowledgeTab> {
  KnowledgeVersionPage? _page;
  String? _error;
  bool _loading = false;
  bool _busy = false;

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
      final page = await widget.api.listDeletedKnowledge();
      if (!mounted) return;
      setState(() => _page = page);
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = _errText(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _restore(KnowledgeVersion v) async {
    if (!await _confirm(
      context,
      title: '找回已删除条目',
      content: '按原编号与原命中数找回「${v.question}」？',
      confirmLabel: '找回',
    )) {
      return;
    }
    setState(() => _busy = true);
    try {
      final r = await widget.api.restoreKnowledgeVersion(
        knowledgeId: v.knowledgeId,
        versionId: v.versionId,
      );
      if (!mounted) return;
      _snack(context, '已找回条目${r.imageDropped ? '（快照图片文件已缺失，未带图恢复）' : ''}');
      widget.onRestored?.call();
      await _load();
    } catch (e) {
      if (!mounted) return;
      _snack(context, _errText(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final page = _page;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _TabHeader(
          title: '已删除条目',
          subtitle: '删除前留有快照的条目可按原编号找回；演示模板删除不留档、不在此列。最新删除在前，最多 50 条。',
          onRefresh: _load,
        ),
        const SizedBox(height: 12),
        Expanded(
          child: _loading && page == null
              ? const Center(child: CircularProgressIndicator())
              : _error != null
              ? _errorCard(_error!, _load)
              : page == null || page.items.isEmpty
              ? _emptyCard('暂无已删除条目')
              : Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      '共 ${page.total} 条${page.truncated ? '，仅显示最新 ${page.limit} 条' : ''}',
                      style: const TextStyle(
                        fontSize: 12,
                        color: AppColors.textHint,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Expanded(
                      child: Card(
                        child: ListView.separated(
                          itemCount: page.items.length,
                          separatorBuilder: (_, _) => const Divider(
                            height: 1,
                            indent: 16,
                            endIndent: 16,
                          ),
                          itemBuilder: (context, i) => _versionTile(
                            page.items[i],
                            _busy ? null : _restore,
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
        ),
      ],
    );
  }
}

// ==================== 未匹配问题 ====================

class UnmatchedQuestionsTab extends StatefulWidget {
  const UnmatchedQuestionsTab({super.key, required this.api});

  final JuzhongApi api;

  @override
  State<UnmatchedQuestionsTab> createState() => _UnmatchedQuestionsTabState();
}

class _UnmatchedQuestionsTabState extends State<UnmatchedQuestionsTab> {
  final _search = TextEditingController();
  String _status = 'pending';
  UnmatchedQuestionPage? _page;
  String? _error;
  bool _loading = false;
  bool _busy = false;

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
      final page = await widget.api.listUnmatchedQuestions(
        status: _status,
        search: _search.text.trim(),
      );
      if (!mounted) return;
      setState(() => _page = page);
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = _errText(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _resolve(
    UnmatchedQuestion q,
    String mode, {
    String question = '',
    String answer = '',
    String category = '通用',
    int? knowledgeId,
    String locale = '',
  }) async {
    setState(() => _busy = true);
    try {
      final r = await widget.api.resolveUnmatchedQuestion(
        id: q.id,
        mode: mode,
        question: question,
        answer: answer,
        category: category,
        knowledgeId: knowledgeId,
        locale: locale,
      );
      if (!mounted) return;
      _snack(context, r.message.isEmpty ? '已处理' : r.message);
      await _load();
    } catch (e) {
      if (!mounted) return;
      _snack(context, _errText(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _createFaq(UnmatchedQuestion q) async {
    final question = TextEditingController(text: q.question);
    final answer = TextEditingController();
    final category = TextEditingController(text: '通用');
    var locale = '';
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          title: const Text('新建 FAQ 入知识库'),
          content: SizedBox(
            width: 520,
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  TextField(
                    controller: question,
                    decoration: const InputDecoration(labelText: '问题'),
                    maxLength: 300,
                  ),
                  TextField(
                    controller: answer,
                    decoration: const InputDecoration(labelText: '答案'),
                    maxLines: 5,
                    maxLength: 3000,
                  ),
                  TextField(
                    controller: category,
                    decoration: const InputDecoration(labelText: '分类'),
                    maxLength: 40,
                  ),
                  const SizedBox(height: 8),
                  DropdownButtonFormField<String>(
                    initialValue: locale,
                    decoration: const InputDecoration(
                      labelText: '适用语言',
                      helperText: '通用对全部访客可见；分语言条目只对该语言访客可见',
                    ),
                    items: [
                      const DropdownMenuItem(
                        value: '',
                        child: Text('通用（不限语言）'),
                      ),
                      for (final e in visitorLocaleLabels.entries)
                        DropdownMenuItem(value: e.key, child: Text(e.value)),
                    ],
                    onChanged: (v) {
                      if (v != null) setLocal(() => locale = v);
                    },
                  ),
                ],
              ),
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: const Text('取消'),
            ),
            ElevatedButton(
              onPressed: () => Navigator.of(ctx).pop(true),
              child: const Text('新建并解决'),
            ),
          ],
        ),
      ),
    );
    if (ok != true) return;
    if (answer.text.trim().isEmpty) {
      if (mounted) _snack(context, '答案必填');
      return;
    }
    await _resolve(
      q,
      'create',
      question: question.text.trim(),
      answer: answer.text.trim(),
      category: category.text.trim().isEmpty ? '通用' : category.text.trim(),
      locale: locale,
    );
  }

  Future<void> _alias(UnmatchedQuestion q) async {
    final idCtrl = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('加为已有条目的别名问法'),
        content: SizedBox(
          width: 420,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                '把「${q.question}」加为目标条目的别名问法（每条最多 5 条）。'
                '已停用条目不能加问法，须先启用；挂到演示模板问答时该条目转为自己的数据、清演示不删。',
                style: const TextStyle(fontSize: 13),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: idCtrl,
                decoration: const InputDecoration(
                  labelText: '目标知识条目编号',
                  helperText: '在知识条目列表或全局搜索中查看编号',
                ),
                keyboardType: TextInputType.number,
              ),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('取消'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('添加问法'),
          ),
        ],
      ),
    );
    if (ok != true) return;
    final id = int.tryParse(idCtrl.text.trim());
    if (id == null || id <= 0) {
      if (mounted) _snack(context, '请填写有效的知识条目编号');
      return;
    }
    await _resolve(q, 'alias', knowledgeId: id);
  }

  @override
  Widget build(BuildContext context) {
    final page = _page;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _TabHeader(
          title: '未匹配问题',
          subtitle:
              'AI 答不上来或低置信的问题在此沉淀：新建 FAQ、加为已有条目别名问法、'
              '忽略或找回待处理，补齐知识库缺口。',
          onRefresh: _load,
        ),
        const SizedBox(height: 12),
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _search,
                decoration: const InputDecoration(
                  labelText: '搜索问题',
                  isDense: true,
                ),
                onSubmitted: (_) => _load(),
              ),
            ),
            const SizedBox(width: 8),
            SegmentedButton<String>(
              segments: [
                ButtonSegment(
                  value: 'pending',
                  label: Text('待处理${page == null ? '' : ' ${page.pending}'}'),
                ),
                ButtonSegment(
                  value: 'ignored',
                  label: Text('已忽略${page == null ? '' : ' ${page.ignored}'}'),
                ),
                ButtonSegment(
                  value: 'resolved',
                  label: Text('已解决${page == null ? '' : ' ${page.resolved}'}'),
                ),
                const ButtonSegment(value: 'all', label: Text('全部')),
              ],
              selected: {_status},
              onSelectionChanged: (s) {
                setState(() => _status = s.first);
                _load();
              },
            ),
            const SizedBox(width: 8),
            ElevatedButton(onPressed: _load, child: const Text('查询')),
          ],
        ),
        const SizedBox(height: 12),
        Expanded(
          child: _loading && page == null
              ? const Center(child: CircularProgressIndicator())
              : _error != null
              ? _errorCard(_error!, _load)
              : page == null || page.items.isEmpty
              ? _emptyCard('暂无未匹配问题')
              : Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      '共 ${page.total} 条${page.truncated ? '，仅显示 ${page.limit} 条（已截断，请搜索缩小范围）' : ''}',
                      style: const TextStyle(
                        fontSize: 12,
                        color: AppColors.textHint,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Expanded(
                      child: Card(
                        child: ListView.separated(
                          itemCount: page.items.length,
                          separatorBuilder: (_, _) => const Divider(
                            height: 1,
                            indent: 16,
                            endIndent: 16,
                          ),
                          itemBuilder: (context, i) {
                            final q = page.items[i];
                            return ListTile(
                              title: Text(
                                q.question,
                                style: const TextStyle(
                                  fontWeight: FontWeight.w500,
                                ),
                              ),
                              subtitle: Text(
                                '${q.reasonLabel} · 出现 ${q.count} 次'
                                ' · 最近 ${_fmtIso(q.lastAt)}'
                                '${q.relatedConversationIds.isEmpty ? '' : ' · 相关对话 ${q.relatedConversationIds.join('、')}'}'
                                '${q.resolvedKnowledgeId == null ? '' : ' · 已入知识条目 #${q.resolvedKnowledgeId}'}',
                                style: const TextStyle(fontSize: 12),
                              ),
                              trailing: Wrap(
                                spacing: 4,
                                children: [
                                  if (q.status == 'pending') ...[
                                    TextButton(
                                      onPressed: _busy
                                          ? null
                                          : () => _createFaq(q),
                                      child: const Text('新建 FAQ'),
                                    ),
                                    TextButton(
                                      onPressed: _busy ? null : () => _alias(q),
                                      child: const Text('加为问法'),
                                    ),
                                    TextButton(
                                      onPressed: _busy
                                          ? null
                                          : () => _resolve(q, 'ignore'),
                                      child: const Text('忽略'),
                                    ),
                                  ] else if (q.status == 'ignored')
                                    TextButton(
                                      onPressed: _busy
                                          ? null
                                          : () => _resolve(q, 'restore'),
                                      child: const Text('找回待处理'),
                                    ),
                                ],
                              ),
                            );
                          },
                        ),
                      ),
                    ),
                  ],
                ),
        ),
      ],
    );
  }
}

// ==================== FAQ 候选 ====================

class FaqCandidatesTab extends StatefulWidget {
  const FaqCandidatesTab({super.key, required this.api});

  final JuzhongApi api;

  @override
  State<FaqCandidatesTab> createState() => _FaqCandidatesTabState();
}

class _FaqCandidatesTabState extends State<FaqCandidatesTab> {
  final _search = TextEditingController();
  String _status = 'pending';
  FaqCandidatePage? _page;
  String? _error;
  bool _loading = false;
  bool _busy = false;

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
      final page = await widget.api.listFaqCandidates(
        status: _status,
        search: _search.text.trim(),
      );
      if (!mounted) return;
      setState(() => _page = page);
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = _errText(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _extract() async {
    var days = 30;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          title: const Text('从历史对话提炼 FAQ 候选'),
          content: SizedBox(
            width: 420,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  '扫描真实对话中的访客问题与实质回答，只生成待审核候选、'
                  '不直接入知识库；未配置大模型时用本地规则提炼并如实标注。',
                  style: TextStyle(fontSize: 13),
                ),
                const SizedBox(height: 12),
                DropdownButtonFormField<int>(
                  initialValue: days,
                  decoration: const InputDecoration(labelText: '扫描范围'),
                  items: const [
                    DropdownMenuItem(value: 7, child: Text('近 7 天')),
                    DropdownMenuItem(value: 30, child: Text('近 30 天')),
                    DropdownMenuItem(value: 90, child: Text('近 90 天')),
                  ],
                  onChanged: (v) {
                    if (v != null) setLocal(() => days = v);
                  },
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: const Text('取消'),
            ),
            ElevatedButton(
              onPressed: () => Navigator.of(ctx).pop(true),
              child: const Text('开始提炼'),
            ),
          ],
        ),
      ),
    );
    if (ok != true) return;
    setState(() => _busy = true);
    try {
      final r = await widget.api.extractFaqCandidates(days: days);
      if (!mounted) return;
      _snack(
        context,
        '提炼完成（${r.sourceType == 'model' ? '大模型' : '本地规则'}）：'
        '扫描 ${r.scannedConversations} 个对话/${r.scannedPairs} 组问答，'
        '新增候选 ${r.created}、更新 ${r.updated}、跳过 ${r.skipped}、'
        '敏感跳过 ${r.skippedSensitive}'
        '${r.truncated ? '（扫描已截断）' : ''}'
        '${r.notice.isEmpty ? '' : '。${r.notice}'}',
      );
      await _load();
    } catch (e) {
      if (!mounted) return;
      _snack(context, _errText(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _review(FaqCandidate c, String decision) async {
    var question = '';
    var answer = '';
    var category = '';
    var locale = '';
    if (decision == 'approve') {
      final qCtrl = TextEditingController(text: c.question);
      final aCtrl = TextEditingController(text: c.answer);
      final catCtrl = TextEditingController(text: c.category);
      final ok = await showDialog<bool>(
        context: context,
        builder: (ctx) => StatefulBuilder(
          builder: (ctx, setLocal) => AlertDialog(
            title: const Text('审核通过并加入知识库'),
            content: SizedBox(
              width: 520,
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    TextField(
                      controller: qCtrl,
                      decoration: const InputDecoration(labelText: '问题'),
                      maxLength: 300,
                    ),
                    TextField(
                      controller: aCtrl,
                      decoration: const InputDecoration(labelText: '答案'),
                      maxLines: 5,
                      maxLength: 3000,
                    ),
                    TextField(
                      controller: catCtrl,
                      decoration: const InputDecoration(labelText: '分类'),
                      maxLength: 40,
                    ),
                    const SizedBox(height: 8),
                    DropdownButtonFormField<String>(
                      initialValue: locale,
                      decoration: const InputDecoration(
                        labelText: '适用语言',
                        helperText: '通用对全部访客可见；分语言条目只对该语言访客可见',
                      ),
                      items: [
                        const DropdownMenuItem(
                          value: '',
                          child: Text('通用（不限语言）'),
                        ),
                        for (final e in visitorLocaleLabels.entries)
                          DropdownMenuItem(value: e.key, child: Text(e.value)),
                      ],
                      onChanged: (v) {
                        if (v != null) setLocal(() => locale = v);
                      },
                    ),
                  ],
                ),
              ),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.of(ctx).pop(false),
                child: const Text('取消'),
              ),
              ElevatedButton(
                onPressed: () => Navigator.of(ctx).pop(true),
                child: const Text('通过并入库'),
              ),
            ],
          ),
        ),
      );
      if (ok != true) return;
      question = qCtrl.text.trim();
      answer = aCtrl.text.trim();
      category = catCtrl.text.trim();
    } else {
      if (!await _confirm(
        context,
        title: '驳回候选',
        content: '驳回「${c.question}」？驳回后不再重复提炼同一问题。',
        confirmLabel: '驳回',
      )) {
        return;
      }
    }
    setState(() => _busy = true);
    try {
      final r = await widget.api.reviewFaqCandidate(
        id: c.id,
        decision: decision,
        question: question,
        answer: answer,
        category: category,
        locale: locale,
      );
      if (!mounted) return;
      _snack(context, r.message.isEmpty ? '已审核' : r.message);
      await _load();
    } catch (e) {
      if (!mounted) return;
      _snack(context, _errText(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final page = _page;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _TabHeader(
          title: 'FAQ 候选',
          subtitle: '从历史对话提炼的问答候选，审核通过（可先改问题/答案/分类/适用语言）才加入知识库，驳回不再重复提炼。',
          onRefresh: _load,
          extra: ElevatedButton.icon(
            onPressed: _busy ? null : _extract,
            icon: const Icon(Icons.auto_awesome_outlined, size: 16),
            label: const Text('提炼候选'),
          ),
        ),
        const SizedBox(height: 12),
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _search,
                decoration: const InputDecoration(
                  labelText: '搜索问题/答案',
                  isDense: true,
                ),
                onSubmitted: (_) => _load(),
              ),
            ),
            const SizedBox(width: 8),
            SegmentedButton<String>(
              segments: [
                ButtonSegment(
                  value: 'pending',
                  label: Text('待审核${page == null ? '' : ' ${page.pending}'}'),
                ),
                ButtonSegment(
                  value: 'approved',
                  label: Text('已通过${page == null ? '' : ' ${page.approved}'}'),
                ),
                ButtonSegment(
                  value: 'rejected',
                  label: Text('已驳回${page == null ? '' : ' ${page.rejected}'}'),
                ),
                const ButtonSegment(value: 'all', label: Text('全部')),
              ],
              selected: {_status},
              onSelectionChanged: (s) {
                setState(() => _status = s.first);
                _load();
              },
            ),
            const SizedBox(width: 8),
            ElevatedButton(onPressed: _load, child: const Text('查询')),
          ],
        ),
        const SizedBox(height: 12),
        Expanded(
          child: _loading && page == null
              ? const Center(child: CircularProgressIndicator())
              : _error != null
              ? _errorCard(_error!, _load)
              : page == null || page.items.isEmpty
              ? _emptyCard('暂无 FAQ 候选，可点「提炼候选」从历史对话生成')
              : Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      '共 ${page.total} 条${page.truncated ? '，仅显示 ${page.limit} 条（已截断，请搜索缩小范围）' : ''}',
                      style: const TextStyle(
                        fontSize: 12,
                        color: AppColors.textHint,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Expanded(
                      child: Card(
                        child: ListView.separated(
                          itemCount: page.items.length,
                          separatorBuilder: (_, _) => const Divider(
                            height: 1,
                            indent: 16,
                            endIndent: 16,
                          ),
                          itemBuilder: (context, i) {
                            final c = page.items[i];
                            return ListTile(
                              title: Text(
                                c.question,
                                style: const TextStyle(
                                  fontWeight: FontWeight.w500,
                                ),
                              ),
                              subtitle: Text(
                                '${c.answer}\n'
                                '${c.sourceLabel} · 出现 ${c.occurrences} 次'
                                ' · 分类 ${c.category}'
                                '${c.sourceConversationIds.isEmpty ? '' : ' · 来源对话 ${c.sourceConversationIds.join('、')}'}'
                                '${c.reviewedBy.isEmpty ? '' : ' · 审核 ${c.reviewedBy}'}'
                                '${c.knowledgeId == null ? '' : ' · 已入知识条目 #${c.knowledgeId}'}',
                                style: const TextStyle(fontSize: 12),
                                maxLines: 5,
                                overflow: TextOverflow.ellipsis,
                              ),
                              trailing: c.status == 'pending'
                                  ? Wrap(
                                      spacing: 4,
                                      children: [
                                        TextButton(
                                          onPressed: _busy
                                              ? null
                                              : () => _review(c, 'approve'),
                                          child: const Text('通过'),
                                        ),
                                        TextButton(
                                          onPressed: _busy
                                              ? null
                                              : () => _review(c, 'reject'),
                                          child: const Text(
                                            '驳回',
                                            style: TextStyle(
                                              color: AppColors.danger,
                                            ),
                                          ),
                                        ),
                                      ],
                                    )
                                  : null,
                            );
                          },
                        ),
                      ),
                    ),
                  ],
                ),
        ),
      ],
    );
  }
}
