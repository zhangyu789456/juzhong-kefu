/// 聊天转账/红包模型（API.md §2.6 chatTransferOut，§3.15）。
///
/// 金额铁律：聊天转账/红包入参 `amount` 单位是元（最多两位小数），
/// 其余金额一律整数分（amountCents）。红包单笔上限 200 元、
/// 转账单笔上限 5000 元（服务端校验）；超过 24 小时未领取自动
/// 过期退回。未配置支付渠道时 createChatTransfer 直接报错且不建记录。
library;

import 'json_helpers.dart';

/// 聊天转账/红包（chatTransferOut）。
class ChatTransfer {
  final int id;
  final int conversationId;

  /// 发送方角色：visitor / agent。
  final String senderRole;
  final String senderName;
  final String receiverName;

  /// 类型：transfer 转账 / redpacket 红包。
  final String kind;

  /// 金额（分）。
  final int amountCents;
  final String message;

  /// 状态：pending / claimed / returned / expired / paid / failed。
  final String status;

  /// 支付渠道交易号。
  final String providerRef;
  final String failureReason;
  final DateTime? createdAt;

  /// 领取时间（可空）。
  final DateTime? claimedAt;

  const ChatTransfer({
    required this.id,
    required this.conversationId,
    this.senderRole = '',
    this.senderName = '',
    this.receiverName = '',
    this.kind = 'transfer',
    this.amountCents = 0,
    this.message = '',
    this.status = 'pending',
    this.providerRef = '',
    this.failureReason = '',
    this.createdAt,
    this.claimedAt,
  });

  /// 金额（元，amountCents / 100）。
  double get amountYuan => amountCents / 100;

  bool get isRedpacket => kind == 'redpacket';
  bool get isPending => status == 'pending';

  factory ChatTransfer.fromJson(Map<String, dynamic> json) {
    return ChatTransfer(
      id: asInt(json['id']),
      conversationId: asInt(json['conversationId']),
      senderRole: asString(json['senderRole']),
      senderName: asString(json['senderName']),
      receiverName: asString(json['receiverName']),
      kind: asString(json['kind'], 'transfer'),
      amountCents: asInt(json['amountCents']),
      message: asString(json['message']),
      status: asString(json['status'], 'pending'),
      providerRef: asString(json['providerRef']),
      failureReason: asString(json['failureReason']),
      createdAt: asDateTime(json['createdAt']),
      claimedAt: asDateTime(json['claimedAt']),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'conversationId': conversationId,
    'senderRole': senderRole,
    'senderName': senderName,
    'receiverName': receiverName,
    'kind': kind,
    'amountCents': amountCents,
    'message': message,
    'status': status,
    'providerRef': providerRef,
    'failureReason': failureReason,
    'createdAt': dateTimeToJson(createdAt),
    'claimedAt': dateTimeToJson(claimedAt),
  };
}
