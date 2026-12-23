/// 工单列表状态与本地筛选/分页纯逻辑（API.md §3.10，缺口 G1）。
///
/// 服务端 listTickets 没有任何筛选/搜索/分页参数（上限 300 条，
/// 按更新倒序），以下全部在客户端本地做：
/// - 关键词搜索（标题/描述/联系方式/负责人）；
/// - 状态 / 优先级 / SLA / 演示开关 / 只看我的筛选；
/// - 待认领工单池：只看待认领（负责人为空）筛选；
/// - 本地分页（每页 10 条）。
/// 工单状态服务端强制单向流转，不可回退：
/// 待处理 → 处理中 → 已解决 → 已关闭。
library;

import 'package:flutter/foundation.dart';

import '../api/actions.dart';
import '../api/api_client.dart';
import '../models/models.dart';

/// 工单状态单向流转顺序。
const ticketStatusOrder = ['待处理', '处理中', '已解决', '已关闭'];

/// 工单优先级。
const ticketPriorities = ['低', '普通', '高', '紧急'];

/// 给定当前状态，返回唯一允许的下一步状态；已关闭时返回 null。
String? nextTicketStatus(String status) {
  final i = ticketStatusOrder.indexOf(status);
  if (i < 0 || i + 1 >= ticketStatusOrder.length) return null;
  return ticketStatusOrder[i + 1];
}

/// 是否还能向前流转（未关闭）。
bool canAdvanceTicketStatus(String status) => nextTicketStatus(status) != null;

/// SLA 状态文案：normal 正常 / soon 24 小时内到期 / overdue 已逾期。
String slaLabel(String sla) => switch (sla) {
  'soon' => '临期',
  'overdue' => '逾期',
  _ => '正常',
};

/// 工单列表本地筛选条件。
class TicketFilters {
  /// 关键词（标题/描述/联系方式/负责人）。
  String query;

  /// 状态筛选：全部 / 待处理 / 处理中 / 已解决 / 已关闭。
  String status;

  /// 优先级筛选：全部 / 低 / 普通 / 高 / 紧急。
  String priority;

  /// SLA 筛选：全部 / normal / soon / overdue。
  String sla;

  /// 是否显示演示工单（默认隐藏）。
  bool showDemo;

  /// 只看我负责的工单。
  bool onlyMine;

  /// 只看待认领的工单（负责人为空，待认领工单池）。
  bool onlyUnclaimed;

  /// 只看我关注的工单（v4.7.0 抄送协作者跟进）。
  bool onlyWatched;

  /// 只看被访客催过且未办结的工单（v4.7.5）。
  bool onlyUrged;

  /// 只看有待上门预约的工单（v4.7.6）。
  bool onlyAppointment;

  /// 只看有待审批的工单（v4.7.7）。
  bool onlyApproval;

  /// 只看被未完成前置工单阻塞的工单（v4.7.9）。
  bool onlyBlocked;

  /// 只看低分工单（满意度 1–2 分，v4.6.5 差评回访）。
  bool onlyLowSatisfaction;

  TicketFilters({
    this.query = '',
    this.status = '全部',
    this.priority = '全部',
    this.sla = '全部',
    this.showDemo = false,
    this.onlyMine = false,
    this.onlyUnclaimed = false,
    this.onlyWatched = false,
    this.onlyUrged = false,
    this.onlyAppointment = false,
    this.onlyApproval = false,
    this.onlyBlocked = false,
    this.onlyLowSatisfaction = false,
  });

  TicketFilters copyWith({
    String? query,
    String? status,
    String? priority,
    String? sla,
    bool? showDemo,
    bool? onlyMine,
    bool? onlyUnclaimed,
    bool? onlyWatched,
    bool? onlyUrged,
    bool? onlyAppointment,
    bool? onlyApproval,
    bool? onlyBlocked,
    bool? onlyLowSatisfaction,
  }) {
    return TicketFilters(
      query: query ?? this.query,
      status: status ?? this.status,
      priority: priority ?? this.priority,
      sla: sla ?? this.sla,
      showDemo: showDemo ?? this.showDemo,
      onlyMine: onlyMine ?? this.onlyMine,
      onlyUnclaimed: onlyUnclaimed ?? this.onlyUnclaimed,
      onlyWatched: onlyWatched ?? this.onlyWatched,
      onlyUrged: onlyUrged ?? this.onlyUrged,
      onlyAppointment: onlyAppointment ?? this.onlyAppointment,
      onlyApproval: onlyApproval ?? this.onlyApproval,
      onlyBlocked: onlyBlocked ?? this.onlyBlocked,
      onlyLowSatisfaction: onlyLowSatisfaction ?? this.onlyLowSatisfaction,
    );
  }
}

