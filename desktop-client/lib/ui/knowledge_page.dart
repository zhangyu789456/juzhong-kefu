/// 知识库页（API.md §3.8，缺口 G12）。
///
/// - listKnowledge 仅管理员可读：普通客服打开本页时只显示
///   “仅管理员可查看”，不调用接口、不编造内容。
/// - 条目管理：saveKnowledge（新增/修改，启用/停用）、deleteKnowledge
///   （二次确认）。
/// - 导入（网页 URL / 粘贴文本）：previewKnowledgeImport 生成问答草稿，
///   草稿不落库、不生效；逐条改问题/答案/分类、可删，确认后逐条走
///   saveKnowledge 加入。URL 抓取失败、解析失败、无可用问答时
///   服务端明确报错，客户端如实展示。
/// - 文件导入：previewKnowledgeFileImport（txt/md/docx/pdf，
///   文件 ≤2MB、单次 50 条，内容较长只解析前 12000 字）→ 预览逐条
///   改问题/答案/分类、可删，重复条目默认跳过、可选覆盖 →
///   confirmKnowledgeFileImport 确认导入；导入记录 listKnowledgeImports。
/// - 文件以 Base64 经动作传输（缺口 G4），无独立上传端点。
///
/// 配置类接口不轮询，进入页面与写操作后拉取。
library;

import 'dart:convert';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';

import '../api/actions.dart';
import '../api/api_client.dart';
import '../models/models.dart';
import '../theme/app_theme.dart';
import 'admin_ops_tabs.dart';
import 'ai_flows_tab.dart';
import 'ai_learning_tab.dart';
import 'export_import.dart';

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

/// 文件导入上限：单文件 2MB（API.md §3.8）。
const int _maxImportFileBytes = 2 * 1024 * 1024;

/// 主按钮样式：像素参考主按钮高 46–52px，取 48px（DESIGN-SYSTEM
/// 的按钮默认 36px 只适用于次要按钮；ElevatedButton 均为主要操作）。
ButtonStyle _primaryButtonStyle() =>
    ElevatedButton.styleFrom(minimumSize: const Size(0, 48));

class KnowledgePage extends StatefulWidget {
  const KnowledgePage({
    super.key,
    required this.api,
    required this.isAdmin,
    this.focusKnowledgeId,
  });

  /// 服务端动作封装（由工作台注入）。
  final JuzhongApi api;

  /// 是否为管理员（listKnowledge 仅管理员可读，缺口 G12）。
  final bool isAdmin;

  /// 全文检索直达：进入页面后定位高亮的知识条目 id（工作台注入）。
  final int? focusKnowledgeId;

  @override
  State<KnowledgePage> createState() => _KnowledgePageState();
}

