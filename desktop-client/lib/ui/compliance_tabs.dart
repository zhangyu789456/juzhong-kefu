/// 管理/合规台账页签（客户端 v0.13.0）：访客隐私同意
/// 台账（v4.8.7）、开放 API 调用审计台账（v4.8.8）、
/// 数据保全锁定（v4.8.9）、访客个人数据副本导出台账
/// （v4.9.0）、事件通知投递失败重试（v4.9.8，含通道
/// 维护 v4.5.8）。
///
/// 五组均仅管理员：普通客服进入只见说明、不发请求
/// （服务端同样拦截）。访客侧写入口（勾选同意、本人
/// 导出数据副本）客服客户端不封装，只展示台账与会话
/// 下发字段；管理员不能代访客导出。微信/QQ 登录与
/// 在线支付未配置状态不变，本页不涉及。
library;

import 'dart:convert';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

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

Future<void> _exportCsv(
  BuildContext context,
  Future<LedgerCsvExport> Function() fetch,
  String fallbackName,
) async {
  try {
    final result = await fetch();
    final path = await FilePicker.platform.saveFile(
      dialogTitle: '保存台账 CSV',
      fileName: result.filename.isEmpty ? fallbackName : result.filename,
      bytes: utf8.encode(result.csv),
    );
    if (!context.mounted) return;
    _snack(
      context,
      path == null
          ? '已取消导出'
          : '已导出 ${result.count} 行到 $path'
                '${result.truncated ? '（超过 5000 条已截断，请缩小筛选再导）' : ''}',
    );
  } catch (e) {
    if (!context.mounted) return;
    _snack(context, _errText(e));
  }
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

class _Header extends StatelessWidget {
  const _Header({
    required this.title,
    required this.subtitle,
    required this.onRefresh,
    this.onExport,
    this.extra,
  });

  final String title;
  final String subtitle;
  final VoidCallback onRefresh;
  final VoidCallback? onExport;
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
            if (onExport != null) ...[
              OutlinedButton.icon(
                onPressed: onExport,
                icon: const Icon(Icons.download_outlined, size: 16),
                label: const Text('导出 CSV'),
              ),
              const SizedBox(width: 8),
            ],
            OutlinedButton.icon(
              onPressed: onRefresh,
              icon: const Icon(Icons.refresh, size: 16),
              label: const Text('刷新'),
            ),
          ],
        ),
        const SizedBox(height: 8),
        Text(
          subtitle,
          style: const TextStyle(fontSize: 13, color: AppColors.textSecondary),
        ),
        const SizedBox(height: 12),
      ],
    );
  }
}

class _SearchBar extends StatelessWidget {
  const _SearchBar({
    required this.controller,
    required this.hint,
    required this.onSearch,
  });

  final TextEditingController controller;
  final String hint;
  final VoidCallback onSearch;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Expanded(
          child: TextField(
            controller: controller,
            decoration: InputDecoration(
              hintText: hint,
              prefixIcon: const Icon(Icons.search, size: 18),
              isDense: true,
            ),
            onSubmitted: (_) => onSearch(),
          ),
        ),
        const SizedBox(width: 8),
        FilledButton(onPressed: onSearch, child: const Text('搜索')),
      ],
    );
  }
}

class _ErrorStrip extends StatelessWidget {
  const _ErrorStrip({required this.message, required this.onRetry});

  final String message;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(
        color: AppColors.dangerBg,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: AppColors.danger),
      ),
      child: Row(
        children: [
          const Icon(Icons.error_outline, size: 16, color: AppColors.danger),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              message,
              style: const TextStyle(fontSize: 14, color: AppColors.danger),
            ),
          ),
          TextButton(onPressed: onRetry, child: const Text('重试')),
        ],
      ),
    );
  }
}

class _Chip extends StatelessWidget {
  const _Chip(this.label, {this.color = AppColors.infoGrayBlue});

  final String label;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: color.withValues(alpha: 0.5)),
      ),
      child: Text(label, style: TextStyle(fontSize: 12, color: color)),
    );
  }
}

Widget _rowCard({
  required String title,
  required String subtitle,
  List<Widget> chips = const [],
  Widget? trailing,
}) {
  return Card(
    margin: const EdgeInsets.only(bottom: 8),
    child: Padding(
      padding: const EdgeInsets.all(12),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Wrap(
                  spacing: 8,
                  runSpacing: 4,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    Text(
                      title,
                      style: const TextStyle(fontWeight: FontWeight.w600),
                    ),
                    ...chips,
                  ],
                ),
                const SizedBox(height: 4),
                Text(
                  subtitle,
                  style: const TextStyle(
                    fontSize: 13,
                    color: AppColors.textSecondary,
                  ),
                ),
              ],
            ),
          ),
          ?trailing,
        ],
      ),
    ),
  );
}

