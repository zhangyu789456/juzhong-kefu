/// 消息气泡：左右气泡、头像、AI 标识、触发器胶囊、图片/表情、
/// 系统消息、发送状态与失败重试。
///
/// 配色按 DESIGN-SYSTEM.md：己方气泡主蓝浅底 #eff6ff，右下角 4px；
/// 对方气泡浅灰白底 #f8fafc，左下角 4px；系统消息居中灰字。
/// 头像：访客/AI 用小聚主形象（assets/images/mascot-main.png），
/// 客服用 settings.avatarUrls 的真实头像，无头像时用姓名首字。
library;

import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../models/automation_knowledge.dart';
import '../../models/message.dart';
import '../../models/workbench_advanced.dart';
import '../../state/conversation_state.dart';
import '../../theme/app_theme.dart';
import 'chat_format.dart';
import 'voice_message.dart';

/// 头像圆圈：有头像地址时加载网络图，失败回退首字；
/// [isMascot] 时用小聚主形象。
class AvatarCircle extends StatelessWidget {
  const AvatarCircle({
    super.key,
    required this.name,
    this.imageUrl,
    this.isMascot = false,
    this.size = 36,
  });

  final String name;
  final String? imageUrl;
  final bool isMascot;
  final double size;

  @override
  Widget build(BuildContext context) {
    if (isMascot) {
      return Container(
        width: size,
        height: size,
        decoration: const BoxDecoration(
          color: AppColors.primaryLightBg,
          shape: BoxShape.circle,
        ),
        padding: const EdgeInsets.all(3),
        child: Image.asset(
          'assets/images/mascot-main.png',
          fit: BoxFit.contain,
          errorBuilder: (_, _, _) => _letterFallback(),
        ),
      );
    }
    if (imageUrl != null && imageUrl!.isNotEmpty) {
      return ClipOval(
        child: Image.network(
          imageUrl!,
          width: size,
          height: size,
          fit: BoxFit.cover,
          errorBuilder: (_, _, _) => _letterFallback(),
        ),
      );
    }
    return _letterFallback();
  }

  Widget _letterFallback() {
    final letter = name.isEmpty ? '客' : name.characters.first;
    return Container(
      width: size,
      height: size,
      decoration: const BoxDecoration(
        color: AppColors.primaryLightBg,
        shape: BoxShape.circle,
      ),
      alignment: Alignment.center,
      child: Text(
        letter,
        style: const TextStyle(
          fontSize: 14,
          fontWeight: FontWeight.w600,
          color: AppColors.primary,
        ),
      ),
    );
  }
}

/// 单条消息（含时间分隔由调用方在列表里插入 [TimeSeparator]）。
///
/// 桌面端悬停消息时显示轻操作：引用（全部消息）、置顶/取消置顶
/// （调用方按消息类型决定是否给入口，系统/未送达消息不给）、
/// 撤回（仅己方消息；服务端无删除消息接口，撤回已发送消息会
/// 如实提示，见调用方处理）。
class MessageBubble extends StatefulWidget {
  const MessageBubble({
    super.key,
    required this.message,
    required this.isMine,
    required this.avatarName,
    this.avatarUrl,
    this.isMascotAvatar = false,
    this.triggerRuleName,
    this.displayImageUrl,
    this.displayFileUrl,
    this.showReceipt = true,
    this.onRetry,
    this.onQuote,
    this.onRecall,
    this.isPinned = false,
    this.onTogglePin,
    this.onTranslate,
    this.onLinkPreview,
    this.onExtractImageText,
  });

  /// 服务端消息。
  final Message message;

  /// 是否为己方（agent）消息。
  final bool isMine;

  /// 头像旁显示的名字（访客名 / AI 客服名 / 客服名）。
  final String avatarName;
  final String? avatarUrl;
  final bool isMascotAvatar;

  /// 触发器自动回复的规则名（匹配到时显示琥珀色胶囊）。
  final String? triggerRuleName;

  /// 解析后的完整图片地址（相对 /blobs/ 地址已拼 baseUrl；
  /// sticker 消息不用该字段）。
  final String? displayImageUrl;
  final String? displayFileUrl;

  /// 是否在己方气泡下显示送达回执（已送达；服务端无访客已读
  /// 回执接口，显示的是送达状态，见 conversation_state.dart）。
  final bool showReceipt;

