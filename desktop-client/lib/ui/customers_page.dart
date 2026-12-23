/// 客户管理页（v2.2.0）：客户聚合列表 / 关键词搜索 / 按自定义
/// 字段筛选（专业版）/ 客户画像（历史会话、工单）/ 自定义字段
/// 填写（专业版）/ 字段定义管理（管理员，专业版）。
///
/// 档位口径与服务端一致：客户列表与画像全档位可读，存量字段值
/// 只读展示；字段定义、填写、按字段筛选为专业版，标准版下入口
/// 置灰并明示（服务端 requirePro 亦会拦截，不靠界面假装）。
library;

import 'package:flutter/material.dart';

import '../api/actions.dart';
import 'export_import.dart';
import 'reports_customers.dart';
import '../theme/app_theme.dart';

List<Map<String, dynamic>> _maps(dynamic v) => v is List
    ? v.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList()
    : <Map<String, dynamic>>[];

String _s(dynamic v) => v == null ? '' : '$v';
int _i(dynamic v) => v is num ? v.toInt() : int.tryParse(_s(v)) ?? 0;

String _fmtTime(String iso) {
  final t = DateTime.tryParse(iso)?.toLocal();
  if (t == null) return iso;
  String p(int n) => n.toString().padLeft(2, '0');
  return '${t.year}-${p(t.month)}-${p(t.day)} ${p(t.hour)}:${p(t.minute)}';
}

const _typeLabels = {'text': '文本', 'select': '单选', 'number': '数字'};

class CustomersPage extends StatefulWidget {
  const CustomersPage({
    super.key,
    required this.api,
    required this.isAdmin,
    this.agentName = '',
    this.onOpenConversation,
  });

  final JuzhongApi api;
  final bool isAdmin;
  final String agentName;
  final ValueChanged<int>? onOpenConversation;

  @override
  State<CustomersPage> createState() => _CustomersPageState();
}

