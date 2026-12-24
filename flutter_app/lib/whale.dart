import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';

/// 悬浮鲸鱼（对齐旧页面 whale.js 的本体行为）：
///   - 显示 / 隐藏 / 最小化态
///   - 拖动位置持久化到 settings['whale'] = {x, y, mini, visible}
///   - 轻点回调（恢复最小化的通话）
class Whale {
  static const double sizeNormal = 64;
  static const double sizeMini = 44;
  static const double edge = 8;

  static Map<String, dynamic> cfgOf(Map<String, dynamic> settings) {
    final v = settings['whale'];
    if (v is Map) return Map<String, dynamic>.from(v);
    return <String, dynamic>{'x': 300.0, 'y': 500.0, 'mini': false, 'visible': false};
  }

  static void patch(Map<String, dynamic> settings, Map<String, dynamic> p) {
    final c = cfgOf(settings);
    c.addAll(p);
    settings['whale'] = c;
  }

  static bool visible(Map<String, dynamic> settings) => cfgOf(settings)['visible'] == true;
  static bool mini(Map<String, dynamic> settings) => cfgOf(settings)['mini'] == true;

  static double x(Map<String, dynamic> settings) {
    final v = cfgOf(settings)['x'];
    return v is num ? v.toDouble() : 300.0;
  }

  static double y(Map<String, dynamic> settings) {
    final v = cfgOf(settings)['y'];
    return v is num ? v.toDouble() : 500.0;
  }

  static double sizeOf(Map<String, dynamic> settings) => mini(settings) ? sizeMini : sizeNormal;

  /// 松手后吸到最近左右边
  static double snapX(double x, double screenW, double size) {
    final mid = screenW / 2;
    return x < mid ? edge : (screenW - size - edge);
  }

  /// 把位置限制在屏幕内（底部留出输入栏空间）
  static Offset clampPos(double x, double y, double screenW, double screenH, double size) {
    final maxX = (screenW - size).clamp(0.0, double.infinity);
    final maxY = (screenH - size - 96).clamp(0.0, double.infinity);
    return Offset(x.clamp(0.0, maxX), y.clamp(0.0, maxY));
  }

  // ── 小鲸鱼外形：圆身 + 尾鳍 + 喷水点 ──────────────────────────
  static Widget buildBody({required double size, required bool mini}) {
    return SizedBox(
      width: size,
      height: size,
      child: CustomPaint(painter: _WhalePainter(mini: mini)),
    );
  }
}

class _WhalePainter extends CustomPainter {
  final bool mini;
  _WhalePainter({required this.mini});

  @override
  void paint(Canvas canvas, Size sz) {
    final w = sz.width, h = sz.height;
    final body = Paint()
      ..shader = LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: const [Color(0xFF9FC6E8), Color(0xFF6D9BC4)],
      ).createShader(Rect.fromLTWH(0, 0, w, h));
    final belly = Paint()..color = const Color(0xFFF2F7FB);
    final ink = Paint()..color = const Color(0xFF3D4A5A);

    // 身体（偏下的椭圆）
    canvas.drawOval(Rect.fromLTWH(w * 0.10, h * 0.30, w * 0.80, h * 0.56), body);
    // 肚子
    canvas.drawOval(Rect.fromLTWH(w * 0.20, h * 0.52, w * 0.58, h * 0.30), belly);
    // 尾鳍
    final tail = Path()
      ..moveTo(w * 0.80, h * 0.56)
      ..lineTo(w * 0.99, h * 0.30)
      ..lineTo(w * 0.92, h * 0.62)
      ..lineTo(w * 0.99, h * 0.86)
      ..close();
    canvas.drawPath(tail, body);
    // 眼睛
    canvas.drawCircle(Offset(w * 0.30, h * 0.50), w * 0.035, ink);
    // 高光
    canvas.drawCircle(Offset(w * 0.28, h * 0.47), w * 0.012, Paint()..color = Colors.white);
    if (!mini) {
      // 喷水点（两滴小水珠）
      final drop = Paint()..color = const Color(0xFFBFDCF2);
      canvas.drawCircle(Offset(w * 0.46, h * 0.18), w * 0.030, drop);
      canvas.drawCircle(Offset(w * 0.57, h * 0.11), w * 0.022, drop);
    }
  }

  @override
  bool shouldRepaint(covariant _WhalePainter old) => old.mini != mini;
}