  /// 失败消息的重试回调。
  final VoidCallback? onRetry;

  /// 引用这条消息。
  final VoidCallback? onQuote;

  /// 撤回这条消息（仅己方）。
  final VoidCallback? onRecall;

  /// 这条消息是否已置顶（悬停菜单文案随之切换）。
  final bool isPinned;

  /// 置顶/取消置顶这条消息；为 null 时不显示入口
  /// （系统消息走居中胶囊分支、本就不显示悬停菜单；
  /// 未送达消息由调用方传 null）。
  final VoidCallback? onTogglePin;

  /// 翻译这条文本消息；为 null 时不显示入口
  /// （非文本/未送达/系统消息服务端拒绝翻译）。
  final VoidCallback? onTranslate;

  /// 链接预览加载（服务端 getLinkPreview）；为 null 不显示预览卡。
  final Future<LinkPreview> Function(String url)? onLinkPreview;

  /// 重新提取访客图片文字（服务端 extractImageText）；为 null
  /// 不显示入口（只给访客真实图片，表情/客服图片服务端拒绝）。
  final VoidCallback? onExtractImageText;

  @override
  State<MessageBubble> createState() => _MessageBubbleState();
}

class _MessageBubbleState extends State<MessageBubble> {
  bool _hovered = false;

  /// 机器翻译消息当前是否显示原文（默认显示译文
  /// 正文，点「查看原文」切换，服务端 v4.9.18）。
  bool _showTranslationOriginal = false;

  /// 链接预览缓存（同链接只请求一次，滚动重建不重复抓）。
  static final Map<String, Future<LinkPreview>> _previewCache = {};

  Future<LinkPreview>? _previewFuture(String url) {
    final loader = widget.onLinkPreview;
    if (loader == null) return null;
    return _previewCache.putIfAbsent(url, () => loader(url));
  }

  Message get message => widget.message;
  bool get isMine => widget.isMine;

