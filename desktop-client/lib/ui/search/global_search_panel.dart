/// 工作台全文检索（服务端 v1.9.0 searchAll）：搜索框下方结果面板。
///
/// - 输入防抖 350ms 后调 searchAll（与 Web 端一致），结果按
///   会话消息 / 工单 / 知识库分组，标题与片段高亮关键词；
/// - 点击直达（会话 / 工单页定位 / 知识库页定位，由工作台回调）；
/// - 键盘导航：搜索框内 ↑/↓ 移动选中、Enter 打开、Esc 清空
///   （按键处理在工作台搜索框的 Focus.onKeyEvent，选中状态在本控制器）；
/// - 旧服务器无 searchAll（未知接口）时自动降级：只显示一行提示，
///   不报错、不再重试，本地会话过滤照常工作。
library;

import 'dart:async';

import 'package:flutter/material.dart';

import '../../api/actions.dart';
import '../../api/api_client.dart';
import '../../models/models.dart';
import '../../theme/app_theme.dart';
import '../chat/chat_format.dart';

/// 全文检索状态控制器：防抖查询、结果、选中项、降级标记。
class GlobalSearchController extends ChangeNotifier {
  GlobalSearchController({required this.api});

  final JuzhongApi api;

  static const Duration debounce = Duration(milliseconds: 350);

  Timer? _timer;
  int _requestSeq = 0;

  /// 当前关键词（trim 后）；为空时面板隐藏。
  String keyword = '';

  bool loading = false;
  SearchAllResult? result;
  String? error;

  /// 旧服务器不支持全文检索（已降级，不再发请求）。
  bool unsupported = false;

  /// 键盘选中下标（按分组扁平顺序，-1 表示未选中）。
  int selectedIndex = -1;

  bool get visible => keyword.isNotEmpty;

  List<SearchHit> get orderedHits => result?.orderedHits ?? const [];

  SearchHit? get selectedHit {
    final hits = orderedHits;
    if (selectedIndex < 0 || selectedIndex >= hits.length) return null;
    return hits[selectedIndex];
  }

  /// 搜索框内容变化时调用（本地过滤由工作台另行处理）。
  void onKeywordChanged(String raw) {
    final kw = raw.trim();
    if (kw == keyword) return;
    keyword = kw;
    _timer?.cancel();
    selectedIndex = -1;
    if (kw.isEmpty) {
      _requestSeq++;
      loading = false;
      result = null;
      error = null;
      notifyListeners();
      return;
    }
    if (unsupported) {
      notifyListeners();
      return;
    }
    loading = true;
    error = null;
    notifyListeners();
    _timer = Timer(debounce, () => _run(kw));
  }

  /// 手动重试（错误状态下点“重试”）。
  void retry() {
    if (keyword.isEmpty || unsupported) return;
    _timer?.cancel();
    loading = true;
    error = null;
    notifyListeners();
    _run(keyword);
  }

  Future<void> _run(String kw) async {
    final seq = ++_requestSeq;
    try {
      final r = await api.searchAll(keyword: kw, limit: 30);
      if (seq != _requestSeq) return; // 已被更新的输入取代
      result = r;
      loading = false;
      error = null;
      selectedIndex = r.items.isEmpty ? -1 : 0;
    } on ApiException catch (e) {
      if (seq != _requestSeq) return;
      loading = false;
      if (isSearchUnsupportedMessage(e.message)) {
        unsupported = true;
        result = null;
        error = null;
      } else {
        error = e.message;
      }
    } catch (e) {
      if (seq != _requestSeq) return;
      loading = false;
      error = '搜索失败：$e';
    }
    notifyListeners();
  }

  /// 键盘 ↑/↓：移动选中（到头/到尾循环）。无结果时返回 false，
  /// 让按键落回搜索框默认行为（光标移动）。
  bool moveSelection(int delta) {
    final hits = orderedHits;
    if (hits.isEmpty) return false;
    selectedIndex = selectedIndex < 0
        ? (delta > 0 ? 0 : hits.length - 1)
        : (selectedIndex + delta) % hits.length;
    if (selectedIndex < 0) selectedIndex += hits.length;
    notifyListeners();
    return true;
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }
}

/// 关键词高亮文本（标题/片段共用）。
class HighlightedText extends StatelessWidget {
  const HighlightedText({
    super.key,
    required this.text,
    required this.keyword,
    required this.style,
    this.maxLines = 1,
  });

  final String text;
  final String keyword;
  final TextStyle style;
  final int maxLines;

  @override
  Widget build(BuildContext context) {
    final spans = highlightSpans(text, keyword);
    return Text.rich(
      TextSpan(
        children: [
          for (final s in spans)
            TextSpan(
              text: s.text,
              style: s.hit
                  ? style.copyWith(
                      color: AppColors.primary,
                      fontWeight: FontWeight.w700,
                      backgroundColor: AppColors.primaryLightBg,
                    )
                  : style,
            ),
        ],
      ),
      maxLines: maxLines,
      overflow: TextOverflow.ellipsis,
    );
  }
}

/// 全文检索结果面板（搜索框正下方，关键词非空时显示）。
class GlobalSearchPanel extends StatelessWidget {
  const GlobalSearchPanel({
    super.key,
    required this.controller,
    required this.onOpenHit,
  });

  final GlobalSearchController controller;

