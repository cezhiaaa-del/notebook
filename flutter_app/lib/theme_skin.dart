import 'dart:math' as math;
import 'dart:ui' as ui;
import 'package:flutter/material.dart';
import 'theme.dart';

String themeTitlePrefix(AppTheme t) {
  if (t.isPink) return '♡ ';
  if (t.isBlue) return '—— ';
  if (t.isTicket) return '★ ';
  return '';
}

String themeTitleSuffix(AppTheme t) {
  if (t.isPink) return ' ♡';
  if (t.isBlue) return ' ——';
  if (t.isGreen) return ' ❧';
  if (t.isTicket) return ' ★';
  return '';
}

class ThemeBackdrop extends StatefulWidget {
  final AppTheme theme;
  final bool animate;
  final double parallax;
  const ThemeBackdrop({super.key, required this.theme, this.animate = true, this.parallax = 0});

  @override
  State<ThemeBackdrop> createState() => _ThemeBackdropState();
}

class _ThemeBackdropState extends State<ThemeBackdrop> with SingleTickerProviderStateMixin {
  late final AnimationController _c;

  @override
  void initState() {
    super.initState();
    _c = AnimationController(vsync: this, duration: const Duration(seconds: 40));
    if (widget.animate) _c.repeat();
  }

  @override
  void didUpdateWidget(covariant ThemeBackdrop oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.animate && !_c.isAnimating) {
      _c.repeat();
    } else if (!widget.animate && _c.isAnimating) {
      _c.stop();
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return IgnorePointer(
      child: AnimatedBuilder(
        animation: _c,
        builder: (_, __) => CustomPaint(
          painter: _SkinPainter(widget.theme, _c.value, widget.parallax),
          child: const SizedBox.expand(),
        ),
      ),
    );
  }
}

