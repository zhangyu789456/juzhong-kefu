/// 交易资金页：交易记录 / 售后单 / 资金账本 / 支付配置。
///
/// 依据 API.md §3.15、§2.7、§2.9：
/// - 交易记录：listTransactions（普通客服可查看），管理员新增
///   createTransaction；
/// - 售后单：createAfterSale（退款全额/部分与扣款，原因必填，
///   >1000 元二次确认）、executeAfterSalePayout（管理员执行打款，
///   失败写 failureReason、账本同步 failed）、confirmAfterSaleVoucher
///   （管理员凭凭证确认，售后完成回写订单状态）、listAfterSales；
/// - 资金账本：listLedger 筛选、exportLedgerCsv 导出（管理员）；
/// - 支付配置：getPayConfig 查看（商户号打码、密钥永不回显），
///   只做查看与跳转入口——配置页本身由设置同事做，这里不重复做，
///   也不调 savePayConfig。
///
/// 角色口径：普通客服可查看记录与提交售后申请；打款/凭证/导出/
/// 新增订单仍仅管理员（服务端校验，客户端按角色置灰）。
/// 三个列表按 API.md §4.1 以 10 秒固定间隔轮询；未配置支付渠道时
/// 打款类入口置灰并明示，绝不伪造成功。
library;

import 'dart:convert';
import 'dart:typed_data';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';

import '../api/actions.dart';
import '../api/api_client.dart';
import '../api/polling.dart';
import '../models/transaction.dart';
import '../theme/app_theme.dart';
import 'call/primary_button.dart';
import 'call/transfer_helpers.dart';
import 'funds_summary_tab.dart';

/// 交易资金页。
class FundsPage extends StatefulWidget {
  const FundsPage({
    super.key,
    required this.api,
    required this.isAdmin,
    this.myAgentName = '',
    this.onOpenSettings,
  });

  final JuzhongApi api;

  /// 是否为管理员（决定打款/凭证/导出/新增订单入口是否可用）。
  final bool isAdmin;

  /// 本人客服名（售后作废权限：普通客服只能作废自己申请的单）。
  final String myAgentName;

  /// “前往设置页配置支付渠道”跳转回调（设置页由设置同事负责；
  /// 为 null 时按钮置灰并提示）。
  final VoidCallback? onOpenSettings;

  @override
  State<FundsPage> createState() => _FundsPageState();
}

