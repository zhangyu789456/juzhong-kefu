/// 聊天转账/红包与资金页共用的纯函数（无 UI、无网络，可单元测试）。
///
/// 金额铁律（API.md §3.15）：
/// - 聊天转账/红包入参单位是元（最多两位小数），红包单笔上限 200 元、
///   转账单笔上限 5000 元，前后端双校验——这里是前端校验，
///   服务端同样校验；
/// - 其余金额一律整数分（amountCents），展示时换算为元。
library;

import '../../theme/app_theme.dart';

/// 通话时长格式化：mm:ss，超过 1 小时为 h:mm:ss。
String formatCallDuration(Duration d) {
  final total = d.inSeconds < 0 ? 0 : d.inSeconds;
  final h = total ~/ 3600;
  final m = (total % 3600) ~/ 60;
  final s = total % 60;
  final mm = m.toString().padLeft(2, '0');
  final ss = s.toString().padLeft(2, '0');
  return h > 0 ? '$h:$mm:$ss' : '$mm:$ss';
}

/// 分转元展示：12345 分 → "¥123.45"。
String formatYuan(int cents) => '¥${(cents / 100).toStringAsFixed(2)}';

/// 元转分（四舍五入）：与服务端 `round(amount*100)` 一致。
int yuanToCents(double yuan) => (yuan * 100).round();

/// 本地时间展示：2026-12-10 20:26（服务端返回 UTC ISO 字符串，
/// 模型已解析为本地时区 DateTime）。
String formatDateTime(DateTime? dt) {
  if (dt == null) return '';
  final local = dt.toLocal();
  String two(int n) => n.toString().padLeft(2, '0');
  return '${local.year}-${two(local.month)}-${two(local.day)} '
      '${two(local.hour)}:${two(local.minute)}';
}

/// 日期（筛选参数用）：2026-12-10。
String formatDate(DateTime? dt) {
  if (dt == null) return '';
  final local = dt.toLocal();
  String two(int n) => n.toString().padLeft(2, '0');
  return '${local.year}-${two(local.month)}-${two(local.day)}';
}

/// 校验聊天转账/红包金额（单位元）。
/// 返回 null 表示通过，否则返回直接展示给用户的错误文案。
String? validateTransferAmount({
  required String kind,
  required double? amount,
}) {
  if (amount == null || amount.isNaN) return '请输入金额';
  if (amount <= 0) return '金额须大于 0';
  // 最多两位小数：乘 100 后须为整数（浮点误差容忍 1e-6）。
  final cents = amount * 100;
  if ((cents - cents.round()).abs() > 1e-6) return '金额最多两位小数';
  if (kind == 'redpacket' && amount > 200) return '红包单笔上限 200 元';
  if (kind == 'transfer' && amount > 5000) return '转账单笔上限 5000 元';
  return null;
}

/// 红包/转账单笔上限（元），供输入框提示文案用。
double transferLimitYuan(String kind) => kind == 'redpacket' ? 200 : 5000;

/// 24 小时未领取是否已过期（客户端展示用判断；服务端在
/// listChatTransfers 读取时同样懒置 expired 并追加系统消息）。
bool isTransferExpired(DateTime? createdAt, {DateTime? now}) {
  if (createdAt == null) return false;
  return (now ?? DateTime.now()).difference(createdAt) >
      const Duration(hours: 24);
}

/// 聊天转账/红包状态文案（API.md §2.6）。
String transferStatusLabel(String status) => switch (status) {
  'awaiting_payment' => '待确认收款',
  'pending' => '待领取',
  'claimed' => '已领取待打款',
  'returned' => '已退回',
  'expired' => '已过期',
  'paid' => '已完成',
  'failed' => '打款失败',
  _ => status,
};

StatusKind transferStatusKind(String status) => switch (status) {
  'awaiting_payment' => StatusKind.pending,
  'pending' => StatusKind.pending,
  'claimed' => StatusKind.inProgress,
  'returned' => StatusKind.draft,
  'expired' => StatusKind.draft,
  'paid' => StatusKind.success,
  'failed' => StatusKind.failed,
  _ => StatusKind.draft,
};

/// 通话状态文案（API.md §2.5）。
String callStatusLabel(String status) => switch (status) {
  'ringing' => '响铃中',
  'accepted' => '通话中',
  'rejected' => '已拒绝',
  'missed' => '未接听',
  'ended' => '已结束',
  _ => status,
};

StatusKind callStatusKind(String status) => switch (status) {
  'ringing' => StatusKind.inProgress,
  'accepted' => StatusKind.success,
  'rejected' => StatusKind.failed,
  'missed' => StatusKind.failed,
  'ended' => StatusKind.draft,
  _ => StatusKind.draft,
};

/// 订单状态文案（API.md §2.7）。
String transactionStatusLabel(String status) => switch (status) {
  'paid' => '已付款',
  'refunded' => '已退款',
  'partially_refunded' => '部分退款',
  'deducted' => '已扣款',
  _ => status,
};

StatusKind transactionStatusKind(String status) => switch (status) {
  'paid' => StatusKind.success,
  'refunded' => StatusKind.draft,
  'partially_refunded' => StatusKind.pending,
  'deducted' => StatusKind.inProgress,
  _ => StatusKind.draft,
};

/// 售后单状态文案。
String afterSaleStatusLabel(String status) => switch (status) {
  'pending' => '待处理',
  'processing' => '打款中',
  'completed' => '已完成',
  'failed' => '打款失败',
  'cancelled' => '已作废',
  _ => status,
};

StatusKind afterSaleStatusKind(String status) => switch (status) {
  'pending' => StatusKind.pending,
  'processing' => StatusKind.inProgress,
  'completed' => StatusKind.success,
  'failed' => StatusKind.failed,
  _ => StatusKind.draft,
};

/// 账本状态文案。
String ledgerStatusLabel(String status) => switch (status) {
  'pending' => '待处理',
  'processing' => '处理中',
  'completed' => '已完成',
  'failed' => '失败',
  'cancelled' => '已作废',
  _ => status,
};

StatusKind ledgerStatusKind(String status) => switch (status) {
  'pending' => StatusKind.pending,
  'processing' => StatusKind.inProgress,
  'completed' => StatusKind.success,
  'failed' => StatusKind.failed,
  _ => StatusKind.draft,
};

/// 账本关联类型文案。
String ledgerRefTypeLabel(String refType) => switch (refType) {
  'transfer' => '聊天转账',
  'redpacket' => '红包',
  'refund' => '退款',
  'deduction' => '扣款',
  _ => refType,
};

/// 支付渠道文案（API.md §2.9）。
String payProviderLabel(String provider) => switch (provider) {
  'wechat' => '微信支付',
  'alipay' => '支付宝',
  'none' => '未配置',
  _ => provider,
};