  @override
  Widget build(BuildContext context) {
    if (message.sender == 'system') {
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Center(
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
            decoration: BoxDecoration(
              color: AppColors.draftBg,
              borderRadius: BorderRadius.circular(999),
            ),
            child: Text(
              message.body,
              style: const TextStyle(
                fontSize: 12,
                color: AppColors.textSecondary,
              ),
            ),
          ),
        ),
      );
    }

    final isAi = message.sender == 'ai';
    final bubble = _buildBubble(context, isAi);
    final avatar = AvatarCircle(
      name: widget.avatarName,
      imageUrl: widget.avatarUrl,
      isMascot: widget.isMascotAvatar,
    );

    final content = Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: isMine
            ? MainAxisAlignment.end
            : MainAxisAlignment.start,
        children: [
          if (!isMine) ...[avatar, const SizedBox(width: 8)],
          Flexible(
            child: Column(
              crossAxisAlignment: isMine
                  ? CrossAxisAlignment.end
                  : CrossAxisAlignment.start,
              children: [
                if (!isMine)
                  Padding(
                    padding: const EdgeInsets.only(left: 2, bottom: 2),
                    child: Text(
                      widget.avatarName,
                      style: const TextStyle(
                        fontSize: 12,
                        color: AppColors.textHint,
                      ),
                    ),
                  ),
                bubble,
                // AI 回答标识 + 依据（常驻）；触发器自动回复额外显示
                // 琥珀色胶囊 + 规则名（两者并存，不互相顶替）。
                if (isAi && widget.triggerRuleName != null)
                  _TriggerCapsule(ruleName: widget.triggerRuleName!),
                if (isAi) _AiSourceRef(sourceRef: message.sourceRef),
                if (message.isFailed)
                  _FailureRow(
                    reason: message.failureReason,
                    onRetry: widget.onRetry,
                  )
                else if (isMine && widget.showReceipt)
                  const _ReceiptLine(),
              ],
            ),
          ),
          if (isMine) ...[const SizedBox(width: 8), avatar],
        ],
      ),
    );

    // 悬停轻操作（桌面端）：引用 / 置顶 / 撤回。
    if (widget.onQuote == null &&
        widget.onRecall == null &&
        widget.onTogglePin == null &&
        widget.onTranslate == null &&
        widget.onExtractImageText == null) {
      return content;
    }
    return MouseRegion(
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: Stack(
        children: [
          content,
          if (_hovered)
            Positioned(
              right: isMine ? 52 : null,
              left: isMine ? null : 52,
              top: 0,
              child: Container(
                decoration: BoxDecoration(
                  color: AppColors.cardBg,
                  borderRadius: BorderRadius.circular(999),
                  border: Border.all(color: AppColors.border),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    _HoverAction(
                      icon: Icons.format_quote,
                      label: '引用',
                      onTap: widget.onQuote,
                    ),
                    if (widget.onTogglePin != null)
                      _HoverAction(
                        icon: widget.isPinned
                            ? Icons.push_pin
                            : Icons.push_pin_outlined,
                        label: widget.isPinned ? '取消置顶' : '置顶',
                        onTap: widget.onTogglePin,
                      ),
                    if (widget.onTranslate != null)
                      _HoverAction(
                        icon: Icons.translate,
                        label: '翻译',
                        onTap: widget.onTranslate,
                      ),
                    if (widget.onExtractImageText != null)
                      _HoverAction(
                        icon: Icons.document_scanner_outlined,
                        label: '提取文字',
                        onTap: widget.onExtractImageText,
                      ),
                    if (isMine)
                      _HoverAction(
                        icon: Icons.undo,
                        label: '撤回',
                        onTap: widget.onRecall,
                      ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }

  Widget _buildBubble(BuildContext context, bool isAi) {
    final bg = isMine ? AppColors.primaryLightBg : AppColors.pageBg;
    final borderColor = isMine ? const Color(0xFFDBEAFE) : AppColors.border;
    final radius = BorderRadius.only(
      topLeft: const Radius.circular(12),
      topRight: const Radius.circular(12),
      bottomLeft: Radius.circular(isMine ? 12 : 4),
      bottomRight: Radius.circular(isMine ? 4 : 12),
    );
    return Container(
      constraints: const BoxConstraints(maxWidth: 480),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: radius,
        border: Border.all(color: borderColor),
      ),
      child: _buildBody(),
    );
  }

  Widget _buildBody() {
    if (message.isImage) {
      if (message.isSticker) {
        // 小聚表情图已打包进应用（assets/images/emoji-<名>.png），
        // 直接展示真实图片；加载失败时退回中文名，不伪造。
        return Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Image.asset(
              stickerAsset(message.stickerName),
              width: 72,
              height: 72,
              errorBuilder: (_, _, _) => Text(
                '小聚表情 · ${stickerLabel(message.stickerName)}',
                style: const TextStyle(
                  fontSize: 14,
                  color: AppColors.textPrimary,
                ),
              ),
            ),
            const SizedBox(width: 8),
            Text(
              '小聚表情 · ${stickerLabel(message.stickerName)}',
              style: const TextStyle(
                fontSize: 14,
                color: AppColors.textPrimary,
              ),
            ),
          ],
        );
      }
      final url = widget.displayImageUrl ?? message.imageUrl;
      if (url.isEmpty) return const Text('[图片]');
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          ClipRRect(
            borderRadius: BorderRadius.circular(8),
            child: Image.network(
              url,
              width: 200,
              fit: BoxFit.cover,
              errorBuilder: (_, _, _) => const Text(
                '[图片加载失败]',
                style: TextStyle(fontSize: 14, color: AppColors.textHint),
              ),
            ),
          ),
          // 图片识别摘要（服务端 v4.9.17 下发
          // ocrSummary/ocrSourceLabel/ocrHighlights/
          // ocrActionCardIds）：脱敏要点、高亮字段、
          // 来源标注与关联动作卡编号；未配置如实提示
          // 人工查看原图，失败可重新提取（复用悬停同
          // 一 extractImageText 入口）。非接待客服/
          // 访客服务端恒空不展示；旧服务端无摘要字段
          // 时退回 ocrText/ocrStatus 旧口径文案。
          if (message.hasOcrSummary) ...[
            const SizedBox(height: 6),
            _OcrSummaryBlock(
              message: message,
              onReExtract: message.canReExtractOcr
                  ? widget.onExtractImageText
                  : null,
            ),
          ] else if (message.ocrText.isNotEmpty) ...[
            const SizedBox(height: 6),
            SelectableText(
              '图片文字：${message.ocrText}',
              style: const TextStyle(
                fontSize: 12,
                color: AppColors.textSecondary,
              ),
            ),
          ] else if (message.ocrStatus == 'disabled' ||
              message.ocrStatus == 'not_configured' ||
              message.ocrStatus == 'failed' ||
              message.ocrStatus == 'pending') ...[
            const SizedBox(height: 6),
            Text(switch (message.ocrStatus) {
              'disabled' => '图片文字提取未启用',
              'not_configured' => '图片文字提取未配置 OCR Webhook',
              'failed' => '图片文字提取失败，可悬停重新提取',
              _ => '图片文字提取中…',
            }, style: const TextStyle(fontSize: 12, color: AppColors.textHint)),
          ],
        ],
      );
    }
    if (message.isFile || message.isVoice) {
      final isVoice = message.isVoice;
      final title = isVoice
          ? '语音消息 ${message.voiceDurationSec} 秒'
          : (message.fileName.isNotEmpty ? message.fileName : message.body);
      final sizeKb = (message.fileSize / 1024).toStringAsFixed(1);
      return Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(
            isVoice ? Icons.mic_outlined : Icons.attach_file_outlined,
            size: 20,
            color: AppColors.primary,
          ),
          const SizedBox(width: 8),
          Flexible(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  title,
                  style: const TextStyle(
                    fontSize: 14,
                    color: AppColors.textPrimary,
                  ),
                ),
                Text(
                  message.fileUrl.isEmpty
                      ? '文件已清理或不可下载'
                      : '$sizeKb KB · 点击${isVoice ? '播放（内嵌）' : '下载'}',
                  style: const TextStyle(
                    fontSize: 12,
                    color: AppColors.textHint,
                  ),
                ),
              ],
            ),
          ),
          if (message.fileUrl.isNotEmpty && isVoice)
            VoicePlayButton(
              playKey: 'voice-${message.id}',
              url: widget.displayFileUrl ?? message.fileUrl,
              onFallback: () async {
                final uri = Uri.tryParse(
                  widget.displayFileUrl ?? message.fileUrl,
                );
                if (uri != null) {
                  await launchUrl(uri, mode: LaunchMode.externalApplication);
                }
              },
            )
          else if (message.fileUrl.isNotEmpty)
            IconButton(
              tooltip: '下载文件',
              icon: const Icon(Icons.download_outlined, size: 20),
              onPressed: () async {
                final uri = Uri.tryParse(
                  widget.displayFileUrl ?? message.fileUrl,
                );
                if (uri != null) {
                  await launchUrl(uri, mode: LaunchMode.externalApplication);
                }
              },
            ),
        ],
      );
    }
    final url = firstUrlInText(message.body);
    final showOriginal =
        _showTranslationOriginal && message.hasTranslationOriginal;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        SelectableText(
          showOriginal ? message.translationOriginalBody : message.body,
          style: const TextStyle(fontSize: 14, color: AppColors.textPrimary),
        ),
        // 实时互译译文（服务端 v4.9.18）：标注
        // 「机器翻译」与源/目标语言，原文可切换查看；
        // 未翻译/旧服务端不展示，不误标。
        if (message.hasMachineTranslation)
          _MachineTranslationBlock(
            message: message,
            showingOriginal: showOriginal,
            onToggleOriginal: message.hasTranslationOriginal
                ? () => setState(
                    () => _showTranslationOriginal = !_showTranslationOriginal,
                  )
                : null,
          ),
        if (url != null && widget.onLinkPreview != null)
          _LinkPreviewCard(url: url, future: _previewFuture(url)),
      ],
    );
  }
}

