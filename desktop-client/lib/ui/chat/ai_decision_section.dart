/// 工作台「AI 判定依据」折叠区（客户端 v0.26.0 候选
/// 对齐服务端 v4.9.10，v0.29.0 候选补服务端 v4.9.13
/// 动作卡审计结果/来源标注，v0.31.0 候选升级为
/// 服务端 v4.9.15 候选判定链时间线
/// getAiDecisionChain）：默认折叠不占接待空间，
/// 展开时才请求；AI 判定/办事动作卡/引导流程/
/// 知识自学候选/动作卡回收按时刻升序串成时间线
/// （v0.32.0 候选补查订单物流只读条目：decision +
/// action_card 条目中的 action_readonly /
/// query_order_logistics 补中文标注、失败标红；
/// v0.33.0 候选补服务端 v4.9.17 图片识别条目
/// kind=image_recognition、title=「图片识别」，
/// 识别失败标红、未配置/限流标黄；v0.34.0 候选补
/// 服务端 v4.9.18 实时互译条目 kind=translation、
/// title=「实时互译」，翻译失败标红、未配置/语言
/// 不确定/限流标黄），
/// 逐条明示 kind 中文标注、标题/详情、来源、置信、
/// 原因、状态与关联编号，截断与 note 照单展示，
/// 无记录明示。字段照单展示服务端下发内容，不编造
/// 置信百分比；未配置大模型等口径由服务端
/// sourceLabel/note 如实下发，客户端不冒充 AI 生成。
/// 客服登录可见、访客不可见（服务端拦截）；加载
/// 失败原样展示可重试，旧服务端无此接口时如实提示
/// 需升级，不拖垮工作台页面。
library;

import 'package:flutter/material.dart';

import '../../api/actions.dart';
import '../../api/api_client.dart';
import '../../models/models.dart';
import '../../theme/app_theme.dart';
import 'chat_format.dart';

class AiDecisionSection extends StatefulWidget {
  const AiDecisionSection({
    super.key,
    required this.api,
    required this.conversationId,
    this.refreshSignal = 0,
  });

  final JuzhongApi api;
  final int conversationId;

  /// 上层递增此值通知刷新（动作卡确认/拒绝后判定链新增）。
  final int refreshSignal;

  @override
  State<AiDecisionSection> createState() => _AiDecisionSectionState();
}

class _AiDecisionSectionState extends State<AiDecisionSection> {
  bool _open = false;
  bool _loading = false;
  String _error = '';
  AiDecisionChain? _chain;

  @override
  void didUpdateWidget(AiDecisionSection oldWidget) {
    super.didUpdateWidget(oldWidget);
    // 切换会话：旧记录作废，折叠回默认态不串会话。
    if (oldWidget.conversationId != widget.conversationId) {
      _open = false;
      _loading = false;
      _error = '';
      _chain = null;
    } else if (oldWidget.refreshSignal != widget.refreshSignal) {
      // 动作卡已处理：展开中立即刷新，折叠时作废旧链
      // 下次展开重新请求，不看过期判定链。
      if (_open) {
        _load();
      } else {
        _chain = null;
      }
    }
  }

  Future<void> _load() async {
    if (_loading) return;
    setState(() {
      _loading = true;
      _error = '';
    });
    try {
      final chain = await widget.api.getAiDecisionChain(
        conversationId: widget.conversationId,
      );
      if (!mounted) return;
      setState(() => _chain = chain);
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _error = e.message);
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = '判定链加载失败：$e');
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _toggle() {
    setState(() => _open = !_open);
    if (_open && _chain == null && !_loading) _load();
  }

  /// 错误文案：旧服务端无判定链接口时如实提示需升级
  /// 并附服务端原话；其它失败原样展示。两种都可重试，
  /// 只影响本折叠区，不拖垮工作台。
  String get _errorText {
    if (isAiDecisionChainUnsupportedMessage(_error)) {
      return '当前服务端暂不支持判定链（getAiDecisionChain），'
          '升级服务端至 v4.9.15 后可查看。服务端原话：$_error';
    }
    return '判定链加载失败：$_error';
  }

