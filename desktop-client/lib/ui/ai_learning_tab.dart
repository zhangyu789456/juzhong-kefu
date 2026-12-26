/// AI 知识自学页签（客户端 v0.25.0 候选，对齐服务端
/// v4.9.9 候选）：每日自动提炼配置（开关/时刻/回看
/// 天数）、待审核候选与未匹配计数、来源标注、最近
/// 7 次运行记录。
///
/// 仅管理员（知识库页整体仅管理员，服务端同样拦截）。
/// 默认关闭；开启后到点由通知轮询懒扫描提炼待审核
/// 候选，不是服务器定时任务准点执行，界面明示。
/// 候选须人工审核才入知识库，绝不自动发布；未配置
/// 大模型时本地规则提炼并如实标注非 AI 生成。
/// 微信/QQ 登录与在线支付未配置状态不变，本页不涉及。
library;

import 'package:flutter/material.dart';

import '../api/actions.dart';
import '../api/api_client.dart';
import '../models/models.dart';
import '../theme/app_theme.dart';

String _fmtIso(String? iso) {
  if (iso == null || iso.isEmpty) return '—';
  final dt = DateTime.tryParse(iso);
  if (dt == null) return iso;
  final l = dt.toLocal();
  String two(int n) => n.toString().padLeft(2, '0');
  return '${l.year}-${two(l.month)}-${two(l.day)} '
      '${two(l.hour)}:${two(l.minute)}';
}

void _snack(BuildContext context, String message) {
  ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(message)));
}

String _errText(Object e) => e is ApiException ? e.message : '操作失败：$e';

class AiLearningTab extends StatefulWidget {
  const AiLearningTab({super.key, required this.api});

  final JuzhongApi api;

  @override
  State<AiLearningTab> createState() => _AiLearningTabState();
}

class _AiLearningTabState extends State<AiLearningTab> {
  final _runTime = TextEditingController();
  final _days = TextEditingController();
  AiLearningStatus? _status;
  bool _enabled = false;
  String? _error;
  bool _loading = false;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _runTime.dispose();
    _days.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final status = await widget.api.getAiLearningStatus();
      if (!mounted) return;
      setState(() {
        _status = status;
        _enabled = status.config.enabled;
        _runTime.text = status.config.runTime;
        _days.text = '${status.config.days}';
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = _errText(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _save() async {
    final runTime = _runTime.text.trim();
    if (!RegExp(r'^([01]\d|2[0-3]):[0-5]\d$').hasMatch(runTime)) {
      _snack(context, '每日提炼时刻须为 HH:MM（00:00–23:59），如 02:00');
      return;
    }
    final days = int.tryParse(_days.text.trim());
    if (days == null || days < 1 || days > 30) {
      _snack(context, '回看天数须为 1–30 的整数');
      return;
    }
    setState(() => _saving = true);
    try {
      final r = await widget.api.saveAiLearningConfig(
        enabled: _enabled,
        runTime: runTime,
        days: days,
      );
      if (!mounted) return;
      _snack(context, r.message.isEmpty ? '自学配置已保存' : r.message);
      await _load();
    } catch (e) {
      if (!mounted) return;
      _snack(context, _errText(e));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final status = _status;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            const Text(
              'AI 知识自学',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
            ),
            const Spacer(),
            OutlinedButton.icon(
              onPressed: _loading ? null : _load,
              icon: const Icon(Icons.refresh, size: 16),
              label: const Text('刷新'),
            ),
          ],
        ),
        const SizedBox(height: 4),
        const Text(
          '每天夜里自动从真实对话提炼待审核 FAQ 候选，候选须人工审核'
          '才入知识库，绝不自动发布。含手机号/邮箱/长数字串的问答对'
          '整对跳过；姓名地址等仍靠人工审核逐条核对。',
          style: TextStyle(fontSize: 12, color: AppColors.textHint),
        ),
        const SizedBox(height: 12),
        Expanded(child: _body(status)),
      ],
    );
  }

