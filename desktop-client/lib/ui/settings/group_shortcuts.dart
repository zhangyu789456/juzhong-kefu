/// 设置分组：快捷键与发送（全部角色可见，本机偏好）。
///
/// - 全局快捷键：自定义唤出窗口的快捷键（默认 Ctrl+Alt+J），可修改
///   与禁用；只存本机设置，注册生效由托盘模块负责。
/// - 发送方式：Enter 发送 / Ctrl+Enter 发送，存本机配置供聊天
///   输入框读取。
/// 两项都不走服务端 settings，只存 SharedPreferences。
library;

import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../native/hotkey_service.dart';
import '../../theme/app_theme.dart';
import 'local_preferences.dart';
import 'settings_widgets.dart';

class ShortcutsSettingsPanel extends StatefulWidget {
  const ShortcutsSettingsPanel({
    super.key,
    this.onHotkeyChanged,
    this.onHotkeyDisabled,
    this.readAutostartEnabled,
    this.onAutostartChanged,
    this.hotkeyAvailable = true,
  });

  /// 快捷键改动后调用（接 NativeService.updateHotkey，立即注册生效）。
  final Future<void> Function(HotkeyConfig config)? onHotkeyChanged;

  /// 快捷键开关关闭时调用（接 NativeService.unregisterHotkey）。
  final Future<void> Function()? onHotkeyDisabled;

  /// 读当前开机自启状态（接 NativeService.isAutostartEnabled）。
  final Future<bool> Function()? readAutostartEnabled;

  /// 开机自启开关改动时调用（接 NativeService 的
  /// enable/disableAutostart）。
  final Future<void> Function(bool enabled)? onAutostartChanged;

  /// 全局快捷键当前是否真实可用（Wayland/按键冲突时为 false）。
  final bool hotkeyAvailable;

  @override
  State<ShortcutsSettingsPanel> createState() => _ShortcutsSettingsPanelState();
}

class _ShortcutsSettingsPanelState extends State<ShortcutsSettingsPanel> {
  bool _hotkeyEnabled = true;
  String _hotkey = LocalPreferences.defaultHotkey;
  SendMode _sendMode = SendMode.enter;
  bool _capturing = false;
  String? _captureError;
  bool _loaded = false;

  /// 开机自启（Linux 写 ~/.config/autostart/juzhong-kefu.desktop）。
  bool _autostartEnabled = false;

  late final FocusNode _captureFocusNode;

  @override
  void initState() {
    super.initState();
    _captureFocusNode = FocusNode();
    _load();
  }

  @override
  void dispose() {
    _captureFocusNode.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final enabled = await LocalPreferences.readHotkeyEnabled();
    final hotkey = await LocalPreferences.readHotkey();
    final sendMode = await LocalPreferences.readSendMode();
    var autostart = false;
    try {
      autostart = await widget.readAutostartEnabled?.call() ?? false;
    } catch (_) {
      autostart = false;
    }
    if (!mounted) return;
    setState(() {
      _hotkeyEnabled = enabled;
      _hotkey = hotkey;
      _sendMode = sendMode;
      _autostartEnabled = autostart;
      _loaded = true;
    });
  }

  Future<void> _setHotkeyEnabled(bool value) async {
    await LocalPreferences.saveHotkeyEnabled(value);
    if (!mounted) return;
    setState(() => _hotkeyEnabled = value);
    if (value) {
      final config = HotkeyConfig.tryParse(_hotkey);
      if (config != null) await widget.onHotkeyChanged?.call(config);
    } else {
      await widget.onHotkeyDisabled?.call();
    }
    if (mounted) {
      showSettingsSnackBar(
        context,
        value ? '全局快捷键已启用' : '全局快捷键已禁用',
      );
    }
  }

  Future<void> _resetHotkey() async {
    await LocalPreferences.saveHotkey(LocalPreferences.defaultHotkey);
    if (!mounted) return;
    setState(() => _hotkey = LocalPreferences.defaultHotkey);
    final config = HotkeyConfig.tryParse(LocalPreferences.defaultHotkey);
    if (config != null) await widget.onHotkeyChanged?.call(config);
    if (mounted) showSettingsSnackBar(context, '快捷键已恢复默认');
  }

