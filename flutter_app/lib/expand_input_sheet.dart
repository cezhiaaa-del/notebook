import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'theme.dart';

Future<void> showExpandInputSheet(
  BuildContext context, {
  required TextEditingController controller,
  required AppTheme theme,
  required double statusBarHeight,
  required VoidCallback onSend,
  VoidCallback? onPickImage,
  VoidCallback? onOpenStickers,
  VoidCallback? onVoice,
}) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    backgroundColor: Colors.transparent,
    barrierColor: Colors.black.withValues(alpha: 0.15),
    elevation: 0,
    builder: (ctx) {
      final mq = MediaQuery.of(ctx);
      final keyboard = mq.viewInsets.bottom;
      final maxH = mq.size.height - keyboard - statusBarHeight - 8;
      final sheetH = math.min(mq.size.height * 0.66, maxH < 0 ? 0.0 : maxH);
      return Padding(
        padding: EdgeInsets.only(bottom: keyboard),
        child: SizedBox(
          height: sheetH,
          child: ExpandInputSheet(
            controller: controller,
            theme: theme,
            onSend: onSend,
            onPickImage: onPickImage,
            onOpenStickers: onOpenStickers,
            onVoice: onVoice,
          ),
        ),
      );
    },
  );
}

class ExpandInputSheet extends StatefulWidget {
  final TextEditingController controller;
  final AppTheme theme;
  final VoidCallback onSend;
  final VoidCallback? onPickImage;
  final VoidCallback? onOpenStickers;
  final VoidCallback? onVoice;
  const ExpandInputSheet({
    super.key,
    required this.controller,
    required this.theme,
    required this.onSend,
    this.onPickImage,
    this.onOpenStickers,
    this.onVoice,
  });
  @override
  State<ExpandInputSheet> createState() => _ExpandInputSheetState();
}

class _ExpandInputSheetState extends State<ExpandInputSheet> {
  late final FocusNode _focusNode;
  bool _sending = false;

  @override
  void initState() {
    super.initState();
    _focusNode = FocusNode();
  }

