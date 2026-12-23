/// 工作台：左侧导航（200px 行式）+ 会话列表（默认 347px，
/// 可拖宽 240–420px）+ 聊天区 + 可收起的右侧客户档案栏；
/// 顶部为今日概览条与系统通知。
///
/// 布局参考 SCREENSHOT-RESEARCH.md：合从实机工作台图内 737×640，
/// 左导航约 115px（15.6%）、会话列表约 200px（27.1%）、
/// 聊天区+右侧约 405px（55.3%）；按比例换算到 1280 宽窗口
/// 导航约 200px、列表约 347px、聊天+右侧约 708px。
/// 右侧栏宽度调研里没量出来，不编造，默认 300px 可收起。
/// 只借鉴布局思路，不抄任何竞品文案与图片。
///
/// 数据流：main.dart 持有唯一的 [AuthState] 并下发到本页
///（登录页 / 设置页共用同一实例，见 main.dart）；本页不再自建
/// AuthState（旧的“工作台新建 AuthState + restore() 接入设置页”
/// 会导致 remember=false 登录时令牌只在登录页内存里、设置页恢复
/// 失败）。测试可注入 [api] 与 [initialAccount]。
///
/// 原生能力（[NativeService]，由 main 传入）：每次轮询成功后
/// reportConversations（未读角标 + 新消息通知），轮询失败
/// reportPollFailure（离线探测）；通话由本页持有的 [CallController]
/// 负责（CallOverlay 叠在 body 最上层，来电扫描传最近会话 id）。
library;

import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:window_manager/window_manager.dart';

import '../api/actions.dart';
import '../api/api_client.dart';
import '../config/app_config.dart';
import '../models/models.dart';
import '../native/native_service.dart';
import '../native/update_flow.dart';
import '../state/auth_state.dart';
import '../state/call_state.dart';
import '../state/conversation_state.dart';
import '../theme/app_theme.dart';
import 'call/call.dart';
import 'call/webrtc_engine_impl.dart';
import 'chat/chat_format.dart';
import 'chat/chat_view.dart';
import 'chat/customer_panel.dart';
import 'collab_page.dart';
import 'system_notices.dart';
import 'customers_page.dart';
import 'export_import.dart';
import 'funds_page.dart';
import 'knowledge_page.dart';
import 'management_page.dart';
import 'search/global_search_panel.dart';
import 'settings/settings_page.dart';
import 'settings/settings_widgets.dart';
import 'stats_page.dart';
import 'tickets_page.dart';
import 'visitors_page.dart';
import 'workbench_advanced.dart';

class WorkbenchPage extends StatefulWidget {
  const WorkbenchPage({
    super.key,
    required this.config,
    required this.onLoggedOut,
    this.api,
    this.initialAccount,
    this.auth,
    this.native,
    this.callEngine,
    this.openConversationRequest,
    this.navRequest,
    this.settingsGroupRequest,
  });

  final AppConfig config;
  final VoidCallback onLoggedOut;

  /// 注入的 API（测试用；不传则用 [auth] 的 API）。
  final JuzhongApi? api;

  /// 注入的当前账号（测试用；不传则用 [auth] 的当前账号，
  /// 再没有则调 getSession 恢复）。
  final Account? initialAccount;

  /// main.dart 持有的唯一 AuthState（登录页 / 设置页共用）。
  /// 不传时本页按 config.serverUrl 自建一个（仅测试/兜底）。
  final AuthState? auth;

  /// main.dart 持有的 NativeService（托盘/通知/更新流程）。
  /// 不传时不做原生上报（仅测试）。
  final NativeService? native;

  /// 通话引擎注入（测试用 Stub；不传则用真实 FlutterWebRtcEngine）。
  final WebRtcEngine? callEngine;

  /// main 发来的“打开某会话”请求（点通知/托盘时写 id，本页监听后
  /// 切到会话页并选中该会话；处理完由本页清零）。
  final ValueNotifier<int?>? openConversationRequest;

  /// main 发来的“切导航”请求（托盘菜单“设置/检查更新”时写导航
  /// 下标；处理完由本页清零）。
  final ValueNotifier<int?>? navRequest;

  /// main 发来的“打开设置某分组”请求（托盘“检查更新”时写
  /// SettingsGroup.update；处理完由本页清零）。
  final ValueNotifier<SettingsGroup?>? settingsGroupRequest;

  @override
  State<WorkbenchPage> createState() => _WorkbenchPageState();
}

enum _BootState { loading, ready, notLoggedIn, error }

class _WorkbenchPageState extends State<WorkbenchPage> with WindowListener {
  late final JuzhongApi _api;
  late final AuthState _auth;
  bool _ownsAuth = false;
  ConversationState? _state;
  CallController? _callController;
  Account? _account;
  String _agentName = '';
  _BootState _boot = _BootState.loading;
  String _bootError = '';
  String _presence = 'online';

  int _navIndex = 0;
  bool _profileVisible = true;

  /// 全文检索直达定位：切到工单/知识库页时要选中的条目 id。
  int? _focusTicketId;
  int? _focusKnowledgeId;

  /// 窗口是否在前台（聚焦且未最小化），由 WindowListener 事件跟踪。
  /// 不用 windowManager.isFocused() 轮询判定：实测 openbox 下最小化后
  /// gtk_window_is_active / isMinimized 仍可能报“在前台”，导致新消息
  /// 通知不弹；事件跟踪（focus/blur/minimize/restore）可靠。
  bool _windowForeground = true;

  /// 已弹过的通话错误（去重，避免每次 notify 都弹 SnackBar）。
  String? _lastCallErrorShown;
  final _searchController = TextEditingController();

  /// 托盘“检查更新”发来的设置分组请求（只用一次，用完清掉）。
  SettingsGroup? _settingsInitialGroup;

  /// 更新 toast 轮询：每 5 秒读一次 updateFlow.currentToast。
  Timer? _updateToastTimer;
  UpdateToastData? _shownToast;
  bool _updateToastBusy = false;

  @override
  void initState() {
    super.initState();
    windowManager.addListener(this);
    widget.openConversationRequest?.addListener(_onOpenConversationRequest);
    widget.navRequest?.addListener(_onNavRequest);
    widget.settingsGroupRequest?.addListener(_onSettingsGroupRequest);
    _bootUp();
  }

  void _onOpenConversationRequest() {
    final id = widget.openConversationRequest?.value;
    if (id == null) return;
    widget.openConversationRequest?.value = null;
    if (_boot != _BootState.ready) return;
    setState(() => _navIndex = 0);
    _state?.selectConversation(id);
  }

  void _onNavRequest() {
    final index = widget.navRequest?.value;
    if (index == null) return;
    widget.navRequest?.value = null;
    if (index < 0 || index > 8) return;
    setState(() {
      _navIndex = index;
      if (index != 6) _settingsInitialGroup = null;
    });
  }

  void _onSettingsGroupRequest() {
    final group = widget.settingsGroupRequest?.value;
    if (group == null) return;
    widget.settingsGroupRequest?.value = null;
    setState(() {
      _settingsInitialGroup = group;
      _navIndex = 6;
    });
  }

