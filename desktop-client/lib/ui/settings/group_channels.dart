/// 设置分组：接入渠道。
///
/// 编辑 settings 草稿里的 channels / channelId / assignStrategy /
/// queueEnabled / returningCustomerFirst / seatLimit /
/// occupancyTimeoutMinutes / accountStatus / memberLevelNames。
/// 本面板只改草稿（[draft]），由设置页统一提交 saveSettings。
library;

import 'package:flutter/material.dart';

import '../../models/json_helpers.dart';
import '../../models/settings.dart' show visitorLocaleLabels;
import '../../state/auth_state.dart';
import 'group_channel_admin.dart';
import 'settings_widgets.dart';

/// 接入渠道固定 5 个（API.md §2.11 channelEnum）。
const _channelNames = ['网站', '公众号', '小程序', 'APP', '对话链接'];

const _accountStatusLabels = {
  'trial': '试用中',
  'expiring': '即将到期',
  'expired': '已到期',
  'seatsFull': '坐席已满',
};

class ChannelsSettingsPanel extends StatefulWidget {
  const ChannelsSettingsPanel({
    super.key,
    required this.auth,
    required this.draft,
    required this.onChanged,
  });

  final AuthState auth;
  final Map<String, dynamic> draft;
  final VoidCallback onChanged;

  @override
  State<ChannelsSettingsPanel> createState() => _ChannelsSettingsPanelState();
}

class _ChannelsSettingsPanelState extends State<ChannelsSettingsPanel> {
  late final TextEditingController _channelIdController;
  late final TextEditingController _licenceCodeController;
  String _licenceMessage = '';
  bool _activating = false;
  late final TextEditingController _occupancyController;
  late final List<TextEditingController> _levelControllers;

  @override
  void initState() {
    super.initState();
    final d = widget.draft;
    _channelIdController = TextEditingController(
      text: asString(d['channelId']),
    );
    _licenceCodeController = TextEditingController();
    _occupancyController = TextEditingController(
      text: asInt(d['occupancyTimeoutMinutes'], 10).toString(),
    );
    final levels = asStringList(d['memberLevelNames']);
    final padded = List<String>.generate(
      4,
      (i) => i < levels.length ? levels[i] : const ['普通', '银卡', '金卡', '钻石卡'][i],
    );
    _levelControllers = padded
        .map((s) => TextEditingController(text: s))
        .toList();
  }

  @override
  void dispose() {
    _channelIdController.dispose();
    _licenceCodeController.dispose();
    _occupancyController.dispose();
    for (final c in _levelControllers) {
      c.dispose();
    }
    super.dispose();
  }

  void _set(String key, dynamic value) {
    widget.draft[key] = value;
    widget.onChanged();
  }

  /// 渠道开关映射（name → enabled），缺失的渠道默认开启。
  Map<String, bool> _channelMap() {
    final map = <String, bool>{for (final n in _channelNames) n: true};
    for (final item in asMapList(widget.draft['channels'])) {
      final name = asString(item['name']);
      if (map.containsKey(name)) {
        map[name] = asBool(item['enabled'], true);
      }
    }
    return map;
  }

  void _setChannel(String name, bool enabled) {
    // 保留每渠道独立配置（窗口标题/欢迎语/AI 模式/
    // 转人工阈值/分配组等）原样带回，只改开关，
    // 不重建只剩 name/enabled 冲掉渠道 AI 配置。
    final existing = <String, Map<String, dynamic>>{
      for (final item in asMapList(widget.draft['channels']))
        asString(item['name']): Map<String, dynamic>.from(item),
    };
    _set(
      'channels',
      _channelNames.map((n) {
        final item = existing[n] ?? <String, dynamic>{'name': n};
        item['name'] = n;
        if (n == name) item['enabled'] = enabled;
        item['enabled'] = asBool(item['enabled'], true);
        return item;
      }).toList(),
    );
  }

  void _syncLevels() {
    _set('memberLevelNames', _levelControllers.map((c) => c.text).toList());
  }

