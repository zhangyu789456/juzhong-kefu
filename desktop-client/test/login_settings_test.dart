/// 登录与设置 widget 测试：用 http 的 MockClient 测登录成功/失败/
/// 锁定提示、强制改密、注册/忘记密码、快捷登录、服务器设置检测、
/// 设置页分组/保存/成员/演示数据/账号安全。不联网调真实服务器。
library;

import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:juzhong_kefu/api/api_client.dart';
import 'package:juzhong_kefu/api/token_storage.dart';
import 'package:juzhong_kefu/config/app_config.dart';
import 'package:juzhong_kefu/models/models.dart';
import 'package:juzhong_kefu/state/auth_state.dart';
import 'package:juzhong_kefu/theme/app_theme.dart';
import 'package:juzhong_kefu/ui/login_page.dart';
import 'package:juzhong_kefu/ui/settings/local_preferences.dart';
import 'package:juzhong_kefu/ui/settings/settings_page.dart';
import 'package:juzhong_kefu/ui/settings/settings_widgets.dart';

/// 记录每次 /actions 调用的动作名与参数，便于断言。
class _CallLog {
  final List<(String, Map<String, dynamic>)> actions = [];
  final List<String> urls = [];
}

/// 构建 UTF-8 JSON 响应。
///
/// 注意：`http.Response(String)` 无 Content-Type 时默认 latin1 编码，
/// 含中文的 JSON 会抛 `Invalid argument (string): Contains invalid
/// characters`。mock 的中文 payload 很多，故一律用 bytes +
/// `application/json; charset=utf-8`。
http.Response _jsonResponse(Object body, int statusCode) {
  return http.Response.bytes(
    utf8.encode(jsonEncode(body)),
    statusCode,
    headers: const {'content-type': 'application/json; charset=utf-8'},
  );
}

/// 按动作名路由的 MockClient。
MockClient mockApi(
  Map<String, dynamic Function(Map<String, dynamic> args)> handlers,
  _CallLog log,
) {
  return MockClient((request) async {
    if (request.method == 'GET' && request.url.path == '/health') {
      log.urls.add(request.url.toString());
      final handler = handlers['__health__'];
      if (handler != null) {
        final result = handler(<String, dynamic>{});
        if (result is http.Response) return result;
        return _jsonResponse(result, 200);
      }
      return _jsonResponse({'ok': true, 'version': '1.7.0', 'llm': false}, 200);
    }
    final body = jsonDecode(request.body) as Map<String, dynamic>;
    final action = body['action'] as String? ?? '';
    final args = Map<String, dynamic>.from(body['args'] as Map? ?? {});
    log.actions.add((action, args));
    final handler = handlers[action];
    if (handler == null) {
      return _jsonResponse({'error': '未知动作：$action'}, 500);
    }
    final result = handler(args);
    if (result is http.Response) return result;
    if (result is Map<String, dynamic> && result.containsKey('__error__')) {
      return _jsonResponse({'error': result['__error__']}, 500);
    }
    return _jsonResponse({'data': result}, 200);
  });
}

Map<String, dynamic> _adminUser({bool mustChangePassword = false}) => {
  'id': 1,
  'username': 'admin',
  'name': '管理员',
  'phone': '13800000000',
  'email': 'admin@example.com',
  'role': 'admin',
  'enabled': true,
  'mustChangePassword': mustChangePassword,
  'agentName': '管理员',
  'authProvider': '',
};

Map<String, dynamic> _loginOk({bool mustChangePassword = false}) => {
  'ok': true,
  'sessionToken': 'tok-abc-123',
  'user': _adminUser(mustChangePassword: mustChangePassword),
  'message': '登录成功',
  'seatFull': false,
};

Map<String, dynamic> _authStatus({
  bool sms = false,
  bool email = false,
  bool wechatConfigured = false,
  bool qqConfigured = false,
  bool wechatEnabled = true,
  bool qqEnabled = true,
}) => {
  'brandName': '聚众客服',
  'defaultPasswordActive': false,
  'smsConfigured': sms,
  'emailConfigured': email,
  'wechatConfigured': wechatConfigured,
  'wechatAppId': wechatConfigured ? 'wx123' : '',
  'wechatRedirectUri': wechatConfigured ? 'https://kefu.example.com/login' : '',
  'quickLoginWechatEnabled': wechatEnabled,
  'quickLoginQqEnabled': qqEnabled,
  'qqConfigured': qqConfigured,
  'qqAppId': qqConfigured ? 'qq123' : '',
  'qqRedirectUri': qqConfigured ? 'https://kefu.example.com/login' : '',
};

