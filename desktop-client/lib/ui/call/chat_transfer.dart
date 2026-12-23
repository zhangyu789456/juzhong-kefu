/// 聊天内转账/红包：入口、发送、卡片、领取/退回/打款。
///
/// 布局约定（RESEARCH.md §八建议 5，只借鉴思路）：
/// 表情与贴纸、图片、文件、转账红包入口放在聊天输入框工具条
/// **第二排**，不要挤占输入框。摆位置由工作台同事负责；
/// 这里把转账、红包按钮做成**独立的可复用组件**
/// （[TransferActionButton] / [RedpacketActionButton]）交给工作台
/// 同事摆到工具条第二排：
///
/// ```dart
/// // 聊天输入框工具条第二排（工作台同事摆放位置）：
/// Row(
///   children: [
///     // …表情、图片、文件入口（其他同事的组件）…
///     TransferActionButton(
///       payConfigured: payConfigured, // getPayStatus 的 configured
///       onPressed: () => showTransferSendSheet(
///         context: context,
///         api: api,
///         conversationId: conversation.id,
///         kind: 'transfer',
///         payConfigured: payConfigured,
///       ),
///     ),
///     const SizedBox(width: 8),
///     RedpacketActionButton(
///       payConfigured: payConfigured,
///       onPressed: () => showTransferSendSheet(
///         context: context,
///         api: api,
///         conversationId: conversation.id,
///         kind: 'redpacket',
///         payConfigured: payConfigured,
///       ),
///     ),
///   ],
/// )
/// ```
///
/// 未配置支付渠道时两个按钮均置灰，悬停提示
/// “未配置支付渠道，请先在后台配置”，绝不伪造成功。
/// [TransferEntryButtons] 是两者的组合（已有聊天区直接用）。
/// 主按钮高度 48px（SCREENSHOT-RESEARCH.md：各家 46–52px），
/// 见 [PrimaryButton]。
///
/// 金额铁律：红包 ≤200 元、转账 ≤5000 元，前后端双校验（前端校验
/// 见 transfer_helpers.validateTransferAmount，服务端同样校验）。
/// 红包封面：assets/images/redpacket-cover.png 已打包进应用并在
/// 红包卡片顶部展示；加载失败时退回藏青底 + 橙红点缀的纯色卡片
///（DESIGN-SYSTEM.md §8 红包封面配色），不贴假图。
/// 未配置支付渠道时入口置灰、发送被拒，绝不伪造成功。
library;

import 'package:flutter/material.dart';

import '../../api/actions.dart';
import '../../api/api_client.dart';
import '../../api/polling.dart';
import '../../models/chat_transfer.dart';
import '../../theme/app_theme.dart';
import 'primary_button.dart';
import 'transfer_helpers.dart';

/// 转账入口按钮（独立组件，可单独摆到聊天输入框工具条第二排）。
///
/// 未配置支付渠道（[payConfigured] 为 false）时置灰，悬停提示
/// “未配置支付渠道，请先在后台配置”。
class TransferActionButton extends StatelessWidget {
  const TransferActionButton({
    super.key,
    required this.payConfigured,
    required this.onPressed,
  });

  /// getPayStatus 的 configured：false 时入口置灰。
  final bool payConfigured;

  /// 用户点击时回调（调用方弹 [showTransferSendSheet]，kind='transfer'）。
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    return _EntryButton(
      icon: Icons.attach_money_outlined,
      label: '转账',
      enabled: payConfigured,
      disabledReason: '未配置支付渠道，请先在后台配置',
      onPressed: onPressed,
    );
  }
}

/// 红包入口按钮（独立组件，可单独摆到聊天输入框工具条第二排）。
///
/// 未配置支付渠道（[payConfigured] 为 false）时置灰，悬停提示
/// “未配置支付渠道，请先在后台配置”。
class RedpacketActionButton extends StatelessWidget {
  const RedpacketActionButton({
    super.key,
    required this.payConfigured,
    required this.onPressed,
  });

  /// getPayStatus 的 configured：false 时入口置灰。
  final bool payConfigured;

