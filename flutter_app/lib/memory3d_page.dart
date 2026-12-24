import 'dart:async';
import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'chat_store.dart';
import 'memory_repo.dart';
import 'theme.dart';

/// 记忆库 3D：对齐旧页面 www/memory.js（心形星云 + 顶部栏 + 卡片 + 模型设置）
class Memory3dPage extends StatefulWidget {
  final ChatStore store;
  final Map<String, double> layout;
  const Memory3dPage({super.key, required this.store, this.layout = const <String, double>{}});
  @override
  State<Memory3dPage> createState() => _Memory3dPageState();
}

class _Memory3dPageState extends State<Memory3dPage>
    with SingleTickerProviderStateMixin {
  late final AnimationController _tick = AnimationController(
    vsync: this,
    duration: const Duration(seconds: 60),
  )..repeat();

  double _yaw = 0;
  double _pitch = 0;
  double _zoom = 1.0;
  double _vy = 0;
  double _vp = 0;
  double _yaw0 = 0;
  double _pitch0 = 0;
  final List<_Dot> _dots = <_Dot>[];
  final List<List<List<double>>> _mesh = <List<List<double>>>[];
  final List<List<double>> _link = <List<double>>[];
  final List<List<double>> _dust = <List<double>>[];
  String _filter = 'all';
  bool _built = false;
  bool _spin = true;
  _Dot? _sel;
  String _hint = '拖动旋转 · 轻点查看';

  @override
  void dispose() {
    _tick.dispose();
    super.dispose();
  }

  static List<double> heartPt(double t) {
    final hx = 16 * math.pow(math.sin(t), 3) / 17;
    final hy = (13 * math.cos(t) -
            5 * math.cos(2 * t) -
            2 * math.cos(3 * t) -
            math.cos(4 * t)) /
        17;
    return [hx.toDouble(), hy.toDouble()];
  }

  void _build() {
    final list = widget.store.memories.where((m) => (m['status'] ?? '').toString() != 'superseded').toList();
    var show = list;
    if (list.length > 80) {
      show = list.toList()
        ..sort((a, b) {
          final pa = a['pinned'] == true, pb = b['pinned'] == true;
          if (pa != pb) return pa ? -1 : 1;
          final sa = (a['score'] as num? ?? 3).toDouble();
          final sb = (b['score'] as num? ?? 3).toDouble();
          if (sa != sb) return sb.compareTo(sa);
          return ((b['created'] as num? ?? 0) as num).compareTo(a['created'] as num? ?? 0);
        });
      show = show.take(80).toList();
    }
    // 旧页面：筛选不删点，只把不匹配的调暗到 0.15
    bool matches(Map<String, dynamic> m) => _filter == 'all' || (m['owner'] ?? 'user').toString() == _filter;
    const tw = 1.88;
    final minD = tw * 0.09;
    final minD2 = tw * 0.06;
    final coreR = tw * 0.118;
    final coreClear = tw * 0.185;
    const tipY = 0.92;
    final rnd = math.Random(7);

    final pts = <List<double>>[];
    final dots = <_Dot>[];
    final cores = show.where((m) => (m['kind'] ?? '') == 'core').toList();
    final dia = [
      [0.0, -coreR],
      [coreR, 0.0],
      [0.0, coreR],
      [-coreR, 0.0],
    ];
    for (var k = 0; k < cores.length; k++) {
      final dp = dia[k % 4];
      final p = [dp[0], dp[1], (rnd.nextDouble() * 2 - 1) * 0.03];
      pts.add(p);
      dots.add(_Dot(cores[k], p[0], p[1], p[2], rnd.nextDouble() * 6.283)
        ..dim = matches(cores[k]) ? 1.0 : 0.15);
    }

    bool far(List<double> p, double d) {
      for (final q in pts) {
        final dx = p[0] - q[0], dy = p[1] - q[1], dz = p[2] - q[2];
        if (dx * dx + dy * dy + dz * dz < d * d) return false;
      }
      return true;
    }

    List<double> cand() {
      final t = rnd.nextDouble() * 6.283185;
      final hp = heartPt(t);
      final surface = rnd.nextDouble() < 0.7;
      final c = surface ? (1 - rnd.nextDouble() * 0.06) : (0.15 + rnd.nextDouble() * 0.7);
      final x = hp[0] * c;
      final y = -(hp[1] * c);
      final rho = math.min(1.0, math.sqrt(hp[0] * hp[0] * 0.92 + hp[1] * hp[1] * 0.80)) * c;
      final z = (rnd.nextDouble() * 2 - 1) * 0.35 * math.sqrt(math.max(0, 1 - rho * rho));
      return [x, y, z];
    }

    var tipUsed = 0;
    final nowMs = DateTime.now().millisecondsSinceEpoch;
    bool isDormant(Map<String, dynamic> m) {
      if ((m['kind'] ?? '') == 'core') return false;
      final sc = (m['score'] as num? ?? 3).toInt();
      if (sc >= 5) return false;
      final half = sc == 4 ? 180 : (sc == 3 ? 60 : (sc == 2 ? 21 : 7));
      final lu = (m['lastUsed'] as num?)?.toInt() ?? (m['created'] as num?)?.toInt() ?? nowMs;
      final days = math.max(0.0, (nowMs - lu) / 86400000.0);
      final rec = math.pow(0.5, days / half).toDouble();
      return rec < 0.05 && ((m['recallCount'] as num? ?? 0).toInt() < 2) && sc <= 3 && m['pinned'] != true;
    }

    for (final m in show) {
      if ((m['kind'] ?? '') == 'core') continue;
      List<double>? ok;
      for (final dmin in [minD, minD2]) {
        for (var tr = 0; tr < 30; tr++) {
          var p = cand();
          if (p[1] > tipY && tipUsed >= 1) continue;
          if (cores.isNotEmpty && math.sqrt(p[0] * p[0] + p[1] * p[1]) < coreClear) continue;
          if ((m['owner'] ?? '') == 'shared') {
            p[0] = (rnd.nextDouble() * 2 - 1) * 0.20;
            p[2] = (rnd.nextDouble() * 2 - 1) * 0.35 * 0.8;
          }
          if (far(p, dmin)) {
            ok = p;
            break;
          }
        }
        if (ok != null) break;
      }
      ok ??= cand();
      if (ok[1] > tipY) tipUsed++;
      pts.add(ok);
      dots.add(_Dot(m, ok[0], ok[1], ok[2], rnd.nextDouble() * 6.283)
        ..dormant = isDormant(m)
        ..dim = matches(m) ? 1.0 : 0.15);
    }

    final mesh = <List<List<double>>>[];
    for (var li = 1; li <= 6; li++) {
      final u = li / 6;
      final ring = <List<double>>[];
      final ringB = <List<double>>[];
      for (var ai = 0; ai <= 48; ai++) {
        final at = ai / 48 * 6.283185;
        final hx = 16 * math.pow(math.sin(at), 3) / 17 * u;
        final hy = (13 * math.cos(at) -
                5 * math.cos(2 * at) -
                2 * math.cos(3 * at) -
                math.cos(4 * at)) /
            17 * u;
        final zz = 0.35 * math.sqrt(math.max(0, 1 - u * u));
        ring.add([hx.toDouble(), -hy.toDouble(), zz]);
        ringB.add([hx.toDouble(), -hy.toDouble(), -zz]);
      }
      mesh.add(ring);
      mesh.add(ringB);
    }
    for (var mi = 0; mi < 4; mi++) {
      final th = mi / 4 * 6.283185;
      final line = <List<double>>[];
      for (var vi = 0; vi <= 20; vi++) {
        final vv = vi / 20;
        final hx = 16 * math.pow(math.sin(th), 3) / 17 * vv;
        final hy = (13 * math.cos(th) -
                5 * math.cos(2 * th) -
                2 * math.cos(3 * th) -
                math.cos(4 * th)) /
            17 * vv;
        final zz = 0.35 * math.sqrt(math.max(0, 1 - vv * vv));
        line.add([hx.toDouble(), -hy.toDouble(), zz]);
      }
      mesh.add(line);
    }

    final link = <List<double>>[];
    for (var i = 0; i < dots.length; i++) {
      final arr = <List<double>>[];
      for (var j = 0; j < dots.length; j++) {
        if (i == j) continue;
        final dx = dots[i].x - dots[j].x;
        final dy = dots[i].y - dots[j].y;
        final dz = dots[i].z - dots[j].z;
        arr.add([dx * dx + dy * dy + dz * dz, j.toDouble()]);
      }
      arr.sort((a, b) => a[0].compareTo(b[0]));
      for (var k = 0; k < math.min(3, arr.length); k++) {
        if (arr[k][0] < 1.1) {
          link.add([i.toDouble(), arr[k][1], math.sqrt(arr[k][0])]);
        }
      }
    }
    link.sort((a, b) => a[2].compareTo(b[2]));

    final dust = <List<double>>[];
    for (var i = 0; i < 150; i++) {
      final du = rnd.nextDouble() * 2 - 1;
      final dth = rnd.nextDouble() * 6.283185;
      final drr = math.sqrt(math.max(0, 1 - du * du)) * (1.0 + rnd.nextDouble() * 0.2);
      final jx = (rnd.nextDouble() * 2 - 1) * 0.06;
      final jy = (rnd.nextDouble() * 2 - 1) * 0.06;
      dust.add([
        math.cos(dth) * drr + jx,
        du * 1.02 + jy,
        math.sin(dth) * drr,
      ]);
    }

    _dots
      ..clear()
      ..addAll(dots);
    _mesh
      ..clear()
      ..addAll(mesh);
    _link
      ..clear()
      ..addAll(link.take(100));
    _dust
      ..clear()
      ..addAll(dust);
    _built = true;
  }

  Future<void> _tidy() async {
    // 对齐旧页面「清理」：相似度去重 + 丢空
    final list = widget.store.memories;
    final r = MemoryRepo.mergeDupes(list);
    final empty = MemoryRepo.dropEmpty(list);
    await widget.store.saveMemories();
    if (!mounted) return;
    setState(() {
      _built = false;
      _sel = null;
      _hint = (r.removed + empty) > 0
          ? '已合并 ${r.groups} 组，减少 ${r.removed + empty} 条，现在 ${list.length} 条'
          : '没有重复的记忆';
    });
    Future<void>.delayed(const Duration(seconds: 3), () {
      if (mounted) setState(() => _hint = '拖动旋转 · 轻点查看');
    });
  }

  void _onPanStart(DragStartDetails d) {
    _yaw0 = _yaw;
    _pitch0 = _pitch;
    _spin = false;
  }

  void _onPanUpdate(DragUpdateDetails d) {
    _yaw = _yaw0 + d.delta.dx * 0.008;
    _pitch = (_pitch0 + d.delta.dy * 0.006).clamp(-1.25, 1.25);
  }

  void _onPanEnd(DragEndDetails d) {
    _spin = true;
  }

  void _onTapUp(TapUpDetails d) {
    _Dot? hit;
    var best = -9.0;
    for (final dot in _dots) {
      if (dot.a < 0.15) continue;
      if ((dot.px - d.localPosition.dx).abs() < math.max(24, dot.sz + 18) &&
          (dot.py - d.localPosition.dy).abs() < math.max(24, dot.sz + 18) &&
          dot.nz > best) {
        best = dot.nz;
        hit = dot;
      }
    }
    setState(() => _sel = hit);
  }

  @override
  Widget build(BuildContext context) {
    final th = AppTheme.of((widget.store.settings['theme'] ?? 'day').toString());
    if (!_built) _build();
    final cores = _dots.where((d) => (d.m['kind'] ?? '') == 'core').length;
    return Scaffold(
      backgroundColor: th.bg,
      body: SafeArea(
        child: Stack(
          children: [
            Positioned.fill(
              child: LayoutBuilder(
                builder: (context, box) {
                  return GestureDetector(
                    onPanStart: _onPanStart,
                    onPanUpdate: _onPanUpdate,
                    onPanEnd: _onPanEnd,
                    onTapUp: _onTapUp,
                    onDoubleTap: () => setState(() => _spin = !_spin),
                    child: AnimatedBuilder(
                      animation: _tick,
                      builder: (context, _) {
                        return CustomPaint(
                          size: Size(box.maxWidth, box.maxHeight),
                          painter: _HeartPainter(
                            dots: _dots,
                            mesh: _mesh,
                            link: _link,
                            dust: _dust,
                            yaw: _yaw,
                            pitch: _pitch,
                            zoom: _zoom,
                            sel: _sel,
                            th: th,
                          ),
                        );
                      },
                    ),
                  );
                },
              ),
            ),
            // 顶部标题栏（对齐旧页面：‹  | 记忆 / 核心 5/8 | 清理 整理 ＋）
            Positioned(
              left: 0,
              right: 0,
              top: 0,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(8, 4, 8, 0),
                child: Row(
                  children: [
                    IconButton(
                      onPressed: () => Navigator.of(context).maybePop(),
                      icon: Icon(Icons.chevron_left_rounded, color: th.soft, size: 28),
                    ),
                    Expanded(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text('记忆',
                              style: TextStyle(
                                  fontSize: 17,
                                  fontWeight: FontWeight.w500,
                                  letterSpacing: 4,
                                  color: th.ink)),
                          const SizedBox(height: 2),
                          Text('核心 $cores/8',
                              style: TextStyle(fontSize: 11, letterSpacing: 1, color: th.soft)),
                        ],
                      ),
                    ),
                    IconButton(
                      tooltip: '记忆库模型',
                      onPressed: _openModel,
                      icon: Icon(Icons.settings_suggest_outlined, size: 20, color: th.accent),
                    ),
                    GestureDetector(
                      onTap: _tidy,
                      child: Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 8),
                        child: Text('清理', style: TextStyle(fontSize: 13, color: th.accent)),
                      ),
                    ),
                    GestureDetector(
                      onTap: () {
                        setState(() {
                          _built = false;
                          _sel = null;
                        });
                      },
                      child: Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 8),
                        child: Text('重排', style: TextStyle(fontSize: 13, color: th.accent)),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            // 筛选 tab
            Positioned(
              left: 0,
              right: 0,
              top: 62,
              child: Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  for (final f in const [
                    ['all', '全部'],
                    ['user', '我的'],
                    ['ash', '他的'],
                    ['shared', '我们的'],
                  ])
                    GestureDetector(
                      onTap: () => setState(() {
                        _filter = f[0];
                        _built = false;
                        _sel = null;
                      }),
                      child: Container(
                        margin: const EdgeInsets.symmetric(horizontal: 14),
                        padding: const EdgeInsets.symmetric(vertical: 6),
                        decoration: BoxDecoration(
                          border: Border(
                            bottom: BorderSide(
                              color: _filter == f[0] ? th.ink : Colors.transparent,
                              width: 1,
                            ),
                          ),
                        ),
                        child: Text(
                          f[1],
                          style: TextStyle(
                            fontSize: 12,
                            letterSpacing: 1.6,
                            color: _filter == f[0] ? th.ink : th.soft.withValues(alpha: 0.75),
                          ),
                        ),
                      ),
                    ),
                ],
              ),
            ),
            // 底部提示
            Positioned(
              left: 0,
              right: 0,
              bottom: 14,
              child: IgnorePointer(
                child: Center(
                  child: Text(_hint,
                      style: TextStyle(fontSize: 10.5, letterSpacing: 2, color: th.soft.withValues(alpha: 0.7))),
                ),
              ),
            ),
            // 底部卡片
            if (_sel != null)
              Positioned(
                left: 10,
                right: 10,
                bottom: 40,
                child: _card(th),
              ),
          ],
        ),
      ),
    );
  }

  String _fmt(int ts) {
    final d = DateTime.fromMillisecondsSinceEpoch(ts);
    return '${d.year}.${d.month.toString().padLeft(2, '0')}.${d.day.toString().padLeft(2, '0')}';
  }

  Widget _card(AppTheme th) {
    final m = _sel!.m;
    final owner = (m['owner'] ?? 'user').toString();
    final ownerTxt = owner == 'ash' ? '他的' : (owner == 'shared' ? '我们俩的' : '我的');
    final kind = (m['kind'] ?? '').toString();
    final tag = '$ownerTxt${kind == 'core' ? ' · 核心' : (kind == 'episode' ? ' · 片段' : '')}${_sel!.dormant ? ' · 已淡忘' : ''}${m['pinned'] == true ? ' · 置顶' : ''}';
    final created = (m['created'] as num?)?.toInt() ?? 0;
    final hits = (m['hits'] as num?)?.toInt() ?? 0;
    final score = (m['score'] as num?)?.toInt() ?? 3;
    return Container(
      padding: const EdgeInsets.fromLTRB(18, 14, 18, 10),
      decoration: BoxDecoration(
        color: th.paper2.withValues(alpha: 0.94),
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: th.line),
        boxShadow: [
          BoxShadow(color: th.ink.withValues(alpha: 0.14), blurRadius: 22, offset: const Offset(0, -2)),
        ],
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(tag, style: TextStyle(fontSize: 10.5, letterSpacing: 1, color: th.soft)),
          const SizedBox(height: 6),
          Text((m['title'] ?? '（无标题）').toString(),
              style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w600, color: th.ink)),
          if ((m['body'] ?? '').toString().trim().isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 5),
              child: Text(m['body'].toString(),
                  style: TextStyle(fontSize: 12.5, height: 1.6, color: th.ink.withValues(alpha: 0.86))),
            ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 14,
            children: [
              Text(_fmt(created), style: TextStyle(fontSize: 11, color: th.soft)),
              Text(m['source'] == 'call' ? '通话' : '聊天', style: TextStyle(fontSize: 11, color: th.soft)),
              Text('提及 $hits 次', style: TextStyle(fontSize: 11, color: th.soft)),
              Text('重要度 $score', style: TextStyle(fontSize: 11, color: th.soft)),
            ],
          ),
          const SizedBox(height: 6),
          Row(
            children: [
              IconButton(
                tooltip: '置顶',
                onPressed: () async {
                  m['pinned'] = m['pinned'] != true;
                  await widget.store.saveMemories();
                  setState(() {});
                },
                icon: Icon(m['pinned'] == true ? Icons.push_pin : Icons.push_pin_outlined,
                    size: 18, color: m['pinned'] == true ? th.accent : th.soft),
              ),
              IconButton(
                tooltip: '设为核心',
                onPressed: () async {
                  m['kind'] = kind == 'core' ? 'fact' : 'core';
                  await widget.store.saveMemories();
                  setState(() {
                    _built = false;
                  });
                },
                icon: Icon(Icons.star_rounded,
                    size: 18, color: kind == 'core' ? th.accent : th.soft),
              ),
              const Spacer(),
              TextButton(
                onPressed: () => setState(() => _sel = null),
                child: Text('关闭', style: TextStyle(color: th.soft, fontSize: 12.5)),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Future<void> _openModel() async {
    final th = AppTheme.of((widget.store.settings['theme'] ?? 'day').toString());
    final cur = (widget.store.settings['memoryModel'] ?? '').toString();
    final ctrl = TextEditingController(text: cur);
    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: th.paper2,
        title: Text('记忆库模型', style: TextStyle(fontSize: 16, color: th.ink)),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('留空就用聊天模型', style: TextStyle(fontSize: 12, color: th.soft)),
            const SizedBox(height: 10),
            TextField(
              controller: ctrl,
              style: TextStyle(color: th.ink),
              decoration: InputDecoration(
                hintText: (widget.store.settings['model'] ?? 'deepseek-v4-pro').toString(),
                hintStyle: TextStyle(color: th.soft.withValues(alpha: 0.6)),
                filled: true,
                fillColor: th.bg,
                isDense: true,
                border: OutlineInputBorder(borderSide: BorderSide(color: th.line)),
                enabledBorder: OutlineInputBorder(borderSide: BorderSide(color: th.line)),
                focusedBorder: OutlineInputBorder(borderSide: BorderSide(color: th.accent)),
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: Text('取消', style: TextStyle(color: th.soft)),
          ),
          TextButton(
            onPressed: () async {
              widget.store.settings['memoryModel'] = ctrl.text.trim();
              await widget.store.saveSettings();
              if (ctx.mounted) Navigator.pop(ctx);
              if (mounted) setState(() {});
            },
            child: Text('保存', style: TextStyle(color: th.accent)),
          ),
        ],
      ),
    );
    ctrl.dispose();
  }
}