  Widget _body(AiLearningStatus? status) {
    if (_loading && status == null) {
      return const Center(child: CircularProgressIndicator());
    }
    if (_error != null && status == null) {
      return Card(
        child: Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Padding(
                padding: const EdgeInsets.all(16),
                child: Text(
                  _error!,
                  style: const TextStyle(color: AppColors.danger),
                  textAlign: TextAlign.center,
                ),
              ),
              OutlinedButton(onPressed: _load, child: const Text('重试')),
              const SizedBox(height: 16),
            ],
          ),
        ),
      );
    }
    if (status == null) return const SizedBox.shrink();
    return ListView(
      children: [
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            Chip(label: Text('待审核候选 ${status.pendingCandidates}')),
            Chip(label: Text('未匹配待处理 ${status.unmatchedPending}')),
            Chip(
              label: Text(status.modelConfigured ? '已配置大模型' : '未配置大模型'),
            ),
            Chip(label: Text(status.config.enabled ? '每日自动提炼已开启' : '每日自动提炼已关闭')),
          ],
        ),
        if (status.sourceNote.isNotEmpty) ...[
          const SizedBox(height: 8),
          Text(
            status.sourceNote,
            style: const TextStyle(fontSize: 12, color: AppColors.textHint),
          ),
        ],
        const SizedBox(height: 12),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('开启每日自动提炼'),
                  subtitle: const Text(
                    '默认关闭。开启后每天到点由工作台通知轮询懒扫描触发，'
                    '没人打开工作台时下次打开补跑当日一次，不是服务器'
                    '定时任务准点执行。',
                  ),
                  value: _enabled,
                  onChanged: _saving
                      ? null
                      : (v) => setState(() => _enabled = v),
                ),
                const SizedBox(height: 8),
                Wrap(
                  spacing: 12,
                  runSpacing: 12,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    SizedBox(
                      width: 180,
                      child: TextField(
                        controller: _runTime,
                        decoration: const InputDecoration(
                          labelText: '每日提炼时刻',
                          helperText: 'HH:MM，工作时间时区',
                        ),
                        maxLength: 5,
                      ),
                    ),
                    SizedBox(
                      width: 180,
                      child: TextField(
                        controller: _days,
                        decoration: const InputDecoration(
                          labelText: '回看天数',
                          helperText: '1–30 天真实对话',
                        ),
                        keyboardType: TextInputType.number,
                        maxLength: 2,
                      ),
                    ),
                    ElevatedButton(
                      onPressed: _saving ? null : _save,
                      child: Text(_saving ? '保存中…' : '保存自学配置'),
                    ),
                  ],
                ),
                if (status.config.updatedBy.isNotEmpty ||
                    status.config.updatedAt != null) ...[
                  const SizedBox(height: 8),
                  Text(
                    '最近保存：${status.config.updatedBy} '
                    '${_fmtIso(status.config.updatedAt)}',
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.textHint,
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        const Text(
          '最近运行记录',
          style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
        ),
        const SizedBox(height: 8),
        if (status.runs.isEmpty)
          const Card(
            child: Padding(
              padding: EdgeInsets.all(24),
              child: Text(
                '暂无运行记录（手动提炼与每日自动提炼都会落记录）',
                style: TextStyle(color: AppColors.textHint),
                textAlign: TextAlign.center,
              ),
            ),
          )
        else
          for (final run in status.runs)
            Card(
              child: ListTile(
                title: Text(
                  '${run.runDate} · ${run.triggerLabel} · ${run.sourceLabel}',
                ),
                subtitle: Text(
                  '扫描 ${run.scannedConversations} 个对话/'
                  '${run.scannedPairs} 组问答，新建候选 ${run.created}、'
                  '更新 ${run.updated}、跳过 ${run.skipped}、'
                  '敏感跳过 ${run.skippedSensitive}'
                  '${run.notice.isEmpty ? '' : '\n${run.notice}'}'
                  '\n${_fmtIso(run.createdAt)}',
                ),
                isThreeLine: true,
              ),
            ),
      ],
    );
  }
}