Map<String, dynamic> _fullSettings() => {
  'brandName': '聚众客服',
  'welcome': '您好，我是智能客服小助手，有什么可以帮您？',
  'offlineMessage': '',
  'aiMode': 'always',
  'aiName': 'AI 客服',
  'widgetColor': '#2563eb',
  'quickButtons': ['怎么退款？', '查一下物流', '转人工客服'],
  'channels': [
    {'name': '网站', 'enabled': true},
    {'name': '公众号', 'enabled': true},
    {'name': '小程序', 'enabled': false},
    {'name': 'APP', 'enabled': true},
    {'name': '对话链接', 'enabled': true},
  ],
  'agents': [
    {
      'name': '管理员',
      'group': '',
      'online': true,
      'account': 'admin',
      'presence': 'online',
      'enabled': true,
      'capacity': 5,
    },
  ],
  'seatLimit': 5,
  'memberLevelNames': ['普通', '银卡', '金卡', '钻石卡'],
  'memberLevels': {},
  'assignStrategy': 'round_robin',
  'queueEnabled': true,
  'returningCustomerFirst': false,
  'lastAssignedAgent': '',
  'channelId': 'ch-1',
  'httpTools': [],
  'accountStatus': 'trial',
  'notifyVisit': true,
  'notifyMessage': true,
  'soundReminder': true,
  'avatarOverrides': {},
  'avatarUrls': {},
  'quickLoginWechatEnabled': true,
  'quickLoginQqEnabled': true,
  'wechatAppId': '',
  'hasWechatSecret': false,
  'wechatRedirectUri': '',
  'qqAppId': '',
  'hasQqAppKey': false,
  'qqRedirectUri': '',
  'accountPhone': '',
  'accountEmail': '',
  'hasAccountPassword': true,
  'twoFactorEnabled': false,
  'updateServerUrl': '',
  'updateChannel': 'stable',
  'updateAutoInstall': false,
  'updateInstanceId': 'inst-1',
  'updateBlacklist': [],
  'verifySmsUrl': '',
  'hasVerifySmsToken': false,
  'verifySmsTemplateId': '',
  'verifySmsSignName': '',
  'verifyEmailProvider': 'webhook',
  'verifyEmailUrl': '',
  'hasVerifyEmailToken': false,
  'verifyEmailFrom': '',
  'payProvider': 'none',
  'payMerchantId': '',
  'hasPayApiKey': false,
  'sla': {
    '低': {'firstResponseHours': 24, 'resolveHours': 72},
    '普通': {'firstResponseHours': 8, 'resolveHours': 24},
    '高': {'firstResponseHours': 4, 'resolveHours': 8},
    '紧急': {'firstResponseHours': 1, 'resolveHours': 4},
  },
  'occupancyTimeoutMinutes': 10,
};

Future<AppConfig> _loadConfig() async {
  SharedPreferences.setMockInitialValues({});
  return AppConfig.load();
}

AuthState _authWithMock(
  MockClient mock, {
  TokenStorage? persistent,
  TokenStorage? memory,
}) {
  return AuthState.create(
    baseUrl: 'https://kefu.example.com',
    httpClient: mock,
    persistentStorage: persistent ?? InMemoryTokenStorage(),
    memoryStorage: memory ?? InMemoryTokenStorage(),
  );
}

/// 先滚动到可见再点：登录页/设置页内容高于 600px 测试面时，直接 tap
/// 会打在屏幕外导致无反应。只 pump 一小段时间推进滚动动画，不用
/// pumpAndSettle（验证码冷却的周期定时器会让 pumpAndSettle 一直等）。
Future<void> _tap(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.pump(const Duration(milliseconds: 200));
  await tester.tap(finder);
}

/// 手动 pump 若干次（不使用 pumpAndSettle，避免验证码冷却定时器
/// 让 pumpAndSettle 一直等下去）。
Future<void> _pumpTimes(WidgetTester tester, [int n = 5]) async {
  for (var i = 0; i < n; i++) {
    await tester.pump(const Duration(milliseconds: 50));
  }
}