/// 图片识别摘要块（服务端 v4.9.17，客户端 v0.33.0
/// 候选）：图片下方明示「图片识别 · 来源：OCR
/// Webhook/未配置」徽标、脱敏识别要点、关键字段
/// 脱敏高亮胶囊（原文不进摘要）、关联图片识别动作
/// 卡编号与识别原文（供接待客服对照原图核对）；
/// 未配置摘要含「未配置图片识别，请人工查看原图」
/// 如实展示不编造，失败/未配置给「重新提取」按钮
/// （复用 extractImageText 入口，识别中/已完成不给）。
class _OcrSummaryBlock extends StatelessWidget {
  const _OcrSummaryBlock({required this.message, this.onReExtract});

  final Message message;
  final VoidCallback? onReExtract;

  @override
  Widget build(BuildContext context) {
    final summary = message.ocrSummary;
    final done = message.ocrStatus == 'done';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        Wrap(
          spacing: 6,
          runSpacing: 4,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
              decoration: BoxDecoration(
                color: AppColors.draftBg,
                borderRadius: BorderRadius.circular(999),
                border: Border.all(color: AppColors.border),
              ),
              child: Text(
                message.ocrSourceLabel.isEmpty
                    ? '图片识别'
                    : '图片识别 · 来源：${message.ocrSourceLabel}',
                style: const TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w600,
                  color: AppColors.textSecondary,
                ),
              ),
            ),
            if (onReExtract != null)
              InkWell(
                onTap: onReExtract,
                borderRadius: BorderRadius.circular(999),
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 2,
                  ),
                  decoration: BoxDecoration(
                    color: AppColors.primaryLightBg,
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: const Text(
                    '重新提取',
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w600,
                      color: AppColors.primary,
                    ),
                  ),
                ),
              ),
          ],
        ),
        if (summary.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 4),
            child: SelectableText(
              done ? '识别摘要（脱敏）：$summary' : summary,
              style: TextStyle(
                fontSize: 12,
                color: message.isOcrFailed
                    ? AppColors.danger
                    : AppColors.textSecondary,
              ),
            ),
          ),
        if (message.ocrHighlights.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 4),
            child: Wrap(
              spacing: 6,
              runSpacing: 4,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                for (final h in message.ocrHighlights)
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 8,
                      vertical: 2,
                    ),
                    decoration: BoxDecoration(
                      color: AppColors.draftBg,
                      borderRadius: BorderRadius.circular(999),
                    ),
                    child: Text(
                      h,
                      style: const TextStyle(
                        fontSize: 11,
                        color: AppColors.textSecondary,
                      ),
                    ),
                  ),
                const Text(
                  '（脱敏展示，原文不进摘要）',
                  style: TextStyle(fontSize: 11, color: AppColors.textHint),
                ),
              ],
            ),
          ),
        if (message.ocrActionCardsLine.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 4),
            child: Text(
              message.ocrActionCardsLine,
              style: const TextStyle(
                fontSize: 12,
                color: AppColors.textSecondary,
              ),
            ),
          ),
        if (done && message.ocrText.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 4),
            child: SelectableText(
              '识别原文（对照原图核对）：${message.ocrText}',
              style: const TextStyle(
                fontSize: 12,
                color: AppColors.textSecondary,
              ),
            ),
          ),
      ],
    );
  }
}