/// 本地筛选工单（纯函数，便于测试）。
/// 注意：服务端已按“普通客服只看自己负责/相关的工单”过滤，
/// 这里不再做服务端口径的二次过滤；onlyMine 只是客户端的
/// “只看我负责”快捷筛选。
List<Ticket> filterTickets(
  List<Ticket> all,
  TicketFilters filters,
  String agentName,
) {
  final q = filters.query.trim();
  return all.where((t) {
    if (!filters.showDemo && t.isDemo) return false;
    if (filters.onlyMine && t.owner != agentName) return false;
    if (filters.onlyUnclaimed && t.owner.isNotEmpty) return false;
    if (filters.onlyWatched && !t.watchedByMe) return false;
    if (filters.onlyUrged &&
        !(t.urgeCount > 0 && (t.status == '待处理' || t.status == '处理中'))) {
      return false;
    }
    if (filters.onlyAppointment && t.appointmentCount <= 0) return false;
    if (filters.onlyApproval && t.pendingApproval == null) return false;
    if (filters.onlyBlocked && !t.isBlocked) return false;
    if (filters.onlyLowSatisfaction && !t.isLowSatisfaction) return false;
    if (filters.status != '全部' && t.status != filters.status) return false;
    if (filters.priority != '全部' && t.priority != filters.priority) {
      return false;
    }
    if (filters.sla != '全部' && t.sla != filters.sla) return false;
    if (q.isNotEmpty) {
      // v4.7.1：搜索认工单自定义字段名与值（同服务端）。
      final fieldText = t.fieldValues
          .map((v) => '${v.name} ${v.value}')
          .join(' ');
      final hay =
          '${t.title} ${t.description} ${t.contact} ${t.owner} '
          '${t.watchers.join(' ')} $fieldText';
      if (!hay.contains(q)) return false;
    }
    return true;
  }).toList();
}

/// 本地分页：每页 [pageSize] 条，[page] 从 1 开始（纯函数）。
List<Ticket> paginateTickets(List<Ticket> items, int page, int pageSize) {
  if (items.isEmpty || pageSize <= 0) return const [];
  final p = page < 1 ? 1 : page;
  final start = (p - 1) * pageSize;
  if (start >= items.length) return const [];
  final end = (start + pageSize).clamp(0, items.length);
  return items.sublist(start, end);
}

/// 总页数（纯函数）。
int ticketPageCount(int total, int pageSize) {
  if (total <= 0 || pageSize <= 0) return 1;
  return (total + pageSize - 1) ~/ pageSize;
}

/// 工单列表状态：持有服务端全量列表、筛选条件、分页与选中项，
/// 负责拉取与写操作后的刷新；页面只负责渲染与轮询触发。
class TicketsState extends ChangeNotifier {
  TicketsState({required this.api, required this.agentName});

  final JuzhongApi api;

  /// 当前客服坐席名（认领/转交/改状态/备注时作为 agentName 上报）。
  final String agentName;

  /// 每页条数（本地分页）。
  static const int pageSize = 10;

  List<Ticket> _tickets = [];
  bool loading = false;
  String? error;
  TicketFilters filters = TicketFilters();
  int page = 1;
  int? selectedId;

  /// 服务端返回的全量条数（上限 300 条）。
  int get totalCount => _tickets.length;

  /// 是否已触及服务端返回上限（300 条），超量数据服务端直接截断。
  bool get hitServerLimit => _tickets.length >= 300;

  /// 待认领工单数（负责人为空；尊重演示开关）。
  int get unclaimedCount => _tickets
      .where((t) => t.owner.isEmpty && (filters.showDemo || !t.isDemo))
      .length;

