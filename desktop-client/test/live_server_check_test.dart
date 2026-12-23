/// 线上服务器冒烟检查（非单元测试）：默认跳过，避免 `flutter test`
/// 全量跑时依赖公网与线上部署版本。需要时显式开启：
/// `flutter test test/live_server_check_test.dart --dart-define=LIVE_CHECK=1`
/// 可选 `--dart-define=LIVE_BASE_URL=https://...` 指定地址、
/// `--dart-define=LIVE_EXPECT_VERSION=1.9.0` 指定期望版本（不填不校验版本）。
library;

import 'package:flutter_test/flutter_test.dart';
import 'package:juzhong_kefu/api/api_client.dart';
import 'package:juzhong_kefu/api/actions.dart';
import 'package:juzhong_kefu/api/token_storage.dart';

const _liveCheck = bool.fromEnvironment('LIVE_CHECK');
const _baseUrl = String.fromEnvironment(
  'LIVE_BASE_URL',
  defaultValue: 'https://kefu.hrsapi.com',
);
const _expectVersion = String.fromEnvironment('LIVE_EXPECT_VERSION');

void main() {
  test(
    'live kefu health + authStatus + wrong login',
    () async {
      final client = ApiClient(
        baseUrl: _baseUrl,
        tokenStorage: InMemoryTokenStorage(),
      );
      final health = await client.checkHealth();
      // ignore: avoid_print
      print(
        'HEALTH ok=${health.ok} version=${health.version} llm=${health.llm}',
      );
      expect(health.ok, isTrue);
      if (_expectVersion.isNotEmpty) {
        expect(health.version, _expectVersion);
      }
      final api = JuzhongApi(client);
      final status = await api.authStatus();
      // ignore: avoid_print
      print(
        'AUTHSTATUS brand=${status.brandName} defaultPwd=${status.defaultPasswordActive}',
      );
      final result = await api.login(
        account: 'nonexistent-check-20261211@example.com',
        password: 'wrong-password-check-only',
      );
      // ignore: avoid_print
      print('WRONGLOGIN ok=${result.ok} message=${result.message}');
      expect(result.ok, isFalse);
    },
    timeout: const Timeout(Duration(seconds: 60)),
    skip: _liveCheck ? false : '线上冒烟默认跳过，加 --dart-define=LIVE_CHECK=1 开启',
  );
}
