/// 主题：按 DESIGN-SYSTEM.md（v1.0）落地。
///
/// 铁律：
/// - 只用规范 §1 表格里的色值；紫色 #7c3aed 已禁用，绝不出现。
/// - 一屏最多两种强调色（主蓝 + 一个状态色），橙色只做小面积点缀。
/// - 不用渐变做按钮与卡片背景；状态标签一律浅底 + 深色文字 + 细边框。
/// - 圆角：按钮/输入框 8px，卡片 12px，状态标签全圆角 pill。
library;

import 'package:flutter/material.dart';

/// 品牌与中性色（DESIGN-SYSTEM.md §1），全部固定十六进制。
abstract final class AppColors {
  // 品牌色
  static const Color navy = Color(0xFF1E293B); // 导航藏青
  static const Color navyDark = Color(0xFF0F172A); // 深色大面积背景
  static const Color primary = Color(0xFF2563EB); // 主蓝
  static const Color primaryHover = Color(0xFF1D4ED8); // 主蓝悬停/按下
  static const Color primaryLightBg = Color(0xFFEFF6FF); // 主蓝浅底
  static const Color success = Color(0xFF16A34A);
  static const Color successBg = Color(0xFFF0FDF4);
  static const Color warning = Color(0xFFF59E0B);
  static const Color warningBg = Color(0xFFFFFBEB);
  static const Color warningText = Color(0xFFB45309); // amber 深色，保证对比
  static const Color danger = Color(0xFFDC2626);
  static const Color dangerBg = Color(0xFFFEF2F2);
  static const Color infoGrayBlue = Color(0xFF64748B);
  static const Color accentOrange = Color(0xFFF97316); // 仅点缀
  static const Color accentOrangeBg = Color(0xFFFFF7ED);
  static const Color headsetYellow = Color(0xFFFACC15); // 仅小聚耳麦等形象元素

  // 中性色
  static const Color pageBg = Color(0xFFF8FAFC);
  static const Color cardBg = Color(0xFFFFFFFF);
  static const Color border = Color(0xFFE2E8F0);
  static const Color textPrimary = Color(0xFF0F172A);
  static const Color textSecondary = Color(0xFF475569);
  static const Color textHint = Color(0xFF94A3B8);
  static const Color disabled = Color(0xFFCBD5E1);
  static const Color draftBg = Color(0xFFF1F5F9); // 草稿/未开始底
}