  /// 坐席接待语言标注（v4.8.2）：改 draft['agents'] 里对应
  /// 坐席的 languages，随本组保存整包提交；显式清空回未标注
  /// （自动分配默认只认简体中文）。
  void _toggleAgentLanguage(int index, String locale, bool selected) {
    final agents = asMapList(
      widget.draft['agents'],
    ).map((m) => Map<String, dynamic>.from(m)).toList();
    if (index < 0 || index >= agents.length) return;
    final langs = asStringList(agents[index]['languages']).toSet();
    if (selected) {
      langs.add(locale);
    } else {
      langs.remove(locale);
    }
    agents[index]['languages'] = visitorLocaleLabels.keys
        .where(langs.contains)
        .toList();
    _set('agents', agents);
  }

  Map<String, dynamic> _licence() {
    final v = widget.draft['licence'];
    return v is Map ? Map<String, dynamic>.from(v) : <String, dynamic>{};
  }

  String _licenceSeatsText() {
    final lic = _licence();
    if (lic['seatsUnlimited'] == true) return '不限';
    return '${asInt(widget.draft['seatLimit'], 5)}';
  }

  String _licenceStatusText() {
    final lic = _licence();
    if (lic.isEmpty) return '授权状态：连接新版服务端后显示（v2.1.0 起）。';
    final msg = asString(lic['message']);
    return '授权：${asString(lic['tierLabel'], '试用版')}${msg.isEmpty ? '' : ' · $msg'}';
  }

