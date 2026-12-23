/// 资金页「汇总与对账」页签（客户端 v0.22.0）：资金汇总
/// （getFundsSummary，专业版资金，只读）与本地对账自检
/// （reconcileFunds，管理员）。渠道账单对账需商户资质，
/// 未配置不伪造，服务端 note 原样展示。
library;

import 'package:flutter/material.dart';

import '../api/actions.dart';
import '../api/api_client.dart';
import '../models/channel_admin.dart';
import '../theme/app_theme.dart';
import 'call/transfer_helpers.dart';

class FundsSummaryTab extends StatefulWidget {
  const FundsSummaryTab({super.key, required this.api, required this.isAdmin});

  final JuzhongApi api;
  final bool isAdmin;

  @override
  State<FundsSummaryTab> createState() => _FundsSummaryTabState();
}

class _FundsSummaryTabState extends State<FundsSummaryTab> {
  String _range = 'all';
  FundsSummary? _summary;
  ReconcileFundsResult? _reconcile;
  String? _error;
  bool _loading = false;
  bool _reconciling = false;

  @override
  void initState() {
    super.initState();
    _loadSummary();
  }

  (String, String) _fromTo() {
    final now = DateTime.now();
    String d(DateTime t) =>
        '${t.year}-${t.month.toString().padLeft(2, '0')}-${t.day.toString().padLeft(2, '0')}';
    return switch (_range) {
      '7d' => (d(now.subtract(const Duration(days: 6))), d(now)),
      '30d' => (d(now.subtract(const Duration(days: 29))), d(now)),
      _ => ('', ''),
    };
  }

