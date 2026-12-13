/// 服务端更新流程：后台静默下载 + 右下角 toast + 立即重启。
///
/// 行为对照 RESEARCH.md §八建议 4（只借鉴“后台下好再提示、不打断对话”
/// 的思路，不抄任何一家的文案、图片或实现细节）：
/// - 检查到服务端有新版时**不弹强制弹窗**，只出一个右下角 toast
/// （标题 + 更新内容 + “立即更新并重启服务”/“稍后提醒”）；
/// - 点“立即更新”后在后台调 applyUpdate（不阻塞工作台、不打断对话）；
/// - 有进行中对话时服务端只下载不安装（ok:false），流程记为“已下载、
/// 待安装”，toast 变成“完成安装并重启服务”；对话结束后再点才真正
/// 安装——**不强制、不打断**；
/// - 正忙可点“稍后提醒”关掉 toast（强制更新 1 小时后再次提醒，
/// 普通更新 24 小时后再次提醒；强制更新没有“忽略本次”）；
/// - “退出重开即完成”的含义：已下载的更新包会被记住（见
/// [NativeSettings.pendingServerUpdateVersion]），下次启动时流程
/// 恢复为“已下载、待安装”并再次弹出 toast；**真正完成安装的仍是
/// 服务端 applyUpdate 那次调用（替换文件 + 重启部署服务），
/// 绝不是“重启桌面客户端就自动完成”——文案里绝不这么写**；
/// - 更新失败时 toast 给“下载安装包”退路：打开 checkUpdate 返回的
/// downloadUrl，让管理员手动下载后覆盖安装。
///
/// **G6 铁律（API.md §5.4 / §6 缺口 G6）：`checkUpdate` / `applyUpdate`
/// 只针对服务端部署包（product=server），不是 Flutter 桌面客户端本身；
/// 桌面客户端自我更新没有服务端接口，本期不做。本文件所有文案都必须
/// 明确写“服务端版本”，绝不伪造“客户端有新版 / 客户端更新成功”。**
///
/// 本文件只负责流程与文案（状态机 + toast 数据 + 持久化）；
/// toast 的渲染（右下角弹出、按钮接线）由 UI 同事按 [UpdateToastData]
/// 接，见 [NativeService.updateFlow] 与 README。
library;

import 'package:flutter/foundation.dart';
import 'package:url_launcher/url_launcher.dart';

import 'native_settings.dart';
import 'update_service.dart';

/// 更新流程状态。
enum UpdateFlowState {
/// 空闲（未检查 / 已是最新 / 未配置 / 已关掉提示）。
idle,

/// 正在检查服务端版本。
checking,

/// 有服务端新版，待用户点“立即更新”。
available,

/// 后台下载+校验中（applyUpdate 调用进行中）。
downloading,

/// 已下载并校验通过，待安装（有进行中对话时服务端只下载不安装）。
downloaded,

/// 正在安装（再次调 applyUpdate，替换文件 + 重启部署服务）。
installing,

/// 已安装完成。
installed,

/// 更新失败（见 [ServerUpdateFlow.failureMessage]，有下载退路时
/// toast 带“下载安装包”按钮）。
failed,
}

/// toast 主按钮的动作（UI 按此接线，不要按文案猜）。
enum UpdateToastAction {
/// 点“立即更新并重启服务”→ 调 applyUpdate（后台下载+安装）。
startUpdate,

/// 点“完成安装并重启服务”→ 再次调 applyUpdate 完成安装。
finishInstall,

/// 点“下载安装包”→ 打开 downloadUrl（手动覆盖安装的退路）。
openDownload,

/// 无主按钮（仅展示，如“正在下载…”或“已完成”）。
none,
}

/// 右下角 toast 的数据（纯数据，UI 按此渲染）。
class UpdateToastData {
const UpdateToastData({
required this.title,
required this.body,
required this.primaryLabel,
required this.primaryAction,
required this.showSnooze,
required this.isForced,
});

/// 标题。
final String title;

/// 正文（含更新内容、强制标记与 G6 说明）。
final String body;

/// 主按钮文案（空串 = 无主按钮）。
final String primaryLabel;

/// 主按钮动作。
final UpdateToastAction primaryAction;

/// 是否显示“稍后提醒”（关掉提示，稍后再提醒；强制更新也有，
/// 但没有“忽略本次”——忽略版本与稍后提醒是两回事）。
final bool showSnooze;

/// 是否强制更新。
final bool isForced;
}

