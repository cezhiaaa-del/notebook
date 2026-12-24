import 'dart:convert';
import 'package:flutter/material.dart';
import 'chat_store.dart';
import 'theme.dart';
import 'tokens.dart';

/// 主题感的聊天视图组件（对齐旧页面 .mrow/.mc/.nm/.m/.fcard）
class OldColors {
  static const paper = Color(0xFFFAF7F2);
  static const paper2 = Color(0xFFF4F0EA);
  static const ink = Color(0xFF3A342D);
  static const soft = Color(0xFF6A625A);
  static const accent = Color(0xFFA9543F);
  static const line = Color(0xFFD9CDB8);
}

class OldMessageRow extends StatelessWidget {
  final bool isUser;
  final String name;
  final String avatarUrl;
  final List<Widget> children;
  final VoidCallback? onLongPress;
  final AppTheme theme;
  final bool showHeader;

  const OldMessageRow({
    super.key,
    required this.isUser,
    required this.name,
    this.avatarUrl = '',
    required this.children,
    this.onLongPress,
    this.theme = AppTheme.kDefault,
    this.showHeader = true,
  });

  @override
  Widget build(BuildContext context) {
    final t = theme;
    final double avSize = 36;
    final double rowMax = 0.68;
    final maxW = MediaQuery.of(context).size.width * rowMax;

    final nameStyle = TextStyle(
      fontSize: 11,
      letterSpacing: 1.54, // .14em
      color: isUser ? t.soft : t.accent.withValues(alpha: 0.85),
      fontWeight: FontWeight.w400,
    );

    final av = _Avatar(url: avatarUrl, size: avSize, theme: t, isUser: isUser);
    Widget nameWidget = Text(name, style: nameStyle, maxLines: 1, overflow: TextOverflow.ellipsis);
    if (t.isWard) {
      nameWidget = Container(
        padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 1),
        decoration: BoxDecoration(
          color: isUser ? const Color(0xFF7A1722) : const Color(0xFFA9B8AE),
          borderRadius: BorderRadius.circular(2),
        ),
        child: Text(
          name,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(
            fontSize: 11,
            fontFamily: 'monospace',
            letterSpacing: 1.1,
            color: isUser ? const Color(0xFFF4EEE6) : const Color(0xFF2A1A1D),
          ),
        ),
      );
    } else if (t.isPink) {
      nameWidget = Container(
        padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 2),
        decoration: BoxDecoration(
          color: t.accent.withValues(alpha: 0.18),
          borderRadius: BorderRadius.circular(999),
        ),
        child: Text(name, maxLines: 1, overflow: TextOverflow.ellipsis, style: nameStyle.copyWith(color: const Color(0xFF8E6E74), fontSize: 11, letterSpacing: 0.66)),
      );
    } else if (t.isBlue) {
      nameWidget = Text('+ $name', maxLines: 1, overflow: TextOverflow.ellipsis, style: nameStyle.copyWith(fontFamily: 'monospace', fontSize: 10, letterSpacing: 1.2));
    } else if (t.isGreen) {
      nameWidget = Text(name, maxLines: 1, overflow: TextOverflow.ellipsis, style: nameStyle.copyWith(letterSpacing: 1.1, color: t.soft));
    }
    final row = Row(
      mainAxisAlignment: isUser ? MainAxisAlignment.end : MainAxisAlignment.start,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (!isUser) showHeader ? av : SizedBox(width: avSize),
        if (!isUser) const SizedBox(width: 9),
        Flexible(
          child: ConstrainedBox(
            constraints: BoxConstraints(maxWidth: maxW),
            child: Column(
              crossAxisAlignment: isUser ? CrossAxisAlignment.end : CrossAxisAlignment.start,
              children: [
                if (showHeader)
                  Padding(
                    padding: EdgeInsets.only(bottom: 4, left: 5, right: (t.isPink && isUser) ? 0 : 5),
                    child: (t.isPink && isUser)
                        ? Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              _PinkHeart(color: t.accent),
                              const SizedBox(width: 4),
                              nameWidget,
                            ],
                          )
                        : nameWidget,
                  ),
                ...children,
              ],
            ),
          ),
        ),
        if (isUser) const SizedBox(width: 9),
        if (isUser) showHeader ? av : SizedBox(width: avSize),
      ],
    );
    Widget out = row;
    if (t.isPaper && !isUser) {
      out = Container(
        decoration: BoxDecoration(
          border: Border(left: BorderSide(color: t.ink.withValues(alpha: 0.5), width: 1)),
        ),
        padding: const EdgeInsets.only(left: 10),
        child: row,
      );
    }
    if (onLongPress == null) return out;
    return GestureDetector(behavior: HitTestBehavior.opaque, onLongPress: onLongPress, child: out);
  }
}