  /// 用户点击时回调（调用方弹 [showTransferSendSheet]，kind='redpacket'）。
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    return _EntryButton(
      icon: Icons.redeem_outlined,
      label: '红包',
      enabled: payConfigured,
      disabledReason: '未配置支付渠道，请先在后台配置',
      onPressed: onPressed,
    );
  }
}

/// 聊天输入区转账/红包入口按钮组（两按钮的组合）。
class TransferEntryButtons extends StatelessWidget {
  const TransferEntryButtons({
    super.key,
    required this.payConfigured,
    required this.onSend,
  });

  /// getPayStatus 的 configured：false 时入口置灰。
  final bool payConfigured;

  /// 用户点转账/红包时回调，参数为 'transfer' / 'redpacket'。
  final void Function(String kind) onSend;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        TransferActionButton(
          payConfigured: payConfigured,
          onPressed: () => onSend('transfer'),
        ),
        const SizedBox(width: 8),
        RedpacketActionButton(
          payConfigured: payConfigured,
          onPressed: () => onSend('redpacket'),
        ),
      ],
    );
  }
}

class _EntryButton extends StatelessWidget {
  const _EntryButton({
    required this.icon,
    required this.label,
    required this.enabled,
    required this.disabledReason,
    required this.onPressed,
  });

  final IconData icon;
  final String label;
  final bool enabled;
  final String disabledReason;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    return Tooltip(
      message: enabled ? label : disabledReason,
      child: OutlinedButton.icon(
        onPressed: enabled ? onPressed : null,
        icon: Icon(icon, size: 16),
        label: Text(label),
      ),
    );
  }
}

/// 弹出转账/红包发送弹窗（金额 + 留言 + 二次确认）。
/// 返回 true 表示发送成功（调用方刷新列表）。
Future<bool> showTransferSendSheet({
  required BuildContext context,
  required JuzhongApi api,
  required int conversationId,
  required String kind,
  required bool payConfigured,
}) async {
  final result = await showDialog<bool>(
    context: context,
    builder: (context) => _TransferSendDialog(
      api: api,
      conversationId: conversationId,
      kind: kind,
      payConfigured: payConfigured,
    ),
  );
  return result == true;
}

class _TransferSendDialog extends StatefulWidget {
  const _TransferSendDialog({
    required this.api,
    required this.conversationId,
    required this.kind,
    required this.payConfigured,
  });

  final JuzhongApi api;
  final int conversationId;
  final String kind;
  final bool payConfigured;

  @override
  State<_TransferSendDialog> createState() => _TransferSendDialogState();
}

class _TransferSendDialogState extends State<_TransferSendDialog> {
  final _amountController = TextEditingController();
  final _messageController = TextEditingController();
  String? _error;
  bool _sending = false;

  bool get _isRedpacket => widget.kind == 'redpacket';

