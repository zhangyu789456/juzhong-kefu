/// 交易资金模型（API.md §2.7 transactionOut / afterSaleOut / ledgerOut，
/// §2.9 payConfigOut，§3.15）。
///
/// 金额一律整数分（amountCents）。资金铁律：未配置支付渠道绝不
/// 伪造成功；所有资金动作写账本。
library;

import 'json_helpers.dart';

/// 交易记录（transactionOut）。
class Transaction {
  final int id;
  final String orderNo;
  final String sellerName;
  final String buyerName;
  final String productName;

  /// 金额（分）。
  final int amountCents;

  /// 状态：paid / refunded / partially_refunded / deducted。
  final String status;
  final DateTime? createdAt;

  const Transaction({
    required this.id,
    this.orderNo = '',
    this.sellerName = '',
    this.buyerName = '',
    this.productName = '',
    this.amountCents = 0,
    this.status = 'paid',
    this.createdAt,
  });

  double get amountYuan => amountCents / 100;

  factory Transaction.fromJson(Map<String, dynamic> json) {
    return Transaction(
      id: asInt(json['id']),
      orderNo: asString(json['orderNo']),
      sellerName: asString(json['sellerName']),
      buyerName: asString(json['buyerName']),
      productName: asString(json['productName']),
      amountCents: asInt(json['amountCents']),
      status: asString(json['status'], 'paid'),
      createdAt: asDateTime(json['createdAt']),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'orderNo': orderNo,
    'sellerName': sellerName,
    'buyerName': buyerName,
    'productName': productName,
    'amountCents': amountCents,
    'status': status,
    'createdAt': dateTimeToJson(createdAt),
  };
}

/// 售后单（afterSaleOut）。
class AfterSale {
  final int id;
  final int transactionId;

  /// 类型：refund 退款 / deduction 扣款。
  final String type;

  /// 金额（分）。
  final int amountCents;
  final String reason;

  /// 状态：pending / processing / completed / failed /
  /// cancelled（v4.9.4 作废释放额度）。
  final String status;
  final String operator;

  /// 作废留痕（v4.9.4）：作废人/原因/时刻，未作废为空。
  final String cancelledBy;
  final String cancelReason;
  final DateTime? cancelledAt;

  /// 打款凭证号（凭凭证确认售后完成时填写）。
  final String voucherNo;

  /// 支付渠道交易号。
  final String providerRef;
  final String failureReason;
  final DateTime? createdAt;
  final DateTime? updatedAt;

  const AfterSale({
    required this.id,
    this.transactionId = 0,
    this.type = 'refund',
    this.amountCents = 0,
    this.reason = '',
    this.status = 'pending',
    this.operator = '',
    this.voucherNo = '',
    this.providerRef = '',
    this.failureReason = '',
    this.cancelledBy = '',
    this.cancelReason = '',
    this.cancelledAt,
    this.createdAt,
    this.updatedAt,
  });

  double get amountYuan => amountCents / 100;

  factory AfterSale.fromJson(Map<String, dynamic> json) {
    return AfterSale(
      id: asInt(json['id']),
      transactionId: asInt(json['transactionId']),
      type: asString(json['type'], 'refund'),
      amountCents: asInt(json['amountCents']),
      reason: asString(json['reason']),
      status: asString(json['status'], 'pending'),
      operator: asString(json['operator']),
      voucherNo: asString(json['voucherNo']),
      providerRef: asString(json['providerRef']),
      failureReason: asString(json['failureReason']),
      cancelledBy: asString(json['cancelledBy']),
      cancelReason: asString(json['cancelReason']),
      cancelledAt: asDateTime(json['cancelledAt']),
      createdAt: asDateTime(json['createdAt']),
      updatedAt: asDateTime(json['updatedAt']),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'transactionId': transactionId,
    'type': type,
    'amountCents': amountCents,
    'reason': reason,
    'status': status,
    'operator': operator,
    'voucherNo': voucherNo,
    'providerRef': providerRef,
    'failureReason': failureReason,
    'cancelledBy': cancelledBy,
    'cancelReason': cancelReason,
    'cancelledAt': dateTimeToJson(cancelledAt),
    'createdAt': dateTimeToJson(createdAt),
    'updatedAt': dateTimeToJson(updatedAt),
  };
}

/// 资金账本条目（ledgerOut）。
class LedgerEntry {
  final int id;

  /// 关联类型：transfer / redpacket / refund / deduction。
  final String refType;
  final int refId;

  /// 方向：in 入账 / out 出账。
  final String direction;

  /// 金额（分）。
  final int amountCents;
  final String reason;
  final String operator;

  /// 状态：pending / processing / completed / failed。
  final String status;
  final DateTime? createdAt;

  const LedgerEntry({
    required this.id,
    this.refType = '',
    this.refId = 0,
    this.direction = '',
    this.amountCents = 0,
    this.reason = '',
    this.operator = '',
    this.status = 'pending',
    this.createdAt,
  });

  double get amountYuan => amountCents / 100;

  factory LedgerEntry.fromJson(Map<String, dynamic> json) {
    return LedgerEntry(
      id: asInt(json['id']),
      refType: asString(json['refType']),
      refId: asInt(json['refId']),
      direction: asString(json['direction']),
      amountCents: asInt(json['amountCents']),
      reason: asString(json['reason']),
      operator: asString(json['operator']),
      status: asString(json['status'], 'pending'),
      createdAt: asDateTime(json['createdAt']),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'refType': refType,
    'refId': refId,
    'direction': direction,
    'amountCents': amountCents,
    'reason': reason,
    'operator': operator,
    'status': status,
    'createdAt': dateTimeToJson(createdAt),
  };
}

/// 支付配置（payConfigOut）。商户号只给打码值，密钥永不返回明文。
class PayConfig {
  /// 渠道：none / wechat / alipay。
  final String provider;

  /// 打码商户号。
  final String merchantIdMasked;

  /// 是否已配置（商户号与密钥齐全）。
  final bool configured;

  /// 是否存有密钥（只给标记，不回明文）。
  final bool hasApiKey;

  const PayConfig({
    this.provider = 'none',
    this.merchantIdMasked = '',
    this.configured = false,
    this.hasApiKey = false,
  });

  factory PayConfig.fromJson(Map<String, dynamic> json) {
    return PayConfig(
      provider: asString(json['provider'], 'none'),
      merchantIdMasked: asString(json['merchantIdMasked']),
      configured: asBool(json['configured']),
      hasApiKey: asBool(json['hasApiKey']),
    );
  }

  Map<String, dynamic> toJson() => {
    'provider': provider,
    'merchantIdMasked': merchantIdMasked,
    'configured': configured,
    'hasApiKey': hasApiKey,
  };
}