  /// 点击/回车打开一条命中（工作台负责切页与定位）。
  final ValueChanged<SearchHit> onOpenHit;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: controller,
      builder: (context, _) {
        if (!controller.visible) return const SizedBox.shrink();
        return Container(
          margin: const EdgeInsets.fromLTRB(12, 0, 12, 8),
          decoration: BoxDecoration(
            color: AppColors.pageBg,
            border: Border.all(color: AppColors.border),
            borderRadius: BorderRadius.circular(12),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            mainAxisSize: MainAxisSize.min,
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(10, 8, 10, 4),
                child: Text(
                  _headerText(),
                  style: const TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w500,
                    color: AppColors.textSecondary,
                  ),
                ),
              ),
              _body(),
            ],
          ),
        );
      },
    );
  }

  String _headerText() {
    if (controller.unsupported) return '全文检索不可用';
    final r = controller.result;
    if (controller.loading) return '全文检索（全部会话消息 / 工单 / 知识库）· 搜索中…';
    if (controller.error != null) return '全文检索失败';
    if (r != null) {
      return '全文检索（全部会话消息 / 工单 / 知识库）· ${r.total} 条'
          '${r.truncated ? '（结果较多，仅显示相关性靠前）' : ''}';
    }
    return '全文检索（全部会话消息 / 工单 / 知识库）';
  }

  Widget _body() {
    if (controller.unsupported) {
      return const Padding(
        padding: EdgeInsets.fromLTRB(10, 0, 10, 10),
        child: Text(
          '当前服务器版本不支持全文检索，已按本地会话过滤（升级服务器到 v1.9.0 后可用）。',
          style: TextStyle(fontSize: 12, color: AppColors.textHint),
        ),
      );
    }
    if (controller.error != null) {
      return Padding(
        padding: const EdgeInsets.fromLTRB(10, 0, 10, 8),
        child: Row(
          children: [
            Expanded(
              child: Text(
                controller.error!,
                style: const TextStyle(fontSize: 12, color: AppColors.danger),
              ),
            ),
            TextButton(onPressed: controller.retry, child: const Text('重试')),
          ],
        ),
      );
    }
    final r = controller.result;
    if (r != null && r.items.isEmpty && !controller.loading) {
      return Padding(
        padding: const EdgeInsets.fromLTRB(10, 0, 10, 10),
        child: Text(
          '没有命中「${controller.keyword}」的消息、工单或知识条目',
          style: const TextStyle(fontSize: 12, color: AppColors.textHint),
        ),
      );
    }
    if (r == null) return const SizedBox(height: 4);
    var flatIndex = -1;
    return ConstrainedBox(
      constraints: const BoxConstraints(maxHeight: 320),
      child: ListView(
        shrinkWrap: true,
        padding: const EdgeInsets.fromLTRB(6, 0, 6, 6),
        children: [
          for (final (kind, hits) in r.groups) ...[
            Padding(
              padding: const EdgeInsets.fromLTRB(4, 6, 4, 2),
              child: Text(
                '${kind.label}（${hits.length}）',
                style: const TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w600,
                  color: AppColors.textSecondary,
                ),
              ),
            ),
            for (final hit in hits)
              _HitRow(
                hit: hit,
                keyword: controller.keyword,
                selected: ++flatIndex == controller.selectedIndex,
                onTap: () => onOpenHit(hit),
              ),
          ],
        ],
      ),
    );
  }
}

class _HitRow extends StatelessWidget {
  const _HitRow({
    required this.hit,
    required this.keyword,
    required this.selected,
    required this.onTap,
  });

  final SearchHit hit;
  final String keyword;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final time = formatListTime(DateTime.tryParse(hit.createdAt)?.toLocal());
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(8),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
        decoration: BoxDecoration(
          color: selected ? AppColors.primaryLightBg : AppColors.cardBg,
          borderRadius: BorderRadius.circular(8),
          border: Border.all(
            color: selected ? AppColors.primary : Colors.transparent,
          ),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 5,
                    vertical: 1,
                  ),
                  decoration: BoxDecoration(
                    color: AppColors.primaryLightBg,
                    borderRadius: BorderRadius.circular(4),
                  ),
                  child: Text(
                    switch (hit.kind) {
                      SearchHitKind.message => '消息',
                      SearchHitKind.ticket => '工单',
                      SearchHitKind.knowledge => '知识库',
                    },
                    style: const TextStyle(
                      fontSize: 10,
                      color: AppColors.primary,
                    ),
                  ),
                ),
                const SizedBox(width: 6),
                Expanded(
                  child: HighlightedText(
                    text: hit.title.isEmpty ? '（无标题）' : hit.title,
                    keyword: keyword,
                    style: const TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                      color: AppColors.textPrimary,
                    ),
                  ),
                ),
                if (hit.isDemo)
                  const Padding(
                    padding: EdgeInsets.only(left: 4),
                    child: Text(
                      '演示',
                      style: TextStyle(fontSize: 10, color: AppColors.textHint),
                    ),
                  ),
                if (time.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(left: 6),
                    child: Text(
                      time,
                      style: const TextStyle(
                        fontSize: 10,
                        color: AppColors.textHint,
                      ),
                    ),
                  ),
              ],
            ),
            if (hit.snippet.isNotEmpty) ...[
              const SizedBox(height: 2),
              HighlightedText(
                text: hit.snippet,
                keyword: keyword,
                maxLines: 2,
                style: const TextStyle(
                  fontSize: 12,
                  color: AppColors.textSecondary,
                ),
              ),
            ],
            if (hit.meta.isNotEmpty) ...[
              const SizedBox(height: 1),
              Text(
                hit.meta,
                style: const TextStyle(fontSize: 10, color: AppColors.textHint),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
            ],
          ],
        ),
      ),
    );
  }
}