class _Avatar extends StatelessWidget {
  final String url;
  final double size;
  final AppTheme theme;
  final bool isUser;
  const _Avatar({required this.url, required this.size, required this.theme, required this.isUser});

  @override
  Widget build(BuildContext context) {
    Widget? img;
    if (url.startsWith('data:')) {
      try {
        final i = url.indexOf(',');
        img = Image.memory(base64Decode(i >= 0 ? url.substring(i + 1) : url),
            width: size, height: size, fit: BoxFit.cover, gaplessPlayback: true);
      } catch (_) {}
    } else if (url.startsWith('http')) {
      img = Image.network(url, width: size, height: size, fit: BoxFit.cover);
    }
    final t = theme;
    BorderRadius? radius;
    BoxShape shape = BoxShape.circle;
    Border? border = Border.all(color: t.accent, width: 1.5);
    List<BoxShadow>? shadow;
    if (t.isPink) {
      border = Border.all(color: Colors.white, width: 3);
      shadow = [BoxShadow(color: t.accent.withValues(alpha: 0.28), blurRadius: 8, offset: const Offset(0, 2))];
    } else if (t.isBlue) {
      shape = BoxShape.rectangle;
      radius = BorderRadius.circular(6);
      border = Border.all(color: t.accent, width: 1);
    } else if (t.isGreen) {
      border = Border.all(color: t.bg, width: 2);
    } else if (t.isVinyl) {
      shape = BoxShape.rectangle;
      radius = BorderRadius.circular(4);
      border = null;
      shadow = [
        BoxShadow(color: t.bg, spreadRadius: 3),
        BoxShadow(color: t.accent.withValues(alpha: 0.45), spreadRadius: 4),
      ];
    } else if (t.isTicket) {
      border = Border.all(color: t.paper2, width: 2);
      shadow = [BoxShadow(color: Colors.black.withValues(alpha: 0.32), blurRadius: 10, offset: const Offset(0, 3))];
    } else if (t.isWard) {
      border = Border.all(color: t.accent, width: 2);
    }
    final inner = ClipRRect(
      borderRadius: radius ?? BorderRadius.circular(size),
      child: img == null
          ? Icon(Icons.person, size: size * 0.55, color: t.soft.withValues(alpha: 0.8))
          : SizedBox.expand(child: img),
    );
    final base = Container(
      width: size,
      height: size,
      margin: const EdgeInsets.only(top: 2),
      decoration: BoxDecoration(
        shape: radius == null ? shape : BoxShape.rectangle,
        borderRadius: radius,
        color: t.paper2,
        border: border,
        boxShadow: shadow,
      ),
      child: inner,
    );
    if (t.isBlue) {
      return _BlueprintAvatarTap(color: t.accent, child: base);
    }
    if (t.isWard) {
      return Stack(
        clipBehavior: Clip.none,
        children: [
          base,
          Positioned(
            left: -5,
            right: -5,
            top: 5,
            child: Transform.rotate(
              angle: -0.35,
              child: Container(
                height: 8,
                decoration: BoxDecoration(
                  color: const Color(0xFFF3ECE1),
                  border: Border.all(color: const Color(0xFFD8CABB), width: 0.7),
                  borderRadius: BorderRadius.circular(1),
                ),
              ),
            ),
          ),
          Positioned(
            right: 4,
            top: 6,
            child: Container(
              width: 7,
              height: 7,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: const Color(0xFFB3202F),
                boxShadow: [BoxShadow(color: const Color(0xFFB3202F).withValues(alpha: 0.55), blurRadius: 5, spreadRadius: 2)],
              ),
            ),
          ),
        ],
      );
    }
    return base;
  }
}