class _SkinPainter extends CustomPainter {
  final AppTheme t;
  final double v;
  final double parallax;
  _SkinPainter(this.t, this.v, [this.parallax = 0]);

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width;
    final h = size.height;
    if (t.isPearl) {
      _pearl(canvas, w, h);
    } else if (t.isPink) {
      _pink(canvas, w, h);
    } else if (t.isBlue) {
      _blue(canvas, w, h, parallax);
    } else if (t.isGreen) {
      _green(canvas, w, h);
    } else if (t.isVinyl) {
      _vinyl(canvas, w, h);
    } else if (t.isPaper) {
      _paper(canvas, w, h);
    } else if (t.isTicket) {
      _ticket(canvas, w, h);
    } else if (t.isWard) {
      _ward(canvas, w, h);
    } else if (t.isNight) {
      _night(canvas, w, h);
    } else {
      _day(canvas, w, h);
    }
  }

  void _day(Canvas canvas, double w, double h) {
    final dx = math.sin(v * math.pi * 2) * w * 0.08;
    final dy = math.sin(v * math.pi * 2 + 1) * h * 0.05;
    final paint = Paint()
      ..shader = ui.Gradient.radial(
        Offset(w * 0.12 + dx, h * 0.06 + dy), w * 0.75,
        [const Color(0x22FFCEA0), const Color(0x00FFCEA0)],
      );
    canvas.drawRect(Rect.fromLTWH(0, 0, w, h), paint);
  }

  void _pearl(Canvas canvas, double w, double h) {
    canvas.drawRect(Rect.fromLTWH(0, 0, w, h), Paint()..color = const Color(0xFFE4E5E7));
    final blobs = <List<dynamic>>[
      [Offset(w * 0.14, h * 0.16), w * 0.42, const Color(0xFFF7F6F3)],
      [Offset(w * 0.86, h * 0.20), w * 0.36, const Color(0xFFE9DCC6)],
      [Offset(w * 0.18, h * 0.80), w * 0.44, const Color(0xFFC9D6DF)],
      [Offset(w * 0.84, h * 0.78), w * 0.40, const Color(0xFFD3CEC8)],
      [Offset(w * 0.52, h * 0.48), w * 0.30, const Color(0xFFF7F6F3)],
    ];
    for (final b in blobs) {
      final c = b[2] as Color;
      final paint = Paint()
        ..shader = ui.Gradient.radial(
          b[0] as Offset,
          b[1] as double,
          [c.withValues(alpha: 0.72), c.withValues(alpha: 0.42), c.withValues(alpha: 0.0)],
          const [0.0, 0.58, 1.0],
        );
      canvas.drawRect(Rect.fromLTWH(0, 0, w, h), paint);
    }
  }

  void _night(Canvas canvas, double w, double h) {
    final x1 = w * 0.22 + math.sin(v * math.pi * 2) * w * 0.04;
    final y1 = h * 0.18 + math.cos(v * math.pi * 2) * h * 0.03;
    final p1 = Paint()
      ..shader = ui.Gradient.radial(
        Offset(x1, y1), w * 0.55,
        [const Color(0x229DB4D0), const Color(0x009DB4D0)],
      );
    canvas.drawRect(Rect.fromLTWH(0, 0, w, h), p1);
    final x2 = w * 0.78 + math.cos(v * math.pi * 2 + 1) * w * 0.04;
    final y2 = h * 0.74 + math.sin(v * math.pi * 2 + 1) * h * 0.03;
    final p2 = Paint()
      ..shader = ui.Gradient.radial(
        Offset(x2, y2), w * 0.5,
        [const Color(0x22B8A4E8), const Color(0x00B8A4E8)],
      );
    canvas.drawRect(Rect.fromLTWH(0, 0, w, h), p2);
    final star = Paint()..color = const Color(0x55E8EAF0);
    final rnd = math.Random(17);
    for (var i = 0; i < 18; i++) {
      final sx = rnd.nextDouble() * w;
      final sy = rnd.nextDouble() * h;
      final tw = 0.35 + 0.65 * ((math.sin(v * math.pi * 2 * 3 + i) + 1) / 2);
      canvas.drawCircle(Offset(sx, sy), 0.9 + (i % 3) * 0.35, star..color = const Color(0xFFE8EAF0).withValues(alpha: 0.16 * tw));
    }
  }

  void _pink(Canvas canvas, double w, double h) {
    final wave = Paint()
      ..color = Colors.white.withValues(alpha: 0.52)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2;
    for (var row = 0; row < 3; row++) {
      final y = h - 50 + row * 16.0;
      final path = Path()..moveTo(0, y);
      for (double x = 0; x < w + 52; x += 52) {
        path.quadraticBezierTo(x + 26, y - 18, x + 52, y);
      }
      canvas.drawPath(path, wave);
    }
    final heartPaint = Paint()..color = const Color(0xFFC98A94).withValues(alpha: 0.12);
    for (var i = 0; i < 5; i++) {
      final phase = (v + i * 0.21) % 1.0;
      final x = w * (0.12 + i * 0.19) + math.sin((phase + i) * math.pi * 2) * 16;
      final y = h - phase * (h * 0.75) - 18;
      canvas.save();
      canvas.translate(x, y);
      canvas.rotate((i - 2) * 0.18);
      canvas.drawPath(_heartPath(0, 0, 7 + (i % 2) * 3), heartPaint);
      canvas.restore();
    }
  }

  void _blue(Canvas canvas, double w, double h, [double parallax = 0]) {
    final paint = Paint()
      ..color = const Color(0xFF4F6F8F).withValues(alpha: 0.09)
      ..strokeWidth = 1;
    final off = ((v * 24 + parallax * 0.3) % 24 + 24) % 24;
    for (double x = -24 + off; x < w + 24; x += 24) {
      canvas.drawLine(Offset(x, 0), Offset(x, h), paint);
    }
    for (double y = -24 + off; y < h + 24; y += 24) {
      canvas.drawLine(Offset(0, y), Offset(w, y), paint);
    }
  }

  void _green(Canvas canvas, double w, double h) {
    final grid = Paint()
      ..color = const Color(0xFF6E9160).withValues(alpha: 0.055)
      ..strokeWidth = 1;
    for (double x = 0; x < w; x += 24) {
      canvas.drawLine(Offset(x, 0), Offset(x, h), grid);
    }
    for (double y = 0; y < h; y += 24) {
      canvas.drawLine(Offset(0, y), Offset(w, y), grid);
    }
    final leaf = Paint()
      ..color = const Color(0xFF7A8F5C).withValues(alpha: 0.22)
      ..style = PaintingStyle.fill;
    final stem = Paint()
      ..color = const Color(0xFF7A8F5C).withValues(alpha: 0.28)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.2;
    _vine(canvas, 0, 0, 1, 1, stem, leaf);
    _vine(canvas, w, 0, -1, 1, stem, leaf);
    _vine(canvas, 0, h, 1, -1, stem, leaf);
    _vine(canvas, w, h, -1, -1, stem, leaf);
    for (var i = 0; i < 2; i++) {
      final ph = (v * 1.0 + i * 0.5) % 1.0;
      final x = w * (i == 0 ? 0.14 : 0.8) + math.sin(ph * math.pi * 4) * 22;
      final y = h * ph - 16;
      canvas.save();
      canvas.translate(x, y);
      canvas.rotate(ph * math.pi * 2 + i);
      canvas.drawPath(_leafPath(0, 0, 10), Paint()..color = const Color(0xFFA8BE8A).withValues(alpha: 0.23 * math.sin(ph * math.pi)));
      canvas.restore();
    }
  }

  void _vinyl(Canvas canvas, double w, double h) {
    final center = Offset(w * 1.16, h * 1.08);
    final groove = Paint()
      ..color = const Color(0xFFC9A96E).withValues(alpha: 0.09)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1;
    final maxR = w * 1.75;
    for (double r = 20; r < maxR; r += 13) {
      canvas.drawCircle(center, r, groove);
    }
    final rot = v * math.pi * 2;
    canvas.save();
    canvas.translate(center.dx, center.dy);
    canvas.rotate(rot);
    final sheen = Paint()
      ..shader = ui.Gradient.linear(
        Offset(-maxR, 0), Offset(maxR, 0),
        [const Color(0x00C9A96E), const Color(0x1AC9A96E), const Color(0x00C9A96E)],
      );
    canvas.drawRect(Rect.fromLTWH(-maxR, -maxR, maxR * 2, maxR * 2), sheen);
    canvas.restore();
    final dot = Paint()..color = const Color(0xFFC9A96E).withValues(alpha: 0.10);
    for (double x = 11; x < w; x += 22) {
      for (double y = 11; y < h; y += 22) {
        canvas.drawCircle(Offset(x, y), 1.15, dot);
      }
    }
  }

  void _paper(Canvas canvas, double w, double h) {
    final line = Paint()
      ..color = const Color(0xFF1F2A3A).withValues(alpha: 0.055)
      ..strokeWidth = 1;
    for (double y = 32; y < h; y += 32) {
      canvas.drawLine(Offset(0, y), Offset(w, y), line);
    }
    final margin = Paint()
      ..color = const Color(0xFFB5483A).withValues(alpha: 0.13)
      ..strokeWidth = 1;
    canvas.drawLine(const Offset(28, 0), Offset(28, h), margin);
    final grain = Paint()..color = const Color(0xFF1F2A3A).withValues(alpha: 0.05);
    final rnd = math.Random(23);
    for (var i = 0; i < 140; i++) {
      canvas.drawCircle(Offset(rnd.nextDouble() * w, rnd.nextDouble() * h), 0.55, grain);
    }
  }

  void _ticket(Canvas canvas, double w, double h) {
    final stripe = Paint()
      ..color = Colors.black.withValues(alpha: 0.16)
      ..strokeWidth = 1;
    for (double x = 0; x < w; x += 9) {
      canvas.drawLine(Offset(x, 0), Offset(x, h), stripe);
    }
    final glow = Paint()
      ..shader = ui.Gradient.linear(
        Offset(0, 0), Offset(0, h * 0.5),
        [const Color(0x225A1F26), const Color(0x005A1F26)],
      );
    canvas.drawRect(Rect.fromLTWH(0, 0, w, h * 0.5), glow);
    final dust = Paint()..color = const Color(0xFFD8B66A).withValues(alpha: 0.16);
    final rnd = math.Random(31);
    for (var i = 0; i < 28; i++) {
      final x = rnd.nextDouble() * w;
      final y = (rnd.nextDouble() + v * 0.15) % 1.0 * h;
      canvas.drawCircle(Offset(x, y), 0.8, dust);
    }
  }

  void _ward(Canvas canvas, double w, double h) {
    final grid = Paint()
      ..color = Colors.black.withValues(alpha: 0.025)
      ..strokeWidth = 1;
    for (double x = 0; x < w; x += 3) {
      canvas.drawLine(Offset(x, 0), Offset(x, h), grid);
    }
    for (double y = 0; y < h; y += 3) {
      canvas.drawLine(Offset(0, y), Offset(w, y), grid);
    }
    final vignette = Paint()
      ..shader = ui.Gradient.radial(
        Offset(w, h), w * 0.72,
        [const Color(0x267A1722), const Color(0x007A1722)],
      );
    canvas.drawRect(Rect.fromLTWH(0, 0, w, h), vignette);
    for (var i = 0; i < 3; i++) {
      final ph = (v * 2.2 + i * 0.37) % 1.0;
      final x = w * (0.16 + i * 0.29);
      final y = h * ph - 12;
      final drip = Paint()..color = const Color(0xFFB3202F).withValues(alpha: 0.24 * (1 - ph));
      canvas.drawRRect(RRect.fromRectAndRadius(Rect.fromLTWH(x, y, 5, 22), const Radius.circular(3)), drip);
      canvas.drawCircle(Offset(x + 2.5, y + 24), 5, drip);
    }
  }

  Path _heartPath(double cx, double cy, double r) {
    final p = Path()..moveTo(cx, cy + r * 0.35);
    p.cubicTo(cx - r * 1.2, cy - r * 0.55, cx - r * 0.55, cy - r * 1.25, cx, cy - r * 0.55);
    p.cubicTo(cx + r * 0.55, cy - r * 1.25, cx + r * 1.2, cy - r * 0.55, cx, cy + r * 0.35);
    p.close();
    return p;
  }

  Path _leafPath(double cx, double cy, double r) {
    final p = Path()..moveTo(cx, cy - r);
    p.quadraticBezierTo(cx + r, cy - r * 0.2, cx, cy + r);
    p.quadraticBezierTo(cx - r, cy - r * 0.2, cx, cy - r);
    p.close();
    return p;
  }

  void _vine(Canvas canvas, double x, double y, double sx, double sy, Paint stem, Paint leaf) {
    final p = Path()..moveTo(x + sx * 4, y + sy * 86);
    p.cubicTo(x + sx * 26, y + sy * 70, x + sx * 34, y + sy * 52, x + sx * 40, y + sy * 30);
    canvas.drawPath(p, stem);
    final pts = [
      [22.0, 66.0, 8.0],
      [30.0, 50.0, 8.5],
      [34.0, 34.0, 7.0],
    ];
    for (final q in pts) {
      canvas.save();
      canvas.translate(x + sx * q[0], y + sy * q[1]);
      canvas.rotate(sx * 0.55);
      canvas.drawPath(_leafPath(0, 0, q[2]), leaf);
      canvas.restore();
    }
  }

  @override
  bool shouldRepaint(covariant _SkinPainter oldDelegate) => oldDelegate.t.id != t.id || oldDelegate.v != v;
}

