/// 开机自启（Linux）。
///
/// 实现：写/删 `~/.config/autostart/juzhong-kefu.desktop`
/// （freedesktop Desktop Entry 规范，GNOME/KDE 均认）。
///
/// - 默认关（不写文件即不自启）；
/// - 设置页里的开关入口由登录与设置同事留，本文件只提供
///   [AutostartService] 的 enable/disable/isEnabled 方法；
/// - Exec 指向当前运行的可执行文件（`Platform.resolvedExecutable`，
///   即打包后 bundle 里的 `juzhong_kefu`）；用户把程序挪位置后需
///   重新开关一次才会更新路径；
/// - 只在 Linux 上真实生效；其他平台 [isEnabled] 恒为 false，
///   enable/disable 为 no-op（本项目本期只做 Linux 包）。
library;

import 'dart:io';

import 'package:flutter/foundation.dart';

/// 生成 `juzhong-kefu.desktop` 的文件内容（纯函数，便于单元测试）。
String buildAutostartDesktopContent({required String executablePath}) {
  return '''
[Desktop Entry]
Type=Application
Version=1.0
Name=聚众客服
Comment=聚众客服桌面客户端（开机自启）
Exec=$executablePath
Icon=juzhong-kefu
Terminal=false
Categories=Network;Chat;
X-GNOME-Autostart-enabled=true
''';
}

/// 开机自启操作接口。
abstract class AutostartService {
  /// 开启开机自启（写 autostart desktop 文件）。
  Future<void> enable();

  /// 关闭开机自启（删 autostart desktop 文件）。
  Future<void> disable();

  /// 当前是否已开启。
  Future<bool> isEnabled();
}

/// Linux 真实实现。
class LinuxAutostartService implements AutostartService {
  /// [autostartDirOverride] 仅供测试注入（如临时目录）；不传时用
  /// `~/.config/autostart`。
  /// [executablePathOverride] 仅供测试注入；不传时用
  /// `Platform.resolvedExecutable`。
  LinuxAutostartService({
    Directory? autostartDirOverride,
    String? executablePathOverride,
  }) : _autostartDirOverride = autostartDirOverride,
       _executablePathOverride = executablePathOverride;

  static const String desktopFileName = 'juzhong-kefu.desktop';

  final Directory? _autostartDirOverride;
  final String? _executablePathOverride;

  Future<Directory> _autostartDir() async {
    if (_autostartDirOverride != null) return _autostartDirOverride;
    // 优先用 XDG_CONFIG_HOME，否则 ~/.config（与 freedesktop 规范一致）。
    final xdg = Platform.environment['XDG_CONFIG_HOME'];
    if (xdg != null && xdg.isNotEmpty) {
      return Directory('$xdg/autostart');
    }
    final home = Platform.environment['HOME'];
    if (home != null && home.isNotEmpty) {
      return Directory('$home/.config/autostart');
    }
    // 兜底：path_provider 的应用支持目录之外的系统配置目录拿不到，
    // 用 getApplicationSupportDirectory 的父级推断没有意义，直接报错。
    throw const AutostartException('无法确定用户主目录，无法设置开机自启');
  }

  Future<File> _desktopFile() async {
    final dir = await _autostartDir();
    return File('${dir.path}/$desktopFileName');
  }

  String get _executablePath =>
      _executablePathOverride ?? Platform.resolvedExecutable;

  @override
  Future<void> enable() async {
    if (!Platform.isLinux) return;
    try {
      final file = await _desktopFile();
      await file.parent.create(recursive: true);
      await file.writeAsString(
        buildAutostartDesktopContent(executablePath: _executablePath),
      );
    } catch (e) {
      debugPrint('[autostart] 开启开机自启失败：$e');
      throw AutostartException('开启开机自启失败：$e');
    }
  }

  @override
  Future<void> disable() async {
    if (!Platform.isLinux) return;
    try {
      final file = await _desktopFile();
      if (await file.exists()) await file.delete();
    } catch (e) {
      debugPrint('[autostart] 关闭开机自启失败：$e');
      throw AutostartException('关闭开机自启失败：$e');
    }
  }

  @override
  Future<bool> isEnabled() async {
    if (!Platform.isLinux) return false;
    try {
      return await (await _desktopFile()).exists();
    } catch (_) {
      return false;
    }
  }
}

/// 开机自启失败。
class AutostartException implements Exception {
  final String message;
  const AutostartException(this.message);

  @override
  String toString() => 'AutostartException($message)';
}

/// 本文件优先用 HOME/XDG 环境变量定位 `~/.config/autostart`，不依赖
/// path_provider 的异步目录接口；如环境变量缺失，调用方可把目录传给
/// [LinuxAutostartService] 的 override 参数。