class _PinkHeart extends StatefulWidget {
  final Color color;
  const _PinkHeart({required this.color});
  @override
  State<_PinkHeart> createState() => _PinkHeartState();
}

class _PinkHeartState extends State<_PinkHeart> with SingleTickerProviderStateMixin {
  late final AnimationController _c;
  @override
  void initState() {
    super.initState();
    _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 1000))..forward();
  }
  @override
  void dispose() { _c.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: 14,
      height: 14,
      child: AnimatedBuilder(
        animation: _c,
        builder: (_, __) {
          final v = _c.value;
          final opacity = v <= 0 ? 0.0 : (v < 0.25 ? v / 0.25 * 0.9 : (1 - v) * 1.2).clamp(0.0, 0.9);
          return Opacity(
            opacity: opacity.toDouble(),
            child: Transform.translate(
              offset: Offset(0, 6 - 30 * Curves.easeOut.transform(v)),
              child: Icon(Icons.favorite, size: 13, color: widget.color),
            ),
          );
        },
      ),
    );
  }
}

/// 气泡，按主题变化
class OldBubble extends StatelessWidget {
  final bool isUser;
  final Widget child;
  final EdgeInsets padding;
  final AppTheme theme;
  final bool showTape;
  const OldBubble({
    super.key,
    required this.isUser,
    required this.child,
    this.padding = const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
    this.theme = AppTheme.kDefault,
    this.showTape = true,
  });