  @override
  void dispose() {
    _amountController.dispose();
    _messageController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final amount = double.tryParse(_amountController.text.trim());
    final error = validateTransferAmount(kind: widget.kind, amount: amount);
    if (error != null) {
      setState(() => _error = error);
      return;
    }
    final message = _messageController.text.trim();
    // 二次确认：金额 + 留言 + 类型，确认后才调接口。
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(_isRedpacket ? '确认发红包' : '确认转账'),
        content: Text(
          '${_isRedpacket ? '红包' : '转账'}金额 ${formatYuan(yuanToCents(amount!))}'
          '${message.isEmpty ? '' : '\n留言：$message'}',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: const Text('取消'),
          ),
          PrimaryButton(
            onPressed: () => Navigator.of(context).pop(true),
            child: const Text('确认发送'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    setState(() {
      _sending = true;
      _error = null;
    });
    try {
      final transfer = await widget.api.createChatTransfer(
        conversationId: widget.conversationId,
        kind: widget.kind,
        amount: amount!,
        message: message.isEmpty ? null : message,
        senderRole: 'agent',
      );
      if (!mounted) return;
      if (transfer.id == 0) {
        setState(() => _error = '发送失败：服务端未返回转账记录');
        return;
      }
      Navigator.of(context).pop(true);
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text(_isRedpacket ? '发红包' : '转账'),
      content: SizedBox(
        width: 320,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (!widget.payConfigured)
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: AppColors.warningBg,
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: AppColors.warning),
                ),
                child: const Text(
                  '未配置支付渠道，请先在后台配置',
                  style: TextStyle(
                    fontSize: 14,
                    color: AppColors.warningText,
                  ),
                ),
              )
            else ...[
              TextField(
                controller: _amountController,
                keyboardType: const TextInputType.numberWithOptions(
                  decimal: true,
                ),
                decoration: InputDecoration(
                  labelText: '金额（元）',
                  hintText: _isRedpacket
                      ? '红包单笔上限 200 元'
                      : '转账单笔上限 5000 元',
                  prefixText: '¥ ',
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _messageController,
                maxLength: 100,
                decoration: const InputDecoration(
                  labelText: '留言（可选，最多 100 字）',
                  hintText: '恭喜发财',
                ),
              ),
              if (_error != null) ...[
                const SizedBox(height: 8),
                Text(
                  _error!,
                  style: const TextStyle(
                    fontSize: 12,
                    color: AppColors.danger,
                  ),
                ),
              ],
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
          onPressed:
              widget.payConfigured && !_sending ? _submit : null,
          child: _sending
              ? const SizedBox(
                  width: 16,
                  height: 16,
                  child: CircularProgressIndicator(
                    strokeWidth: 2,
                    color: Colors.white,
                  ),
                )
              : const Text('发送'),
        ),
      ],
    );
  }
}

/// 单张转账/红包卡片：状态就地更新（待领取/已领取待打款/已退回/
/// 已过期/已完成/失败），操作按钮按角色与状态展示。
class ChatTransferCard extends StatefulWidget {
  const ChatTransferCard({
    super.key,
    required this.api,
    required this.transfer,
    required this.myName,
    required this.isAdmin,
    required this.payConfigured,
    this.onChanged,
  });

  final JuzhongApi api;
  final ChatTransfer transfer;
  final String myName;
  final bool isAdmin;
  final bool payConfigured;

  /// 领取/退回/打款成功后回调（调用方刷新列表）。
  final VoidCallback? onChanged;

  @override
  State<ChatTransferCard> createState() => _ChatTransferCardState();
}

class _ChatTransferCardState extends State<ChatTransferCard> {
  bool _busy = false;
  String? _error;

  ChatTransfer get _t => widget.transfer;

  /// 是否为我发起的（发起人不能自领）。
  bool get _isMine =>
      _t.senderRole == 'agent' && _t.senderName == widget.myName;

  /// 客户端判断的过期（24 小时未领取；服务端读取时同样懒置）。
  bool get _expiredByAge =>
      _t.status == 'pending' && isTransferExpired(_t.createdAt);

  String get _effectiveStatus =>
      _expiredByAge ? 'expired' : _t.status;

  Future<void> _run(Future<ChatTransfer> Function() action) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final updated = await action();
      if (!mounted) return;
      if (updated.id == 0) {
        setState(() => _error = '操作失败：服务端未返回记录');
        return;
      }
      widget.onChanged?.call();
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _claim() => _run(
    () => widget.api.claimChatTransfer(
      transferId: _t.id,
      claimerRole: 'agent',
    ),
  );

  Future<void> _return() => _run(
    () => widget.api.returnChatTransfer(transferId: _t.id, role: 'agent'),
  );