  @override
  void dispose() {
    _focusNode.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    if (_sending || widget.controller.text.trim().isEmpty) return;
    if (widget.theme.isWard) {
      setState(() => _sending = true);
      await Future.delayed(const Duration(milliseconds: 200));
      if (!mounted) return;
      widget.onSend();
      if (mounted) Navigator.of(context).maybePop();
    } else {
      widget.onSend();
      if (mounted) Navigator.of(context).maybePop();
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = widget.theme;
    final ward = theme.isWard;
    return LayoutBuilder(
      builder: (context, constraints) {
        final paperH = constraints.maxHeight;
        final paperColor = ward ? const Color(0xFFF4EBE3) : Color.alphaBlend(theme.paper, theme.bg);
        return AnimatedScale(
          scale: _sending ? 0.94 : 1,
          duration: const Duration(milliseconds: 200),
          curve: Curves.easeInCubic,
          child: AnimatedOpacity(
            opacity: _sending ? 0 : 1,
            duration: const Duration(milliseconds: 200),
            child: Material(
              color: Colors.transparent,
              child: Container(
                decoration: BoxDecoration(
                  color: paperColor,
                  borderRadius: const BorderRadius.vertical(top: Radius.circular(20)),
                  border: ward ? null : Border.all(color: theme.line, width: 1),
                  boxShadow: const [BoxShadow(color: Color(0x33000000), blurRadius: 18, offset: Offset(0, -4))],
                ),
                clipBehavior: Clip.antiAlias,
                child: ValueListenableBuilder<TextEditingValue>(
                  valueListenable: widget.controller,
                  builder: (_, value, __) {
                    final chars = value.text.runes.length;
                    final ratio = (chars / 300.0).clamp(0.0, 1.0);
                    final fillHeight = 24.0 + paperH * 0.35 * ratio;
                    final canSend = value.text.trim().isNotEmpty && !_sending;
                    return Stack(
                      children: [
                        if (ward)
                          Positioned.fill(
                            child: IgnorePointer(
                              child: TweenAnimationBuilder<double>(
                                tween: Tween<double>(end: fillHeight),
                                duration: const Duration(milliseconds: 300),
                                curve: Curves.easeOutCubic,
                                builder: (_, h, __) => CustomPaint(
                                  painter: _WardPaperPainter(fillHeight: h),
                                ),
                              ),
                            ),
                          ),
                        if (ward)
                          Positioned.fill(
                            child: IgnorePointer(
                              child: CustomPaint(painter: _DashedBorderPainter(color: const Color(0xFF7A1824))),
                            ),
                          ),
                        Column(
                          children: [
                            SizedBox(height: ward ? 64 : 44, child: _topBar(theme, ward, chars)),
                            Expanded(child: _writingArea(theme, ward)),
                            SizedBox(height: 56, child: _bottomBar(theme, ward, canSend)),
                          ],
                        ),
                        if (ward)
                          Positioned(
                            top: 4,
                            left: 0,
                            right: 0,
                            child: IgnorePointer(
                              child: Center(
                                child: Transform.rotate(
                                  angle: -3 * math.pi / 180,
                                  child: Container(
                                    width: 90,
                                    height: 24,
                                    decoration: BoxDecoration(
                                      color: const Color(0xFFE7D6C3),
                                      borderRadius: BorderRadius.circular(4),
                                      border: Border.all(color: const Color(0x337A1824)),
                                      boxShadow: const [BoxShadow(color: Color(0x22000000), blurRadius: 3, offset: Offset(0, 1))],
                                    ),
                                    child: Stack(
                                      alignment: Alignment.center,
                                      children: [
                                        Container(
                                          width: 22,
                                          height: 8,
                                          decoration: BoxDecoration(
                                            color: const Color(0xFFD9C4AD),
                                            borderRadius: BorderRadius.circular(2),
                                          ),
                                        ),
                                        Positioned(left: 8, child: _bandageHoles()),
                                        Positioned(right: 8, child: _bandageHoles()),
                                      ],
                                    ),
                                  ),
                                ),
                              ),
                            ),
                          ),
                      ],
                    );
                  },
                ),
              ),
            ),
          ),
        );
      },
    );
  }

  Widget _topBar(AppTheme theme, bool ward, int chars) {
    return Padding(
      padding: EdgeInsets.only(left: 16, right: 4, top: ward ? 30 : 0),
      child: Row(
        children: [
          Expanded(
            child: Text(
              ward ? 'ID 0001 · 自述记录' : '输入',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: ward
                  ? TextStyle(fontSize: 12, color: theme.soft, fontWeight: FontWeight.w500)
                  : TextStyle(fontSize: 15, color: theme.ink, fontWeight: FontWeight.w600),
            ),
          ),
          Text('$chars', style: TextStyle(fontSize: 12, color: theme.soft.withValues(alpha: 0.8))),
          IconButton(
            tooltip: '收起',
            padding: EdgeInsets.zero,
            constraints: BoxConstraints.tightFor(width: 40, height: ward ? 34 : 44),
            icon: Icon(Icons.keyboard_arrow_down_rounded, size: 25, color: theme.ink),
            onPressed: () => Navigator.of(context).maybePop(),
          ),
        ],
      ),
    );
  }

  Widget _writingArea(AppTheme theme, bool ward) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 20),
      child: TextField(
        controller: widget.controller,
        focusNode: _focusNode,
        autofocus: true,
        expands: true,
        maxLines: null,
        minLines: null,
        keyboardType: TextInputType.multiline,
        textInputAction: TextInputAction.newline,
        cursorColor: theme.accent,
        textAlignVertical: TextAlignVertical.top,
        style: TextStyle(fontSize: 16, height: 1.6, color: ward ? const Color(0xFF2A1A1D) : theme.ink),
        strutStyle: const StrutStyle(fontSize: 16, height: 1.6, forceStrutHeight: true),
        decoration: InputDecoration(
          hintText: '说点什么…',
          hintStyle: TextStyle(color: theme.soft.withValues(alpha: 0.6), fontSize: 16),
          border: InputBorder.none,
          enabledBorder: InputBorder.none,
          focusedBorder: InputBorder.none,
          isDense: true,
          filled: false,
          contentPadding: EdgeInsets.only(top: ward ? 0 : 4, bottom: 8),
        ),
      ),
    );
  }

  Widget _bottomBar(AppTheme theme, bool ward, bool canSend) {
    final sendColor = canSend
        ? (ward ? const Color(0xFF7A1824) : theme.accent)
        : theme.soft.withValues(alpha: 0.3);
    final sendTextColor = canSend
        ? (ward ? Colors.white : (theme.isTicket || theme.accent.computeLuminance() > 0.58 ? theme.userTextColor : Colors.white))
        : theme.soft.withValues(alpha: 0.75);
    return Padding(
      padding: const EdgeInsets.only(left: 6, right: 14),
      child: Row(
        children: [
          if (widget.onOpenStickers != null)
            IconButton(
              tooltip: '表情',
              icon: Icon(Icons.emoji_emotions_outlined, size: 22, color: theme.accent),
              onPressed: widget.onOpenStickers,
            ),
          if (widget.onPickImage != null)
            IconButton(
              tooltip: '图片',
              icon: Icon(Icons.image_outlined, size: 22, color: theme.accent),
              onPressed: widget.onPickImage,
            ),
          if (widget.onVoice != null)
            IconButton(
              tooltip: '语音转文字',
              icon: Icon(Icons.mic_none_rounded, size: 22, color: theme.accent),
              onPressed: widget.onVoice,
            ),
          const Spacer(),
          GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: canSend ? _send : null,
            child: Container(
              width: 72,
              height: 36,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: sendColor,
                borderRadius: BorderRadius.circular(18),
                border: ward && !canSend ? Border.all(color: const Color(0x337A1824), width: 1) : null,
              ),
              child: Text('发送', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: sendTextColor)),
            ),
          ),
        ],
      ),
    );
  }
}