  @override
  Widget build(BuildContext context) {
    final t = theme;
    Color? bg = isUser ? t.accent : t.paper2;
    Gradient? grad;
    Color fg = isUser ? t.userTextColor : t.aiTextColor;
    BorderRadius radius = isUser
        ? const BorderRadius.only(
            topLeft: Radius.circular(12), topRight: Radius.circular(3),
            bottomLeft: Radius.circular(12), bottomRight: Radius.circular(12))
        : const BorderRadius.only(
            topLeft: Radius.circular(3), topRight: Radius.circular(12),
            bottomLeft: Radius.circular(12), bottomRight: Radius.circular(12));
    BoxBorder? border = isUser ? null : Border.all(color: t.line);
    List<BoxShadow>? shadow = [
      BoxShadow(color: (isUser ? t.accent : t.ink).withValues(alpha: isUser ? 0.35 : 0.16), blurRadius: 16, offset: const Offset(0, 6)),
    ];

    if (t.isPearl) {
      if (isUser) {
        bg = const Color(0x80E9E8E6);
      } else {
        bg = const Color(0x73FFFFFF);
      }
      fg = const Color(0xFF3E3D3B);
      radius = BorderRadius.circular(18);
      border = Border.all(color: const Color(0x99FFFFFF), width: 1);
      shadow = [
        BoxShadow(color: const Color(0x1F808080), blurRadius: 22, offset: const Offset(0, 7)),
      ];
    } else if (t.isNight) {
      bg = isUser ? t.accent.withValues(alpha: 0.22) : Colors.white.withValues(alpha: 0.07);
      fg = t.ink;
      radius = BorderRadius.circular(16);
      border = Border.all(color: isUser ? t.accent.withValues(alpha: 0.35) : Colors.white.withValues(alpha: 0.14));
      shadow = const [];
    } else if (t.isPink) {
      bg = isUser ? t.accent : t.paper2;
      fg = isUser ? t.userTextColor : t.aiTextColor;
      radius = BorderRadius.circular(24);
      border = null;
      shadow = const [];
    } else if (t.isBlue) {
      bg = isUser ? t.accent : t.paper2;
      fg = isUser ? t.userTextColor : t.aiTextColor;
      radius = BorderRadius.circular(2);
      border = null;
      shadow = const [];
    } else if (t.isGreen) {
      bg = isUser ? t.accent : t.paper2;
      fg = isUser ? t.userTextColor : t.aiTextColor;
      radius = BorderRadius.circular(24);
      border = isUser ? null : Border(left: BorderSide(color: t.accent, width: 4));
      shadow = const [];
    } else if (t.isVinyl) {
      bg = isUser ? t.accent : Colors.transparent;
      fg = isUser ? t.userTextColor : t.aiTextColor;
      radius = BorderRadius.circular(6);
      border = isUser ? null : Border.all(color: t.accent.withValues(alpha: 0.45));
      shadow = const [];
    } else if (t.isPaper) {
      bg = Colors.transparent;
      fg = t.ink;
      radius = BorderRadius.zero;
      border = isUser ? Border(bottom: BorderSide(color: t.ink.withValues(alpha: 0.7), width: 1)) : null;
      shadow = const [];
    } else if (t.isTicket) {
      bg = isUser ? t.accent : t.paper2;
      fg = isUser ? t.userTextColor : t.aiTextColor;
      radius = BorderRadius.circular(4);
      border = null;
      shadow = const [];
    } else if (t.isWard) {
      bg = isUser ? t.paper : t.paper2;
      fg = t.ink;
      radius = BorderRadius.circular(12);
      border = isUser ? null : Border.all(color: t.accent, width: 2);
      shadow = const [];
    }

    final box = Container(
      padding: padding,
      decoration: BoxDecoration(
        color: bg,
        gradient: grad,
        borderRadius: radius,
        border: border,
        boxShadow: shadow,
      ),
      child: DefaultTextStyle(
        style: TextStyle(color: fg),
        child: IconTheme(data: IconThemeData(color: fg), child: child),
      ),
    );
    Widget out = box;
    if (t.isWard && isUser) {
      out = CustomPaint(
        foregroundPainter: _DashedRRectPainter(
          color: t.accent.withValues(alpha: 0.75),
          width: 1.5,
          radius: 12,
          dash: 6,
          gap: 4,
        ),
        child: out,
      );
    }
    if (t.isBlue) {
      out = _BlueprintDrawnBorder(
        theme: t,
        child: ClipPath(clipper: _BlueCornerClipper(), child: box),
      );
    } else if (t.isTicket) {
      out = ClipPath(clipper: _TicketBubbleClipper(), child: box);
    }
    if (t.isPink && !isUser) {
      out = Stack(
        clipBehavior: Clip.none,
        children: [
          Positioned(
            left: 16,
            bottom: -5,
            child: Transform.rotate(
              angle: 0.785,
              child: Container(
width: 12,
                 height: 12,
                decoration: BoxDecoration(
                  color: t.paper2,
                  borderRadius: const BorderRadius.only(bottomRight: Radius.circular(12)),
                ),
              ),
            ),
          ),
          out,
        ],
      );
    } else if (t.isGreen && !isUser && showTape) {
      out = Stack(
        clipBehavior: Clip.none,
        children: [
          Positioned(
            left: 16,
            top: -4,
            child: Transform.rotate(
              angle: -0.12,
              child: Container(
                width: 34,
                height: 9,
                decoration: BoxDecoration(
                  color: t.accent.withValues(alpha: 0.42),
                  borderRadius: BorderRadius.circular(1.5),
                ),
              ),
            ),
          ),
          out,
        ],
      );
    } else if (t.isWard && !isUser && showTape) {
      out = Stack(
        clipBehavior: Clip.none,
        children: [
          Positioned(
            left: 18,
            top: -7,
            child: Transform.rotate(
              angle: -0.1,
              child: CustomPaint(
                size: const Size(52, 10),
                painter: _StripedTapePainter(t.accent),
              ),
            ),
          ),
          out,
        ],
      );
    }
    if (t.isWard) {
      out = Stack(
        clipBehavior: Clip.none,
        children: [
          out,
          Positioned(
            right: -2,
            top: -2,
            child: IgnorePointer(
              child: Container(
                width: 28,
                height: 28,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  gradient: RadialGradient(
                    colors: [
                      t.accent.withValues(alpha: 0.55),
                      t.accent.withValues(alpha: 0.16),
                      Colors.transparent,
                    ],
                    stops: const [0.0, 0.38, 1.0],
                  ),
                ),
              ),
            ),
          ),
        ],
      );
    }
    return out;
  }
}