String _truncatedNote(int total, int shown) =>
    total > shown ? '共 $total 条，仅显示前 $shown 条，请用搜索缩小范围。' : '共 $total 条。';

// ==================== 访客隐私同意台账 ====================

class PrivacyConsentsTab extends StatefulWidget {
  const PrivacyConsentsTab({
    super.key,
    required this.api,
    required this.isAdmin,
  });

  final JuzhongApi api;
  final bool isAdmin;

  @override
  State<PrivacyConsentsTab> createState() => _PrivacyConsentsTabState();
}

class _PrivacyConsentsTabState extends State<PrivacyConsentsTab> {
  final _search = TextEditingController();
  VisitorConsentListResult? _result;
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
      final r = await widget.api.listVisitorConsents(
        search: _search.text.trim(),
      );
      if (!mounted) return;
      setState(() => _result = r);
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = _errText(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (!widget.isAdmin) return const _AdminOnly(title: '访客隐私同意台账');
    final result = _result;
    return SingleChildScrollView(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _Header(
            title: '访客隐私同意台账',
            subtitle:
                '访客勾选同意隐私说明建会话/接受邀请的留痕：同意哪一版、何时同意、'
                '说明快照随行，事后改说明不改写历史。联系方式脱敏；无记录不等于'
                '已同意（同意门在设置「基础与聊天窗口」开启）。',
            onRefresh: _load,
            onExport: () => _exportCsv(
              context,
              () => widget.api.exportVisitorConsentsCsv(
                search: _search.text.trim(),
              ),
              'privacy-consents.csv',
            ),
          ),
          _SearchBar(
            controller: _search,
            hint: '搜访客名 / 联系方式 / 版本 / 渠道',
            onSearch: _load,
          ),
          const SizedBox(height: 12),
          if (_error != null) ...[
            _ErrorStrip(message: _error!, onRetry: _load),
            const SizedBox(height: 12),
          ],
          if (_loading && result == null)
            const Center(child: CircularProgressIndicator())
          else if (result == null || result.items.isEmpty)
            const Text('暂无同意记录。开启隐私同意门后，新访客勾选同意才会落账。')
          else ...[
            Text(_truncatedNote(result.total, result.items.length)),
            const SizedBox(height: 8),
            for (final item in result.items)
              _rowCard(
                title:
                    '${item.visitorName.isEmpty ? '访客' : item.visitorName} · 会话 #${item.conversationId}',
                chips: [
                  _Chip('版本 ${item.policyVersion}'),
                  _Chip(item.sourceLabel),
                  if (item.channel.isNotEmpty) _Chip(item.channel),
                ],
                subtitle:
                    '联系方式 ${item.contact.isEmpty ? '未留' : item.contact} · '
                    '语言 ${item.locale} · 同意于 ${_fmtIso(item.createdAt)}'
                    '${item.policyUrl.isEmpty ? '' : '\n政策链接 ${item.policyUrl}'}'
                    '${item.policyText.isEmpty ? '' : '\n说明快照：${item.policyText}'}',
              ),
          ],
        ],
      ),
    );
  }
}

// ==================== 开放 API 调用审计台账 ====================

class ApiKeyUsageTab extends StatefulWidget {
  const ApiKeyUsageTab({super.key, required this.api, required this.isAdmin});

  final JuzhongApi api;
  final bool isAdmin;

  @override
  State<ApiKeyUsageTab> createState() => _ApiKeyUsageTabState();
}

class _ApiKeyUsageTabState extends State<ApiKeyUsageTab> {
  final _search = TextEditingController();
  List<ApiKeyInfo> _keys = const [];
  int? _apiKeyId;
  String _outcome = 'all';
  ApiKeyUsageResult? _result;
  String? _error;
  bool _loading = false;