Widget _bandageHoles() {
  return Column(
    mainAxisSize: MainAxisSize.min,
    children: List.generate(3, (i) => Container(
      width: 2.5,
      height: 2.5,
      margin: const EdgeInsets.symmetric(vertical: 1.2),
      decoration: const BoxDecoration(
        color: Color(0x557A1824),
        shape: BoxShape.circle,
      ),
    )),
  );
}

class _WardPaperPainter extends CustomPainter {
  final double fillHeight;
  const _WardPaperPainter({required this.fillHeight});

  @override
  void paint(Canvas canvas, Size size) {
    // 横线：间距等于 16 * 1.6 = 25.6 的逻辑像素
    const lineH = 16.0 * 1.6;
    final linePaint = Paint()
      ..color = const Color(0xFFA9B8AE).withValues(alpha: 0.35)
      ..strokeWidth = 1;
    for (double y = 64 + lineH; y < size.height; y += lineH) {
      canvas.drawLine(Offset(0, y), Offset(size.width, y), linePaint);
    }
    // 液面：暗红 18%，上沿波浪，位于文字最底层
    if (fillHeight > 1) {
      final top = size.height - fillHeight;
      final path = Path()..moveTo(0, top + math.sin(0) * 3.5);
      for (double x = 2; x <= size.width; x += 2) {
        final y = top + math.sin((x / 58.0) * math.pi * 2) * 3.5;
        path.lineTo(x, y);
      }
      path
        ..lineTo(size.width, size.height)
        ..lineTo(0, size.height)
        ..close();
      final liquidPaint = Paint()..color = const Color(0xFF7A1824).withValues(alpha: 0.18);
      canvas.drawPath(path, liquidPaint);
    }
  }

  @override
  bool shouldRepaint(covariant _WardPaperPainter oldDelegate) => oldDelegate.fillHeight != fillHeight;
}

class _DashedBorderPainter extends CustomPainter {
  final Color color;
  const _DashedBorderPainter({required this.color});
  @override
  void paint(Canvas canvas, Size size) {
    final r = RRect.fromRectAndCorners(
      Rect.fromLTWH(0.75, 0.75, size.width - 1.5, size.height - 1.5),
      topLeft: const Radius.circular(20),
      topRight: const Radius.circular(20),
    );
    final path = Path()..addRRect(r);
    final paint = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.5
      ..strokeCap = StrokeCap.round;
    for (final metric in path.computeMetrics()) {
      double d = 0;
      while (d < metric.length) {
        final next = math.min(d + 7, metric.length);
        canvas.drawPath(metric.extractPath(d, next), paint);
        d += 11;
      }
    }
  }

  @override
  bool shouldRepaint(covariant _DashedBorderPainter oldDelegate) => oldDelegate.color != color;
}