  Future<void> _bootUp() async {
    // 共享 AuthState（main 下发）；没有时按配置地址自建（测试/兜底）。
    if (widget.auth != null) {
      _auth = widget.auth!;
    } else {
      final serverUrl = widget.config.serverUrl;
      if (serverUrl != null && serverUrl.isNotEmpty) {
        _auth = AuthState.create(baseUrl: serverUrl);
        _ownsAuth = true;
      } else if (widget.api != null) {
        // 测试注入 api：占位地址建 AuthState（设置页不打开时不发请求；
        // 与旧行为一致，见旧版工作台的 settings AuthState）。
        _auth = AuthState.create(baseUrl: 'http://localhost');
        _ownsAuth = true;
      } else {
        setState(() {
          _boot = _BootState.error;
          _bootError = '未配置服务器地址，请先在服务器设置页填写。';
        });
        return;
      }
    }
    if (widget.api != null) {
      _api = widget.api!;
    } else {
      _api = _auth.api;
    }
    Account? account = widget.initialAccount ?? _auth.currentAccount;
    if (account == null) {
      try {
        account = await _api.getSession();
      } on ApiException catch (e) {
        if (!mounted) return;
        setState(() {
          _boot = e.isAuthError ? _BootState.notLoggedIn : _BootState.error;
          _bootError = e.message;
        });
        return;
      }
    }
    if (account == null) {
      if (!mounted) return;
      setState(() => _boot = _BootState.notLoggedIn);
      return;
    }
    if (!mounted) return;
    _account = account;
    final agentName = account.agentName.isEmpty
        ? account.name
        : account.agentName;
    _agentName = agentName;
    final state = ConversationState(
      api: _api,
      myAgentName: agentName,
      isAdmin: account.role == 'admin',
      onAuthError: widget.onLoggedOut,
    );
    // 原生上报接线：轮询成功后报会话（角标/通知/来电扫描），
    // 轮询失败报离线（托盘标离线 + 离线探测）。
    state.onConversationsUpdated = (conversations) {
      unawaited(_reportConversations(conversations));
      _callController?.startIncomingScan(
        conversations.take(20).map((c) => c.id).toList(),
      );
    };
    state.onPollFailed = () {
      unawaited(widget.native?.reportPollFailure());
    };
    _state = state;
    // 通话控制器：真实 WebRTC 引擎（未传注入时默认），来电接听后
    // 切到对应会话；音视频待验证时界面按 mediaNotice 明确标注。
    final callController = CallController(
      api: _api,
      engine: widget.callEngine ?? FlutterWebRtcEngine(),
      myName: agentName,
    );
    callController.onSwitchConversation = (id) {
      if (!mounted) return;
      setState(() => _navIndex = 0);
      state.selectConversation(id);
    };
    // 通话失败（如无音频设备、服务端无通话接口）时 phase 保持 idle、
    // CallOverlay 不显示，error 若无人展示就是“点了没反应”；这里
    // 监听并以 SnackBar 明示（同一错误只弹一次）。
    callController.addListener(_onCallControllerChanged);
    _callController = callController;
    // 更新流程按当前角色算（管理员才能点“立即更新”）。
    widget.native?.setUpdateAdmin(account.role == 'admin');
    setState(() => _boot = _BootState.ready);
    await state.init();
    state.startPolling();
    // 登录后检查一次服务端更新（有新版时出右下角 toast；
    // 未配置时 updateFlow 回到 idle、不弹 toast）。
    unawaited(widget.native?.updateFlow?.check());
    _updateToastTimer = Timer.periodic(
      const Duration(seconds: 5),
      (_) => _refreshUpdateToast(),
    );
    _refreshUpdateToast();
  }

  void _onCallControllerChanged() {
    final controller = _callController;
    if (controller == null || !mounted) return;
    final error = controller.error;
    if (error == null || error.isEmpty) {
      _lastCallErrorShown = null;
      return;
    }
    if (controller.phase != CallPhase.idle) return;
    if (error == _lastCallErrorShown) return;
    _lastCallErrorShown = error;
    _snack(error);
  }

  @override
  void onWindowFocus() => _windowForeground = true;

  @override
  void onWindowBlur() => _windowForeground = false;

  @override
  void onWindowMinimize() => _windowForeground = false;

  @override
  void onWindowRestore() => _windowForeground = true;

  /// 每次轮询成功后向 NativeService 上报会话（未读角标 + 新消息通知）。
  Future<void> _reportConversations(List<Conversation> conversations) async {
    final native = widget.native;
    if (native == null) return;
    await native.reportConversations(
      conversations,
      windowFocused: _windowForeground,
    );
  }

  /// 更新 toast：读 updateFlow.currentToast，有变化时重建浮层。
  void _refreshUpdateToast() {
    final toast = widget.native?.updateFlow?.currentToast;
    if (!mounted) return;
    final shown = _shownToast;
    if (toast == null && shown == null) return;
    if (toast != null &&
        shown != null &&
        toast.title == shown.title &&
        toast.body == shown.body) {
      return;
    }
    setState(() => _shownToast = toast);
  }

  /// 更新 toast 主按钮：按 UpdateToastAction 接线（不按文案猜）。
  Future<void> _onUpdateToastPrimary(UpdateToastData toast) async {
    final flow = widget.native?.updateFlow;
    if (flow == null || _updateToastBusy) return;
    final hasActive =
        _state?.conversations.any((c) => c.status == 'active') ?? false;
    setState(() => _updateToastBusy = true);
    try {
      switch (toast.primaryAction) {
        case UpdateToastAction.startUpdate:
          await flow.startUpdate(hasActiveConversations: hasActive);
        case UpdateToastAction.finishInstall:
          await flow.finishInstall(hasActiveConversations: hasActive);
        case UpdateToastAction.openDownload:
          final opened = await flow.openDownloadFallback();
          if (!opened && mounted) {
            final url = flow.fallbackDownloadUrl;
            _snack(url.isEmpty ? '未提供安装包下载地址，请联系管理员。' : '无法自动打开浏览器，安装包地址：$url');
          }
        case UpdateToastAction.none:
          break;
      }
    } finally {
      if (mounted) setState(() => _updateToastBusy = false);
      _refreshUpdateToast();
    }
  }

  @override
  void dispose() {
    windowManager.removeListener(this);
    _updateToastTimer?.cancel();
    widget.openConversationRequest?.removeListener(_onOpenConversationRequest);
    widget.navRequest?.removeListener(_onNavRequest);
    widget.settingsGroupRequest?.removeListener(_onSettingsGroupRequest);
    _searchController.dispose();
    _callController?.removeListener(_onCallControllerChanged);
    _callController?.dispose();
    _state?.dispose();
    if (_ownsAuth) _auth.dispose();
    super.dispose();
  }