class _CustomersPageState extends State<CustomersPage> {
  final _search = TextEditingController();
  bool _loading = true;
  String? _error;
  bool _pro = false;
  List<Map<String, dynamic>> _defs = [];
  List<Map<String, dynamic>> _items = [];
  int _total = 0;
  int _filterFieldId = 0;
  int _organizationId = 0;
  final _filterValue = TextEditingController();
  String? _selectedKey;
  Map<String, dynamic>? _profile;
  bool _profileLoading = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _search.dispose();
    _filterValue.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final defs = await widget.api.listCustomerFieldDefs();
      final list = await widget.api.listCustomers(
        search: _search.text.trim(),
        fieldId: _pro ? _filterFieldId : 0,
        fieldValue: _filterValue.text.trim(),
        organizationId: _organizationId,
        limit: 200,
      );
      if (!mounted) return;
      setState(() {
        _defs = _maps(defs['items']);
        _pro = list['proFeatures'] == true;
        _items = _maps(list['items']);
        _total = _i(list['total']);
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = '$e';
      });
    }
  }

  Future<void> _openProfile(String key) async {
    setState(() {
      _selectedKey = key;
      _profileLoading = true;
      _profile = null;
    });
    try {
      final p = await widget.api.getCustomerProfile(key);
      if (!mounted || _selectedKey != key) return;
      setState(() {
        _profile = p;
        _profileLoading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _profileLoading = false);
      _toast('加载客户画像失败：$e');
    }
  }

  /// 导出客户 CSV（仅管理员，按当前搜索/字段筛选同口径）。
  Future<void> _exportCsv() => runCsvExport(
    context,
    () => widget.api.exportCustomersCsv(
      search: _search.text.trim(),
      fieldId: _pro ? _filterFieldId : 0,
      fieldValue: _filterValue.text.trim(),
      organizationId: _organizationId,
    ),
    fallbackName: 'customers.csv',
  );

  /// 导入客户 CSV 更新已有档案（仅管理员；不建假客户）。
  Future<void> _importCsv() async {
    final picked = await pickCsvText(context);
    if (picked == null || !mounted) return;
    final ok = await confirmImport(
      context,
      title: '导入客户 CSV',
      body:
          '将导入「${picked.name}」更新已有客户档案：只更新会员等级、'
          '标签（追加合并）、自定义字段值与客户组织归属；没有对话的'
          '客户不会新建，重名无法定位的行计无效。确认导入？',
    );
    if (!ok || !mounted) return;
    try {
      final r = await widget.api.importCustomersCsv(csv: picked.text);
      if (!mounted) return;
      _toast(
        '导入完成：共 ${r.total} 位，更新 ${r.updated}，未变化 '
        '${r.unchanged}，未找到 ${r.notFound}，无效 ${r.invalid}'
        '${r.fieldValuesSkipped > 0 ? '，字段值跳过 ${r.fieldValuesSkipped}（标准版）' : ''}',
      );
      await _load();
    } catch (e) {
      _toast('导入失败：$e');
    }
  }

  void _toast(String msg) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.pageBg,
      body: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(
            color: AppColors.cardBg,
            padding: const EdgeInsets.fromLTRB(20, 16, 20, 12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    const Text(
                      '客户管理',
                      style: TextStyle(
                        fontSize: 20,
                        fontWeight: FontWeight.w600,
                        color: AppColors.textPrimary,
                      ),
                    ),
                    const SizedBox(width: 12),
                    Flexible(
                      child: Text(
                        '共 $_total 位客户（同名访客会合并）',
                        style: const TextStyle(
                          fontSize: 12,
                          color: AppColors.textHint,
                        ),
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                    const Spacer(),
                    if (widget.isAdmin)
                      Tooltip(
                        message: _pro ? '管理客户自定义字段' : '专业版功能，升级后可用',
                        child: OutlinedButton.icon(
                          onPressed: _pro ? _manageDefs : null,
                          icon: const Icon(Icons.tune, size: 16),
                          label: Text(_pro ? '字段定义' : '字段定义（专业版）'),
                        ),
                      ),
                    if (widget.isAdmin) ...[
                      const SizedBox(width: 8),
                      OutlinedButton.icon(
                        onPressed: _exportCsv,
                        icon: const Icon(Icons.download_outlined, size: 16),
                        label: const Text('导出 CSV'),
                      ),
                      const SizedBox(width: 8),
                      OutlinedButton.icon(
                        onPressed: _importCsv,
                        icon: const Icon(Icons.upload_outlined, size: 16),
                        label: const Text('导入 CSV'),
                      ),
                    ],
                    const SizedBox(width: 8),
                    OutlinedButton.icon(
                      onPressed: _openOrganizations,
                      icon: const Icon(Icons.business_outlined, size: 16),
                      label: Text(
                        _organizationId == 0
                            ? '客户组织'
                            : _organizationId == -1
                            ? '客户组织（未归属）'
                            : '客户组织（已筛选）',
                      ),
                    ),
                    const SizedBox(width: 8),
                    OutlinedButton.icon(
                      onPressed: () => showCallbackRequestsDialog(
                        context,
                        widget.api,
                        isAdmin: widget.isAdmin,
                        agentName: widget.agentName,
                        onOpenConversation: widget.onOpenConversation,
                      ),
                      icon: const Icon(Icons.phone_callback_outlined, size: 16),
                      label: const Text('预约回访'),
                    ),
                    const SizedBox(width: 8),
                    OutlinedButton.icon(
                      onPressed: () => showRemindersDialog(
                        context,
                        widget.api,
                        onOpenConversation: widget.onOpenConversation,
                      ),
                      icon: const Icon(Icons.alarm_outlined, size: 16),
                      label: const Text('跟进提醒'),
                    ),
                    const SizedBox(width: 8),
                    IconButton(
                      tooltip: '刷新',
                      onPressed: _load,
                      icon: const Icon(Icons.refresh, size: 18),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    SizedBox(
                      width: 280,
                      child: TextField(
                        controller: _search,
                        decoration: const InputDecoration(
                          hintText: '搜索姓名 / 联系方式 / 会员标识 / 标签',
                          prefixIcon: Icon(Icons.search, size: 18),
                          isDense: true,
                        ),
                        onSubmitted: (_) => _load(),
                      ),
                    ),
                    const SizedBox(width: 12),
                    Tooltip(
                      message: _pro ? '按自定义字段筛选' : '按字段筛选为专业版功能',
                      child: DropdownButton<int>(
                        value: _filterFieldId,
                        underline: const SizedBox.shrink(),
                        items: [
                          const DropdownMenuItem(value: 0, child: Text('全部字段')),
                          for (final d in _defs)
                            DropdownMenuItem(
                              value: _i(d['id']),
                              child: Text(_s(d['name'])),
                            ),
                        ],
                        onChanged: _pro
                            ? (v) => setState(() => _filterFieldId = v ?? 0)
                            : null,
                      ),
                    ),
                    const SizedBox(width: 8),
                    SizedBox(
                      width: 160,
                      child: TextField(
                        controller: _filterValue,
                        enabled: _pro && _filterFieldId > 0,
                        decoration: InputDecoration(
                          hintText: _pro ? '字段值' : '字段筛选（专业版）',
                          isDense: true,
                        ),
                        onSubmitted: (_) => _load(),
                      ),
                    ),
                    const SizedBox(width: 8),
                    ElevatedButton(onPressed: _load, child: const Text('查询')),
                    if (!_pro) ...[
                      const SizedBox(width: 12),
                      const Text(
                        '当前为标准版：客户列表可读，字段填写/筛选/定义为专业版',
                        style: TextStyle(
                          fontSize: 12,
                          color: AppColors.warningText,
                        ),
                      ),
                    ],
                  ],
                ),
              ],
            ),
          ),
          const Divider(height: 1),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : _error != null
                ? Center(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          '加载失败：$_error',
                          style: const TextStyle(color: AppColors.danger),
                        ),
                        const SizedBox(height: 8),
                        const Text(
                          '若服务器低于 v2.2.0，请先升级服务端',
                          style: TextStyle(
                            fontSize: 12,
                            color: AppColors.textHint,
                          ),
                        ),
                        const SizedBox(height: 12),
                        OutlinedButton(
                          onPressed: _load,
                          child: const Text('重试'),
                        ),
                      ],
                    ),
                  )
                : Row(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Expanded(child: _buildList()),
                      if (_selectedKey != null)
                        Container(
                          width: 400,
                          decoration: const BoxDecoration(
                            color: AppColors.cardBg,
                            border: Border(
                              left: BorderSide(color: AppColors.border),
                            ),
                          ),
                          child: _profileLoading
                              ? const Center(child: CircularProgressIndicator())
                              : _CustomerDetail(
                                  api: widget.api,
                                  isAdmin: widget.isAdmin,
                                  pro: _pro,
                                  defs: _defs,
                                  profile: _profile,
                                  onOpenConversation: widget.onOpenConversation,
                                  onSaved: () {
                                    _load();
                                    if (_selectedKey != null) {
                                      _openProfile(_selectedKey!);
                                    }
                                  },
                                  onErased: () {
                                    setState(() {
                                      _selectedKey = null;
                                      _profile = null;
                                    });
                                    _load();
                                  },
                                  onClose: () => setState(() {
                                    _selectedKey = null;
                                    _profile = null;
                                  }),
                                ),
                        ),
                    ],
                  ),
          ),
        ],
      ),
    );
  }

  Widget _buildList() {
    if (_items.isEmpty) {
      return const Center(
        child: Text(
          '暂无客户（有访客会话后自动聚合）',
          style: TextStyle(fontSize: 13, color: AppColors.textHint),
        ),
      );
    }
    final defName = {for (final d in _defs) _s(d['id']): _s(d['name'])};
    return ListView.builder(
      itemCount: _items.length,
      itemBuilder: (context, i) {
        final c = _items[i];
        final key = _s(c['customerKey']);
        final values = c['fieldValues'] is Map
            ? Map<String, dynamic>.from(c['fieldValues'] as Map)
            : <String, dynamic>{};
        final tags = c['tags'] is List
            ? (c['tags'] as List).map(_s).toList()
            : <String>[];
        final avg = c['avgSatisfaction'];
        return InkWell(
          onTap: () => _openProfile(key),
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
            decoration: BoxDecoration(
              color: _selectedKey == key ? AppColors.primaryLightBg : null,
              border: const Border(bottom: BorderSide(color: AppColors.border)),
            ),
            child: Row(
              children: [
                CircleAvatar(
                  radius: 18,
                  backgroundColor: AppColors.primaryLightBg,
                  child: Text(
                    (_s(c['name']).isEmpty ? '客' : _s(c['name']))[0],
                    style: const TextStyle(color: AppColors.primary),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Text(
                            _s(c['name']).isEmpty ? '访客' : _s(c['name']),
                            style: const TextStyle(
                              fontSize: 14,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                          if (_i(c['memberLevel']) > 0) ...[
                            const SizedBox(width: 6),
                            _chip('会员 Lv${_i(c['memberLevel'])}'),
                          ],
                          if (c['organization'] is Map) ...[
                            const SizedBox(width: 6),
                            _chip(_s((c['organization'] as Map)['name'])),
                          ],
                          for (final t in tags) ...[
                            const SizedBox(width: 6),
                            _chip(t),
                          ],
                          if (_i(c['unread']) > 0) ...[
                            const SizedBox(width: 6),
                            _chip('未读 ${_i(c['unread'])}', danger: true),
                          ],
                        ],
                      ),
                      const SizedBox(height: 3),
                      Text(
                        [
                          if (_s(c['contact']).isNotEmpty) _s(c['contact']),
                          if (_s(c['memberId']).isNotEmpty)
                            '会员 ${_s(c['memberId'])}',
                          _s(c['channel']),
                          '会话 ${_i(c['conversationCount'])}'
                              '（进行中 ${_i(c['openCount'])}）',
                          if (avg is num)
                            '满意度 ${avg.toStringAsFixed(1)}'
                                '（${_i(c['satisfactionCount'])} 评）',
                          '最近 ${_fmtTime(_s(c['lastActiveAt']))}',
                        ].join(' · '),
                        style: const TextStyle(
                          fontSize: 12,
                          color: AppColors.textSecondary,
                        ),
                        overflow: TextOverflow.ellipsis,
                      ),
                      if (values.isNotEmpty)
                        Padding(
                          padding: const EdgeInsets.only(top: 3),
                          child: Text(
                            values.entries
                                .map(
                                  (e) =>
                                      '${defName[e.key] ?? '字段${e.key}'}：${e.value}',
                                )
                                .join(' · '),
                            style: const TextStyle(
                              fontSize: 12,
                              color: AppColors.infoGrayBlue,
                            ),
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                    ],
                  ),
                ),
                const Icon(
                  Icons.chevron_right,
                  size: 18,
                  color: AppColors.textHint,
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _chip(String text, {bool danger = false}) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
    decoration: BoxDecoration(
      color: danger ? AppColors.dangerBg : AppColors.draftBg,
      borderRadius: BorderRadius.circular(8),
    ),
    child: Text(
      text,
      style: TextStyle(
        fontSize: 11,
        color: danger ? AppColors.danger : AppColors.textSecondary,
      ),
    ),
  );

  Future<void> _openOrganizations() async {
    final selected = await showOrganizationsDialog(
      context,
      widget.api,
      isAdmin: widget.isAdmin,
    );
    if (selected == null || !mounted) return;
    setState(() => _organizationId = selected);
    await _load();
  }

  Future<void> _manageDefs() async {
    await showDialog<void>(
      context: context,
      builder: (_) => _FieldDefsDialog(api: widget.api),
    );
    _load();
  }
}

/// 客户详情：画像汇总 + 自定义字段填写（专业版可编辑，标准版只读）
/// + 历史会话 + 关联工单。
class _CustomerDetail extends StatefulWidget {
  const _CustomerDetail({
    required this.api,
    required this.isAdmin,
    required this.pro,
    required this.defs,
    required this.profile,
    required this.onSaved,
    required this.onClose,
    this.onErased,
    this.onOpenConversation,
  });

  final JuzhongApi api;
  final bool isAdmin;
  final bool pro;
  final List<Map<String, dynamic>> defs;
  final Map<String, dynamic>? profile;
  final VoidCallback onSaved;
  final VoidCallback onClose;
  final VoidCallback? onErased;
  final ValueChanged<int>? onOpenConversation;

  @override
  State<_CustomerDetail> createState() => _CustomerDetailState();
}

class _CustomerDetailState extends State<_CustomerDetail> {
  final _controllers = <int, TextEditingController>{};
  final _selectValues = <int, String>{};
  bool _saving = false;

  Map<String, dynamic> get _customer => widget.profile?['customer'] is Map
      ? Map<String, dynamic>.from(widget.profile!['customer'] as Map)
      : {};

  @override
  void initState() {
    super.initState();
    _seed();
  }

  void _seed() {
    final values = _customer['fieldValues'] is Map
        ? Map<String, dynamic>.from(_customer['fieldValues'] as Map)
        : <String, dynamic>{};
    for (final d in widget.defs) {
      final id = _i(d['id']);
      final v = _s(values['$id']);
      if (_s(d['type']) == 'select') {
        _selectValues[id] = v;
      } else {
        _controllers[id] = TextEditingController(text: v);
      }
    }
  }

  @override
  void dispose() {
    for (final c in _controllers.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    setState(() => _saving = true);
    try {
      await widget.api.setCustomerFieldValues(
        customerKey: _s(_customer['customerKey']),
        values: [
          for (final d in widget.defs)
            if (d['enabled'] == true)
              {
                'fieldId': _i(d['id']),
                'value': _s(d['type']) == 'select'
                    ? (_selectValues[_i(d['id'])] ?? '')
                    : (_controllers[_i(d['id'])]?.text.trim() ?? ''),
              },
        ],
      );
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text('客户字段已保存')));
      widget.onSaved();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text('保存失败：$e')));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = _customer;
    if (c.isEmpty) {
      return const Center(child: Text('客户不存在或已被清理'));
    }
    final convs = _maps(widget.profile?['conversations']);
    final tickets = _maps(widget.profile?['tickets']);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 14, 8, 8),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  _s(c['name']).isEmpty ? '访客' : _s(c['name']),
                  style: const TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
              IconButton(
                tooltip: '关闭',
                onPressed: widget.onClose,
                icon: const Icon(Icons.close, size: 18),
              ),
            ],
          ),
        ),
        Expanded(
          child: ListView(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
            children: [
              Text(
                [
                  if (_s(c['contact']).isNotEmpty) '联系方式 ${_s(c['contact'])}',
                  if (_s(c['memberId']).isNotEmpty) '会员 ${_s(c['memberId'])}',
                  '渠道 ${_s(c['channel'])}',
                  '首次 ${_fmtTime(_s(c['firstSeenAt']))}',
                  '最近 ${_fmtTime(_s(c['lastActiveAt']))}',
                ].join('\n'),
                style: const TextStyle(
                  fontSize: 12,
                  height: 1.6,
                  color: AppColors.textSecondary,
                ),
              ),
              const SizedBox(height: 16),
              Row(
                children: [
                  const Text(
                    '客户组织',
                    style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
                  ),
                  const Spacer(),
                  if (widget.isAdmin)
                    TextButton(
                      onPressed: _assignOrganization,
                      child: const Text('归入/解除组织'),
                    ),
                ],
              ),
              Text(
                c['organization'] is Map
                    ? '所属组织：${_s((c['organization'] as Map)['name'])}'
                    : '未归属任何组织${widget.isAdmin ? '' : '（归属仅管理员维护）'}',
                style: const TextStyle(
                  fontSize: 12,
                  color: AppColors.textSecondary,
                ),
              ),
              if (widget.isAdmin) ...[
                const SizedBox(height: 12),
                OutlinedButton.icon(
                  style: OutlinedButton.styleFrom(
                    foregroundColor: AppColors.danger,
                    side: const BorderSide(color: AppColors.danger),
                  ),
                  onPressed: _erase,
                  icon: const Icon(Icons.delete_forever_outlined, size: 16),
                  label: const Text('擦除客户数据（不可撤销）'),
                ),
              ],
              const SizedBox(height: 16),
              Row(
                children: [
                  const Text(
                    '自定义字段',
                    style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
                  ),
                  const Spacer(),
                  if (!widget.pro)
                    const Text(
                      '专业版可填写',
                      style: TextStyle(
                        fontSize: 12,
                        color: AppColors.warningText,
                      ),
                    ),
                ],
              ),
              const SizedBox(height: 8),
              if (widget.defs.isEmpty)
                const Text(
                  '暂无字段定义（管理员在“字段定义”中新建）',
                  style: TextStyle(fontSize: 12, color: AppColors.textHint),
                ),
              for (final d in widget.defs) _fieldRow(d),
              if (widget.pro && widget.defs.any((d) => d['enabled'] == true))
                Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: ElevatedButton(
                    onPressed: _saving ? null : _save,
                    child: Text(_saving ? '保存中…' : '保存字段'),
                  ),
                ),
              const SizedBox(height: 20),
              Text(
                '历史会话（${convs.length}）',
                style: const TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.w600,
                ),
              ),
              const SizedBox(height: 6),
              for (final v in convs)
                ListTile(
                  dense: true,
                  contentPadding: EdgeInsets.zero,
                  title: Text(
                    '#${_i(v['id'])} · ${_s(v['status'])} · ${_s(v['channel'])}',
                    style: const TextStyle(fontSize: 13),
                  ),
                  subtitle: Text(
                    '接待 ${_s(v['assignee']).isEmpty ? '—' : _s(v['assignee'])}'
                    ' · ${_fmtTime(_s(v['updatedAt']))}'
                    '${v['satisfaction'] is num ? ' · 满意度 ${v['satisfaction']}' : ''}',
                    style: const TextStyle(fontSize: 12),
                  ),
                  trailing: widget.onOpenConversation == null
                      ? null
                      : const Icon(Icons.open_in_new, size: 15),
                  onTap: widget.onOpenConversation == null
                      ? null
                      : () => widget.onOpenConversation!(_i(v['id'])),
                ),
              const SizedBox(height: 12),
              Text(
                '关联工单（共 ${_i(widget.profile?['ticketCount'])}，'
                '未关闭 ${_i(widget.profile?['openTicketCount'])}）',
                style: const TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.w600,
                ),
              ),
              const SizedBox(height: 6),
              if (tickets.isEmpty)
                const Text(
                  '暂无工单',
                  style: TextStyle(fontSize: 12, color: AppColors.textHint),
                ),
              for (final t in tickets)
                ListTile(
                  dense: true,
                  contentPadding: EdgeInsets.zero,
                  title: Text(
                    _s(t['title']),
                    style: const TextStyle(fontSize: 13),
                    overflow: TextOverflow.ellipsis,
                  ),
                  subtitle: Text(
                    '${_s(t['status'])} · ${_s(t['priority'])}'
                    '${_s(t['source']) == 'off_hours' ? ' · 非工作时间留言' : ''}'
                    ' · ${_fmtTime(_s(t['updatedAt']))}',
                    style: const TextStyle(fontSize: 12),
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }

  Future<void> _assignOrganization() async {
    try {
      final result = await widget.api.listCustomerOrganizations();
      if (!mounted) return;
      final current = _customer['organization'] is Map
          ? _i((_customer['organization'] as Map)['id'])
          : 0;
      final selected = await showDialog<int>(
        context: context,
        builder: (ctx) => SimpleDialog(
          title: const Text('归入客户组织'),
          children: [
            SimpleDialogOption(
              onPressed: () => Navigator.pop(ctx, 0),
              child: Text('解除归属（未归属）${current == 0 ? ' · 当前' : ''}'),
            ),
            for (final org in result.items)
              SimpleDialogOption(
                onPressed: () => Navigator.pop(ctx, org.id),
                child: Text(
                  '${org.name}（联系人 ${org.memberCount}）'
                  '${current == org.id ? ' · 当前' : ''}',
                ),
              ),
            if (result.items.isEmpty)
              const Padding(
                padding: EdgeInsets.symmetric(horizontal: 24, vertical: 8),
                child: Text('暂无组织，先在客户页「客户组织」新建'),
              ),
          ],
        ),
      );
      if (selected == null || !mounted) return;
      final r = await widget.api.assignCustomerOrganization(
        customerKey: _s(_customer['customerKey']),
        organizationId: selected,
      );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            r.changed
                ? (r.organizationName == null
                      ? '已解除组织归属'
                      : '已归入组织「${r.organizationName}」')
                : '组织归属未变化',
          ),
        ),
      );
      widget.onSaved();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text('组织归属失败：$e')));
    }
  }

  Future<void> _erase() async {
    final erased = await showEraseCustomerDialog(
      context,
      widget.api,
      customerKey: _s(_customer['customerKey']),
    );
    if (erased && mounted) widget.onErased?.call();
  }

  Widget _fieldRow(Map<String, dynamic> d) {
    final id = _i(d['id']);
    final enabled = d['enabled'] == true;
    final editable = widget.pro && enabled;
    final label =
        '${_s(d['name'])}（${_typeLabels[_s(d['type'])] ?? _s(d['type'])}'
        '${enabled ? '' : '，已停用'}）';
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: _s(d['type']) == 'select'
          ? DropdownButtonFormField<String>(
              initialValue: (_selectValues[id] ?? '').isEmpty
                  ? null
                  : _selectValues[id],
              decoration: InputDecoration(labelText: label, isDense: true),
              items: [
                const DropdownMenuItem(value: '', child: Text('（未填写）')),
                for (final o in (d['options'] as List? ?? []))
                  DropdownMenuItem(value: _s(o), child: Text(_s(o))),
              ],
              onChanged: editable
                  ? (v) => setState(() => _selectValues[id] = v ?? '')
                  : null,
            )
          : TextField(
              controller: _controllers[id],
              enabled: editable,
              keyboardType: _s(d['type']) == 'number'
                  ? const TextInputType.numberWithOptions(decimal: true)
                  : TextInputType.text,
              decoration: InputDecoration(labelText: label, isDense: true),
            ),
    );
  }
}

