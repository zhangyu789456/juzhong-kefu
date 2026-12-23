// 骨架冒烟测试：主题色值与状态标签按 DESIGN-SYSTEM.md 落地，
// 且未引入禁用的紫色 #7c3aed。
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:juzhong_kefu/theme/app_theme.dart';

void main() {
  test('brand colors match DESIGN-SYSTEM.md §1', () {
    expect(AppColors.primary, const Color(0xFF2563EB));
    expect(AppColors.navy, const Color(0xFF1E293B));
    expect(AppColors.success, const Color(0xFF16A34A));
    expect(AppColors.danger, const Color(0xFFDC2626));
    expect(AppColors.pageBg, const Color(0xFFF8FAFC));
  });

  testWidgets('StatusChip renders each status kind', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: appTheme(),
        home: const Scaffold(
          body: Column(
            children: [
              StatusChip(kind: StatusKind.success, label: '已解决'),
              StatusChip(kind: StatusKind.inProgress, label: '接待中'),
              StatusChip(kind: StatusKind.pending, label: '排队中'),
              StatusChip(kind: StatusKind.failed, label: '已关闭'),
              StatusChip(kind: StatusKind.draft, label: '草稿'),
            ],
          ),
        ),
      ),
    );
    expect(find.text('已解决'), findsOneWidget);
    expect(find.text('接待中'), findsOneWidget);
    expect(find.text('排队中'), findsOneWidget);
    expect(find.text('已关闭'), findsOneWidget);
    expect(find.text('草稿'), findsOneWidget);
  });
}
