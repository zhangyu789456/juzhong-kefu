/// AI 办事动作卡模型（客户端 v0.29.0 候选对齐服务端
/// v4.9.13 候选「AI 办事动作卡安全版」，v0.30.0 候选
/// 补服务端 v4.9.14 候选「记客户信息动作卡」，
/// v0.31.0 候选补服务端 v4.9.15 候选执行回收标注
/// recoveredCount/lastRecoveredAt，v0.32.0 候选补
/// 服务端 v4.9.16 候选「查订单物流」只读卡
/// query_order_logistics，v0.33.0 候选补服务端
/// v4.9.17 候选「看图片办事」图片识别卡
/// origin=image_ocr）：访客
/// 办事意图（建工单/打标签/查工单状态）与自报客户
/// 信息（手机号/邮箱/微信号/称呼/偏好）与查订单/
/// 物流意图由本地规则识别，写动作只生成待客服确认
/// 的动作卡，确认才执行/记入资料、拒绝不执行/
/// 不写入，模型绝不自主写操作；查工单状态与查订单
/// 物流只读可直接执行（后者只经已配置只读工具，
/// 未配置/缺单号/失败/限流/重复如实落卡，不编造
/// 结果）。参数摘要、脱敏单号与
/// 记客户信息字段均已脱敏，真实值永不下发、客户端
/// 只展示脱敏值，来源明示本地规则识别（非 AI
/// 生成）；未配置大模型不冒充 AI 生成。客服登录
/// 可见，访客不可见。
library;

import 'json_helpers.dart';

/// 记客户信息卡的一个脱敏字段（服务端 v4.9.14）：
/// 只含字段类型、中文名、脱敏值与预计写入位置，
/// 真实值永不下发，客户端绝不试图展示原文。
class CustomerInfoField {
  /// phone | email | wechat | name | preference
  final String field;

  /// 服务端下发的中文名（手机号/邮箱/微信号/称呼/偏好/备注）。
  final String label;

  /// 脱敏值（如 138****1234、a***@example.com）。
  final String maskedValue;

  /// 预计写入位置（如「客户字段「手机号」」「联系方式」
  /// 「客户备注（追加）」「访客称呼」）。
  final String targetLabel;

  const CustomerInfoField({
    this.field = '',
    this.label = '',
    this.maskedValue = '',
    this.targetLabel = '',
  });

  factory CustomerInfoField.fromJson(Map<String, dynamic> json) =>
      CustomerInfoField(
        field: asString(json['field']),
        label: asString(json['label']),
        maskedValue: asString(json['maskedValue']),
        targetLabel: asString(json['targetLabel']),
      );

  /// 中文名：优先服务端 label，缺失时按字段类型兜底。
  String get displayLabel => label.isNotEmpty
      ? label
      : switch (field) {
          'phone' => '手机号',
          'email' => '邮箱',
          'wechat' => '微信号',
          'name' => '称呼',
          'preference' => '偏好/备注',
          _ => field,
        };

  /// 一行展示：中文名 + 脱敏值 + 预计写入位置。
  String get displayLine => targetLabel.isEmpty
      ? '$displayLabel $maskedValue'
      : '$displayLabel $maskedValue → 预计写入：$targetLabel';
}

/// 一张办事动作卡。
class AiActionCard {
  final int id;
  final int conversationId;
  final int visitorMessageId;

  /// create_ticket | add_tags | query_ticket_status
  /// | record_customer_info | query_order_logistics
  final String actionType;

  /// 服务端下发的中文动作名（建工单/打标签/查工单状态/
  /// 记客户信息/查订单物流）。
  final String actionLabel;

  /// 记客户信息脱敏字段（服务端 v4.9.14 新增；其它
  /// 动作类型为空数组，旧服务端缺失时按空数组兼容）。
  final List<CustomerInfoField> customerInfoFields;

  /// pending | executing | executed | rejected |
  /// failed（只读卡查询未成功，服务端 v4.9.16 新增）
  final String status;

  /// 查订单物流查询结局（服务端 v4.9.16）：success |
  /// failure | not_configured | missing_param |
  /// rate_limited | duplicate；其它动作类型为空串，
  /// 旧服务端缺失时按空串兼容。
  final String queryStatus;

  /// 查订单物流所用工具类型（服务端 v4.9.16）：
  /// http | mcp | none；其它动作类型为空串。
  final String toolKind;

