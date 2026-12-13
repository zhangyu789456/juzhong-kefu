/// 通话界面：来电弹窗、主叫等待、通话中界面、结束摘要。
///
/// 集成说明（工作台同事接入时参考）：
/// 把 [CallOverlay] 放在工作台 body 的 Stack 最上层，传入工作台持有
/// 的 [CallController]，它会按控制器阶段自动切换：
/// incoming → 来电卡片；dialing → 正在呼叫；active → 通话中界面；
/// ended → 结束摘要（带“转文字留言”提示）；idle → 不显示。
/// 来电扫描由控制器负责（工作台把最近会话 id 传给
/// [CallController.startIncomingScan]）。
///
/// 视觉（DESIGN-SYSTEM.md）：
/// - 视频等待背景用藏青（§8 唯一允许渐变的场景，这里用纯藏青
///   + 小聚占位，不用渐变也合规）；
/// - 挂断用大红按钮（危险红 #dc2626），接听用成功绿；
/// - 状态用 StatusChip，不用 emoji 做功能图标。
library;

import 'package:flutter/material.dart';

import '../../state/call_state.dart';
import '../../theme/app_theme.dart';
import 'primary_button.dart';
import 'transfer_helpers.dart';

/// 通话浮层：按控制器阶段自动切换显示内容。
class CallOverlay extends StatelessWidget {
  const CallOverlay({super.key, required this.controller});

  final CallController controller;

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: controller,
      builder: (context, _) {
        switch (controller.phase) {
          case CallPhase.incoming:
            return _CenterCard(child: IncomingCallCard(controller: controller));
          case CallPhase.dialing:
            return _CenterCard(child: DialingCard(controller: controller));
          case CallPhase.active:
            return ActiveCallView(controller: controller);
          case CallPhase.ended:
            return _CenterCard(child: EndedCallCard(controller: controller));
          case CallPhase.idle:
            return const SizedBox.shrink();
        }
      },
    );
  }
}

class _CenterCard extends StatelessWidget {
  const _CenterCard({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Container(
      color: Colors.black54,
      alignment: Alignment.center,
      child: child,
    );
  }
}

Widget _callCardShell(BuildContext context, {required List<Widget> children}) {
  return Container(
    width: 360,
    padding: const EdgeInsets.all(24),
    decoration: BoxDecoration(
      color: AppColors.cardBg,
      borderRadius: BorderRadius.circular(16),
      border: Border.all(color: AppColors.border),
      boxShadow: const [
        BoxShadow(
          color: Color.fromRGBO(15, 23, 42, 0.12),
          blurRadius: 32,
          offset: Offset(0, 12),
        ),
      ],
    ),
    child: Column(mainAxisSize: MainAxisSize.min, children: children),
  );
}

/// 来电卡片：访客来电时弹出，接听切到对应会话（控制器回调
/// onSwitchConversation 由工作台实现）。
class IncomingCallCard extends StatelessWidget {
  const IncomingCallCard({super.key, required this.controller});

  final CallController controller;

  @override
  Widget build(BuildContext context) {
    final call = controller.currentCall;
    final isVideo = call?.type == 'video';
    return _callCardShell(
      context,
      children: [
        CircleAvatar(
          radius: 32,
          backgroundColor: AppColors.primaryLightBg,
          child: Icon(
            isVideo ? Icons.videocam_outlined : Icons.phone_outlined,
            size: 28,
            color: AppColors.primary,
          ),
        ),
        const SizedBox(height: 12),
        Text(
          call?.callerName.isNotEmpty == true ? call!.callerName : '访客来电',
          style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
          textAlign: TextAlign.center,
        ),
        const SizedBox(height: 4),
        Text(
          isVideo ? '视频通话来电' : '语音通话来电',
          style: const TextStyle(fontSize: 14, color: AppColors.textSecondary),
        ),
        const SizedBox(height: 8),
        Text(
          '已响铃 ${formatCallDuration(controller.ringElapsed)}（60 秒无人接听记未接来电）',
          style: const TextStyle(fontSize: 12, color: AppColors.textHint),
        ),
        const SizedBox(height: 20),
        Row(
          children: [
            Expanded(
              child: OutlinedButton(
                onPressed: () => controller.rejectIncoming(),
                style: OutlinedButton.styleFrom(
                  foregroundColor: AppColors.danger,
                  side: const BorderSide(color: AppColors.danger),
                ),
                child: const Text('拒绝'),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: PrimaryButton(
                onPressed: () => controller.acceptIncoming(),
                backgroundColor: AppColors.success,
                child: const Text('接听'),
              ),
            ),
          ],
        ),
      ],
    );
  }
}

/// 主叫等待卡片：已发起、等对方接听，可取消。
class DialingCard extends StatelessWidget {
  const DialingCard({super.key, required this.controller});