class _DashedRRectPainter extends CustomPainter {
  final Color color;
  final double width;
  final double radius;
  final double dash;
  final double gap;
  _DashedRRectPainter({required this.color, this.width = 1.5, this.radius = 12, this.dash = 6, this.gap = 4});

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = color
      ..strokeWidth = width
      ..style = PaintingStyle.stroke;
    final path = Path()..addRRect(RRect.fromRectAndRadius(Offset.zero & size, Radius.circular(radius)));
    for (final metric in path.computeMetrics()) {
      var dist = 0.0;
      while (dist < metric.length) {
        final len = (dist + dash).clamp(0.0, metric.length);
        canvas.drawPath(metric.extractPath(dist, len), paint);
        dist += dash + gap;
      }
    }
  }
  @override
  bool shouldRepaint(covariant _DashedRRectPainter old) => old.color != color || old.width != width || old.radius != radius || old.dash != dash || old.gap != gap;
}

class _StripedTapePainter extends CustomPainter {
  final Color ink;
  _StripedTapePainter(this.ink);
  @override
  void paint(Canvas canvas, Size size) {
    final rr = RRect.fromRectAndRadius(Offset.zero & size, const Radius.circular(2));
    canvas.save();
    canvas.clipRRect(rr);
    canvas.drawRect(Offset.zero & size, Paint()..color = const Color(0xFFF3ECE1));
    for (double x = 0; x < size.width; x += 8) {
      canvas.drawRect(Rect.fromLTWH(x, 0, 4, size.height), Paint()..color = const Color(0xFFDDD0C0));
    }
    canvas.restore();
    canvas.drawRRect(rr, Paint()..color = ink.withValues(alpha: 0.28)..style = PaintingStyle.stroke..strokeWidth = 0.8);
  }
  @override
  bool shouldRepaint(covariant _StripedTapePainter old) => old.ink != ink;
}

class _BlueCornerClipper extends CustomClipper<Path> {
  @override
  Path getClip(Size size) {
    const cut = 8.0;
    return Path()
      ..moveTo(0, 0)
      ..lineTo(size.width - cut, 0)
      ..lineTo(size.width, cut)
      ..lineTo(size.width, size.height)
      ..lineTo(0, size.height)
      ..close();
  }
  @override
  bool shouldReclip(covariant CustomClipper<Path> oldClipper) => false;
}

class _TicketBubbleClipper extends CustomClipper<Path> {
  @override
  Path getClip(Size size) {
    final outer = Path()
      ..addRRect(RRect.fromRectAndRadius(Rect.fromLTWH(0, 0, size.width, size.height), const Radius.circular(4)));
    final cut = Path()
      ..addOval(Rect.fromCircle(center: Offset(0, size.height / 2), radius: 8))
      ..addOval(Rect.fromCircle(center: Offset(size.width, size.height / 2), radius: 8));
    return Path.combine(PathOperation.difference, outer, cut);
  }
  @override
  bool shouldReclip(covariant CustomClipper<Path> oldClipper) => false;
}

class ThinkingPill extends StatefulWidget {
  final String label;
  final String body;
  final AppTheme theme;
  const ThinkingPill({required this.label, this.body = '', this.theme = AppTheme.kDefault});
  @override
  State<ThinkingPill> createState() => ThinkingPillState();
}

class ThinkingPillState extends State<ThinkingPill> {
  bool _open = false;
  @override
  Widget build(BuildContext context) {
    final t = widget.theme;
    final bg = t.isWard ? const Color(0xFFA9B8AE) : t.paper2;
    final fg = t.isWard ? const Color(0xFF2A1A1D) : t.soft;
    final border = t.isWard ? const Color(0xFF2A1A1D).withValues(alpha: 0.55) : t.line;
    final hasBody = widget.body.trim().isNotEmpty;
    final pill = GestureDetector(
      onTap: hasBody ? () => setState(() => _open = !_open) : null,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
        decoration: BoxDecoration(
          color: bg,
          borderRadius: BorderRadius.circular(999),
          border: Border.all(color: border, width: t.isWard ? 1.5 : 1),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(widget.label, style: TextStyle(fontSize: 13, color: fg, letterSpacing: 0.2)),
            if (hasBody)
              Padding(
                padding: const EdgeInsets.only(left: 4),
                child: Icon(_open ? Icons.keyboard_arrow_up_rounded : Icons.keyboard_arrow_down_rounded, size: 16, color: fg),
              ),
          ],
        ),
      ),
    );
    if (!_open || !hasBody) return pill;
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        pill,
        Container(
          margin: const EdgeInsets.only(top: 4),
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
          decoration: BoxDecoration(
            color: t.isWard ? const Color(0xFFF4EEE6) : t.paper2,
            border: Border(left: BorderSide(color: t.accent, width: 4)),
          ),
          child: Text(widget.body, style: TextStyle(fontSize: 12, height: 1.7, color: t.ink)),
        ),
      ],
    );
  }
}

