/// 团队协作页：同事私聊 + 交接班两个 Tab。
///
/// - 同事私聊：左侧同事清单（未读角标 / 最近一条 / 停用标注），
///   右侧记录 + 输入发送；命中敏感词 needConfirm 时弹确认，
///   确认后以 confirmSensitive=true 重发；停用（或不存在）的
///   同事禁发并明示原因。
/// - 交接班：清单（重要标红、未确认数、只看我未确认、搜索），
///   发布/编辑弹窗（标题 / 正文 / 重要程度 / 有效期天数），
///   确认已阅（自己发布的不显示），删除仅对 mine 显示
///   （本页无 isAdmin 参数，管理员删除入口不在此页；服务端
///   复检报错如实提示）。
///
/// 接口签名已锁定（lib/api/actions.dart 另一路在改，全部返回
/// `Future<Map<String, dynamic>>`），本页只按约定字段解析，
/// 字段缺失时降级为空/0，不伪造数据。轮询 10 秒（与工单同档）。
library;

import 'dart:async';

import 'package:flutter/material.dart';

import '../api/actions.dart';
import '../api/api_client.dart';
import '../api/polling.dart';
import '../theme/app_theme.dart';

String _s(dynamic v) => v?.toString() ?? '';

int _i(dynamic v) => v is num ? v.toInt() : int.tryParse('${v ?? ''}') ?? 0;

bool _b(dynamic v) => v == true;

List<Map<String, dynamic>> _maps(dynamic v) => v is List
    ? v.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList()
    : const [];

/// ISO 时间 → 本地「M月d日 HH:mm」（今天只显示 HH:mm）；
/// 解析不了时原样返回，不编造。
String _fmtTime(dynamic v) {
  final raw = _s(v);
  if (raw.isEmpty) return '';
  final dt = DateTime.tryParse(raw);
  if (dt == null) return raw;
  final l = dt.toLocal();
  final now = DateTime.now();
  String two(int n) => n.toString().padLeft(2, '0');
  final hm = '${two(l.hour)}:${two(l.minute)}';
  if (l.year == now.year && l.month == now.month && l.day == now.day) {
    return hm;
  }
  if (l.year == now.year) return '${l.month}月${l.day}日 $hm';
  return '${l.year}年${l.month}月${l.day}日 $hm';
}

/// 敏感词 hits 字段（可能是 List 或字符串）→ 展示文本。
String _hitsText(dynamic hits) {
  if (hits is List) {
    final parts = hits.map(_s).where((e) => e.isNotEmpty).toList();
    if (parts.isNotEmpty) return parts.join('、');
  }
  final text = _s(hits);
  return text.isEmpty ? '（未返回词表）' : text;
}

class CollabPage extends StatefulWidget {
  const CollabPage({super.key, required this.api, required this.agentName});

  /// 服务端动作封装（由工作台注入）。
  final JuzhongApi api;

  /// 当前客服坐席名（页面副标题展示；mine 等判断以服务端字段为准）。
  final String agentName;

  @override
  State<CollabPage> createState() => _CollabPageState();
}

