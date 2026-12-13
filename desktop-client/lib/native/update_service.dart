/// 在线更新检查（服务端版本）。
///
/// **G6 铁律（API.md §5.4 / §6 缺口 G6）：`checkUpdate` / `applyUpdate`
/// 只针对服务端部署包（product=server），不是 Flutter 桌面客户端本身；
/// 桌面客户端自我更新没有服务端接口，本期不做。本文件所有文案都必须
/// 明确写“服务端版本”，绝不伪造“客户端有新版 / 客户端更新成功”。**
/// - 设置页“检查更新”只查服务端版本，文案见 [formatCheckResult]；
/// - [applyServerUpdate] 仅管理员；服务端“只下载不安装”时如实提示
///   “已下载校验通过，需手动重启部署服务生效”，不要假装客户端自己更新了；
/// - 强制更新（`forced=true`）醒目标记且**无“忽略本次”**按钮。
library;

import '../api/actions.dart';
import '../models/misc.dart';

/// 桌面客户端自身版本号（与 pubspec.yaml 的 `version: 0.1.0+1` 保持一致；
/// 改 pubspec 时同步改这里——Flutter 没有不引入新依赖就能在运行时读
/// 自身版本的轻量办法，package_info_plus 本期不引入）。
const String kClientVersion = '0.1.0';

/// 服务端更新检查结果（UI 直接用的展示模型）。
class ServerUpdateCheck {
  /// 状态：not_configured / up_to_date / update_available / error。
  final String status;

  /// 服务端当前版本。
  final String currentVersion;

  /// 服务端最新版本（无新版时为空）。
  final String latestVersion;

  /// 更新日志（最多 20 条）。
  final List<String> notes;

  /// 服务端返回的 message。
  final String message;

  /// 是否强制更新（为 true 时无“忽略本次”按钮）。
  final bool forced;

  /// 当前登录账号是否为管理员（决定能否点“立即更新”）。
  final bool isAdmin;

  /// 安装包下载地址（更新失败时“下载安装包覆盖安装”的退路；
  /// 服务端未提供时为空串）。
  final String downloadUrl;

  const ServerUpdateCheck({
    required this.status,
    required this.currentVersion,
    required this.latestVersion,
    required this.notes,
    required this.message,
    required this.forced,
    required this.isAdmin,
    this.downloadUrl = '',
  });

  bool get hasUpdate => status == 'update_available';
  bool get notConfigured => status == 'not_configured';
  bool get isError => status == 'error';
}

/// 生成更新检查的展示文案（纯函数，便于单元测试与 UI 复用）。
///
/// 返回 `(title, body, showUpdateButton)`：
/// - title：对话框标题；body：正文（含强制更新标记与 G6 说明）；
/// - showUpdateButton：是否显示“立即更新（服务端）”按钮
///   （仅有新版且是管理员时为 true；强制更新也一样，按钮文案不变）。
({String title, String body, bool showUpdateButton}) formatCheckResult(
  ServerUpdateCheck check,
) {
  // G6 说明：每次检查结果都必须写明查的是服务端版本，不是客户端。
  const g6Note =
      '本次检查的是服务端部署包版本，不是桌面客户端本身；'
      '桌面客户端暂不支持自我更新，如需新版客户端请从发布渠道手动下载安装包。';
  final forcedNote = check.forced
      ? '【强制更新】必须更新后才能继续使用，无“忽略本次”选项。'
      : '';
  final notes = check.notes.isEmpty
      ? ''
      : '更新内容：\n${check.notes.map((n) => '• $n').join('\n')}';
  final parts = [
    if (forcedNote.isNotEmpty) forcedNote,
    if (notes.isNotEmpty) notes,
    g6Note,
  ];
  final suffix = parts.join('\n\n');

  return switch (check.status) {
    'not_configured' => (
      title: '未配置更新服务',
      body: '更新服务器地址未配置，无法检查服务端版本。'
          '请管理员在设置页配置更新服务地址后重试。\n\n'
          '服务端当前版本：${check.currentVersion.isEmpty ? '未知' : check.currentVersion}\n'
          '桌面客户端版本：$kClientVersion\n\n$suffix',
      showUpdateButton: false,
    ),
    'up_to_date' => (
      title: '服务端已是最新版本',
      body: '服务端当前版本：${check.currentVersion}\n'
          '桌面客户端版本：$kClientVersion\n\n$suffix',
      showUpdateButton: false,
    ),
    'update_available' => (
      title: check.forced ? '发现服务端强制更新 ${check.latestVersion}' : '发现服务端新版本 ${check.latestVersion}',
      body: '服务端当前版本：${check.currentVersion}\n'
          '服务端最新版本：${check.latestVersion}\n'
          '桌面客户端版本：$kClientVersion\n\n$suffix',
      showUpdateButton: check.isAdmin,
    ),
    _ => (
      title: '检查更新失败',
      body: check.message.isEmpty
          ? '检查更新失败，请确认更新服务地址可访问后重试。'
          : check.message,
      showUpdateButton: false,
    ),
  };
}

