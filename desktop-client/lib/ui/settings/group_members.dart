/// 设置分组：团队成员与技能组（仅管理员）。
///
/// 成员走 §3.2 的 8 个专用动作（listAccounts / createAccount /
/// updateAccount / resetAccountPassword / setAccountEnabled /
/// deleteAccount / forceOfflineAccount / listAccountEvents），
/// 不走 settings 草稿；至少保留一个管理员由服务端校验，失败文案
/// 原样显示。技能组走 §3.6 的 6 个动作。改动即时生效，无判脏。
library;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../api/api_client.dart';
import '../../models/models.dart';
import '../../state/auth_state.dart';
import '../../theme/app_theme.dart';
import 'settings_widgets.dart';

class MembersSettingsPanel extends StatefulWidget {
  const MembersSettingsPanel({
    super.key,
    required this.auth,
    required this.settings,
    required this.onNeedLogin,
  });

  final AuthState auth;
  final Settings settings;
  final VoidCallback onNeedLogin;

  @override
  State<MembersSettingsPanel> createState() => _MembersSettingsPanelState();
}

class _MembersSettingsPanelState extends State<MembersSettingsPanel> {
  AccountListResult? _accounts;
  List<AccountEvent> _events = [];
  List<SkillGroup> _groups = [];
  String? _loadError;

