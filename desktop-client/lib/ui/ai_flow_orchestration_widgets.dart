/// AI 流程编排展示组件（客户端 v0.35.0 候选对齐
/// 服务端 v4.9.19 候选，未推送）：节点链查看、
/// 保存前校验问题、试运行面板与结果（标注「试运行，
/// 未发送」）。线性编号步骤无分支如实展示服务端
/// note，不硬造分支图；试运行不真发消息、不执行
/// 动作卡，willExecute=false 明示。
library;

import 'package:flutter/material.dart';

import '../api/actions.dart';
import '../api/api_client.dart';
import '../models/models.dart';
import '../theme/app_theme.dart';

/// 五渠道枚举（与服务端 channelEnum 同口径）。
const aiFlowChannels = ['网站', '公众号', '小程序', 'APP', '对话链接'];

IconData _nodeIcon(String kind) => switch (kind) {
  'trigger' => Icons.bolt_outlined,
  'step' => Icons.format_list_numbered,
  'handoff' => Icons.support_agent_outlined,
  'end' => Icons.flag_outlined,
  _ => Icons.circle_outlined,
};

/// 节点链查看：主链顺序 + 每节点详情 + 连线出口 +
/// 结构口径与服务端 note 照单展示。
class AiFlowNodeChainView extends StatelessWidget {
  const AiFlowNodeChainView({super.key, required this.chain});
  final AiFlowNodeChain chain;

  @override
  Widget build(BuildContext context) {
    if (chain.isEmpty) {
      return const Text(
        '暂无节点链数据（旧服务端未下发 nodeChain）',
        style: TextStyle(fontSize: 12, color: AppColors.textHint),
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(
          '节点链：${chain.mainChainLabel}',
          style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
        ),
        const SizedBox(height: 2),
        Text(
          chain.structureLabel,
          style: const TextStyle(fontSize: 12, color: AppColors.textHint),
        ),
        const SizedBox(height: 6),
        for (final n in chain.nodes)
          Padding(
            padding: const EdgeInsets.only(bottom: 4),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(_nodeIcon(n.kind), size: 16, color: AppColors.primary),
                const SizedBox(width: 6),
                Expanded(
                  child: Text(
                    '[${n.kindLabel}] '
                    '${n.label.isNotEmpty ? n.label : n.id}'
                    '${n.detail.isEmpty ? '' : ' — ${n.detail}'}',
                    style: const TextStyle(fontSize: 12),
                  ),
                ),
              ],
            ),
          ),
        if (chain.edges.isNotEmpty) ...[
          const SizedBox(height: 2),
          for (final e in chain.edges)
            Padding(
              padding: const EdgeInsets.only(bottom: 2, left: 22),
              child: Text(
                '${chain.nodeLabel(e.from)} → ${chain.nodeLabel(e.to)}'
                '${e.label.isEmpty ? '' : '（${e.label}）'}',
                style: const TextStyle(
                  fontSize: 12,
                  color: AppColors.textSecondary,
                ),
              ),
            ),
        ],
        if (chain.note.isNotEmpty) ...[
          const SizedBox(height: 4),
          Text(
            chain.note,
            style: const TextStyle(fontSize: 12, color: AppColors.textHint),
          ),
        ],
      ],
    );
  }
}

/// 保存前校验问题展示：错误标红（拦保存）、提醒标黄，
/// 关联节点明示；通过时明示校验通过。
class AiFlowValidationView extends StatelessWidget {
  const AiFlowValidationView({super.key, required this.result});
  final AiFlowValidation result;

  @override
  Widget build(BuildContext context) {
    final chain = result.nodeChain;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(
          result.valid
              ? '保存前校验通过${result.warnings.isEmpty ? '' : '（有 ${result.warnings.length} 条提醒）'}'
              : '保存前校验未通过：${result.errors.length} 个错误，'
                    '修正后才能保存',
          style: TextStyle(
            fontSize: 13,
            fontWeight: FontWeight.w600,
            color: result.valid ? AppColors.success : AppColors.danger,
          ),
        ),
        for (final issue in result.issues)
          Padding(
            padding: const EdgeInsets.only(top: 4),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(
                  issue.isError
                      ? Icons.error_outline
                      : Icons.warning_amber_outlined,
                  size: 16,
                  color: issue.isError
                      ? AppColors.danger
                      : AppColors.warningText,
                ),
                const SizedBox(width: 6),
                Expanded(
                  child: Text(
                    '[${issue.severityLabel}] ${issue.message}'
                    '${issue.nodeId.isEmpty ? '' : '（节点 ${chain?.nodeLabel(issue.nodeId) ?? issue.nodeId}）'}',
                    style: TextStyle(
                      fontSize: 12,
                      color: issue.isError
                          ? AppColors.danger
                          : AppColors.warningText,
                    ),
                  ),
                ),
              ],
            ),
          ),
        if (chain != null && !chain.isEmpty) ...[
          const SizedBox(height: 8),
          AiFlowNodeChainView(chain: chain),
        ],
      ],
    );
  }
}