  /// 管理员确认已收款（awaiting_payment → 待领取）：填渠道
  /// 收款交易号防重复确认；未确认收款不可领取/打款。
  Future<void> _confirmCollection() async {
    final refController = TextEditingController();
    final ref = await showDialog<String?>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('确认已收款'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              '确认已收到这笔${_t.isRedpacket ? '红包' : '转账'} '
              '${formatYuan(_t.amountCents)}，确认后置待领取。'
              '同一收款交易号只能确认一笔。',
              style: const TextStyle(fontSize: 14),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: refController,
              decoration: const InputDecoration(
                labelText: '渠道收款交易号（必填）',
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
                Navigator.of(context).pop(refController.text.trim()),
            child: const Text('确认收款'),
          ),
        ],
      ),
    );
    refController.dispose();
    if (ref == null || !mounted) return;
    if (ref.isEmpty) {
      setState(() => _error = '请填写渠道收款交易号');
      return;
    }
    await _run(
      () => widget.api.confirmChatTransferCollection(
        transferId: _t.id,
        collectionRef: ref,
      ),
    );
  }

  Future<void> _payout() async {
    final payeeController = TextEditingController();
    final payee = await showDialog<String?>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('执行打款'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              '将 ${_t.isRedpacket ? '红包' : '转账'} ${formatYuan(_t.amountCents)} 打给收款方。',
              style: const TextStyle(fontSize: 14),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: payeeController,
              decoration: const InputDecoration(
                labelText: '收款方账号（可选）',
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
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final result = await widget.api.executeTransferPayout(
        transferId: _t.id,
        payeeAccount: payee.isEmpty ? null : payee,
      );
      if (!mounted) return;
      if (!result.ok) {
        setState(() => _error = result.message.isNotEmpty
            ? result.message
            : '打款失败');
        return;
      }
      widget.onChanged?.call();
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final status = _effectiveStatus;
    final isRedpacket = _t.isRedpacket;
    return Container(
      width: 280,
      decoration: BoxDecoration(
        // 红包：藏青底 + 橙红点缀（DESIGN-SYSTEM.md §8）；转账：白底蓝边。
        color: isRedpacket ? AppColors.navy : AppColors.cardBg,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
          color: isRedpacket ? AppColors.navy : AppColors.border,
        ),
      ),
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // 红包封面图（assets/images/redpacket-cover.png，已打包；
          // 加载失败时退回纯色卡片，不伪造）。
          if (isRedpacket)
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(8),
                child: Image.asset(
                  'assets/images/redpacket-cover.png',
                  width: double.infinity,
                  height: 84,
                  fit: BoxFit.cover,
                  errorBuilder: (_, _, _) => const SizedBox.shrink(),
                ),
              ),
            ),
          Row(
            children: [
              Container(
                width: 36,
                height: 36,
                decoration: BoxDecoration(
                  color: isRedpacket
                      ? AppColors.accentOrange
                      : AppColors.primaryLightBg,
                  shape: BoxShape.circle,
                ),
                alignment: Alignment.center,
                child: Text(
                  '¥',
                  style: TextStyle(
                    fontSize: 18,
                    fontWeight: FontWeight.w700,
                    color: isRedpacket ? Colors.white : AppColors.primary,
                  ),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      isRedpacket ? '红包' : '转账',
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w600,
                        color: isRedpacket
                            ? Colors.white
                            : AppColors.textPrimary,
                      ),
                    ),
                    Text(
                      _t.senderName.isNotEmpty
                          ? '来自 ${_t.senderName}'
                          : '来自对方',
                      style: TextStyle(
                        fontSize: 12,
                        color: isRedpacket
                            ? Colors.white70
                            : AppColors.textHint,
                      ),
                    ),
                  ],
                ),
              ),
              StatusChip(
                kind: transferStatusKind(status),
                label: transferStatusLabel(status),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Text(
            formatYuan(_t.amountCents),
            style: TextStyle(
              fontSize: 24,
              height: 32 / 24,
              fontWeight: FontWeight.w700,
              color: isRedpacket ? Colors.white : AppColors.textPrimary,
            ),
          ),
          if (_t.message.isNotEmpty) ...[
            const SizedBox(height: 4),
            Text(
              _t.message,
              style: TextStyle(
                fontSize: 14,
                color: isRedpacket ? Colors.white70 : AppColors.textSecondary,
              ),
            ),
          ],
          if (_t.providerRef.isNotEmpty) ...[
            const SizedBox(height: 8),
            Text(
              '渠道交易号：${_t.providerRef}',
              style: TextStyle(
                fontSize: 12,
                color: isRedpacket ? Colors.white70 : AppColors.textHint,
              ),
            ),
          ],
          if (_t.failureReason.isNotEmpty) ...[
            const SizedBox(height: 8),
            Text(
              '失败原因：${_t.failureReason}',
              style: const TextStyle(fontSize: 12, color: AppColors.danger),
            ),
          ],
          if (status == 'expired') ...[
            const SizedBox(height: 8),
            const Text(
              '24 小时未领取，已过期退回。',
              style: TextStyle(fontSize: 12, color: AppColors.textHint),
            ),
          ],
          if (_error != null) ...[
            const SizedBox(height: 8),
            Text(
              _error!,
              style: const TextStyle(fontSize: 12, color: AppColors.danger),
            ),
          ],
          const SizedBox(height: 12),
          Row(
            children: [
              if (status == 'awaiting_payment' && widget.isAdmin)
                Expanded(
                  child: PrimaryButton(
                    onPressed: _busy ? null : _confirmCollection,
                    child: const Text('确认收款'),
                  ),
                ),
              if (status == 'awaiting_payment' && !widget.isAdmin)
                const Expanded(
                  child: Text(
                    '待管理员确认收款后可领取',
                    style: TextStyle(
                      fontSize: 12,
                      color: AppColors.textHint,
                    ),
                  ),
                ),
              if (status == 'pending' && !_isMine)
                Expanded(
                  child: PrimaryButton(
                    onPressed: _busy ? null : _claim,
                    child: const Text('领取'),
                  ),
                ),
              if (status == 'pending' && _isMine)
                Expanded(
                  child: OutlinedButton(
                    onPressed: _busy ? null : _return,
                    child: const Text('退回'),
                  ),
                ),
              if ((status == 'claimed' || status == 'failed') &&
                  widget.isAdmin)
                Expanded(
                  child: PrimaryButton(
                    onPressed:
                        _busy || !widget.payConfigured ? null : _payout,
                    child: const Text('执行打款'),
                  ),
                ),
              if ((status == 'claimed' || status == 'failed') &&
                  widget.isAdmin &&
                  !widget.payConfigured)
                const Expanded(
                  child: Text(
                    '未配置支付渠道，无法打款',
                    style: TextStyle(
                      fontSize: 12,
                      color: AppColors.warningText,
                    ),
                  ),
                ),
            ],
          ),
        ],
      ),
    );
  }
}