  /// 技能组单独的失败原因（旧服务端无 listSkillGroups 时只降级技能组卡片，
  /// 成员管理照常可用；v1.5.0 服务端实测）。
  String? _groupsError;
  bool _loading = true;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _reload();
  }

  /// 统一的错误处理：鉴权失败回登录页，其余原样弹提示。
  /// 返回 true 表示已处理为“回登录页”，调用方不用再提示。
  bool _handleError(BuildContext context, Object e) {
    if (e is ApiException && widget.auth.handleAuthError(e)) {
      widget.onNeedLogin();
      return true;
    }
    if (e is ApiException) {
      showSettingsSnackBar(context, e.message, isError: true);
    } else {
      showSettingsSnackBar(context, '操作失败：$e', isError: true);
    }
    return false;
  }

  Future<void> _reload() async {
    setState(() {
      _loading = true;
      _loadError = null;
    });
    try {
      final accounts = await widget.auth.api.listAccounts();
      final events = await widget.auth.api.listAccountEvents();
      if (!mounted) return;
      setState(() {
        _accounts = accounts;
        _events = events;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      if (e is ApiException && widget.auth.handleAuthError(e)) {
        widget.onNeedLogin();
        return;
      }
      setState(() {
        _loadError = e is ApiException ? e.message : '加载失败：$e';
        _loading = false;
      });
      return;
    }
    // 技能组独立加载：服务端没有 listSkillGroups（如 v1.5.0）时只让
    // 技能组卡片显示不可用，不拖垮整个成员管理页。
    try {
      final groups = await widget.auth.api.listSkillGroups();
      if (!mounted) return;
      setState(() {
        _groups = groups;
        _groupsError = null;
      });
    } catch (e) {
      if (!mounted) return;
      if (e is ApiException && widget.auth.handleAuthError(e)) {
        widget.onNeedLogin();
        return;
      }
      setState(() {
        _groupsError = e is ApiException ? e.message : '加载失败：$e';
      });
    }
  }

  List<String> get _agentNames {
    final names = <String>{
      for (final a in widget.settings.agents) a.name,
      for (final m in _accounts?.items ?? const <AccountMember>[]) m.name,
    }..removeWhere((n) => n.isEmpty);
    return names.toList()..sort();
  }

  // ==================== 成员操作 ====================

  Future<void> _showMemberDialog({AccountMember? member}) async {
    final isNew = member == null;
    final accountController = TextEditingController(
      text: member?.username ?? '',
    );
    final nameController = TextEditingController(text: member?.name ?? '');
    final phoneController = TextEditingController(text: member?.phone ?? '');
    final emailController = TextEditingController(text: member?.email ?? '');
    final passwordController = TextEditingController(
      text: isNew ? generateRandomPassword() : '',
    );
    var role = member?.role ?? 'agent';
    String? dialogError;
    bool submitting = false;
    final formKey = GlobalKey<FormState>();
    final saved = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: Text(isNew ? '添加成员' : '编辑成员'),
          content: Form(
            key: formKey,
            child: SizedBox(
              width: 400,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  TextFormField(
                    controller: accountController,
                    enabled: isNew,
                    decoration: const InputDecoration(
                      labelText: '登录账号（手机号 / 邮箱 / 用户名）',
                    ),
                    validator: (v) =>
                        (v == null || v.trim().isEmpty) ? '请输入登录账号' : null,
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: nameController,
                    decoration: const InputDecoration(labelText: '姓名'),
                    validator: (v) =>
                        (v == null || v.trim().isEmpty) ? '请输入姓名' : null,
                  ),
                  const SizedBox(height: 12),
                  DropdownButtonFormField<String>(
                    value: role,
                    decoration: const InputDecoration(labelText: '角色'),
                    items: const [
                      DropdownMenuItem(value: 'agent', child: Text('普通客服')),
                      DropdownMenuItem(value: 'admin', child: Text('管理员')),
                    ],
                    onChanged: (v) => setDialogState(() => role = v ?? 'agent'),
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: phoneController,
                    decoration: const InputDecoration(labelText: '手机号（可选）'),
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: emailController,
                    decoration: const InputDecoration(labelText: '邮箱（可选）'),
                  ),
                  if (isNew) ...[
                    const SizedBox(height: 12),
                    Row(
                      children: [
                        Expanded(
                          child: TextFormField(
                            controller: passwordController,
                            decoration: const InputDecoration(
                              labelText: '初始密码（至少 6 位）',
                            ),
                            validator: (v) {
                              if (v == null || v.length < 6)
                                return '初始密码至少 6 位';
                              return null;
                            },
                          ),
                        ),
                        const SizedBox(width: 8),
                        OutlinedButton(
                          onPressed: () => setDialogState(
                            () => passwordController.text =
                                generateRandomPassword(),
                          ),
                          child: const Text('随机生成'),
                        ),
                        IconButton(
                          tooltip: '复制密码',
                          icon: const Icon(Icons.copy_outlined, size: 18),
                          onPressed: () {
                            Clipboard.setData(
                              ClipboardData(text: passwordController.text),
                            );
                            ScaffoldMessenger.of(context).showSnackBar(
                              const SnackBar(content: Text('初始密码已复制')),
                            );
                          },
                        ),
                      ],
                    ),
                    const SettingsHint('请把初始密码交给该成员；首次登录须强制修改。'),
                  ],
                  if (dialogError != null) ...[
                    const SizedBox(height: 12),
                    Text(
                      dialogError!,
                      style: const TextStyle(
                        fontSize: 13,
                        color: AppColors.danger,
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
          actions: [
            TextButton(
              onPressed: submitting
                  ? null
                  : () => Navigator.of(dialogContext).pop(false),
              child: const Text('取消'),
            ),
            ElevatedButton(
              onPressed: submitting
                  ? null
                  : () async {
                      if (!(formKey.currentState?.validate() ?? false)) {
                        return;
                      }
                      setDialogState(() => submitting = true);
                      try {
                        if (isNew) {
                          await widget.auth.api.createAccount(
                            account: accountController.text.trim(),
                            name: nameController.text.trim(),
                            role: role,
                            password: passwordController.text,
                          );
                        } else {
                          await widget.auth.api.updateAccount(
                            id: member.id,
                            name: nameController.text.trim(),
                            role: role,
                            phone: phoneController.text.trim().isEmpty
                                ? null
                                : phoneController.text.trim(),
                            email: emailController.text.trim().isEmpty
                                ? null
                                : emailController.text.trim(),
                          );
                        }
                        if (dialogContext.mounted) {
                          Navigator.of(dialogContext).pop(true);
                        }
                      } on ApiException catch (e) {
                        if (widget.auth.handleAuthError(e)) {
                          if (dialogContext.mounted) {
                            Navigator.of(dialogContext).pop(false);
                          }
                          widget.onNeedLogin();
                          return;
                        }
                        setDialogState(() {
                          dialogError = e.message;
                          submitting = false;
                        });
                      }
                    },
              child: Text(isNew ? '添加' : '保存'),
            ),
          ],
        ),
      ),
    );
    if (saved == true && mounted) {
      showSettingsSnackBar(context, isNew ? '成员已添加' : '成员已更新');
      await _reload();
    }
  }

  Future<void> _resetPassword(AccountMember member) async {
    final passwordController = TextEditingController(
      text: generateRandomPassword(),
    );
    String? dialogError;
    bool submitting = false;
    final formKey = GlobalKey<FormState>();
    final done = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: Text('重置 ${member.name} 的密码'),
          content: Form(
            key: formKey,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text(
                  '重置后该成员全部会话失效、须用新密码重新登录，'
                  '且首次登录须强制修改密码。',
                  style: TextStyle(
                    fontSize: 14,
                    color: AppColors.textSecondary,
                  ),
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: TextFormField(
                        controller: passwordController,
                        decoration: const InputDecoration(
                          labelText: '新密码（至少 6 位）',
                        ),
                        validator: (v) {
                          if (v == null || v.length < 6) return '新密码至少 6 位';
                          return null;
                        },
                      ),
                    ),
                    const SizedBox(width: 8),
                    OutlinedButton(
                      onPressed: () => setDialogState(
                        () =>
                            passwordController.text = generateRandomPassword(),
                      ),
                      child: const Text('随机生成'),
                    ),
                    IconButton(
                      tooltip: '复制密码',
                      icon: const Icon(Icons.copy_outlined, size: 18),
                      onPressed: () {
                        Clipboard.setData(
                          ClipboardData(text: passwordController.text),
                        );
                        ScaffoldMessenger.of(
                          context,
                        ).showSnackBar(const SnackBar(content: Text('新密码已复制')));
                      },
                    ),
                  ],
                ),
                if (dialogError != null) ...[
                  const SizedBox(height: 12),
                  Text(
                    dialogError!,
                    style: const TextStyle(
                      fontSize: 13,
                      color: AppColors.danger,
                    ),
                  ),
                ],
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: submitting
                  ? null
                  : () => Navigator.of(dialogContext).pop(false),
              child: const Text('取消'),
            ),
            ElevatedButton(
              onPressed: submitting
                  ? null
                  : () async {
                      if (!(formKey.currentState?.validate() ?? false)) {
                        return;
                      }
                      setDialogState(() => submitting = true);
                      try {
                        await widget.auth.api.resetAccountPassword(
                          id: member.id,
                          password: passwordController.text,
                        );
                        if (dialogContext.mounted) {
                          Navigator.of(dialogContext).pop(true);
                        }
                      } on ApiException catch (e) {
                        if (widget.auth.handleAuthError(e)) {
                          if (dialogContext.mounted) {
                            Navigator.of(dialogContext).pop(false);
                          }
                          widget.onNeedLogin();
                          return;
                        }
                        setDialogState(() {
                          dialogError = e.message;
                          submitting = false;
                        });
                      }
                    },
              child: const Text('重置密码'),
            ),
          ],
        ),
      ),
    );
    if (done == true && mounted) {
      showSettingsSnackBar(context, '密码已重置，该成员已被强制下线');
      await _reload();
    }
  }

  Future<void> _runMemberAction(
    String label,
    Future<void> Function() action,
  ) async {
    setState(() => _busy = true);
    try {
      await action();
      if (!mounted) return;
      showSettingsSnackBar(context, label);
      await _reload();
    } catch (e) {
      if (mounted) _handleError(context, e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _toggleEnabled(AccountMember member) async {
    final enabling = !member.enabled;
    final confirmed = await showConfirmDialog(
      context,
      title: enabling ? '启用成员' : '停用成员',
      content: enabling
          ? '确定启用 ${member.name}（${member.username}）吗？'
          : '确定停用 ${member.name}（${member.username}）吗？停用会立即删除其全部会话、强制下线。',
      confirmLabel: enabling ? '启用' : '停用',
      danger: !enabling,
    );
    if (confirmed != true) return;
    await _runMemberAction(
      enabling ? '成员已启用' : '成员已停用',
      () => widget.auth.api.setAccountEnabled(id: member.id, enabled: enabling),
    );
  }

  Future<void> _deleteMember(AccountMember member) async {
    final confirmed = await showConfirmDialog(
      context,
      title: '移除成员',
      content:
          '确定移除 ${member.name}（${member.username}）吗？该操作不可恢复，其会话将被删除；至少保留一个管理员。',
      confirmLabel: '移除',
      danger: true,
    );
    if (confirmed != true) return;
    await _runMemberAction(
      '成员已移除',
      () => widget.auth.api.deleteAccount(id: member.id),
    );
  }

  Future<void> _forceOffline(AccountMember member) async {
    final confirmed = await showConfirmDialog(
      context,
      title: '强制下线',
      content: '确定强制 ${member.name} 下线吗？用于坐席已满时腾出位置。',
      confirmLabel: '强制下线',
      danger: true,
    );
    if (confirmed != true) return;
    await _runMemberAction(
      '已强制下线',
      () => widget.auth.api.forceOfflineAccount(id: member.id),
    );
  }

  Future<void> _resetTwoFactor(AccountMember member) async {
    final confirmed = await showConfirmDialog(
      context,
      title: '重置双重认证',
      content:
          '确定重置 ${member.name}（${member.username}）的双重认证吗？'
          '其验证器绑定与恢复码将被清除并强制下线，重新登录后可自行重新绑定。'
          '不能重置自己。',
      confirmLabel: '重置',
      danger: true,
    );
    if (confirmed != true) return;
    await _runMemberAction(
      '双重认证已重置，该成员已被强制下线',
      () => widget.auth.api.resetAccountTwoFactor(id: member.id),
    );
  }

  // ==================== 技能组操作 ====================

  Future<void> _showGroupDialog({SkillGroup? group}) async {
    final isNew = group == null;
    final nameController = TextEditingController(text: group?.name ?? '');
    final descController = TextEditingController(
      text: group?.description ?? '',
    );
    final typesController = TextEditingController(
      text: group?.questionTypes ?? '',
    );
    String? dialogError;
    bool submitting = false;
    final formKey = GlobalKey<FormState>();
    final saved = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: Text(isNew ? '新建技能组' : '编辑技能组'),
          content: Form(
            key: formKey,
            child: SizedBox(
              width: 400,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  TextFormField(
                    controller: nameController,
                    decoration: const InputDecoration(
                      labelText: '组名（1–30 字，唯一）',
                    ),
                    validator: (v) =>
                        (v == null || v.trim().isEmpty) ? '请输入组名' : null,
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: descController,
                    decoration: const InputDecoration(labelText: '描述（可选）'),
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: typesController,
                    decoration: const InputDecoration(
                      labelText: '负责的问题类型（可选，如：退款、退货、物流）',
                    ),
                  ),
                  if (dialogError != null) ...[
                    const SizedBox(height: 12),
                    Text(
                      dialogError!,
                      style: const TextStyle(
                        fontSize: 13,
                        color: AppColors.danger,
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
          actions: [
            TextButton(
              onPressed: submitting
                  ? null
                  : () => Navigator.of(dialogContext).pop(false),
              child: const Text('取消'),
            ),
            ElevatedButton(
              onPressed: submitting
                  ? null
                  : () async {
                      if (!(formKey.currentState?.validate() ?? false)) {
                        return;
                      }
                      setDialogState(() => submitting = true);
                      try {
                        if (isNew) {
                          await widget.auth.api.createSkillGroup(
                            name: nameController.text.trim(),
                            description: descController.text.trim().isEmpty
                                ? null
                                : descController.text.trim(),
                            questionTypes: typesController.text.trim().isEmpty
                                ? null
                                : typesController.text.trim(),
                          );
                        } else {
                          await widget.auth.api.updateSkillGroup(
                            id: group.id,
                            name: nameController.text.trim(),
                            description: descController.text.trim().isEmpty
                                ? null
                                : descController.text.trim(),
                            questionTypes: typesController.text.trim().isEmpty
                                ? null
                                : typesController.text.trim(),
                          );
                        }
                        if (dialogContext.mounted) {
                          Navigator.of(dialogContext).pop(true);
                        }
                      } on ApiException catch (e) {
                        if (widget.auth.handleAuthError(e)) {
                          if (dialogContext.mounted) {
                            Navigator.of(dialogContext).pop(false);
                          }
                          widget.onNeedLogin();
                          return;
                        }
                        setDialogState(() {
                          dialogError = e.message;
                          submitting = false;
                        });
                      }
                    },
              child: Text(isNew ? '新建' : '保存'),
            ),
          ],
        ),
      ),
    );
    if (saved == true && mounted) {
      showSettingsSnackBar(context, isNew ? '技能组已新建' : '技能组已更新');
      await _reload();
    }
  }

  Future<void> _deleteGroup(SkillGroup group) async {
    final confirmed = await showConfirmDialog(
      context,
      title: '删除技能组',
      content: '确定删除技能组“${group.name}”吗？组内成员关系同步删除，不删除会话数据。',
      confirmLabel: '删除',
      danger: true,
    );
    if (confirmed != true) return;
    await _runMemberAction(
      '技能组已删除',
      () => widget.auth.api.deleteSkillGroup(id: group.id),
    );
  }

  Future<void> _addGroupMember(SkillGroup group) async {
    final candidates = _agentNames
        .where((n) => !group.members.contains(n))
        .toList();
    if (candidates.isEmpty) {
      showSettingsSnackBar(context, '没有可加入该组的客服（均已在组内）');
      return;
    }
    var selected = candidates.first;
    final added = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: Text('把客服划入“${group.name}”'),
          content: DropdownButtonFormField<String>(
            value: selected,
            items: candidates
                .map((n) => DropdownMenuItem(value: n, child: Text(n)))
                .toList(),
            onChanged: (v) => setDialogState(() => selected = v ?? selected),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(dialogContext).pop(false),
              child: const Text('取消'),
            ),
            ElevatedButton(
              onPressed: () async {
                try {
                  await widget.auth.api.addGroupMember(
                    groupId: group.id,
                    agentName: selected,
                  );
                  if (dialogContext.mounted) {
                    Navigator.of(dialogContext).pop(true);
                  }
                } on ApiException catch (e) {
                  if (widget.auth.handleAuthError(e)) {
                    if (dialogContext.mounted) {
                      Navigator.of(dialogContext).pop(false);
                    }
                    widget.onNeedLogin();
                    return;
                  }
                  if (dialogContext.mounted) {
                    ScaffoldMessenger.of(dialogContext).showSnackBar(
                      SnackBar(
                        content: Text(e.message),
                        backgroundColor: AppColors.danger,
                      ),
                    );
                  }
                }
              },
              child: const Text('加入'),
            ),
          ],
        ),
      ),
    );
    if (added == true && mounted) {
      showSettingsSnackBar(context, '已加入技能组');
      await _reload();
    }
  }

  Future<void> _removeGroupMember(SkillGroup group, String name) async {
    await _runMemberAction(
      '已移出技能组',
      () =>
          widget.auth.api.removeGroupMember(groupId: group.id, agentName: name),
    );
  }

  // ==================== 界面 ====================

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const Center(child: CircularProgressIndicator());
    }
    if (_loadError != null) {
      return Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(_loadError!, style: const TextStyle(color: AppColors.danger)),
            const SizedBox(height: 12),
            OutlinedButton(onPressed: _reload, child: const Text('重试')),
          ],
        ),
      );
    }
    final accounts = _accounts!;
    final seatFull =
        accounts.seatLimit > 0 && accounts.onlineSeats >= accounts.seatLimit;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SettingsSectionCard(
          title: '团队成员',
          subtitle:
              '坐席已用 ${accounts.onlineSeats}/${accounts.seatLimit}（同时在线接待人数）。',
          trailing: ElevatedButton.icon(
            onPressed: _busy ? null : () => _showMemberDialog(),
            icon: const Icon(Icons.person_add_outlined, size: 16),
            label: const Text('添加成员'),
          ),
          children: [
            if (seatFull)
              const _WarningStrip(text: '坐席已满，新成员登录将被拒绝；管理员可强制下线腾出位置。'),
            if (accounts.items.isEmpty)
              const SettingsHint('暂无成员。')
            else
              for (final m in accounts.items)
                _MemberRow(
                  member: m,
                  busy: _busy,
                  isSelf: widget.auth.currentAccount?.id == m.id,
                  onEdit: () => _showMemberDialog(member: m),
                  onResetPassword: () => _resetPassword(m),
                  onToggleEnabled: () => _toggleEnabled(m),
                  onForceOffline: () => _forceOffline(m),
                  onResetTwoFactor: () => _resetTwoFactor(m),
                  onDelete: () => _deleteMember(m),
                ),
          ],
        ),
        const SizedBox(height: 16),
        SettingsSectionCard(
          title: '技能组',
          subtitle: '会话可按技能组路由与转接；组名唯一。',
          trailing: ElevatedButton.icon(
            onPressed: _busy ? null : () => _showGroupDialog(),
            icon: const Icon(Icons.add, size: 16),
            label: const Text('新建技能组'),
          ),
          children: [
            if (_groupsError != null)
              SettingsHint('技能组暂不可用：$_groupsError（当前服务端可能不支持此功能）')
            else if (_groups.isEmpty)
              const SettingsHint('暂无技能组。')
            else
              for (final g in _groups)
                _SkillGroupCard(
                  group: g,
                  busy: _busy,
                  onEdit: () => _showGroupDialog(group: g),
                  onDelete: () => _deleteGroup(g),
                  onAddMember: () => _addGroupMember(g),
                  onRemoveMember: (name) => _removeGroupMember(g, name),
                ),
          ],
        ),
        const SizedBox(height: 16),
        SettingsSectionCard(
          title: '成员操作记录',
          subtitle: '最新在前，最多 100 条。',
          children: [
            if (_events.isEmpty)
              const SettingsHint('暂无操作记录。')
            else
              for (final e in _events.take(20))
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Expanded(
                        child: Text(
                          '${e.actor} ${e.action} ${e.target}'
                          '${e.detail.isNotEmpty ? '：${e.detail}' : ''}',
                          style: const TextStyle(
                            fontSize: 13,
                            color: AppColors.textSecondary,
                          ),
                        ),
                      ),
                      Text(
                        formatDateTime(e.createdAt),
                        style: const TextStyle(
                          fontSize: 12,
                          color: AppColors.textHint,
                        ),
                      ),
                    ],
                  ),
                ),
            if (_events.length > 20)
              SettingsHint('另有 ${_events.length - 20} 条记录未展开。'),
          ],
        ),
      ],
    );
  }
}

