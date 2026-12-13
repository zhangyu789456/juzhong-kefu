/// 会话转接记录模型（API.md §2.8 transferOut，§3.6）。
library;

import 'json_helpers.dart';

/// 会话转接记录（transferOut）。
class Transfer {
  final int id;
  final int conversationId;
  final String fromAgent;

  /// 目标技能组名（未指定组时为空串）。
  final String toGroup;

  /// 目标客服名（未指定人时为空串；只选组时进组内公共池）。
  final String toAgent;

  /// 转接原因（必填 1–200 字）。
  final String reason;

  /// 交接摘要（必填 1–500 字）。
  final String summary;

  /// 待办事项。
  final String todo;

  /// 状态：pending / accepted / rejected / fallback。
  final String status;

  /// 拒绝原因（被拒绝时有值）。
  final String rejectReason;

  /// 接手人（接手后有值）。
  final String acceptedBy;
  final DateTime? createdAt;

  /// 解决（接手/拒绝/回落）时间（可空）。
  final DateTime? resolvedAt;

  const Transfer({
    required this.id,
    required this.conversationId,
    this.fromAgent = '',
    this.toGroup = '',
    this.toAgent = '',
    this.reason = '',
    this.summary = '',
    this.todo = '',
    this.status = 'pending',
    this.rejectReason = '',
    this.acceptedBy = '',
    this.createdAt,
    this.resolvedAt,
  });

  /// 是否待接手。
  bool get isPending => status == 'pending';

  factory Transfer.fromJson(Map<String, dynamic> json) {
    return Transfer(
      id: asInt(json['id']),
      conversationId: asInt(json['conversationId']),
      fromAgent: asString(json['fromAgent']),
      toGroup: asString(json['toGroup']),
      toAgent: asString(json['toAgent']),
      reason: asString(json['reason']),
      summary: asString(json['summary']),
      todo: asString(json['todo']),
      status: asString(json['status'], 'pending'),
      rejectReason: asString(json['rejectReason']),
      acceptedBy: asString(json['acceptedBy']),
      createdAt: asDateTime(json['createdAt']),
      resolvedAt: asDateTime(json['resolvedAt']),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'conversationId': conversationId,
    'fromAgent': fromAgent,
    'toGroup': toGroup,
    'toAgent': toAgent,
    'reason': reason,
    'summary': summary,
    'todo': todo,
    'status': status,
    'rejectReason': rejectReason,
    'acceptedBy': acceptedBy,
    'createdAt': dateTimeToJson(createdAt),
    'resolvedAt': dateTimeToJson(resolvedAt),
  };
}
