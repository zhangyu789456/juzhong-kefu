/// 话术模型（API.md §3.9）。
library;

import 'json_helpers.dart';

/// 话术（listPhrases 返回项）。
/// 只返回团队话术 + 本人个人话术，他人个人话术不可见、不可改、不可删
/// （服务端按 owner 校验）。
class Phrase {
  final int id;
  final String title;
  final String body;
  final String category;

  /// 范围：team 团队 / personal 个人。
  final String scope;

  /// 个人话术的归属客服名；团队话术为空串。
  final String owner;
  final bool isDemo;

  const Phrase({
    required this.id,
    this.title = '',
    this.body = '',
    this.category = '通用',
    this.scope = 'team',
    this.owner = '',
    this.isDemo = false,
  });

  bool get isPersonal => scope == 'personal';

  factory Phrase.fromJson(Map<String, dynamic> json) {
    return Phrase(
      id: asInt(json['id']),
      title: asString(json['title']),
      body: asString(json['body']),
      category: asString(json['category'], '通用'),
      scope: asString(json['scope'], 'team'),
      owner: asString(json['owner']),
      isDemo: asBool(json['isDemo']),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'title': title,
    'body': body,
    'category': category,
    'scope': scope,
    'owner': owner,
    'isDemo': isDemo,
  };
}
