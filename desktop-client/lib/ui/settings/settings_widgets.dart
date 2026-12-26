/// 设置页共享：分组定义、通用小组件与对话框助手。
///
/// 设计系统（DESIGN-SYSTEM.md）：只用规范色值；状态标签 pill；
/// 圆角按钮 8px、卡片 12px；主按钮每屏一个视觉焦点；危险操作
/// 二次确认。
library;

import 'dart:math';
import 'dart:typed_data';

import 'package:flutter/material.dart';

import '../../theme/app_theme.dart';

/// 设置分组（原 9 组 + 补充的 2 组）。
enum SettingsGroup {
  basic,
  channels,
  channelAi,
  members,
  httpTools,
  quickLogin,
  pay,
  sla,
  workHours,
  demo,
  account,
  shortcuts,
  update,
}

/// 分组元信息：标题、图标、是否仅管理员、对应 settings 草稿键
/// （用于判脏；空表示该组不走 settings 草稿，改动即时生效）。
extension SettingsGroupInfo on SettingsGroup {
  String get title => switch (this) {
    SettingsGroup.basic => '基础与聊天窗口',
    SettingsGroup.channels => '接入渠道',
    SettingsGroup.channelAi => '渠道 AI 配置',
    SettingsGroup.members => '团队成员与技能组',
    SettingsGroup.httpTools => 'AI HTTP 工具',
    SettingsGroup.quickLogin => '快捷登录',
    SettingsGroup.pay => '支付配置',
    SettingsGroup.sla => '工单 SLA',
    SettingsGroup.workHours => '工作时间与上下线',
    SettingsGroup.demo => '演示数据',
    SettingsGroup.account => '账号与安全',
    SettingsGroup.shortcuts => '快捷键与发送',
    SettingsGroup.update => '版本更新',
  };

  IconData get icon => switch (this) {
    SettingsGroup.basic => Icons.chat_bubble_outline,
    SettingsGroup.channels => Icons.hub_outlined,
    SettingsGroup.channelAi => Icons.smart_toy_outlined,
    SettingsGroup.members => Icons.people_outline,
    SettingsGroup.httpTools => Icons.api_outlined,
    SettingsGroup.quickLogin => Icons.login_outlined,
    SettingsGroup.pay => Icons.payments_outlined,
    SettingsGroup.sla => Icons.schedule_outlined,
    SettingsGroup.workHours => Icons.access_time_outlined,
    SettingsGroup.demo => Icons.science_outlined,
    SettingsGroup.account => Icons.security_outlined,
    SettingsGroup.shortcuts => Icons.keyboard_outlined,
    SettingsGroup.update => Icons.system_update_outlined,
  };

  /// 仅管理员可见的分组。快捷键与发送是本机偏好，普通客服也可改
  /// 自己的；渠道 AI 配置登录客服只读可见（服务端
  /// v4.9.19 getChannelAiConfig，canEdit 认服务端
  /// 下发，普通客服无编辑控件）；版本更新含服务端
  /// 更新安装，仅管理员。
  bool get adminOnly =>
      this != SettingsGroup.account &&
      this != SettingsGroup.shortcuts &&
      this != SettingsGroup.channelAi;

  /// 该组在 settings 草稿对象里的键（用于判脏与保存）。
  /// 空 = 该组不读写 settings 草稿（成员/支付/演示走专用动作）。
  List<String> get draftKeys => switch (this) {
    SettingsGroup.basic => [
      'brandName',
      'welcome',
      'offlineMessage',
      'aiMode',
      'aiHandoffThreshold',
      'aiName',
      'widgetColor',
      'quickButtons',
      'notifyVisit',
      'notifyMessage',
      'soundReminder',
      'piiMaskEnabled',
      'unansweredAlertMinutes',
      'translationAutoReplyEnabled',
    ],
    SettingsGroup.channels => [
      'channels',
      'channelId',
      'assignStrategy',
      'queueEnabled',
      'returningCustomerFirst',
      'seatLimit',
      'occupancyTimeoutMinutes',
      'accountStatus',
      'memberLevelNames',
      'agents',
      'wechatKfEnabled',
      'wechatKfCorpId',
      'wechatKfSecret',
      'wechatKfToken',
      'wechatKfEncodingAesKey',
      'wechatKfOpenKfid',
      'pushCallbackEnabled',
      'pushCallbackUrl',
      'pushCallbackToken',
      'ocrEnabled',
      'ocrWebhookUrl',
      'ocrWebhookToken',
      'mcpServers',
      'conversationRetentionDays',
      'attachmentRetentionDays',
    ],
    SettingsGroup.channelAi => [],
    SettingsGroup.members => [],
    SettingsGroup.httpTools => ['httpTools'],
    SettingsGroup.quickLogin => [
      'wechatAppId',
      'wechatAppSecret',
      'wechatRedirectUri',
      'qqAppId',
      'qqAppKey',
      'qqRedirectUri',
      'quickLoginWechatEnabled',
      'quickLoginQqEnabled',
    ],
    SettingsGroup.pay => [],
    SettingsGroup.sla => ['sla'],
    SettingsGroup.workHours => ['workHours'],
    SettingsGroup.demo => [],
    SettingsGroup.account => [
      'verifySmsUrl',
      'verifySmsToken',
      'verifySmsTemplateId',
      'verifySmsSignName',
      'verifyEmailProvider',
      'verifyEmailUrl',
      'verifyEmailToken',
      'verifyEmailFrom',
    ],
    // 快捷键与发送是本机偏好，不走服务端 settings 草稿。
    SettingsGroup.shortcuts => [],
    SettingsGroup.update => [
      'updateServerUrl',
      'updateChannel',
      'updateAutoInstall',
    ],
  };
}

