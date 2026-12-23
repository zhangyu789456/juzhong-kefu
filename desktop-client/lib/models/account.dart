/// 账号模型（API.md §2.1 accountOut）。
library;

import 'json_helpers.dart';

/// 账号（accountOut）。
class Account {
  /// 账号 id。
  final int id;

  /// 登录账号（手机号/邮箱/用户名，唯一）。
  final String username;

  /// 显示姓名（坐席姓名口径）。
  final String name;

  /// 绑定的手机号（可空串）。
  final String phone;

  /// 绑定的邮箱（可空串）。
  final String email;

  /// 角色：admin 管理员 / agent 普通客服。
  final String role;

  /// 是否启用。
  final bool enabled;

  /// 是否仍在用初始/默认密码，登录后须先改密。
  final bool mustChangePassword;

  /// 关联的坐席姓名。
  final String agentName;

  /// 第三方绑定渠道："" / wechat / qq，普通账号为空串。
  final String authProvider;

  /// 上次登录时间（可空）。
  final DateTime? lastLoginAt;

  /// 创建时间。
  final DateTime? createdAt;

  const Account({
    required this.id,
    required this.username,
    required this.name,
    this.phone = '',
    this.email = '',
    required this.role,
    this.enabled = true,
    this.mustChangePassword = false,
    this.agentName = '',
    this.authProvider = '',
    this.lastLoginAt,
    this.createdAt,
  });

  bool get isAdmin => role == 'admin';

  factory Account.fromJson(Map<String, dynamic> json) {
    return Account(
      id: asInt(json['id']),
      username: asString(json['username']),
      name: asString(json['name']),
      phone: asString(json['phone']),
      email: asString(json['email']),
      role: asString(json['role'], 'agent'),
      enabled: asBool(json['enabled'], true),
      mustChangePassword: asBool(json['mustChangePassword']),
      agentName: asString(json['agentName']),
      authProvider: asString(json['authProvider']),
      lastLoginAt: asDateTime(json['lastLoginAt']),
      createdAt: asDateTime(json['createdAt']),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'username': username,
    'name': name,
    'phone': phone,
    'email': email,
    'role': role,
    'enabled': enabled,
    'mustChangePassword': mustChangePassword,
    'agentName': agentName,
    'authProvider': authProvider,
    'lastLoginAt': dateTimeToJson(lastLoginAt),
    'createdAt': dateTimeToJson(createdAt),
  };
}

/// 成员列表项：accountOut + 在线状态字段（listAccounts 返回，API.md §3.2）。
class AccountMember extends Account {
  /// 在线状态：online / busy / offline / none。
  final String presence;

  /// 是否已登录（持有有效会话）。
  final bool loggedIn;

  /// 是否因输错密码过多被锁定。
  final bool locked;

  const AccountMember({
    required super.id,
    required super.username,
    required super.name,
    super.phone,
    super.email,
    required super.role,
    super.enabled,
    super.mustChangePassword,
    super.agentName,
    super.authProvider,
    super.lastLoginAt,
    super.createdAt,
    this.presence = 'none',
    this.loggedIn = false,
    this.locked = false,
  });

  factory AccountMember.fromJson(Map<String, dynamic> json) {
    final base = Account.fromJson(json);
    return AccountMember(
      id: base.id,
      username: base.username,
      name: base.name,
      phone: base.phone,
      email: base.email,
      role: base.role,
      enabled: base.enabled,
      mustChangePassword: base.mustChangePassword,
      agentName: base.agentName,
      authProvider: base.authProvider,
      lastLoginAt: base.lastLoginAt,
      createdAt: base.createdAt,
      presence: asString(json['presence'], 'none'),
      loggedIn: asBool(json['loggedIn']),
      locked: asBool(json['locked']),
    );
  }

  @override
  Map<String, dynamic> toJson() => {
    ...super.toJson(),
    'presence': presence,
    'loggedIn': loggedIn,
    'locked': locked,
  };
}

/// 成员操作记录（listAccountEvents 返回，API.md §3.2）。
class AccountEvent {
  final int id;
  final String actor;
  final String target;
  final String action;
  final String detail;
  final DateTime? createdAt;

  const AccountEvent({
    required this.id,
    this.actor = '',
    this.target = '',
    this.action = '',
    this.detail = '',
    this.createdAt,
  });

  factory AccountEvent.fromJson(Map<String, dynamic> json) {
    return AccountEvent(
      id: asInt(json['id']),
      actor: asString(json['actor']),
      target: asString(json['target']),
      action: asString(json['action']),
      detail: asString(json['detail']),
      createdAt: asDateTime(json['createdAt']),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'actor': actor,
    'target': target,
    'action': action,
    'detail': detail,
    'createdAt': dateTimeToJson(createdAt),
  };
}

/// 我的登录会话（v4.9.2 登录设备管理）：只列本人未过期
/// 会话，管理员与同事也看不到他人登录设备。id 只下发令牌
/// 哈希前缀、不能当令牌用；设备名由 User-Agent 推导、
/// IP 经代理/NAT 时可能是出口地址，只能作辨认线索。
class MySession {
  /// 会话标识（哈希前缀，下线时回传）。
  final String id;
  final bool current;
  final String ip;
  final String userAgent;
  final String deviceLabel;
  final DateTime? createdAt;
  final DateTime? lastSeenAt;
  final DateTime? expiresAt;

  const MySession({
    required this.id,
    this.current = false,
    this.ip = '',
    this.userAgent = '',
    this.deviceLabel = '',
    this.createdAt,
    this.lastSeenAt,
    this.expiresAt,
  });

  factory MySession.fromJson(Map<String, dynamic> json) => MySession(
    id: asString(json['id']),
    current: asBool(json['current']),
    ip: asString(json['ip']),
    userAgent: asString(json['userAgent']),
    deviceLabel: asString(json['deviceLabel']),
    createdAt: asDateTime(json['createdAt']),
    lastSeenAt: asDateTime(json['lastSeenAt']),
    expiresAt: asDateTime(json['expiresAt']),
  );
}
