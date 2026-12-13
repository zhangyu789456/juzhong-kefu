/// 离线页（Flutter 原生 Widget）。
///
/// 复用 Electron 版 `desktop-client/electron/offline.html` 的行为
/// （只对照行为，不抄代码）：
/// - 居中卡片：小聚形象 + 标题 + 原因说明 + 原因详情行；
/// - “立即重试”主按钮 + “更换服务器地址”次按钮；
/// - 自动重连倒计时（由 [ConnectivityMonitor.countdown] 驱动，
///   离线时每 5 秒自动探一次，恢复后接入方自动回到工作台）。
///
/// 文案按 [ConnectivityState] 区分“网络断了”与“服务器挂了”
/// （见 connectivity_service.dart），不要笼统写“无法连接”。
library;

import 'package:flutter/material.dart';

import '../theme/app_theme.dart';
import 'connectivity_service.dart';

/// 离线页。
class OfflinePage extends StatelessWidget {
  const OfflinePage({
    super.key,
    required this.state,
    this.detail = '',
    this.secondsUntilRetry = 0,
    required this.onRetry,
    required this.onChangeServer,
  });

  /// 当前离线状态（networkDown / serverDown）。
  final ConnectivityState state;

  /// 探测返回的原因详情（如“服务器拒绝连接，服务可能未启动”）。
  final String detail;

  /// 距下次自动重试的秒数（0 表示正在重试）。
  final int secondsUntilRetry;

  /// “立即重试”回调。
  final VoidCallback onRetry;

  /// “更换服务器地址”回调。
  final VoidCallback onChangeServer;

  @override
  Widget build(BuildContext context) {
    final copy = offlineCopy(state);
    return Scaffold(
      backgroundColor: AppColors.pageBg,
      body: Center(
        child: Container(
          width: 440,
          padding: const EdgeInsets.all(36),
          decoration: BoxDecoration(
            color: AppColors.cardBg,
            borderRadius: BorderRadius.circular(16),
            boxShadow: const [
              BoxShadow(
                color: Color(0x1F0F172A),
                blurRadius: 32,
                offset: Offset(0, 8),
              ),
            ],
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Image.asset(
                'assets/images/mascot-main.png',
                width: 96,
                height: 96,
                errorBuilder: (_, _, _) => const Text(
                  '📡',
                  style: TextStyle(fontSize: 44),
                ),
              ),
              const SizedBox(height: 12),
              Text(
                copy.title,
                style: const TextStyle(
                  fontSize: 20,
                  fontWeight: FontWeight.w600,
                  color: AppColors.textPrimary,
                ),
              ),
              const SizedBox(height: 8),
              Text(
                copy.hint,
                textAlign: TextAlign.center,
                style: const TextStyle(
                  fontSize: 14,
                  height: 1.8,
                  color: AppColors.textSecondary,
                ),
              ),
              if (detail.isNotEmpty) ...[
                const SizedBox(height: 8),
                Text(
                  detail,
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                    fontSize: 13,
                    color: AppColors.textHint,
                  ),
                ),
              ],
              const SizedBox(height: 8),
              Text(
                secondsUntilRetry > 0
                    ? '$secondsUntilRetry 秒后自动重试'
                    : '正在重试…',
                style: const TextStyle(
                  fontSize: 13,
                  color: AppColors.infoGrayBlue,
                ),
              ),
              const SizedBox(height: 16),
              SizedBox(
                width: double.infinity,
                child: FilledButton(
                  onPressed: onRetry,
                  child: const Text('立即重试'),
                ),
              ),
              const SizedBox(height: 12),
              SizedBox(
                width: double.infinity,
                child: FilledButton.tonal(
                  onPressed: onChangeServer,
                  child: const Text('更换服务器地址'),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
