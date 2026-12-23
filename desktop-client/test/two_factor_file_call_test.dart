/// 二步验证登录/设置、全局来电、文件消息测试（MockClient，不联网）。
library;

import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:juzhong_kefu/api/token_storage.dart';
import 'package:juzhong_kefu/config/app_config.dart';
import 'package:juzhong_kefu/models/models.dart';
import 'package:juzhong_kefu/state/auth_state.dart';
import 'package:juzhong_kefu/theme/app_theme.dart';
import 'package:juzhong_kefu/ui/login_page.dart';

http.Response _json(Object body) => http.Response.bytes(
  utf8.encode(jsonEncode(body)),
  200,
  headers: const {'content-type': 'application/json; charset=utf-8'},
);

void main() {
  test('LoginResult 解析二步验证挑战', () {
    final r = LoginResult.fromJson({
      'ok': false,
      'needsTwoFactor': true,
      'twoFactorChallenge': 'ch-1',
      'message': '请输入验证码',
    });
    expect(r.needsTwoFactor, isTrue);
    expect(r.twoFactorChallenge, 'ch-1');
  });

  test('Message 解析文件/语音字段', () {
    final f = Message.fromJson({
      'id': 1,
      'conversationId': 2,
      'kind': 'file',
      'fileName': '合同.pdf',
      'fileSize': 2048,
      'fileUrl': 'https://example.com/f?sig=1',
    });
    expect(f.isFile, isTrue);
    expect(f.fileName, '合同.pdf');
    final v = Message.fromJson({
      'id': 2,
      'conversationId': 2,
      'kind': 'voice',
      'voiceDurationSec': 12,
      'fileUrl': 'https://example.com/v?sig=1',
    });
    expect(v.isVoice, isTrue);
    expect(v.voiceDurationSec, 12);
  });

  test('二步验证三件套 + 全局来电 + 文件消息 action 封装', () async {
    final seen = <String, Map<String, dynamic>>{};
    final mock = MockClient((request) async {
      final body = jsonDecode(request.body) as Map<String, dynamic>;
      final action = body['action'] as String;
      seen[action] = Map<String, dynamic>.from(body['args'] as Map? ?? {});
      return _json({
        'data': switch (action) {
          'beginTwoFactorSetup' => {
            'ok': true,
            'secret': 'JBSWY3DPEHPK3PXP',
            'otpauthUrl': 'otpauth://totp/x?secret=JBSWY3DPEHPK3PXP',
            'expiresAt': '2026-12-22T00:10:00Z',
            'message': '请确认',
          },
          'confirmTwoFactorSetup' => {
            'ok': true,
            'twoFactorEnabled': true,
            'recoveryCodes': ['AAAA-1111', 'BBBB-2222'],
            'message': '已开启',
          },
          'setTwoFactorEnabled' => {
            'ok': true,
            'twoFactorEnabled': false,
            'message': '双重认证已关闭',
          },
          'regenerateTwoFactorRecoveryCodes' => {
            'ok': true,
            'recoveryCodes': ['CCCC-3333'],
            'message': '已换新',
          },
          'resetAccountTwoFactor' => {'ok': true},
          'listRingingCalls' => {
            'items': [
              {
                'id': 9,
                'conversationId': 3,
                'type': 'voice',
                'callerRole': 'visitor',
                'status': 'ringing',
              },
            ],
            'total': 1,
            'truncated': false,
            'limit': 20,
          },
          'sendFileMessage' => {
            'ok': true,
            'messageId': 7,
            'fileName': 'a.txt',
            'fileSize': 3,
            'fileUrl': 'https://example.com/a?sig=1',
          },
          _ => {'ok': true},
        },
      });
    });
    final auth = AuthState.create(
      baseUrl: 'https://kefu.example.com',
      httpClient: mock,
      persistentStorage: InMemoryTokenStorage(),
      memoryStorage: InMemoryTokenStorage(),
    );
    final api = auth.api;
    final setup = await api.beginTwoFactorSetup(currentPassword: 'pw');
    expect(setup.secret, isNotEmpty);
    final confirmed = await api.confirmTwoFactorSetup(code: '123456');
    expect(confirmed.twoFactorEnabled, isTrue);
    expect(confirmed.recoveryCodes, hasLength(2));
    final disabled = await api.setTwoFactorEnabled(
      enabled: false,
      currentPassword: 'pw',
      code: '123456',
    );
    expect(disabled.twoFactorEnabled, isFalse);
    expect(seen['setTwoFactorEnabled']?['code'], '123456');
    final regen = await api.regenerateTwoFactorRecoveryCodes(
      currentPassword: 'pw',
      code: '123456',
    );
    expect(regen.recoveryCodes, ['CCCC-3333']);
    expect(await api.resetAccountTwoFactor(id: 5), isTrue);
    final ringing = await api.listRingingCalls();
    expect(ringing.single.id, 9);
    expect(ringing.single.isRinging, isTrue);
    final file = await api.sendFileMessage(
      conversationId: 3,
      fileName: 'a.txt',
      dataBase64: 'YWJj',
    );
    expect(file.ok, isTrue);
    expect(seen['sendFileMessage']?['senderRole'], 'agent');
  });

  testWidgets('登录第二步：输错重试、输对进工作台', (tester) async {
    SharedPreferences.setMockInitialValues({});
    final config = await AppConfig.load();
    var verifyCount = 0;
    final mock = MockClient((request) async {
      if (request.method == 'GET') {
        return _json({'ok': true, 'version': '4.9.8'});
      }
      final body = jsonDecode(request.body) as Map<String, dynamic>;
      final action = body['action'] as String;
      return _json({
        'data': switch (action) {
          'authStatus' => {
            'brandName': '聚众客服',
            'defaultPasswordActive': false,
            'smsConfigured': false,
            'emailConfigured': false,
            'wechatConfigured': false,
            'qqConfigured': false,
            'quickLoginWechatEnabled': true,
            'quickLoginQqEnabled': true,
          },
          'login' => {
            'ok': false,
            'sessionToken': '',
            'user': null,
            'message': '请输入二步验证码',
            'seatFull': false,
            'needsTwoFactor': true,
            'twoFactorChallenge': 'ch-1',
          },
          'verifyTwoFactorLogin' =>
            (++verifyCount == 1)
                ? {
                    'ok': false,
                    'sessionToken': '',
                    'user': null,
                    'message': '验证码不正确，请重新输入',
                    'seatFull': false,
                    'needsTwoFactor': true,
                    'twoFactorChallenge': 'ch-1',
                  }
                : {
                    'ok': true,
                    'sessionToken': 'tok-1',
                    'user': {
                      'id': 1,
                      'username': 'admin',
                      'name': '管理员',
                      'role': 'admin',
                      'enabled': true,
                      'mustChangePassword': false,
                      'agentName': '管理员',
                    },
                    'message': '登录成功',
                    'seatFull': false,
                    'needsTwoFactor': false,
                    'twoFactorChallenge': '',
                  },
          _ => {'ok': true},
        },
      });
    });
    final auth = AuthState.create(
      baseUrl: 'https://kefu.example.com',
      httpClient: mock,
      persistentStorage: InMemoryTokenStorage(),
      memoryStorage: InMemoryTokenStorage(),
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
    await tester.pump(const Duration(milliseconds: 300));
    final fields = find.byType(TextFormField);
    await tester.enterText(fields.at(0), 'admin');
    await tester.enterText(fields.at(1), 'password123');
    await tester.tap(find.text('登录'));
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.text('二步验证'), findsOneWidget);
    await tester.enterText(find.byType(TextField).last, '000000');
    await tester.tap(find.text('验证并登录'));
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.text('验证码不正确，请重新输入'), findsOneWidget);
    await tester.enterText(find.byType(TextField).last, '123456');
    await tester.tap(find.text('验证并登录'));
    await tester.pump(const Duration(milliseconds: 300));
    expect(loggedIn, isTrue);
  });
}