/// 服务端更新执行结果（UI 直接用的展示模型）。
class ServerUpdateApplyResult {
  /// 服务端是否返回 ok:true。
  final bool ok;

  /// 给用户看的文案（已含“只下载不安装时需手动重启部署服务”的诚实说明）。
  final String message;

  const ServerUpdateApplyResult({required this.ok, required this.message});
}

/// 格式化 applyUpdate 结果（纯函数）。
///
/// - 服务端 ok:true：原样展示服务端 message，并追加一句诚实说明——
///   这次更新的是服务端部署包，不是桌面客户端；若服务端只下载未安装，
///   需手动重启部署服务才生效。
/// - 服务端 ok:false：原样展示服务端 message（有进行中对话时服务端会
///   明确说“等对话结束”，不要改写它）。
ServerUpdateApplyResult formatApplyResult(OkMessageResult result) {
  if (!result.ok) {
    return ServerUpdateApplyResult(ok: false, message: result.message);
  }
  const honestNote =
      '本次更新的是服务端部署包，不是桌面客户端本身。'
      '如服务端提示“只下载未安装”，需手动重启部署服务后新版才生效。';
  final message = result.message.isEmpty
      ? '服务端更新包已下载并校验通过，需手动重启部署服务后生效。'
      : '${result.message}\n\n$honestNote';
  return ServerUpdateApplyResult(ok: true, message: message);
}

/// 在线更新服务：封装 [JuzhongApi] 的 checkUpdate / applyUpdate。
class DesktopUpdateService {
  DesktopUpdateService(this._api);

  final JuzhongApi _api;

  /// 检查服务端更新（任何登录角色都可调）。
  ///
  /// [isAdmin] 由调用方按当前登录账号的 role 传入（决定能否显示
  /// “立即更新”按钮；服务端 applyUpdate 本身也会再校验管理员权限）。
  Future<ServerUpdateCheck> checkServerUpdate({
    required bool isAdmin,
  }) async {
    final result = await _api.checkUpdate();
    return ServerUpdateCheck(
      status: result.status,
      currentVersion: result.currentVersion,
      latestVersion: result.latestVersion,
      notes: result.notes,
      message: result.message,
      forced: result.forced,
      isAdmin: isAdmin,
      downloadUrl: result.downloadUrl,
    );
  }

  /// 执行服务端更新（仅管理员；非管理员直接拒绝，不调服务端接口）。
  ///
  /// [version] 不传 = 装最新版；传了须与复查到的最新版一致，否则服务端取消。
  /// 注意：本动作更新的是服务端部署包，不是桌面客户端本身；
  /// 有进行中对话时服务端只下载不安装（ok:false 并说明等对话结束）。
  Future<ServerUpdateApplyResult> applyServerUpdate({
    required bool isAdmin,
    String? version,
  }) async {
    if (!isAdmin) {
      return const ServerUpdateApplyResult(
        ok: false,
        message: '只有管理员可以执行服务端更新。',
      );
    }
    final result = await _api.applyUpdate(version: version);
    return formatApplyResult(result);
  }
}