class _Dot {
  final Map<String, dynamic> m;
  bool dormant = false;
  double dim = 1.0;
  final double x, y, z, ph;
  double px = 0, py = 0, nz = 1, a = 1, sz = 3;
  _Dot(this.m, this.x, this.y, this.z, this.ph);
}

class _HeartPainter extends CustomPainter {
  final List<_Dot> dots;
  final List<List<List<double>>> mesh;
  final List<List<double>> link;
  final List<List<double>> dust;
  final double yaw, pitch, zoom;
  final _Dot? sel;
  final AppTheme th;
  _HeartPainter({
    required this.dots,
    required this.mesh,
    required this.link,
    required this.dust,
    required this.yaw,
    required this.pitch,
    required this.zoom,
    required this.sel,
    required this.th,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width, h = size.height;
    final cx = w / 2, cy = h * 0.47;
    final k = math.min(w, h) * 0.80 * zoom;
    const zc = 2.6;
    final cyw = math.cos(yaw), syw = math.sin(yaw);
    final cp = math.cos(pitch), sp = math.sin(pitch);
    final beatT = (DateTime.now().millisecondsSinceEpoch % 1000) / 1000;
    var bs = 1.0;
    if (beatT < 0.08) {
      bs = 1 + 0.06 * (beatT / 0.08);
    } else if (beatT < 0.2) {
      bs = 1 + 0.06 * (1 - (beatT - 0.08) / 0.12);
    } else if (beatT < 0.28) {
      bs = 1 + 0.03 * ((beatT - 0.2) / 0.08);
    } else if (beatT < 0.4) {
      bs = 1 + 0.03 * (1 - (beatT - 0.28) / 0.12);
    }
    ({double x, double y, double nz}) proj(double x, double y, double z) {
      final x1 = (x * cyw - z * syw) * bs;
      final z1 = (x * syw + z * cyw) * bs;
      final y1 = (y * cp - z1 * sp) * bs;
      final z2 = (y * sp + z1 * cp) * bs;
      var dist = zc - z2;
      if (dist < 0.4) dist = 0.4;
      return (x: cx + x1 * k / dist, y: cy + y1 * k / dist, nz: zc / dist);
    }

    canvas.drawRect(Rect.fromLTWH(0, 0, w, h), Paint()..color = th.bg);

    // 投影（旧页面是椭圆渐变阴影）
    final baseY = cy + k / zc * 1.12;
    final shCol = th.dark ? Colors.black : th.ink;
    final sh = Paint()
      ..shader = RadialGradient(
        colors: [
          shCol.withValues(alpha: th.dark ? 0.55 : 0.14),
          shCol.withValues(alpha: 0.0),
        ],
      ).createShader(Rect.fromCenter(center: Offset(cx, baseY), width: k * 0.60, height: k * 0.12));
    canvas.drawOval(
      Rect.fromCenter(center: Offset(cx, baseY), width: k * 0.60, height: k * 0.12),
      sh,
    );
    canvas.drawOval(
      Rect.fromCenter(center: Offset(cx, baseY + 2), width: k * 0.48, height: k * 0.11),
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1
        ..color = th.accent.withValues(alpha: th.dark ? 0.30 : 0.14),
    );

    // 尘埃
    final dustP = Paint();
    for (final d in dust) {
      final p = proj(d[0], d[1], d[2]);
      if (p.nz < 0.72) continue;
      final a = (0.03 + 0.07 * (p.nz - 0.7)).clamp(0.0, 0.11);
      dustP.color = th.soft.withValues(alpha: a);
      canvas.drawCircle(Offset(p.x, p.y), 0.7 + 0.5 * p.nz, dustP);
    }

    // 3D 线框（深度淡出）
    final meshPaint = Paint()..style = PaintingStyle.stroke..strokeWidth = 0.6;
    for (final ln in mesh) {
      var prev = Offset.zero;
      var hasPrev = false;
      for (final q in ln) {
        final p = proj(q[0], q[1], q[2]);
        if (hasPrev) {
          final fade = (0.15 + 0.85 * ((p.nz - 0.6) / 0.9)).clamp(0.15, 1.0);
          meshPaint.color = th.accent.withValues(alpha: 0.12 * fade);
          canvas.drawLine(prev, Offset(p.x, p.y), meshPaint);
        }
        prev = Offset(p.x, p.y);
        hasPrev = true;
      }
    }

    final linkPaint = Paint()..strokeWidth = 0.5;
    for (final l in link) {
      final i = l[0].toInt(), j = l[1].toInt();
      if (i >= dots.length || j >= dots.length) continue;
      final a = dots[i], b = dots[j];
      if (a.dim < 0.1 || b.dim < 0.1) continue;
      final pa = proj(a.x, a.y, a.z);
      final pb = proj(b.x, b.y, b.z);
      final avg = (pa.nz + pb.nz) / 2;
      final fade = (0.2 + 1.05 * ((avg - 0.65) / 0.85)).clamp(0.2, 1.25);
      var al = ((1 - l[2] / 1.05) * 0.26) * fade;
      if (a.dormant || b.dormant) al *= 0.3;
      al = al.clamp(0.0, 0.85);
      if (al <= 0.005) continue;
      linkPaint.color = th.accent.withValues(alpha: al);
      canvas.drawLine(Offset(pa.x, pa.y), Offset(pb.x, pb.y), linkPaint);
    }

    for (final d in dots) {
      final p = proj(d.x, d.y, d.z);
      d.px = p.x;
      d.py = p.y;
      d.nz = p.nz;
    }
    final order = List<_Dot>.from(dots)..sort((a, b) => a.nz.compareTo(b.nz));
    for (final d in order) {
      final score = (d.m['score'] as num? ?? 3).toDouble();
      var base = 3 + (score - 1) / 4 * 5.2;
      if (score >= 5) base += 0.6;
      final kind = (d.m['kind'] ?? 'fact').toString();
      if (kind == 'episode') base *= 0.6;
      if (d.dormant) base *= 0.72;
      if (kind == 'core') base *= 1.6;
      d.sz = math.max(3.2, base * (0.7 + 0.5 * d.nz));
      final owner = (d.m['owner'] ?? 'user').toString();
      final col = owner == 'ash'
          ? th.ash
          : owner == 'shared'
              ? th.shared
              : th.accent;
      var a = (0.35 + 0.65 * ((d.nz - 0.7) / 0.9)).clamp(0.0, 1.0);
      a *= d.dim;
      if (d.dormant) a *= 0.34;
      final isSel = sel != null && identical(sel, d);
      final useA = isSel ? math.min(1.0, a * 1.5) : a;
      // 核心点：光晕 + 点
      if (kind == 'core') {
        final halo = Paint()
          ..shader = RadialGradient(colors: [
            col.withValues(alpha: 0.30 * useA),
            col.withValues(alpha: 0.0),
          ]).createShader(Rect.fromCircle(center: Offset(d.px, d.py), radius: d.sz * 2.2));
        canvas.drawCircle(Offset(d.px, d.py), d.sz * 2.2, halo);
      }
      canvas.drawCircle(Offset(d.px, d.py), d.sz / 2, Paint()..color = col.withValues(alpha: useA));
      if (isSel) {
        canvas.drawCircle(
          Offset(d.px, d.py),
          d.sz / 2 + 5,
          Paint()
            ..style = PaintingStyle.stroke
            ..strokeWidth = 1.5
            ..color = col,
        );
      }
    }
  }

  @override
  bool shouldRepaint(covariant _HeartPainter old) => true;
}