  static const _outcomes = <String, String>{
    'all': '全部结果',
    'denied': '被拒（五类）',
    'success': '成功下发',
    'invalid_key': '无效密钥',
    'revoked': '已吊销仍被调用',
    'expired': '已过期仍被调用',
    'scope_denied': '范围不足被拒',
    'rate_limited': '限流被拒',
    'bad_request': '参数错误',
    'not_found': '路径不存在',
    'method_not_allowed': '方法不允许',
  };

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
      final keys = await widget.api.listApiKeys();
      final r = await widget.api.listApiKeyUsage(
        apiKeyId: _apiKeyId,
        outcome: _outcome,
        search: _search.text.trim(),
      );
      if (!mounted) return;
      setState(() {
        _keys = keys;
        _result = r;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = _errText(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  static String _scopeLabel(String scope) => switch (scope) {
    'tickets:read' => '工单只读',
    'conversations:read' => '会话只读',
    'stats:read' => '统计只读',
    _ => scope,
  };

  Future<void> _createKey() async {
    final nameCtrl = TextEditingController();
    final scopes = <String>{'tickets:read'};
    var expiresInDays = 90;
    String? formError;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          title: const Text('新建开放 API 密钥'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                TextField(
                  controller: nameCtrl,
                  maxLength: 60,
                  decoration: const InputDecoration(
                    labelText: '密钥名称（如 CRM 同步）',
                  ),
                ),
                const SizedBox(height: 8),
                const Text('只读范围（至少一项，写操作不开放）'),
                for (final s in const [
                  'tickets:read',
                  'conversations:read',
                  'stats:read',
                ])
                  CheckboxListTile(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    title: Text('${_scopeLabel(s)}（$s）'),
                    value: scopes.contains(s),
                    onChanged: (v) => setLocal(
                      () => v == true ? scopes.add(s) : scopes.remove(s),
                    ),
                  ),
                DropdownButton<int>(
                  value: expiresInDays,
                  items: const [
                    DropdownMenuItem(value: 30, child: Text('有效期 30 天')),
                    DropdownMenuItem(value: 90, child: Text('有效期 90 天')),
                    DropdownMenuItem(value: 365, child: Text('有效期 365 天')),
                    DropdownMenuItem(value: 0, child: Text('长期有效')),
                  ],
                  onChanged: (v) =>
                      setLocal(() => expiresInDays = v ?? expiresInDays),
                ),
                if (formError != null)
                  Text(
                    formError!,
                    style: const TextStyle(color: AppColors.danger),
                  ),
                const Text(
                  '明文只在创建成功后显示一次，关闭后不可再看；'
                  '同名有效密钥会被拒绝，有效密钥上限 20 个。',
                  style: TextStyle(fontSize: 12),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('取消'),
            ),
            FilledButton(
              onPressed: () {
                if (nameCtrl.text.trim().isEmpty) {
                  setLocal(() => formError = '请填写密钥名称');
                  return;
                }
                if (scopes.isEmpty) {
                  setLocal(() => formError = '至少勾选一项只读范围');
                  return;
                }
                Navigator.pop(ctx, true);
              },
              child: const Text('创建'),
            ),
          ],
        ),
      ),
    );
    if (confirmed != true || !mounted) return;
    try {
      final created = await widget.api.createApiKey(
        name: nameCtrl.text.trim(),
        scopes: scopes.toList(),
        expiresInDays: expiresInDays,
      );
      if (!mounted) return;
      // 明文只在此弹窗承载：复制后关闭即丢弃，不落盘不记日志。
      await showDialog<void>(
        context: context,
        barrierDismissible: false,
        builder: (ctx) => AlertDialog(
          title: Text('密钥「${created.key.name}」已创建'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                '请立即复制保存，关闭后不可再看（服务端只存哈希）。'
                '外部系统请求头加 x-api-key: 密钥。',
              ),
              const SizedBox(height: 12),
              SelectableText(
                created.apiKey,
                style: const TextStyle(fontFamily: 'monospace'),
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () async {
                await Clipboard.setData(ClipboardData(text: created.apiKey));
                if (ctx.mounted) _snack(ctx, '密钥已复制');
              },
              child: const Text('复制密钥'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('已保存，关闭'),
            ),
          ],
        ),
      );
      await _load();
    } catch (e) {
      if (mounted) _snack(context, _errText(e));
    }
  }