ThemeData appTheme() {
  const radius8 = BorderRadius.all(Radius.circular(8));
  const radius12 = BorderRadius.all(Radius.circular(12));

  final colorScheme = const ColorScheme.light(
    primary: AppColors.primary,
    onPrimary: Colors.white,
    secondary: AppColors.navy,
    onSecondary: Colors.white,
    error: AppColors.danger,
    onError: Colors.white,
    surface: AppColors.cardBg,
    onSurface: AppColors.textPrimary,
  );

  return ThemeData(
    useMaterial3: true,
    colorScheme: colorScheme,
    scaffoldBackgroundColor: AppColors.pageBg,
    // 字体：系统字体栈，不引入外部字体（DESIGN-SYSTEM.md §4）。
    fontFamily: null,
    textTheme: const TextTheme(
      headlineMedium: TextStyle(
        fontSize: 20,
        height: 28 / 20,
        fontWeight: FontWeight.w600,
        color: AppColors.textPrimary,
      ),
      titleMedium: TextStyle(
        fontSize: 16,
        height: 24 / 16,
        fontWeight: FontWeight.w600,
        color: AppColors.textPrimary,
      ),
      bodyMedium: TextStyle(
        fontSize: 14,
        height: 22 / 14,
        color: AppColors.textPrimary,
      ),
      bodySmall: TextStyle(
        fontSize: 12,
        height: 18 / 12,
        color: AppColors.textHint,
      ),
      labelLarge: TextStyle(
        fontSize: 14,
        height: 20 / 14,
        fontWeight: FontWeight.w500,
      ),
    ),
    appBarTheme: const AppBarTheme(
      backgroundColor: AppColors.navy,
      foregroundColor: Colors.white,
      elevation: 0,
      centerTitle: false,
      titleTextStyle: TextStyle(
        fontSize: 16,
        fontWeight: FontWeight.w600,
        color: Colors.white,
      ),
    ),
    cardTheme: CardThemeData(
      color: AppColors.cardBg,
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: radius12,
        side: const BorderSide(color: AppColors.border),
      ),
      margin: EdgeInsets.zero,
    ),
    elevatedButtonTheme: ElevatedButtonThemeData(
      style: ElevatedButton.styleFrom(
        backgroundColor: AppColors.primary,
        foregroundColor: Colors.white,
        disabledBackgroundColor: AppColors.draftBg,
        disabledForegroundColor: AppColors.textHint,
        minimumSize: const Size(0, 36),
        padding: const EdgeInsets.symmetric(horizontal: 16),
        shape: const RoundedRectangleBorder(borderRadius: radius8),
        elevation: 0,
        textStyle: const TextStyle(fontSize: 14, fontWeight: FontWeight.w500),
      ).copyWith(
        // hover / 按下用主蓝深色。
        backgroundColor: WidgetStateProperty.resolveWith((states) {
          if (states.contains(WidgetState.disabled)) {
            return AppColors.draftBg;
          }
          if (states.contains(WidgetState.hovered) ||
              states.contains(WidgetState.pressed)) {
            return AppColors.primaryHover;
          }
          return AppColors.primary;
        }),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: AppColors.textPrimary,
        minimumSize: const Size(0, 36),
        padding: const EdgeInsets.symmetric(horizontal: 16),
        side: const BorderSide(color: AppColors.border),
        shape: const RoundedRectangleBorder(borderRadius: radius8),
        textStyle: const TextStyle(fontSize: 14, fontWeight: FontWeight.w500),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(
        foregroundColor: AppColors.primary,
        textStyle: const TextStyle(fontSize: 14, fontWeight: FontWeight.w500),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: AppColors.cardBg,
      contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      border: OutlineInputBorder(
        borderRadius: radius8,
        borderSide: const BorderSide(color: AppColors.border),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: radius8,
        borderSide: const BorderSide(color: AppColors.border),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: radius8,
        borderSide: const BorderSide(color: AppColors.primary, width: 1.5),
      ),
      errorBorder: OutlineInputBorder(
        borderRadius: radius8,
        borderSide: const BorderSide(color: AppColors.danger),
      ),
      hintStyle: const TextStyle(fontSize: 14, color: AppColors.textHint),
    ),
    dividerTheme: const DividerThemeData(
      color: AppColors.border,
      thickness: 1,
      space: 1,
    ),
  );
}

/// 状态种类（DESIGN-SYSTEM.md §2），颜色与语义一一对应。
enum StatusKind { success, inProgress, pending, failed, draft }

/// 状态胶囊标签：圆角 pill，12px / 字重 500，浅底 + 深色文字 + 细边框。
class StatusChip extends StatelessWidget {
  const StatusChip({super.key, required this.kind, required this.label});

  final StatusKind kind;
  final String label;

  (Color, Color, Color) get _colors => switch (kind) {
    StatusKind.success => (
      AppColors.successBg,
      AppColors.success,
      AppColors.success,
    ),
    StatusKind.inProgress => (
      AppColors.primaryLightBg,
      AppColors.primary,
      AppColors.primary,
    ),
    StatusKind.pending => (
      AppColors.warningBg,
      AppColors.warningText,
      AppColors.warning,
    ),
    StatusKind.failed => (
      AppColors.dangerBg,
      AppColors.danger,
      AppColors.danger,
    ),
    StatusKind.draft => (
      AppColors.draftBg,
      AppColors.infoGrayBlue,
      AppColors.border,
    ),
  };

  @override
  Widget build(BuildContext context) {
    final (bg, fg, border) = _colors;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: border.withValues(alpha: 0.4)),
      ),
      child: Text(
        label,
        style: TextStyle(fontSize: 12, fontWeight: FontWeight.w500, color: fg),
      ),
    );
  }
}