/// 字段定义管理（管理员，专业版）：新建/编辑/停用/删除。
class _FieldDefsDialog extends StatefulWidget {
  const _FieldDefsDialog({required this.api});
  final JuzhongApi api;

  @override
  State<_FieldDefsDialog> createState() => _FieldDefsDialogState();
}

class _FieldDefsDialogState extends State<_FieldDefsDialog> {
  List<Map<String, dynamic>> _defs = [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final r = await widget.api.listCustomerFieldDefs();
      if (!mounted) return;
      setState(() {
        _defs = _maps(r['items']);
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = '$e';
      });
    }
  }

  void _toast(String m) {
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(m)));
    }
  }

  Future<void> _edit([Map<String, dynamic>? def]) async {
    final name = TextEditingController(text: _s(def?['name']));
    final options = TextEditingController(
      text: ((def?['options'] as List?) ?? []).map(_s).join('，'),
    );
    var type = _s(def?['type']).isEmpty ? 'text' : _s(def?['type']);
    var enabled = def?['enabled'] != false;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          title: Text(def == null ? '新建客户字段' : '编辑客户字段'),
          content: SizedBox(
            width: 360,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: name,
                  decoration: const InputDecoration(labelText: '字段名（最多 30 字）'),
                ),
                const SizedBox(height: 12),
                DropdownButtonFormField<String>(
                  initialValue: type,
                  decoration: const InputDecoration(labelText: '类型'),
                  items: [
                    for (final e in _typeLabels.entries)
                      DropdownMenuItem(value: e.key, child: Text(e.value)),
                  ],
                  onChanged: (v) => setLocal(() => type = v ?? 'text'),
                ),
                if (type == 'select') ...[
                  const SizedBox(height: 12),
                  TextField(
                    controller: options,
                    decoration: const InputDecoration(
                      labelText: '选项（用逗号分隔）',
                      hintText: '例如：意向高，意向中，意向低',
                    ),
                  ),
                ],
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('启用'),
                  value: enabled,
                  onChanged: (v) => setLocal(() => enabled = v),
                ),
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
              child: const Text('保存'),
            ),
          ],
        ),
      ),
    );
    if (ok != true) return;
    try {
      await widget.api.saveCustomerFieldDef(
        id: def == null ? null : _i(def['id']),
        name: name.text.trim(),
        type: type,
        options: options.text
            .split(RegExp('[,，]'))
            .map((e) => e.trim())
            .where((e) => e.isNotEmpty)
            .toList(),
        enabled: enabled,
        sortOrder: _i(def?['sortOrder']),
      );
      _toast('字段已保存');
      _load();
    } catch (e) {
      _toast('保存失败：$e');
    }
  }

  Future<void> _delete(Map<String, dynamic> def) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('删除字段'),
        content: Text(
          '删除「${_s(def['name'])}」及其 ${_i(def['valueCount'])} 条填写值？'
          '不可恢复；只想停用请编辑后关闭“启用”。',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('取消'),
          ),
          ElevatedButton(
            style: ElevatedButton.styleFrom(backgroundColor: AppColors.danger),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('删除'),
          ),
        ],
      ),
    );
    if (ok != true) return;
    try {
      final r = await widget.api.deleteCustomerFieldDef(_i(def['id']));
      _toast('已删除，清除填写值 ${_i(r['deletedValues'])} 条');
      _load();
    } catch (e) {
      _toast('删除失败：$e');
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('客户字段定义（专业版）'),
      content: SizedBox(
        width: 520,
        child: _loading
            ? const Padding(
                padding: EdgeInsets.all(24),
                child: Center(child: CircularProgressIndicator()),
              )
            : _error != null
            ? Text('加载失败：$_error')
            : _defs.isEmpty
            ? const Text('暂无字段，点击“新建字段”添加（最多 30 个）')
            : ListView(
                shrinkWrap: true,
                children: [
                  for (final d in _defs)
                    ListTile(
                      dense: true,
                      title: Text(
                        '${_s(d['name'])}'
                        '${d['enabled'] == true ? '' : '（已停用）'}',
                      ),
                      subtitle: Text(
                        '${_typeLabels[_s(d['type'])]} · 已填 ${_i(d['valueCount'])} 位客户'
                        '${_s(d['type']) == 'select' ? ' · 选项：${((d['options'] as List?) ?? []).map(_s).join('、')}' : ''}',
                      ),
                      trailing: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          IconButton(
                            tooltip: '编辑',
                            icon: const Icon(Icons.edit_outlined, size: 17),
                            onPressed: () => _edit(d),
                          ),
                          IconButton(
                            tooltip: '删除',
                            icon: const Icon(
                              Icons.delete_outline,
                              size: 17,
                              color: AppColors.danger,
                            ),
                            onPressed: () => _delete(d),
                          ),
                        ],
                      ),
                    ),
                ],
              ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('关闭'),
        ),
        ElevatedButton.icon(
          onPressed: () => _edit(),
          icon: const Icon(Icons.add, size: 16),
          label: const Text('新建字段'),
        ),
      ],
    );
  }
}