  final CallController controller;

  @override
  Widget build(BuildContext context) {
    final call = controller.currentCall;
    final isVideo = call?.type == 'video';
    return _callCardShell(
      context,
      children: [
        const StatusChip(kind: StatusKind.inProgress, label: '正在呼叫'),
        const SizedBox(height: 12),
        Text(
          call?.calleeName.isNotEmpty == true
              ? call!.calleeName
              : (call?.callerName.isNotEmpty == true ? call!.callerName : '访客'),
          style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
          textAlign: TextAlign.center,
        ),
        const SizedBox(height: 4),
        Text(
          isVideo ? '视频通话呼叫中…' : '语音通话呼叫中…',
          style: const TextStyle(fontSize: 14, color: AppColors.textSecondary),
        ),
        const SizedBox(height: 8),
        Text(
          '已等待 ${formatCallDuration(controller.ringElapsed)}（60 秒无人接听记未接来电）',
          style: const TextStyle(fontSize: 12, color: AppColors.textHint),
        ),
        const SizedBox(height: 20),
        SizedBox(
          width: double.infinity,
          child: OutlinedButton(
            onPressed: () => controller.endCurrentCall(),
            style: OutlinedButton.styleFrom(
              foregroundColor: AppColors.danger,
              side: const BorderSide(color: AppColors.danger),
            ),
            child: const Text('取消呼叫'),
          ),
        ),
      ],
    );
  }
}

/// 通话中界面：计时、静音、摄像头开关、挂断大红按钮。
class ActiveCallView extends StatelessWidget {
  const ActiveCallView({super.key, required this.controller});

  final CallController controller;