class WardEcg extends StatefulWidget {
  final AppTheme theme;
  final bool animate;
  const WardEcg({super.key, required this.theme, this.animate = true});
  @override
  State<WardEcg> createState() => _WardEcgState();
}

class _WardEcgState extends State<WardEcg> with SingleTickerProviderStateMixin {
  late final AnimationController _c;
  @override
  void initState() {
    super.initState();
    _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 2600));
    if (widget.animate) _c.repeat();
  }
  @override
  void didUpdateWidget(covariant WardEcg oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.animate && !_c.isAnimating) _c.repeat();
    if (!widget.animate && _c.isAnimating) _c.stop();
  }
  @override
  void dispose() { _c.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) {
    return IgnorePointer(
      child: AnimatedBuilder(
        animation: _c,
        builder: (_, __) => CustomPaint(painter: _EcgPainter(widget.theme, _c.value), child: const SizedBox.expand()),
      ),
    );
  }
}

class _EcgPainter extends CustomPainter {
  final AppTheme t;
  final double v;
  _EcgPainter(this.t, this.v);
  @override
  void paint(Canvas canvas, Size size) {
    canvas.save();
    canvas.clipRect(Offset.zero & size);
    final w = size.width;
    final h = size.height;
    final paint = Paint()
      ..color = t.accent
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.7
      ..strokeJoin = StrokeJoin.round;
    final off = -(v * 100) % 100;
    for (var x = off - 100; x < w + 100; x += 100) {
      final p = Path();
      final base = h * 0.52;
      p.moveTo(x, base);
      p.lineTo(x + 28, base);
      p.lineTo(x + 35, base - h * 0.32);
      p.lineTo(x + 41, base + h * 0.38);
      p.lineTo(x + 46, base);
      p.lineTo(x + 63, base);
      p.lineTo(x + 67, base - h * 0.1);
      p.lineTo(x + 71, base);
      p.lineTo(x + 100, base);
      canvas.drawPath(p, paint);
    }
    canvas.restore();
  }
  @override
  bool shouldRepaint(covariant _EcgPainter oldDelegate) => oldDelegate.v != v || oldDelegate.t.id != t.id;
}