void main() {
  group('AuthState', () {
    test('handleAuthError：鉴权失败 true，角色不足 false', () async {
      final log = _CallLog();
      final auth = _authWithMock(mockApi({}, log));
      expect(auth.handleAuthError(const ApiException('请先登录')), isTrue);
      expect(
        auth.handleAuthError(const ApiException('登录已过期，请重新登录')),
        isTrue,
      );
      expect(
        auth.handleAuthError(const ApiException('只有管理员可以进行此操作')),
        isFalse,
      );
      expect(
        auth.handleAuthError(const ApiException('首次登录请先修改初始密码')),
        isFalse,
      );
    });

    test('loginWithPassword 成功后按 remember 存 token 并恢复账号', () async {
      final log = _CallLog();
      final persistent = InMemoryTokenStorage();
      final memory = InMemoryTokenStorage();
      final auth = _authWithMock(
        mockApi({
          'login': (_) => _loginOk(),
        }, log),
        persistent: persistent,
        memory: memory,
      );
      final result = await auth.loginWithPassword(
        account: 'admin',
        password: 'admin123456',
        remember: true,
      );
      expect(result.ok, isTrue);
      expect(await persistent.readToken(), 'tok-abc-123');
      expect(await memory.readToken(), isNull);
      expect(auth.currentAccount?.username, 'admin');
      expect(auth.isAdmin, isTrue);
    });

    test('loginWithPassword 不记住时 token 只进内存存储', () async {
      final log = _CallLog();
      final persistent = InMemoryTokenStorage();
      final memory = InMemoryTokenStorage();
      final auth = _authWithMock(
        mockApi({
          'login': (_) => _loginOk(),
        }, log),
        persistent: persistent,
        memory: memory,
      );
      await auth.loginWithPassword(
        account: 'admin',
        password: 'admin123456',
        remember: false,
      );
      expect(await persistent.readToken(), isNull);
      expect(await memory.readToken(), 'tok-abc-123');
    });
  });

  group('LoginPage', () {
    late AppConfig config;

    setUp(() async {
      config = await _loadConfig();
    });

    Future<void> pumpLogin(
      WidgetTester tester,
      AuthState auth, {
      bool Function()? onLoggedIn,
      Future<bool> Function(String url)? onOpenUrl,
    }) async {
      var loggedIn = false;
      await tester.pumpWidget(
        MaterialApp(
          theme: appTheme(),
          home: LoginPage(
            config: config,
            authState: auth,
            onLoggedIn: () {
              loggedIn = true;
              onLoggedIn?.call();
            },
            onGoSetup: () {},
            onOpenUrl: onOpenUrl,
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(loggedIn, isFalse);
    }

    testWidgets('密码登录成功进工作台', (tester) async {
      final log = _CallLog();
      final auth = _authWithMock(
        mockApi({
          'authStatus': (_) => _authStatus(),
          'login': (_) => _loginOk(),
        }, log),
      );
      var loggedIn = false;
      await tester.pumpWidget(
        MaterialApp(
          theme: appTheme(),
          home: LoginPage(
            config: config,
            authState: auth,
            onLoggedIn: () => loggedIn = true,
            onGoSetup: () {},
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.enterText(
        find.widgetWithText(TextFormField, _accountHint).first,
        'admin',
      );
      await tester.enterText(
        find.widgetWithText(TextFormField, '请输入密码').first,
        'admin123456',
      );
      await _tap(tester, find.widgetWithText(ElevatedButton, '登录'));
      await tester.pumpAndSettle();
      expect(loggedIn, isTrue);
      expect(auth.currentAccount?.username, 'admin');
      final loginCall = log.actions.firstWhere((e) => e.$1 == 'login');
      expect(loginCall.$2['account'], 'admin');
      expect(loginCall.$2['remember'], isFalse);
    });

    testWidgets('登录失败 ok:false 原样显示服务端文案', (tester) async {
      final log = _CallLog();
      final auth = _authWithMock(
        mockApi({
          'authStatus': (_) => _authStatus(),
          'login': (_) => {
            'ok': false,
            'sessionToken': '',
            'user': null,
            'message': '账号或密码错误，还剩 3 次机会',
            'seatFull': false,
          },
        }, log),
      );
      await pumpLogin(tester, auth);
      await tester.enterText(
        find.widgetWithText(TextFormField, _accountHint).first,
        'admin',
      );
      await tester.enterText(
        find.widgetWithText(TextFormField, '请输入密码').first,
        'wrong',
      );
      await _tap(tester, find.widgetWithText(ElevatedButton, '登录'));
      await tester.pumpAndSettle();
      expect(find.text('账号或密码错误，还剩 3 次机会'), findsOneWidget);
    });

    testWidgets('输错 5 次锁定提示原样显示', (tester) async {
      final log = _CallLog();
      final auth = _authWithMock(
        mockApi({
          'authStatus': (_) => _authStatus(),
          'login': (_) => {
            'ok': false,
            'sessionToken': '',
            'user': null,
            'message': '密码错误次数过多，账号已锁定 15 分钟，请 15 分钟后再试',
            'seatFull': false,
          },
        }, log),
      );
      await pumpLogin(tester, auth);
      await tester.enterText(
        find.widgetWithText(TextFormField, _accountHint).first,
        'admin',
      );
      await tester.enterText(
        find.widgetWithText(TextFormField, '请输入密码').first,
        'wrong',
      );
      await _tap(tester, find.widgetWithText(ElevatedButton, '登录'));
      await tester.pumpAndSettle();
      expect(
        find.text('密码错误次数过多，账号已锁定 15 分钟，请 15 分钟后再试'),
        findsOneWidget,
      );
    });

    testWidgets('服务端 HTTP 错误原样显示', (tester) async {
      final log = _CallLog();
      final auth = _authWithMock(
        mockApi({
          'authStatus': (_) => _authStatus(),
          'login': (_) => {'__error__': '账号已被停用，请联系管理员'},
        }, log),
      );
      await pumpLogin(tester, auth);
      await tester.enterText(
        find.widgetWithText(TextFormField, _accountHint).first,
        'admin',
      );
      await tester.enterText(
        find.widgetWithText(TextFormField, '请输入密码').first,
        'x',
      );
      await _tap(tester, find.widgetWithText(ElevatedButton, '登录'));
      await tester.pumpAndSettle();
      expect(find.text('账号已被停用，请联系管理员'), findsOneWidget);
    });

    testWidgets('默认 admin 首次登录强制改密', (tester) async {
      final log = _CallLog();
      final auth = _authWithMock(
        mockApi({
          'authStatus': (_) => _authStatus(),
          'login': (_) => _loginOk(mustChangePassword: true),
          'changeAccountPassword': (_) => {'ok': true},
        }, log),
      );
      var loggedIn = false;
      await tester.pumpWidget(
        MaterialApp(
          theme: appTheme(),
          home: LoginPage(
            config: config,
            authState: auth,
            onLoggedIn: () => loggedIn = true,
            onGoSetup: () {},
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.enterText(
        find.widgetWithText(TextFormField, _accountHint).first,
        'admin',
      );
      await tester.enterText(
        find.widgetWithText(TextFormField, '请输入密码').first,
        'admin123456',
      );
      await _tap(tester, find.widgetWithText(ElevatedButton, '登录'));
      // 强制改密弹窗打开期间 _busy 仍为 true（登录按钮的 spinner 在
      // 转），pumpAndSettle 永不收敛，改用手动 pump。
      await _pumpTimes(tester, 10);
      // 强制改密弹窗出现，改密成功后进工作台。
      expect(find.text('首次登录，请修改初始密码'), findsOneWidget);
      expect(loggedIn, isFalse);
      await tester.enterText(
        find.widgetWithText(TextFormField, '新密码（至少 8 位）'),
        'NewPass123',
      );
      await tester.enterText(
        find.widgetWithText(TextFormField, '确认新密码'),
        'NewPass123',
      );
      await _tap(tester, find.widgetWithText(ElevatedButton, '修改并继续'));
      await tester.pumpAndSettle();
      expect(loggedIn, isTrue);
      final changeCall = log.actions.firstWhere(
        (e) => e.$1 == 'changeAccountPassword',
      );
      expect(changeCall.$2['currentPassword'], 'admin123456');
      expect(changeCall.$2['newPassword'], 'NewPass123');
    });

    testWidgets('注册成功后回登录页并提示', (tester) async {
      final log = _CallLog();
      final auth = _authWithMock(
        mockApi({
          'authStatus': (_) => _authStatus(),
          'register': (_) => <String, dynamic>{},
        }, log),
      );
      await pumpLogin(tester, auth);
      await _tap(tester, find.text('注册账号'));
      await tester.pumpAndSettle();
      await tester.enterText(
        find.widgetWithText(TextFormField, '手机号 / 邮箱').first,
        '13800000001',
      );
      await tester.enterText(
        find.widgetWithText(TextFormField, '显示姓名（坐席姓名）'),
        '小王',
      );
      await tester.enterText(
        find.widgetWithText(TextFormField, '密码（至少 8 位）'),
        'Passw0rd',
      );
      await tester.enterText(
        find.widgetWithText(TextFormField, '确认密码'),
        'Passw0rd',
      );
      await _tap(tester, find.widgetWithText(ElevatedButton, '注册'));
      await tester.pumpAndSettle();
      expect(find.text('注册成功，请使用新账号登录'), findsOneWidget);
      expect(find.widgetWithText(ElevatedButton, '登录'), findsOneWidget);
    });

    testWidgets('注册重复账号报错原样显示', (tester) async {
      final log = _CallLog();
      final auth = _authWithMock(
        mockApi({
          'authStatus': (_) => _authStatus(),
          'register': (_) => {'__error__': '该手机号/邮箱已注册'},
        }, log),
      );
      await pumpLogin(tester, auth);
      await _tap(tester, find.text('注册账号'));
      await tester.pumpAndSettle();
      await tester.enterText(
        find.widgetWithText(TextFormField, '手机号 / 邮箱').first,
        '13800000001',
      );
      await tester.enterText(
        find.widgetWithText(TextFormField, '显示姓名（坐席姓名）'),
        '小王',
      );
      await tester.enterText(
        find.widgetWithText(TextFormField, '密码（至少 8 位）'),
        'Passw0rd',
      );
      await tester.enterText(
        find.widgetWithText(TextFormField, '确认密码'),
        'Passw0rd',
      );
      await _tap(tester, find.widgetWithText(ElevatedButton, '注册'));
      await tester.pumpAndSettle();
      expect(find.text('该手机号/邮箱已注册'), findsOneWidget);
    });

    testWidgets('忘记密码：验证码未配置时原样显示、重置成功回登录', (tester) async {
      final log = _CallLog();
      final auth = _authWithMock(
        mockApi({
          'authStatus': (_) => _authStatus(),
          'sendVerificationCode': (_) => {
            'ok': false,
            'configured': false,
            'message': '短信验证码服务未配置，请联系管理员配置',
          },
          'resetPasswordWithCode': (_) => {
            'ok': true,
            'message': '密码已重置，请重新登录',
          },
        }, log),
      );
      await pumpLogin(tester, auth);
      await _tap(tester, find.text('忘记密码？'));
      await tester.pumpAndSettle();
      await tester.enterText(
        find.widgetWithText(TextFormField, '手机号 / 邮箱').first,
        '13800000001',
      );
      await _tap(tester, find.widgetWithText(OutlinedButton, '发送验证码'));
      await _pumpTimes(tester);
      expect(find.text('短信验证码服务未配置，请联系管理员配置'), findsOneWidget);
      // 服务端直接走重置（测试用：验证码由服务端校验，此处只验证流程衔接）。
      await tester.enterText(
        find.widgetWithText(TextFormField, '请输入验证码'),
        '123456',
      );
      await tester.enterText(
        find.widgetWithText(TextFormField, '新密码（至少 8 位）'),
        'NewPass123',
      );
      await tester.enterText(
        find.widgetWithText(TextFormField, '确认新密码'),
        'NewPass123',
      );
      await _tap(tester, find.widgetWithText(ElevatedButton, '重置密码'));
      await _pumpTimes(tester, 8);
      expect(find.text('密码已重置，请重新登录'), findsOneWidget);
      expect(find.widgetWithText(ElevatedButton, '登录'), findsOneWidget);
      // 释放验证码冷却定时器。
      await tester.pumpWidget(const SizedBox());
    });

    testWidgets('验证码登录：未配置通道时发送验证码原样报错', (tester) async {
      final log = _CallLog();
      final auth = _authWithMock(
        mockApi({
          'authStatus': (_) => _authStatus(),
          'sendVerificationCode': (_) => {
            'ok': false,
            'configured': false,
            'message': '短信验证码服务未配置，请联系管理员配置',
          },
        }, log),
      );
      await pumpLogin(tester, auth);
      await _tap(tester, find.text('验证码登录'));
      await tester.pumpAndSettle();
      await tester.enterText(
        find.widgetWithText(TextFormField, '手机号 / 邮箱').first,
        '13800000001',
      );
      await _tap(tester, find.widgetWithText(OutlinedButton, '发送验证码'));
      await _pumpTimes(tester);
      expect(find.text('短信验证码服务未配置，请联系管理员配置'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
    });

    testWidgets('快捷登录渠道关闭时不显示图标', (tester) async {
      final log = _CallLog();
      final auth = _authWithMock(
        mockApi({
          'authStatus': (_) => _authStatus(
            wechatEnabled: false,
            qqEnabled: false,
          ),
        }, log),
      );
      await pumpLogin(tester, auth);
      expect(find.text('快捷登录已在后台关闭。'), findsOneWidget);
      expect(find.byTooltip('微信'), findsNothing);
      expect(find.byTooltip('QQ'), findsNothing);
    });

    testWidgets('快捷登录未配置时图标置灰并明确提示', (tester) async {
      final log = _CallLog();
      final auth = _authWithMock(
        mockApi({
          'authStatus': (_) => _authStatus(
            wechatConfigured: false,
            qqConfigured: false,
          ),
        }, log),
      );
      await pumpLogin(tester, auth);
      expect(find.text('未配置', skipOffstage: false), findsNWidgets(2));
      // 未配置时 tooltip 是“未配置，请先在后台配置”（微信在前、QQ 在后）。
      await _tap(
        tester,
        find.byTooltip('未配置，请先在后台配置').first,
      );
      await tester.pumpAndSettle();
      expect(find.text('未配置，请先在后台配置'), findsOneWidget);
    });

    testWidgets('多账号记忆：登录页并排展示，点自己的账号填入账号名', (tester) async {
      final log = _CallLog();
      final auth = _authWithMock(
        mockApi({
          'authStatus': (_) => _authStatus(),
        }, log),
      );
      await LocalPreferences.saveRememberedAccount(
        const RememberedAccount(username: 'admin', name: '管理员'),
      );
      await LocalPreferences.saveRememberedAccount(
        const RememberedAccount(username: 'agent1', name: '小王'),
      );
      await pumpLogin(tester, auth);
      // QQ 式圆形头像横排：显示名在头像下方，点头像填入账号。
      expect(find.text('小王'), findsOneWidget);
      expect(find.text('管理员'), findsOneWidget);
      await _tap(tester, find.text('小王'));
      await tester.pumpAndSettle();
      final accountField = tester.widget<TextFormField>(
        find.widgetWithText(TextFormField, _accountHint).first,
      );
      expect(accountField.controller?.text, 'agent1');
    });

    testWidgets('记住我登录成功后账号进入多账号记忆', (tester) async {
      final log = _CallLog();
      final auth = _authWithMock(
        mockApi({
          'authStatus': (_) => _authStatus(),
          'login': (_) => _loginOk(),
        }, log),
      );
      var loggedIn = false;
      await tester.pumpWidget(
        MaterialApp(
          theme: appTheme(),
          home: LoginPage(
            config: config,
            authState: auth,
            onLoggedIn: () => loggedIn = true,
            onGoSetup: () {},
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.enterText(
        find.widgetWithText(TextFormField, _accountHint).first,
        'admin',
      );
      await tester.enterText(
        find.widgetWithText(TextFormField, '请输入密码').first,
        'admin123456',
      );
      // 勾选记住我。
      await _tap(tester, find.byType(Checkbox).first);
      await tester.pumpAndSettle();
      await _tap(tester, find.widgetWithText(ElevatedButton, '登录'));
      await tester.pumpAndSettle();
      expect(loggedIn, isTrue);
      final remembered = await LocalPreferences.readRememberedAccounts();
      expect(
        remembered.map((a) => a.username),
        contains('admin'),
      );
    });

    testWidgets('会话被挤下线后回登录页有明确提示', (tester) async {
      final log = _CallLog();
      final auth = _authWithMock(
        mockApi({
          'authStatus': (_) => _authStatus(),
        }, log),
      );
      await auth.session.saveSession(
        token: 'tok-abc-123',
        account: const Account(
          id: 1,
          username: 'admin',
          name: '管理员',
          role: 'admin',
        ),
        remember: true,
      );
      expect(
        auth.handleAuthError(const ApiException('登录已过期，请重新登录')),
        isTrue,
      );
      // 等待异步的提示标记写完。注意：测试用 fake 时钟，Future.delayed
      // 不 pump 永远不会完成；SharedPreferences 首次 getInstance 也要
      // 几轮 pump 才能走完平台通道，改用多次手动 pump。
      await _pumpTimes(tester, 10);
      await tester.pumpWidget(
        MaterialApp(
          theme: appTheme(),
          home: LoginPage(
            config: config,
            authState: auth,
            onLoggedIn: () {},
            onGoSetup: () {},
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(
        find.text('登录已过期，或账号已在其他设备登录，请重新登录'),
        findsOneWidget,
      );
    });

    testWidgets('微信快捷登录：打开授权页 + 粘贴 code 完成登录', (tester) async {
      final log = _CallLog();
      final openedUrls = <String>[];
      final auth = _authWithMock(
        mockApi({
          'authStatus': (_) => _authStatus(wechatConfigured: true),
          'quickLogin': (args) {
            expect(args['provider'], 'wechat');
            expect(args['code'], 'CODE123');
            expect((args['state'] as String).length, 32);
            return _loginOk();
          },
        }, log),
      );
      var loggedIn = false;
      await tester.pumpWidget(
        MaterialApp(
          theme: appTheme(),
          home: LoginPage(
            config: config,
            authState: auth,
            onLoggedIn: () => loggedIn = true,
            onGoSetup: () {},
            onOpenUrl: (url) async {
              openedUrls.add(url);
              return true;
            },
          ),
        ),
      );
      await tester.pumpAndSettle();
      await _tap(tester, find.byTooltip('微信'));
      await tester.pumpAndSettle();
      expect(openedUrls, hasLength(1));
      expect(openedUrls.single, contains('open.weixin.qq.com'));
      expect(openedUrls.single, contains('appid=wx123'));
      expect(find.text('微信快捷登录'), findsOneWidget);
      await tester.enterText(
        find.widgetWithText(TextFormField, '粘贴回调地址中的 code 参数'),
        'CODE123',
      );
      await _tap(tester, find.widgetWithText(ElevatedButton, '完成登录'));
      await tester.pumpAndSettle();
      expect(loggedIn, isTrue);
    });
  });

  group('SettingsPage', () {
    late AppConfig config;

    setUp(() async {
      config = await _loadConfig();
    });

    Future<AuthState> loggedInAuth(
      MockClient mock, {
      String role = 'admin',
    }) async {
      final auth = _authWithMock(mock);
      await auth.session.saveSession(
        token: 'tok-abc-123',
        account: Account(
          id: 1,
          username: 'admin',
          name: '管理员',
          role: role,
        ),
        remember: true,
      );
      return auth;
    }

    Map<String, dynamic Function(Map<String, dynamic>)> baseHandlers(
      _CallLog log,
    ) => {
      'getSettings': (_) => {'settings': _fullSettings()},
      'listAccounts': (_) => {
        'items': [
          {
            ..._adminUser(),
            'presence': 'online',
            'loggedIn': true,
            'locked': false,
          },
          {
            'id': 2,
            'username': 'agent1',
            'name': '小王',
            'phone': '',
            'email': '',
            'role': 'agent',
            'enabled': true,
            'mustChangePassword': false,
            'agentName': '小王',
            'authProvider': '',
            'presence': 'offline',
            'loggedIn': false,
            'locked': false,
          },
        ],
        'onlineSeats': 1,
        'seatLimit': 5,
      },
      'listAccountEvents': (_) => {'items': []},
      'listSkillGroups': (_) => {'items': []},
      'mySummary': (_) => {'todayHandled': 3, 'openTickets': 2},
      'demoSummary': (_) => {
        'conversations': 2,
        'tickets': 1,
        'knowledge': 3,
        'phrases': 4,
        'total': 10,
      },
      'getPayConfig': (_) => {
        'provider': 'none',
        'merchantIdMasked': '',
        'configured': false,
        'hasApiKey': false,
      },
    };

    Future<void> pumpSettings(
      WidgetTester tester,
      AuthState auth, {
      SettingsGroup? initialGroup,
      VoidCallback? onNeedLogin,
    }) async {
      await tester.pumpWidget(
        MaterialApp(
          theme: appTheme(),
          home: SettingsPage(
            auth: auth,
            config: config,
            initialGroup: initialGroup,
            onNeedLogin: onNeedLogin ?? () {},
          ),
        ),
      );
      await tester.pumpAndSettle();
    }

    testWidgets('管理员看到全部 13 个分组', (tester) async {
      final log = _CallLog();
      final auth = await loggedInAuth(
        mockApi(baseHandlers(log), log),
      );
      await pumpSettings(tester, auth);
      for (final title in [
        '基础与聊天窗口',
        '接入渠道',
        '渠道 AI 配置',
        '团队成员与技能组',
        'AI HTTP 工具',
        '快捷登录',
        '支付配置',
        '工单 SLA',
        '工作时间与上下线',
        '演示数据',
        '账号与安全',
        '快捷键与发送',
        '版本更新',
      ]) {
        expect(find.text(title), findsWidgets, reason: title);
      }
    });

    testWidgets('普通客服只看到账号与安全、快捷键与发送、渠道 AI 配置（只读）', (tester) async {
      final log = _CallLog();
      final auth = await loggedInAuth(
        mockApi(baseHandlers(log), log),
        role: 'agent',
      );
      await pumpSettings(tester, auth);
      expect(find.text('账号与安全'), findsWidgets);
      expect(find.text('快捷键与发送'), findsWidgets);
      expect(find.text('渠道 AI 配置'), findsWidgets);
      expect(find.text('团队成员与技能组'), findsNothing);
      expect(find.text('演示数据'), findsNothing);
      expect(find.text('支付配置'), findsNothing);
      expect(find.text('版本更新'), findsNothing);
    });

    testWidgets('基础分组改品牌名后判脏并保存整包', (tester) async {
      final log = _CallLog();
      final auth = await loggedInAuth(
        mockApi({
          ...baseHandlers(log),
          'saveSettings': (args) {
            final settings = args['settings'] as Map<String, dynamic>;
            expect(settings['brandName'], '聚众客服Pro');
            // 服务端管理的字段须保留。
            expect(settings['updateInstanceId'], 'inst-1');
            return {'ok': true};
          },
        }, log),
      );
      await pumpSettings(tester, auth);
      expect(find.text('有未保存的更改'), findsNothing);
      final brandField = find.widgetWithText(
        TextFormField,
        '品牌名（1–40 字）',
      );
      await tester.enterText(brandField, '聚众客服Pro');
      await tester.pumpAndSettle();
      expect(find.text('有未保存的更改'), findsOneWidget);
      await _tap(tester, find.widgetWithText(ElevatedButton, '保存本组'));
      await tester.pumpAndSettle();
      expect(find.text('基础与聊天窗口已保存'), findsOneWidget);
      expect(find.text('有未保存的更改'), findsNothing);
      expect(
        log.actions.any((e) => e.$1 == 'saveSettings'),
        isTrue,
      );
    });

    testWidgets('成员列表展示坐席占用，删除走二次确认', (tester) async {
      final log = _CallLog();
      final auth = await loggedInAuth(
        mockApi({
          ...baseHandlers(log),
          'deleteAccount': (_) => {'ok': true},
        }, log),
      );
      await pumpSettings(
        tester,
        auth,
        initialGroup: SettingsGroup.members,
      );
      expect(find.textContaining('坐席已用 1/5'), findsOneWidget);
      expect(find.text('小王'), findsOneWidget);
      // 打开小王的操作菜单并点移除。
      final menus = find.byIcon(Icons.more_vert);
      expect(menus, findsNWidgets(2));
      await _tap(tester, menus.at(1));
      await tester.pumpAndSettle();
      await _tap(tester, find.text('移除'));
      await tester.pumpAndSettle();
      expect(find.textContaining('确定移除 小王'), findsOneWidget);
      await _tap(tester, 
        find.widgetWithText(ElevatedButton, '移除').last,
      );
      await tester.pumpAndSettle();
      expect(
        log.actions.any(
          (e) => e.$1 == 'deleteAccount' && e.$2['id'] == 2,
        ),
        isTrue,
      );
      expect(find.text('成员已移除'), findsOneWidget);
    });

    testWidgets('删除最后一个管理员报错原样显示', (tester) async {
      final log = _CallLog();
      final auth = await loggedInAuth(
        mockApi({
          ...baseHandlers(log),
          'deleteAccount': (_) => {'__error__': '至少保留一个管理员'},
        }, log),
      );
      await pumpSettings(
        tester,
        auth,
        initialGroup: SettingsGroup.members,
      );
      final menus = find.byIcon(Icons.more_vert);
      await _tap(tester, menus.first);
      await tester.pumpAndSettle();
      await _tap(tester, find.text('移除'));
      await tester.pumpAndSettle();
      await _tap(tester, 
        find.widgetWithText(ElevatedButton, '移除').last,
      );
      await tester.pumpAndSettle();
      expect(find.text('至少保留一个管理员'), findsOneWidget);
    });

    testWidgets('演示数据清除二次确认后展示清除条数', (tester) async {
      final log = _CallLog();
      final auth = await loggedInAuth(
        mockApi({
          ...baseHandlers(log),
          'clearDemo': (_) => {
            'ok': true,
            'conversations': 2,
            'messages': 5,
            'tickets': 1,
            'knowledge': 3,
            'phrases': 4,
            'total': 15,
          },
        }, log),
      );
      await pumpSettings(
        tester,
        auth,
        initialGroup: SettingsGroup.demo,
      );
      expect(find.text('会话 2'), findsOneWidget);
      await _tap(tester, find.text('清除演示数据'));
      await tester.pumpAndSettle();
      expect(find.textContaining('确定清除全部演示数据吗'), findsOneWidget);
      await _tap(tester, find.widgetWithText(ElevatedButton, '清除').last);
      await tester.pumpAndSettle();
      expect(find.textContaining('已清除：会话 2 条'), findsOneWidget);
      expect(
        log.actions.any((e) => e.$1 == 'clearDemo'),
        isTrue,
      );
    });

    testWidgets('账号安全：当前密码错误时改绑手机被拒绝', (tester) async {
      final log = _CallLog();
      final auth = await loggedInAuth(
        mockApi({
          ...baseHandlers(log),
          'verifyAccountPassword': (_) => {
            'ok': false,
            'hasPassword': true,
          },
        }, log),
      );
      await pumpSettings(
        tester,
        auth,
        initialGroup: SettingsGroup.account,
      );
      await _tap(tester, find.text('改绑手机'));
      await tester.pumpAndSettle();
      expect(find.text('验证当前密码'), findsOneWidget);
      await tester.enterText(
        find.widgetWithText(TextFormField, '当前密码'),
        'wrong-pass',
      );
      await _tap(tester, find.widgetWithText(ElevatedButton, '验证'));
      await tester.pumpAndSettle();
      expect(find.text('当前密码不正确'), findsOneWidget);
      expect(
        log.actions.any((e) => e.$1 == 'changeAccountPhone'),
        isFalse,
      );
    });

    testWidgets('账号安全：修改密码成功', (tester) async {
      final log = _CallLog();
      final auth = await loggedInAuth(
        mockApi({
          ...baseHandlers(log),
          'changeAccountPassword': (_) => {'ok': true},
        }, log),
      );
      await pumpSettings(
        tester,
        auth,
        initialGroup: SettingsGroup.account,
      );
      await _tap(tester, find.text('修改密码'));
      await tester.pumpAndSettle();
      await tester.enterText(
        find.widgetWithText(TextFormField, '当前密码'),
        'OldPass123',
      );
      await tester.enterText(
        find.widgetWithText(TextFormField, '新密码（至少 8 位）'),
        'NewPass123',
      );
      await tester.enterText(
        find.widgetWithText(TextFormField, '确认新密码'),
        'NewPass123',
      );
      await _tap(tester, find.widgetWithText(ElevatedButton, '修改密码').last);
      await tester.pumpAndSettle();
      expect(find.text('密码已修改，其他设备的会话已失效'), findsOneWidget);
    });

    testWidgets('账号安全：删除头像调 removeAvatar', (tester) async {
      final log = _CallLog();
      final auth = await loggedInAuth(
        mockApi({
          ...baseHandlers(log),
          'removeAvatar': (_) => {'ok': true},
        }, log),
      );
      await pumpSettings(
        tester,
        auth,
        initialGroup: SettingsGroup.account,
      );
      await _tap(tester, find.text('删除头像'));
      await tester.pumpAndSettle();
      expect(find.textContaining('确定删除上传的头像'), findsOneWidget);
      await _tap(tester, find.widgetWithText(ElevatedButton, '删除').last);
      await tester.pumpAndSettle();
      expect(
        log.actions.any((e) => e.$1 == 'removeAvatar'),
        isTrue,
      );
      expect(find.text('头像已删除，恢复默认照片'), findsOneWidget);
    });

    testWidgets('账号安全：登录规则卡片写明互挤与锁定规则', (tester) async {
      final log = _CallLog();
      final auth = await loggedInAuth(
        mockApi(baseHandlers(log), log),
      );
      await pumpSettings(
        tester,
        auth,
        initialGroup: SettingsGroup.account,
      );
      expect(find.text('登录规则'), findsOneWidget);
      expect(find.textContaining('桌面端与网页版之间互挤'), findsOneWidget);
      expect(find.textContaining('输错密码 5 次锁定 15 分钟'), findsOneWidget);
      expect(find.textContaining('互挤能力待服务端支持'), findsOneWidget);
    });

    testWidgets('快捷键与发送：默认快捷键展示，切换发送方式保存到本机', (tester) async {
      final log = _CallLog();
      final auth = await loggedInAuth(
        mockApi(baseHandlers(log), log),
      );
      await pumpSettings(
        tester,
        auth,
        initialGroup: SettingsGroup.shortcuts,
      );
      expect(find.text('Ctrl + Alt + J'), findsOneWidget);
      expect(find.text('Enter 发送'), findsOneWidget);
      await _tap(tester, find.text('Ctrl+Enter 发送'));
      await tester.pumpAndSettle();
      expect(await LocalPreferences.readSendMode(), SendMode.ctrlEnter);
    });

    testWidgets('快捷键与发送：录入新快捷键 Ctrl+Alt+K', (tester) async {
      final log = _CallLog();
      final auth = await loggedInAuth(
        mockApi(baseHandlers(log), log),
      );
      await pumpSettings(
        tester,
        auth,
        initialGroup: SettingsGroup.shortcuts,
      );
      await _tap(tester, find.widgetWithText(OutlinedButton, '修改快捷键'));
      await tester.pumpAndSettle();
      expect(find.textContaining('正在录入'), findsOneWidget);
      await tester.sendKeyDownEvent(LogicalKeyboardKey.controlLeft);
      await tester.sendKeyDownEvent(LogicalKeyboardKey.altLeft);
      await tester.sendKeyEvent(LogicalKeyboardKey.keyK);
      await tester.sendKeyUpEvent(LogicalKeyboardKey.altLeft);
      await tester.sendKeyUpEvent(LogicalKeyboardKey.controlLeft);
      await tester.pumpAndSettle();
      expect(find.text('Ctrl + Alt + K'), findsOneWidget);
      expect(await LocalPreferences.readHotkey(), 'ctrl+alt+k');
    });

    testWidgets('版本更新：检查出新版，toast + 卡片 + 后台下载安装', (tester) async {
      final log = _CallLog();
      final auth = await loggedInAuth(
        mockApi({
          ...baseHandlers(log),
          'getVersionInfo': (_) => {
            'currentVersion': '1.7.0',
            'updatedAt': '2026-12-10',
            'updateServerConfigured': true,
            'history': [
              {
                'version': '1.7.0',
                'date': '2026-12-10',
                'notes': ['登录与设置'],
              },
            ],
          },
          'checkUpdate': (_) => {
            'status': 'update_available',
            'currentVersion': '1.7.0',
            'latestVersion': '1.8.0',
            'notes': ['新增某某功能', '修复某某问题'],
            'message': '',
            'forced': false,
          },
          'applyUpdate': (_) => {'ok': true, 'message': '更新成功'},
        }, log),
      );
      await pumpSettings(
        tester,
        auth,
        initialGroup: SettingsGroup.update,
      );
      expect(find.textContaining('当前 1.7.0'), findsOneWidget);
      expect(find.textContaining('不是桌面客户端自身版本'), findsOneWidget);
      await _tap(tester, find.text('检查更新'));
      await tester.pumpAndSettle();
      expect(find.text('发现服务端新版本 1.8.0'), findsWidgets);
      expect(find.text('· 新增某某功能'), findsOneWidget);
      await _tap(tester, find.widgetWithText(ElevatedButton, '后台下载并安装'));
      await tester.pumpAndSettle();
      expect(
        log.actions.any((e) => e.$1 == 'applyUpdate'),
        isTrue,
      );
      expect(find.textContaining('服务端更新已安装，服务正在重启'), findsWidgets);
    });

    testWidgets('版本更新：未配置更新服务时明确提示', (tester) async {
      final log = _CallLog();
      final auth = await loggedInAuth(
        mockApi({
          ...baseHandlers(log),
          'getVersionInfo': (_) => {
            'currentVersion': '1.7.0',
            'updatedAt': '2026-12-10',
            'updateServerConfigured': false,
            'history': [],
          },
          'checkUpdate': (_) => {
            'status': 'not_configured',
            'currentVersion': '1.7.0',
            'latestVersion': '',
            'notes': [],
            'message': '未配置更新服务，当前为内置版本',
            'forced': false,
          },
        }, log),
      );
      await pumpSettings(
        tester,
        auth,
        initialGroup: SettingsGroup.update,
      );
      await _tap(tester, find.text('检查更新'));
      await tester.pumpAndSettle();
      expect(find.text('未配置更新服务，当前为内置版本'), findsOneWidget);
      expect(
        log.actions.any((e) => e.$1 == 'applyUpdate'),
        isFalse,
      );
    });

    testWidgets('版本更新：强制更新无“稍后提醒”按钮', (tester) async {
      final log = _CallLog();
      final auth = await loggedInAuth(
        mockApi({
          ...baseHandlers(log),
          'getVersionInfo': (_) => {
            'currentVersion': '1.7.0',
            'updatedAt': '2026-12-10',
            'updateServerConfigured': true,
            'history': [],
          },
          'checkUpdate': (_) => {
            'status': 'update_available',
            'currentVersion': '1.7.0',
            'latestVersion': '1.8.0',
            'notes': ['安全修复'],
            'message': '',
            'forced': true,
          },
        }, log),
      );
      await pumpSettings(
        tester,
        auth,
        initialGroup: SettingsGroup.update,
      );
      await _tap(tester, find.text('检查更新'));
      await tester.pumpAndSettle();
      expect(find.textContaining('强制更新'), findsOneWidget);
      expect(find.text('稍后提醒'), findsNothing);
      expect(find.text('后台下载并安装'), findsOneWidget);
    });
  });
}

/// 登录账号输入框的 hint（密码登录表单）。
const _accountHint = '手机号 / 邮箱 / 用户名';
