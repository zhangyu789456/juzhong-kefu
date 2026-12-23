/// ApiClient 单元测试：用 http 的 MockClient 测 call 成功/失败、
/// health 解析、token 注入。不联网调真实服务器（没有可用的测试服务器）。
library;

import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import 'package:juzhong_kefu/api/api_client.dart';
import 'package:juzhong_kefu/api/token_storage.dart';

/// 测试用内存令牌存储（可预置 token，便于断言注入行为）。
class FakeTokenStorage implements TokenStorage {
  String? token;
  int readCount = 0;

  FakeTokenStorage([this.token]);

  @override
  Future<String?> readToken() async {
    readCount++;
    return token;
  }

  @override
  Future<void> writeToken(String value) async {
    token = value;
  }

  @override
  Future<void> clearToken() async {
    token = null;
  }
}

void main() {
  group('ApiClient.call', () {
    test('成功返回 data（Map）', () async {
      final mock = MockClient((request) async {
        expect(request.method, 'POST');
        expect(request.url.path, '/actions');
        expect(request.headers['Content-Type'], contains('application/json'));
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        expect(body['action'], 'listConversations');
        return http.Response(
          jsonEncode({
            'data': {
              'conversations': [
                {'id': 1, 'visitorName': '访客A', 'status': 'waiting'},
              ],
            },
          }),
          200,
          headers: {'content-type': 'application/json'},
        );
      });
      final storage = FakeTokenStorage();
      final client = ApiClient(
        baseUrl: 'https://kefu.example.com/',
        tokenStorage: storage,
        httpClient: mock,
      );
      final data = await client.call('listConversations', {'bucket': 'all'});
      expect(data, isA<Map<String, dynamic>>());
      expect((data as Map)['conversations'], hasLength(1));
      // baseUrl 末尾斜杠已被处理：请求应发到单斜杠路径。
      expect(client.baseUrl, 'https://kefu.example.com');
    });

    test('成功返回 data（List）与 null', () async {
      final mock = MockClient((request) async {
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        if (body['action'] == 'listSomething') {
          return http.Response(
            jsonEncode({
              'data': [1, 2, 3],
            }),
            200,
          );
        }
        return http.Response(jsonEncode({'data': null}), 200);
      });
      final client = ApiClient(
        baseUrl: 'https://kefu.example.com',
        tokenStorage: FakeTokenStorage(),
        httpClient: mock,
      );
      final list = await client.call('listSomething');
      expect(list, [1, 2, 3]);
      final nothing = await client.call('getNothing');
      expect(nothing, isNull);
    });

    test('失败：服务端中文 error 抛 ApiException（含状态码）', () async {
      final mock = MockClient((request) async {
        return http.Response(
          jsonEncode({'error': '请先登录'}),
          500,
          headers: {'content-type': 'application/json'},
        );
      });
      final client = ApiClient(
        baseUrl: 'https://kefu.example.com',
        tokenStorage: FakeTokenStorage(),
        httpClient: mock,
      );
      try {
        await client.call('listConversations');
        fail('应抛 ApiException');
      } on ApiException catch (e) {
        expect(e.message, '请先登录');
        expect(e.statusCode, 500);
        expect(e.isAuthError, isTrue);
      }
    });

    test('失败：过期类文案识别为 isAuthError', () async {
      for (final msg in [
        '登录已过期，请重新登录',
        '会话已过期，请重新登录',
        '账号已被停用，请联系管理员',
        '账号不存在，请重新登录',
      ]) {
        final mock = MockClient((request) async {
          return http.Response(
            jsonEncode({'error': msg}),
            500,
            headers: {'content-type': 'application/json'},
          );
        });
        final client = ApiClient(
          baseUrl: 'https://kefu.example.com',
          tokenStorage: FakeTokenStorage(),
          httpClient: mock,
        );
        try {
          await client.call('stats');
          fail('应抛 ApiException：$msg');
        } on ApiException catch (e) {
          expect(e.isAuthError, isTrue, reason: msg);
        }
      }
    });

    test('失败：非鉴权错误 isAuthError 为 false', () async {
      // “只有管理员可以进行此操作”是角色不足（用户已登录，只是非管理员），
      // 不是会话失效，不应跳回登录页，故 isAuthError 为 false。
      for (final msg in ['参数校验失败：bucket', '只有管理员可以进行此操作']) {
        final mock = MockClient((request) async {
          return http.Response(
            jsonEncode({'error': msg}),
            500,
            headers: {'content-type': 'application/json'},
          );
        });
        final client = ApiClient(
          baseUrl: 'https://kefu.example.com',
          tokenStorage: FakeTokenStorage(),
          httpClient: mock,
        );
        try {
          await client.call('listConversations', {'bucket': 'bad'});
          fail('应抛 ApiException：$msg');
        } on ApiException catch (e) {
          expect(e.message, msg);
          expect(e.isAuthError, isFalse, reason: msg);
        }
      }
    });

    test('失败：响应非 JSON 抛 ApiException（/health 曾返回 HTML 的同类情况）', () async {
      final mock = MockClient((request) async {
        return http.Response('<html>Not Found</html>', 200);
      });
      final client = ApiClient(
        baseUrl: 'https://kefu.example.com',
        tokenStorage: FakeTokenStorage(),
        httpClient: mock,
      );
      await expectLater(
        client.call('listConversations'),
        throwsA(isA<ApiException>()),
      );
    });

    test('token 注入：有 token 时带上 sessionToken', () async {
      late Map<String, dynamic> sentArgs;
      final mock = MockClient((request) async {
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        sentArgs = Map<String, dynamic>.from(body['args'] as Map);
        return http.Response(
          jsonEncode({
            'data': {'ok': true},
          }),
          200,
        );
      });
      final client = ApiClient(
        baseUrl: 'https://kefu.example.com',
        tokenStorage: FakeTokenStorage('tok-abc-123'),
        httpClient: mock,
      );
      await client.call('logout');
      expect(sentArgs['sessionToken'], 'tok-abc-123');
    });

    test('token 注入：无 token 时不带 sessionToken 字段', () async {
      late Map<String, dynamic> sentArgs;
      final mock = MockClient((request) async {
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        sentArgs = Map<String, dynamic>.from(body['args'] as Map);
        return http.Response(
          jsonEncode({
            'data': {'ok': true},
          }),
          200,
        );
      });
      final client = ApiClient(
        baseUrl: 'https://kefu.example.com',
        tokenStorage: FakeTokenStorage(),
        httpClient: mock,
      );
      await client.call('authStatus');
      expect(sentArgs.containsKey('sessionToken'), isFalse);
    });

    test('token 注入：调用方显式传的 sessionToken 不被覆盖', () async {
      late Map<String, dynamic> sentArgs;
      final mock = MockClient((request) async {
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        sentArgs = Map<String, dynamic>.from(body['args'] as Map);
        return http.Response(
          jsonEncode({
            'data': {'ok': true},
          }),
          200,
        );
      });
      final client = ApiClient(
        baseUrl: 'https://kefu.example.com',
        tokenStorage: FakeTokenStorage('stored-token'),
        httpClient: mock,
      );
      await client.call('getSession', {'sessionToken': 'explicit-token'});
      expect(sentArgs['sessionToken'], 'explicit-token');
    });
  });

  group('ApiClient.checkHealth', () {
    test('解析 ok/version/llm', () async {
      final mock = MockClient((request) async {
        expect(request.method, 'GET');
        expect(request.url.path, '/health');
        return http.Response(
          jsonEncode({'ok': true, 'version': '1.7.0', 'llm': false}),
          200,
        );
      });
      final client = ApiClient(
        baseUrl: 'https://kefu.example.com',
        tokenStorage: FakeTokenStorage(),
        httpClient: mock,
      );
      final health = await client.checkHealth();
      expect(health.ok, isTrue);
      expect(health.version, '1.7.0');
      expect(health.llm, isFalse);
    });

    test('ok=false 时抛错不伪造', () async {
      final mock = MockClient((request) async {
        return http.Response(
          jsonEncode({'ok': false, 'version': '1.7.0', 'llm': false}),
          200,
        );
      });
      final client = ApiClient(
        baseUrl: 'https://kefu.example.com',
        tokenStorage: FakeTokenStorage(),
        httpClient: mock,
      );
      expect(() => client.checkHealth(), throwsA(isA<ApiException>()));
    });

    test('返回 HTML（非 JSON）时抛错', () async {
      final mock = MockClient((request) async {
        return http.Response('<html>nginx</html>', 200);
      });
      final client = ApiClient(
        baseUrl: 'https://kefu.example.com',
        tokenStorage: FakeTokenStorage(),
        httpClient: mock,
      );
      expect(() => client.checkHealth(), throwsA(isA<ApiException>()));
    });

    test('HTTP 非 200 时抛错', () async {
      final mock = MockClient((request) async {
        return http.Response('Not Found', 404);
      });
      final client = ApiClient(
        baseUrl: 'https://kefu.example.com',
        tokenStorage: FakeTokenStorage(),
        httpClient: mock,
      );
      try {
        await client.checkHealth();
        fail('应抛 ApiException');
      } on ApiException catch (e) {
        expect(e.statusCode, 404);
      }
    });

    test('llm 字段缺失时默认为 false，不抛错', () async {
      final mock = MockClient((request) async {
        return http.Response(jsonEncode({'ok': true, 'version': '1.7.0'}), 200);
      });
      final client = ApiClient(
        baseUrl: 'https://kefu.example.com',
        tokenStorage: FakeTokenStorage(),
        httpClient: mock,
      );
      final health = await client.checkHealth();
      expect(health.llm, isFalse);
    });
  });
}
