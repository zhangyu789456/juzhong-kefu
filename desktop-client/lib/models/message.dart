/// 消息模型（API.md §2.3 msgOut；客户端 v0.33.0 候选
/// 对齐服务端 v4.9.17 候选「看图片办事安全版」图片
/// 识别摘要字段 ocrSummary/ocrSourceLabel/
/// ocrHighlights/ocrActionCardIds；v0.34.0 候选对齐
/// 服务端 v4.9.18 双向实时互译字段
/// translationOriginalBody/translationSourceLocale/
/// translationTargetLocale/machineTranslated，旧服务
/// 端缺失按空字符串/false 兼容）。
library;

import 'json_helpers.dart';

/// 消息（msgOut）。
class Message {
  final int id;
  final int conversationId;

  /// 发送方：visitor / ai / agent / system。
  final String sender;

  /// 正文；图片消息为 [图片]、表情为 [表情]。
  final String body;

  /// 类型：text / image（含表情）/ file / voice。
  final String kind;

  /// 文件/语音消息：文件名、大小、签名下载/播放地址、语音时长。
  final String fileName;
  final int fileSize;
  final String fileUrl;
  final int voiceDurationSec;

  /// 图片地址：blobs 可访问地址，或表情 "sticker:<表情名>"；
  /// 文本消息为空串。
  final String imageUrl;

  /// 送达状态：sent / failed。
  final String deliveryStatus;

  /// 未送达原因（如内容被拦截），送达时为空串。
  final String failureReason;

  /// AI 回答依据（如“知识库：退款政策”），无命中为空串。
  final String sourceRef;

  /// 命中的敏感词，多个用“、”分隔。
  final String sensitiveHits;

  /// 访客图片文字提取（OCR Webhook）：提取文字与状态
  /// （空/skipped/disabled/not_configured/pending/done/
  /// failed）；未配置时为空，不编造文字。
  final String ocrText;
  final String ocrStatus;

  /// 图片识别时刻（服务端 ocrAt，旧服务端/未识别为 null）。
  final DateTime? ocrAt;

  /// 图片识别摘要（服务端 v4.9.17）：脱敏要点（未配置/
  /// 失败时为如实文案，含「未配置图片识别，请人工查看
  /// 原图」）；只对管理员/接待客服/无接待人公共池下发，
  /// 非接待客服与访客恒为空，客户端恒空不展示。
  final String ocrSummary;

  /// 识别来源标注（服务端 v4.9.17）：
  /// 「OCR Webhook」|「未配置」| 空串。
  final String ocrSourceLabel;

  /// 关键字段脱敏高亮（服务端 v4.9.17，如订单号
  /// JZ****17、手机号 138****8517；原文不进摘要）。
  final List<String> ocrHighlights;

  /// 关联图片识别动作卡编号（服务端 v4.9.17，
  /// origin=image_ocr 的卡；无卡为空数组）。
  final List<int> ocrActionCardIds;

  /// 实时互译原文（服务端 v4.9.18）：machineTranslated
  /// 时 body 为译文、本字段为原文（访客消息原文或客服
  /// 回复原文），界面标注「机器翻译」并可切换查看；
  /// 未翻译/旧服务端为空串。
  final String translationOriginalBody;

  /// 互译源/目标语言代码（服务端 v4.9.18，如 ja→zh-CN；
  /// 未翻译/旧服务端为空串）。
  final String translationSourceLocale;
  final String translationTargetLocale;

  /// 正文为机器翻译译文（服务端 v4.9.18）。
  final bool machineTranslated;

  final DateTime? createdAt;

  const Message({
    required this.id,
    required this.conversationId,
    this.sender = '',
    this.body = '',
    this.kind = 'text',
    this.fileName = '',
    this.fileSize = 0,
    this.fileUrl = '',
    this.voiceDurationSec = 0,
    this.imageUrl = '',
    this.deliveryStatus = 'sent',
    this.failureReason = '',
    this.sourceRef = '',
    this.sensitiveHits = '',
    this.ocrText = '',
    this.ocrStatus = '',
    this.ocrAt,
    this.ocrSummary = '',
    this.ocrSourceLabel = '',
    this.ocrHighlights = const [],
    this.ocrActionCardIds = const [],
    this.translationOriginalBody = '',
    this.translationSourceLocale = '',
    this.translationTargetLocale = '',
    this.machineTranslated = false,
    this.createdAt,
  });

  /// 是否为图片/表情消息。
  bool get isImage => kind == 'image';
  bool get isFile => kind == 'file';
  bool get isVoice => kind == 'voice';

  /// 是否为小聚表情（imageUrl 以 "sticker:" 开头）。
  bool get isSticker => imageUrl.startsWith('sticker:');

  /// 表情名（isSticker 时有效，如 "happy"）。
  String get stickerName =>
      isSticker ? imageUrl.substring('sticker:'.length) : '';

