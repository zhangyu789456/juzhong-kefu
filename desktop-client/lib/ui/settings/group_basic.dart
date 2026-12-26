/// 设置分组：基础与聊天窗口。
///
/// 编辑 settings 草稿里的 brandName / welcome / offlineMessage /
/// aiMode / aiHandoffThreshold 全局转人工阈值（服务端
/// v4.9.19，默认 0.3，渠道未独立配置时沿用）/ aiName /
/// widgetColor / quickButtons / 提醒开关 /
/// translationAutoReplyEnabled 双向实时互译自动模式
/// （服务端 v4.9.18，仅管理员；普通客服在账号组只看
/// 状态、工作台回复区明示条）。
/// 本面板只改草稿（[draft]），由设置页统一提交 saveSettings。
library;

import 'package:flutter/material.dart';

import '../../api/api_client.dart';
import '../../models/json_helpers.dart';
import '../../state/auth_state.dart';
import 'settings_widgets.dart';

class BasicSettingsPanel extends StatefulWidget {
  const BasicSettingsPanel({
    super.key,
    required this.auth,
    required this.draft,
    required this.onChanged,
  });

  final AuthState auth;
  final Map<String, dynamic> draft;
  final VoidCallback onChanged;

  @override
  State<BasicSettingsPanel> createState() => _BasicSettingsPanelState();
}

class _BasicSettingsPanelState extends State<BasicSettingsPanel> {
  late final TextEditingController _brandController;
  late final TextEditingController _welcomeController;
  late final TextEditingController _offlineController;
  late final TextEditingController _aiNameController;
  late final TextEditingController _thresholdController;
  late final TextEditingController _colorController;
  late final List<TextEditingController> _quickButtonControllers;
  late final TextEditingController _unansweredController;
  late final TextEditingController _privacyVersionController;
  late final TextEditingController _privacyTextController;
  late final TextEditingController _privacyUrlController;
  bool _masking = false;
  String _maskMessage = '';

  @override
  void initState() {
    super.initState();
    final d = widget.draft;
    _brandController = TextEditingController(
      text: asString(d['brandName'], '聚众客服'),
    );
    _welcomeController = TextEditingController(
      text: asString(d['welcome'], '您好，我是智能客服小助手，有什么可以帮您？'),
    );
    _offlineController = TextEditingController(
      text: asString(d['offlineMessage']),
    );
    _aiNameController = TextEditingController(
      text: asString(d['aiName'], 'AI 客服'),
    );
    _thresholdController = TextEditingController(
      text: asDouble(d['aiHandoffThreshold'], 0.3).toStringAsFixed(2),
    );
    _colorController = TextEditingController(
      text: asString(d['widgetColor'], '#2563eb'),
    );
    _quickButtonControllers = asStringList(
      d['quickButtons'],
    ).map((s) => TextEditingController(text: s)).toList();
    _unansweredController = TextEditingController(
      text: asInt(d['unansweredAlertMinutes']).toString(),
    );
    _privacyVersionController = TextEditingController(
      text: asString(d['privacyConsentVersion']),
    );
    _privacyTextController = TextEditingController(
      text: asString(d['privacyConsentText']),
    );
    _privacyUrlController = TextEditingController(
      text: asString(d['privacyConsentUrl']),
    );
  }

  @override
  void dispose() {
    _brandController.dispose();
    _welcomeController.dispose();
    _offlineController.dispose();
    _aiNameController.dispose();
    _thresholdController.dispose();
    _colorController.dispose();
    for (final c in _quickButtonControllers) {
      c.dispose();
    }
    _unansweredController.dispose();
    _privacyVersionController.dispose();
    _privacyTextController.dispose();
    _privacyUrlController.dispose();
    super.dispose();
  }

  void _set(String key, dynamic value) {
    widget.draft[key] = value;
    widget.onChanged();
  }

  void _syncQuickButtons() {
    _set('quickButtons', _quickButtonControllers.map((c) => c.text).toList());
  }