  /// 筛选后的全部工单。
  List<Ticket> get filtered => filterTickets(_tickets, filters, agentName);

  /// 总页数。
  int get pageCount => ticketPageCount(filtered.length, pageSize);

  /// 当前页的工单。
  List<Ticket> get pageItems => paginateTickets(filtered, page, pageSize);

  /// 当前选中的工单（可能不在当前页，详情以它为准）。
  Ticket? get selected {
    if (selectedId == null) return null;
    for (final t in _tickets) {
      if (t.id == selectedId) return t;
    }
    return null;
  }

  /// 拉取工单列表。失败时记入 [error]（轮询失败不弹 SnackBar，
  /// 由页面展示错误条）；成功后清掉 error。
  Future<void> refresh() async {
    if (loading) return;
    loading = true;
    notifyListeners();
    try {
      _tickets = await api.listTickets();
      error = null;
      if (page > pageCount) page = pageCount;
    } on ApiException catch (e) {
      error = e.message;
    } catch (e) {
      error = '加载工单失败：$e';
    } finally {
      loading = false;
      notifyListeners();
    }
  }

  void setFilters(TicketFilters next) {
    filters = next;
    page = 1;
    notifyListeners();
  }

  void setPage(int next) {
    final clamped = next.clamp(1, pageCount);
    if (clamped != page) {
      page = clamped;
      notifyListeners();
    }
  }

  void select(int? id) {
    if (selectedId != id) {
      selectedId = id;
      notifyListeners();
    }
  }

  /// 全文检索直达定位：清掉会挡住目标的筛选、翻到目标所在页并选中。
  /// 目标不在已拉取列表（超 300 条上限等）时只选中 id，详情区如实为空。
  void focusTicket(int id) {
    final target = _tickets.where((t) => t.id == id).firstOrNull;
    filters = TicketFilters(showDemo: target?.isDemo ?? filters.showDemo);
    final idx = filtered.indexWhere((t) => t.id == id);
    page = idx < 0 ? 1 : idx ~/ pageSize + 1;
    selectedId = id;
    notifyListeners();
  }

  /// 新建或编辑工单。成功后刷新列表并返回工单 id。
  Future<int> save({
    int? id,
    required String title,
    String? description,
    String? contact,
    String? priority,
    String? status,
    int? conversationId,
    bool clearConversationId = false,
    int? templateId,
    List<({int fieldId, String value})>? fieldValues,
  }) async {
    final savedId = await api.saveTicket(
      id: id,
      title: title,
      description: description,
      contact: contact,
      priority: priority,
      status: status,
      conversationId: conversationId,
      clearConversationId: clearConversationId,
      // 新建时带上创建人；编辑时服务端以 id 为准，不改负责人。
      agentName: id == null ? agentName : null,
      templateId: id == null ? templateId : null,
      fieldValues: fieldValues,
    );
    await refresh();
    return savedId;
  }

  /// 认领工单（认领人须为团队成员；已被他人认领时服务端拒绝）。
  Future<void> claim(Ticket ticket) async {
    await api.claimTicket(id: ticket.id, agentName: agentName);
    await refresh();
  }

  /// 转交工单（只有负责人可转交；目标须为团队成员）。
  Future<void> transfer(Ticket ticket, String toAgent) async {
    await api.transferTicket(
      id: ticket.id,
      agentName: agentName,
      toAgent: toAgent,
    );
    await refresh();
  }

  /// 改工单状态（单向流转，服务端校验，不可回退）。
  Future<void> updateStatus(Ticket ticket, String status) async {
    await api.updateTicketStatus(
      id: ticket.id,
      status: status,
      agentName: agentName,
    );
    await refresh();
  }

  /// 加工单备注（记入时间线）。
  Future<void> addNote(Ticket ticket, String body) async {
    await api.addTicketNote(id: ticket.id, agentName: agentName, body: body);
    await refresh();
  }

  /// 删除工单（仅管理员，服务端校验）。
  Future<void> delete(Ticket ticket) async {
    await api.deleteTicket(id: ticket.id);
    if (selectedId == ticket.id) selectedId = null;
    await refresh();
  }
}
