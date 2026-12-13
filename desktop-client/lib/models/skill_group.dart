/// 技能组模型（API.md §2.9 skillGroupOut，§3.6）。
library;

import 'json_helpers.dart';

/// 技能组（skillGroupOut）。
class SkillGroup {
  final int id;
  final String name;
  final String description;

  /// 负责的问题类型，如“退款、退货、物流”。
  final String questionTypes;

  /// 组内客服姓名列表。
  final List<String> members;
  final DateTime? createdAt;

  const SkillGroup({
    required this.id,
    this.name = '',
    this.description = '',
    this.questionTypes = '',
    this.members = const [],
    this.createdAt,
  });

  factory SkillGroup.fromJson(Map<String, dynamic> json) {
    return SkillGroup(
      id: asInt(json['id']),
      name: asString(json['name']),
      description: asString(json['description']),
      questionTypes: asString(json['questionTypes']),
      members: asStringList(json['members']),
      createdAt: asDateTime(json['createdAt']),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'name': name,
    'description': description,
    'questionTypes': questionTypes,
    'members': members,
    'createdAt': dateTimeToJson(createdAt),
  };
}