/// 机器翻译标注块（服务端 v4.9.18，客户端 v0.34.0
/// 候选）：译文下方明示「机器翻译」徽标与源→目标
/// 语言，原文下发时给「查看原文/查看译文」切换；
/// 原文未下发时只标注机器翻译，不编造原文。
class _MachineTranslationBlock extends StatelessWidget {
  const _MachineTranslationBlock({
    required this.message,
    required this.showingOriginal,
    this.onToggleOriginal,
  });

  final Message message;
  final bool showingOriginal;
  final VoidCallback? onToggleOriginal;

  @override
  Widget build(BuildContext context) {
    final source = translateLocaleLabel(message.translationSourceLocale);
    final target = translateLocaleLabel(message.translationTargetLocale);
    final localeLine = source.isNotEmpty && target.isNotEmpty
        ? '$source → $target'
        : (source.isNotEmpty ? '源语言：$source' : '');
    return Padding(
      padding: const EdgeInsets.only(top: 6),
      child: Wrap(
        spacing: 6,
        runSpacing: 4,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: [
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
            decoration: BoxDecoration(
              color: AppColors.primaryLightBg,
              borderRadius: BorderRadius.circular(999),
              border: Border.all(
                color: AppColors.primary.withValues(alpha: 0.4),
              ),
            ),
            child: const Text(
              '机器翻译',
              style: TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w600,
                color: AppColors.primary,
              ),
            ),
          ),
          if (localeLine.isNotEmpty)
            Text(
              localeLine,
              style: const TextStyle(fontSize: 11, color: AppColors.textHint),
            ),
          if (onToggleOriginal != null)
            InkWell(
              onTap: onToggleOriginal,
              borderRadius: BorderRadius.circular(999),
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                decoration: BoxDecoration(
                  color: AppColors.draftBg,
                  borderRadius: BorderRadius.circular(999),
                  border: Border.all(color: AppColors.border),
                ),
                child: Text(
                  showingOriginal ? '查看译文' : '查看原文',
                  style: const TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w600,
                    color: AppColors.textSecondary,
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// 链接预览卡：服务端只抓公网链接；抓不到（ok=false/失败）
/// 不显示卡片，只保留原链接文本，不编造标题。
class _LinkPreviewCard extends StatelessWidget {
  const _LinkPreviewCard({required this.url, required this.future});
  final String url;
  final Future<LinkPreview>? future;

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<LinkPreview>(
      future: future,
      builder: (context, snap) {
        final d = snap.data;
        if (d == null || !d.ok || (d.title.isEmpty && d.description.isEmpty)) {
          return const SizedBox.shrink();
        }
        return Padding(
          padding: const EdgeInsets.only(top: 8),
          child: InkWell(
            onTap: () async {
              final uri = Uri.tryParse(url);
              if (uri != null) {
                await launchUrl(uri, mode: LaunchMode.externalApplication);
              }
            },
            borderRadius: BorderRadius.circular(8),
            child: Container(
              constraints: const BoxConstraints(maxWidth: 420),
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: AppColors.cardBg,
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: AppColors.border),
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          d.title.isEmpty ? d.host : d.title,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w600,
                            color: AppColors.textPrimary,
                          ),
                        ),
                        if (d.description.isNotEmpty)
                          Padding(
                            padding: const EdgeInsets.only(top: 2),
                            child: Text(
                              d.description,
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                fontSize: 12,
                                color: AppColors.textSecondary,
                              ),
                            ),
                          ),
                        Padding(
                          padding: const EdgeInsets.only(top: 2),
                          child: Text(
                            d.host,
                            style: const TextStyle(
                              fontSize: 11,
                              color: AppColors.textHint,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  if (d.image.isNotEmpty) ...[
                    const SizedBox(width: 10),
                    ClipRRect(
                      borderRadius: BorderRadius.circular(6),
                      child: Image.network(
                        d.image,
                        width: 64,
                        height: 64,
                        fit: BoxFit.cover,
                        errorBuilder: (_, _, _) => const SizedBox.shrink(),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
        );
      },
    );
  }
}

/// AI 回答标识：蓝色“AI 回答”胶囊 + 依据小字（sourceRef）。
class _AiSourceRef extends StatelessWidget {
  const _AiSourceRef({required this.sourceRef});

  final String sourceRef;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 4),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
            decoration: BoxDecoration(
              color: AppColors.primaryLightBg,
              borderRadius: BorderRadius.circular(999),
              border: Border.all(
                color: AppColors.primary.withValues(alpha: 0.4),
              ),
            ),
            child: const Text(
              'AI 回答',
              style: TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w500,
                color: AppColors.primary,
              ),
            ),
          ),
          if (sourceRef.isNotEmpty) ...[
            const SizedBox(width: 6),
            Flexible(
              child: Text(
                '依据：$sourceRef',
                style: const TextStyle(fontSize: 11, color: AppColors.textHint),
                overflow: TextOverflow.ellipsis,
              ),
            ),
          ],
        ],
      ),
    );
  }
}

/// 触发器自动回复胶囊：琥珀色 + 规则名（与蓝色“AI 回答”区分）。
class _TriggerCapsule extends StatelessWidget {
  const _TriggerCapsule({required this.ruleName});