class OldTimeMark extends StatelessWidget {
  final String text;
  final AppTheme theme;
  const OldTimeMark(this.text, {super.key, this.theme = AppTheme.kDefault});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 10),
      child: Center(
        child: Text(text, style: TextStyle(fontSize: 11, color: theme.soft, letterSpacing: 0.4)),
      ),
    );
  }
}

String timeMarkText(int? ms, int? prevMs, String? prevDay) {
  if (ms == null) return '';
  final d = DateTime.fromMillisecondsSinceEpoch(ms);
  final hm = '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
  return dayOf(ms) != prevDay ? '${d.month}.${d.day.toString().padLeft(2, '0')} $hm' : hm;
}

bool needTimeMark(int? ms, int? prevMs, String? prevDay) {
  if (ms == null) return false;
  if (prevMs == null || dayOf(ms) != prevDay) return true;
  return ms - prevMs >= 5 * 60 * 1000;
}

String dayOf(int? ms) {
  if (ms == null) return '';
  final d = DateTime.fromMillisecondsSinceEpoch(ms);
  return '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';
}

class HtmlCard extends StatelessWidget {
  final String code;
  final String fileName;
  final VoidCallback onTap;
  const HtmlCard({super.key, required this.code, required this.fileName, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final kb = (code.codeUnits.length / 1024);
    final kbTxt = kb < 1 ? '<1 KB' : '${kb.round()} KB';
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(10),
      child: Container(
        margin: const EdgeInsets.only(top: 6, bottom: 2),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        decoration: BoxDecoration(
          color: const Color(0x0B000000),
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: OldColors.line),
        ),
        child: Row(
          children: [
            Container(
              width: 38,
              height: 38,
              alignment: Alignment.center,
              decoration: BoxDecoration(color: const Color(0xFF2F80FF), borderRadius: BorderRadius.circular(9)),
              child: const Text('</>', style: TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.bold, fontFamily: 'monospace')),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(fileName, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: OldColors.ink)),
                  const SizedBox(height: 2),
                  Text('$kbTxt · 点击打开', style: const TextStyle(fontSize: 11, color: OldColors.soft)),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class ModelRequestTile extends StatelessWidget {
  final Map<String, dynamic> info;
  final AppTheme theme;
  const ModelRequestTile({super.key, required this.info, this.theme = AppTheme.kDefault});

  @override
  Widget build(BuildContext context) {
    final mems = info['recalledMemories'] is List ? (info['recalledMemories'] as List) : const [];
    final hits = info['historyHits'] is List ? (info['historyHits'] as List) : const [];
    return GestureDetector(
      onTap: () => _open(context),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
        decoration: BoxDecoration(
          color: theme.paper2,
          borderRadius: BorderRadius.circular(999),
          border: Border.all(color: theme.line),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.bug_report_outlined, size: 14, color: theme.soft),
            const SizedBox(width: 4),
            Text('查看模型请求 · 记忆${mems.length}条 · 原文${hits.length}条', style: TextStyle(fontSize: 11, color: theme.soft)),
          ],
        ),
      ),
    );
  }

  void _open(BuildContext context) {
    final sys = (info['system'] ?? '').toString();
    final msgs = info['messages'] is List ? (info['messages'] as List) : const [];
    final mems = info['recalledMemories'] is List ? (info['recalledMemories'] as List) : const [];
    final hits = info['historyHits'] is List ? (info['historyHits'] as List) : const [];
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: const Color(0xFFFFFBF5),
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(18))),
      builder: (ctx) {
        return SafeArea(
          top: false,
          child: SizedBox(
            height: MediaQuery.of(ctx).size.height * 0.86,
            child: Column(
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 12, 8, 8),
                  child: Row(
                    children: [
                      const Expanded(child: Text('本次实际发给模型的内容', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: Color(0xFF3A342D)))),
                      IconButton(onPressed: () => Navigator.pop(ctx), icon: const Icon(Icons.close_rounded), tooltip: '关闭'),
                    ],
                  ),
                ),
                Expanded(
                  child: ListView(
                    padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
                    children: [
                      _sectionTitle('召回记忆（${mems.length} 条）'),
                      if (mems.isEmpty) const Text('本次没有召回记忆。', style: TextStyle(fontSize: 12, color: Color(0xFF8A7A66))),
                      for (final m in mems)
                        if (m is Map)
                          Container(
                            margin: const EdgeInsets.only(bottom: 8),
                            padding: const EdgeInsets.all(10),
                            decoration: BoxDecoration(color: const Color(0xFFF4F0EA), borderRadius: BorderRadius.circular(10), border: Border.all(color: const Color(0x1F3A342D))),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text('${m['title'] ?? ''}', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: Color(0xFF3A342D))),
                                if ((m['body'] ?? '').toString().trim().isNotEmpty) Padding(padding: const EdgeInsets.only(top: 4), child: SelectableText('${m['body']}', style: const TextStyle(fontSize: 12, height: 1.5, color: Color(0xFF5A5048)))),
                                Padding(padding: const EdgeInsets.only(top: 4), child: Text('owner=${m['owner'] ?? ''} · kind=${m['kind'] ?? ''} · id=${m['id'] ?? ''}', style: const TextStyle(fontSize: 10, color: Color(0xFF8A7A66)))),
                              ],
                            ),
                          ),
                      const SizedBox(height: 8),
                      _sectionTitle('聊天原文召回（${hits.length} 条）'),
                      if (hits.isEmpty) const Text('本次没有搜到聊天原文片段。', style: TextStyle(fontSize: 12, color: Color(0xFF8A7A66))),
                      for (final h in hits)
                        if (h is Map)
                          Container(
                            margin: const EdgeInsets.only(bottom: 8),
                            padding: const EdgeInsets.all(10),
                            decoration: BoxDecoration(color: const Color(0xFFF4F0EA), borderRadius: BorderRadius.circular(10), border: Border.all(color: const Color(0x1F3A342D))),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text('第${h['index']}条 · ${h['role']}', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: Color(0xFF8A7A66))),
                                const SizedBox(height: 3),
                                SelectableText('${h['text'] ?? ''}', style: const TextStyle(fontSize: 12, height: 1.5, color: Color(0xFF5A5048))),
                              ],
                            ),
                          ),
                      const SizedBox(height: 8),
                      _sectionTitle('实际发送的完整 messages（${msgs.length} 条）'),
                      if (sys.isNotEmpty) _messageCard('system（system prompt 全文）', sys),
                      for (var i = 0; i < msgs.length; i++)
                        if (msgs[i] is Map)
                          Builder(builder: (_) {
                            final m = msgs[i] as Map;
                            final c = m['content'];
                            final text = c is String ? c : jsonEncode(c);
                            return _messageCard('[${i + 1}] ${m['role'] ?? ''}', text);
                          }),
                    ],
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _sectionTitle(String s) => Padding(
        padding: const EdgeInsets.only(top: 10, bottom: 6),
        child: Text(s, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: Color(0xFF8A7A66))),
      );

  String _foldBase64(String s) {
    return s.replaceAllMapped(RegExp(r'data:image/[^;,"]+;base64,[A-Za-z0-9+/=]+'), (m) {
      final raw = m.group(0) ?? '';
      final k = raw.indexOf('base64,');
      final head = k >= 0 ? raw.substring(0, k + 7) : 'data:image/...;base64,';
      return '$head…[图片base64已折叠，共${raw.length}字符；实际发送未省略]';
    });
  }

  Widget _messageCard(String title, String body) => Container(
        margin: const EdgeInsets.only(bottom: 8),
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(color: const Color(0xFFFFFFFF), borderRadius: BorderRadius.circular(10), border: Border.all(color: const Color(0x1F3A342D))),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(title, style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: Color(0xFF8A7A66))),
            const SizedBox(height: 5),
            SelectableText(_foldBase64(body), style: const TextStyle(fontSize: 11.5, height: 1.45, fontFamily: 'monospace', color: Color(0xFF3A342D))),
          ],
        ),
      );
}