/// 试运行结果展示：顶部明示「试运行，未发送」，
/// 阶段/将回复/转人工/命中流程/知识/动作卡（不
/// 执行）/节点链/note 照单展示。
class AiFlowDryRunResultView extends StatelessWidget {
  const AiFlowDryRunResultView({super.key, required this.result});
  final AiFlowDryRun result;

  @override
  Widget build(BuildContext context) {
    final r = result;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
          decoration: BoxDecoration(
            color: AppColors.warningBg,
            borderRadius: BorderRadius.circular(8),
          ),
          child: Text(
            r.label.isNotEmpty ? r.label : '试运行，未发送',
            style: const TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w700,
              color: AppColors.warningText,
            ),
          ),
        ),
        const SizedBox(height: 8),
        Text(
          '渠道：${r.channel} · 模拟消息（脱敏）：${r.maskedMessage}',
          style: const TextStyle(fontSize: 12),
        ),
        const SizedBox(height: 2),
        Text(
          '生效配置：${r.effective.label}',
          style: const TextStyle(fontSize: 12, color: AppColors.textSecondary),
        ),
        const SizedBox(height: 8),
        const Text(
          '判定阶段',
          style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
        ),
        for (final st in r.stages)
          Padding(
            padding: const EdgeInsets.only(top: 4),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(
                  st.hit ? Icons.check_circle_outline : Icons.cancel_outlined,
                  size: 16,
                  color: st.hit ? AppColors.success : AppColors.textHint,
                ),
                const SizedBox(width: 6),
                Expanded(
                  child: Text(
                    '${st.displayLabel}：${st.reason}'
                    '${st.detail.isEmpty ? '' : '\n${st.detail}'}',
                    style: const TextStyle(fontSize: 12),
                  ),
                ),
              ],
            ),
          ),
        const SizedBox(height: 8),
        Text(
          '结论：${r.outcomeLabel}',
          style: TextStyle(
            fontSize: 13,
            fontWeight: FontWeight.w600,
            color: r.wouldTransfer ? AppColors.warningText : AppColors.success,
          ),
        ),
        if (r.matchedFlow != null)
          Padding(
            padding: const EdgeInsets.only(top: 4),
            child: Text(
              '命中流程：「${r.matchedFlow!.name}」'
              '触发关键词「${r.matchedFlow!.keyword}」',
              style: const TextStyle(fontSize: 12),
            ),
          ),
        if (r.knowledge != null)
          Padding(
            padding: const EdgeInsets.only(top: 4),
            child: Text(
              '知识检索：「${r.knowledge!.question}」'
              '（条目 #${r.knowledge!.id}，匹配分 '
              '${r.knowledge!.score}，问题重叠 '
              '${r.knowledge!.questionOverlap}/'
              '${r.knowledge!.queryTokens}，'
              '${r.knowledge!.confidenceLabel}）',
              style: const TextStyle(fontSize: 12),
            ),
          ),
        const SizedBox(height: 6),
        const Text(
          '将回复内容（预览，未发送）',
          style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
        ),
        const SizedBox(height: 2),
        Text(
          r.wouldReply.isEmpty ? '（无自动回复内容）' : r.wouldReply,
          style: const TextStyle(fontSize: 12),
        ),
        const SizedBox(height: 6),
        Text(
          r.actionCards.isEmpty ? '将生成的动作卡：无' : '将生成的动作卡（试运行不生成、不执行）：',
          style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
        ),
        for (final card in r.actionCards)
          Padding(
            padding: const EdgeInsets.only(top: 4),
            child: Text(
              '· ${card.typeLabel}：${card.paramSummary}'
              '${card.basis.isEmpty ? '' : '（依据：${card.basis}）'}'
              ' · ${card.willExecute ? '将执行' : '不执行'}',
              style: const TextStyle(fontSize: 12),
            ),
          ),
        if (r.nodeChain != null && !r.nodeChain!.isEmpty) ...[
          const SizedBox(height: 8),
          AiFlowNodeChainView(chain: r.nodeChain!),
        ],
        if (r.note.isNotEmpty) ...[
          const SizedBox(height: 8),
          Text(
            r.note,
            style: const TextStyle(fontSize: 12, color: AppColors.textHint),
          ),
        ],
      ],
    );
  }
}