  /// 查订单物流所用工具名称（服务端 v4.9.16，MCP 为
  /// 「服务器名/工具名」，已脱敏）；未用工具为空串。
  final String toolName;

  /// 查订单物流查询类型（服务端 v4.9.16）：order |
  /// logistics | order_logistics；其它动作类型为空串。
  final String queryKind;

  /// 脱敏订单号（如 JZ****01，服务端 v4.9.16）：
  /// 原文永不下发，客户端只展示脱敏值。
  final String maskedOrderNo;

  /// 脱敏运单号（如 SF****99，服务端 v4.9.16）：
  /// 原文永不下发，客户端只展示脱敏值。
  final String maskedTrackingNo;

  /// 查订单物流脱敏结果摘要（服务端 v4.9.16）：
  /// 成功时为脱敏摘要，失败时为空、原因在
  /// failureReason；其它动作类型为空串。
  final String resultSummary;

  /// 脱敏参数摘要（手机号/邮箱/长数字串不原样出现）。
  final String paramSummary;
  final String basis;
  final String riskNote;

  /// local_rule
  final String sourceType;

  /// 来源标注，如「本地规则识别（非 AI 生成）」；
  /// 图片识别卡为「图片识别（OCR Webhook 识别文字，
  /// 本地规则提议，非 AI 生成）」（服务端 v4.9.17）。
  final String sourceLabel;

  /// 卡片来源（服务端 v4.9.17）：visitor_message
  /// 访客文本消息 | image_ocr 图片识别；旧服务端
  /// 缺失默认 visitor_message（sourceType=image_ocr
  /// 时按 image_ocr 认，同服务端下发口径）。
  final String origin;

  /// 来源中文名（服务端 v4.9.17）：「访客消息」|
  /// 「图片识别」；旧服务端缺失按 origin 兜底。
  final String originLabel;

  /// 触发卡片的消息编号（服务端 v4.9.17）：图片卡
  /// 即关联图片消息编号；旧服务端缺失为 0。
  final int sourceMessageId;

  /// 决定人（确认/拒绝的客服，或系统只读自动执行）。
  final String decidedBy;
  final DateTime? decidedAt;
  final String executedResult;

  /// 上次执行失败原因（卡片回待确认，可重试或拒绝）。
  final String failureReason;
  final DateTime? createdAt;

  /// 执行回收次数（服务端 v4.9.15）：executing 超
  /// 10 分钟未完成被服务端回收回 pending 的次数；
  /// 旧服务端缺失时按 0 兼容，不展示回收提示。
  final int recoveredCount;

  /// 最近一次回收时刻（服务端 v4.9.15，旧服务端
  /// 缺失为 null）。
  final DateTime? lastRecoveredAt;

  const AiActionCard({
    this.id = 0,
    this.conversationId = 0,
    this.visitorMessageId = 0,
    this.actionType = 'create_ticket',
    this.actionLabel = '',
    this.customerInfoFields = const [],
    this.status = 'pending',
    this.queryStatus = '',
    this.toolKind = '',
    this.toolName = '',
    this.queryKind = '',
    this.maskedOrderNo = '',
    this.maskedTrackingNo = '',
    this.resultSummary = '',
    this.paramSummary = '',
    this.basis = '',
    this.riskNote = '',
    this.sourceType = 'local_rule',
    this.sourceLabel = '',
    this.origin = 'visitor_message',
    this.originLabel = '',
    this.sourceMessageId = 0,
    this.decidedBy = '',
    this.decidedAt,
    this.executedResult = '',
    this.failureReason = '',
    this.createdAt,
    this.recoveredCount = 0,
    this.lastRecoveredAt,
  });