/// 按流程状态生成 toast 数据（纯函数，便于单元测试与 UI 复用）。
///
/// [now] 与 [snoozedUntil] 用于判断“稍后提醒”期内不弹 toast：
/// 在提醒间隔内返回 null（不打扰正在忙的客服）。
UpdateToastData? buildUpdateToast({
required UpdateFlowState state,
required ServerUpdateCheck? check,
required DateTime? snoozedUntil,
required DateTime now,
}) {
if (snoozedUntil!= null && now.isBefore(snoozedUntil)) return null;
const g6Note =
'本次更新的是服务端部署包，不是桌面客户端本身；'
'桌面客户端暂不支持自我更新。';
final notes = (check?.notes?? const <String>[]);
final notesText = notes.isEmpty
? ''
: '更新内容：\n${notes.map((n) => '• $n').join('\n')}\n\n';

switch (state) {
case UpdateFlowState.available:
final forced = check?.forced?? false;
return UpdateToastData(
title: forced
? '发现服务端新版本 ${check?.latestVersion?? ''}'
: '发现服务端新版本 ${check?.latestVersion?? ''}',
body:
'服务端当前版本：${check?.currentVersion?? '未知'}\n'
'服务端最新版本：${check?.latestVersion?? '未知'}\n\n'
'$notesText'
'${forced? '强制更新没有“忽略本次”选项；忙可点“稍后提醒”，1 小时后会再次提醒。\n\n': '后台下载安装，不打断正在进行的对话；正忙可点“稍后提醒”。\n\n'}'
'$g6Note',
primaryLabel: '立即更新并重启服务',
primaryAction: UpdateToastAction.startUpdate,
showSnooze: true,
isForced: forced,
);
case UpdateFlowState.downloading:
return const UpdateToastData(
title: '正在下载服务端更新包…',
body: '后台下载与校验中，不打断正在进行的对话。',
primaryLabel: '',
primaryAction: UpdateToastAction.none,
showSnooze: false,
isForced: false,
);
case UpdateFlowState.downloaded:
return UpdateToastData(
title: '服务端更新包已下载',
body:
'服务端新版本 ${check?.latestVersion?? ''} 已下载并校验通过。\n'
'点“完成安装”将替换服务端文件并重启部署服务后生效。\n\n'
'$g6Note',
primaryLabel: '完成安装并重启服务',
primaryAction: UpdateToastAction.finishInstall,
showSnooze: true,
isForced: check?.forced?? false,
);
case UpdateFlowState.installing:
return const UpdateToastData(
title: '正在安装服务端更新…',
body: '正在替换服务端文件并重启部署服务，请稍候。',
primaryLabel: '',
primaryAction: UpdateToastAction.none,
showSnooze: false,
isForced: false,
);
case UpdateFlowState.installed:
return UpdateToastData(
title: '服务端更新完成',
body:
'服务端已更新到 ${check?.latestVersion?? '新版本'}。'
'桌面客户端本身不受影响，无需重装。',
primaryLabel: '',
primaryAction: UpdateToastAction.none,
showSnooze: false,
isForced: false,
);
case UpdateFlowState.failed:
return UpdateToastData(
title: '服务端更新失败',
body:
'更新失败，可点“下载安装包”手动下载后覆盖安装，'
'或稍后重试。\n\n$g6Note',
primaryLabel: '下载安装包',
primaryAction: UpdateToastAction.openDownload,
showSnooze: true,
isForced: false,
);
case UpdateFlowState.idle:
case UpdateFlowState.checking:
return null;
}
}

