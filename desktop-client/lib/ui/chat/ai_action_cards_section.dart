/// 工作台「办事动作卡」区（客户端 v0.29.0 候选对齐
/// 服务端 v4.9.13 候选「AI 办事动作卡安全版」，
/// v0.30.0 候选补服务端 v4.9.14 候选「记客户信息
/// 动作卡」，v0.31.0 候选补服务端 v4.9.15 候选
/// 执行回收标注，v0.32.0 候选补服务端 v4.9.16 候选
/// 「查订单物流」只读卡，v0.33.0 候选补服务端
/// v4.9.17 候选「看图片办事」图片识别卡：卡片明示
/// 「图片识别 · 关联图片消息 #编号」来源徽标与来源
/// 标注「图片识别（OCR Webhook 识别文字，本地规则
/// 提议，非 AI 生成）」，待确认卡确认/拒绝沿用现有
/// 逻辑、只读卡不给按钮）：访客办事意图（建工单/打标签）与自报
/// 客户信息（手机号/邮箱/微信号/称呼/偏好）只生成
/// 待客服确认卡，客服点「确认执行」/「确认记入
/// 资料」才真正执行/写入客户资料、点拒绝则不执行/
/// 不写入；查工单状态与查订单物流只读已直接执行
/// （查订单物流明示结局成功/失败/未配置/缺单号/
/// 限流/重复、工具类型与名称、脱敏单号、结果摘要/
/// 失败原因，来源本地规则识别；只读卡不给确认/拒绝
/// 按钮，失败可由访客补单号或重新发送重试，绝不
/// 误调 confirm/reject）。卡片明示动作
/// 类型、状态、脱敏参数摘要、记客户信息脱敏字段与
/// 预计写入位置（真实值永不下发、只展示脱敏值）、
/// 依据、风险提示、来源标注（本地规则识别，非 AI
/// 生成）、决定人/时刻、执行结果与失败原因；曾因
/// executing 超 10 分钟被服务端回收回待确认的卡
/// 明示回收次数与最近回收时刻（旧服务端无字段不
/// 展示）。处理中
/// 防重复点击；服务端拒绝（非接待客服、重复处理、
/// 执行失败回待确认）原样提示并刷新列表，处理后
/// 通知上层刷新 AI 判定审计与会话详情。
library;

import 'package:flutter/material.dart';

import '../../api/actions.dart';
import '../../api/api_client.dart';
import '../../models/models.dart';
import '../../theme/app_theme.dart';
import 'chat_format.dart';

class AiActionCardsSection extends StatefulWidget {
  const AiActionCardsSection({
    super.key,
    required this.api,
    required this.conversationId,
    this.onChanged,
    this.refreshSignal = 0,
  });

  final JuzhongApi api;
  final int conversationId;

  /// 确认/拒绝处理后回调（上层刷新审计与会话详情）。
  final VoidCallback? onChanged;

  /// 上层递增此值通知刷新（图片重新提取后新生成
  /// 图片识别动作卡，列表须同步出现）。
  final int refreshSignal;

  @override
  State<AiActionCardsSection> createState() => _AiActionCardsSectionState();
}

class _AiActionCardsSectionState extends State<AiActionCardsSection> {
  bool _loading = false;
  String _error = '';
  String _notice = '';
  AiActionCardPage? _page;