  factory AiActionCard.fromJson(Map<String, dynamic> json) {
    // origin 缺失时认 sourceType（服务端同口径：
    // sourceType=image_ocr 即图片识别卡），再缺失
    // 默认访客消息，旧服务端不误标图片识别。
    final originRaw = asString(json['origin']);
    final sourceTypeRaw = asString(json['sourceType'], 'local_rule');
    final origin = originRaw.isNotEmpty
        ? originRaw
        : (sourceTypeRaw == 'image_ocr' ? 'image_ocr' : 'visitor_message');
    return AiActionCard(
      id: asInt(json['id']),
      conversationId: asInt(json['conversationId']),
      visitorMessageId: asInt(json['visitorMessageId']),
      actionType: asString(json['actionType'], 'create_ticket'),
      actionLabel: asString(json['actionLabel']),
      customerInfoFields: asMapList(
        json['customerInfoFields'],
      ).map(CustomerInfoField.fromJson).toList(),
      status: asString(json['status'], 'pending'),
      queryStatus: asString(json['queryStatus']),
      toolKind: asString(json['toolKind']),
      toolName: asString(json['toolName']),
      queryKind: asString(json['queryKind']),
      maskedOrderNo: asString(json['maskedOrderNo']),
      maskedTrackingNo: asString(json['maskedTrackingNo']),
      resultSummary: asString(json['resultSummary']),
      paramSummary: asString(json['paramSummary']),
      basis: asString(json['basis']),
      riskNote: asString(json['riskNote']),
      sourceType: sourceTypeRaw,
      sourceLabel: asString(json['sourceLabel']),
      origin: origin,
      originLabel: asString(json['originLabel']),
      sourceMessageId: asInt(json['sourceMessageId']),
      decidedBy: asString(json['decidedBy']),
      decidedAt: asDateTime(json['decidedAt']),
      executedResult: asString(json['executedResult']),
      failureReason: asString(json['failureReason']),
      createdAt: asDateTime(json['createdAt']),
      recoveredCount: asInt(json['recoveredCount']),
      lastRecoveredAt: asDateTime(json['lastRecoveredAt']),
    );
  }

  bool get isPending => status == 'pending';

  /// 是否记客户信息卡（服务端 v4.9.14）。
  bool get isRecordCustomerInfo => actionType == 'record_customer_info';

  /// 是否查订单物流只读卡（服务端 v4.9.16）。
  bool get isQueryOrderLogistics => actionType == 'query_order_logistics';

  /// 是否图片识别卡（服务端 v4.9.17 origin=image_ocr，
  /// 或 sourceType=image_ocr）：识别文字经本地规则
  /// 提议，写动作仍待客服确认、只读卡仍只读，
  /// 确认/拒绝口径与访客文本卡一致。
  bool get isImageOcr => origin == 'image_ocr' || sourceType == 'image_ocr';

  /// 来源中文名：服务端 originLabel 优先，缺失按
  /// origin 兜底（图片识别/访客消息）。
  String get displayOriginLabel =>
      originLabel.isNotEmpty ? originLabel : (isImageOcr ? '图片识别' : '访客消息');

  /// 关联图片消息编号：sourceMessageId 优先，
  /// 缺失（0）时认 visitorMessageId。
  int get linkedImageMessageId =>
      sourceMessageId > 0 ? sourceMessageId : visitorMessageId;

  /// 图片识别来源徽标一行（如「图片识别 · 关联图片
  /// 消息 #31」）；访客文本卡为空不展示徽标。
  String get originBadgeLine =>
      isImageOcr ? '图片识别 · 关联图片消息 #$linkedImageMessageId' : '';

  /// 是否只读卡（查工单状态/查订单物流）：系统已直接
  /// 执行或已失败，客服不可确认/拒绝（服务端对只读卡
  /// confirm/reject 明确报错），界面不给确认/拒绝按钮，
  /// 绝不误调 confirmAiActionCard/rejectAiActionCard。
  bool get isReadOnly =>
      isQueryOrderLogistics || actionType == 'query_ticket_status';

  /// 是否可由客服确认/拒绝：仅待确认的写动作卡。
  bool get canDecide => isPending && !isReadOnly;

  /// 查订单物流结局中文（服务端 v4.9.16 queryStatus）：
  /// 成功/失败/未配置/缺单号/限流/重复；未知原值照单
  /// 展示，空串（其它动作/旧服务端）为空。
  String get queryStatusLabel => switch (queryStatus) {
    'success' => '成功',
    'failure' => '失败',
    'not_configured' => '未配置',
    'missing_param' => '缺单号',
    'rate_limited' => '限流',
    'duplicate' => '重复',
    _ => queryStatus,
  };

  /// 工具类型中文：http 为网页接口工具、mcp 为 MCP
  /// 工具、none 为未用工具；未知原值照单展示。
  String get toolKindLabel => switch (toolKind) {
    'http' => '网页接口工具（HTTP）',
    'mcp' => 'MCP 工具',
    'none' => '未用工具',
    _ => toolKind,
  };