  void _snack(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(message)));
  }

  Future<void> _logout() async {
    // 与 AuthState 同源时走 AuthState.logout（调服务端 logout 并清
    // 本地令牌）；测试注入 api 时保持旧行为只调动作。
    if (identical(_api, _auth.api)) {
      await _auth.logout();
    } else {
      await _api.logout();
    }
    widget.native?.setUpdateAdmin(false);
    widget.onLoggedOut();
  }

  Future<void> _setPresence(String presence) async {
    setState(() => _presence = presence);
    try {
      await _api.setMyPresence(presence: presence);
    } on ApiException catch (e) {
      _snack(e.message);
    }
  }

  Future<void> _showNotifications() async {
    final state = _state;
    if (state == null) return;
    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('系统通知'),
        content: SizedBox(
          width: 480,
          height: 360,
          child: state.notifications.isEmpty
              ? const Center(
                  child: Text(
                    '暂无未读通知',
                    style: TextStyle(color: AppColors.textHint),
                  ),
                )
              : ListView.builder(
                  itemCount: state.notifications.length,
                  itemBuilder: (context, i) {
                    final n = state.notifications[i];
                    return ListTile(
                      leading: Icon(
                        n.type == 'takeover'
                            ? Icons.swap_horiz
                            : Icons.notifications_outlined,
                        color: AppColors.warningText,
                      ),
                      title: Text(n.title),
                      subtitle: Text(n.body),
                      trailing: Text(
                        n.createdAt == null ? '' : formatDayLabel(n.createdAt!),
                        style: const TextStyle(
                          fontSize: 11,
                          color: AppColors.textHint,
                        ),
                      ),
                    );
                  },
                ),
        ),
        actions: [
          TextButton(
            onPressed: () {
              Navigator.of(ctx).pop();
              showSystemNoticesDialog(
                context,
                api: _api,
                isAdmin: _auth.isAdmin,
              );
            },
            child: const Text('系统通知与回执'),
          ),
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('关闭'),
          ),
          if (state.notifications.isNotEmpty)
            ElevatedButton(
              onPressed: () async {
                try {
                  await state.markAllNotificationsRead();
                } on ApiException catch (e) {
                  _snack(e.message);
                }
                if (ctx.mounted) Navigator.of(ctx).pop();
              },
              child: const Text('全部标为已读'),
            ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    switch (_boot) {
      case _BootState.loading:
        return const Scaffold(body: Center(child: CircularProgressIndicator()));
      case _BootState.notLoggedIn:
        return Scaffold(
          body: _BootMessage(
            title: '未登录',
            message: '当前会话已失效或未登录，请重新登录。',
            buttonLabel: '返回登录',
            onPressed: widget.onLoggedOut,
          ),
        );
      case _BootState.error:
        return Scaffold(
          body: _BootMessage(
            title: '工作台无法启动',
            message: _bootError,
            buttonLabel: '返回登录',
            onPressed: widget.onLoggedOut,
          ),
        );
      case _BootState.ready:
        break;
    }
    final state = _state!;
    final callController = _callController;
    return Scaffold(
      body: Stack(
        children: [
          Listener(
            // 真实操作上报活跃（60 秒节流在状态层做），列表轮询不算操作。
            onPointerDown: (_) => state.markActivityThrottled(),
            child: Row(
              children: [
                // 导航角标（未读/在线数）随 ConversationState 通知重建：
                // _NavRail 本身是 StatelessWidget，包进 ListenableBuilder
                // 才能在轮询更新未读数时刷新角标。
                ListenableBuilder(
                  listenable: state,
                  builder: (context, _) => _NavRail(
                    navIndex: _navIndex,
                    unreadTotal: state.unreadTotal,
                    visitorOnlineCount: state.visitorOnlineCount,
                    visitorCountFresh: state.visitorCountFresh,
                    account: _account,
                    presence: _presence,
                    onNav: (i) => setState(() {
                      _navIndex = i;
                      if (i != 6) _settingsInitialGroup = null;
                    }),
                    onPresence: _setPresence,
                    onLogout: _logout,
                  ),
                ),
                Expanded(child: _buildPage(state)),
              ],
            ),
          ),
          // 通话浮层：工作台 body 的 Stack 最上层（来电/呼叫/通话中/结束）。
          if (callController != null) CallOverlay(controller: callController),
          // 服务端更新 toast：右下角弹出（只针对服务端部署包，G6）。
          if (_shownToast != null)
            _UpdateToastCard(
              toast: _shownToast!,
              busy: _updateToastBusy,
              onPrimary: () => _onUpdateToastPrimary(_shownToast!),
              onSnooze: () {
                widget.native?.updateFlow?.dismiss();
                _refreshUpdateToast();
              },
              onClose: () {
                widget.native?.updateFlow?.dismiss();
                _refreshUpdateToast();
              },
            ),
        ],
      ),
    );
  }

  /// 全文检索点击直达：有会话开会话；工单切工单页并定位选中；
  /// 知识库切知识库页并定位高亮。
  void _openSearchHit(SearchHit hit, ConversationState state) {
    final target = hit.target;
    switch (target.kind) {
      case 'conversation':
        setState(() => _navIndex = 0);
        state.markActivityThrottled();
        state.selectConversation(target.id);
      case 'ticket':
        setState(() {
          _focusTicketId = target.id;
          _navIndex = 2;
        });
      case 'knowledge':
        setState(() {
          _focusKnowledgeId = target.id;
          _navIndex = 3;
        });
    }
  }

  /// 按左侧导航切页：0 会话 / 1 实时访客 / 2 工单 / 3 知识库 /
  /// 4 统计 / 5 资金 / 6 设置 / 7 客户 / 8 协作 / 9 管理（后几者为同事的
  /// 页面，本页只注入
  /// JuzhongApi 与当前客服信息；设置页用 main 下发的共享 AuthState）。
  Widget _buildPage(ConversationState state) {
    switch (_navIndex) {
      case 1:
        return VisitorsPage(api: _api, state: state);
      case 2:
        return TicketsPage(
          api: _api,
          agentName: _agentName,
          isAdmin: state.isAdmin,
          focusTicketId: _focusTicketId,
          onOpenConversation: (id) {
            setState(() => _navIndex = 0);
            state.selectConversation(id);
          },
        );
      case 3:
        return KnowledgePage(
          api: _api,
          isAdmin: state.isAdmin,
          focusKnowledgeId: _focusKnowledgeId,
        );
      case 4:
        return StatsPage(api: _api, isAdmin: state.isAdmin);
      case 5:
        return FundsPage(
          api: _api,
          isAdmin: state.isAdmin,
          myAgentName: _agentName,
          onOpenSettings: () => setState(() => _navIndex = 6),
        );
      case 7:
        return CustomersPage(
          api: _api,
          isAdmin: state.isAdmin,
          agentName: _agentName,
          onOpenConversation: (id) {
            setState(() => _navIndex = 0);
            state.selectConversation(id);
          },
        );
      case 8:
        return CollabPage(api: _api, agentName: _agentName);
      case 9:
        return ManagementPage(
          api: _api,
          isAdmin: state.isAdmin,
          agentName: _agentName,
        );
      case 6:
        return SettingsPage(
          auth: _auth,
          config: widget.config,
          onNeedLogin: widget.onLoggedOut,
          initialGroup: _settingsInitialGroup,
          onHotkeyChanged: (config) async {
            await widget.native?.updateHotkey(config);
          },
          onHotkeyDisabled: () async {
            await widget.native?.unregisterHotkey();
          },
          readAutostartEnabled: () async =>
              widget.native?.isAutostartEnabled() ?? false,
          onAutostartChanged: (enabled) async {
            final native = widget.native;
            if (native == null) return;
            if (enabled) {
              await native.enableAutostart();
            } else {
              await native.disableAutostart();
            }
          },
          hotkeyAvailable: widget.native?.hotkeyService.isAvailable ?? true,
        );
      default:
        return _WorkbenchBody(
          state: state,
          api: _api,
          searchController: _searchController,
          profileVisible: _profileVisible,
          onToggleProfile: () =>
              setState(() => _profileVisible = !_profileVisible),
          onShowNotifications: _showNotifications,
          callController: _callController,
          onOpenSearchHit: (hit) => _openSearchHit(hit, state),
        );
    }
  }
}