  @override
  Widget build(BuildContext context) {
    final chain = _chain;
    return Container(
      width: double.infinity,
      decoration: const BoxDecoration(
        color: AppColors.draftBg,
        border: Border(bottom: BorderSide(color: AppColors.border)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          InkWell(
            onTap: _toggle,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
              child: Row(
                children: [
                  const Text(
                    'AI 判定依据',
                    style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700),
                  ),
                  const SizedBox(width: 8),
                  const Expanded(
                    child: Text(
                      '判定链时间线：判定/图片识别/动作卡/流程/自学候选/回收',
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(fontSize: 12, color: AppColors.textHint),
                    ),
                  ),
                  if (_open)
                    IconButton(
                      icon: const Icon(Icons.refresh, size: 16),
                      tooltip: '刷新判定链',
                      onPressed: _loading ? null : _load,
                      padding: EdgeInsets.zero,
                      constraints: const BoxConstraints(),
                    ),
                  const SizedBox(width: 4),
                  Text(
                    _open ? '收起' : '展开',
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.primary,
                    ),
                  ),
                  Icon(
                    _open ? Icons.expand_less : Icons.expand_more,
                    size: 18,
                    color: AppColors.textHint,
                  ),
                ],
              ),
            ),
          ),
          if (_open)
            ConstrainedBox(
              constraints: const BoxConstraints(maxHeight: 320),
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(16, 0, 16, 10),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (_loading && chain == null)
                      const Text(
                        '加载判定链…',
                        style: TextStyle(
                          fontSize: 13,
                          color: AppColors.textSecondary,
                        ),
                      ),
                    if (_error.isNotEmpty)
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Expanded(
                            child: Text(
                              _errorText,
                              style: const TextStyle(
                                fontSize: 13,
                                color: AppColors.danger,
                              ),
                            ),
                          ),
                          TextButton(
                            onPressed: _loading ? null : _load,
                            child: const Text('重试'),
                          ),
                        ],
                      ),
                    if (chain != null && chain.items.isEmpty)
                      const Text(
                        '本会话暂无 AI 判定链记录（升级前会话或未走 AI 接待）。',
                        style: TextStyle(
                          fontSize: 13,
                          color: AppColors.textSecondary,
                        ),
                      ),
                    if (chain != null)
                      for (var i = 0; i < chain.sortedItems.length; i++)
                        _ChainTimelineItem(
                          item: chain.sortedItems[i],
                          isLast: i == chain.sortedItems.length - 1,
                        ),
                    if (chain != null)
                      Padding(
                        padding: const EdgeInsets.only(top: 2),
                        child: Text(
                          '共 ${chain.total} 条判定链记录'
                          '${chain.truncated ? '，已截断，此处显示最近 ${chain.limit} 条' : ''}'
                          '${chain.note.isNotEmpty ? '。${chain.note}' : '。'}',
                          style: const TextStyle(
                            fontSize: 12,
                            color: AppColors.textHint,
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// 时间线一条：左侧圆点+竖线，右侧 kind 中文标注、
/// 标题/时刻、详情与来源/置信/原因/状态/关联编号。
class _ChainTimelineItem extends StatelessWidget {
  const _ChainTimelineItem({required this.item, required this.isLast});

  final AiDecisionChainItem item;
  final bool isLast;

  @override
  Widget build(BuildContext context) {
    final meta = [
      if (item.sourceLabel.isNotEmpty) '来源：${item.sourceLabel}',
      if (item.confidenceLabel.isNotEmpty) '置信：${item.confidenceLabel}',
      if (item.reason.isNotEmpty) '原因：${item.reason}',
      if (item.statusLabel.isNotEmpty) '状态：${item.statusLabel}',
      if (item.refId.isNotEmpty && item.refId != '0') '关联编号 #${item.refId}',
    ].join(' · ');
    // 图片识别条目：详情含识别状态 status=failed
    // 标红，未配置/未启用/限流标黄，成功中性。
    final imageWarn =
        item.isImageRecognition &&
        (item.detail.contains('status=not_configured') ||
            item.detail.contains('status=disabled') ||
            item.detail.contains('status=rate_limited'));
    // 实时互译条目：未配置/未开启/语言不确定/限流
    // 标黄（只显示/发送原文），失败标红。
    final translationWarn =
        item.isTranslation &&
        (item.detail.contains('status=not_configured') ||
            item.detail.contains('status=disabled') ||
            item.detail.contains('status=uncertain') ||
            item.detail.contains('status=rate_limited'));
    final warn =
        item.isRecovery ||
        item.status == 'pending' ||
        item.status == 'stuck' ||
        item.status == 'transferred' ||
        imageWarn ||
        translationWarn;
    final danger =
        item.status == 'failed' ||
        item.status == 'failure' ||
        item.status == 'action_failed' ||
        (item.isImageRecognition && item.detail.contains('status=failed')) ||
        (item.isTranslation && item.detail.contains('status=failed'));
    return IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SizedBox(
            width: 18,
            child: Column(
              children: [
                Container(
                  width: 9,
                  height: 9,
                  margin: const EdgeInsets.only(top: 5),
                  decoration: BoxDecoration(
                    color: danger
                        ? AppColors.danger
                        : warn
                        ? AppColors.warningText
                        : AppColors.success,
                    shape: BoxShape.circle,
                  ),
                ),
                if (!isLast)
                  const Expanded(
                    child: VerticalDivider(
                      width: 1,
                      thickness: 1,
                      color: AppColors.border,
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(width: 6),
          Expanded(
            child: Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Wrap(
                    spacing: 8,
                    runSpacing: 4,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 2,
                        ),
                        decoration: BoxDecoration(
                          color: danger
                              ? AppColors.dangerBg
                              : warn
                              ? AppColors.warningBg
                              : AppColors.successBg,
                          borderRadius: BorderRadius.circular(999),
                        ),
                        child: Text(
                          item.kindLabel,
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                            color: danger
                                ? AppColors.danger
                                : warn
                                ? AppColors.warningText
                                : AppColors.success,
                          ),
                        ),
                      ),
                      Text(
                        item.displayTitle,
                        style: const TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      if (item.at != null)
                        Text(
                          formatDayLabel(item.at!.toLocal()),
                          style: const TextStyle(
                            fontSize: 12,
                            color: AppColors.textHint,
                          ),
                        ),
                    ],
                  ),
                  if (item.displayDetail.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 2),
                      child: Text(
                        item.displayDetail,
                        style: const TextStyle(fontSize: 13),
                      ),
                    ),
                  if (meta.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 2),
                      child: Text(
                        meta,
                        style: const TextStyle(
                          fontSize: 12,
                          color: AppColors.textSecondary,
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