/// 试运行面板（仅管理员可达，入口在 AI 引导流程页）：
/// 输入模拟访客消息 + 渠道 + 目标（全部启用流程 /
/// 指定流程 / 未保存草稿），结果标注试运行未发送。
/// 旧服务端无 dryRunAiFlow 时如实提示，不冒充结果。
class AiFlowDryRunDialog extends StatefulWidget {
  const AiFlowDryRunDialog({
    super.key,
    required this.api,
    this.flows = const [],
    this.initialFlowId,
    this.draft,
  });
  final JuzhongApi api;
  final List<AiFlow> flows;
  final int? initialFlowId;

  /// 未保存草稿（编辑器内试运行）；非空时固定试草稿。
  final ({String name, List<String> triggerKeywords, List<AiFlowStep> steps})?
  draft;

  @override
  State<AiFlowDryRunDialog> createState() => _AiFlowDryRunDialogState();
}

class _AiFlowDryRunDialogState extends State<AiFlowDryRunDialog> {
  final _message = TextEditingController();
  String _channel = '网站';
  int? _flowId;
  bool _running = false;
  AiFlowDryRun? _result;
  String? _error;

  @override
  void initState() {
    super.initState();
    _flowId = widget.initialFlowId;
  }

  @override
  void dispose() {
    _message.dispose();
    super.dispose();
  }

  Future<void> _run() async {
    final message = _message.text.trim();
    if (message.isEmpty) {
      setState(() => _error = '请先输入模拟访客消息');
      return;
    }
    setState(() {
      _running = true;
      _error = null;
    });
    try {
      final r = await widget.api.dryRunAiFlow(
        message: message,
        channel: _channel,
        flowId: widget.draft == null ? _flowId : null,
        draft: widget.draft,
      );
      if (!mounted) return;
      setState(() => _result = r);
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _result = null;
        _error = (e.message.contains('未知接口') || e.message.contains('未知动作'))
            ? '当前服务端暂不支持试运行（需服务端 v4.9.19 起），未发送任何消息'
            : e.message;
      });
    } catch (e) {
      if (mounted) setState(() => _error = '试运行失败：$e');
    } finally {
      if (mounted) setState(() => _running = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('AI 流程试运行（未发送）'),
      content: SizedBox(
        width: 620,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                '隔离模拟：不真发消息、不执行动作卡/工具/大模型、'
                '不写客户资料；结果标注「试运行，未发送」。',
                style: TextStyle(fontSize: 12, color: AppColors.textHint),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _message,
                decoration: const InputDecoration(
                  labelText: '模拟访客消息 *',
                  hintText: '如：怎么退款，我要转人工',
                ),
                maxLines: 2,
                maxLength: 1000,
              ),
              Row(
                children: [
                  Expanded(
                    child: DropdownButtonFormField<String>(
                      key: ValueKey('dry-channel-$_channel'),
                      initialValue: _channel,
                      decoration: const InputDecoration(labelText: '渠道'),
                      items: [
                        for (final c in aiFlowChannels)
                          DropdownMenuItem(value: c, child: Text(c)),
                      ],
                      onChanged: (v) => setState(() => _channel = v ?? '网站'),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: widget.draft != null
                        ? InputDecorator(
                            decoration: const InputDecoration(
                              labelText: '试运行目标',
                            ),
                            child: Text('未保存草稿「${widget.draft!.name}」'),
                          )
                        : DropdownButtonFormField<int?>(
                            key: ValueKey('dry-flow-$_flowId'),
                            initialValue: _flowId,
                            decoration: const InputDecoration(
                              labelText: '试运行目标',
                            ),
                            items: [
                              const DropdownMenuItem<int?>(
                                value: null,
                                child: Text('全部启用流程'),
                              ),
                              for (final f in widget.flows)
                                DropdownMenuItem<int?>(
                                  value: f.id,
                                  child: Text(
                                    '${f.name}${f.enabled ? '' : '（已停用）'}',
                                  ),
                                ),
                            ],
                            onChanged: (v) => setState(() => _flowId = v),
                          ),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              FilledButton.icon(
                onPressed: _running ? null : _run,
                icon: const Icon(Icons.play_arrow_outlined, size: 18),
                label: Text(_running ? '试运行中…' : '开始试运行'),
              ),
              if (_error != null) ...[
                const SizedBox(height: 12),
                Text(
                  _error!,
                  style: const TextStyle(fontSize: 12, color: AppColors.danger),
                ),
              ],
              if (_result != null) ...[
                const SizedBox(height: 16),
                AiFlowDryRunResultView(result: _result!),
              ],
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('关闭'),
        ),
      ],
    );
  }
}
