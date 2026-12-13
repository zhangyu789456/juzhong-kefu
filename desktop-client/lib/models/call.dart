/// 通话模型（API.md §2.5 callOut，§3.14）。
///
/// WebRTC 点对点通话，信令经服务端动作轮询交换，不用 WebSocket。
/// Flutter 端需自行实现 WebRTC（getUserMedia、PeerConnection、ICE），
/// 服务端只负责信令中转与状态机。
library;

import 'json_helpers.dart';

/// 通话（callOut）。
class CallSession {
  final int id;
  final int conversationId;

  /// 类型：voice / video。
  final String type;

  /// 发起方角色：visitor / agent。
  final String callerRole;
  final String callerName;
  final String calleeName;

  /// 状态：ringing / accepted / rejected / missed / ended。
  final String status;

  /// 接听时刻（可空：未接听时为 null）。
  final DateTime? startedAt;
  final DateTime? endedAt;

  /// 通话时长（秒）。
  final int durationSeconds;
  final DateTime? createdAt;

  const CallSession({
    required this.id,
    required this.conversationId,
    this.type = 'voice',
    this.callerRole = 'agent',
    this.callerName = '',
    this.calleeName = '',
    this.status = 'ringing',
    this.startedAt,
    this.endedAt,
    this.durationSeconds = 0,
    this.createdAt,
  });

  bool get isRinging => status == 'ringing';
  bool get isActive => status == 'accepted';
  bool get isEnded =>
      status == 'ended' || status == 'rejected' || status == 'missed';

  factory CallSession.fromJson(Map<String, dynamic> json) {
    return CallSession(
      id: asInt(json['id']),
      conversationId: asInt(json['conversationId']),
      type: asString(json['type'], 'voice'),
      callerRole: asString(json['callerRole'], 'agent'),
      callerName: asString(json['callerName']),
      calleeName: asString(json['calleeName']),
      status: asString(json['status'], 'ringing'),
      startedAt: asDateTime(json['startedAt']),
      endedAt: asDateTime(json['endedAt']),
      durationSeconds: asInt(json['durationSeconds']),
      createdAt: asDateTime(json['createdAt']),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'conversationId': conversationId,
    'type': type,
    'callerRole': callerRole,
    'callerName': callerName,
    'calleeName': calleeName,
    'status': status,
    'startedAt': dateTimeToJson(startedAt),
    'endedAt': dateTimeToJson(endedAt),
    'durationSeconds': durationSeconds,
    'createdAt': dateTimeToJson(createdAt),
  };
}

/// 通话信令（sendCallSignal / getCallSignals 返回的 signal 项）。
/// kind: offer / answer / ice-candidate / bye；
/// payload 为 SDP/ICE 的 JSON 文本，服务端不解析、只透传。
class CallSignal {
  final int id;

  /// 通话 id。
  final int sessionId;

  /// 发送方：visitor / agent。
  final String sender;
  final String kind;
  final String payload;
  final DateTime? createdAt;

  const CallSignal({
    required this.id,
    required this.sessionId,
    this.sender = '',
    this.kind = '',
    this.payload = '',
    this.createdAt,
  });

  factory CallSignal.fromJson(Map<String, dynamic> json) {
    return CallSignal(
      id: asInt(json['id']),
      sessionId: asInt(json['sessionId']),
      sender: asString(json['sender']),
      kind: asString(json['kind']),
      payload: asString(json['payload']),
      createdAt: asDateTime(json['createdAt']),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'sessionId': sessionId,
    'sender': sender,
    'kind': kind,
    'payload': payload,
    'createdAt': dateTimeToJson(createdAt),
  };
}