class _WarningStrip extends StatelessWidget {
  const _WarningStrip({required this.text});

  final String text;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      margin: const EdgeInsets.only(bottom: 12),
      decoration: BoxDecoration(
        color: AppColors.warningBg,
        borderRadius: BorderRadius.circular(8),
      ),
      child: Text(
        text,
        style: const TextStyle(fontSize: 13, color: AppColors.warningText),
      ),
    );
  }
}

class _MemberRow extends StatelessWidget {
  const _MemberRow({
    required this.member,
    required this.busy,
    required this.isSelf,
    required this.onEdit,
    required this.onResetPassword,
    required this.onToggleEnabled,
    required this.onForceOffline,
    required this.onResetTwoFactor,
    required this.onDelete,
  });

  final AccountMember member;
  final bool busy;
  final bool isSelf;
  final VoidCallback onEdit;
  final VoidCallback onResetPassword;
  final VoidCallback onToggleEnabled;
  final VoidCallback onForceOffline;
  final VoidCallback onResetTwoFactor;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) {
    final presenceLabel = switch (member.presence) {
      'online' => '在线',
      'busy' => '忙碌',
      'offline' => '离线',
      _ => '未登录',
    };
    final presenceKind = switch (member.presence) {
      'online' => StatusKind.success,
      'busy' => StatusKind.pending,
      'offline' => StatusKind.failed,
      _ => StatusKind.draft,
    };
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 8),
      decoration: const BoxDecoration(
        border: Border(bottom: BorderSide(color: AppColors.border)),
      ),
      child: Row(
        children: [
          CircleAvatar(
            radius: 18,
            backgroundColor: AppColors.primaryLightBg,
            child: Text(
              member.name.isNotEmpty ? member.name[0] : '?',
              style: const TextStyle(color: AppColors.primary),
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Text(
                      member.name,
                      style: const TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                    const SizedBox(width: 8),
                    StatusChip(
                      kind: member.role == 'admin'
                          ? StatusKind.inProgress
                          : StatusKind.draft,
                      label: member.role == 'admin' ? '管理员' : '普通客服',
                    ),
                    if (isSelf) ...[
                      const SizedBox(width: 8),
                      const StatusChip(kind: StatusKind.success, label: '本人'),
                    ],
                    if (member.locked) ...[
                      const SizedBox(width: 8),
                      const StatusChip(kind: StatusKind.failed, label: '已锁定'),
                    ],
                    if (!member.enabled) ...[
                      const SizedBox(width: 8),
                      const StatusChip(kind: StatusKind.failed, label: '已停用'),
                    ],
                  ],
                ),
                const SizedBox(height: 2),
                Text(
                  '${member.username}'
                  '${member.phone.isNotEmpty ? ' · ${member.phone}' : ''}'
                  '${member.email.isNotEmpty ? ' · ${member.email}' : ''}',
                  style: const TextStyle(
                    fontSize: 12,
                    color: AppColors.textHint,
                  ),
                ),
              ],
            ),
          ),
          StatusChip(kind: presenceKind, label: presenceLabel),
          const SizedBox(width: 8),
          PopupMenuButton<String>(
            enabled: !busy,
            icon: const Icon(Icons.more_vert, size: 20),
            onSelected: (value) {
              switch (value) {
                case 'edit':
                  onEdit();
                case 'reset':
                  onResetPassword();
                case 'toggle':
                  onToggleEnabled();
                case 'offline':
                  onForceOffline();
                case 'reset2fa':
                  onResetTwoFactor();
                case 'delete':
                  onDelete();
              }
            },
            itemBuilder: (context) => [
              const PopupMenuItem(value: 'edit', child: Text('编辑')),
              const PopupMenuItem(value: 'reset', child: Text('重置密码')),
              PopupMenuItem(
                value: 'toggle',
                child: Text(member.enabled ? '停用' : '启用'),
              ),
              const PopupMenuItem(value: 'offline', child: Text('强制下线')),
              const PopupMenuItem(value: 'reset2fa', child: Text('重置双重认证')),
              const PopupMenuItem(value: 'delete', child: Text('移除')),
            ],
          ),
        ],
      ),
    );
  }
}