  Future<void> _activateLicence() async {
    final code = _licenceCodeController.text.trim();
    if (code.isEmpty) {
      setState(() => _licenceMessage = '请先粘贴授权码');
      return;
    }
    setState(() {
      _activating = true;
      _licenceMessage = '';
    });
    try {
      final r = await widget.auth.api.activateLicence(code: code);
      if (!mounted) return;
      setState(() {
        _licenceMessage = asString(r['message'], '授权已生效');
        final lic = r['licence'];
        if (lic is Map) {
          widget.draft['licence'] = Map<String, dynamic>.from(lic);
          widget.draft['seatLimit'] = asInt(lic['seatLimit'], 5);
        }
        _licenceCodeController.clear();
      });
      widget.onChanged();
    } catch (e) {
      if (!mounted) return;
      setState(() => _licenceMessage = '$e');
    } finally {
      if (mounted) setState(() => _activating = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final d = widget.draft;
    final channels = _channelMap();
    final strategy = asString(d['assignStrategy'], 'round_robin');
    final accountStatus = asString(d['accountStatus'], 'trial');
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SettingsSectionCard(
          title: '接入渠道',
          subtitle: '关闭的渠道不再接收新会话。',
          children: [
            for (final name in _channelNames)
              SettingsSwitchRow(
                label: name,
                value: channels[name] ?? true,
                onChanged: (v) => setState(() => _setChannel(name, v)),
              ),
            const SizedBox(height: 8),
            TextFormField(
              controller: _channelIdController,
              decoration: const InputDecoration(
                labelText: '渠道 ID',
                prefixIcon: Icon(Icons.tag_outlined),
              ),
              onChanged: (v) => _set('channelId', v),
            ),
          ],
        ),
        const SizedBox(height: 16),
        SettingsSectionCard(
          title: '分配与坐席',
          children: [
            DropdownButtonFormField<String>(
              value: ['round_robin', 'priority'].contains(strategy)
                  ? strategy
                  : 'round_robin',
              decoration: const InputDecoration(
                labelText: '分配策略',
                prefixIcon: Icon(Icons.alt_route_outlined),
              ),
              items: const [
                DropdownMenuItem(value: 'round_robin', child: Text('轮流分配')),
                DropdownMenuItem(value: 'priority', child: Text('优先分配')),
              ],
              onChanged: (v) {
                if (v != null) _set('assignStrategy', v);
              },
            ),
            const SizedBox(height: 12),
            SettingsSwitchRow(
              label: '排队',
              subtitle: '坐席接满时新会话进入排队',
              value: asBool(d['queueEnabled'], true),
              onChanged: (v) => setState(() => _set('queueEnabled', v)),
            ),
            SettingsSwitchRow(
              label: '回头客优先派给上次客服',
              value: asBool(d['returningCustomerFirst']),
              onChanged: (v) =>
                  setState(() => _set('returningCustomerFirst', v)),
            ),
            const SizedBox(height: 12),
            TextFormField(
              readOnly: true,
              initialValue: _licenceSeatsText(),
              decoration: const InputDecoration(
                labelText: '坐席上限（由授权决定，只读）',
                prefixIcon: Icon(Icons.event_seat_outlined),
              ),
            ),
            const SizedBox(height: 12),
            Text(
              _licenceStatusText(),
              style: Theme.of(context).textTheme.bodySmall,
            ),
            const SizedBox(height: 8),
            TextFormField(
              controller: _licenceCodeController,
              maxLines: 3,
              decoration: const InputDecoration(
                labelText: '录入授权码',
                hintText: '粘贴销售方签发的授权码（JZKF1.…）',
                prefixIcon: Icon(Icons.key_outlined),
              ),
            ),
            const SizedBox(height: 8),
            Align(
              alignment: Alignment.centerLeft,
              child: FilledButton(
                onPressed: _activating ? null : _activateLicence,
                child: Text(_activating ? '校验中…' : '录入并生效'),
              ),
            ),
            if (_licenceMessage.isNotEmpty) ...[
              const SizedBox(height: 8),
              Text(
                _licenceMessage,
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ],
            const SizedBox(height: 12),
            TextFormField(
              controller: _occupancyController,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(
                labelText: '会话占用超时（分钟，1–120）',
                hintText: '客服超时无操作后会话自动释放回等待队列',
                prefixIcon: Icon(Icons.timer_outlined),
              ),
              onChanged: (v) {
                final n = int.tryParse(v.trim());
                if (n != null) _set('occupancyTimeoutMinutes', n);
              },
            ),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              value: _accountStatusLabels.containsKey(accountStatus)
                  ? accountStatus
                  : 'trial',
              decoration: const InputDecoration(
                labelText: '账号状态（设置里可切换演示）',
                prefixIcon: Icon(Icons.verified_outlined),
              ),
              items: _accountStatusLabels.entries
                  .map(
                    (e) => DropdownMenuItem(value: e.key, child: Text(e.value)),
                  )
                  .toList(),
              onChanged: (v) {
                if (v != null) _set('accountStatus', v);
              },
            ),
          ],
        ),
        const SizedBox(height: 16),
        SettingsSectionCard(
          title: '坐席接待语言',
          subtitle:
              '标注每位坐席可接待的访客语言，自动分配优先派给'
              '标注了访客语言的在线客服；未标注默认只认简体中文，'
              '标注了外语但没标简体中文的坐席不再进简体中文优先池。'
              '语言标注是管理员声明，系统不测评真实语言能力。',
          children: [
            if (asMapList(d['agents']).isEmpty)
              const SettingsHint('暂无坐席名单，先在团队成员里添加成员。')
            else
              for (var i = 0; i < asMapList(d['agents']).length; i++) ...[
                Text(
                  asString(asMapList(d['agents'])[i]['name'], '坐席 ${i + 1}'),
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    for (final entry in visitorLocaleLabels.entries)
                      FilterChip(
                        label: Text(entry.value),
                        selected: asStringList(
                          asMapList(d['agents'])[i]['languages'],
                        ).contains(entry.key),
                        onSelected: (v) => setState(
                          () => _toggleAgentLanguage(i, entry.key, v),
                        ),
                      ),
                  ],
                ),
                const SizedBox(height: 12),
              ],
          ],
        ),
        const SizedBox(height: 16),
        SettingsSectionCard(
          title: '会员等级名',
          subtitle: '4 个等级的名称，对应 普通 / 银卡 / 金卡 / 钻石卡。',
          children: [
            for (var i = 0; i < 4; i++)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: TextFormField(
                  controller: _levelControllers[i],
                  decoration: InputDecoration(labelText: '等级 ${i + 1}'),
                  onChanged: (_) => _syncLevels(),
                ),
              ),
          ],
        ),
        ChannelAdminSections(
          auth: widget.auth,
          draft: widget.draft,
          onChanged: widget.onChanged,
        ),
      ],
    );
  }
}