/// 顶部栏底部装饰：票根锯齿 / 黑胶双线 / 信纸虚线
class ThemeTopEdge extends StatelessWidget {
  final AppTheme theme;
  const ThemeTopEdge({super.key, required this.theme});
  @override
  Widget build(BuildContext context) {
    if (!(theme.isTicket || theme.isVinyl || theme.isPaper)) return const SizedBox.shrink();
    return IgnorePointer(child: CustomPaint(painter: _EdgePainter(theme), child: const SizedBox.expand()));
  }
}

class _EdgePainter extends CustomPainter {
  final AppTheme t;
  _EdgePainter(this.t);
  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width;
    final h = size.height;
    if (t.isTicket) {
      final line = Paint()
        ..color = t.accent.withValues(alpha: 0.8)
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.1;
      final fill = Paint()..color = t.bg;
      final path = Path()..moveTo(0, h - 10)..lineTo(w, h - 10);
      for (double x = 0; x < w; x += 24) {
        path.quadraticBezierTo(x + 6, h - 1.5, x + 12, h - 10);
        path.quadraticBezierTo(x + 18, h - 1.5, x + 24, h - 10);
      }
      path..lineTo(w, h)..lineTo(0, h)..close();
      canvas.drawPath(path, fill);
      canvas.drawPath(path, line);
    } else if (t.isVinyl) {
      final p = Paint()
        ..color = t.accent.withValues(alpha: 0.55)
        ..strokeWidth = 1;
      canvas.drawLine(Offset(0, h - 4), Offset(w, h - 4), p);
      p.color = t.accent.withValues(alpha: 0.18);
      canvas.drawLine(Offset(0, h - 8), Offset(w, h - 8), p);
    } else if (t.isPaper) {
      final p = Paint()
        ..color = t.ink.withValues(alpha: 0.25)
        ..strokeWidth = 1;
      for (double x = 0; x < w; x += 9) {
        canvas.drawLine(Offset(x, h - 4), Offset(x + 5, h - 4), p);
      }
    }
  }
  @override
  bool shouldRepaint(covariant _EdgePainter oldDelegate) => oldDelegate.t.id != t.id;
}