  /// 是否发送失败（可 retryMessage 重试）。
  bool get isFailed => deliveryStatus == 'failed';

  /// 是否有服务端下发的图片识别摘要（v4.9.17）：
  /// 非接待客服/访客服务端恒空、旧服务端缺失亦空，
  /// 两种情况都不展示摘要区（旧口径 ocrText/ocrStatus
  /// 文案兜底见消息气泡）。
  bool get hasOcrSummary =>
      ocrSummary.isNotEmpty ||
      ocrSourceLabel.isNotEmpty ||
      ocrHighlights.isNotEmpty ||
      ocrActionCardIds.isNotEmpty;

  /// 图片识别未配置/未启用（摘要明示请人工查看原图，
  /// 不编造识别结果）。
  bool get isOcrNotConfigured =>
      ocrStatus == 'disabled' || ocrStatus == 'not_configured';

  /// 识别失败（可重新提取，复用 extractImageText 入口）。
  bool get isOcrFailed => ocrStatus == 'failed';

  /// 可重新提取：失败/未配置/未启用时给入口；
  /// 识别中（pending）与已完成（done）不给，避免
  /// 重复调用 OCR Webhook 烧成本（服务端另有限流）。
  bool get canReExtractOcr => isOcrFailed || isOcrNotConfigured;

  /// 是否机器翻译译文消息（服务端 v4.9.18）：标注
  /// 「机器翻译」，原文可切换查看。旧服务端缺失
  /// machineTranslated 时恒 false，不误标。
  bool get hasMachineTranslation => machineTranslated;

  /// 是否可查看互译原文（有原文且与译文正文不同）。
  bool get hasTranslationOriginal =>
      translationOriginalBody.isNotEmpty && translationOriginalBody != body;

  /// 关联动作卡编号一行（如「已生成图片识别动作卡
  /// 2 张（编号 11、12），写动作待客服在上方动作卡区
  /// 确认才执行。」）；无卡为空。
  String get ocrActionCardsLine => ocrActionCardIds.isEmpty
      ? ''
      : '已生成图片识别动作卡 ${ocrActionCardIds.length} 张'
            '（编号 ${ocrActionCardIds.join('、')}），'
            '写动作待客服在上方动作卡区确认才执行。';

  factory Message.fromJson(Map<String, dynamic> json) {
    return Message(
      id: asInt(json['id']),
      conversationId: asInt(json['conversationId']),
      sender: asString(json['sender']),
      body: asString(json['body']),
      kind: asString(json['kind'], 'text'),
      fileName: asString(json['fileName']),
      fileSize: asInt(json['fileSize']),
      fileUrl: asString(json['fileUrl']),
      voiceDurationSec: asInt(json['voiceDurationSec']),
      imageUrl: asString(json['imageUrl']),
      deliveryStatus: asString(json['deliveryStatus'], 'sent'),
      failureReason: asString(json['failureReason']),
      sourceRef: asString(json['sourceRef']),
      sensitiveHits: asString(json['sensitiveHits']),
      ocrText: asString(json['ocrText']),
      ocrStatus: asString(json['ocrStatus']),
      ocrAt: asDateTime(json['ocrAt']),
      ocrSummary: asString(json['ocrSummary']),
      ocrSourceLabel: asString(json['ocrSourceLabel']),
      ocrHighlights: asStringList(json['ocrHighlights']),
      ocrActionCardIds: json['ocrActionCardIds'] is List
          ? (json['ocrActionCardIds'] as List).map(asInt).toList()
          : const [],
      translationOriginalBody: asString(json['translationOriginalBody']),
      translationSourceLocale: asString(json['translationSourceLocale']),
      translationTargetLocale: asString(json['translationTargetLocale']),
      machineTranslated: asBool(json['machineTranslated']),
      createdAt: asDateTime(json['createdAt']),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'conversationId': conversationId,
    'sender': sender,
    'body': body,
    'kind': kind,
    'fileName': fileName,
    'fileSize': fileSize,
    'fileUrl': fileUrl,
    'voiceDurationSec': voiceDurationSec,
    'imageUrl': imageUrl,
    'deliveryStatus': deliveryStatus,
    'failureReason': failureReason,
    'sourceRef': sourceRef,
    'sensitiveHits': sensitiveHits,
    'ocrText': ocrText,
    'ocrStatus': ocrStatus,
    'ocrAt': dateTimeToJson(ocrAt),
    'ocrSummary': ocrSummary,
    'ocrSourceLabel': ocrSourceLabel,
    'ocrHighlights': ocrHighlights,
    'ocrActionCardIds': ocrActionCardIds,
    'translationOriginalBody': translationOriginalBody,
    'translationSourceLocale': translationSourceLocale,
    'translationTargetLocale': translationTargetLocale,
    'machineTranslated': machineTranslated,
    'createdAt': dateTimeToJson(createdAt),
  };
}
