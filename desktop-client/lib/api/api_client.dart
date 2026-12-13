/// 聚众客服服务端 API 客户端：传输层。
///
/// 依据 ~/workspace/juzhong-team/flutter-desktop/API.md §1 传输契约：
/// - 唯一业务入口 POST {baseUrl}/actions，body 为
///   {"action": ..., "args": {...args, "sessionToken": ...}}，
///   sessionToken 为空时不带该字段（API.md §1.2：sessionToken 是 args
///   里的普通字段，不是 HTTP Header）。
/// - 成功返回体 {data: ...}，data 可能是 Map、List 或 null（§1.2），
///   故 [ApiClient.call] 返回 Future<dynamic> 而非 Map。
/// - 错误返回体 {error: "中文字符串"}，HTTP 状态码一般为 500，
///   参数校验失败形如 "参数校验失败: ..."（§1.2）。
/// - GET {baseUrl}/health 返回 {ok, version, llm}（§1.3）；历史上
///   曾出现 /health 返回 HTML（Nginx 未代理到后端）的情况，因此
///   必须按“返回不是 JSON / ok 不为 true”判失败，不要只看 HTTP 200。
library;

import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;

import 'token_storage.dart';

/// 服务端业务异常。
///
/// [message] 为服务端返回的中文 error 字符串，可直接展示给用户
/// （例如“请先登录”、“登录已过期，请重新登录”）。
class ApiException implements Exception {
  /// 服务端返回的中文错误字符串；网络/解析等本地失败时为本地文案。
  final String message;

  /// HTTP 状态码；本地失败（网络不可达、超时、响应非 JSON 等）时为 null。
  final int? statusCode;

  const ApiException(this.message, [this.statusCode]);

  /// 是否为“需要重新登录”类错误（调用方据此跳回登录页）。
  ///
  /// 覆盖 API.md §1.4 的失效情形文案：无 token（请先登录）、会话不
  /// 存在/过期（登录已过期/会话已过期）、账号不存在、账号被停用、
  /// 以及无权限。HTTP 401 同样视为鉴权错误。
  /// 注意：“只有管理员可以进行此操作”是角色不足（用户已登录，
  /// 只是非管理员），不是会话失效，故不属于此类，调用方应直接
  /// 展示该文案而非登出；“首次登录请先修改初始密码”同理，
  /// 调用方应引导改密而非直接登出。
  bool get isAuthError {
    if (statusCode == 401) return true;
    const markers = <String>[
      '未登录',
      '请先登录',
      '会话已过期',
      '登录已过期',
      '账号不存在',
      '账号已被停用',
      '无权限',
    ];
    return markers.any(message.contains);
  }

  @override
  String toString() =>
      'ApiException($message${statusCode == null ? '' : ', HTTP $statusCode'})';
}

/// GET /health 的解析结果（API.md §1.3）。
class HealthInfo {
  /// 服务是否健康。
  final bool ok;

  /// 服务端版本号（如 "1.5.0" 部署包 / "1.7.0" 源码）。
  final String version;

  /// 大模型是否已配置；为 false 时 AI 走知识库关键词匹配 + 转人工降级。
  /// 部署包 /health 返回该字段；若服务端未返回则默认为 false。
  final bool llm;

  const HealthInfo({
    required this.ok,
    required this.version,
    required this.llm,
  });

  factory HealthInfo.fromJson(Map<String, dynamic> json) {
    return HealthInfo(
      ok: json['ok'] == true,
      version: json['version'] is String ? json['version'] as String : '',
      llm: json['llm'] == true,
    );
  }

  Map<String, dynamic> toJson() => {'ok': ok, 'version': version, 'llm': llm};
}

/// 聚众客服 API 客户端。
class ApiClient {
  /// 服务器地址，如 https://kefu.example.com；末尾斜杠会被去掉。
  /// 不写死域名、不写死端口，由用户首次启动时填写并做 /health 校验。
  final String baseUrl;

  /// 令牌存取（注入的接口，见 token_storage.dart）。
  final TokenStorage tokenStorage;

  /// 可注入的 http.Client，便于测试时用 MockClient；不传则新建。
  final http.Client _http;

  /// 单次请求超时：15 秒。
  static const Duration timeout = Duration(seconds: 15);

  ApiClient({
    required String baseUrl,
    required this.tokenStorage,
    http.Client? httpClient,
  }) : baseUrl = _normalizeBaseUrl(baseUrl),
       _http = httpClient ?? http.Client();

  static String _normalizeBaseUrl(String url) {
    var u = url.trim();
    while (u.endsWith('/')) {
      u = u.substring(0, u.length - 1);
    }
    return u;
  }