  @override
  Widget build(BuildContext context) {
    final call = controller.currentCall;
    final isVideo = call?.type == 'video';
    return Container(
      color: AppColors.navyDark,
      child: Column(
        children: [
          // 对端画面区（视频通话）或语音通话占位。
          Expanded(
            child: isVideo
                ? controller.engine.buildRemoteVideoView()
                : Center(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Image.asset(
                          'assets/images/mascot-main.png',
                          width: 120,
                          height: 120,
                          errorBuilder: (_, _, _) => const Icon(
                            Icons.phone_in_talk_outlined,
                            size: 48,
                            color: Colors.white54,
                          ),
                        ),
                        const SizedBox(height: 16),
                        Text(
                          call?.callerName.isNotEmpty == true
                              ? call!.callerName
                              : '语音通话中',
                          style: const TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.w600,
                            color: Colors.white,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          controller.isMediaConnected
                              ? '对方声音已接通'
                              : '语音通话进行中',
                          style: const TextStyle(
                            fontSize: 12,
                            color: Colors.white70,
                          ),
                        ),
                      ],
                    ),
                  ),
          ),
          // 提示条：权限被拒 / 音视频待验证（二者只显示其一，权限优先）。
          if (controller.permissionDenied)
            _NoticeBar(
              text: controller.error ?? '无法访问麦克风/摄像头，请在系统设置中允许聚众客服使用麦克风与摄像头后重试。',
              kind: StatusKind.failed,
            )
          else if (controller.mediaNotice != null)
            _NoticeBar(text: controller.mediaNotice!, kind: StatusKind.pending),
          // 控制区。
          Container(
            padding: const EdgeInsets.fromLTRB(24, 12, 24, 24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  formatCallDuration(controller.elapsed),
                  style: const TextStyle(
                    fontSize: 24,
                    fontWeight: FontWeight.w700,
                    color: Colors.white,
                    fontFeatures: [FontFeature.tabularFigures()],
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  isVideo ? '视频通话' : '语音通话',
                  style: const TextStyle(fontSize: 12, color: Colors.white70),
                ),
                const SizedBox(height: 16),
                Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    _RoundControlButton(
                      icon: controller.isMuted
                          ? Icons.mic_off_outlined
                          : Icons.mic_outlined,
                      label: controller.isMuted ? '已静音' : '静音',
                      active: controller.isMuted,
                      onPressed: () => controller.toggleMute(),
                    ),
                    if (isVideo) ...[
                      const SizedBox(width: 24),
                      _RoundControlButton(
                        icon: controller.isCameraOff
                            ? Icons.videocam_off_outlined
                            : Icons.videocam_outlined,
                        label: controller.isCameraOff ? '摄像头已关' : '摄像头',
                        active: controller.isCameraOff,
                        onPressed: () => controller.toggleCamera(),
                      ),
                    ],
                    const SizedBox(width: 24),
                    // 挂断大红按钮。
                    Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        SizedBox(
                          width: 56,
                          height: 56,
                          child: ElevatedButton(
                            onPressed: () => controller.endCurrentCall(),
                            style: ElevatedButton.styleFrom(
                              backgroundColor: AppColors.danger,
                              foregroundColor: Colors.white,
                              shape: const CircleBorder(),
                              padding: EdgeInsets.zero,
                            ),
                            child: const Icon(Icons.call_end, size: 26),
                          ),
                        ),
                        const SizedBox(height: 6),
                        const Text(
                          '挂断',
                          style: TextStyle(fontSize: 12, color: Colors.white),
                        ),
                      ],
                    ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _RoundControlButton extends StatelessWidget {
  const _RoundControlButton({
    required this.icon,
    required this.label,
    required this.active,
    required this.onPressed,
  });

  final IconData icon;
  final String label;
  final bool active;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        SizedBox(
          width: 56,
          height: 56,
          child: ElevatedButton(
            onPressed: onPressed,
            style: ElevatedButton.styleFrom(
              backgroundColor: active
                  ? AppColors.primary
                  : Colors.white.withValues(alpha: 0.12),
              foregroundColor: Colors.white,
              shape: const CircleBorder(),
              padding: EdgeInsets.zero,
              elevation: 0,
            ),
            child: Icon(icon, size: 24),
          ),
        ),
        const SizedBox(height: 6),
        Text(label, style: const TextStyle(fontSize: 12, color: Colors.white)),
      ],
    );
  }
}

class _NoticeBar extends StatelessWidget {
  const _NoticeBar({required this.text, required this.kind});

  final String text;
  final StatusKind kind;

  @override
  Widget build(BuildContext context) {
    final (bg, fg) = switch (kind) {
      StatusKind.failed => (AppColors.dangerBg, AppColors.danger),
      StatusKind.pending => (AppColors.warningBg, AppColors.warningText),
      _ => (AppColors.primaryLightBg, AppColors.primary),
    };
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
      color: bg,
      child: Text(
        text,
        style: TextStyle(fontSize: 12, color: fg),
        textAlign: TextAlign.center,
      ),
    );
  }
}

/// 结束摘要卡片：通话结束/拒绝/未接听后展示，含转文字留言提示。
class EndedCallCard extends StatelessWidget {
  const EndedCallCard({super.key, required this.controller});

  final CallController controller;

  @override
  Widget build(BuildContext context) {
    return _callCardShell(
      context,
      children: [
        const Icon(Icons.call_end_outlined, size: 28, color: AppColors.infoGrayBlue),
        const SizedBox(height: 12),
        Text(
          controller.endSummary ?? '通话已结束',
          style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
          textAlign: TextAlign.center,
        ),
        if (controller.missedHint != null) ...[
          const SizedBox(height: 8),
          Text(
            controller.missedHint!,
            style: const TextStyle(
              fontSize: 14,
              color: AppColors.textSecondary,
            ),
            textAlign: TextAlign.center,
          ),
        ],
        const SizedBox(height: 20),
        SizedBox(
          width: double.infinity,
          child: PrimaryButton(
            onPressed: () => controller.dismissEnded(),
            child: const Text('关闭'),
          ),
        ),
      ],
    );
  }
}