  /// 工具一行：类型 + 名称（如「MCP 工具：订单
  /// MCP/query_logistics」）；未用工具明示未用。
  String get toolDisplayLine {
    if (toolKind == 'none') return '工具：未用工具';
    if (toolKindLabel.isEmpty) {
      return toolName.isEmpty ? '' : '工具：$toolName';
    }
    return toolName.isEmpty
        ? '工具：$toolKindLabel'
        : '工具：$toolKindLabel「$toolName」';
  }

  /// 查询类型中文：查订单/查物流/查订单与物流。
  String get queryKindLabel => switch (queryKind) {
    'order' => '查订单',
    'logistics' => '查物流',
    'order_logistics' => '查订单与物流',
    _ => queryKind,
  };

  /// 脱敏单号一行（原文永不下发）：订单号/运单号
  /// 有哪个展示哪个，均无时为空。
  String get maskedNumbersLine => [
    if (maskedOrderNo.isNotEmpty) '订单号 $maskedOrderNo',
    if (maskedTrackingNo.isNotEmpty) '运单号 $maskedTrackingNo',
  ].join(' · ');

  /// 只读卡说明：已执行/已失败均无需客服确认，失败
  /// 可请访客补单号或稍后重试（由访客重新发送触发）。
  String get readOnlyNote {
    if (!isReadOnly) return '';
    if (isQueryOrderLogistics && status == 'failed') {
      return '只读查询已失败，无需客服确认；'
          '可请访客补充单号或稍后重新发送重试。';
    }
    return '只读查询已由系统直接执行，无需客服确认。';
  }

  /// 待确认卡确认按钮文案：记客户信息为「确认记入
  /// 资料」，其它写动作为「确认执行」。
  String get confirmButtonLabel => isRecordCustomerInfo ? '确认记入资料' : '确认执行';

  /// 待确认卡拒绝按钮文案：记客户信息为「拒绝（不
  /// 记入）」，其它写动作为「拒绝（不执行）」。
  String get rejectButtonLabel => isRecordCustomerInfo ? '拒绝（不记入）' : '拒绝（不执行）';

  /// 动作中文名：优先服务端 actionLabel，缺失时按类型兜底。
  String get displayLabel => actionLabel.isNotEmpty
      ? actionLabel
      : switch (actionType) {
          'create_ticket' => '建工单',
          'add_tags' => '打标签',
          'query_ticket_status' => '查工单状态',
          'record_customer_info' => '记客户信息',
          'query_order_logistics' => '查订单物流',
          _ => actionType,
        };

  String get statusLabel => switch (status) {
    'pending' => '待客服确认',
    'executing' => '执行中',
    'executed' => '已执行',
    'rejected' => '已拒绝',
    'failed' => '查询失败',
    _ => status,
  };

  /// 来源标注：服务端原话优先，缺失时如实兜底不冒充
  /// AI 生成（图片卡兜底明示 OCR Webhook 识别文字、
  /// 本地规则提议）。
  String get displaySourceLabel => sourceLabel.isNotEmpty
      ? sourceLabel
      : (isImageOcr
            ? '图片识别（OCR Webhook 识别文字，本地规则提议，非 AI 生成）'
            : '本地规则识别（非 AI 生成）');

  /// 是否曾被服务端回收（executing 超时回待确认）。
  bool get hasRecovery => recoveredCount > 0;

  /// 回收提示（不含时刻，时刻由界面按本地时区拼）：
  /// 明示执行超时被回收回待确认、可重新确认或拒绝，
  /// 不冒充执行成功。
  String get recoveryLabel => hasRecovery
      ? '曾因执行超时被服务端回收 $recoveredCount 次'
            '（已回待确认，可重新确认或拒绝）'
      : '';
}

/// 动作卡列表（默认只列待确认，status=all 含已处理）。
class AiActionCardPage {
  final List<AiActionCard> items;
  final int pendingCount;
  final String note;

  const AiActionCardPage({
    this.items = const [],
    this.pendingCount = 0,
    this.note = '',
  });

  factory AiActionCardPage.fromJson(Map<String, dynamic> json) =>
      AiActionCardPage(
        items: asMapList(json['items']).map(AiActionCard.fromJson).toList(),
        pendingCount: asInt(json['pendingCount']),
        note: asString(json['note']),
      );
}