/// 换主题时的一次性扩散光圈
class ThemeSwitchBurst extends StatefulWidget {
  final AppTheme theme;
  final bool animate;
  const ThemeSwitchBurst({super.key, required this.theme, this.animate = true});
  @override
  State<ThemeSwitchBurst> createState() => _ThemeSwitchBurstState();
}

class _ThemeSwitchBurstState extends State<ThemeSwitchBurst> with SingleTickerProviderStateMixin {
  late final AnimationController _c;
  @override
  void initState() {
    super.initState();
    _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 520));
    if (widget.animate) _c.forward(from: 0);
  }
  @override
  void dispose() { _c.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) {
    return IgnorePointer(
      child: AnimatedBuilder(
        animation: _c,
        builder: (_, __) => CustomPaint(painter: _BurstPainter(widget.theme, _c.value), child: const SizedBox.expand()),
      ),
    );
  }
}

class _BurstPainter extends CustomPainter {
  final AppTheme t;
  final double v;
  _BurstPainter(this.t, this.v);
  @override
  void paint(Canvas canvas, Size size) {
    if (v <= 0 || v >= 1) return;
    final center = Offset(size.width * 0.5, size.height * 0.42);
    final maxR = size.longestSide * 0.9;
    final r = 20 + maxR * Curves.easeOut.transform(v);
    final opacity = (1 - v) * 0.30;
    final paint = Paint()
      ..shader = ui.Gradient.radial(
        center, r,
        [t.accent.withValues(alpha: opacity), t.accent.withValues(alpha: 0)],
      );
    canvas.drawCircle(center, r, paint);
    final ring = Paint()
      ..color = t.accent.withValues(alpha: opacity * 1.8)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2;
    canvas.drawCircle(center, r * 0.72, ring);
  }
  @override
  bool shouldRepaint(covariant _BurstPainter oldDelegate) => oldDelegate.v != v || oldDelegate.t.id != t.id;
}