  /// 正在处理（确认/拒绝请求中）的卡 id，防重复点击。
  final Set<int> _busyIds = {};

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(AiActionCardsSection oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.conversationId != widget.conversationId) {
      _error = '';
      _notice = '';
      _page = null;
      _busyIds.clear();
      _load();
    } else if (oldWidget.refreshSignal != widget.refreshSignal) {
      _load(keepNotice: true);
    }
  }

  Future<void> _load({bool keepNotice = false}) async {
    if (_loading) return;
    setState(() {
      _loading = true;
      _error = '';
      if (!keepNotice) _notice = '';
    });
    try {
      final page = await widget.api.listAiActionCards(
        conversationId: widget.conversationId,
        status: 'all',
      );
      if (!mounted) return;
      setState(() => _page = page);
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _error = e.message);
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = '动作卡加载失败：$e');
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _decide(AiActionCard card, {required bool confirm}) async {
    // 只读卡（查工单状态/查订单物流）不可确认/拒绝，
    // 服务端会明确报错，客户端直接不发请求。
    if (!card.canDecide) return;
    if (_busyIds.contains(card.id)) return;
    setState(() {
      _busyIds.add(card.id);
      _error = '';
      _notice = '';
    });
    try {
      final result = confirm
          ? await widget.api.confirmAiActionCard(id: card.id)
          : await widget.api.rejectAiActionCard(id: card.id);
      if (!mounted) return;
      setState(() => _notice = result.message);
      await _load(keepNotice: true);
      widget.onChanged?.call();
    } on ApiException catch (e) {
      if (!mounted) return;
      // 服务端拒绝原样提示（非接待客服/重复处理/执行
      // 失败回待确认等），并刷新列表看最新状态与失败原因。
      final message = e.message;
      await _load();
      if (!mounted) return;
      setState(() => _error = message);
      widget.onChanged?.call();
    } catch (e) {
      if (!mounted) return;
      setState(
        () => _error = confirm
            ? (card.isRecordCustomerInfo ? '确认记入资料失败：$e' : '确认执行失败：$e')
            : '拒绝失败：$e',
      );
    } finally {
      if (mounted) setState(() => _busyIds.remove(card.id));
    }
  }

  @override
  Widget build(BuildContext context) {
    final page = _page;
    return Container(
      width: double.infinity,
      decoration: const BoxDecoration(
        color: AppColors.draftBg,
        border: Border(bottom: BorderSide(color: AppColors.border)),
      ),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const Text(
                  '办事动作卡',
                  style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    page == null
                        ? '写动作确认后才执行，拒绝不执行'
                        : '待确认 ${page.pendingCount} 张 · '
                              '写动作确认后才执行，拒绝不执行',
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.textHint,
                    ),
                  ),
                ),
                IconButton(
                  icon: const Icon(Icons.refresh, size: 16),
                  tooltip: '刷新动作卡',
                  onPressed: _loading ? null : () => _load(),
                  padding: EdgeInsets.zero,
                  constraints: const BoxConstraints(),
                ),
              ],
            ),
            if (_loading && page == null)
              const Padding(
                padding: EdgeInsets.only(top: 4),
                child: Text(
                  '加载动作卡…',
                  style: TextStyle(
                    fontSize: 13,
                    color: AppColors.textSecondary,
                  ),
                ),
              ),
            if (_error.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        _error,
                        style: const TextStyle(
                          fontSize: 13,
                          color: AppColors.danger,
                        ),
                      ),
                    ),
                    TextButton(
                      onPressed: _loading ? null : () => _load(),
                      child: const Text('重试'),
                    ),
                  ],
                ),
              ),
            if (_notice.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text(
                  _notice,
                  style: const TextStyle(
                    fontSize: 13,
                    color: AppColors.success,
                  ),
                ),
              ),
            if (page != null && page.items.isEmpty && _error.isEmpty)
              const Padding(
                padding: EdgeInsets.only(top: 2),
                child: Text(
                  '本会话暂无办事动作卡（访客说建工单/打标签/查工单状态/'
                  '查订单物流、自报手机号/邮箱/微信号/称呼/偏好，'
                  '或发订单截图/故障照片经图片识别时生成）。',
                  style: TextStyle(
                    fontSize: 12,
                    color: AppColors.textSecondary,
                  ),
                ),
              ),
            if (page != null && page.items.isNotEmpty)
              // 记客户信息卡字段多（脱敏字段+预计写入），
              // 上限放宽到 400 保证单卡确认按钮直接可见；
              // 多卡仍在区内滚动，不挤占聊天区。
              ConstrainedBox(
                constraints: const BoxConstraints(maxHeight: 400),
                child: SingleChildScrollView(
                  padding: const EdgeInsets.only(top: 6),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      for (final card in page.items)
                        _ActionCardView(
                          card: card,
                          busy: _busyIds.contains(card.id),
                          onConfirm: () => _decide(card, confirm: true),
                          onReject: () => _decide(card, confirm: false),
                        ),
                      if (page.note.isNotEmpty)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 2),
                          child: Text(
                            page.note,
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
      ),
    );
  }
}

class _ActionCardView extends StatelessWidget {
  const _ActionCardView({
    required this.card,
    required this.busy,
    required this.onConfirm,
    required this.onReject,
  });

  final AiActionCard card;
  final bool busy;
  final VoidCallback onConfirm;
  final VoidCallback onReject;