class _KnowledgePageState extends State<KnowledgePage>
    with SingleTickerProviderStateMixin {
  late final TabController _tabs;

  @override
  void initState() {
    super.initState();
    _tabs = TabController(length: 8, vsync: this);
  }

  @override
  void dispose() {
    _tabs.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (!widget.isAdmin) {
      return Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text(
              '知识库',
              style: TextStyle(fontSize: 20, fontWeight: FontWeight.w600),
            ),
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
                      const Text(
                        '仅管理员可查看知识库',
                        style: TextStyle(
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
    return Padding(
      padding: const EdgeInsets.all(24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text(
            '知识库',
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
              Tab(text: '知识条目'),
              Tab(text: '未匹配问题'),
              Tab(text: 'FAQ 候选'),
              Tab(text: '已删除条目'),
              Tab(text: '导入'),
              Tab(text: '导入记录'),
              Tab(text: 'AI 引导流程'),
              Tab(text: 'AI 知识自学'),
            ],
          ),
          const SizedBox(height: 16),
          Expanded(
            child: TabBarView(
              controller: _tabs,
              children: [
                _KnowledgeListTab(
                  api: widget.api,
                  focusKnowledgeId: widget.focusKnowledgeId,
                ),
                UnmatchedQuestionsTab(api: widget.api),
                FaqCandidatesTab(api: widget.api),
                DeletedKnowledgeTab(api: widget.api),
                _KnowledgeImportTab(api: widget.api),
                _KnowledgeImportRecordsTab(api: widget.api),
                AiFlowsTab(api: widget.api),
                AiLearningTab(api: widget.api),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

// ==================== 知识条目 ====================

class _KnowledgeListTab extends StatefulWidget {
  const _KnowledgeListTab({required this.api, this.focusKnowledgeId});

  final JuzhongApi api;
  final int? focusKnowledgeId;

  @override
  State<_KnowledgeListTab> createState() => _KnowledgeListTabState();
}

class _KnowledgeListTabState extends State<_KnowledgeListTab> {
  List<Knowledge> _items = [];
  bool _loading = false;
  String? _error;
  String _query = '';
  String _category = '全部';
  String _enabledFilter = '全部';

  /// 适用语言筛选（v4.9.1）：all 全部 / any 通用 / 语言代码，
  /// 服务端筛选（listKnowledge locale 参数）。
  String _localeFilter = 'all';
  final _searchController = TextEditingController();

  /// 全文检索定位条目的锚点（加载完成后滚动到可见）。
  final _focusKey = GlobalKey();

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(_KnowledgeListTab oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.focusKnowledgeId != null &&
        widget.focusKnowledgeId != oldWidget.focusKnowledgeId) {
      // 清掉会挡住目标的本地筛选，再滚动定位。
      setState(() {
        _query = '';
        _searchController.clear();
        _category = '全部';
        _enabledFilter = '全部';
        _localeFilter = 'all';
      });
      _scrollToFocus();
    }
  }

  void _scrollToFocus() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final ctx = _focusKey.currentContext;
      if (ctx != null) {
        Scrollable.ensureVisible(
          ctx,
          alignment: 0.2,
          duration: const Duration(milliseconds: 300),
        );
      }
    });
  }

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final items = await widget.api.listKnowledge(locale: _localeFilter);
      if (!mounted) return;
      setState(() {
        _items = items;
        _error = null;
        _loading = false;
        if (widget.focusKnowledgeId != null) {
          _query = '';
          _category = '全部';
          _enabledFilter = '全部';
          _localeFilter = 'all';
        }
      });
      if (widget.focusKnowledgeId != null) _scrollToFocus();
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.message;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = '加载知识库失败：$e';
        _loading = false;
      });
    }
  }

  List<String> get _categories {
    final set = <String>{};
    for (final k in _items) {
      set.add(k.category);
    }
    return ['全部', ...set.toList()..sort()];
  }

  List<Knowledge> get _filtered {
    final q = _query.trim();
    return _items.where((k) {
      if (_category != '全部' && k.category != _category) return false;
      if (_enabledFilter == '启用' && !k.enabled) return false;
      if (_enabledFilter == '停用' && k.enabled) return false;
      if (q.isNotEmpty && !'${k.question} ${k.answer}'.contains(q)) {
        return false;
      }
      return true;
    }).toList();
  }

  Future<void> _toggleEnabled(Knowledge k, bool enabled) async {
    try {
      await widget.api.saveKnowledge(
        id: k.id,
        question: k.question,
        answer: k.answer,
        category: k.category,
        enabled: enabled,
        locale: k.locale,
      );
      _load();
    } on ApiException catch (e) {
      if (!mounted) return;
      _snack(context, e.message);
    }
  }

  Future<void> _delete(Knowledge k) async {
    final ok = await _confirm(
      context,
      title: '删除知识条目',
      content: '确定删除「${k.question}」吗？删除后 AI 不再引用该条目。',
      confirmLabel: '删除',
      danger: true,
    );
    if (!ok) return;
    try {
      await widget.api.deleteKnowledge(id: k.id);
      if (!mounted) return;
      _snack(context, '知识条目已删除');
      _load();
    } on ApiException catch (e) {
      if (!mounted) return;
      _snack(context, e.message);
    }
  }

  /// 导出知识库 CSV（仅管理员；图片不进 CSV 明示带图条数）。
  Future<void> _exportCsv() async {
    try {
      final r = await widget.api.exportKnowledgeCsv();
      if (!mounted) return;
      await saveCsvExport(
        context,
        r,
        fallbackName: 'knowledge.csv',
        extraNote: r.imageCount > 0
            ? '；其中 ${r.imageCount} 条带图片，图片不进 CSV 须另行迁移'
            : '',
      );
    } catch (e) {
      if (mounted) _snack(context, '导出失败：$e');
    }
  }

  /// 导入知识库 CSV（仅管理员；重复默认跳过，可选覆盖；
  /// 记导入记录可在「导入记录」整批撤销）。
  Future<void> _importCsv() async {
    final picked = await pickCsvText(context);
    if (picked == null || !mounted) return;
    final mode = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('导入知识库 CSV'),
        content: Text(
          '将导入「${picked.name}」。同一问法已存在时如何处理？'
          '导入会记入导入记录，可在「导入记录」整批撤销。',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('取消'),
          ),
          OutlinedButton(
            onPressed: () => Navigator.of(ctx).pop('overwrite'),
            child: const Text('覆盖已有'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop('skip'),
            child: const Text('跳过重复'),
          ),
        ],
      ),
    );
    if (mode == null || !mounted) return;
    try {
      final r = await widget.api.importKnowledgeCsv(
        csv: picked.text,
        fileName: picked.name,
        mode: mode,
      );
      if (!mounted) return;
      _snack(
        context,
        '导入完成：共 ${r.total} 条，新增 ${r.imported}，覆盖 '
        '${r.overwritten}，跳过 ${r.skipped}，无效 ${r.invalid}',
      );
      await _load();
    } catch (e) {
      if (mounted) _snack(context, '导入失败：$e');
    }
  }

  void _openEditor({Knowledge? item}) {
    showDialog<void>(
      context: context,
      builder: (ctx) => _KnowledgeEditorDialog(
        api: widget.api,
        item: item,
        onSaved: () {
          _snack(context, item == null ? '知识条目已创建' : '知识条目已保存');
          _load();
        },
        onError: (msg) => _snack(context, msg),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final filtered = _filtered;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Wrap(
          spacing: 12,
          runSpacing: 12,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            SizedBox(
              width: 260,
              child: TextField(
                controller: _searchController,
                decoration: const InputDecoration(
                  hintText: '搜索问题 / 答案',
                  prefixIcon: Icon(Icons.search, size: 18),
                ),
                onChanged: (v) => setState(() => _query = v),
              ),
            ),
            SizedBox(
              width: 140,
              child: DropdownButtonFormField<String>(
                key: ValueKey(_category),
                initialValue: _category,
                decoration: const InputDecoration(labelText: '分类'),
                items: _categories
                    .map((c) => DropdownMenuItem(value: c, child: Text(c)))
                    .toList(),
                onChanged: (v) {
                  if (v != null) setState(() => _category = v);
                },
              ),
            ),
            SizedBox(
              width: 120,
              child: DropdownButtonFormField<String>(
                key: ValueKey(_enabledFilter),
                initialValue: _enabledFilter,
                decoration: const InputDecoration(labelText: '状态'),
                items: const ['全部', '启用', '停用']
                    .map((c) => DropdownMenuItem(value: c, child: Text(c)))
                    .toList(),
                onChanged: (v) {
                  if (v != null) setState(() => _enabledFilter = v);
                },
              ),
            ),
            SizedBox(
              width: 150,
              child: DropdownButtonFormField<String>(
                key: ValueKey(_localeFilter),
                initialValue: _localeFilter,
                decoration: const InputDecoration(labelText: '适用语言'),
                items: [
                  const DropdownMenuItem(value: 'all', child: Text('全部语言')),
                  const DropdownMenuItem(value: 'any', child: Text('通用')),
                  for (final e in visitorLocaleLabels.entries)
                    DropdownMenuItem(value: e.key, child: Text(e.value)),
                ],
                onChanged: (v) {
                  if (v != null) {
                    setState(() => _localeFilter = v);
                    _load();
                  }
                },
              ),
            ),
            Text(
              '共 ${filtered.length} / ${_items.length} 条（AI 只引用已启用的条目）',
              style: const TextStyle(fontSize: 12, color: AppColors.textHint),
            ),
            OutlinedButton.icon(
              onPressed: _exportCsv,
              icon: const Icon(Icons.download_outlined, size: 16),
              label: const Text('导出 CSV'),
            ),
            OutlinedButton.icon(
              onPressed: _importCsv,
              icon: const Icon(Icons.upload_outlined, size: 16),
              label: const Text('导入 CSV'),
            ),
            OutlinedButton.icon(
              onPressed: _load,
              icon: const Icon(Icons.refresh, size: 16),
              label: const Text('刷新'),
            ),
            ElevatedButton.icon(
              style: _primaryButtonStyle(),
              onPressed: () => _openEditor(),
              icon: const Icon(Icons.add, size: 16),
              label: const Text('新增条目'),
            ),
          ],
        ),
        const SizedBox(height: 12),
        Expanded(
          child: _loading && _items.isEmpty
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
              : filtered.isEmpty
              ? const Card(
                  child: Center(
                    child: Text(
                      '暂无知识条目',
                      style: TextStyle(color: AppColors.textHint),
                    ),
                  ),
                )
              : Card(
                  child: ListView.separated(
                    itemCount: filtered.length,
                    separatorBuilder: (_, _) =>
                        const Divider(height: 1, indent: 16, endIndent: 16),
                    itemBuilder: (context, i) {
                      final k = filtered[i];
                      final focused = k.id == widget.focusKnowledgeId;
                      return ListTile(
                        key: focused ? _focusKey : null,
                        leading: k.imagePreviewUrl.isEmpty
                            ? null
                            : ClipRRect(
                                borderRadius: BorderRadius.circular(6),
                                child: Image.network(
                                  k.imagePreviewUrl,
                                  width: 48,
                                  height: 48,
                                  fit: BoxFit.cover,
                                  errorBuilder: (_, _, _) =>
                                      const Icon(Icons.broken_image_outlined),
                                ),
                              ),
                        tileColor: focused ? AppColors.primaryLightBg : null,
                        title: Row(
                          children: [
                            Expanded(
                              child: Text(
                                k.question,
                                style: const TextStyle(
                                  fontWeight: FontWeight.w500,
                                ),
                              ),
                            ),
                            StatusChip(
                              kind: k.enabled
                                  ? StatusKind.success
                                  : StatusKind.draft,
                              label: k.enabled ? '启用' : '停用',
                            ),
                          ],
                        ),
                        subtitle: Padding(
                          padding: const EdgeInsets.only(top: 4),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                k.answer,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  fontSize: 13,
                                  color: AppColors.textSecondary,
                                ),
                              ),
                              const SizedBox(height: 4),
                              Text(
                                '分类 ${k.category} · 命中 ${k.hits} 次'
                                ' · 适用语言 ${visitorLocaleLabel(k.locale)}'
                                '${k.visibility == 'internal' ? ' · 仅内部' : ''}'
                                '${k.expired ? ' · 已过期' : ''}'
                                '${k.isDemo ? ' · 演示' : ''}'
                                '${k.imageUrl.isNotEmpty ? ' · 带图片' : ''}',
                                style: const TextStyle(
                                  fontSize: 12,
                                  color: AppColors.textHint,
                                ),
                              ),
                            ],
                          ),
                        ),
                        trailing: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Switch(
                              value: k.enabled,
                              onChanged: (v) => _toggleEnabled(k, v),
                            ),
                            TextButton(
                              onPressed: () => showKnowledgeVersionsDialog(
                                context,
                                api: widget.api,
                                knowledgeId: k.id,
                                question: k.question,
                                onRestored: _load,
                              ),
                              child: const Text('版本'),
                            ),
                            TextButton(
                              onPressed: () => _openEditor(item: k),
                              child: const Text('编辑'),
                            ),
                            TextButton(
                              onPressed: () => _delete(k),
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

class _KnowledgeEditorDialog extends StatefulWidget {
  const _KnowledgeEditorDialog({
    required this.api,
    required this.item,
    required this.onSaved,
    required this.onError,
  });

  final JuzhongApi api;
  final Knowledge? item;
  final VoidCallback onSaved;
  final ValueChanged<String> onError;

  @override
  State<_KnowledgeEditorDialog> createState() => _KnowledgeEditorDialogState();
}

class _KnowledgeEditorDialogState extends State<_KnowledgeEditorDialog> {
  late final TextEditingController _question;
  late final TextEditingController _answer;
  late final TextEditingController _category;
  late bool _enabled;
  late String _locale;
  late String _imageUrl;
  late String _imagePreviewUrl;
  bool _saving = false;
  bool _uploading = false;

  @override
  void initState() {
    super.initState();
    _question = TextEditingController(text: widget.item?.question ?? '');
    _answer = TextEditingController(text: widget.item?.answer ?? '');
    _category = TextEditingController(text: widget.item?.category ?? '通用');
    _enabled = widget.item?.enabled ?? true;
    _locale = widget.item?.locale ?? '';
    _imageUrl = widget.item?.imageUrl ?? '';
    _imagePreviewUrl = widget.item?.imagePreviewUrl ?? '';
  }

  @override
  void dispose() {
    _question.dispose();
    _answer.dispose();
    _category.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final question = _question.text.trim();
    final answer = _answer.text.trim();
    if (question.isEmpty || answer.isEmpty) {
      widget.onError('问题与答案均不能为空');
      return;
    }
    setState(() => _saving = true);
    try {
      await widget.api.saveKnowledge(
        id: widget.item?.id,
        question: question,
        answer: answer,
        category: _category.text.trim().isEmpty ? null : _category.text.trim(),
        enabled: _enabled,
        locale: _locale,
        imageUrl: _imageUrl,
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

  Future<void> _pickImage() async {
    final result = await FilePicker.platform.pickFiles(
      type: FileType.custom,
      allowedExtensions: const ['jpg', 'jpeg', 'png', 'webp', 'gif'],
      withData: true,
    );
    final file = result?.files.firstOrNull;
    if (file == null || file.bytes == null) return;
    if (file.size > 5 * 1024 * 1024) {
      widget.onError('图片不能超过 5MB，请换一张较小的图片');
      return;
    }
    final ext = (file.extension ?? '').toLowerCase();
    final mime = switch (ext) {
      'png' => 'image/png',
      'webp' => 'image/webp',
      'gif' => 'image/gif',
      _ => 'image/jpeg',
    };
    setState(() => _uploading = true);
    try {
      final r = await widget.api.uploadKnowledgeImage(
        dataBase64: base64Encode(file.bytes!),
        mimeType: mime,
      );
      if (!mounted) return;
      setState(() {
        _imageUrl = r.imageUrl;
        _imagePreviewUrl = r.imagePreviewUrl;
      });
    } on ApiException catch (e) {
      if (mounted) widget.onError(e.message);
    } catch (e) {
      if (mounted) widget.onError('图片上传失败：$e');
    } finally {
      if (mounted) setState(() => _uploading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text(widget.item == null ? '新增知识条目' : '编辑知识条目'),
      content: SizedBox(
        width: 520,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: _question,
                decoration: const InputDecoration(labelText: '问题 *'),
                maxLength: 300,
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _answer,
                decoration: const InputDecoration(labelText: '答案 *'),
                maxLines: 6,
                maxLength: 3000,
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _category,
                decoration: const InputDecoration(labelText: '分类'),
                maxLength: 40,
              ),
              const SizedBox(height: 8),
              DropdownButtonFormField<String>(
                initialValue: _locale,
                decoration: const InputDecoration(
                  labelText: '适用语言',
                  helperText: '通用对全部访客可见；分语言条目只对该语言访客可见',
                ),
                items: [
                  const DropdownMenuItem(value: '', child: Text('通用（不限语言）')),
                  for (final e in visitorLocaleLabels.entries)
                    DropdownMenuItem(value: e.key, child: Text(e.value)),
                ],
                onChanged: (v) {
                  if (v != null) setState(() => _locale = v);
                },
              ),
              const SizedBox(height: 8),
              Row(
                crossAxisAlignment: CrossAxisAlignment.center,
                children: [
                  if (_imagePreviewUrl.isNotEmpty)
                    ClipRRect(
                      borderRadius: BorderRadius.circular(6),
                      child: Image.network(
                        _imagePreviewUrl,
                        width: 72,
                        height: 72,
                        fit: BoxFit.cover,
                        errorBuilder: (_, _, _) =>
                            const Icon(Icons.broken_image_outlined),
                      ),
                    )
                  else
                    const Icon(
                      Icons.image_outlined,
                      size: 36,
                      color: AppColors.textHint,
                    ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Text(
                      _imageUrl.isEmpty
                          ? '无图片附件。上传 JPG/PNG/WebP/GIF ≤5MB，AI 命中本条目作答时会主动发出这张图。'
                          : '已挂图片附件，保存后生效；移除后保存即摘除。',
                      style: const TextStyle(
                        fontSize: 12,
                        color: AppColors.textSecondary,
                      ),
                    ),
                  ),
                  TextButton(
                    onPressed: _uploading ? null : _pickImage,
                    child: Text(
                      _uploading
                          ? '上传中…'
                          : (_imageUrl.isEmpty ? '上传图片' : '换一张'),
                    ),
                  ),
                  if (_imageUrl.isNotEmpty)
                    TextButton(
                      onPressed: _uploading
                          ? null
                          : () => setState(() {
                              _imageUrl = '';
                              _imagePreviewUrl = '';
                            }),
                      child: const Text(
                        '移除',
                        style: TextStyle(color: AppColors.danger),
                      ),
                    ),
                ],
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  Switch(
                    value: _enabled,
                    onChanged: (v) => setState(() => _enabled = v),
                  ),
                  const Text('启用（停用后 AI 不再引用）', style: TextStyle(fontSize: 14)),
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

// ==================== 导入 ====================

/// 可编辑的导入草稿/条目（网页导入草稿与文件导入条目共用）。
class _EditableImportEntry {
  String question;
  String answer;
  String category;

  /// 是否勾选导入（网页草稿用）。
  bool selected = true;

  /// 文件导入的动作：import 导入 / skip 跳过 / overwrite 覆盖。
  String action;

  /// 疑似重复的已有条目 id（无重复时为 null）。
  final int? duplicateOfId;

  /// 疑似重复的已有条目问题（展示用）。
  final String? duplicateOfQuestion;

  _EditableImportEntry({
    required this.question,
    required this.answer,
    required this.category,
    this.action = 'import',
    this.duplicateOfId,
    this.duplicateOfQuestion,
  });

  bool get isDuplicate => duplicateOfId != null;
}

class _KnowledgeImportTab extends StatefulWidget {
  const _KnowledgeImportTab({required this.api});

  final JuzhongApi api;

  @override
  State<_KnowledgeImportTab> createState() => _KnowledgeImportTabState();
}

class _KnowledgeImportTabState extends State<_KnowledgeImportTab> {
  // -- 网页 / 文本导入 --
  String _source = 'url';
  final _urlController = TextEditingController();
  final _textController = TextEditingController();
  final _webCategoryController = TextEditingController(text: '通用');
  bool _webLoading = false;
  String? _webNotice;
  String? _webError;
  List<_EditableImportEntry> _drafts = [];
  bool _importingDrafts = false;

  // -- 文件导入 --
  final _fileCategoryController = TextEditingController(text: '通用');
  PlatformFile? _pickedFile;
  bool _fileLoading = false;
  String? _fileError;
  KnowledgeFilePreview? _filePreview;
  List<_EditableImportEntry> _fileEntries = [];
  bool _confirmingFile = false;

  @override
  void dispose() {
    _urlController.dispose();
    _textController.dispose();
    _webCategoryController.dispose();
    _fileCategoryController.dispose();
    super.dispose();
  }

  Future<void> _previewWeb() async {
    final category = _webCategoryController.text.trim();
    if (_source == 'url' && _urlController.text.trim().isEmpty) {
      setState(() => _webError = '请填写要抓取的公开网页地址');
      return;
    }
    if (_source == 'text' && _textController.text.trim().length < 20) {
      setState(() => _webError = '粘贴的文档文本至少 20 字');
      return;
    }
    setState(() {
      _webLoading = true;
      _webError = null;
      _webNotice = null;
    });
    try {
      final preview = await widget.api.previewKnowledgeImport(
        source: _source,
        url: _source == 'url' ? _urlController.text.trim() : null,
        text: _source == 'text' ? _textController.text.trim() : null,
        category: category.isEmpty ? null : category,
      );
      if (!mounted) return;
      setState(() {
        _webLoading = false;
        _webNotice = preview.notice;
        _drafts = preview.drafts
            .map(
              (d) => _EditableImportEntry(
                question: d.question,
                answer: d.answer,
                category: d.category,
              ),
            )
            .toList();
        if (_drafts.isEmpty) {
          _webError =
              '未生成可用问答草稿：${preview.notice.isEmpty ? '请检查来源内容' : preview.notice}';
        }
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _webLoading = false;
        _webError = e.message;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _webLoading = false;
        _webError = '生成预览失败：$e';
      });
    }
  }

  Future<void> _importDrafts() async {
    final selected = _drafts.where((d) => d.selected).toList();
    if (selected.isEmpty) {
      _snack(context, '请至少勾选一条草稿');
      return;
    }
    setState(() => _importingDrafts = true);
    var ok = 0;
    String? lastError;
    for (final d in selected) {
      try {
        await widget.api.saveKnowledge(
          question: d.question,
          answer: d.answer,
          category: d.category,
        );
        ok++;
      } on ApiException catch (e) {
        lastError = e.message;
      } catch (e) {
        lastError = '$e';
      }
    }
    if (!mounted) return;
    setState(() => _importingDrafts = false);
    _snack(
      context,
      '已导入 $ok / ${selected.length} 条草稿'
      '${lastError == null ? '' : '，最后一条失败：$lastError'}',
    );
    if (ok > 0) {
      setState(() {
        _drafts = _drafts.where((d) => !d.selected).toList();
      });
    }
  }

  Future<void> _pickFile() async {
    try {
      final result = await FilePicker.platform.pickFiles(
        type: FileType.custom,
        allowedExtensions: const ['txt', 'md', 'docx', 'pdf'],
        withData: true,
      );
      if (result == null || result.files.isEmpty) return;
      final file = result.files.single;
      if (file.size > _maxImportFileBytes) {
        setState(() {
          _fileError =
              '文件超过 2MB 上限（当前 ${(file.size / 1024 / 1024).toStringAsFixed(2)}MB），请拆分后重试';
          _pickedFile = null;
          _filePreview = null;
          _fileEntries = [];
        });
        return;
      }
      if (file.bytes == null) {
        setState(() {
          _fileError = '无法读取文件内容，请重试';
          _pickedFile = null;
        });
        return;
      }
      setState(() {
        _pickedFile = file;
        _fileError = null;
        _filePreview = null;
        _fileEntries = [];
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _fileError = '选择文件失败：$e');
    }
  }

  Future<void> _previewFile() async {
    final file = _pickedFile;
    if (file == null || file.bytes == null) {
      setState(() => _fileError = '请先选择文件');
      return;
    }
    setState(() {
      _fileLoading = true;
      _fileError = null;
    });
    try {
      final preview = await widget.api.previewKnowledgeFileImport(
        fileName: file.name,
        dataBase64: base64Encode(file.bytes!),
        category: _fileCategoryController.text.trim().isEmpty
            ? null
            : _fileCategoryController.text.trim(),
      );
      if (!mounted) return;
      setState(() {
        _fileLoading = false;
        _filePreview = preview;
        _fileEntries = preview.entries
            .map(
              (e) => _EditableImportEntry(
                question: e.question,
                answer: e.answer,
                category: e.category,
                // 重复条目默认跳过、可选覆盖；不重复的默认导入。
                action: e.isDuplicate ? 'skip' : 'import',
                duplicateOfId: e.duplicateOf?.id,
                duplicateOfQuestion: e.duplicateOf?.question,
              ),
            )
            .toList();
        if (preview.entries.isEmpty) {
          _fileError =
              '未解析出可用条目：${preview.notice.isEmpty ? '请检查文件内容' : preview.notice}';
        }
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _fileLoading = false;
        _fileError = e.message;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _fileLoading = false;
        _fileError = '解析文件失败：$e';
      });
    }
  }

  Future<void> _confirmFileImport() async {
    final file = _pickedFile;
    if (file == null || _fileEntries.isEmpty) return;
    final items = _fileEntries
        .map(
          (e) => KnowledgeFileImportItem(
            question: e.question,
            answer: e.answer,
            category: e.category,
            action: e.action,
            duplicateOfId: e.duplicateOfId,
          ),
        )
        .toList();
    setState(() => _confirmingFile = true);
    try {
      final result = await widget.api.confirmKnowledgeFileImport(
        fileName: file.name,
        items: items,
      );
      if (!mounted) return;
      setState(() => _confirmingFile = false);
      _snack(
        context,
        '导入完成：共 ${result.total} 条，导入 ${result.imported} 条，'
        '跳过 ${result.skipped} 条，覆盖 ${result.overwritten} 条',
      );
      setState(() {
        _pickedFile = null;
        _filePreview = null;
        _fileEntries = [];
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _confirmingFile = false);
      _snack(context, e.message);
    } catch (e) {
      if (!mounted) return;
      setState(() => _confirmingFile = false);
      _snack(context, '确认导入失败：$e');
    }
  }

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _buildWebSection(),
          const SizedBox(height: 24),
          _buildFileSection(),
        ],
      ),
    );
  }

  Widget _buildWebSection() {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              '网页 / 文本导入',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 4),
            const Text(
              '抓取公开网页正文或粘贴文档文本，生成问答草稿；草稿不落库、不生效，确认后逐条加入知识库。不支持 PDF/Word/Excel 二进制上传解析（请用下方文件导入）。',
              style: TextStyle(fontSize: 12, color: AppColors.textHint),
            ),
            const SizedBox(height: 12),
            SegmentedButton<String>(
              segments: const [
                ButtonSegment(value: 'url', label: Text('网页 URL')),
                ButtonSegment(value: 'text', label: Text('粘贴文本')),
              ],
              selected: {_source},
              onSelectionChanged: (s) => setState(() => _source = s.first),
              showSelectedIcon: false,
            ),
            const SizedBox(height: 12),
            if (_source == 'url')
              TextField(
                controller: _urlController,
                decoration: const InputDecoration(
                  labelText: '公开网页地址',
                  hintText: 'https://…（拦截内网/localhost/带凭据地址）',
                ),
              )
            else
              TextField(
                controller: _textController,
                decoration: const InputDecoration(
                  labelText: '文档文本（至少 20 字）',
                  hintText: '粘贴要整理成问答的文档内容…',
                ),
                maxLines: 6,
                maxLength: 20000,
              ),
            const SizedBox(height: 12),
            Row(
              children: [
                SizedBox(
                  width: 160,
                  child: TextField(
                    controller: _webCategoryController,
                    decoration: const InputDecoration(labelText: '分类'),
                  ),
                ),
                const SizedBox(width: 12),
                ElevatedButton.icon(
                  style: _primaryButtonStyle(),
                  onPressed: _webLoading ? null : _previewWeb,
                  icon: const Icon(Icons.auto_awesome_outlined, size: 16),
                  label: Text(_webLoading ? '生成中…' : '生成预览'),
                ),
              ],
            ),
            if (_webError != null) ...[
              const SizedBox(height: 8),
              Text(
                _webError!,
                style: const TextStyle(fontSize: 14, color: AppColors.danger),
              ),
            ],
            if (_webNotice != null && _webNotice!.isNotEmpty) ...[
              const SizedBox(height: 8),
              Text(
                _webNotice!,
                style: const TextStyle(
                  fontSize: 12,
                  color: AppColors.textSecondary,
                ),
              ),
            ],
            if (_drafts.isNotEmpty) ...[
              const SizedBox(height: 16),
              Row(
                children: [
                  Text(
                    '问答草稿（${_drafts.length} 条，最多 12 条）',
                    style: const TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const Spacer(),
                  ElevatedButton.icon(
                    style: _primaryButtonStyle(),
                    onPressed: _importingDrafts ? null : _importDrafts,
                    icon: const Icon(Icons.download_outlined, size: 16),
                    label: Text(_importingDrafts ? '导入中…' : '导入已选草稿'),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              for (var i = 0; i < _drafts.length; i++)
                _DraftCard(
                  entry: _drafts[i],
                  onChanged: () => setState(() {}),
                  onDelete: () => setState(() => _drafts.removeAt(i)),
                ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildFileSection() {
    final preview = _filePreview;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              '文件导入',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 4),
            const Text(
              '支持 txt / md / docx / pdf；单文件 ≤2MB、单次最多 50 条；内容较长时只解析前 12000 字。重复条目默认跳过、可选覆盖。',
              style: TextStyle(fontSize: 12, color: AppColors.textHint),
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                OutlinedButton.icon(
                  onPressed: _pickFile,
                  icon: const Icon(Icons.attach_file, size: 16),
                  label: const Text('选择文件'),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Text(
                    _pickedFile == null
                        ? '未选择文件'
                        : '${_pickedFile!.name}（${(_pickedFile!.size / 1024).toStringAsFixed(1)}KB）',
                    style: const TextStyle(fontSize: 14),
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
                SizedBox(
                  width: 160,
                  child: TextField(
                    controller: _fileCategoryController,
                    decoration: const InputDecoration(labelText: '分类'),
                  ),
                ),
                const SizedBox(width: 12),
                ElevatedButton.icon(
                  style: _primaryButtonStyle(),
                  onPressed: (_pickedFile == null || _fileLoading)
                      ? null
                      : _previewFile,
                  icon: const Icon(Icons.preview_outlined, size: 16),
                  label: Text(_fileLoading ? '解析中…' : '解析预览'),
                ),
              ],
            ),
            if (_fileError != null) ...[
              const SizedBox(height: 8),
              Text(
                _fileError!,
                style: const TextStyle(fontSize: 14, color: AppColors.danger),
              ),
            ],
            if (preview != null) ...[
              const SizedBox(height: 12),
              Text(
                '已解析 ${preview.totalParsed} 条'
                '${preview.truncated ? '（内容较长，仅解析前 12000 字）' : ''}',
                style: const TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.w500,
                ),
              ),
              if (preview.notice.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Text(
                    preview.notice,
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.textSecondary,
                    ),
                  ),
                ),
              const SizedBox(height: 8),
              for (var i = 0; i < _fileEntries.length; i++)
                _FileEntryCard(
                  entry: _fileEntries[i],
                  onChanged: () => setState(() {}),
                  onDelete: () => setState(() => _fileEntries.removeAt(i)),
                ),
              const SizedBox(height: 12),
              Row(
                children: [
                  Text(
                    '将导入 ${_fileEntries.where((e) => e.action != 'skip').length} 条，'
                    '跳过 ${_fileEntries.where((e) => e.action == 'skip').length} 条，'
                    '覆盖 ${_fileEntries.where((e) => e.action == 'overwrite').length} 条',
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.textSecondary,
                    ),
                  ),
                  const Spacer(),
                  ElevatedButton.icon(
                    style: _primaryButtonStyle(),
                    onPressed: _confirmingFile ? null : _confirmFileImport,
                    icon: const Icon(Icons.check, size: 16),
                    label: Text(_confirmingFile ? '导入中…' : '确认导入'),
                  ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// 网页导入草稿卡片：可改问题/答案/分类、可删、可勾选。
class _DraftCard extends StatelessWidget {
  const _DraftCard({
    required this.entry,
    required this.onChanged,
    required this.onDelete,
  });

  final _EditableImportEntry entry;
  final VoidCallback onChanged;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) {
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
          Checkbox(
            value: entry.selected,
            onChanged: (v) {
              entry.selected = v ?? false;
              onChanged();
            },
          ),
          Expanded(
            child: Column(
              children: [
                TextFormField(
                  initialValue: entry.question,
                  decoration: const InputDecoration(labelText: '问题'),
                  maxLength: 300,
                  onChanged: (v) => entry.question = v,
                ),
                const SizedBox(height: 8),
                TextFormField(
                  initialValue: entry.answer,
                  decoration: const InputDecoration(labelText: '答案'),
                  maxLines: 3,
                  maxLength: 3000,
                  onChanged: (v) => entry.answer = v,
                ),
                const SizedBox(height: 8),
                TextFormField(
                  initialValue: entry.category,
                  decoration: const InputDecoration(labelText: '分类'),
                  maxLength: 40,
                  onChanged: (v) => entry.category = v,
                ),
              ],
            ),
          ),
          IconButton(
            icon: const Icon(
              Icons.delete_outline,
              size: 18,
              color: AppColors.danger,
            ),
            onPressed: onDelete,
            tooltip: '删除该草稿',
          ),
        ],
      ),
    );
  }
}

/// 文件导入条目卡片：可改问题/答案/分类、可删、重复处理动作选择。
class _FileEntryCard extends StatelessWidget {
  const _FileEntryCard({
    required this.entry,
    required this.onChanged,
    required this.onDelete,
  });

  final _EditableImportEntry entry;
  final VoidCallback onChanged;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppColors.pageBg,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(
          color: entry.isDuplicate ? AppColors.warning : AppColors.border,
        ),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: Column(
              children: [
                if (entry.isDuplicate)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Row(
                      children: [
                        const StatusChip(
                          kind: StatusKind.pending,
                          label: '疑似重复',
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            '已有条目「${entry.duplicateOfQuestion ?? ''}」',
                            style: const TextStyle(
                              fontSize: 12,
                              color: AppColors.warningText,
                            ),
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                      ],
                    ),
                  ),
                TextFormField(
                  initialValue: entry.question,
                  decoration: const InputDecoration(labelText: '问题'),
                  maxLength: 300,
                  onChanged: (v) => entry.question = v,
                ),
                const SizedBox(height: 8),
                TextFormField(
                  initialValue: entry.answer,
                  decoration: const InputDecoration(labelText: '答案'),
                  maxLines: 3,
                  maxLength: 3000,
                  onChanged: (v) => entry.answer = v,
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: TextFormField(
                        initialValue: entry.category,
                        decoration: const InputDecoration(labelText: '分类'),
                        maxLength: 40,
                        onChanged: (v) => entry.category = v,
                      ),
                    ),
                    const SizedBox(width: 12),
                    SizedBox(
                      width: 150,
                      child: DropdownButtonFormField<String>(
                        key: ValueKey(entry.action),
                        initialValue: entry.action,
                        decoration: const InputDecoration(labelText: '重复处理'),
                        items: const [
                          DropdownMenuItem(value: 'import', child: Text('导入')),
                          DropdownMenuItem(value: 'skip', child: Text('跳过')),
                          DropdownMenuItem(
                            value: 'overwrite',
                            child: Text('覆盖已有'),
                          ),
                        ],
                        onChanged: (v) {
                          if (v != null) {
                            entry.action = v;
                            onChanged();
                          }
                        },
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
          IconButton(
            icon: const Icon(
              Icons.delete_outline,
              size: 18,
              color: AppColors.danger,
            ),
            onPressed: onDelete,
            tooltip: '删除该条目',
          ),
        ],
      ),
    );
  }
}

// ==================== 导入记录 ====================

class _KnowledgeImportRecordsTab extends StatefulWidget {
  const _KnowledgeImportRecordsTab({required this.api});

  final JuzhongApi api;

  @override
  State<_KnowledgeImportRecordsTab> createState() =>
      _KnowledgeImportRecordsTabState();
}

class _KnowledgeImportRecordsTabState
    extends State<_KnowledgeImportRecordsTab> {
  List<KnowledgeImportRecord> _records = [];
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
      final records = await widget.api.listKnowledgeImports();
      if (!mounted) return;
      setState(() {
        _records = records;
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
        _error = '加载导入记录失败：$e';
        _loading = false;
      });
    }
  }

  /// 整批撤销一次导入（仅管理员；被人工改过/已删除的
  /// 条目保留现状并计数）。
  Future<void> _undo(KnowledgeImportRecord r) async {
    final ok = await confirmImport(
      context,
      title: '整批撤销导入',
      body:
          '将撤销「${r.fileName}」这一批：删除本批新增条目、还原被'
          '覆盖条目；导入后被人工改过或已删除的条目保留现状。确认撤销？',
    );
    if (!ok || !mounted) return;
    try {
      final res = await widget.api.undoKnowledgeImport(importId: r.id);
      if (!mounted) return;
      _snack(
        context,
        '已撤销：删除 ${res.removed}，还原 ${res.restored}，'
        '保留已改 ${res.keptEdited}，已不存在 ${res.alreadyGone}',
      );
      await _load();
    } catch (e) {
      if (mounted) _snack(context, '撤销失败：$e');
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            const Text(
              '文件导入记录',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
            ),
            const Spacer(),
            OutlinedButton.icon(
              onPressed: _load,
              icon: const Icon(Icons.refresh, size: 16),
              label: const Text('刷新'),
            ),
          ],
        ),
        const SizedBox(height: 12),
        Expanded(
          child: _loading && _records.isEmpty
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
              : _records.isEmpty
              ? const Card(
                  child: Center(
                    child: Text(
                      '暂无文件导入记录',
                      style: TextStyle(color: AppColors.textHint),
                    ),
                  ),
                )
              : Card(
                  child: ListView.separated(
                    itemCount: _records.length,
                    separatorBuilder: (_, _) =>
                        const Divider(height: 1, indent: 16, endIndent: 16),
                    itemBuilder: (context, i) {
                      final r = _records[i];
                      return ListTile(
                        title: Text(
                          r.fileName,
                          style: const TextStyle(fontWeight: FontWeight.w500),
                        ),
                        subtitle: Text(
                          '共 ${r.totalEntries} 条 · 导入 ${r.imported} · 跳过 ${r.skipped} · 覆盖 ${r.overwritten}'
                          ' · 操作人 ${r.operator.isEmpty ? '—' : r.operator}',
                          style: const TextStyle(
                            fontSize: 12,
                            color: AppColors.textSecondary,
                          ),
                        ),
                        trailing: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(
                              _fmtDateTime(r.createdAt),
                              style: const TextStyle(
                                fontSize: 12,
                                color: AppColors.textHint,
                              ),
                            ),
                            if (r.undoneAt != null)
                              Padding(
                                padding: const EdgeInsets.only(left: 8),
                                child: Text(
                                  '已撤销（删 ${r.undoRemoved} · 还原 '
                                  '${r.undoRestored} · 保留 ${r.undoKept}）',
                                  style: const TextStyle(
                                    fontSize: 12,
                                    color: AppColors.textHint,
                                  ),
                                ),
                              )
                            else if (r.canUndo)
                              Padding(
                                padding: const EdgeInsets.only(left: 8),
                                child: OutlinedButton(
                                  onPressed: () => _undo(r),
                                  child: const Text('整批撤销'),
                                ),
                              )
                            else if (r.legacyNoSnapshot)
                              const Padding(
                                padding: EdgeInsets.only(left: 8),
                                child: Text(
                                  '旧版无快照不可撤销',
                                  style: TextStyle(
                                    fontSize: 12,
                                    color: AppColors.textHint,
                                  ),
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