  final String ruleName;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 4),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
        decoration: BoxDecoration(
          color: AppColors.warningBg,
          borderRadius: BorderRadius.circular(999),
          border: Border.all(color: AppColors.warning.withValues(alpha: 0.5)),
        ),
        child: Text(
          '触发器自动回复 · $ruleName',
          style: const TextStyle(
            fontSize: 11,
            fontWeight: FontWeight.w500,
            color: AppColors.warningText,
          ),
        ),
      ),
    );
  }
}

/// 悬停轻操作小按钮（引用 / 撤回）。
class _HoverAction extends StatelessWidget {
  const _HoverAction({
    required this.icon,
    required this.label,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(999),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 14, color: AppColors.textSecondary),
            const SizedBox(width: 2),
            Text(
              label,
              style: const TextStyle(
                fontSize: 12,
                color: AppColors.textSecondary,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// 己方消息送达回执：已送达（deliveryStatus=sent）。
/// 服务端无访客已读回执接口，故此处为送达回执而非已读回执。
class _ReceiptLine extends StatelessWidget {
  const _ReceiptLine();

  @override
  Widget build(BuildContext context) {
    return const Padding(
      padding: EdgeInsets.only(top: 2),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(Icons.done_all, size: 12, color: AppColors.textHint),
          SizedBox(width: 2),
          Text(
            '已送达',
            style: TextStyle(fontSize: 11, color: AppColors.textHint),
          ),
        ],
      ),
    );
  }
}

class _FailureRow extends StatelessWidget {
  const _FailureRow({required this.reason, this.onRetry});

  final String reason;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 4),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          const Icon(Icons.error_outline, size: 14, color: AppColors.danger),
          const SizedBox(width: 4),
          Flexible(
            child: Text(
              reason.isEmpty ? '发送失败' : '发送失败：$reason',
              style: const TextStyle(fontSize: 12, color: AppColors.danger),
            ),
          ),
          if (onRetry != null) ...[
            const SizedBox(width: 8),
            InkWell(
              onTap: onRetry,
              child: const Text(
                '重试',
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w500,
                  color: AppColors.primary,
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

/// 本地待发送消息气泡（发送中 / 发送失败）。
class PendingMessageBubble extends StatelessWidget {
  const PendingMessageBubble({
    super.key,
    required this.pending,
    required this.avatarName,
    this.avatarUrl,
    this.onRetry,
    this.onRecall,
  });

  final PendingMessage pending;
  final String avatarName;
  final String? avatarUrl;
  final VoidCallback? onRetry;

  /// 撤回这条本地消息（仅发送失败/发送中时有效，消息尚未落库）。
  final VoidCallback? onRecall;

  @override
  Widget build(BuildContext context) {
    final failed = pending.status == 'failed';
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.end,
        children: [
          Flexible(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                Opacity(
                  opacity: failed ? 1 : 0.7,
                  child: Container(
                    constraints: const BoxConstraints(maxWidth: 480),
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 8,
                    ),
                    decoration: BoxDecoration(
                      color: AppColors.primaryLightBg,
                      borderRadius: const BorderRadius.only(
                        topLeft: Radius.circular(12),
                        topRight: Radius.circular(12),
                        bottomLeft: Radius.circular(12),
                        bottomRight: Radius.circular(4),
                      ),
                      border: Border.all(color: const Color(0xFFDBEAFE)),
                    ),
                    child:
                        pending.kind == 'image' && pending.imageUrl.isNotEmpty
                        ? Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Image.asset(
                                stickerAsset(
                                  pending.imageUrl.replaceFirst('sticker:', ''),
                                ),
                                width: 36,
                                height: 36,
                                errorBuilder: (_, _, _) =>
                                    const SizedBox.shrink(),
                              ),
                              const SizedBox(width: 8),
                              Text(
                                '小聚表情 · ${stickerLabel(pending.imageUrl.replaceFirst('sticker:', ''))}',
                                style: const TextStyle(fontSize: 14),
                              ),
                            ],
                          )
                        : Text(
                            pending.body,
                            style: const TextStyle(
                              fontSize: 14,
                              color: AppColors.textPrimary,
                            ),
                          ),
                  ),
                ),
                const SizedBox(height: 2),
                if (failed)
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      _FailureRow(
                        reason: pending.failureReason,
                        onRetry: onRetry,
                      ),
                      if (onRecall != null) ...[
                        const SizedBox(width: 8),
                        InkWell(
                          onTap: onRecall,
                          child: const Text(
                            '撤回',
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w500,
                              color: AppColors.primary,
                            ),
                          ),
                        ),
                      ],
                    ],
                  )
                else
                  const Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      SizedBox(
                        width: 12,
                        height: 12,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      ),
                      SizedBox(width: 4),
                      Text(
                        '发送中…',
                        style: TextStyle(
                          fontSize: 11,
                          color: AppColors.textHint,
                        ),
                      ),
                    ],
                  ),
              ],
            ),
          ),
          const SizedBox(width: 8),
          AvatarCircle(name: avatarName, imageUrl: avatarUrl),
        ],
      ),
    );
  }
}

/// 跨天或 30 分钟间隔的时间分隔（居中灰字）。
class TimeSeparator extends StatelessWidget {
  const TimeSeparator({super.key, required this.time});

  final DateTime time;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Center(
        child: Text(
          formatDayLabel(time),
          style: const TextStyle(fontSize: 12, color: AppColors.textHint),
        ),
      ),
    );
  }
}