  Future<void> _loadSummary() async {
    setState(() => _loading = true);
    try {
      final (from, to) = _fromTo();
      final s = await widget.api.getFundsSummary(from: from, to: to);
      if (!mounted) return;
      setState(() {
        _summary = s;
        _error = null;
      });
    } catch (e) {
      if (!mounted) return;
      setState(
        () => _error = e is ApiException ? e.message : '汇总加载失败：$e',
      );
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _runReconcile() async {
    setState(() => _reconciling = true);
    try {
      final r = await widget.api.reconcileFunds();
      if (!mounted) return;
      setState(() {
        _reconcile = r;
        _error = null;
      });
    } catch (e) {
      if (!mounted) return;
      setState(
        () => _error = e is ApiException ? e.message : '对账失败：$e',
      );
    } finally {
      if (mounted) setState(() => _reconciling = false);
    }
  }

  Widget _rowLine(String label, FundsSummaryRow r) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 3),
      child: Row(
        children: [
          Expanded(
            child: Text(label, style: const TextStyle(fontSize: 13)),
          ),
          Text(
            '${r.count} 笔 · ${formatYuan(r.amountCents)}',
            style: const TextStyle(
              fontSize: 13,
              color: AppColors.textSecondary,
            ),
          ),
        ],
      ),
    );
  }

  Widget _group(String title, List<Widget> rows) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          title,
          style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
        ),
        const SizedBox(height: 6),
        if (rows.isEmpty)
          const Text(
            '暂无数据',
            style: TextStyle(fontSize: 13, color: AppColors.textHint),
          )
        else
          ...rows,
        const SizedBox(height: 16),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final s = _summary;
    final r = _reconcile;
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Wrap(
          spacing: 16,
          runSpacing: 8,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            const Text(
              '资金汇总',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
            ),
            SegmentedButton<String>(
              segments: const [
                ButtonSegment(value: '7d', label: Text('近 7 天')),
                ButtonSegment(value: '30d', label: Text('近 30 天')),
                ButtonSegment(value: 'all', label: Text('全部')),
              ],
              selected: {_range},
              onSelectionChanged: (v) {
                setState(() => _range = v.first);
                _loadSummary();
              },
            ),
            OutlinedButton(
              onPressed: _loading ? null : _loadSummary,
              child: Text(_loading ? '加载中…' : '刷新'),
            ),
          ],
        ),
        const SizedBox(height: 8),
        const Text(
          '全量口径汇总（不受列表条数截断），金额为订单/售后/账本/'
          '聊天转账红包的笔数与金额。',
          style: TextStyle(fontSize: 12, color: AppColors.textHint),
        ),
        if (_error != null) ...[
          const SizedBox(height: 12),
          Text(
            _error!,
            style: const TextStyle(fontSize: 13, color: AppColors.danger),
          ),
        ],
        const SizedBox(height: 16),
        if (s != null) ...[
          Wrap(
            spacing: 12,
            runSpacing: 12,
            children: [
              _TotalCard(
                label: '订单',
                value:
                    '${s.transactionCount} 笔 · ${formatYuan(s.transactionAmountCents)}',
              ),
              _TotalCard(
                label: '已完成售后',
                value: formatYuan(s.afterSaleCompletedCents),
              ),
              _TotalCard(
                label: '账本入账（已完成）',
                value: formatYuan(s.ledgerInCompletedCents),
              ),
              _TotalCard(
                label: '账本出账（已完成）',
                value: formatYuan(s.ledgerOutCompletedCents),
              ),
              _TotalCard(
                label: '聊天转账已打款',
                value: formatYuan(s.chatTransferPaidCents),
              ),
            ],
          ),
          const SizedBox(height: 20),
          _group(
            '订单（按状态）',
            s.transactions.map((e) => _rowLine(e.dim1, e)).toList(),
          ),
          _group(
            '售后单（按类型/状态）',
            s.afterSales
                .map((e) => _rowLine('${e.dim1} · ${e.dim2}', e))
                .toList(),
          ),
          _group(
            '资金账本（按关联/方向/状态）',
            s.ledger
                .map((e) => _rowLine('${e.dim1} · ${e.dim2} · ${e.dim3}', e))
                .toList(),
          ),
          _group(
            '聊天转账红包（按类型/状态）',
            s.chatTransfers
                .map((e) => _rowLine('${e.dim1} · ${e.dim2}', e))
                .toList(),
          ),
        ],
        const Divider(height: 32),
        Row(
          children: [
            const Text(
              '本地资金对账',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
            ),
            const SizedBox(width: 16),
            FilledButton(
              onPressed: widget.isAdmin && !_reconciling
                  ? _runReconcile
                  : null,
              child: Text(_reconciling ? '对账中…' : '开始对账'),
            ),
          ],
        ),
        const SizedBox(height: 8),
        Text(
          widget.isAdmin
              ? '只读自检本系统订单/售后/账本/转账一致性，不改数据。'
                    '与微信/支付宝渠道账单对账需商户资质与渠道账单文件，未配置不伪造。'
              : '本地对账仅管理员可执行，普通客服只看上方汇总。',
          style: const TextStyle(fontSize: 12, color: AppColors.textHint),
        ),
        if (r != null) ...[
          const SizedBox(height: 16),
          Row(
            children: [
              StatusChip(
                kind: r.issueCount == 0
                    ? StatusKind.success
                    : StatusKind.failed,
                label: r.issueCount == 0 ? '无不一致' : '发现 ${r.issueCount} 项问题',
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Text(
                  '订单 ${r.transactionCount} · 售后 ${r.afterSaleCount} · '
                  '账本 ${r.ledgerCount} · 转账 ${r.chatTransferCount}'
                  '${r.truncated ? ' · 问题超 200 项已截断' : ''}',
                  style: const TextStyle(
                    fontSize: 13,
                    color: AppColors.textSecondary,
                  ),
                ),
              ),
            ],
          ),
          if (r.note.isNotEmpty) ...[
            const SizedBox(height: 8),
            Text(
              r.note,
              style: const TextStyle(
                fontSize: 12,
                color: AppColors.textHint,
              ),
            ),
          ],
          const SizedBox(height: 12),
          for (final issue in r.issues)
            Container(
              padding: const EdgeInsets.symmetric(vertical: 8),
              decoration: const BoxDecoration(
                border: Border(bottom: BorderSide(color: AppColors.border)),
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  StatusChip(
                    kind: issue.severity == 'error'
                        ? StatusKind.failed
                        : StatusKind.pending,
                    label: issue.severity == 'error' ? '错误' : '警告',
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Text(
                      issue.message,
                      style: const TextStyle(fontSize: 13),
                    ),
                  ),
                ],
              ),
            ),
        ],
      ],
    );
  }
}

class _TotalCard extends StatelessWidget {
  const _TotalCard({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 210,
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppColors.cardBg,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: const TextStyle(fontSize: 12, color: AppColors.textHint),
          ),
          const SizedBox(height: 6),
          Text(
            value,
            style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
          ),
        ],
      ),
    );
  }
}