  /// 开机自启开关（Linux 才真实生效；回调未接入时开关不可用）。
  Future<void> _setAutostart(bool value) async {
    final apply = widget.onAutostartChanged;
    if (apply == null) return;
    await apply(value);
    if (!mounted) return;
    setState(() => _autostartEnabled = value);
    showSettingsSnackBar(
      context,
      value ? '开机自启已开启' : '开机自启已关闭',
    );
  }

  Future<void> _setSendMode(SendMode mode) async {
    await LocalPreferences.saveSendMode(mode);
    if (!mounted) return;
    setState(() => _sendMode = mode);
    showSettingsSnackBar(context, '发送方式已保存到本机');
  }

  /// 录入快捷键：修饰键 + 主键。纯修饰键继续等主键；无修饰键拒绝。
  KeyEventResult _onCaptureKey(FocusNode node, KeyEvent event) {
    if (!_capturing) return KeyEventResult.ignored;
    if (event is! KeyDownEvent) return KeyEventResult.handled;
    final key = event.logicalKey;
    // Esc 取消录入。
    if (key == LogicalKeyboardKey.escape) {
      setState(() {
        _capturing = false;
        _captureError = null;
      });
      return KeyEventResult.handled;
    }
    if (_isModifierKey(key)) return KeyEventResult.handled;
    final keyboard = HardwareKeyboard.instance;
    final modifiers = <String>[
      if (keyboard.isControlPressed) 'ctrl',
      if (keyboard.isAltPressed) 'alt',
      if (keyboard.isShiftPressed) 'shift',
      if (keyboard.isMetaPressed) 'meta',
    ];
    final main = _mainKeyLabel(key);
    if (modifiers.isEmpty) {
      setState(() {
        _captureError = '请至少按住一个修饰键（Ctrl / Alt / Shift）再按主键';
      });
      return KeyEventResult.handled;
    }
    if (main == null) {
      setState(() {
        _captureError = '该按键不能作为快捷键主键，请换字母、数字或 F1–F12';
      });
      return KeyEventResult.handled;
    }
    final combo = [...modifiers, main].join('+');
    if (!LocalPreferences.isValidHotkey(combo)) {
      setState(() {
        _captureError = '快捷键无效：须为“修饰键 + 主键”，如 Ctrl+Alt+J';
      });
      return KeyEventResult.handled;
    }
    unawaited(LocalPreferences.saveHotkey(combo));
    setState(() {
      _hotkey = combo;
      _capturing = false;
      _captureError = null;
    });
    final config = HotkeyConfig.tryParse(combo);
    final applyHotkey = widget.onHotkeyChanged;
    if (config != null && applyHotkey != null) {
      unawaited(applyHotkey(config));
    }
    showSettingsSnackBar(
      context,
      '全局快捷键已保存：${LocalPreferences.displayHotkey(combo)}',
    );
    return KeyEventResult.handled;
  }

  bool _isModifierKey(LogicalKeyboardKey key) {
    return key == LogicalKeyboardKey.controlLeft ||
        key == LogicalKeyboardKey.controlRight ||
        key == LogicalKeyboardKey.altLeft ||
        key == LogicalKeyboardKey.altRight ||
        key == LogicalKeyboardKey.shiftLeft ||
        key == LogicalKeyboardKey.shiftRight ||
        key == LogicalKeyboardKey.metaLeft ||
        key == LogicalKeyboardKey.metaRight;
  }

