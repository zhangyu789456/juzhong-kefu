/// 主按钮（PrimaryButton）：通话与资金模块的主操作按钮。
///
/// 像素口径（SCREENSHOT-RESEARCH.md）：
/// - 各家主按钮高度在 46–52px 之间（合从 52/46、Udesk 46、智齿 48），
///   这里取中间值 **48px**；
/// - 主蓝用聚众客服自己的品牌色 [AppColors.primary]（#2563eb），
///   不用合从的 #2f6fe4；
/// - 精确字号未实测，字号/字重按 DESIGN-SYSTEM.md §4（按钮文字
///   14px / 500）与 app_theme 的 ElevatedButton 样式，只改高度。
///
/// 次按钮（取消、拒绝、刷新、导出等）不走这里，继续用主题默认
/// 36px 的 ElevatedButton / OutlinedButton / TextButton。
library;

import 'package:flutter/material.dart';

import '../../theme/app_theme.dart';

/// 主按钮高度：46–52px 区间内取 48px。
const double kPrimaryButtonHeight = 48.0;

/// 主操作按钮：高 48px、主蓝底白字（可通过 [backgroundColor] 覆盖，
/// 如接听按钮用成功绿），圆角 8px，与 app_theme 的按钮样式一致。
class PrimaryButton extends StatelessWidget {
  const PrimaryButton({
    super.key,
    required this.onPressed,
    required this.child,
    this.backgroundColor,
    this.icon,
  });

  /// 点击回调；为 null 时置灰（主题 disabled 样式）。
  final VoidCallback? onPressed;

  /// 按钮文字（一般为 Text）。
  final Widget child;

  /// 背景色；不传时用主蓝 #2563eb。
  final Color? backgroundColor;

  /// 可选前置图标。
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final style = ElevatedButton.styleFrom(
      backgroundColor: backgroundColor,
      minimumSize: const Size(0, kPrimaryButtonHeight),
      padding: const EdgeInsets.symmetric(horizontal: 16),
    );
    if (icon != null) {
      return ElevatedButton.icon(
        onPressed: onPressed,
        style: style,
        icon: Icon(icon, size: 16),
        label: child,
      );
    }
    return ElevatedButton(onPressed: onPressed, style: style, child: child);
  }
}