/// 服务端更新流程（状态机）。
class ServerUpdateFlow {
ServerUpdateFlow(
this._updates, {
required this.isAdmin,
NativeSettings? settings,
Future<bool> Function(Uri url)? openUrl,
DateTime Function()? now,
}): _settings = settings,
_openUrl = openUrl?? _defaultOpenUrl,
_now = now?? DateTime.now;

final DesktopUpdateService _updates;
final NativeSettings? _settings;
final Future<bool> Function(Uri url) _openUrl;
final DateTime Function() _now;

/// 当前登录账号是否为管理员（登录/登出后由调用方更新；
/// 非管理员看不到“立即更新”按钮，也调不了 applyUpdate）。
bool isAdmin;

UpdateFlowState _state = UpdateFlowState.idle;
ServerUpdateCheck? _lastCheck;
String _failureMessage = '';
DateTime? _snoozedUntil;

UpdateFlowState get state => _state;
ServerUpdateCheck? get lastCheck => _lastCheck;
String get failureMessage => _failureMessage;
DateTime? get snoozedUntil => _snoozedUntil;

/// checkUpdate 返回的安装包下载地址（失败退路用；未提供时为空串）。
String get fallbackDownloadUrl => _lastCheck?.downloadUrl?? '';

/// 当前应显示的 toast（null = 不弹，含“稍后提醒”期内）。
UpdateToastData? get currentToast => buildUpdateToast(
state: _state,
check: _lastCheck,
snoozedUntil: _snoozedUntil,
now: _now(),
);

/// 检查服务端更新（任何登录角色都可调）。
///
/// 有新版 → [UpdateFlowState.available]（出 toast）；
/// 已是最新 / 未配置 / 检查失败 → 回到 idle（不弹 toast，
/// 调用方用 [lastCheck] 在设置页展示完整结果）。
Future<void> check() async {
_state = UpdateFlowState.checking;
try {
final result = await _updates.checkServerUpdate(isAdmin: isAdmin);
_lastCheck = result;
_state = result.hasUpdate
? UpdateFlowState.available
: UpdateFlowState.idle;
} catch (e) {
_lastCheck = null;
_failureMessage = e.toString();
_state = UpdateFlowState.failed;
}
}

/// 开始更新：后台调 applyUpdate（不阻塞工作台）。
///
/// - 成功（ok:true）→ installed；
/// - 有进行中对话时服务端只下载不安装（ok:false 且文案提到下载/
/// 对话）→ downloaded（记为待安装，持久化版本号）；
/// - 其他 ok:false / 抛错 → failed（toast 带“下载安装包”退路）。
/// 非管理员直接失败，不调服务端接口。
Future<void> startUpdate({required bool hasActiveConversations}) async {
if (!isAdmin) {
_failureMessage = '只有管理员可以执行服务端更新。';
_state = UpdateFlowState.failed;
return;
}
_state = UpdateFlowState.downloading;
try {
final result = await _updates.applyServerUpdate(isAdmin: true);
_applyResult(result, hasActiveConversations: hasActiveConversations);
} catch (e) {
_failureMessage = e.toString();
_state = UpdateFlowState.failed;
}
}

/// 完成安装：对话结束后再调一次 applyUpdate（替换文件 + 重启服务）。
///
/// 若仍有进行中对话、服务端再次只下载不安装，状态保持 downloaded
/// （不误判为失败），toast 继续提示“完成安装”。
Future<void> finishInstall({required bool hasActiveConversations}) async {
if (!isAdmin) {
_failureMessage = '只有管理员可以执行服务端更新。';
_state = UpdateFlowState.failed;
return;
}
_state = UpdateFlowState.installing;
try {
final result = await _updates.applyServerUpdate(isAdmin: true);
_applyResult(result, hasActiveConversations: hasActiveConversations);
} catch (e) {
_failureMessage = e.toString();
_state = UpdateFlowState.failed;
}
}

void _applyResult(
ServerUpdateApplyResult result, {
required bool hasActiveConversations,
}) {
if (result.ok) {
_clearPending();
_state = UpdateFlowState.installed;
return;
}
final message = result.message;
final downloadOnly =
hasActiveConversations &&
(message.contains('下载') || message.contains('对话'));
if (downloadOnly) {
// 服务端已下载校验通过、只等对话结束再安装：记为待安装。
_state = UpdateFlowState.downloaded;
_savePending();
} else {
_failureMessage = message;
_state = UpdateFlowState.failed;
}
}

/// “稍后提醒”：关掉 toast，强制更新 1 小时后、普通更新 24 小时后
/// 再次提醒。注意：这不是“忽略本次”——强制更新没有忽略选项，
/// 到时 toast 会再次出现。
void dismiss() {
final forced = _lastCheck?.forced?? false;
_snoozedUntil = _now().add(
forced? const Duration(hours: 1): const Duration(hours: 24),
);
_state = UpdateFlowState.idle;
}

/// 是否已过“稍后提醒”的间隔（供定时检查复用）。
bool shouldRemind() {
final until = _snoozedUntil;
return until == null ||!_now().isBefore(until);
}

/// 打开安装包下载地址（更新失败时的“下载安装包覆盖安装”退路）。
/// 无地址或打开失败时返回 false（调用方展示地址文本供手动复制）。
Future<bool> openDownloadFallback() async {
final url = fallbackDownloadUrl;
if (url.isEmpty) return false;
final uri = Uri.tryParse(url);
if (uri == null) return false;
try {
return await _openUrl(uri);
} catch (e) {
debugPrint('[update] 打开下载地址失败：$e');
return false;
}
}

/// 恢复上次未完成的“已下载、待安装”（启动时调一次）。
/// 有待安装版本时状态回到 downloaded，toast 再次出现。
Future<void> restorePending() async {
final version = _settings?.pendingServerUpdateVersion;
if (version == null || version.isEmpty) return;
_lastCheck = ServerUpdateCheck(
status: 'update_available',
currentVersion: '',
latestVersion: version,
notes: const [],
message: '服务端更新包已下载并校验通过。',
forced: false,
isAdmin: isAdmin,
downloadUrl: '',
);
_state = UpdateFlowState.downloaded;
}

Future<void> _savePending() async {
final version = _lastCheck?.latestVersion;
if (version == null || version.isEmpty) return;
await _settings?.setPendingServerUpdateVersion(version);
}

Future<void> _clearPending() async {
await _settings?.clearPendingServerUpdateVersion();
}

static Future<bool> _defaultOpenUrl(Uri url) {
return launchUrl(url, mode: LaunchMode.externalApplication);
}
}
