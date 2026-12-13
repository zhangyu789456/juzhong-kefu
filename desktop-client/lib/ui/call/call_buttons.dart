/// 通话入口按钮（工作台顶栏与聊天区共用）。
///
/// 布局约定（RESEARCH.md §八建议 5，只借鉴思路）：
/// 表情与贴纸、图片、文件、转账红包等入口放在聊天输入框工具条
/// **第二排**，不要挤占输入框。摆位置由工作台同事负责；
/// 这里把语音/视频通话按钮做成**独立的可复用组件**交给工作台
/// 同事摆到工具条第二排：
///
/// ```dart
/// // 聊天输入框工具条第二排（工作台同事摆放位置）：
/// Row(
///   children: [
///     // …表情、图片、文件入口（其他同事的组件）…
///     VoiceCallButton(
///       enabled: selectedConversation != null && !controller.isInCall,
///       disabledReason: '请先选择一个会话',
///       onPressed: () => controller.startOutgoingCall(
///         conversationId: selectedConversation!.id,
///         type: 'voice',
///       ),
///     ),
///     const SizedBox(width: 8),
///     VideoCallButton(
///       enabled: selectedConversation != null && !controller.isInCall,
///       disabledReason: '请先选择一个会话',
///       onPressed: () => controller.startOutgoingCall(
///         conversationId: selectedConversation!.id,
///         type: 'video',
///       ),
///     ),
///   ],
/// )
/// ```
///
/// 按钮本身不直接调 API，只通过回调把操作交给调用方；
/// [CallButtons] 是两者的组合（工作台顶栏用）。
library;

import 'package:flutter/material.dart';

import '../../theme/app_theme.dart';

/// 语音通话入口按钮（独立组件，可单独摆到工具条第二排）。
class VoiceCallButton extends StatelessWidget {
  const VoiceCallButton({
    super.key,
    required this.onPressed,
    this.enabled = true,
    this.compact = false,
    this.disabledReason,
  });

  /// 用户点击时回调（调用方调 CallController.startOutgoingCall，
  /// type='voice'）。
  final VoidCallback onPressed;

  /// 是否可用（未选会话或已有通话时为 false，置灰）。
  final bool enabled;

  /// 紧凑模式（聊天区工具栏用小图标按钮）。
  final bool compact;

  /// 不可用时悬停/长按提示的原因（如“请先选择一个会话”）。
  final String? disabledReason;

  @override
  Widget build(BuildContext context) {
    return _CallIconButton(
      icon: Icons.phone_outlined,
      tooltip: enabled ? '语音通话' : (disabledReason ?? '语音通话（不可用）'),
      size: compact ? 32 : 36,
      iconSize: compact ? 18 : 20,
      enabled: enabled,
      onPressed: onPressed,
    );
  }
}

/// 视频通话入口按钮（独立组件，可单独摆到工具条第二排）。
class VideoCallButton extends StatelessWidget {
  const VideoCallButton({
    super.key,
    required this.onPressed,
    this.enabled = true,
    this.compact = false,
    this.disabledReason,
  });

  /// 用户点击时回调（调用方调 CallController.startOutgoingCall，
  /// type='video'）。
  final VoidCallback onPressed;

  /// 是否可用（未选会话或已有通话时为 false，置灰）。
  final bool enabled;

  /// 紧凑模式（聊天区工具栏用小图标按钮）。
  final bool compact;

  /// 不可用时悬停/长按提示的原因（如“请先选择一个会话”）。
  final String? disabledReason;

  @override
  Widget build(BuildContext context) {
    return _CallIconButton(
      icon: Icons.videocam_outlined,
      tooltip: enabled ? '视频通话' : (disabledReason ?? '视频通话（不可用）'),
      size: compact ? 32 : 36,
      iconSize: compact ? 18 : 20,
      enabled: enabled,
      onPressed: onPressed,
    );
  }
}

/// 语音/视频通话入口按钮组（工作台顶栏用，两按钮的组合）。
class CallButtons extends StatelessWidget {
  const CallButtons({
    super.key,
    required this.onStartCall,
    this.enabled = true,
    this.compact = false,
    this.disabledReason,
  });

  /// 用户点语音/视频时回调，参数为 'voice' 或 'video'。
  final void Function(String type) onStartCall;

  /// 是否可用（未选会话或已有通话时为 false）。
  final bool enabled;

  /// 紧凑模式（聊天区工具栏用小图标按钮）。
  final bool compact;

  /// 不可用时悬停/长按提示的原因（如“请先选择一个会话”）。
  final String? disabledReason;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        VoiceCallButton(
          enabled: enabled,
          compact: compact,
          disabledReason: disabledReason,
          onPressed: () => onStartCall('voice'),
        ),
        const SizedBox(width: 8),
        VideoCallButton(
          enabled: enabled,
          compact: compact,
          disabledReason: disabledReason,
          onPressed: () => onStartCall('video'),
        ),
      ],
    );
  }
}

class _CallIconButton extends StatelessWidget {
  const _CallIconButton({
    required this.icon,
    required this.tooltip,
    required this.size,
    required this.iconSize,
    required this.enabled,
    required this.onPressed,
  });

  final IconData icon;
  final String tooltip;
  final double size;
  final double iconSize;
  final bool enabled;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    return Tooltip(
      message: tooltip,
      child: SizedBox(
        width: size,
        height: size,
        child: IconButton(
          icon: Icon(icon, size: iconSize),
          color: enabled ? AppColors.infoGrayBlue : AppColors.disabled,
          hoverColor: AppColors.primaryLightBg,
          onPressed: enabled ? onPressed : null,
          padding: EdgeInsets.zero,
        ),
      ),
    );
  }
}