  Future<void> _revokeKey(ApiKeyInfo key) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('吊销密钥「${key.name}」？'),
        content: const Text(
          '吊销后外部系统立即不能再用这把密钥调用，'
          '不可恢复；需要时重新新建一把。',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('取消'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('确认吊销'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    try {
      final r = await widget.api.revokeApiKey(key.id);
      if (!mounted) return;
      _snack(context, r.alreadyRevoked ? '该密钥此前已吊销' : '已吊销');
      await _load();
    } catch (e) {
      if (mounted) _snack(context, _errText(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    if (!widget.isAdmin) return const _AdminOnly(title: '开放 API 调用审计台账');
    final result = _result;
    return SingleChildScrollView(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _Header(
            title: '开放 API 调用审计台账',
            subtitle:
                '外部系统每次调用尝试一行：哪把密钥、何时调了哪个接口、下发多少条、'
                '被拒多少次、从哪个 IP 来。保留 180 天/上限 20000 条，无记录不等于'
                '从未调用；来源 IP 与客户端标识是排查线索，不是身份证明。',
            onRefresh: _load,
            onExport: () => _exportCsv(
              context,
              () => widget.api.exportApiKeyUsageCsv(
                apiKeyId: _apiKeyId,
                outcome: _outcome,
                search: _search.text.trim(),
              ),
              'api-key-usage.csv',
            ),
          ),
          // 密钥管理（v4.5.2）：创建/吊销仅管理员，明文只
          // 在创建后弹窗显示一次，复制后关闭即不可再看。
          Row(
            children: [
              const Expanded(
                child: Text(
                  '开放 API 密钥（只读同步工单/会话/统计，有效上限 20 个）',
                  style: TextStyle(fontWeight: FontWeight.w600),
                ),
              ),
              FilledButton.icon(
                onPressed: _loading ? null : _createKey,
                icon: const Icon(Icons.add, size: 18),
                label: const Text('新建密钥'),
              ),
            ],
          ),
          const SizedBox(height: 8),
          if (_keys.isEmpty)
            const Text('暂无密钥。新建后把明文交给外部系统配置 x-api-key 头。')
          else
            for (final k in _keys)
              _rowCard(
                title: '${k.name}（${k.keyPrefix}…）',
                chips: [
                  _Chip(
                    k.statusLabel,
                    color: k.status == 'active'
                        ? AppColors.success
                        : AppColors.danger,
                  ),
                  for (final s in k.scopes) _Chip(_scopeLabel(s)),
                ],
                subtitle:
                    '创建人 ${k.createdBy.isEmpty ? '—' : k.createdBy} · '
                    '${_fmtIso(k.createdAt)} · '
                    '${k.expiresAt == null ? '长期有效' : '到期 ${_fmtIso(k.expiresAt!)}'} · '
                    '最近调用 ${k.lastUsedAt == null ? '从未' : _fmtIso(k.lastUsedAt!)} · '
                    '调用 ${k.usageTotal}/被拒 ${k.usageDenied}',
                trailing: k.status == 'active'
                    ? TextButton(
                        onPressed: _loading ? null : () => _revokeKey(k),
                        child: const Text('吊销'),
                      )
                    : null,
              ),
          const SizedBox(height: 16),
          Wrap(
            spacing: 12,
            runSpacing: 8,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              DropdownButton<int?>(
                value: _apiKeyId,
                hint: const Text('全部密钥'),
                items: [
                  const DropdownMenuItem<int?>(
                    value: null,
                    child: Text('全部密钥'),
                  ),
                  for (final k in _keys)
                    DropdownMenuItem<int?>(
                      value: k.id,
                      child: Text(
                        '${k.name}（${k.keyPrefix}…，${k.statusLabel}，'
                        '调用 ${k.usageTotal}/被拒 ${k.usageDenied}）',
                      ),
                    ),
                ],
                onChanged: (v) {
                  setState(() => _apiKeyId = v);
                  _load();
                },
              ),
              DropdownButton<String>(
                value: _outcome,
                items: [
                  for (final e in _outcomes.entries)
                    DropdownMenuItem(value: e.key, child: Text(e.value)),
                ],
                onChanged: (v) {
                  if (v == null) return;
                  setState(() => _outcome = v);
                  _load();
                },
              ),
            ],
          ),
          const SizedBox(height: 8),
          _SearchBar(
            controller: _search,
            hint: '搜密钥名 / 前缀 / 接口 / 来源 IP / 客户端',
            onSearch: _load,
          ),
          const SizedBox(height: 12),
          if (_error != null) ...[
            _ErrorStrip(message: _error!, onRetry: _load),
            const SizedBox(height: 12),
          ],
          if (_loading && result == null)
            const Center(child: CircularProgressIndicator())
          else if (result == null)
            const Text('暂无调用记录。')
          else ...[
            Wrap(
              spacing: 8,
              children: [
                _Chip('总尝试 ${result.summaryTotal}'),
                _Chip('成功 ${result.summarySuccess}', color: AppColors.success),
                _Chip('被拒 ${result.summaryDenied}', color: AppColors.danger),
                _Chip('近 24 小时 ${result.summaryLast24h}'),
              ],
            ),
            const SizedBox(height: 8),
            Text(_truncatedNote(result.total, result.items.length)),
            const SizedBox(height: 8),
            if (result.items.isEmpty)
              const Text('当前筛选下暂无调用记录。')
            else
              for (final item in result.items)
                _rowCard(
                  title:
                      '${item.keyName.isEmpty ? '（未知密钥）' : item.keyName} · ${item.endpoint}',
                  chips: [
                    _Chip(
                      item.outcomeLabel.isEmpty
                          ? item.outcome
                          : item.outcomeLabel,
                      color: item.isDenied
                          ? AppColors.danger
                          : item.outcome == 'success'
                          ? AppColors.success
                          : AppColors.warningText,
                    ),
                    _Chip('HTTP ${item.statusCode}'),
                  ],
                  subtitle:
                      '前缀 ${item.keyPrefix.isEmpty ? '—' : item.keyPrefix} · '
                      '范围 ${item.scope.isEmpty ? '—' : item.scope} · '
                      '下发 ${item.itemCount ?? '—'} 条 · 来源 ${item.ip.isEmpty ? '—' : item.ip}'
                      '${item.userAgent.isEmpty ? '' : ' · ${item.userAgent}'}'
                      ' · ${_fmtIso(item.createdAt)}',
                ),
          ],
        ],
      ),
    );
  }
}

// ==================== 数据保全锁定 ====================

class LegalHoldsTab extends StatefulWidget {
  const LegalHoldsTab({super.key, required this.api, required this.isAdmin});

  final JuzhongApi api;
  final bool isAdmin;

  @override
  State<LegalHoldsTab> createState() => _LegalHoldsTabState();
}

class _LegalHoldsTabState extends State<LegalHoldsTab> {
  final _search = TextEditingController();
  String _status = 'active';
  LegalHoldListResult? _result;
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
      final r = await widget.api.listLegalHolds(
        status: _status,
        search: _search.text.trim(),
      );
      if (!mounted) return;
      setState(() => _result = r);
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = _errText(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _release(LegalHoldItem item) async {
    final controller = TextEditingController();
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('解除数据保全锁定'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              '会话 #${item.conversationId}（${item.visitorName}）解除后，'
              '保留清理/客户擦除/合并/撤回编辑/删工单恢复正常口径，'
              '历史记录保留在台账。',
            ),
            const SizedBox(height: 12),
            TextField(
              controller: controller,
              maxLength: 300,
              decoration: const InputDecoration(labelText: '解除说明（选填，敏感号码自动打码）'),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('取消'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('确认解除'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    try {
      final changed = await widget.api.releaseLegalHold(
        conversationId: item.conversationId,
        releaseReason: controller.text.trim(),
      );
      if (!mounted) return;
      _snack(context, changed ? '已解除保全' : '该会话已不在保全中');
      await _load();
    } catch (e) {
      if (!mounted) return;
      _snack(context, _errText(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    if (!widget.isAdmin) return const _AdminOnly(title: '数据保全台账');
    final result = _result;
    return SingleChildScrollView(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _Header(
            title: '数据保全锁定',
            subtitle:
                '退款纠纷/投诉举证期间锁住会话证据：保留清理、客户擦除、合并、'
                '撤回编辑、删关联工单全部拦截，正常接待照常。在会话资料区设置'
                '保全；保全无自动到期，须管理员主动解除，保全中按最久未解除在前。',
            onRefresh: _load,
            onExport: () => _exportCsv(
              context,
              () => widget.api.exportLegalHoldsCsv(
                status: _status,
                search: _search.text.trim(),
              ),
              'legal-holds.csv',
            ),
          ),
          Wrap(
            spacing: 8,
            children: [
              for (final e in const {
                'active': '保全中',
                'released': '已解除',
                'all': '全部',
              }.entries)
                ChoiceChip(
                  label: Text(e.value),
                  selected: _status == e.key,
                  onSelected: (_) {
                    setState(() => _status = e.key);
                    _load();
                  },
                ),
            ],
          ),
          const SizedBox(height: 8),
          _SearchBar(
            controller: _search,
            hint: '搜访客名 / 联系方式 / 原因 / 保全人 / 会话号',
            onSearch: _load,
          ),
          const SizedBox(height: 12),
          if (_error != null) ...[
            _ErrorStrip(message: _error!, onRetry: _load),
            const SizedBox(height: 12),
          ],
          if (_loading && result == null)
            const Center(child: CircularProgressIndicator())
          else if (result == null || result.items.isEmpty)
            const Text('暂无保全记录。在会话资料区点「数据保全锁定」设置。')
          else ...[
            Text(
              '保全中 ${result.activeCount} · 已解除 ${result.releasedCount} · '
              '${_truncatedNote(result.total, result.items.length)}',
            ),
            const SizedBox(height: 8),
            for (final item in result.items)
              _rowCard(
                title:
                    '${item.visitorName.isEmpty ? '访客' : item.visitorName} · 会话 #${item.conversationId}',
                chips: [
                  _Chip(
                    item.isActive ? '保全中' : '已解除',
                    color: item.isActive
                        ? AppColors.warningText
                        : AppColors.infoGrayBlue,
                  ),
                  if (item.channel.isNotEmpty) _Chip(item.channel),
                ],
                subtitle:
                    '原因：${item.reason}\n保全人 ${item.heldBy} · ${_fmtIso(item.heldAt)}'
                    ' · 联系方式 ${item.contact.isEmpty ? '未留' : item.contact}'
                    '${item.assignee.isEmpty ? '' : ' · 接待 ${item.assignee}'}'
                    '${item.isActive ? '' : '\n解除人 ${item.releasedBy} · ${_fmtIso(item.releasedAt ?? '')}'
                              '${item.releaseReason.isEmpty ? '' : ' · ${item.releaseReason}'}'}',
                trailing: item.isActive
                    ? OutlinedButton(
                        onPressed: () => _release(item),
                        child: const Text('解除保全'),
                      )
                    : null,
              ),
          ],
        ],
      ),
    );
  }
}

// ==================== 个人数据副本导出台账 ====================

class VisitorDataExportsTab extends StatefulWidget {
  const VisitorDataExportsTab({
    super.key,
    required this.api,
    required this.isAdmin,
  });

  final JuzhongApi api;
  final bool isAdmin;

  @override
  State<VisitorDataExportsTab> createState() => _VisitorDataExportsTabState();
}

class _VisitorDataExportsTabState extends State<VisitorDataExportsTab> {
  final _search = TextEditingController();
  VisitorDataExportListResult? _result;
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
      final r = await widget.api.listVisitorDataExports(
        search: _search.text.trim(),
      );
      if (!mounted) return;
      setState(() => _result = r);
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = _errText(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (!widget.isAdmin) return const _AdminOnly(title: '个人数据副本导出台账');
    final result = _result;
    return SingleChildScrollView(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _Header(
            title: '访客个人数据副本导出台账',
            subtitle:
                '访客在聊天窗本人导出结构化数据副本的留痕，核对已履行提供副本。'
                '客服/管理员不能代访客导出；副本只含本会话访客本人可见数据，'
                '其他会话/渠道须核对身份后另行提供。',
            onRefresh: _load,
            onExport: () => _exportCsv(
              context,
              () => widget.api.exportVisitorDataExportsCsv(
                search: _search.text.trim(),
              ),
              'visitor-data-exports.csv',
            ),
          ),
          _SearchBar(
            controller: _search,
            hint: '搜访客名 / 联系方式 / 会员标识 / 会话号',
            onSearch: _load,
          ),
          const SizedBox(height: 12),
          if (_error != null) ...[
            _ErrorStrip(message: _error!, onRetry: _load),
            const SizedBox(height: 12),
          ],
          if (_loading && result == null)
            const Center(child: CircularProgressIndicator())
          else if (result == null || result.items.isEmpty)
            const Text('暂无导出记录。访客在聊天窗点「导出我的数据」后落账。')
          else ...[
            Text(_truncatedNote(result.total, result.items.length)),
            const SizedBox(height: 8),
            for (final item in result.items)
              _rowCard(
                title:
                    '${item.visitorName.isEmpty ? '访客' : item.visitorName} · 会话 #${item.conversationId}',
                chips: [
                  if (item.truncated)
                    const _Chip('已截断', color: AppColors.warningText),
                ],
                subtitle:
                    '联系方式 ${item.contact.isEmpty ? '未留' : item.contact}'
                    '${item.memberId.isEmpty ? '' : ' · 会员标识 ${item.memberId}'}'
                    ' · 消息 ${item.messageCount} / 工单 ${item.ticketCount} / '
                    '同意 ${item.consentCount} / 回访 ${item.callbackCount}'
                    ' · 导出于 ${_fmtIso(item.createdAt)}',
              ),
          ],
        ],
      ),
    );
  }
}

// ==================== 事件通知投递失败重试 ====================

class EventWebhooksTab extends StatefulWidget {
  const EventWebhooksTab({super.key, required this.api, required this.isAdmin});

  final JuzhongApi api;
  final bool isAdmin;

  @override
  State<EventWebhooksTab> createState() => _EventWebhooksTabState();
}

class _EventWebhooksTabState extends State<EventWebhooksTab> {
  EventWebhookListResult? _result;
  String? _error;
  bool _loading = false;
  final Set<int> _busy = {};

  static const _eventLabels = <String, String>{
    'new_conversation': '新访客咨询',
    'ticket_created': '新工单',
    'callback_requested': '预约回访',
    'low_rating': '低分评价',
  };

  @override
  void initState() {
    super.initState();
    if (widget.isAdmin) _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final r = await widget.api.listEventWebhooks();
      if (!mounted) return;
      setState(() => _result = r);
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = _errText(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _editChannel([EventWebhookChannel? channel]) async {
    final name = TextEditingController(text: channel?.name ?? '');
    final url = TextEditingController();
    final secret = TextEditingController();
    var platform = channel?.platform ?? 'dingtalk';
    var enabled = channel?.enabled ?? true;
    var clearSecret = false;
    final events = <String>{
      ...(channel?.events ?? const ['new_conversation', 'ticket_created']),
    };
    final saved = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          title: Text(channel == null ? '新建事件通知通道' : '编辑事件通知通道'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                TextField(
                  controller: name,
                  maxLength: 60,
                  decoration: const InputDecoration(labelText: '通道名称'),
                ),
                DropdownButton<String>(
                  value: platform,
                  isExpanded: true,
                  items: const [
                    DropdownMenuItem(value: 'dingtalk', child: Text('钉钉')),
                    DropdownMenuItem(value: 'wecom', child: Text('企业微信')),
                    DropdownMenuItem(value: 'feishu', child: Text('飞书')),
                    DropdownMenuItem(
                      value: 'generic',
                      child: Text('通用 Webhook'),
                    ),
                  ],
                  onChanged: (v) => setLocal(() => platform = v ?? platform),
                ),
                TextField(
                  controller: url,
                  decoration: InputDecoration(
                    labelText: channel == null
                        ? '群机器人 Webhook 地址（公网 https）'
                        : '新地址（留空保留原地址，当前 ${channel.urlMasked}）',
                  ),
                ),
                TextField(
                  controller: secret,
                  obscureText: true,
                  decoration: InputDecoration(
                    labelText: channel?.hasSecret == true
                        ? '签名密钥（留空保留原密钥）'
                        : '签名密钥（选填，企业微信无签名机制）',
                  ),
                ),
                if (channel?.hasSecret == true)
                  CheckboxListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('清除签名密钥'),
                    value: clearSecret,
                    onChanged: (v) => setLocal(() => clearSecret = v ?? false),
                  ),
                const SizedBox(height: 8),
                const Text('订阅事件（至少一项）'),
                for (final e in _eventLabels.entries)
                  CheckboxListTile(
                    contentPadding: EdgeInsets.zero,
                    dense: true,
                    title: Text(e.value),
                    value: events.contains(e.key),
                    onChanged: (v) => setLocal(() {
                      if (v == true) {
                        events.add(e.key);
                      } else {
                        events.remove(e.key);
                      }
                    }),
                  ),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('启用通道'),
                  subtitle: const Text('停用后立即不推，待重试到期保留、启用后补发'),
                  value: enabled,
                  onChanged: (v) => setLocal(() => enabled = v),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: const Text('取消'),
            ),
            FilledButton(
              onPressed: () => Navigator.of(ctx).pop(true),
              child: const Text('保存'),
            ),
          ],
        ),
      ),
    );
    if (saved != true || !mounted) return;
    if (name.text.trim().isEmpty || events.isEmpty) {
      _snack(context, '请填写通道名称并至少订阅一项事件');
      return;
    }
    try {
      await widget.api.saveEventWebhook(
        id: channel?.id,
        name: name.text.trim(),
        platform: platform,
        url: url.text.trim(),
        secret: secret.text.trim(),
        clearSecret: clearSecret,
        events: events.toList(),
        enabled: enabled,
      );
      if (!mounted) return;
      _snack(context, '事件通知通道已保存');
      await _load();
    } catch (e) {
      if (!mounted) return;
      _snack(context, _errText(e));
    }
  }

  Future<void> _channelAction(
    EventWebhookChannel channel,
    String action,
  ) async {
    if (action == 'delete') {
      final ok = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('删除事件通知通道'),
          content: Text('删除「${channel.name}」后该群立即不再收到推送，投递记录一并删除。确认？'),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: const Text('取消'),
            ),
            FilledButton(
              onPressed: () => Navigator.of(ctx).pop(true),
              child: const Text('确认删除'),
            ),
          ],
        ),
      );
      if (ok != true || !mounted) return;
    }
    setState(() => _busy.add(channel.id));
    try {
      if (action == 'test') {
        final r = await widget.api.testEventWebhook(id: channel.id);
        if (!mounted) return;
        _snack(context, r.message);
      } else {
        final deleted = await widget.api.deleteEventWebhook(id: channel.id);
        if (!mounted) return;
        _snack(context, '通道已删除，连带投递记录 $deleted 条');
      }
      await _load();
    } catch (e) {
      if (!mounted) return;
      _snack(context, _errText(e));
    } finally {
      if (mounted) setState(() => _busy.remove(channel.id));
    }
  }

  Future<void> _deliveryAction(
    EventWebhookDelivery delivery,
    String action,
  ) async {
    if (action == 'discard') {
      final ok = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('放弃重试'),
          content: const Text('清保留的标题正文并停止自动重试，失败原因保留留痕。确认？'),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: const Text('取消'),
            ),
            FilledButton(
              onPressed: () => Navigator.of(ctx).pop(true),
              child: const Text('确认放弃'),
            ),
          ],
        ),
      );
      if (ok != true || !mounted) return;
    }
    setState(() => _busy.add(-delivery.id));
    try {
      if (action == 'retry') {
        final r = await widget.api.retryEventWebhookDelivery(id: delivery.id);
        if (!mounted) return;
        _snack(context, r.message);
      } else {
        await widget.api.discardEventWebhookRetry(id: delivery.id);
        if (!mounted) return;
        _snack(context, '已放弃重试');
      }
      await _load();
    } catch (e) {
      if (!mounted) return;
      _snack(context, _errText(e));
    } finally {
      if (mounted) setState(() => _busy.remove(-delivery.id));
    }
  }

  @override
  Widget build(BuildContext context) {
    if (!widget.isAdmin) return const _AdminOnly(title: '事件通知');
    final result = _result;
    final channelNames = {
      for (final c in result?.items ?? const <EventWebhookChannel>[])
        c.id: c.name,
    };
    return SingleChildScrollView(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _Header(
            title: '事件通知与投递重试',
            subtitle:
                '新访客/新工单/预约回访/低分评价推送到钉钉/企业微信/飞书群机器人。'
                '失败自动退避重试（1/5/15/60 分钟、最多 5 次），修好地址后可立即'
                '重试旧失败条；重试至少一次送达，对方已收到但响应超时可能重复一条。'
                '没人打开工作台时不重试，下次打开补发。',
            onRefresh: _load,
            extra: FilledButton.icon(
              onPressed: () => _editChannel(),
              icon: const Icon(Icons.add, size: 16),
              label: const Text('新建通道'),
            ),
          ),
          if (_error != null) ...[
            _ErrorStrip(message: _error!, onRetry: _load),
            const SizedBox(height: 12),
          ],
          if (_loading && result == null)
            const Center(child: CircularProgressIndicator())
          else if (result == null)
            const Text('暂无事件通知通道。')
          else ...[
            Wrap(
              spacing: 8,
              children: [
                _Chip('通道 ${result.total}'),
                _Chip(
                  '待自动重试 ${result.retryPending}',
                  color: AppColors.warningText,
                ),
                _Chip('次数用尽 ${result.retryExhausted}', color: AppColors.danger),
              ],
            ),
            const SizedBox(height: 12),
            if (result.items.isEmpty)
              const Text('暂无通道，点「新建通道」把群机器人地址配进来。')
            else
              for (final channel in result.items)
                _rowCard(
                  title: channel.name,
                  chips: [
                    _Chip(channel.platformLabel),
                    _Chip(
                      channel.enabled ? '已启用' : '已停用',
                      color: channel.enabled
                          ? AppColors.success
                          : AppColors.infoGrayBlue,
                    ),
                    if (channel.lastOk != null)
                      _Chip(
                        channel.lastOk! ? '最近送达' : '最近失败',
                        color: channel.lastOk!
                            ? AppColors.success
                            : AppColors.danger,
                      ),
                  ],
                  subtitle:
                      '${channel.urlMasked} · 订阅 '
                      '${channel.events.map((e) => _eventLabels[e] ?? e).join('、')}'
                      '${channel.hasSecret ? ' · 已设签名密钥' : ''}'
                      '${channel.lastSentAt == null ? '' : '\n最近投递 ${_fmtIso(channel.lastSentAt!)}'
                                '${channel.lastMessage.isEmpty ? '' : ' · ${channel.lastMessage}'}'}',
                  trailing: Wrap(
                    spacing: 4,
                    children: [
                      OutlinedButton(
                        onPressed: _busy.contains(channel.id)
                            ? null
                            : () => _channelAction(channel, 'test'),
                        child: const Text('发送测试'),
                      ),
                      OutlinedButton(
                        onPressed: () => _editChannel(channel),
                        child: const Text('编辑'),
                      ),
                      OutlinedButton(
                        onPressed: _busy.contains(channel.id)
                            ? null
                            : () => _channelAction(channel, 'delete'),
                        child: const Text('删除'),
                      ),
                    ],
                  ),
                ),
            const SizedBox(height: 16),
            const Text(
              '最近投递记录',
              style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 8),
            if (result.deliveries.isEmpty)
              const Text('暂无投递记录。发送测试或等真实事件发生后查看。')
            else
              for (final delivery in result.deliveries)
                _rowCard(
                  title:
                      '${delivery.eventLabel} · ${channelNames[delivery.webhookId] ?? '通道 #${delivery.webhookId}'}',
                  chips: [
                    _Chip(
                      delivery.statusLabel,
                      color: delivery.ok
                          ? AppColors.success
                          : delivery.status == 'pending_retry'
                          ? AppColors.warningText
                          : AppColors.danger,
                    ),
                    _Chip('尝试 ${delivery.attempts} 次'),
                    if (delivery.httpStatus > 0)
                      _Chip('HTTP ${delivery.httpStatus}'),
                  ],
                  subtitle:
                      '${delivery.message.isEmpty ? '' : '${delivery.message} · '}'
                      '${_fmtIso(delivery.createdAt)}'
                      '${delivery.nextRetryAt == null ? '' : ' · 下次重试 ${_fmtIso(delivery.nextRetryAt!)}'}'
                      '${delivery.event == 'test' && !delivery.ok ? ' · 测试失败不自动重试，请重新发送测试' : ''}',
                  trailing: delivery.canRetry
                      ? Wrap(
                          spacing: 4,
                          children: [
                            FilledButton(
                              onPressed: _busy.contains(-delivery.id)
                                  ? null
                                  : () => _deliveryAction(delivery, 'retry'),
                              child: const Text('立即重试'),
                            ),
                            OutlinedButton(
                              onPressed: _busy.contains(-delivery.id)
                                  ? null
                                  : () => _deliveryAction(delivery, 'discard'),
                              child: const Text('放弃重试'),
                            ),
                          ],
                        )
                      : null,
                ),
          ],
        ],
      ),
    );
  }
}