class TokenUsageBadge extends StatelessWidget {
  final Map<String, dynamic> info;
  final AppTheme theme;
  const TokenUsageBadge({super.key, required this.info, this.theme = AppTheme.kDefault});

  @override
  Widget build(BuildContext context) {
    final p = (info['prompt'] as num?)?.toInt() ?? 0;
    final c = (info['completion'] as num?)?.toInt() ?? 0;
    final t = (info['total'] as num?)?.toInt() ?? (p + c);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(
        color: theme.paper2,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: theme.line),
      ),
      child: Text('Token 输入 $p · 输出 $c · 合计 $t', style: TextStyle(fontSize: 11, color: theme.soft)),
    );
  }
}


class _BlueprintDrawnBorder extends StatefulWidget {
  final AppTheme theme;
  final Widget child;
  const _BlueprintDrawnBorder({required this.theme, required this.child});
  @override
  State<_BlueprintDrawnBorder> createState() => _BlueprintDrawnBorderState();
}

class _BlueprintDrawnBorderState extends State<_BlueprintDrawnBorder> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 400))..forward();
  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }
  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _c,
      child: widget.child,
      builder: (_, child) => CustomPaint(
        foregroundPainter: _BlueprintDrawPainter(
          color: widget.theme.isBlue && widget.theme.dark ? widget.theme.accent : widget.theme.accent,
          progress: Curves.easeOutCubic.transform(_c.value),
          cutCorner: 8,
        ),
        child: child,
      ),
    );
  }
}