  /// 一键补打历史敏感号码（v4.8.0）：不可逆，先二次确认；
  /// 开关未保存开启时服务端拒绝，错误原样展示。
  Future<void> _maskHistorical() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('补打历史敏感号码'),
        content: const Text(
          '将扫描历史消息、内部备注、工单等记录，把身份证号与'
          '银行卡号明文打码（只留前四后四）。此操作不可逆、'
          '原文不备份。确认执行？',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('取消'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('确认补打'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    setState(() {
      _masking = true;
      _maskMessage = '';
    });
    try {
      final r = await widget.auth.api.maskHistoricalPii();
      if (!mounted) return;
      setState(() {
        _maskMessage =
            '补打完成：扫描 ${r.scanned} 行，打码 ${r.maskedRows} 行'
            '（身份证号 ${r.idCards} 处、银行卡号 ${r.bankCards} 处）'
            '${r.truncated ? '；本轮已达上限，还有存量未扫，请再点一次继续' : ''}。';
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _maskMessage = e is ApiException ? e.message : '补打失败：$e';
      });
    } finally {
      if (mounted) setState(() => _masking = false);
    }
  }

  Color? _parseColor(String text) {
    final hex = text.trim().replaceFirst('#', '');
    if (hex.length != 6) return null;
    final value = int.tryParse(hex, radix: 16);
    if (value == null) return null;
    return Color(0xFF000000 | value);
  }

  @override
  Widget build(BuildContext context) {
    final d = widget.draft;
    final aiMode = asString(d['aiMode'], 'always');
    final colorPreview = _parseColor(_colorController.text);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SettingsSectionCard(
          title: '品牌与欢迎',
          children: [
            TextFormField(
              controller: _brandController,
              decoration: const InputDecoration(
                labelText: '品牌名（1–40 字）',
                prefixIcon: Icon(Icons.storefront_outlined),
              ),
              onChanged: (v) => _set('brandName', v),
            ),
            const SizedBox(height: 12),
            TextFormField(
              controller: _welcomeController,
              maxLines: 3,
              decoration: const InputDecoration(
                labelText: '欢迎语（最多 300 字）',
                prefixIcon: Icon(Icons.waving_hand_outlined),
              ),
              onChanged: (v) => _set('welcome', v),
            ),
            const SizedBox(height: 12),
            TextFormField(
              controller: _offlineController,
              maxLines: 3,
              decoration: const InputDecoration(
                labelText: '离线留言',
                hintText: '客服不在线时访客看到的留言提示',
                prefixIcon: Icon(Icons.mark_email_unread_outlined),
              ),
              onChanged: (v) => _set('offlineMessage', v),
            ),
          ],
        ),
        const SizedBox(height: 16),
        SettingsSectionCard(
          title: 'AI 接待',
          children: [
            DropdownButtonFormField<String>(
              value: ['always', 'offline', 'off'].contains(aiMode)
                  ? aiMode
                  : 'always',
              decoration: const InputDecoration(
                labelText: 'AI 接待方式',
                prefixIcon: Icon(Icons.smart_toy_outlined),
              ),
              items: const [
                DropdownMenuItem(value: 'always', child: Text('始终由 AI 接待')),
                DropdownMenuItem(value: 'offline', child: Text('仅离线时由 AI 接待')),
                DropdownMenuItem(value: 'off', child: Text('关闭 AI 接待')),
              ],
              onChanged: (v) {
                if (v != null) _set('aiMode', v);
              },
            ),
            const SizedBox(height: 12),
            TextFormField(
              controller: _thresholdController,
              keyboardType: const TextInputType.numberWithOptions(
                decimal: true,
              ),
              decoration: const InputDecoration(
                labelText: '全局转人工阈值（0–0.9，默认 0.3）',
                helperText:
                    '知识问题重叠率低于阈值且匹配分<10 判低置信转人工；'
                    '渠道可在「渠道 AI 配置」独立设置，未设置沿用此值',
                prefixIcon: Icon(Icons.swap_horiz_outlined),
              ),
              onChanged: (v) {
                final parsed = double.tryParse(v.trim());
                // 解析不了先原样存草稿，保存校验明示范围。
                _set('aiHandoffThreshold', parsed ?? v.trim());
              },
            ),
            const SizedBox(height: 12),
            TextFormField(
              controller: _aiNameController,
              decoration: const InputDecoration(
                labelText: 'AI 客服名（1–30 字）',
                prefixIcon: Icon(Icons.support_agent_outlined),
              ),
              onChanged: (v) => _set('aiName', v),
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: TextFormField(
                    controller: _colorController,
                    decoration: const InputDecoration(
                      labelText: '挂件主色（#RRGGBB）',
                      prefixIcon: Icon(Icons.palette_outlined),
                    ),
                    onChanged: (v) => _set('widgetColor', v),
                  ),
                ),
                const SizedBox(width: 12),
                Container(
                  width: 40,
                  height: 40,
                  decoration: BoxDecoration(
                    color: colorPreview,
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: Theme.of(context).dividerColor),
                  ),
                ),
              ],
            ),
          ],
        ),
        const SizedBox(height: 16),
        SettingsSectionCard(
          title: '快捷按钮',
          subtitle: '访客聊天窗下方的快捷提问，最多 8 个，每项 1–40 字。',
          trailing: TextButton.icon(
            onPressed: _quickButtonControllers.length >= 8
                ? null
                : () {
                    setState(() {
                      _quickButtonControllers.add(TextEditingController());
                    });
                    _syncQuickButtons();
                  },
            icon: const Icon(Icons.add, size: 16),
            label: const Text('添加'),
          ),
          children: [
            if (_quickButtonControllers.isEmpty)
              const SettingsHint('暂无快捷按钮，点击右上角“添加”。')
            else
              for (var i = 0; i < _quickButtonControllers.length; i++)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Row(
                    children: [
                      Expanded(
                        child: TextFormField(
                          controller: _quickButtonControllers[i],
                          decoration: InputDecoration(
                            labelText: '快捷按钮 ${i + 1}',
                          ),
                          onChanged: (_) => _syncQuickButtons(),
                        ),
                      ),
                      IconButton(
                        icon: const Icon(Icons.delete_outline),
                        tooltip: '删除',
                        onPressed: () {
                          setState(() {
                            _quickButtonControllers.removeAt(i).dispose();
                          });
                          _syncQuickButtons();
                        },
                      ),
                    ],
                  ),
                ),
          ],
        ),
        const SizedBox(height: 16),
        SettingsSectionCard(
          title: '敏感号码与久未回复',
          subtitle:
              '敏感号码自动打码默认开启：身份证号/银行卡号落库前'
              '只留前四后四，手机号/邮箱不打码。久未回复提醒'
              '0=关闭，超阈值先提醒接待客服，3 倍升级管理员；'
              '提醒为站内通知，按自然时长计。',
          children: [
            SettingsSwitchRow(
              label: '敏感号码自动打码',
              subtitle: '关闭后新文本原文落库，请谨慎',
              value: asBool(d['piiMaskEnabled'], true),
              onChanged: (v) => setState(() => _set('piiMaskEnabled', v)),
            ),
            const SizedBox(height: 8),
            Align(
              alignment: Alignment.centerLeft,
              child: OutlinedButton.icon(
                onPressed: _masking ? null : _maskHistorical,
                icon: const Icon(Icons.shield_outlined, size: 16),
                label: Text(_masking ? '补打中…' : '补打历史敏感号码'),
              ),
            ),
            if (_maskMessage.isNotEmpty) ...[
              const SizedBox(height: 8),
              Text(_maskMessage, style: Theme.of(context).textTheme.bodySmall),
            ],
            const SizedBox(height: 12),
            TextFormField(
              controller: _unansweredController,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(
                labelText: '久未回复提醒（分钟，0=关闭，1–1440）',
                hintText: '等待中/接待中访客消息超阈值无人回复时提醒',
                prefixIcon: Icon(Icons.hourglass_bottom_outlined),
              ),
              onChanged: (v) {
                final n = int.tryParse(v.trim());
                if (n != null) _set('unansweredAlertMinutes', n);
              },
            ),
          ],
        ),
        const SizedBox(height: 16),
        SettingsSectionCard(
          title: '访客隐私同意',
          subtitle:
              '默认关闭、存量接入行为不变。开启后访客建会话前先看隐私说明'
              '并勾选同意，未勾选不能开始；同意版本/说明快照/时刻落台账'
              '（管理页「隐私同意台账」查阅导出）。开启须填版本，说明与'
              '链接至少一项，链接只认 https。',
          children: [
            SettingsSwitchRow(
              label: '开启访客隐私同意',
              subtitle: '关闭保留已填内容供下次开启',
              value: asBool(d['privacyConsentEnabled']),
              onChanged: (v) =>
                  setState(() => _set('privacyConsentEnabled', v)),
            ),
            const SizedBox(height: 8),
            TextFormField(
              controller: _privacyVersionController,
              maxLength: 40,
              decoration: const InputDecoration(
                labelText: '说明版本（如 2026-12）',
                prefixIcon: Icon(Icons.privacy_tip_outlined),
              ),
              onChanged: (v) => _set('privacyConsentVersion', v.trim()),
            ),
            const SizedBox(height: 8),
            TextFormField(
              controller: _privacyTextController,
              maxLength: 1000,
              maxLines: 4,
              decoration: const InputDecoration(labelText: '隐私说明文本（与链接至少填一项）'),
              onChanged: (v) => _set('privacyConsentText', v.trim()),
            ),
            const SizedBox(height: 8),
            TextFormField(
              controller: _privacyUrlController,
              maxLength: 500,
              decoration: const InputDecoration(
                labelText: '隐私政策链接（https，与说明至少填一项）',
              ),
              onChanged: (v) => _set('privacyConsentUrl', v.trim()),
            ),
          ],
        ),
        const SizedBox(height: 16),
        SettingsSectionCard(
          title: '双向实时互译',
          subtitle:
              '自动互译模式仅管理员开启：开启后访客消息自动译成客服语言、'
              '客服回复自动译成访客语言，译文标注「机器翻译」并可查看原文；'
              '也可关闭自动模式，回复前点「译成访客语言」预览确认再发送。'
              '翻译经管理员自备的翻译 Webhook 完成，未配置实时互译或语言'
              '不确定时只显示/发送原文，不编造译文。',
          children: [
            SettingsSwitchRow(
              label: '自动互译模式',
              subtitle: asBool(d['translationAutoReplyEnabled'])
                  ? '已开启：回复将自动译成访客语言'
                  : '未开启：回复按原文发送，可手动预览翻译',
              value: asBool(d['translationAutoReplyEnabled']),
              onChanged: (v) =>
                  setState(() => _set('translationAutoReplyEnabled', v)),
            ),
          ],
        ),
        const SizedBox(height: 16),
        SettingsSectionCard(
          title: '提醒',
          children: [
            SettingsSwitchRow(
              label: '访客来访提醒',
              value: asBool(d['notifyVisit'], true),
              onChanged: (v) => setState(() => _set('notifyVisit', v)),
            ),
            SettingsSwitchRow(
              label: '新消息提醒',
              value: asBool(d['notifyMessage'], true),
              onChanged: (v) => setState(() => _set('notifyMessage', v)),
            ),
            SettingsSwitchRow(
              label: '声音提醒',
              subtitle: '新消息到达时播放提示音',
              value: asBool(d['soundReminder'], true),
              onChanged: (v) => setState(() => _set('soundReminder', v)),
            ),
          ],
        ),
      ],
    );
  }
}