/// 病院甜心的圆角床头卡顶栏底图
class WardBarBackdrop extends StatelessWidget {
  final AppTheme theme;
  final double topPad;
  const WardBarBackdrop({super.key, required this.theme, this.topPad = 0});
  @override
  Widget build(BuildContext context) {
    return IgnorePointer(child: CustomPaint(painter: _WardBarPainter(theme, topPad), child: const SizedBox.expand()));
  }
}

class _WardBarPainter extends CustomPainter {
  final AppTheme t;
  final double topPad;
  _WardBarPainter(this.t, this.topPad);
  @override
  void paint(Canvas canvas, Size size) {
    final top = topPad + 6;
    final bottom = size.height - 6;
    final height = (bottom - top).clamp(0.0, size.height);
    final rect = RRect.fromRectAndRadius(
      Rect.fromLTWH(12, top, size.width - 24, height),
      const Radius.circular(10),
    );
    canvas.drawRRect(rect, Paint()..color = const Color(0xFFA9B8AE));
    final dash = Paint()
      ..color = const Color(0xFF2A1A1D).withValues(alpha: 0.42)
      ..strokeWidth = 1.4
      ..style = PaintingStyle.stroke;
    for (double x = 16; x < size.width - 28; x += 8) {
      canvas.drawLine(Offset(x, top + 1), Offset(x + 4, top + 1), dash);
      canvas.drawLine(Offset(x, bottom - 1), Offset(x + 4, bottom - 1), dash);
    }
    final notch = Paint()..color = t.bg;
    final midY = top + height * 0.45;
    canvas.drawCircle(Offset(15, midY), 5.5, notch);
    canvas.drawCircle(Offset(size.width - 15, midY), 5.5, notch);
    final ecgBg = Paint()..color = const Color(0xFF2A1A1D).withValues(alpha: 0.10);
    canvas.drawRect(Rect.fromLTWH(12, bottom - 24, size.width - 24, 20), ecgBg);
  }
  @override
  bool shouldRepaint(covariant _WardBarPainter oldDelegate) => oldDelegate.t.id != t.id || oldDelegate.topPad != topPad;
}