/// 头像选择结果（供 file_picker 的默认实现与测试注入共用）。
class AvatarPick {
  final Uint8List bytes;
  final String mimeType;
  final String fileName;

  const AvatarPick({
    required this.bytes,
    required this.mimeType,
    required this.fileName,
  });
}

/// 设置页分区卡片：白底、12px 圆角、1px 边框、16px 标题。
class SettingsSectionCard extends StatelessWidget {
  const SettingsSectionCard({
    super.key,
    required this.title,
    this.subtitle,
    this.trailing,
    required this.children,
  });

  final String title;
  final String? subtitle;
  final Widget? trailing;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    title,
                    style: const TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w600,
                      color: AppColors.textPrimary,
                    ),
                  ),
                ),
                if (trailing != null) trailing!,
              ],
            ),
            if (subtitle != null) ...[
              const SizedBox(height: 4),
              Text(
                subtitle!,
                style: const TextStyle(
                  fontSize: 13,
                  color: AppColors.textSecondary,
                ),
              ),
            ],
            const SizedBox(height: 12),
            ...children,
          ],
        ),
      ),
    );
  }
}

/// 说明文字（12px 辅助色）。
class SettingsHint extends StatelessWidget {
  const SettingsHint(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) {
    return Text(
      text,
      style: const TextStyle(fontSize: 12, color: AppColors.textHint),
    );
  }
}

/// 二次确认对话框。返回 true 表示确认，false/null 表示取消。
Future<bool?> showConfirmDialog(
  BuildContext context, {
  required String title,
  required String content,
  String confirmLabel = '确认',
  bool danger = false,
}) {
  return showDialog<bool>(
    context: context,
    builder: (context) => AlertDialog(
      title: Text(title),
      content: Text(content),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(false),
          child: const Text('取消'),
        ),
        ElevatedButton(
          style: danger
              ? ElevatedButton.styleFrom(
                  backgroundColor: AppColors.danger,
                  foregroundColor: Colors.white,
                )
              : null,
          onPressed: () => Navigator.of(context).pop(true),
          child: Text(confirmLabel),
        ),
      ],
    ),
  );
}

/// 设置页提示条：错误红底、成功绿底。
void showSettingsSnackBar(
  BuildContext context,
  String message, {
  bool isError = false,
}) {
  ScaffoldMessenger.of(context).showSnackBar(
    SnackBar(
      content: Text(message),
      backgroundColor: isError ? AppColors.danger : AppColors.success,
    ),
  );
}

/// 生成随机密码（成员添加时用，默认 12 位，含大小写字母与数字）。
String generateRandomPassword([int length = 12]) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  final random = Random.secure();
  return List<int>.generate(
    length,
    (_) => chars.codeUnitAt(random.nextInt(chars.length)),
  ).map(String.fromCharCode).join();
}

/// 本地时区渲染时间（服务端返回 ISO 字符串，见 API.md §1）。
String formatDateTime(DateTime? value) {
  if (value == null) return '—';
  final local = value.toLocal();
  final y = local.year.toString().padLeft(4, '0');
  final m = local.month.toString().padLeft(2, '0');
  final d = local.day.toString().padLeft(2, '0');
  final h = local.hour.toString().padLeft(2, '0');
  final min = local.minute.toString().padLeft(2, '0');
  return '$y-$m-$d $h:$min';
}

/// 带标签的开关行。
class SettingsSwitchRow extends StatelessWidget {
  const SettingsSwitchRow({
    super.key,
    required this.label,
    this.subtitle,
    required this.value,
    required this.onChanged,
  });

  final String label;
  final String? subtitle;
  final bool value;
  final ValueChanged<bool>? onChanged;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                label,
                style: const TextStyle(
                  fontSize: 14,
                  color: AppColors.textPrimary,
                ),
              ),
              if (subtitle != null)
                Text(
                  subtitle!,
                  style: const TextStyle(
                    fontSize: 12,
                    color: AppColors.textHint,
                  ),
                ),
            ],
          ),
        ),
        Switch(value: value, onChanged: onChanged),
      ],
    );
  }
}