  /// 调用一个服务端动作。
  ///
  /// POST $baseUrl/actions，body 为
  /// {"action": action, "args": {...args, "sessionToken": token}}，
  /// token 为空时不带 sessionToken 字段。Content-Type: application/json，
  /// 超时 15 秒。
  ///
  /// 成功返回 `data`（可能是 Map、List 或 null，见 API.md §1.2）。
  /// 失败抛 [ApiException]（含服务端中文 error 与 HTTP 状态码）。
  /// 注意：部分动作不抛错、改用返回值里的 ok:false + message 表示
  /// 业务失败（登录类、验证码类、checkUpdate 等），调用方须同时处理
  /// “HTTP 错误”和“ok:false”两种失败（API.md §1.2）。
  Future<dynamic> call(
    String action, [
    Map<String, dynamic> args = const {},
  ]) async {
    final token = await tokenStorage.readToken();
    final mergedArgs = Map<String, dynamic>.of(args);
    // args 里已显式传了 sessionToken 时以调用方为准，否则自动注入。
    if (!mergedArgs.containsKey('sessionToken')) {
      if (token != null && token.isNotEmpty) {
        mergedArgs['sessionToken'] = token;
      }
    }
    final uri = Uri.parse('$baseUrl/actions');
    http.Response response;
    try {
      response = await _http
          .post(
            uri,
            headers: const {'Content-Type': 'application/json'},
            body: jsonEncode({'action': action, 'args': mergedArgs}),
          )
          .timeout(timeout);
    } on TimeoutException {
      throw const ApiException('请求超时，请检查网络后重试');
    } on http.ClientException catch (e) {
      throw ApiException('网络请求失败：${e.message}');
    } catch (e) {
      if (e is ApiException) rethrow;
      throw ApiException('网络请求失败：$e');
    }
    return _decodeData(response);
  }

  /// GET $baseUrl/health，返回 {ok, version, llm}。
  ///
  /// 失败抛 [ApiException]，不伪造：返回不是 JSON、ok 不为 true、
  /// version 缺失时均抛错（API.md §1.3）。
  Future<HealthInfo> checkHealth() async {
    final uri = Uri.parse('$baseUrl/health');
    http.Response response;
    try {
      response = await _http.get(uri).timeout(timeout);
    } on TimeoutException {
      throw const ApiException('请求超时，请检查网络后重试');
    } on http.ClientException catch (e) {
      throw ApiException('网络请求失败：${e.message}');
    } catch (e) {
      if (e is ApiException) rethrow;
      throw ApiException('网络请求失败：$e');
    }
    if (response.statusCode != 200) {
      throw ApiException(
        '健康检查失败（HTTP ${response.statusCode}）',
        response.statusCode,
      );
    }
    dynamic decoded;
    try {
      decoded = jsonDecode(response.body);
    } catch (_) {
      // 历史上 /health 曾返回 HTML（Nginx 未代理到后端），按失败处理。
      throw const ApiException('健康检查失败：服务端未返回 JSON，请检查服务器地址与代理配置');
    }
    if (decoded is! Map<String, dynamic>) {
      throw const ApiException('健康检查失败：服务端返回格式不正确');
    }
    final info = HealthInfo.fromJson(decoded);
    if (!info.ok) {
      throw const ApiException('服务不健康，请稍后重试');
    }
    if (info.version.isEmpty) {
      throw const ApiException('健康检查失败：服务端未返回版本号');
    }
    return info;
  }

  /// 解析 /actions 响应：成功解一层 data；失败按 {error} 抛错。
  dynamic _decodeData(http.Response response) {
    dynamic decoded;
    try {
      decoded = jsonDecode(response.body);
    } catch (_) {
      throw ApiException(
        '响应解析失败（HTTP ${response.statusCode}）',
        response.statusCode,
      );
    }
    if (decoded is Map<String, dynamic> && decoded.containsKey('error')) {
      final err = decoded['error'];
      throw ApiException(
        err is String && err.isNotEmpty ? err : '请求失败',
        response.statusCode,
      );
    }
    if (response.statusCode != 200) {
      throw ApiException(
        '请求失败（HTTP ${response.statusCode}）',
        response.statusCode,
      );
    }
    if (decoded is Map<String, dynamic> && decoded.containsKey('data')) {
      return decoded['data'];
    }
    // 极少数情况下服务端可能直接返回数据本身；原样返回，不伪造结构。
    return decoded;
  }

  /// 关闭底层 http.Client（使用方在应用退出时调用）。
  void close() => _http.close();
}