class _BlueprintDrawPainter extends CustomPainter {
  final Color color;
  final double progress;
  final double cutCorner;
  _BlueprintDrawPainter({required this.color, required this.progress, required this.cutCorner});
  @override
  void paint(Canvas canvas, Size size) {
    final path = Path()
      ..moveTo(0, 0)
      ..lineTo(size.width - cutCorner, 0)
      ..lineTo(size.width, cutCorner)
      ..lineTo(size.width, size.height)
      ..lineTo(0, size.height)
      ..close();
    final metric = path.computeMetrics().first;
    final partial = metric.extractPath(0, metric.length * progress.clamp(0.0, 1.0));
    canvas.drawPath(
      partial,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.2
        ..strokeJoin = StrokeJoin.miter
        ..color = color,
    );
  }
  @override
  bool shouldRepaint(covariant _BlueprintDrawPainter old) =>
      old.progress != progress || old.color != color || old.cutCorner != cutCorner;
}

class _BlueprintAvatarTap extends StatefulWidget {
  final Color color;
  final Widget child;
  const _BlueprintAvatarTap({required this.color, required this.child});
  @override
  State<_BlueprintAvatarTap> createState() => _BlueprintAvatarTapState();
}

class _BlueprintAvatarTapState extends State<_BlueprintAvatarTap> {
  int _quarter = 0;
  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: () => setState(() => _quarter++),
      child: Stack(
        clipBehavior: Clip.none,
        children: [
          widget.child,
          Positioned(
            right: -5,
            top: -4,
            child: AnimatedRotation(
              turns: _quarter / 4,
              duration: const Duration(milliseconds: 260),
              curve: Curves.easeOut,
              child: CustomPaint(
                size: const Size(12, 12),
                painter: _BlueprintCrossPainter(widget.color),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _BlueprintCrossPainter extends CustomPainter {
  final Color color;
  _BlueprintCrossPainter(this.color);
  @override
  void paint(Canvas canvas, Size size) {
    final p = Paint()
      ..color = color
      ..strokeWidth = 1.2
      ..strokeCap = StrokeCap.square;
    final c = size.center(Offset.zero);
    canvas.drawLine(Offset(c.dx, 1), Offset(c.dx, size.height - 1), p);
    canvas.drawLine(Offset(1, c.dy), Offset(size.width - 1, c.dy), p);
  }
  @override
  bool shouldRepaint(covariant _BlueprintCrossPainter old) => old.color != color;
}