/// 服务端更新 toast（右下角弹出，按 UpdateToastData 渲染；
/// 只针对服务端部署包，不是桌面客户端本身，G6）。
class _UpdateToastCard extends StatelessWidget {
  const _UpdateToastCard({
    required this.toast,
    required this.busy,
    required this.onPrimary,
    required this.onSnooze,
    required this.onClose,
  });

  final UpdateToastData toast;
  final bool busy;
  final VoidCallback onPrimary;
  final VoidCallback onSnooze;
  final VoidCallback onClose;

  @override
  Widget build(BuildContext context) {
    return Positioned(
      right: 16,
      bottom: 16,
      child: Material(
        elevation: 8,
        borderRadius: BorderRadius.circular(12),
        child: Container(
          width: 360,
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: AppColors.cardBg,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: AppColors.border),
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  const Icon(
                    Icons.system_update_outlined,
                    size: 18,
                    color: AppColors.primary,
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      toast.title,
                      style: const TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                  if (toast.isForced)
                    const StatusChip(kind: StatusKind.failed, label: '强制更新'),
                  InkWell(
                    onTap: onClose,
                    child: const Icon(
                      Icons.close,
                      size: 18,
                      color: AppColors.textHint,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Text(
                toast.body,
                style: const TextStyle(
                  fontSize: 13,
                  color: AppColors.textSecondary,
                ),
              ),
              const SizedBox(height: 12),
              Row(
                mainAxisAlignment: MainAxisAlignment.end,
                children: [
                  if (toast.showSnooze)
                    TextButton(
                      onPressed: busy ? null : onSnooze,
                      child: const Text('稍后提醒'),
                    ),
                  if (toast.primaryLabel.isNotEmpty) ...[
                    const SizedBox(width: 8),
                    ElevatedButton(
                      onPressed: busy ? null : onPrimary,
                      child: Text(busy ? '处理中…' : toast.primaryLabel),
                    ),
                  ],
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _BootMessage extends StatelessWidget {
  const _BootMessage({
    required this.title,
    required this.message,
    required this.buttonLabel,
    required this.onPressed,
  });

  final String title;
  final String message;
  final String buttonLabel;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Image.asset('assets/images/mascot-main.png', width: 96, height: 96),
          const SizedBox(height: 16),
          Text(
            title,
            style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
          ),
          const SizedBox(height: 8),
          Text(
            message,
            style: const TextStyle(
              fontSize: 14,
              color: AppColors.textSecondary,
            ),
          ),
          const SizedBox(height: 16),
          ElevatedButton(onPressed: onPressed, child: Text(buttonLabel)),
        ],
      ),
    );
  }
}

/// 左侧导航（藏青，200px 行式：图标 + 文字 + 角标）：
/// 会话（未读角标）/ 实时访客（在线数角标，仅 60 秒内新鲜时显示）
/// / 工单 / 知识库 / 统计 / 资金 / 设置；底部在线状态与退出。
class _NavRail extends StatelessWidget {
  const _NavRail({
    required this.navIndex,
    required this.unreadTotal,
    required this.visitorOnlineCount,
    required this.visitorCountFresh,
    required this.account,
    required this.presence,
    required this.onNav,
    required this.onPresence,
    required this.onLogout,
  });

  final int navIndex;
  final int unreadTotal;
  final int visitorOnlineCount;
  final bool visitorCountFresh;
  final Account? account;
  final String presence;
  final ValueChanged<int> onNav;
  final ValueChanged<String> onPresence;
  final VoidCallback onLogout;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 200,
      color: AppColors.navy,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Padding(
            padding: EdgeInsets.fromLTRB(16, 20, 16, 16),
            child: Text(
              '聚众客服',
              style: TextStyle(
                fontSize: 17,
                fontWeight: FontWeight.w600,
                color: Colors.white,
              ),
            ),
          ),
          _NavItem(
            icon: Icons.chat_bubble_outline,
            label: '会话',
            badge: unreadTotal,
            selected: navIndex == 0,
            onTap: () => onNav(0),
          ),
          _NavItem(
            icon: Icons.visibility_outlined,
            label: '实时访客',
            badge: visitorCountFresh ? visitorOnlineCount : 0,
            badgeColor: AppColors.success,
            selected: navIndex == 1,
            onTap: () => onNav(1),
          ),
          _NavItem(
            icon: Icons.confirmation_number_outlined,
            label: '工单',
            selected: navIndex == 2,
            onTap: () => onNav(2),
          ),
          _NavItem(
            icon: Icons.menu_book_outlined,
            label: '知识库',
            selected: navIndex == 3,
            onTap: () => onNav(3),
          ),
          _NavItem(
            icon: Icons.bar_chart_outlined,
            label: '统计',
            selected: navIndex == 4,
            onTap: () => onNav(4),
          ),
          _NavItem(
            icon: Icons.account_balance_wallet_outlined,
            label: '资金',
            selected: navIndex == 5,
            onTap: () => onNav(5),
          ),
          _NavItem(
            icon: Icons.people_outline,
            label: '客户',
            selected: navIndex == 7,
            onTap: () => onNav(7),
          ),
          _NavItem(
            icon: Icons.groups_outlined,
            label: '协作',
            selected: navIndex == 8,
            onTap: () => onNav(8),
          ),
          _NavItem(
            icon: Icons.admin_panel_settings_outlined,
            label: '管理',
            selected: navIndex == 9,
            onTap: () => onNav(9),
          ),
          _NavItem(
            icon: Icons.settings_outlined,
            label: '设置',
            selected: navIndex == 6,
            onTap: () => onNav(6),
          ),
          const Spacer(),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12),
            child: DropdownButton<String>(
              value: presence,
              isExpanded: true,
              dropdownColor: AppColors.navy,
              underline: const SizedBox.shrink(),
              iconEnabledColor: Colors.white70,
              style: const TextStyle(fontSize: 13, color: Colors.white),
              items: const [
                DropdownMenuItem(value: 'online', child: Text('在线')),
                DropdownMenuItem(value: 'busy', child: Text('忙碌')),
                DropdownMenuItem(value: 'offline', child: Text('离线')),
              ],
              onChanged: (v) {
                if (v != null) onPresence(v);
              },
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
            child: Text(
              account == null
                  ? ''
                  : (account!.agentName.isEmpty
                        ? account!.name
                        : account!.agentName),
              style: const TextStyle(fontSize: 12, color: Colors.white70),
              overflow: TextOverflow.ellipsis,
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
            child: OutlinedButton.icon(
              onPressed: onLogout,
              icon: const Icon(Icons.logout, size: 16),
              label: const Text('退出', style: TextStyle(fontSize: 12)),
              style: OutlinedButton.styleFrom(
                foregroundColor: Colors.white,
                side: const BorderSide(color: Colors.white24),
                padding: const EdgeInsets.symmetric(vertical: 4),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _NavItem extends StatelessWidget {
  const _NavItem({
    required this.icon,
    required this.label,
    this.badge = 0,
    this.badgeColor = AppColors.danger,
    required this.selected,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final int badge;
  final Color badgeColor;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      child: Container(
        height: 44,
        padding: const EdgeInsets.symmetric(horizontal: 16),
        decoration: BoxDecoration(
          color: selected ? Colors.white.withValues(alpha: 0.1) : null,
          border: Border(
            left: BorderSide(
              color: selected ? AppColors.primary : Colors.transparent,
              width: 3,
            ),
          ),
        ),
        child: Row(
          children: [
            Icon(
              icon,
              size: 20,
              color: selected ? Colors.white : Colors.white70,
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Text(
                label,
                style: TextStyle(
                  fontSize: 14,
                  color: selected ? Colors.white : Colors.white70,
                ),
              ),
            ),
            if (badge > 0)
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 1),
                decoration: BoxDecoration(
                  color: badgeColor,
                  borderRadius: const BorderRadius.all(Radius.circular(999)),
                ),
                child: Text(
                  badge > 99 ? '99+' : '$badge',
                  style: const TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w600,
                    color: Colors.white,
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// 工作台主体：顶部概览条 + 会话列表 + 聊天区 + 客户档案栏。
/// 会话列表默认 347px（SCREENSHOT-RESEARCH.md 比例换算），
/// 右缘拖拽手柄可调 240–420px。
class _WorkbenchBody extends StatefulWidget {
  const _WorkbenchBody({
    required this.state,
    required this.api,
    required this.searchController,
    required this.profileVisible,
    required this.onToggleProfile,
    required this.onShowNotifications,
    this.callController,
    required this.onOpenSearchHit,
  });

  final ConversationState state;
  final JuzhongApi api;
  final TextEditingController searchController;
  final bool profileVisible;
  final VoidCallback onToggleProfile;
  final VoidCallback onShowNotifications;
  final CallController? callController;
  final ValueChanged<SearchHit> onOpenSearchHit;

  @override
  State<_WorkbenchBody> createState() => _WorkbenchBodyState();
}

class _WorkbenchBodyState extends State<_WorkbenchBody> {
  double _listWidth = 347;

  ConversationState get state => widget.state;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: state,
      builder: (context, _) {
        final stats = state.stats;
        return Column(
          children: [
            // 顶部今日概览条：stats 全部范围真实数据。
            Container(
              height: 48,
              padding: const EdgeInsets.symmetric(horizontal: 16),
              decoration: const BoxDecoration(
                color: AppColors.cardBg,
                border: Border(bottom: BorderSide(color: AppColors.border)),
              ),
              child: Row(
                children: [
                  _OverviewItem(label: '今日对话', value: stats?.todayCount),
                  const SizedBox(width: 24),
                  _OverviewItem(label: '等待中', value: stats?.waiting),
                  const SizedBox(width: 24),
                  _OverviewItem(label: '待处理工单', value: stats?.ticketOpen),
                  const SizedBox(width: 24),
                  _OverviewItem(label: '进行中', value: stats?.active),
                  const Spacer(),
                  Text(
                    stats == null ? '统计加载中…' : '数据范围：全部',
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.textHint,
                    ),
                  ),
                  const SizedBox(width: 12),
                  Stack(
                    clipBehavior: Clip.none,
                    children: [
                      IconButton(
                        icon: const Icon(
                          Icons.notifications_outlined,
                          size: 20,
                        ),
                        tooltip: '系统通知',
                        onPressed: widget.onShowNotifications,
                      ),
                      if (state.unreadNotificationCount > 0)
                        Positioned(
                          right: 2,
                          top: 2,
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 5,
                              vertical: 1,
                            ),
                            decoration: const BoxDecoration(
                              color: AppColors.danger,
                              borderRadius: BorderRadius.all(
                                Radius.circular(999),
                              ),
                            ),
                            child: Text(
                              state.unreadNotificationCount > 99
                                  ? '99+'
                                  : '${state.unreadNotificationCount}',
                              style: const TextStyle(
                                fontSize: 10,
                                fontWeight: FontWeight.w600,
                                color: Colors.white,
                              ),
                            ),
                          ),
                        ),
                    ],
                  ),
                ],
              ),
            ),
            Expanded(
              child: Row(
                children: [
                  _ConversationListColumn(
                    state: state,
                    api: widget.api,
                    searchController: widget.searchController,
                    width: _listWidth,
                    onOpenSearchHit: widget.onOpenSearchHit,
                  ),
                  // 拖拽手柄：左右拖动调整会话列表宽度（240–420px）。
                  MouseRegion(
                    cursor: SystemMouseCursors.resizeColumn,
                    child: GestureDetector(
                      onHorizontalDragUpdate: (details) {
                        setState(() {
                          _listWidth = (_listWidth + details.delta.dx).clamp(
                            240.0,
                            420.0,
                          );
                        });
                      },
                      child: Container(
                        width: 6,
                        color: Colors.transparent,
                        child: Center(
                          child: Container(
                            width: 2,
                            height: 32,
                            decoration: BoxDecoration(
                              color: AppColors.border,
                              borderRadius: BorderRadius.circular(1),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                  Expanded(
                    child: ChatView(
                      state: state,
                      profileVisible: widget.profileVisible,
                      onToggleProfile: widget.onToggleProfile,
                      callController: widget.callController,
                    ),
                  ),
                  if (widget.profileVisible &&
                      state.selectedConversation != null)
                    CustomerPanel(
                      state: state,
                      onClose: widget.onToggleProfile,
                    ),
                ],
              ),
            ),
          ],
        );
      },
    );
  }
}

class _OverviewItem extends StatelessWidget {
  const _OverviewItem({required this.label, required this.value});

  final String label;
  final int? value;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Text(
          label,
          style: const TextStyle(fontSize: 13, color: AppColors.textSecondary),
        ),
        const SizedBox(width: 6),
        Text(
          value == null ? '—' : '$value',
          style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
        ),
      ],
    );
  }
}

/// 会话列表栏：搜索（本地过滤 + 全文检索面板）+ 5 个桶 +
/// 渠道/标签/星标/告警筛选 + 演示开关 + 列表。
class _ConversationListColumn extends StatefulWidget {
  const _ConversationListColumn({
    required this.state,
    required this.api,
    required this.searchController,
    required this.width,
    required this.onOpenSearchHit,
  });

  final ConversationState state;
  final JuzhongApi api;
  final TextEditingController searchController;
  final double width;
  final ValueChanged<SearchHit> onOpenSearchHit;

  @override
  State<_ConversationListColumn> createState() =>
      _ConversationListColumnState();
}

class _ConversationListColumnState extends State<_ConversationListColumn> {
  late final GlobalSearchController _globalSearch;

  /// 批量操作（v2.2.0）：多选模式与已选会话 id（上限 50，服务端同限）。
  bool _batchMode = false;
  final Set<int> _batchSelected = {};
  bool _batchBusy = false;

  void _exitBatch() => setState(() {
    _batchMode = false;
    _batchSelected.clear();
  });

  Future<void> _runBatch(String action, {String tags = ''}) async {
    final ids = _batchSelected.toList();
    if (ids.isEmpty || _batchBusy) return;
    setState(() => _batchBusy = true);
    try {
      final r = await widget.api.batchUpdateConversations(
        ids: ids,
        action: action,
        tags: tags,
      );
      final ok = (r['succeeded'] as List?)?.length ?? 0;
      final failed = (r['failed'] as List?) ?? const [];
      if (!mounted) return;
      final failText = failed
          .whereType<Map>()
          .map((f) => '#${f['id']} ${f['reason']}')
          .join('；');
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            '批量${action == 'close' ? '关闭' : '打标签'}：成功 $ok 条'
            '${failed.isEmpty ? '' : '，失败 ${failed.length} 条（$failText）'}',
          ),
          duration: const Duration(seconds: 5),
        ),
      );
      _exitBatch();
      await state.refreshList();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text('批量操作失败：$e')));
    } finally {
      if (mounted) setState(() => _batchBusy = false);
    }
  }

  Future<void> _confirmBatchClose() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('批量关闭会话'),
        content: Text(
          '确定关闭已选的 ${_batchSelected.length} 条会话？'
          '普通客服只能关闭自己接待的会话，无权操作的会逐条报失败。',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('取消'),
          ),
          ElevatedButton(
            style: ElevatedButton.styleFrom(backgroundColor: AppColors.danger),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('确认关闭'),
          ),
        ],
      ),
    );
    if (ok == true) await _runBatch('close');
  }

  Future<void> _batchTags() async {
    final controller = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('批量打标签'),
        content: TextField(
          controller: controller,
          decoration: const InputDecoration(
            labelText: '标签（多个用逗号分隔，追加合并）',
            hintText: '例如：重点客户，已报价',
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('取消'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('添加'),
          ),
        ],
      ),
    );
    if (ok == true && controller.text.trim().isNotEmpty) {
      await _runBatch('addTags', tags: controller.text.trim());
    }
  }

  ConversationState get state => widget.state;
  TextEditingController get searchController => widget.searchController;

  @override
  void initState() {
    super.initState();
    _globalSearch = GlobalSearchController(api: widget.api);
    searchController.addListener(_onSearchTextChanged);
    if (searchController.text.isNotEmpty) _onSearchTextChanged();
  }

  void _onSearchTextChanged() {
    _globalSearch.onKeywordChanged(searchController.text);
    // 清空按钮显隐随文本变化。
    if (mounted) setState(() {});
  }

  @override
  void dispose() {
    searchController.removeListener(_onSearchTextChanged);
    _globalSearch.dispose();
    super.dispose();
  }

  void _clearSearch() {
    searchController.clear();
    state.setKeyword('');
  }

  /// 搜索框键盘导航：↑/↓ 移全文检索选中、Enter 打开选中、
  /// Esc 清空。无选中结果时放行默认行为（光标移动/输入法）。
  KeyEventResult _onSearchKey(FocusNode node, KeyEvent event) {
    if (event is! KeyDownEvent && event is! KeyRepeatEvent) {
      return KeyEventResult.ignored;
    }
    switch (event.logicalKey) {
      case LogicalKeyboardKey.arrowDown:
        return _globalSearch.moveSelection(1)
            ? KeyEventResult.handled
            : KeyEventResult.ignored;
      case LogicalKeyboardKey.arrowUp:
        return _globalSearch.moveSelection(-1)
            ? KeyEventResult.handled
            : KeyEventResult.ignored;
      case LogicalKeyboardKey.enter:
      case LogicalKeyboardKey.numpadEnter:
        final hit = _globalSearch.selectedHit;
        if (hit == null) return KeyEventResult.ignored;
        widget.onOpenSearchHit(hit);
        return KeyEventResult.handled;
      case LogicalKeyboardKey.escape:
        if (searchController.text.isEmpty) return KeyEventResult.ignored;
        _clearSearch();
        return KeyEventResult.handled;
      default:
        return KeyEventResult.ignored;
    }
  }

  @override
  Widget build(BuildContext context) {
    final list = state.filteredConversations;
    final tags = state.allTags;
    return Container(
      width: widget.width,
      decoration: const BoxDecoration(
        color: AppColors.cardBg,
        border: Border(right: BorderSide(color: AppColors.border)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 12, 12, 8),
            child: Focus(
              onKeyEvent: _onSearchKey,
              child: TextField(
                controller: searchController,
                decoration: InputDecoration(
                  hintText: '搜索会话 / 工单 / 知识库（全文检索）',
                  prefixIcon: const Icon(Icons.search, size: 18),
                  suffixIcon: searchController.text.isEmpty
                      ? null
                      : IconButton(
                          icon: const Icon(Icons.clear, size: 16),
                          tooltip: '清空搜索',
                          onPressed: _clearSearch,
                        ),
                  contentPadding: const EdgeInsets.symmetric(vertical: 8),
                ),
                onChanged: state.setKeyword,
              ),
            ),
          ),
          // 全文检索结果面板（旧服务器自动降级提示，本地过滤不受影响）。
          GlobalSearchPanel(
            controller: _globalSearch,
            onOpenHit: widget.onOpenSearchHit,
          ),
          // 5 个桶。
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12),
            child: Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                for (final b in ConversationBucket.values)
                  ChoiceChip(
                    label: Text(b.label),
                    selected: state.bucket == b,
                    onSelected: (_) => state.setBucket(b),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 8),
          // 星标 / 告警分组条件（分类收件箱，RESEARCH.md 建议 2）。
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12),
            child: Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                FilterChip(
                  label: const Text('已星标'),
                  selected: state.onlyStarred,
                  onSelected: state.setOnlyStarred,
                  visualDensity: VisualDensity.compact,
                ),
                FilterChip(
                  label: const Text('仅看告警'),
                  selected: state.onlyAlerts,
                  onSelected: state.setOnlyAlerts,
                  visualDensity: VisualDensity.compact,
                ),
                FilterChip(
                  label: const Text('待回复'),
                  selected: state.awaitingOnly,
                  onSelected: state.setAwaitingOnly,
                  visualDensity: VisualDensity.compact,
                ),
                FilterChip(
                  label: const Text('我关注'),
                  selected: state.followedOnly,
                  onSelected: state.setFollowedOnly,
                  visualDensity: VisualDensity.compact,
                ),
                FilterChip(
                  label: const Text('等待最久'),
                  selected: state.sortWaitingLongest,
                  onSelected: state.setSortWaitingLongest,
                  visualDensity: VisualDensity.compact,
                ),
                ActionChip(
                  avatar: const Icon(Icons.bookmark_outline, size: 14),
                  label: const Text('保存视图'),
                  visualDensity: VisualDensity.compact,
                  onPressed: () => showSavedViewsDialog(
                    context,
                    state: state,
                    onApplied: (view) {
                      searchController.text = view.search;
                    },
                  ),
                ),
                if (state.isAdmin)
                  ActionChip(
                    avatar: const Icon(Icons.download_outlined, size: 14),
                    label: const Text('导出对话 CSV'),
                    visualDensity: VisualDensity.compact,
                    onPressed: () => runCsvExport(
                      context,
                      () => state.api.exportConversationsCsv(
                        keyword: searchController.text.trim(),
                      ),
                      fallbackName: 'conversations.csv',
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 8),
          // 渠道 / 标签筛选 + 演示开关。
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12),
            child: Row(
              children: [
                Expanded(
                  child: DropdownButton<String>(
                    value: state.channelFilter,
                    isExpanded: true,
                    underline: const SizedBox.shrink(),
                    style: const TextStyle(
                      fontSize: 13,
                      color: AppColors.textPrimary,
                    ),
                    items: [
                      const DropdownMenuItem(value: '', child: Text('全部渠道')),
                      for (final c in ConversationState.channels)
                        DropdownMenuItem(value: c, child: Text(c)),
                      // 保存视图渠道（微信）不在本地渠道清单时补一项，
                      // 避免下拉值无对应项报错。
                      if (state.channelFilter.isNotEmpty &&
                          !ConversationState.channels.contains(
                            state.channelFilter,
                          ))
                        DropdownMenuItem(
                          value: state.channelFilter,
                          child: Text(state.channelFilter),
                        ),
                    ],
                    onChanged: (v) => state.setChannelFilter(v ?? ''),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: DropdownButton<String>(
                    value: state.tagFilter,
                    isExpanded: true,
                    underline: const SizedBox.shrink(),
                    style: const TextStyle(
                      fontSize: 13,
                      color: AppColors.textPrimary,
                    ),
                    items: [
                      const DropdownMenuItem(value: '', child: Text('全部标签')),
                      for (final t in tags)
                        DropdownMenuItem(value: t, child: Text(t)),
                      if (state.tagFilter.isNotEmpty &&
                          !tags.contains(state.tagFilter))
                        DropdownMenuItem(
                          value: state.tagFilter,
                          child: Text(state.tagFilter),
                        ),
                    ],
                    onChanged: (v) {
                      if (v != null) state.setTagFilter(v);
                    },
                  ),
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12),
            child: Row(
              children: [
                const Text(
                  '显示演示对话',
                  style: TextStyle(
                    fontSize: 12,
                    color: AppColors.textSecondary,
                  ),
                ),
                const Spacer(),
                Switch(value: state.showDemo, onChanged: state.setShowDemo),
              ],
            ),
          ),
          // 批量操作工具条（v2.2.0）。
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12),
            child: _batchMode
                ? Wrap(
                    spacing: 6,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      Text(
                        '已选 ${_batchSelected.length}/50',
                        style: const TextStyle(fontSize: 12),
                      ),
                      TextButton(
                        onPressed: _batchBusy
                            ? null
                            : () => setState(() {
                                for (final c in list) {
                                  if (!c.isDemo && _batchSelected.length < 50) {
                                    _batchSelected.add(c.id);
                                  }
                                }
                              }),
                        child: const Text('全选当前'),
                      ),
                      TextButton(
                        onPressed: _batchBusy || _batchSelected.isEmpty
                            ? null
                            : _batchTags,
                        child: const Text('打标签'),
                      ),
                      TextButton(
                        onPressed: _batchBusy || _batchSelected.isEmpty
                            ? null
                            : _confirmBatchClose,
                        style: TextButton.styleFrom(
                          foregroundColor: AppColors.danger,
                        ),
                        child: const Text('关闭'),
                      ),
                      TextButton(
                        onPressed: _batchBusy ? null : _exitBatch,
                        child: const Text('取消'),
                      ),
                    ],
                  )
                : Align(
                    alignment: Alignment.centerRight,
                    child: TextButton.icon(
                      onPressed: () => setState(() => _batchMode = true),
                      icon: const Icon(Icons.checklist, size: 15),
                      label: const Text('批量操作'),
                    ),
                  ),
          ),
          const Divider(height: 1),
          Expanded(
            child: state.listLoading && state.conversations.isEmpty
                ? const Center(child: CircularProgressIndicator())
                : state.listError != null && state.conversations.isEmpty
                ? Center(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          state.listError!,
                          style: const TextStyle(color: AppColors.danger),
                        ),
                        const SizedBox(height: 12),
                        OutlinedButton(
                          onPressed: () => state.refreshList(),
                          child: const Text('重试'),
                        ),
                      ],
                    ),
                  )
                : list.isEmpty
                ? const Center(
                    child: Text(
                      '暂无会话',
                      style: TextStyle(fontSize: 13, color: AppColors.textHint),
                    ),
                  )
                : ListView.builder(
                    itemCount: list.length,
                    itemBuilder: (context, i) {
                      final conv = list[i];
                      final row = _ConversationRow(
                        conv: conv,
                        selected: state.selectedId == conv.id,
                        starred: state.isStarred(conv.id),
                        myAgentName: state.myAgentName,
                        onTap: () {
                          if (_batchMode) {
                            setState(() {
                              if (_batchSelected.contains(conv.id)) {
                                _batchSelected.remove(conv.id);
                              } else if (_batchSelected.length < 50) {
                                _batchSelected.add(conv.id);
                              }
                            });
                            return;
                          }
                          state.markActivityThrottled();
                          state.selectConversation(conv.id);
                        },
                        onToggleStar: () => state.toggleStar(conv.id),
                      );
                      if (!_batchMode) return row;
                      return Row(
                        children: [
                          Checkbox(
                            value: _batchSelected.contains(conv.id),
                            onChanged: conv.isDemo
                                ? null
                                : (_) => setState(() {
                                    if (_batchSelected.contains(conv.id)) {
                                      _batchSelected.remove(conv.id);
                                    } else if (_batchSelected.length < 50) {
                                      _batchSelected.add(conv.id);
                                    }
                                  }),
                          ),
                          Expanded(child: row),
                        ],
                      );
                    },
                  ),
          ),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            decoration: const BoxDecoration(
              border: Border(top: BorderSide(color: AppColors.border)),
            ),
            child: Text(
              '共 ${list.length} 条'
              '${state.conversations.length >= 200 ? '（服务端上限 200 条，仅显示前 200 条）' : ''}'
              ' · 未读 ${state.unreadTotal}',
              style: const TextStyle(fontSize: 11, color: AppColors.textHint),
            ),
          ),
        ],
      ),
    );
  }
}

