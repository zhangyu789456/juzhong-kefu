/// 访客通话令牌存储（visitorToken，与 sessionToken 是两套独立凭证，
/// 不要混用，见 API.md §1.5）。
///
/// - 签发：visitorStart（访客开启新对话时）返回 {id, visitorToken}；
///   老对话用 getVisitorToken 补发，已有有效令牌时拒绝重复领取。
/// - 形态：明文只在签发响应里返回一次；库里只存 SHA-256 哈希；
///   与单个对话绑定，7 天过期。
/// - 传递：通话类动作的 args.visitorToken 字段。
/// - 校验优先级：令牌优先于登录会话——访客端调用带了令牌就按访客
///   校验，避免同一浏览器已登录客服账号时把访客误判成客服。
///
/// Flutter 桌面端是客服侧：通话动作不传 visitorToken、只传
/// sessionToken。VisitorTokenStore 只在实现“访客端/嵌入式聊天”
/// 时才需要；桌面端客服流程中一般用不到，留作访客模式复用。
/// Web 端与对话 id 一起存 localStorage["juzhong-visitor-token"]
/// （JSON {conversationId, token}），只随对话创建/清除而写入/清除；
/// 本实现为内存版（进程内有效），访客模式如需跨启动持久化，
/// 可在外层把内容另存到持久存储后调用 [restore] 恢复。
library;

class VisitorTokenStore {
  final Map<int, String> _tokens = {};

  /// 保存某对话的访客通话令牌（与对话 id 绑定）。
  void save(int conversationId, String token) {
    if (token.isEmpty) return;
    _tokens[conversationId] = token;
  }

  /// 取某对话的令牌；没有时返回 null。
  String? get(int conversationId) => _tokens[conversationId];

  /// 是否持有某对话的有效令牌（仅判断本地是否存有，不调服务端校验）。
  bool has(int conversationId) {
    final token = _tokens[conversationId];
    return token != null && token.isNotEmpty;
  }

  /// 清除某对话的令牌（对话结束/重新开始对话时调用）。
  void clear(int conversationId) {
    _tokens.remove(conversationId);
  }

  /// 清除全部访客通话令牌。
  void clearAll() {
    _tokens.clear();
  }

  /// 从持久化恢复：{conversationId: token}。
  void restore(Map<int, String> entries) {
    _tokens
      ..clear()
      ..addAll(entries);
  }

  /// 导出当前全部绑定，供外层持久化（与 Web 端 localStorage 的
  /// JSON {conversationId, token} 结构对应，单对话场景只有一项）。
  Map<int, String> snapshot() => Map<int, String>.of(_tokens);
}