/// 某会话的转账/红包列表：3 秒（可见）/ 12 秒（后台）轮询，
/// 卡片状态就地更新。调用方用 [refreshSignal] 递增强制刷新一次。
class ChatTransferList extends StatefulWidget {
  const ChatTransferList({
    super.key,
    required this.api,
    required this.conversationId,
    required this.myName,
    required this.isAdmin,
    required this.payConfigured,
    this.refreshSignal = 0,
  });

  final JuzhongApi api;
  final int conversationId;
  final String myName;
  final bool isAdmin;
  final bool payConfigured;
  final int refreshSignal;

  @override
  State<ChatTransferList> createState() => _ChatTransferListState();
}

class _ChatTransferListState extends State<ChatTransferList> {
  List<ChatTransfer> _items = const [];
  String? _error;
  late final PollingTimer _timer;

  @override
  void initState() {
    super.initState();
    _timer = PollingTimer(onTick: _load);
    _timer.startAdaptive();
    _timer.tickNow();
  }

  @override
  void didUpdateWidget(covariant ChatTransferList oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.conversationId != widget.conversationId ||
        oldWidget.refreshSignal != widget.refreshSignal) {
      _load();
    }
  }

  @override
  void dispose() {
    _timer.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final items = await widget.api.listChatTransfers(
        conversationId: widget.conversationId,
      );
      if (!mounted) return;
      setState(() {
        _items = items;
        _error = null;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _error = e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_error != null) {
      return Text(
        '转账记录加载失败：$_error',
        style: const TextStyle(fontSize: 12, color: AppColors.danger),
      );
    }
    if (_items.isEmpty) {
      return const Text(
        '暂无转账/红包记录',
        style: TextStyle(fontSize: 12, color: AppColors.textHint),
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: _items
          .map(
            (t) => Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: ChatTransferCard(
                api: widget.api,
                transfer: t,
                myName: widget.myName,
                isAdmin: widget.isAdmin,
                payConfigured: widget.payConfigured,
                onChanged: _load,
              ),
            ),
          )
          .toList(),
    );
  }
}