/// 会话列表行：头像、访客名、时间、最后消息预览、未读角标、状态、
/// 等待时长、渠道小标识、星标、告警。
class _ConversationRow extends StatelessWidget {
  const _ConversationRow({
    required this.conv,
    required this.selected,
    required this.starred,
    required this.myAgentName,
    required this.onTap,
    required this.onToggleStar,
  });

  final Conversation conv;
  final bool selected;
  final bool starred;
  final String myAgentName;
  final VoidCallback onTap;
  final VoidCallback onToggleStar;

  @override
  Widget build(BuildContext context) {
    final occupiedByOther =
        conv.isOccupied &&
        conv.occupancy!.by.isNotEmpty &&
        conv.occupancy!.by != myAgentName;
    final waiting = (conv.status == 'waiting' || conv.status == 'bot')
        ? waitingMinutesOf(conv)
        : 0;
    final alert = isAlertConversation(conv);
    return InkWell(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        decoration: BoxDecoration(
          color: selected ? AppColors.primaryLightBg : null,
          border: const Border(bottom: BorderSide(color: AppColors.border)),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            _RowAvatar(conv: conv),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          conv.visitorName.isEmpty ? '访客' : conv.visitorName,
                          style: TextStyle(
                            fontSize: 14,
                            fontWeight: conv.unread > 0
                                ? FontWeight.w600
                                : FontWeight.w500,
                          ),
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      // 星标（本地保存，不走服务端）。
                      InkWell(
                        onTap: onToggleStar,
                        child: Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 4),
                          child: Icon(
                            starred ? Icons.star : Icons.star_border,
                            size: 16,
                            color: starred
                                ? AppColors.warning
                                : AppColors.textHint,
                          ),
                        ),
                      ),
                      Text(
                        formatListTime(conv.updatedAt),
                        style: const TextStyle(
                          fontSize: 11,
                          color: AppColors.textHint,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 2),
                  Row(
                    children: [
                      if (conv.channel.isNotEmpty)
                        _ChannelPill(channel: conv.channel),
                      Expanded(
                        child: Text(
                          conv.lastMessage.isEmpty
                              ? (conv.status == 'snoozed' ? '已暂停' : '暂无消息')
                              : conv.lastMessage,
                          style: const TextStyle(
                            fontSize: 12,
                            color: AppColors.textSecondary,
                          ),
                          overflow: TextOverflow.ellipsis,
                          maxLines: 1,
                        ),
                      ),
                      if (conv.unread > 0)
                        Container(
                          margin: const EdgeInsets.only(left: 6),
                          padding: const EdgeInsets.symmetric(
                            horizontal: 6,
                            vertical: 1,
                          ),
                          decoration: const BoxDecoration(
                            color: AppColors.danger,
                            borderRadius: BorderRadius.all(
                              Radius.circular(999),
                            ),
                          ),
                          child: Text(
                            conv.unread > 99 ? '99+' : '${conv.unread}',
                            style: const TextStyle(
                              fontSize: 10,
                              fontWeight: FontWeight.w600,
                              color: Colors.white,
                            ),
                          ),
                        ),
                    ],
                  ),
                  const SizedBox(height: 4),
                  Row(
                    children: [
                      StatusChip(
                        kind: switch (conv.status) {
                          'active' => StatusKind.inProgress,
                          'waiting' || 'bot' => StatusKind.pending,
                          'closed' => StatusKind.failed,
                          'snoozed' => StatusKind.draft,
                          _ => StatusKind.draft,
                        },
                        label: switch (conv.status) {
                          'active' => '接待中',
                          'waiting' => '待接入',
                          'bot' => '机器人接待',
                          'closed' => '已结束',
                          'snoozed' => '已暂停',
                          _ => conv.status,
                        },
                      ),
                      // 等待时长（待接入/机器人接待按 createdAt 计）。
                      if (waiting > 0) ...[
                        const SizedBox(width: 6),
                        Text(
                          '已等 ${waiting >= 60 ? '${waiting ~/ 60}小时${waiting % 60}分' : '$waiting 分钟'}',
                          style: TextStyle(
                            fontSize: 11,
                            color: waiting >= 15
                                ? AppColors.danger
                                : AppColors.textHint,
                          ),
                        ),
                      ],
                      if (alert) ...[
                        const SizedBox(width: 6),
                        const StatusChip(kind: StatusKind.failed, label: '告警'),
                      ],
                      // 久未回复提醒阶段（v4.8.1）：1 已提醒接待
                      // 客服，2 已升级管理员。
                      if (conv.unansweredAlertStage > 0) ...[
                        const SizedBox(width: 6),
                        StatusChip(
                          kind: conv.unansweredAlertStage >= 2
                              ? StatusKind.failed
                              : StatusKind.pending,
                          label: conv.unansweredAlertStage >= 2
                              ? '久未回复已升级管理员'
                              : '久未回复已提醒',
                        ),
                      ],
                      // 数据保全锁定（v4.8.9）：普通客服只见
                      // 标记与时刻，原因只对管理员下发。
                      if (conv.legalHold != null) ...[
                        const SizedBox(width: 6),
                        const StatusChip(
                          kind: StatusKind.pending,
                          label: '已保全',
                        ),
                      ],
                      // 访客语言（v4.8.2 分配参考）：非简体中文
                      // 才标，避免列表噪音。
                      if (conv.locale.isNotEmpty && conv.locale != 'zh-CN') ...[
                        const SizedBox(width: 6),
                        Text(
                          visitorLocaleLabel(conv.locale),
                          style: const TextStyle(
                            fontSize: 11,
                            color: AppColors.textHint,
                          ),
                        ),
                      ],
                      if (occupiedByOther) ...[
                        const SizedBox(width: 6),
                        Text(
                          '${conv.occupancy!.by} 接待中',
                          style: const TextStyle(
                            fontSize: 11,
                            color: AppColors.warningText,
                          ),
                        ),
                      ],
                      if (conv.assignee.isNotEmpty && !occupiedByOther) ...[
                        const SizedBox(width: 6),
                        Text(
                          conv.assignee,
                          style: const TextStyle(
                            fontSize: 11,
                            color: AppColors.textHint,
                          ),
                        ),
                      ],
                      if (conv.isDemo) ...[
                        const SizedBox(width: 6),
                        const Text(
                          '演示',
                          style: TextStyle(
                            fontSize: 11,
                            color: AppColors.textHint,
                          ),
                        ),
                      ],
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// 渠道小标识（网站 / 微信 / App 等，缩写两字）。
class _ChannelPill extends StatelessWidget {
  const _ChannelPill({required this.channel});

  final String channel;

  @override
  Widget build(BuildContext context) {
    final short = channel.length > 2 ? channel.substring(0, 2) : channel;
    return Container(
      margin: const EdgeInsets.only(right: 6),
      padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
      decoration: BoxDecoration(
        color: AppColors.pageBg,
        borderRadius: BorderRadius.circular(4),
        border: Border.all(color: AppColors.border),
      ),
      child: Text(
        short,
        style: const TextStyle(fontSize: 10, color: AppColors.textSecondary),
      ),
    );
  }
}

class _RowAvatar extends StatelessWidget {
  const _RowAvatar({required this.conv});

  final Conversation conv;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 36,
      height: 36,
      decoration: const BoxDecoration(
        color: AppColors.primaryLightBg,
        shape: BoxShape.circle,
      ),
      padding: const EdgeInsets.all(3),
      child: Image.asset(
        'assets/images/mascot-main.png',
        fit: BoxFit.contain,
        errorBuilder: (_, _, _) => Center(
          child: Text(
            conv.visitorName.isEmpty ? '客' : conv.visitorName.characters.first,
            style: const TextStyle(
              fontSize: 14,
              fontWeight: FontWeight.w600,
              color: AppColors.primary,
            ),
          ),
        ),
      ),
    );
  }
}