class _CollabPageState extends State<CollabPage>
    with SingleTickerProviderStateMixin {
  late final TabController _tabController;
  late final PollingTimer _polling;

  // ---- 同事私聊状态 ----
  List<Map<String, dynamic>> _peers = const [];
  int _totalUnread = 0;
  String? _selectedPeer;
  Map<String, dynamic>? _peerInfo;
  List<Map<String, dynamic>> _staffMessages = const [];
  bool _staffTruncated = false;
  bool _threadsLoading = false;
  bool _messagesLoading = false;
  bool _sending = false;
  String? _staffError;
  final _inputController = TextEditingController();

  // ---- 交接班状态 ----
  List<Map<String, dynamic>> _handovers = const [];
  int _handoverTotal = 0;
  int _unackedCount = 0;
  bool _handoverTruncated = false;
  bool _handoverLoading = false;
  String? _handoverError;
  bool _onlyUnacked = false;
  final _searchController = TextEditingController();
  Timer? _searchDebounce;

  @override
  void initState() {
    super.initState();
    _tabController = TabController(length: 2, vsync: this);
    _polling = PollingTimer(onTick: _pollRefresh);
    _loadThreads();
    _loadHandovers();
    _polling.startTenSeconds();
  }

  @override
  void dispose() {
    _polling.dispose();
    _searchDebounce?.cancel();
    _tabController.dispose();
    _inputController.dispose();
    _searchController.dispose();
    super.dispose();
  }

  void _snack(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(message)));
  }

  Future<void> _pollRefresh() async {
    await _loadThreads(silent: true);
    final peer = _selectedPeer;
    if (peer != null) await _loadMessages(peer, silent: true);
    await _loadHandovers(silent: true);
  }

  // ================= 同事私聊 =================

  Future<void> _loadThreads({bool silent = false}) async {
    if (!silent) setState(() => _threadsLoading = true);
    try {
      final r = await widget.api.listStaffThreads();
      if (!mounted) return;
      final peers = _maps(r['peers']);
      setState(() {
        _peers = peers;
        _totalUnread = _i(r['totalUnread']);
        _staffError = null;
      });
      // 首次进入自动选中第一位同事并拉记录。
      if (_selectedPeer == null && peers.isNotEmpty) {
        await _selectPeer(_s(peers.first['name']));
      }
    } on ApiException catch (e) {
      if (!mounted) return;
      if (!silent || _peers.isEmpty) setState(() => _staffError = e.message);
    } catch (e) {
      if (!mounted) return;
      if (!silent || _peers.isEmpty) {
        setState(() => _staffError = '加载同事清单失败：$e');
      }
    } finally {
      if (mounted && !silent) setState(() => _threadsLoading = false);
    }
  }

  Future<void> _selectPeer(String name) async {
    if (name.isEmpty) return;
    setState(() {
      _selectedPeer = name;
      _staffMessages = const [];
      _peerInfo = null;
    });
    await _loadMessages(name);
    // 打开记录即服务端标已读，刷新清单清掉该同事未读角标。
    await _loadThreads(silent: true);
  }

  Future<void> _loadMessages(String peerName, {bool silent = false}) async {
    if (!silent) setState(() => _messagesLoading = true);
    try {
      final r = await widget.api.listStaffMessages(peerName: peerName);
      if (!mounted || _selectedPeer != peerName) return;
      final peer = r['peer'];
      setState(() {
        _peerInfo = peer is Map ? Map<String, dynamic>.from(peer) : null;
        _staffMessages = _maps(r['items']);
        _staffTruncated = _b(r['truncated']);
        _staffError = null;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      if (!silent) _snack(e.message);
    } catch (e) {
      if (!mounted) return;
      if (!silent) _snack('加载私聊记录失败：$e');
    } finally {
      if (mounted && !silent) setState(() => _messagesLoading = false);
    }
  }

  /// 当前选中同事是否可发：以详情 peer 为准，缺失时退回清单行；
  /// exists=false 或 enabled=false 均禁发。
  ({bool canSend, String reason}) get _peerSendState {
    Map<String, dynamic>? info = _peerInfo;
    if (info == null) {
      for (final p in _peers) {
        if (_s(p['name']) == _selectedPeer) {
          info = p;
          break;
        }
      }
    }
    if (info == null) return (canSend: false, reason: '同事信息加载中…');
    if (!_b(info['exists'])) {
      return (canSend: false, reason: '该同事账号不存在，不能发送私聊');
    }
    if (!_b(info['enabled'])) {
      return (canSend: false, reason: '该同事账号已停用，不能发送私聊');
    }
    return (canSend: true, reason: '');
  }

  Future<void> _sendStaff({bool confirmSensitive = false}) async {
    final peer = _selectedPeer;
    final body = _inputController.text.trim();
    if (peer == null || body.isEmpty || _sending) return;
    final sendState = _peerSendState;
    if (!sendState.canSend) {
      _snack(sendState.reason);
      return;
    }
    setState(() => _sending = true);
    try {
      final r = await widget.api.sendStaffMessage(
        recipientName: peer,
        body: body,
        confirmSensitive: confirmSensitive,
      );
      if (!mounted) return;
      if (_b(r['needConfirm'])) {
        final confirmed = await showDialog<bool>(
          context: context,
          builder: (ctx) => AlertDialog(
            title: const Text('检测到敏感词'),
            content: Text('消息命中敏感词：${_hitsText(r['hits'])}。\n仍要发送吗？'),
            actions: [
              TextButton(
                onPressed: () => Navigator.of(ctx).pop(false),
                child: const Text('取消'),
              ),
              ElevatedButton(
                onPressed: () => Navigator.of(ctx).pop(true),
                child: const Text('仍要发送'),
              ),
            ],
          ),
        );
        if (confirmed == true && mounted) {
          setState(() => _sending = false);
          await _sendStaff(confirmSensitive: true);
        }
        return;
      }
      if (r['ok'] == false) {
        _snack(_s(r['message']).isEmpty ? '发送失败' : _s(r['message']));
        return;
      }
      _inputController.clear();
      await _loadMessages(peer, silent: true);
      await _loadThreads(silent: true);
    } on ApiException catch (e) {
      _snack(e.message);
    } catch (e) {
      _snack('发送失败：$e');
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  // ================= 交接班 =================

  Future<void> _loadHandovers({bool silent = false}) async {
    if (!silent) setState(() => _handoverLoading = true);
    try {
      final r = await widget.api.listShiftHandovers(
        search: _searchController.text.trim(),
        onlyUnacked: _onlyUnacked,
      );
      if (!mounted) return;
      setState(() {
        _handovers = _maps(r['items']);
        _handoverTotal = _i(r['total']);
        _unackedCount = _i(r['unackedCount']);
        _handoverTruncated = _b(r['truncated']);
        _handoverError = null;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      if (!silent || _handovers.isEmpty) {
        setState(() => _handoverError = e.message);
      }
    } catch (e) {
      if (!mounted) return;
      if (!silent || _handovers.isEmpty) {
        setState(() => _handoverError = '加载交接班失败：$e');
      }
    } finally {
      if (mounted && !silent) setState(() => _handoverLoading = false);
    }
  }

  void _onSearchChanged(String _) {
    _searchDebounce?.cancel();
    _searchDebounce = Timer(
      const Duration(milliseconds: 400),
      () => _loadHandovers(),
    );
    setState(() {}); // 清空按钮显隐
  }

  Future<void> _openHandoverEditor({Map<String, dynamic>? item}) async {
    final draft = await showDialog<_HandoverDraft>(
      context: context,
      builder: (ctx) => _HandoverEditorDialog(item: item),
    );
    if (draft == null || !mounted) return;
    try {
      final r = await widget.api.saveShiftHandover(
        id: item == null ? null : _i(item['id']),
        title: draft.title,
        body: draft.body,
        priority: draft.priority,
        validDays: draft.validDays,
      );
      if (!mounted) return;
      _snack(
        item == null
            ? '交接班已发布'
            : (_b(r['acksReset']) ? '交接班已保存，同事确认记录已重置' : '交接班已保存'),
      );
      await _loadHandovers(silent: true);
    } on ApiException catch (e) {
      _snack(e.message);
    } catch (e) {
      _snack('保存交接班失败：$e');
    }
  }

  Future<void> _ackHandover(Map<String, dynamic> item) async {
    try {
      final r = await widget.api.ackShiftHandover(id: _i(item['id']));
      if (!mounted) return;
      _snack(_b(r['alreadyAcked']) ? '你已确认过这条交接' : '已确认已阅');
      await _loadHandovers(silent: true);
    } on ApiException catch (e) {
      _snack(e.message);
    } catch (e) {
      _snack('确认失败：$e');
    }
  }

  Future<void> _deleteHandover(Map<String, dynamic> item) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('删除交接班'),
        content: Text('确定删除「${_s(item['title'])}」吗？删除后不可恢复。'),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('取消'),
          ),
          ElevatedButton(
            style: ElevatedButton.styleFrom(
              backgroundColor: AppColors.danger,
              foregroundColor: Colors.white,
            ),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('删除'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    try {
      await widget.api.deleteShiftHandover(id: _i(item['id']));
      if (!mounted) return;
      _snack('交接班已删除');
      await _loadHandovers(silent: true);
    } on ApiException catch (e) {
      // 服务端复检（仅发布者或管理员可删）报错如实提示。
      _snack(e.message);
    } catch (e) {
      _snack('删除失败：$e');
    }
  }

  // ================= 界面 =================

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
                '团队协作',
                style: TextStyle(fontSize: 20, fontWeight: FontWeight.w600),
              ),
              const SizedBox(width: 12),
              Text(
                widget.agentName.isEmpty
                    ? '同事私聊与交接班'
                    : '当前账号：${widget.agentName}',
                style: const TextStyle(fontSize: 12, color: AppColors.textHint),
              ),
              const Spacer(),
              OutlinedButton.icon(
                onPressed: () {
                  _loadThreads();
                  final peer = _selectedPeer;
                  if (peer != null) _loadMessages(peer);
                  _loadHandovers();
                },
                icon: const Icon(Icons.refresh, size: 16),
                label: const Text('刷新'),
              ),
            ],
          ),
          const SizedBox(height: 12),
          TabBar(
            controller: _tabController,
            isScrollable: true,
            tabAlignment: TabAlignment.start,
            tabs: [
              Tab(
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Text('同事私聊'),
                    if (_totalUnread > 0) ...[
                      const SizedBox(width: 6),
                      _Badge(count: _totalUnread),
                    ],
                  ],
                ),
              ),
              Tab(
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Text('交接班'),
                    if (_unackedCount > 0) ...[
                      const SizedBox(width: 6),
                      _Badge(count: _unackedCount),
                    ],
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Expanded(
            child: TabBarView(
              controller: _tabController,
              children: [_buildStaffTab(), _buildHandoverTab()],
            ),
          ),
        ],
      ),
    );
  }

  Widget _errorBar(String message, VoidCallback onRetry) {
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

  // ---- 同事私聊 Tab ----

  Widget _buildStaffTab() {
    if (_staffError != null && _peers.isEmpty) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [_errorBar(_staffError!, () => _loadThreads())],
      );
    }
    return Row(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SizedBox(width: 300, child: _buildPeerList()),
        const SizedBox(width: 16),
        Expanded(child: _buildStaffChat()),
      ],
    );
  }

  Widget _buildPeerList() {
    return Container(
      decoration: BoxDecoration(
        color: AppColors.cardBg,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
            child: Text(
              '同事（${_peers.length}）'
              '${_totalUnread > 0 ? ' · 未读 $_totalUnread 条' : ''}',
              style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
            ),
          ),
          const Divider(height: 1),
          Expanded(
            child: _threadsLoading && _peers.isEmpty
                ? const Center(child: CircularProgressIndicator())
                : _peers.isEmpty
                ? const Center(
                    child: Text(
                      '暂无同事',
                      style: TextStyle(color: AppColors.textHint),
                    ),
                  )
                : ListView.builder(
                    itemCount: _peers.length,
                    itemBuilder: (context, i) {
                      final p = _peers[i];
                      final name = _s(p['name']);
                      final unread = _i(p['unread']);
                      final disabled = !_b(p['exists']) || !_b(p['enabled']);
                      final lastBody = _s(p['lastBody']);
                      return ListTile(
                        selected: name == _selectedPeer,
                        selectedTileColor: AppColors.primaryLightBg,
                        leading: CircleAvatar(
                          radius: 18,
                          backgroundColor: disabled
                              ? AppColors.draftBg
                              : AppColors.primaryLightBg,
                          child: Text(
                            name.isEmpty ? '?' : name.characters.first,
                            style: TextStyle(
                              fontSize: 14,
                              color: disabled
                                  ? AppColors.textHint
                                  : AppColors.primary,
                            ),
                          ),
                        ),
                        title: Row(
                          children: [
                            Flexible(
                              child: Text(
                                name,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  fontSize: 14,
                                  fontWeight: unread > 0
                                      ? FontWeight.w600
                                      : FontWeight.normal,
                                  color: disabled
                                      ? AppColors.textHint
                                      : AppColors.textPrimary,
                                ),
                              ),
                            ),
                            if (_s(p['role']).isNotEmpty) ...[
                              const SizedBox(width: 6),
                              Text(
                                _s(p['role']),
                                style: const TextStyle(
                                  fontSize: 11,
                                  color: AppColors.textHint,
                                ),
                              ),
                            ],
                            if (disabled) ...[
                              const SizedBox(width: 6),
                              StatusChip(
                                kind: StatusKind.draft,
                                label: _b(p['exists']) ? '已停用' : '不存在',
                              ),
                            ],
                          ],
                        ),
                        subtitle: Text(
                          lastBody.isEmpty
                              ? '暂无私聊记录'
                              : '${_b(p['lastMine']) ? '我：' : ''}$lastBody',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                            fontSize: 12,
                            color: AppColors.textSecondary,
                          ),
                        ),
                        trailing: Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          crossAxisAlignment: CrossAxisAlignment.end,
                          children: [
                            Text(
                              _fmtTime(p['lastAt']),
                              style: const TextStyle(
                                fontSize: 11,
                                color: AppColors.textHint,
                              ),
                            ),
                            if (unread > 0) ...[
                              const SizedBox(height: 4),
                              _Badge(count: unread),
                            ],
                          ],
                        ),
                        onTap: () => _selectPeer(name),
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }

  Widget _buildStaffChat() {
    final peer = _selectedPeer;
    if (peer == null) {
      return Container(
        decoration: BoxDecoration(
          color: AppColors.cardBg,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: AppColors.border),
        ),
        child: const Center(
          child: Text(
            '从左侧选择一位同事开始私聊',
            style: TextStyle(color: AppColors.textHint),
          ),
        ),
      );
    }
    final sendState = _peerSendState;
    // reverse 列表：最新消息贴底，轮询刷新不跳动。
    final items = _staffMessages.reversed.toList();
    return Container(
      decoration: BoxDecoration(
        color: AppColors.cardBg,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
            child: Row(
              children: [
                Text(
                  peer,
                  style: const TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                if (_s(_peerInfo?['role']).isNotEmpty) ...[
                  const SizedBox(width: 8),
                  Text(
                    _s(_peerInfo?['role']),
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.textHint,
                    ),
                  ),
                ],
                if (!sendState.canSend) ...[
                  const SizedBox(width: 8),
                  const StatusChip(kind: StatusKind.failed, label: '不可发送'),
                ],
                const Spacer(),
                if (_staffTruncated)
                  const Text(
                    '记录较多，仅显示最近一部分',
                    style: TextStyle(fontSize: 11, color: AppColors.textHint),
                  ),
              ],
            ),
          ),
          const Divider(height: 1),
          Expanded(
            child: _messagesLoading && items.isEmpty
                ? const Center(child: CircularProgressIndicator())
                : items.isEmpty
                ? const Center(
                    child: Text(
                      '暂无私聊记录，发一条打个招呼吧',
                      style: TextStyle(color: AppColors.textHint),
                    ),
                  )
                : ListView.builder(
                    reverse: true,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 16,
                      vertical: 12,
                    ),
                    itemCount: items.length,
                    itemBuilder: (context, i) => _StaffBubble(item: items[i]),
                  ),
          ),
          if (!sendState.canSend)
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
              color: AppColors.warningBg,
              child: Row(
                children: [
                  const Icon(
                    Icons.block_outlined,
                    size: 16,
                    color: AppColors.warningText,
                  ),
                  const SizedBox(width: 8),
                  Text(
                    sendState.reason,
                    style: const TextStyle(
                      fontSize: 13,
                      color: AppColors.warningText,
                    ),
                  ),
                ],
              ),
            ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                Expanded(
                  child: TextField(
                    controller: _inputController,
                    enabled: sendState.canSend && !_sending,
                    maxLines: 4,
                    minLines: 1,
                    decoration: InputDecoration(
                      hintText: sendState.canSend
                          ? '输入私聊消息…'
                          : sendState.reason,
                      filled: true,
                      fillColor: sendState.canSend
                          ? AppColors.cardBg
                          : AppColors.draftBg,
                    ),
                    onSubmitted: (_) => _sendStaff(),
                  ),
                ),
                const SizedBox(width: 8),
                ElevatedButton(
                  onPressed: sendState.canSend && !_sending
                      ? () => _sendStaff()
                      : null,
                  child: Text(_sending ? '发送中…' : '发送'),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  // ---- 交接班 Tab ----

  Widget _buildHandoverTab() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            SizedBox(
              width: 280,
              child: TextField(
                controller: _searchController,
                decoration: InputDecoration(
                  hintText: '搜索交接标题 / 正文 / 发布人',
                  prefixIcon: const Icon(Icons.search, size: 18),
                  suffixIcon: _searchController.text.isEmpty
                      ? null
                      : IconButton(
                          icon: const Icon(Icons.clear, size: 16),
                          tooltip: '清空搜索',
                          onPressed: () {
                            _searchController.clear();
                            _loadHandovers();
                          },
                        ),
                  contentPadding: const EdgeInsets.symmetric(vertical: 8),
                ),
                onChanged: _onSearchChanged,
                onSubmitted: (_) => _loadHandovers(),
              ),
            ),
            const SizedBox(width: 16),
            const Text('只看我未确认', style: TextStyle(fontSize: 13)),
            Switch(
              value: _onlyUnacked,
              onChanged: (v) {
                setState(() => _onlyUnacked = v);
                _loadHandovers();
              },
            ),
            const SizedBox(width: 8),
            Text(
              '共 $_handoverTotal 条'
              '${_unackedCount > 0 ? ' · 我未确认 $_unackedCount 条' : ''}'
              '${_handoverTruncated ? '（较多，仅显示一部分）' : ''}',
              style: const TextStyle(fontSize: 12, color: AppColors.textHint),
            ),
            const Spacer(),
            ElevatedButton.icon(
              onPressed: () => _openHandoverEditor(),
              style: ElevatedButton.styleFrom(minimumSize: const Size(0, 48)),
              icon: const Icon(Icons.add, size: 16),
              label: const Text('发布交接'),
            ),
          ],
        ),
        if (_handoverError != null) ...[
          const SizedBox(height: 12),
          _errorBar(_handoverError!, () => _loadHandovers()),
        ],
        const SizedBox(height: 12),
        Expanded(
          child: _handoverLoading && _handovers.isEmpty
              ? const Center(child: CircularProgressIndicator())
              : _handovers.isEmpty
              ? Center(
                  child: Text(
                    _onlyUnacked || _searchController.text.isNotEmpty
                        ? '没有符合条件的交接班'
                        : '暂无交接班，点右上角发布第一条',
                    style: const TextStyle(color: AppColors.textHint),
                  ),
                )
              : ListView.builder(
                  itemCount: _handovers.length,
                  itemBuilder: (context, i) =>
                      _buildHandoverCard(_handovers[i]),
                ),
        ),
      ],
    );
  }

  Widget _buildHandoverCard(Map<String, dynamic> item) {
    final important = _s(item['priority']) == '重要';
    final mine = _b(item['mine']);
    final ackedByMe = _b(item['ackedByMe']);
    final expired = _b(item['expired']);
    final ackedBy = item['ackedBy'] is List
        ? (item['ackedBy'] as List).map(_s).where((e) => e.isNotEmpty).toList()
        : const <String>[];
    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: AppColors.cardBg,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
          color: important ? AppColors.danger : AppColors.border,
          width: important ? 1.5 : 1,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              if (important) ...[
                const Icon(
                  Icons.priority_high,
                  size: 18,
                  color: AppColors.danger,
                ),
                const SizedBox(width: 4),
              ],
              Expanded(
                child: Text(
                  _s(item['title']),
                  style: TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w600,
                    color: important ? AppColors.danger : AppColors.textPrimary,
                  ),
                ),
              ),
              StatusChip(
                kind: important ? StatusKind.failed : StatusKind.draft,
                label: _s(item['priority']).isEmpty
                    ? '普通'
                    : _s(item['priority']),
              ),
              if (expired) ...[
                const SizedBox(width: 6),
                const StatusChip(kind: StatusKind.draft, label: '已过期'),
              ],
              if (ackedByMe && !mine) ...[
                const SizedBox(width: 6),
                const StatusChip(kind: StatusKind.success, label: '已确认'),
              ],
            ],
          ),
          const SizedBox(height: 6),
          Text(
            '${_s(item['authorName'])} 发布 · ${_fmtTime(item['createdAt'])}'
            '${_s(item['expiresAt']).isEmpty ? '' : ' · 有效期至 ${_fmtTime(item['expiresAt'])}'}',
            style: const TextStyle(fontSize: 12, color: AppColors.textHint),
          ),
          const SizedBox(height: 8),
          SelectableText(
            _s(item['body']),
            style: const TextStyle(fontSize: 14, color: AppColors.textPrimary),
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(
                child: Text(
                  '已确认 ${_i(item['ackCount'])} 人'
                  '${ackedBy.isEmpty ? '' : '：${ackedBy.join('、')}'}',
                  style: const TextStyle(
                    fontSize: 12,
                    color: AppColors.textSecondary,
                  ),
                ),
              ),
              // 自己发布的不显示确认按钮。
              if (!mine && !ackedByMe)
                ElevatedButton.icon(
                  onPressed: () => _ackHandover(item),
                  icon: const Icon(Icons.done, size: 16),
                  label: const Text('确认已阅'),
                ),
              if (mine) ...[
                OutlinedButton.icon(
                  onPressed: () => _openHandoverEditor(item: item),
                  icon: const Icon(Icons.edit_outlined, size: 16),
                  label: const Text('编辑'),
                ),
                const SizedBox(width: 8),
                OutlinedButton.icon(
                  onPressed: () => _deleteHandover(item),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: AppColors.danger,
                  ),
                  icon: const Icon(Icons.delete_outline, size: 16),
                  label: const Text('删除'),
                ),
              ],
            ],
          ),
        ],
      ),
    );
  }
}

