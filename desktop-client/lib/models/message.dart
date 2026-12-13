/// 消息模型（API.md §2.3 msgOut）。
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

  /// 类型：text / image（含表情）。
  final String kind;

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

  final DateTime? createdAt;

  const Message({
    required this.id,
    required this.conversationId,
    this.sender = '',
    this.body = '',
    this.kind = 'text',
    this.imageUrl = '',
    this.deliveryStatus = 'sent',
    this.failureReason = '',
    this.sourceRef = '',
    this.sensitiveHits = '',
    this.createdAt,
  });

  /// 是否为图片/表情消息。
  bool get isImage => kind == 'image';

  /// 是否为小聚表情（imageUrl 以 "sticker:" 开头）。
  bool get isSticker => imageUrl.startsWith('sticker:');

  /// 表情名（isSticker 时有效，如 "happy"）。
  String get stickerName =>
      isSticker ? imageUrl.substring('sticker:'.length) : '';

  /// 是否发送失败（可 retryMessage 重试）。
  bool get isFailed => deliveryStatus == 'failed';

  factory Message.fromJson(Map<String, dynamic> json) {
    return Message(
      id: asInt(json['id']),
      conversationId: asInt(json['conversationId']),
      sender: asString(json['sender']),
      body: asString(json['body']),
      kind: asString(json['kind'], 'text'),
      imageUrl: asString(json['imageUrl']),
      deliveryStatus: asString(json['deliveryStatus'], 'sent'),
      failureReason: asString(json['failureReason']),
      sourceRef: asString(json['sourceRef']),
      sensitiveHits: asString(json['sensitiveHits']),
      createdAt: asDateTime(json['createdAt']),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'conversationId': conversationId,
    'sender': sender,
    'body': body,
    'kind': kind,
    'imageUrl': imageUrl,
    'deliveryStatus': deliveryStatus,
    'failureReason': failureReason,
    'sourceRef': sourceRef,
    'sensitiveHits': sensitiveHits,
    'createdAt': dateTimeToJson(createdAt),
  };
}