class _SkillGroupCard extends StatelessWidget {
  const _SkillGroupCard({
    required this.group,
    required this.busy,
    required this.onEdit,
    required this.onDelete,
    required this.onAddMember,
    required this.onRemoveMember,
  });

  final SkillGroup group;
  final bool busy;
  final VoidCallback onEdit;
  final VoidCallback onDelete;
  final VoidCallback onAddMember;
  final ValueChanged<String> onRemoveMember;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 8),
      decoration: const BoxDecoration(
        border: Border(bottom: BorderSide(color: AppColors.border)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  group.name,
                  style: const TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w500,
                  ),
                ),
              ),
              TextButton(
                onPressed: busy ? null : onEdit,
                child: const Text('编辑'),
              ),
              TextButton(
                onPressed: busy ? null : onDelete,
                child: const Text(
                  '删除',
                  style: TextStyle(color: AppColors.danger),
                ),
              ),
            ],
          ),
          if (group.description.isNotEmpty)
            Text(
              group.description,
              style: const TextStyle(
                fontSize: 13,
                color: AppColors.textSecondary,
              ),
            ),
          if (group.questionTypes.isNotEmpty)
            Text(
              '负责：${group.questionTypes}',
              style: const TextStyle(fontSize: 12, color: AppColors.textHint),
            ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final name in group.members)
                Chip(
                  label: Text(name),
                  deleteIcon: const Icon(Icons.close, size: 16),
                  onDeleted: busy ? null : () => onRemoveMember(name),
                ),
              ActionChip(
                avatar: const Icon(Icons.add, size: 16),
                label: const Text('添加客服'),
                onPressed: busy ? null : onAddMember,
              ),
            ],
          ),
        ],
      ),
    );
  }
}