class _FundsPageState extends State<FundsPage>
    with SingleTickerProviderStateMixin {
  late final TabController _tabController;
  late final PollingTimer _timer;

  // -- 交易记录 --
  List<Transaction> _transactions = const [];
  String? _txStatus;
  final _txSearchController = TextEditingController();

  // -- 售后单 --
  List<AfterSale> _afterSales = const [];
  String? _asStatus;
  final _asFromController = TextEditingController();
  final _asToController = TextEditingController();

  // -- 账本 --
  List<LedgerEntry> _ledger = const [];
  String? _ledgerStatus;
  String? _ledgerRefType;
  final _ledgerFromController = TextEditingController();
  final _ledgerToController = TextEditingController();

  // -- 支付配置 --
  PayConfig? _payConfig;

  String? _error;
  bool _loading = false;

  @override
  void initState() {
    super.initState();
    _tabController = TabController(length: 5, vsync: this);
    _tabController.addListener(_onTabChanged);
    _timer = PollingTimer(onTick: _loadCurrentTab);
    _timer.startTenSeconds();
    _loadCurrentTab();
  }

  @override
  void dispose() {
    _timer.dispose();
    _tabController.removeListener(_onTabChanged);
    _tabController.dispose();
    _txSearchController.dispose();
    _asFromController.dispose();
    _asToController.dispose();
    _ledgerFromController.dispose();
    _ledgerToController.dispose();
    super.dispose();
  }

  void _onTabChanged() {
    if (_tabController.indexIsChanging) return;
    _loadCurrentTab();
  }

  Future<void> _loadCurrentTab() async {
    switch (_tabController.index) {
      case 0:
        await _loadTransactions();
      case 1:
        await _loadAfterSales();
      case 2:
        await _loadLedger();
      case 3:
        break; // 汇总与对账页签自加载，不轮询
      case 4:
        await _loadPayConfig();
    }
  }

  Future<void> _loadTransactions() async {
    try {
      final items = await widget.api.listTransactions(
        status: _txStatus,
        search: _txSearchController.text.trim().isEmpty
            ? null
            : _txSearchController.text.trim(),
      );
      if (!mounted) return;
      setState(() {
        _transactions = items;
        _error = null;
      });
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  Future<void> _loadAfterSales() async {
    try {
      final items = await widget.api.listAfterSales(
        status: _asStatus,
        from: _asFromController.text.trim().isEmpty
            ? null
            : _asFromController.text.trim(),
        to: _asToController.text.trim().isEmpty
            ? null
            : _asToController.text.trim(),
      );
      if (!mounted) return;
      setState(() {
        _afterSales = items;
        _error = null;
      });
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  Future<void> _loadLedger() async {
    try {
      final items = await widget.api.listLedger(
        status: _ledgerStatus,
        refType: _ledgerRefType,
        from: _ledgerFromController.text.trim().isEmpty
            ? null
            : _ledgerFromController.text.trim(),
        to: _ledgerToController.text.trim().isEmpty
            ? null
            : _ledgerToController.text.trim(),
      );
      if (!mounted) return;
      setState(() {
        _ledger = items;
        _error = null;
      });
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  Future<void> _loadPayConfig() async {
    try {
      final config = await widget.api.getPayConfig();
      if (!mounted) return;
      setState(() {
        _payConfig = config;
        _error = null;
      });
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  void _snack(String message, {bool isError = false}) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(message),
        backgroundColor: isError ? AppColors.danger : AppColors.navy,
      ),
    );
  }

  // ==================== 交易记录 ====================

  Future<void> _showCreateTransaction() async {
    final seller = TextEditingController();
    final buyer = TextEditingController();
    final product = TextEditingController();
    final amount = TextEditingController();
    final orderNo = TextEditingController();
    String? error;
    final ok = await showDialog<bool>(
      context: context,
      builder: (context) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: const Text('新增订单'),
          content: SizedBox(
            width: 360,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: orderNo,
                  decoration: const InputDecoration(
                    labelText: '订单号（可选，空时自动生成）',
                  ),
                ),
                TextField(
                  controller: seller,
                  decoration: const InputDecoration(labelText: '卖家 *'),
                ),
                TextField(
                  controller: buyer,
                  decoration: const InputDecoration(labelText: '买家 *'),
                ),
                TextField(
                  controller: product,
                  decoration: const InputDecoration(labelText: '商品 *'),
                ),
                TextField(
                  controller: amount,
                  keyboardType: const TextInputType.numberWithOptions(
                    decimal: true,
                  ),
                  decoration: const InputDecoration(
                    labelText: '金额（元） *',
                    prefixText: '¥ ',
                  ),
                ),
                if (error != null) ...[
                  const SizedBox(height: 8),
                  Text(
                    error!,
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.danger,
                    ),
                  ),
                ],
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(context).pop(false),
              child: const Text('取消'),
            ),
            PrimaryButton(
              onPressed: () {
                final yuan = double.tryParse(amount.text.trim());
                if (seller.text.trim().isEmpty ||
                    buyer.text.trim().isEmpty ||
                    product.text.trim().isEmpty) {
                  setDialogState(() => error = '卖家、买家、商品均为必填');
                  return;
                }
                if (yuan == null || yuan <= 0) {
                  setDialogState(() => error = '请输入大于 0 的金额');
                  return;
                }
                Navigator.of(context).pop(true);
              },
              child: const Text('创建'),
            ),
          ],
        ),
      ),
    );
    if (ok != true || !mounted) {
      seller.dispose();
      buyer.dispose();
      product.dispose();
      amount.dispose();
      orderNo.dispose();
      return;
    }
    setState(() => _loading = true);
    try {
      await widget.api.createTransaction(
        sellerName: seller.text.trim(),
        buyerName: buyer.text.trim(),
        productName: product.text.trim(),
        amountCents: yuanToCents(double.parse(amount.text.trim())),
        orderNo: orderNo.text.trim().isEmpty ? null : orderNo.text.trim(),
      );
      _snack('订单已创建');
      await _loadTransactions();
    } on ApiException catch (e) {
      _snack(e.message, isError: true);
    } finally {
      if (mounted) setState(() => _loading = false);
      seller.dispose();
      buyer.dispose();
      product.dispose();
      amount.dispose();
      orderNo.dispose();
    }
  }

  // ==================== 售后单 ====================

  Future<void> _showCreateAfterSale() async {
    final txId = TextEditingController();
    final amount = TextEditingController();
    final reason = TextEditingController();
    String type = 'refund';
    String? error;
    final confirmed = await showDialog<_AfterSaleDraft>(
      context: context,
      builder: (context) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: const Text('新建售后单'),
          content: SizedBox(
            width: 360,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: txId,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(
                    labelText: '订单 id *',
                    hintText: '交易记录中的订单编号',
                  ),
                ),
                const SizedBox(height: 8),
                DropdownButtonFormField<String>(
                  initialValue: type,
                  decoration: const InputDecoration(labelText: '类型'),
                  items: const [
                    DropdownMenuItem(value: 'refund', child: Text('退款')),
                    DropdownMenuItem(value: 'deduction', child: Text('扣款')),
                  ],
                  onChanged: (v) => setDialogState(() => type = v ?? 'refund'),
                ),
                TextField(
                  controller: amount,
                  keyboardType: const TextInputType.numberWithOptions(
                    decimal: true,
                  ),
                  decoration: const InputDecoration(
                    labelText: '金额（元） *',
                    prefixText: '¥ ',
                    hintText: '超过 1000 元需二次确认',
                  ),
                ),
                TextField(
                  controller: reason,
                  maxLength: 300,
                  decoration: const InputDecoration(
                    labelText: '原因 *',
                    hintText: '请填写售后原因（必填）',
                  ),
                ),
                if (error != null) ...[
                  const SizedBox(height: 8),
                  Text(
                    error!,
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.danger,
                    ),
                  ),
                ],
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(context).pop(null),
              child: const Text('取消'),
            ),
            PrimaryButton(
              onPressed: () {
                final id = int.tryParse(txId.text.trim());
                final yuan = double.tryParse(amount.text.trim());
                if (id == null || id <= 0) {
                  setDialogState(() => error = '请输入有效的订单 id');
                  return;
                }
                if (yuan == null || yuan <= 0) {
                  setDialogState(() => error = '请输入大于 0 的金额');
                  return;
                }
                if (reason.text.trim().isEmpty) {
                  setDialogState(() => error = '原因必填');
                  return;
                }
                Navigator.of(context).pop(
                  _AfterSaleDraft(
                    transactionId: id,
                    type: type,
                    amountCents: yuanToCents(yuan),
                    reason: reason.text.trim(),
                  ),
                );
              },
              child: const Text('提交'),
            ),
          ],
        ),
      ),
    );
    txId.dispose();
    amount.dispose();
    reason.dispose();
    if (confirmed == null || !mounted) return;
    await _submitAfterSale(confirmed, confirmed: false);
  }

  /// 提交售后单；>1000 元且服务端返回 needConfirm 时弹二次确认，
  /// 确认后带 confirmed=true 再调一次。
  Future<void> _submitAfterSale(
    _AfterSaleDraft draft, {
    required bool confirmed,
  }) async {
    setState(() => _loading = true);
    try {
      final result = await widget.api.createAfterSale(
        transactionId: draft.transactionId,
        type: draft.type,
        amountCents: draft.amountCents,
        reason: draft.reason,
        confirmed: confirmed,
      );
      if (!mounted) return;
      if (result.needConfirm && !result.ok) {
        final again = await showDialog<bool>(
          context: context,
          builder: (context) => AlertDialog(
            title: const Text('金额超过 1000 元'),
            content: Text(
              '售后金额 ${formatYuan(draft.amountCents)} 超过 1000 元，'
              '请确认是否继续提交。',
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.of(context).pop(false),
                child: const Text('取消'),
              ),
              PrimaryButton(
                onPressed: () => Navigator.of(context).pop(true),
                child: const Text('确认提交'),
              ),
            ],
          ),
        );
        if (again == true && mounted) {
          await _submitAfterSale(draft, confirmed: true);
        }
        return;
      }
      if (!result.ok) {
        _snack(
          result.message.isNotEmpty ? result.message : '新建售后单失败',
          isError: true,
        );
        return;
      }
      _snack('售后单已创建');
      await _loadAfterSales();
    } on ApiException catch (e) {
      _snack(e.message, isError: true);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  /// 执行售后打款（管理员）。失败时展示 failureReason，并提示
  /// 账本已同步记为失败（服务端写账本，刷新账本页可见）。
  Future<void> _executePayout(AfterSale sale) async {
    final payeeController = TextEditingController();
    final payee = await showDialog<String?>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('执行售后打款'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              '${sale.type == 'refund' ? '退款' : '扣款'} ${formatYuan(sale.amountCents)}，售后单 #${sale.id}。',
              style: const TextStyle(fontSize: 14),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: payeeController,
              decoration: const InputDecoration(
                labelText: '收款方账号（可选，默认购买方）',
                hintText: '支付宝账号 / 微信 openid',
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(null),
            child: const Text('取消'),
          ),
          PrimaryButton(
            onPressed: () =>
                Navigator.of(context).pop(payeeController.text.trim()),
            child: const Text('确认打款'),
          ),
        ],
      ),
    );
    payeeController.dispose();
    if (payee == null || !mounted) return;
    setState(() => _loading = true);
    try {
      final result = await widget.api.executeAfterSalePayout(
        afterSaleId: sale.id,
        payeeAccount: payee.isEmpty ? null : payee,
      );
      if (!mounted) return;
      if (!result.ok) {
        final reason = result.afterSale?.failureReason;
        _snack(
          '打款失败：${result.message}${reason != null && reason.isNotEmpty ? '（$reason）' : ''}。账本已同步记为失败。',
          isError: true,
        );
        await _loadAfterSales();
        return;
      }
      final after = result.afterSale;
      _snack(
        '打款${after?.status == 'completed' ? '成功' : '已提交'}'
        '${after != null && after.providerRef.isNotEmpty ? '，渠道交易号：${after.providerRef}' : ''}',
      );
      await _loadAfterSales();
    } on ApiException catch (e) {
      _snack(e.message, isError: true);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  /// 凭凭证确认售后完成（管理员，手动打款后）。
  Future<void> _confirmVoucher(AfterSale sale) async {
    final voucherController = TextEditingController();
    final voucher = await showDialog<String?>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('凭凭证确认售后完成'),
        content: TextField(
          controller: voucherController,
          decoration: const InputDecoration(
            labelText: '打款凭证号 *',
            hintText: '请输入打款凭证号',
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(null),
            child: const Text('取消'),
          ),
          PrimaryButton(
            onPressed: () {
              final v = voucherController.text.trim();
              if (v.isEmpty) {
                Navigator.of(context).pop(null);
                _snack('凭证号必填', isError: true);
                return;
              }
              Navigator.of(context).pop(v);
            },
            child: const Text('确认'),
          ),
        ],
      ),
    );
    voucherController.dispose();
    if (voucher == null || voucher.isEmpty || !mounted) return;
    setState(() => _loading = true);
    try {
      await widget.api.confirmAfterSaleVoucher(
        afterSaleId: sale.id,
        voucherNo: voucher,
      );
      _snack('售后已确认完成，订单状态已回写');
      await _loadAfterSales();
      await _loadTransactions();
    } on ApiException catch (e) {
      _snack(e.message, isError: true);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  /// 作废待处理售后单释放额度（v4.9.4）：原因必填，
  /// 管理员任意单、普通客服只能作废自己申请的单；
  /// 作废只释放本系统额度、不产生渠道资金动作。
  Future<void> _cancelAfterSale(AfterSale sale) async {
    final reasonController = TextEditingController();
    final reason = await showDialog<String?>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('作废售后单'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              '${sale.type == 'refund' ? '退款' : '扣款'} '
              '${formatYuan(sale.amountCents)} · 售后单 #${sale.id}。'
              '作废后额度释放，可按正确金额重新建单；'
              '已在渠道后台手动打款的单不要作废，应凭凭证确认。',
            ),
            const SizedBox(height: 12),
            TextField(
              controller: reasonController,
              maxLength: 300,
              decoration: const InputDecoration(
                labelText: '作废原因 *',
                hintText: '如金额填错、客户撤回申请',
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(null),
            child: const Text('取消'),
          ),
          PrimaryButton(
            onPressed: () {
              final v = reasonController.text.trim();
              if (v.isEmpty) {
                Navigator.of(context).pop(null);
                _snack('作废原因必填', isError: true);
                return;
              }
              Navigator.of(context).pop(v);
            },
            child: const Text('确认作废'),
          ),
        ],
      ),
    );
    reasonController.dispose();
    if (reason == null || reason.isEmpty || !mounted) return;
    setState(() => _loading = true);
    try {
      final result = await widget.api.cancelAfterSale(
        afterSaleId: sale.id,
        reason: reason,
      );
      _snack(result.message.isNotEmpty ? result.message : '售后单已作废，额度已释放');
      await _loadAfterSales();
    } on ApiException catch (e) {
      _snack(e.message, isError: true);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  // ==================== 账本导出 ====================

  Future<void> _exportLedger() async {
    setState(() => _loading = true);
    try {
      final result = await widget.api.exportLedgerCsv(
        status: _ledgerStatus,
        refType: _ledgerRefType,
        from: _ledgerFromController.text.trim().isEmpty
            ? null
            : _ledgerFromController.text.trim(),
        to: _ledgerToController.text.trim().isEmpty
            ? null
            : _ledgerToController.text.trim(),
      );
      if (!mounted) return;
      if (result.csv.isEmpty) {
        _snack('导出失败：服务端未返回 CSV', isError: true);
        return;
      }
      final filename = result.filename.isNotEmpty
          ? result.filename
          : 'ledger.csv';
      final path = await FilePicker.platform.saveFile(
        fileName: filename,
        type: FileType.custom,
        allowedExtensions: const ['csv'],
        bytes: Uint8List.fromList(utf8.encode(result.csv)),
      );
      if (!mounted) return;
      if (path == null) return; // 用户取消保存。
      _snack('已导出 ${result.count} 条账本到 $path');
    } on ApiException catch (e) {
      _snack(e.message, isError: true);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  // ==================== 渲染 ====================

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('交易资金'),
        bottom: TabBar(
          controller: _tabController,
          labelColor: Colors.white,
          unselectedLabelColor: Colors.white70,
          tabs: const [
            Tab(text: '交易记录'),
            Tab(text: '售后单'),
            Tab(text: '资金账本'),
            Tab(text: '汇总与对账'),
            Tab(text: '支付配置'),
          ],
        ),
      ),
      body: TabBarView(
        controller: _tabController,
        children: [
          _buildTransactionsTab(),
          _buildAfterSalesTab(),
          _buildLedgerTab(),
          FundsSummaryTab(api: widget.api, isAdmin: widget.isAdmin),
          _buildPayConfigTab(),
        ],
      ),
    );
  }

  Widget _pagePadding(Widget child) {
    return Padding(
      padding: const EdgeInsets.all(24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (_error != null)
            Container(
              padding: const EdgeInsets.all(12),
              margin: const EdgeInsets.only(bottom: 12),
              decoration: BoxDecoration(
                color: AppColors.dangerBg,
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: AppColors.danger),
              ),
              child: Text(
                _error!,
                style: const TextStyle(fontSize: 14, color: AppColors.danger),
              ),
            ),
          Expanded(child: child),
        ],
      ),
    );
  }

  Widget _buildTransactionsTab() {
    return _pagePadding(
      Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              SizedBox(
                width: 160,
                child: DropdownButtonFormField<String?>(
                  initialValue: _txStatus,
                  decoration: const InputDecoration(labelText: '状态筛选'),
                  items: const [
                    DropdownMenuItem(value: null, child: Text('全部')),
                    DropdownMenuItem(value: 'paid', child: Text('已付款')),
                    DropdownMenuItem(value: 'refunded', child: Text('已退款')),
                    DropdownMenuItem(
                      value: 'partially_refunded',
                      child: Text('部分退款'),
                    ),
                    DropdownMenuItem(value: 'deducted', child: Text('已扣款')),
                  ],
                  onChanged: (v) {
                    setState(() => _txStatus = v);
                    _loadTransactions();
                  },
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: TextField(
                  controller: _txSearchController,
                  decoration: const InputDecoration(
                    hintText: '搜索订单号 / 买卖方 / 商品',
                    prefixIcon: Icon(Icons.search),
                  ),
                  onSubmitted: (_) => _loadTransactions(),
                ),
              ),
              const SizedBox(width: 12),
              ElevatedButton.icon(
                onPressed: _loading ? null : _loadTransactions,
                icon: const Icon(Icons.refresh_outlined, size: 16),
                label: const Text('刷新'),
              ),
              const SizedBox(width: 8),
              PrimaryButton(
                onPressed: widget.isAdmin && !_loading
                    ? _showCreateTransaction
                    : null,
                icon: Icons.add_outlined,
                child: const Text('新增订单'),
              ),
            ],
          ),
          if (!widget.isAdmin)
            const Padding(
              padding: EdgeInsets.only(top: 8),
              child: Text(
                '普通客服仅可查看交易记录，新增订单仅管理员可用。',
                style: TextStyle(fontSize: 12, color: AppColors.textHint),
              ),
            ),
          const SizedBox(height: 12),
          Expanded(
            child: _transactions.isEmpty
                ? const Center(
                    child: Text(
                      '暂无交易记录',
                      style: TextStyle(fontSize: 14, color: AppColors.textHint),
                    ),
                  )
                : ListView.builder(
                    itemCount: _transactions.length,
                    itemBuilder: (context, index) {
                      final tx = _transactions[index];
                      return Card(
                        child: ListTile(
                          title: Text(
                            '${tx.productName} · ${formatYuan(tx.amountCents)}',
                          ),
                          subtitle: Text(
                            '订单 ${tx.orderNo.isNotEmpty ? tx.orderNo : '#${tx.id}'}'
                            ' · ${tx.sellerName} → ${tx.buyerName}'
                            ' · ${formatDateTime(tx.createdAt)}',
                          ),
                          trailing: StatusChip(
                            kind: transactionStatusKind(tx.status),
                            label: transactionStatusLabel(tx.status),
                          ),
                        ),
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }

  Widget _buildAfterSalesTab() {
    return _pagePadding(
      Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              SizedBox(
                width: 160,
                child: DropdownButtonFormField<String?>(
                  initialValue: _asStatus,
                  decoration: const InputDecoration(labelText: '状态筛选'),
                  items: const [
                    DropdownMenuItem(value: null, child: Text('全部')),
                    DropdownMenuItem(value: 'pending', child: Text('待处理')),
                    DropdownMenuItem(value: 'processing', child: Text('打款中')),
                    DropdownMenuItem(value: 'completed', child: Text('已完成')),
                    DropdownMenuItem(value: 'failed', child: Text('打款失败')),
                    DropdownMenuItem(value: 'cancelled', child: Text('已作废')),
                  ],
                  onChanged: (v) {
                    setState(() => _asStatus = v);
                    _loadAfterSales();
                  },
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: TextField(
                  controller: _asFromController,
                  decoration: const InputDecoration(
                    hintText: '开始日期 YYYY-MM-DD',
                  ),
                  onSubmitted: (_) => _loadAfterSales(),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: TextField(
                  controller: _asToController,
                  decoration: const InputDecoration(
                    hintText: '结束日期 YYYY-MM-DD',
                  ),
                  onSubmitted: (_) => _loadAfterSales(),
                ),
              ),
              const SizedBox(width: 12),
              ElevatedButton.icon(
                onPressed: _loading ? null : _loadAfterSales,
                icon: const Icon(Icons.refresh_outlined, size: 16),
                label: const Text('刷新'),
              ),
              const SizedBox(width: 8),
              PrimaryButton(
                onPressed: _loading ? null : _showCreateAfterSale,
                icon: Icons.add_outlined,
                child: const Text('新建售后'),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Expanded(
            child: _afterSales.isEmpty
                ? const Center(
                    child: Text(
                      '暂无售后单',
                      style: TextStyle(fontSize: 14, color: AppColors.textHint),
                    ),
                  )
                : ListView.builder(
                    itemCount: _afterSales.length,
                    itemBuilder: (context, index) {
                      final sale = _afterSales[index];
                      final canPayout =
                          widget.isAdmin &&
                          (sale.status == 'pending' ||
                              sale.status == 'processing' ||
                              sale.status == 'failed');
                      final canVoucher =
                          widget.isAdmin &&
                          (sale.status == 'pending' ||
                              sale.status == 'processing');
                      // 作废（v4.9.4）：仅待处理；管理员任意单，
                      // 普通客服只能作废自己申请的单。
                      final canCancel =
                          sale.status == 'pending' &&
                          (widget.isAdmin ||
                              (widget.myAgentName.isNotEmpty &&
                                  sale.operator == widget.myAgentName));
                      return Card(
                        child: Padding(
                          padding: const EdgeInsets.all(16),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  Expanded(
                                    child: Text(
                                      '${sale.type == 'refund' ? '退款' : '扣款'} ${formatYuan(sale.amountCents)} · 订单 #${sale.transactionId}',
                                      style: const TextStyle(
                                        fontSize: 14,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                  ),
                                  StatusChip(
                                    kind: afterSaleStatusKind(sale.status),
                                    label: afterSaleStatusLabel(sale.status),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 4),
                              Text(
                                '原因：${sale.reason}',
                                style: const TextStyle(
                                  fontSize: 14,
                                  color: AppColors.textSecondary,
                                ),
                              ),
                              Text(
                                '经办：${sale.operator.isNotEmpty ? sale.operator : '—'}'
                                ' · ${formatDateTime(sale.createdAt)}',
                                style: const TextStyle(
                                  fontSize: 12,
                                  color: AppColors.textHint,
                                ),
                              ),
                              if (sale.providerRef.isNotEmpty)
                                Text(
                                  '渠道交易号：${sale.providerRef}',
                                  style: const TextStyle(
                                    fontSize: 12,
                                    color: AppColors.textHint,
                                  ),
                                ),
                              if (sale.voucherNo.isNotEmpty)
                                Text(
                                  '打款凭证：${sale.voucherNo}',
                                  style: const TextStyle(
                                    fontSize: 12,
                                    color: AppColors.textHint,
                                  ),
                                ),
                              if (sale.status == 'cancelled')
                                Padding(
                                  padding: const EdgeInsets.only(top: 4),
                                  child: Text(
                                    '已作废：${sale.cancelledBy.isEmpty ? '—' : sale.cancelledBy}'
                                    ' · ${sale.cancelReason}'
                                    '${sale.cancelledAt == null ? '' : ' · ${formatDateTime(sale.cancelledAt)}'}'
                                    '（额度已释放）',
                                    style: const TextStyle(
                                      fontSize: 12,
                                      color: AppColors.textHint,
                                    ),
                                  ),
                                ),
                              if (sale.failureReason.isNotEmpty)
                                Padding(
                                  padding: const EdgeInsets.only(top: 4),
                                  child: Text(
                                    '打款失败原因：${sale.failureReason}（账本已同步记为失败）',
                                    style: const TextStyle(
                                      fontSize: 12,
                                      color: AppColors.danger,
                                    ),
                                  ),
                                ),
                              const SizedBox(height: 8),
                              Row(
                                children: [
                                  if (canPayout)
                                    PrimaryButton(
                                      onPressed: _loading
                                          ? null
                                          : () => _executePayout(sale),
                                      child: const Text('执行打款'),
                                    ),
                                  if (canVoucher) ...[
                                    const SizedBox(width: 8),
                                    OutlinedButton(
                                      onPressed: _loading
                                          ? null
                                          : () => _confirmVoucher(sale),
                                      child: const Text('凭凭证确认'),
                                    ),
                                  ],
                                  if (canCancel) ...[
                                    const SizedBox(width: 8),
                                    OutlinedButton(
                                      onPressed: _loading
                                          ? null
                                          : () => _cancelAfterSale(sale),
                                      child: const Text('作废此单'),
                                    ),
                                  ],
                                  if (!widget.isAdmin &&
                                      sale.status == 'pending' &&
                                      !canCancel)
                                    const Text(
                                      '他人申请的售后单请联系管理员作废',
                                      style: TextStyle(
                                        fontSize: 12,
                                        color: AppColors.textHint,
                                      ),
                                    ),
                                  if (!widget.isAdmin)
                                    const Text(
                                      '打款与凭证确认仅管理员可用',
                                      style: TextStyle(
                                        fontSize: 12,
                                        color: AppColors.textHint,
                                      ),
                                    ),
                                ],
                              ),
                            ],
                          ),
                        ),
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }

  Widget _buildLedgerTab() {
    return _pagePadding(
      Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              SizedBox(
                width: 140,
                child: DropdownButtonFormField<String?>(
                  initialValue: _ledgerStatus,
                  decoration: const InputDecoration(labelText: '状态'),
                  items: const [
                    DropdownMenuItem(value: null, child: Text('全部')),
                    DropdownMenuItem(value: 'pending', child: Text('待处理')),
                    DropdownMenuItem(value: 'processing', child: Text('处理中')),
                    DropdownMenuItem(value: 'completed', child: Text('已完成')),
                    DropdownMenuItem(value: 'failed', child: Text('失败')),
                    DropdownMenuItem(value: 'cancelled', child: Text('已作废')),
                  ],
                  onChanged: (v) {
                    setState(() => _ledgerStatus = v);
                    _loadLedger();
                  },
                ),
              ),
              const SizedBox(width: 12),
              SizedBox(
                width: 160,
                child: DropdownButtonFormField<String?>(
                  initialValue: _ledgerRefType,
                  decoration: const InputDecoration(labelText: '类型'),
                  items: const [
                    DropdownMenuItem(value: null, child: Text('全部')),
                    DropdownMenuItem(value: 'transfer', child: Text('聊天转账')),
                    DropdownMenuItem(value: 'redpacket', child: Text('红包')),
                    DropdownMenuItem(value: 'refund', child: Text('退款')),
                    DropdownMenuItem(value: 'deduction', child: Text('扣款')),
                  ],
                  onChanged: (v) {
                    setState(() => _ledgerRefType = v);
                    _loadLedger();
                  },
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: TextField(
                  controller: _ledgerFromController,
                  decoration: const InputDecoration(
                    hintText: '开始日期 YYYY-MM-DD',
                  ),
                  onSubmitted: (_) => _loadLedger(),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: TextField(
                  controller: _ledgerToController,
                  decoration: const InputDecoration(
                    hintText: '结束日期 YYYY-MM-DD',
                  ),
                  onSubmitted: (_) => _loadLedger(),
                ),
              ),
              const SizedBox(width: 12),
              ElevatedButton.icon(
                onPressed: _loading ? null : _loadLedger,
                icon: const Icon(Icons.refresh_outlined, size: 16),
                label: const Text('刷新'),
              ),
              const SizedBox(width: 8),
              OutlinedButton.icon(
                onPressed: widget.isAdmin && !_loading ? _exportLedger : null,
                icon: const Icon(Icons.download_outlined, size: 16),
                label: const Text('导出 CSV'),
              ),
            ],
          ),
          if (!widget.isAdmin)
            const Padding(
              padding: EdgeInsets.only(top: 8),
              child: Text(
                '普通客服仅可查看账本，导出 CSV 仅管理员可用。',
                style: TextStyle(fontSize: 12, color: AppColors.textHint),
              ),
            ),
          const SizedBox(height: 12),
          Expanded(
            child: _ledger.isEmpty
                ? const Center(
                    child: Text(
                      '暂无账本记录',
                      style: TextStyle(fontSize: 14, color: AppColors.textHint),
                    ),
                  )
                : ListView.builder(
                    itemCount: _ledger.length,
                    itemBuilder: (context, index) {
                      final entry = _ledger[index];
                      final isOut = entry.direction == 'out';
                      return Card(
                        child: ListTile(
                          leading: CircleAvatar(
                            backgroundColor: entry.status == 'failed'
                                ? AppColors.dangerBg
                                : AppColors.primaryLightBg,
                            child: Icon(
                              isOut
                                  ? Icons.arrow_upward_outlined
                                  : Icons.arrow_downward_outlined,
                              size: 18,
                              color: entry.status == 'failed'
                                  ? AppColors.danger
                                  : AppColors.primary,
                            ),
                          ),
                          title: Text(
                            '${ledgerRefTypeLabel(entry.refType)}'
                            ' ${isOut ? '−' : '+'}${formatYuan(entry.amountCents)}',
                          ),
                          subtitle: Text(
                            '${entry.reason.isNotEmpty ? entry.reason : '—'}'
                            ' · 经办 ${entry.operator.isNotEmpty ? entry.operator : '—'}'
                            ' · ${formatDateTime(entry.createdAt)}',
                          ),
                          trailing: StatusChip(
                            kind: ledgerStatusKind(entry.status),
                            label: ledgerStatusLabel(entry.status),
                          ),
                        ),
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }

  Widget _buildPayConfigTab() {
    final config = _payConfig;
    return _pagePadding(
      Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: config == null
                  ? const Text(
                      '支付配置加载中…',
                      style: TextStyle(fontSize: 14, color: AppColors.textHint),
                    )
                  : Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          '支付渠道',
                          style: TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        const SizedBox(height: 12),
                        _PayConfigRow(
                          label: '渠道',
                          value: payProviderLabel(config.provider),
                        ),
                        _PayConfigRow(
                          label: '商户号',
                          value: config.merchantIdMasked.isNotEmpty
                              ? config.merchantIdMasked
                              : '—',
                        ),
                        _PayConfigRow(
                          label: '配置状态',
                          value: config.configured ? '已配置' : '未配置',
                        ),
                        _PayConfigRow(
                          label: '密钥',
                          value: config.hasApiKey ? '已配置（不显示）' : '未配置',
                        ),
                        const SizedBox(height: 12),
                        const Text(
                          '商户号只显示打码值，密钥永不回显。支付配置在设置页修改（仅管理员），此处只做查看与跳转。',
                          style: TextStyle(
                            fontSize: 12,
                            color: AppColors.textHint,
                          ),
                        ),
                        if (!config.configured) ...[
                          const SizedBox(height: 8),
                          const Text(
                            '未配置支付渠道：聊天转账/红包入口与打款功能将置灰并提示，绝不伪造成功。',
                            style: TextStyle(
                              fontSize: 12,
                              color: AppColors.warningText,
                            ),
                          ),
                        ],
                      ],
                    ),
            ),
          ),
          const SizedBox(height: 16),
          Align(
            alignment: Alignment.centerLeft,
            child: PrimaryButton(
              onPressed: widget.onOpenSettings,
              child: const Text('前往设置页配置支付渠道'),
            ),
          ),
          if (widget.onOpenSettings == null)
            const Padding(
              padding: EdgeInsets.only(top: 8),
              child: Text(
                '设置页跳转暂未接入，请在设置页中配置支付渠道。',
                style: TextStyle(fontSize: 12, color: AppColors.textHint),
              ),
            ),
        ],
      ),
    );
  }
}

class _PayConfigRow extends StatelessWidget {
  const _PayConfigRow({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        children: [
          SizedBox(
            width: 96,
            child: Text(
              label,
              style: const TextStyle(fontSize: 14, color: AppColors.textHint),
            ),
          ),
          Expanded(child: Text(value, style: const TextStyle(fontSize: 14))),
        ],
      ),
    );
  }
}

class _AfterSaleDraft {
  final int transactionId;
  final String type;
  final int amountCents;
  final String reason;

  const _AfterSaleDraft({
    required this.transactionId,
    required this.type,
    required this.amountCents,
    required this.reason,
  });
}