/// 未读/未确认角标。
class _Badge extends StatelessWidget {
  const _Badge({required this.count});

  final int count;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 1),
      decoration: const BoxDecoration(
        color: AppColors.danger,
        borderRadius: BorderRadius.all(Radius.circular(999)),
      ),
      child: Text(
        count > 99 ? '99+' : '$count',
        style: const TextStyle(
          fontSize: 11,
          fontWeight: FontWeight.w600,
          color: Colors.white,
        ),
      ),
    );
  }
}

/// 同事私聊单条气泡（mine 靠右，其余靠左）。
class _StaffBubble extends StatelessWidget {
  const _StaffBubble({required this.item});

  final Map<String, dynamic> item;

  @override
  Widget build(BuildContext context) {
    final mine = _b(item['mine']);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        mainAxisAlignment: mine
            ? MainAxisAlignment.end
            : MainAxisAlignment.start,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Flexible(
            child: Column(
              crossAxisAlignment: mine
                  ? CrossAxisAlignment.end
                  : CrossAxisAlignment.start,
              children: [
                Text(
                  '${mine ? '我' : _s(item['senderName'])} · '
                  '${_fmtTime(item['createdAt'])}'
                  '${mine ? (_s(item['readAt']).isEmpty ? ' · 未读' : ' · 已读') : ''}',
                  style: const TextStyle(
                    fontSize: 11,
                    color: AppColors.textHint,
                  ),
                ),
                const SizedBox(height: 2),
                Container(
                  constraints: const BoxConstraints(maxWidth: 480),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 8,
                  ),
                  decoration: BoxDecoration(
                    color: mine ? AppColors.primaryLightBg : AppColors.pageBg,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(
                      color: mine ? const Color(0xFFDBEAFE) : AppColors.border,
                    ),
                  ),
                  child: SelectableText(
                    _s(item['body']),
                    style: const TextStyle(
                      fontSize: 14,
                      color: AppColors.textPrimary,
                    ),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// 交接班发布/编辑弹窗的回填结果。
class _HandoverDraft {
  const _HandoverDraft({
    required this.title,
    required this.body,
    required this.priority,
    required this.validDays,
  });

  final String title;
  final String body;
  final String priority;
  final int validDays;
}

class _HandoverEditorDialog extends StatefulWidget {
  const _HandoverEditorDialog({this.item});

  /// 非空为编辑已有交接（预填标题/正文/重要程度；
  /// 有效期天数服务端未回原值，默认 7 天可改）。
  final Map<String, dynamic>? item;

  @override
  State<_HandoverEditorDialog> createState() => _HandoverEditorDialogState();
}

class _HandoverEditorDialogState extends State<_HandoverEditorDialog> {
  late final TextEditingController _titleController;
  late final TextEditingController _bodyController;
  late final TextEditingController _validDaysController;
  late String _priority;
  String? _error;

  @override
  void initState() {
    super.initState();
    final item = widget.item;
    _titleController = TextEditingController(text: _s(item?['title']));
    _bodyController = TextEditingController(text: _s(item?['body']));
    _validDaysController = TextEditingController(text: '7');
    _priority = _s(item?['priority']) == '重要' ? '重要' : '普通';
  }

  @override
  void dispose() {
    _titleController.dispose();
    _bodyController.dispose();
    _validDaysController.dispose();
    super.dispose();
  }

  void _submit() {
    final title = _titleController.text.trim();
    final body = _bodyController.text.trim();
    final validDays = int.tryParse(_validDaysController.text.trim());
    if (title.isEmpty) {
      setState(() => _error = '请填写标题');
      return;
    }
    if (body.isEmpty) {
      setState(() => _error = '请填写正文');
      return;
    }
    if (validDays == null || validDays < 1 || validDays > 365) {
      setState(() => _error = '有效期天数请填 1–365 的整数');
      return;
    }
    Navigator.of(context).pop(
      _HandoverDraft(
        title: title,
        body: body,
        priority: _priority,
        validDays: validDays,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final editing = widget.item != null;
    return AlertDialog(
      title: Text(editing ? '编辑交接班' : '发布交接班'),
      content: SizedBox(
        width: 520,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            TextField(
              controller: _titleController,
              autofocus: true,
              maxLength: 100,
              decoration: const InputDecoration(labelText: '标题'),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _bodyController,
              maxLines: 6,
              maxLength: 2000,
              decoration: const InputDecoration(
                labelText: '正文',
                hintText: '交接事项、待跟进客户、注意事项…',
              ),
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                const Text('重要程度', style: TextStyle(fontSize: 13)),
                const SizedBox(width: 12),
                DropdownButton<String>(
                  value: _priority,
                  underline: const SizedBox.shrink(),
                  items: const [
                    DropdownMenuItem(value: '普通', child: Text('普通')),
                    DropdownMenuItem(value: '重要', child: Text('重要')),
                  ],
                  onChanged: (v) {
                    if (v != null) setState(() => _priority = v);
                  },
                ),
                const SizedBox(width: 24),
                const Text('有效期（天）', style: TextStyle(fontSize: 13)),
                const SizedBox(width: 12),
                SizedBox(
                  width: 80,
                  child: TextField(
                    controller: _validDaysController,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(
                      isDense: true,
                      hintText: '7',
                    ),
                  ),
                ),
              ],
            ),
            if (editing)
              const Padding(
                padding: EdgeInsets.only(top: 8),
                child: Text(
                  '保存后同事的确认记录可能被重置，需重新确认已阅；'
                  '有效期按保存时刻起按上方天数重新计算（默认 7 天）。',
                  style: TextStyle(fontSize: 12, color: AppColors.textHint),
                ),
              ),
            if (_error != null)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Text(
                  _error!,
                  style: const TextStyle(fontSize: 13, color: AppColors.danger),
                ),
              ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('取消'),
        ),
        ElevatedButton(
          onPressed: _submit,
          style: ElevatedButton.styleFrom(minimumSize: const Size(0, 48)),
          child: Text(editing ? '保存' : '发布'),
        ),
      ],
    );
  }
}