/// 珠光白主题的玻璃面板：白色 55% + 模糊 18 + 渐变细描边 + 左上白色高光。
class PearlGlass extends StatelessWidget {
  final AppTheme theme;
  final Widget child;
  final BorderRadius borderRadius;
  final bool drawBorder;
  const PearlGlass({
    super.key,
    required this.theme,
    required this.child,
    this.borderRadius = BorderRadius.zero,
    this.drawBorder = true,
  });

  @override
  Widget build(BuildContext context) {
    return ClipRRect(
      borderRadius: borderRadius,
      child: BackdropFilter(
        filter: ui.ImageFilter.blur(sigmaX: 24, sigmaY: 24),
        child: CustomPaint(
          painter: _PearlPanelPainter(drawBorder: drawBorder, radius: borderRadius),
          child: child,
        ),
      ),
    );
  }
}

class _PearlPanelPainter extends CustomPainter {
  final bool drawBorder;
  final BorderRadius radius;
  _PearlPanelPainter({required this.drawBorder, required this.radius});

  @override
  void paint(Canvas canvas, Size size) {
    final rect = Offset.zero & size;
    final rr = radius.toRRect(rect);
    canvas.save();
    canvas.clipRRect(rr);
    canvas.drawRect(rect, Paint()..color = const Color(0x59FFFFFF));
    final hiRect = Rect.fromLTWH(0, 0, size.width, size.height * 0.58);
    final highlight = Paint()
      ..shader = ui.Gradient.linear(
        Offset(0, 0),
        Offset(size.width, size.height * 0.58),
        [Colors.white.withValues(alpha: 0.30), Colors.white.withValues(alpha: 0.0)],
      );
    canvas.drawRect(hiRect, highlight);
    final rnd = math.Random(29);
    final grain = Paint()..style = PaintingStyle.fill;
    for (double y = 0; y < size.height; y += 3) {
      for (double x = 0; x < size.width; x += 3) {
        final v = rnd.nextDouble();
        if (v > 0.72) continue;
        grain.color = v > 0.36
            ? Colors.white.withValues(alpha: 0.03)
            : Colors.black.withValues(alpha: 0.03);
        canvas.drawCircle(Offset(x + rnd.nextDouble() * 2, y + rnd.nextDouble() * 2), 0.65, grain);
      }
    }
    canvas.restore();
    if (drawBorder) {
      final r = rect.deflate(0.6);
      final border = Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.2
        ..shader = const LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [
            Color(0xE6FFFFFF),
            Color(0x0FFFFFFF),
            Color(0x80FFFFFF),
          ],
          stops: [0.0, 0.52, 1.0],
        ).createShader(r);
      canvas.drawRRect(radius.toRRect(r), border);
    }
  }

  @override
  bool shouldRepaint(covariant _PearlPanelPainter old) =>
      old.drawBorder != drawBorder || old.radius != radius;
}


/// 珠光白悬浮胶囊：无整条底板，只有局部玻璃。
class PearlFloatingCapsule extends StatelessWidget {
  final Widget child;
  final BorderRadius borderRadius;
  const PearlFloatingCapsule({super.key, required this.child, this.borderRadius = const BorderRadius.all(Radius.circular(999))});

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: BoxDecoration(
        borderRadius: borderRadius,
        boxShadow: const [
          BoxShadow(color: Color(0x228C8782), blurRadius: 30, offset: Offset(0, 10), spreadRadius: 2),
        ],
      ),
      child: ClipRRect(
        borderRadius: borderRadius,
        child: BackdropFilter(
          filter: ui.ImageFilter.blur(sigmaX: 24, sigmaY: 24),
          child: Container(
            decoration: BoxDecoration(
              color: const Color(0x73FFFFFF),
              borderRadius: borderRadius,
              border: Border.all(color: const Color(0xE6FFFFFF), width: 1),
            ),
            child: child,
          ),
        ),
      ),
    );
  }
}
