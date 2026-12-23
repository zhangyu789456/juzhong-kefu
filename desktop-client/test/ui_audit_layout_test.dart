/// 界面审计回归：登录/工作台/管理/工单/统计五页在窄宽窗口与
/// 放大字号下不得溢出（RenderFlex overflow 会以异常形式暴露）。
library;

import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:juzhong_kefu/api/actions.dart';
import 'package:juzhong_kefu/api/api_client.dart';
import 'package:juzhong_kefu/api/token_storage.dart';
import 'package:juzhong_kefu/config/app_config.dart';
import 'package:juzhong_kefu/theme/app_theme.dart';
import 'package:juzhong_kefu/ui/login_page.dart';
import 'package:juzhong_kefu/ui/management_page.dart';
import 'package:juzhong_kefu/ui/stats_page.dart';
import 'package:juzhong_kefu/ui/tickets_page.dart';
import 'package:juzhong_kefu/ui/workbench_page.dart';

class _FakeTokenStorage implements TokenStorage {
  @override
  Future<String?> readToken() async => 'test-token';
  @override
  Future<void> writeToken(String value) async {}
  @override
  Future<void> clearToken() async {}
}

http.Response _json(Object body) => http.Response.bytes(
  utf8.encode(jsonEncode(body)),
  200,
  headers: const {'content-type': 'application/json; charset=utf-8'},
);

JuzhongApi _api({bool error = false}) {
  final mock = MockClient((request) async {
    if (error) {
      return http.Response.bytes(
        utf8.encode(
          jsonEncode({'error': '服务器暂时不可用，请稍后重试；如持续失败请联系管理员检查网络与服务状态'}),
        ),
        500,
        headers: const {'content-type': 'application/json; charset=utf-8'},
      );
    }
    if (request.method == 'GET') {
      return _json({'ok': true, 'version': '4.9.8'});
    }
    final body = jsonDecode(request.body) as Map<String, dynamic>;
    final action = body['action'] as String? ?? '';
    // 列表类动作给空列表，其余给空对象，覆盖空状态渲染。
    final isList =
        action.startsWith('list') ||
        action.contains('List') ||
        action == 'getConversations' ||
        action == 'getTickets';
    return _json({'data': isList ? <dynamic>[] : <String, dynamic>{}});
  });
  return JuzhongApi(
    ApiClient(
      baseUrl: 'https://kefu.example.com',
      tokenStorage: _FakeTokenStorage(),
      httpClient: mock,
    ),
  );
}

const _sizes = [Size(760, 560), Size(1024, 700), Size(1600, 900)];

Future<void> _pumpAt(
  WidgetTester tester,
  Size size,
  Widget page, {
  double textScale = 1.0,
}) async {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1.0;
  addTearDown(tester.view.resetPhysicalSize);
  addTearDown(tester.view.resetDevicePixelRatio);
  await tester.pumpWidget(
    MaterialApp(
      theme: appTheme(),
      builder: (context, child) => MediaQuery(
        data: MediaQuery.of(
          context,
        ).copyWith(textScaler: TextScaler.linear(textScale)),
        child: child!,
      ),
      home: Scaffold(body: page),
    ),
  );
  for (var i = 0; i < 6; i++) {
    await tester.pump(const Duration(milliseconds: 60));
  }
  final ex = tester.takeException();
  if (ex != null) {
    debugPrint(
      'AUDIT-EXCEPTION size=$size scale=$textScale: '
      '${ex is FlutterError ? ex.toStringDeep() : ex}',
    );
  }
  expect(ex, isNull, reason: 'size=$size scale=$textScale');
  await tester.pumpWidget(const MaterialApp(home: SizedBox()));
  await tester.pump(const Duration(milliseconds: 60));
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  for (final size in _sizes) {
    testWidgets('登录页无溢出 $size', (tester) async {
      SharedPreferences.setMockInitialValues({});
      final config = await AppConfig.load();
      await _pumpAt(
        tester,
        size,
        LoginPage(config: config, onLoggedIn: () {}, onGoSetup: () {}),
      );
    });

    testWidgets('统计页空状态无溢出 $size', (tester) async {
      await _pumpAt(tester, size, StatsPage(api: _api(), isAdmin: true));
    });

    testWidgets('工单页空状态无溢出 $size', (tester) async {
      await _pumpAt(
        tester,
        size,
        TicketsPage(api: _api(), agentName: '客服小王', isAdmin: true),
      );
    });

    testWidgets('管理页无溢出 $size', (tester) async {
      await _pumpAt(
        tester,
        size,
        ManagementPage(api: _api(), isAdmin: true, agentName: '管理员'),
      );
    });

    testWidgets('工作台无溢出 $size', (tester) async {
      SharedPreferences.setMockInitialValues({});
      final config = await AppConfig.load();
      await _pumpAt(
        tester,
        size,
        WorkbenchPage(config: config, onLoggedOut: () {}, api: _api()),
      );
    });
  }

  testWidgets('窄窗放大字号 1.3 五页无溢出', (tester) async {
    SharedPreferences.setMockInitialValues({});
    final config = await AppConfig.load();
    const size = Size(900, 640);
    await _pumpAt(
      tester,
      size,
      LoginPage(config: config, onLoggedIn: () {}, onGoSetup: () {}),
      textScale: 1.3,
    );
    await _pumpAt(
      tester,
      size,
      StatsPage(api: _api(), isAdmin: true),
      textScale: 1.3,
    );
    await _pumpAt(
      tester,
      size,
      TicketsPage(api: _api(), agentName: '客服小王', isAdmin: true),
      textScale: 1.3,
    );
    await _pumpAt(
      tester,
      size,
      ManagementPage(api: _api(), isAdmin: true, agentName: '管理员'),
      textScale: 1.3,
    );
  });

  testWidgets('窄窗错误状态与超长名称无溢出', (tester) async {
    const size = Size(760, 560);
    await _pumpAt(
      tester,
      size,
      StatsPage(api: _api(error: true), isAdmin: true),
    );
    await _pumpAt(
      tester,
      size,
      TicketsPage(
        api: _api(error: true),
        agentName: '华东大区售后支持中心高级客服专员王小明',
        isAdmin: true,
      ),
    );
    await _pumpAt(
      tester,
      size,
      ManagementPage(
        api: _api(error: true),
        isAdmin: true,
        agentName: '华东大区售后支持中心系统管理员王小明',
      ),
    );
  });
}