  @override
  Widget build(BuildContext context) {
    final pending = card.isPending;
    final decided = [
      if (card.decidedBy.isNotEmpty) '决定人：${card.decidedBy}',
      if (card.decidedAt != null) formatDayLabel(card.decidedAt!.toLocal()),
    ].join(' · ');
    return Container(
      width: double.infinity,
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(
        color: AppColors.cardBg,
        border: Border.all(color: AppColors.border),
        borderRadius: BorderRadius.circular(8),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            spacing: 8,
            runSpacing: 4,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              _Chip(
                text: card.displayLabel,
                bg: AppColors.primaryLightBg,
                fg: AppColors.primary,
              ),
              _Chip(
                text: card.statusLabel,
                bg: pending
                    ? AppColors.warningBg
                    : card.status == 'rejected' || card.status == 'failed'
                    ? AppColors.dangerBg
                    : AppColors.successBg,
                fg: pending
                    ? AppColors.warningText
                    : card.status == 'rejected' || card.status == 'failed'
                    ? AppColors.danger
                    : AppColors.success,
              ),
              if (card.isImageOcr)
                _Chip(
                  text: card.originBadgeLine,
                  bg: AppColors.primaryLightBg,
                  fg: AppColors.primary,
                ),
              if (card.isQueryOrderLogistics &&
                  card.queryStatusLabel.isNotEmpty)
                _Chip(
                  text: '结局：${card.queryStatusLabel}',
                  bg: card.queryStatus == 'success'
                      ? AppColors.successBg
                      : AppColors.dangerBg,
                  fg: card.queryStatus == 'success'
                      ? AppColors.success
                      : AppColors.danger,
                ),
              Text(
                card.displaySourceLabel,
                style: const TextStyle(
                  fontSize: 12,
                  color: AppColors.textSecondary,
                ),
              ),
              if (card.createdAt != null)
                Text(
                  formatDayLabel(card.createdAt!.toLocal()),
                  style: const TextStyle(
                    fontSize: 12,
                    color: AppColors.textHint,
                  ),
                ),
            ],
          ),
          if (card.paramSummary.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                card.paramSummary,
                style: const TextStyle(fontSize: 13),
              ),
            ),
          if (card.customerInfoFields.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  for (final field in card.customerInfoFields)
                    Text(
                      field.displayLine,
                      style: const TextStyle(fontSize: 13),
                    ),
                  const Text(
                    '以上为脱敏值，真实值不下发；确认后由服务端写入预计位置。',
                    style: TextStyle(fontSize: 12, color: AppColors.textHint),
                  ),
                ],
              ),
            ),
          if (card.isQueryOrderLogistics)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (card.queryKindLabel.isNotEmpty ||
                      card.queryStatusLabel.isNotEmpty)
                    Text(
                      [
                        if (card.queryKindLabel.isNotEmpty)
                          '查询类型：${card.queryKindLabel}',
                        if (card.queryStatusLabel.isNotEmpty)
                          '查询结局：${card.queryStatusLabel}',
                      ].join(' · '),
                      style: const TextStyle(fontSize: 13),
                    ),
                  if (card.toolDisplayLine.isNotEmpty)
                    Text(
                      card.toolDisplayLine,
                      style: const TextStyle(fontSize: 13),
                    ),
                  if (card.maskedNumbersLine.isNotEmpty)
                    Text(
                      '脱敏单号：${card.maskedNumbersLine}'
                      '（原文不下发）',
                      style: const TextStyle(fontSize: 13),
                    ),
                  if (card.resultSummary.isNotEmpty)
                    Text(
                      '查询结果摘要：${card.resultSummary}',
                      style: const TextStyle(fontSize: 13),
                    ),
                  if (card.failureReason.isNotEmpty)
                    Text(
                      '失败原因：${card.failureReason}',
                      style: const TextStyle(
                        fontSize: 13,
                        color: AppColors.danger,
                      ),
                    ),
                  Text(
                    card.readOnlyNote,
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.textHint,
                    ),
                  ),
                ],
              ),
            ),
          Padding(
            padding: const EdgeInsets.only(top: 2),
            child: Text(
              '依据：${card.basis}。风险提示：${card.riskNote}',
              style: const TextStyle(
                fontSize: 12,
                color: AppColors.textSecondary,
              ),
            ),
          ),
          if (card.executedResult.isNotEmpty && !card.isQueryOrderLogistics)
            Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Text(
                '执行结果：${card.executedResult}'
                '${decided.isNotEmpty ? '（$decided）' : ''}',
                style: const TextStyle(
                  fontSize: 12,
                  color: AppColors.textSecondary,
                ),
              ),
            )
          else if (decided.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Text(
                decided,
                style: const TextStyle(
                  fontSize: 12,
                  color: AppColors.textSecondary,
                ),
              ),
            ),
          if (card.hasRecovery)
            Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Text(
                '${card.recoveryLabel}'
                '${card.lastRecoveredAt != null ? '，最近回收：${formatDayLabel(card.lastRecoveredAt!.toLocal())}' : ''}。',
                style: const TextStyle(
                  fontSize: 12,
                  color: AppColors.warningText,
                ),
              ),
            ),
          if (card.failureReason.isNotEmpty &&
              pending &&
              !card.isQueryOrderLogistics)
            Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Text(
                '上次执行失败：${card.failureReason}，可处理后重试确认或拒绝。',
                style: const TextStyle(fontSize: 12, color: AppColors.danger),
              ),
            ),
          if (card.canDecide)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.end,
                children: [
                  OutlinedButton(
                    onPressed: busy ? null : onReject,
                    child: Text(busy ? '处理中…' : card.rejectButtonLabel),
                  ),
                  const SizedBox(width: 8),
                  FilledButton(
                    onPressed: busy ? null : onConfirm,
                    child: Text(
                      busy
                          ? (card.isRecordCustomerInfo ? '记入中…' : '执行中…')
                          : card.confirmButtonLabel,
                    ),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}

class _Chip extends StatelessWidget {
  const _Chip({required this.text, required this.bg, required this.fg});

  final String text;
  final Color bg;
  final Color fg;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        text,
        style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: fg),
      ),
    );
  }
}