  /// 主键标签：单字符取小写；F1–F12、方向键、空格可用；
  /// 回车/Tab/Esc/退格等不接受。
  String? _mainKeyLabel(LogicalKeyboardKey key) {
    if (key == LogicalKeyboardKey.enter ||
        key == LogicalKeyboardKey.numpadEnter ||
        key == LogicalKeyboardKey.tab ||
        key == LogicalKeyboardKey.escape ||
        key == LogicalKeyboardKey.backspace ||
        key == LogicalKeyboardKey.delete) {
      return null;
    }
    if (key == LogicalKeyboardKey.space) return 'space';
    final label = key.keyLabel;
    if (label.isEmpty) return null;
    if (label.length == 1) return label.toLowerCase();
    final lower = label.toLowerCase();
    if (RegExp(r'^f([1-9]|1[0-2])$').hasMatch(lower)) return lower;
    const allowed = {
      'arrow up',
      'arrow down',
      'arrow left',
      'arrow right',
      'home',
      'end',
      'page up',
      'page down',
      'insert',
    };
    if (allowed.contains(lower)) {
      return lower.replaceAll('arrow ', '').replaceAll(' ', '');
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    if (!_loaded) {
      return const Center(child: CircularProgressIndicator());
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SettingsSectionCard(
          title: '全局快捷键',
          subtitle: '按快捷键把客服窗口唤到最前面。只保存在本机，由托盘模块注册生效；修改后如未生效，请重启客户端。',
          children: [
            SettingsSwitchRow(
              label: '启用全局快捷键',
              value: _hotkeyEnabled,
              onChanged: _setHotkeyEnabled,
            ),
            const SizedBox(height: 12),
            Focus(
              focusNode: _captureFocusNode,
              onKeyEvent: _onCaptureKey,
              child: Row(
                children: [
                  Expanded(
                    child: Container(
                      height: 48,
                      alignment: Alignment.centerLeft,
                      padding: const EdgeInsets.symmetric(horizontal: 12),
                      decoration: BoxDecoration(
                        border: Border.all(
                          color: _capturing
                              ? Theme.of(context).colorScheme.primary
                              : Theme.of(context).dividerColor,
                        ),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Text(
                        _capturing
                            ? '正在录入：请按下快捷键…（Esc 取消）'
                            : LocalPreferences.displayHotkey(_hotkey),
                        style: TextStyle(
                          fontSize: 14,
                          color: _capturing
                              ? Theme.of(context).colorScheme.primary
                              : Theme.of(context).textTheme.bodyMedium?.color,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  SizedBox(
                    height: 48,
                    child: OutlinedButton(
                      onPressed: !_hotkeyEnabled
                          ? null
                          : () {
                              setState(() {
                                _capturing = !_capturing;
                                _captureError = null;
                              });
                              if (_capturing) {
                                _captureFocusNode.requestFocus();
                              }
                            },
                      child: Text(_capturing ? '取消录入' : '修改快捷键'),
                    ),
                  ),
                  const SizedBox(width: 8),
                  SizedBox(
                    height: 48,
                    child: TextButton(
                      onPressed: _resetHotkey,
                      child: const Text('恢复默认'),
                    ),
                  ),
                ],
              ),
            ),
            if (_captureError != null) ...[
              const SizedBox(height: 8),
              Text(
                _captureError!,
                style: const TextStyle(fontSize: 13, color: AppColors.danger),
              ),
            ],
            const SizedBox(height: 8),
            const SettingsHint('默认 Ctrl+Alt+J；须含至少一个修饰键（Ctrl/Alt/Shift）+ 一个主键。'),
            if (!widget.hotkeyAvailable) ...[
              const SizedBox(height: 8),
              const SettingsHint(
                '当前桌面不支持全局快捷键（原生 Wayland 会话或按键被占用），'
                '修改后可能不生效；请确认后重试。',
              ),
            ],
          ],
        ),
        const SizedBox(height: 16),
        SettingsSectionCard(
          title: '开机自启',
          subtitle: '登录后开机自动启动聚众客服（仅 Linux 真实生效，写 '
              '~/.config/autostart/juzhong-kefu.desktop）。',
          children: [
            SettingsSwitchRow(
              label: '开机自动启动',
              value: _autostartEnabled,
              onChanged: widget.onAutostartChanged == null
                  ? null
                  : _setAutostart,
            ),
            if (widget.onAutostartChanged == null) ...[
              const SizedBox(height: 8),
              const SettingsHint('开机自启开关未接入原生服务（请从工作台打开设置页）。'),
            ],
          ],
        ),
        const SizedBox(height: 16),
        SettingsSectionCard(
          title: '发送方式',
          subtitle: '聊天输入框的发送键，保存在本机，切换后新输入框即生效。',
          children: [
            SegmentedButton<SendMode>(
              segments: const [
                ButtonSegment(
                  value: SendMode.enter,
                  label: Text('Enter 发送'),
                ),
                ButtonSegment(
                  value: SendMode.ctrlEnter,
                  label: Text('Ctrl+Enter 发送'),
                ),
              ],
              selected: {_sendMode},
              onSelectionChanged: (selected) => _setSendMode(selected.single),
            ),
            const SizedBox(height: 8),
            SettingsHint(
              _sendMode == SendMode.enter
                  ? 'Enter 发送消息，Ctrl+Enter 换行。'
                  : 'Ctrl+Enter 发送消息，Enter 换行。',
            ),
          ],
        ),
      ],
    );
  }
}
