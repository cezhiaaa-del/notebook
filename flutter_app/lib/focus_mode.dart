import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:ui' show FontFeature;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'chat_store.dart';
import 'widget_state.dart';
import 'pet.dart';

class FocusMode {
  static const MethodChannel _ch = MethodChannel('lunelay/native');

  static Map<String, dynamic> cfgOf(Map<String, dynamic> settings) {
    final base = <String, dynamic>{'state': 'idle', 'endAt': 0, 'remainMs': 0, 'minutes': 25, 'startedAt': 0};
    final v = settings['focus'];
    if (v is Map) {
      for (final e in v.entries) base[e.key.toString()] = e.value;
    }
    return base;
  }

  static bool isActive(Map<String, dynamic> settings) {
    final st = (cfgOf(settings)['state'] ?? 'idle').toString();
    return st == 'running' || st == 'paused';
  }

  static int remainMsOf(Map<String, dynamic> settings) {
    final c = cfgOf(settings);
    final st = (c['state'] ?? 'idle').toString();
    if (st == 'paused') return int.tryParse((c['remainMs'] ?? 0).toString()) ?? 0;
    if (st == 'running') {
      final endAt = int.tryParse((c['endAt'] ?? 0).toString()) ?? 0;
      final left = endAt - DateTime.now().millisecondsSinceEpoch;
      return left < 0 ? 0 : left;
    }
    return 0;
  }

  static Future<void> _save(ChatStore store, Map<String, dynamic> c) async {
    store.settings['focus'] = c;
    await store.saveSettings();
  }

  static Future<void> start(ChatStore store, int minutes) async {
    final now = DateTime.now().millisecondsSinceEpoch;
    final ms = minutes * 60 * 1000;
    final c = cfgOf(store.settings);
    c['state'] = 'running';
    c['minutes'] = minutes;
    c['startedAt'] = now;
    c['endAt'] = now + ms;
    c['remainMs'] = ms;
    await _save(store, c);
    await WidgetCard.setFocus(c['endAt'] as int);
    unawaited(scheduleNativeAlarm(c['endAt'] as int));
    unawaited(stopNativeProactive());
    unawaited(DesktopPet.setFocus(true));
  }

  static Future<void> pause(ChatStore store) async {
    final c = cfgOf(store.settings);
    if ((c['state'] ?? '') != 'running') return;
    final left = remainMsOf(store.settings);
    c['state'] = 'paused';
    c['remainMs'] = left;
    c['endAt'] = 0;
    await _save(store, c);
    await WidgetCard.setFocusPaused();
    unawaited(cancelNativeAlarm());
  }

  static Future<void> resume(ChatStore store) async {
    final c = cfgOf(store.settings);
    if ((c['state'] ?? '') != 'paused') return;
    final left = int.tryParse((c['remainMs'] ?? 0).toString()) ?? 0;
    if (left <= 0) return;
    c['endAt'] = DateTime.now().millisecondsSinceEpoch + left;
    c['state'] = 'running';
    await _save(store, c);
    await WidgetCard.setFocus(c['endAt'] as int);
    unawaited(scheduleNativeAlarm(c['endAt'] as int));
  }

  static bool _stopping = false;
  static bool _msgPending = false;

  /// 立刻结束：只做本地收尾（清状态/取消通知/清状态卡/恢复主动消息），不等模型
  static Future<Map<String, dynamic>?> stopNow(ChatStore store, {bool completed = false}) async {
    if (_stopping) return null;
    _stopping = true;
    try {
      final c = cfgOf(store.settings);
      if ((c['state'] ?? 'idle') == 'idle') return null;
      final planned = int.tryParse((c['minutes'] ?? 25).toString()) ?? 25;
      final startedAt = int.tryParse((c['startedAt'] ?? 0).toString()) ?? 0;
      final elapsedMin = startedAt > 0 ? ((DateTime.now().millisecondsSinceEpoch - startedAt) / 60000).clamp(0, 10000).round() : planned;
      c['state'] = 'idle';
      c['endAt'] = 0;
      c['remainMs'] = 0;
      c['startedAt'] = 0;
      await _save(store, c);
      await cancelNativeAlarm();
      await WidgetCard.clearFocus();
      unawaited(restoreNativeProactive(store));
      unawaited(DesktopPet.setFocus(false));
      return {'elapsed': elapsedMin, 'planned': planned, 'completed': completed};
    } finally {
      _stopping = false;
    }
  }

  /// 后台生成鼓励消息并写入聊天；失败也不阻塞界面
  static Future<void> generateAfterMessage(ChatStore store, Map<String, dynamic> info) async {
    if (_msgPending) return;
    _msgPending = true;
    try {
      final elapsed = int.tryParse((info['elapsed'] ?? 0).toString()) ?? 0;
      final planned = int.tryParse((info['planned'] ?? 25).toString()) ?? 25;
      final completed = info['completed'] == true;
      String text;
      try {
        text = await _afterMessage(store, elapsed, planned, completed);
      } catch (_) {
        text = completed ? '专注了$planned分钟，做得怎么样？辛苦了，先喝口水歇一会儿。' : '专注了$elapsed分钟，做得怎么样？先歇一会儿吧。';
      }
      final now = DateTime.now().millisecondsSinceEpoch;
      store.history.add(<String, dynamic>{'role': 'assistant', 'content': text, 't': now, 'focusDone': true});
      await store.saveHistory();
    } catch (_) {
      // 静默失败，不卡任何界面
    } finally {
      _msgPending = false;
    }
  }

  /// 兼容旧调用：立即结束并等待后台消息（仅用于确实需要文本的场景）
  static Future<String> finish(ChatStore store, {bool completed = false}) async {
    final info = await stopNow(store, completed: completed);
    if (info != null) await generateAfterMessage(store, info);
    return '';
  }

  static Future<String> _afterMessage(ChatStore store, int elapsed, int planned, bool completed) async {
    final s = store.settings;
    final he = store.displayHe();
    final me = store.displayMe();
    final fact = completed ? '刚刚$me和你一起专注了$planned分钟，现在时间到了。' : '刚刚$me和你一起专注了约$elapsed分钟，现在提前结束了。';
    final key = (s['apiKey'] ?? '').toString().trim();
    if (key.isNotEmpty) {
      var base = (s['baseUrl'] ?? 'https://api.deepseek.com/v1').toString().trim();
      while (base.endsWith('/')) {
        base = base.substring(0, base.length - 1);
      }
      final sys = '''你是$he。$fact
请用第一人称问$me做得怎么样，并说一句鼓励的话。
硬性要求：
1. 只能提到“专注了这些时间”这件事，绝对不要编造$me具体做了什么、学了什么、完成了什么任务。
2. 用“你”称呼$me，不要用他/她。
3. 只说一句话，40字以内，语气自然，不要引号、表情符号，不要提系统或计时器。
4. 只输出这句话。''';
      final client = HttpClient()..connectionTimeout = const Duration(seconds: 12);
      try {
        final req = await client.postUrl(Uri.parse('$base/chat/completions'));
        req.headers.contentType = ContentType.json;
        req.headers.set('Authorization', 'Bearer $key');
        req.write(jsonEncode(<String, dynamic>{
          'model': ((s['model'] ?? '').toString() == 'deepseek-v4.1-flash' ? 'deepseek-flash' : ((s['model'] ?? '').toString() == 'deepseek-v4.1-pro' ? 'deepseek-v4-pro' : (s['model'] ?? 'deepseek-v4-pro').toString())),
          'stream': false,
          'temperature': 0.6,
          'messages': [
            {'role': 'system', 'content': sys},
            {'role': 'user', 'content': fact},
          ],
        }));
        final resp = await req.close().timeout(const Duration(seconds: 30));
        final body = await resp.transform(utf8.decoder).join();
        if (resp.statusCode >= 200 && resp.statusCode < 300) {
          final j = jsonDecode(body);
          final ch = j is Map ? j['choices'] : null;
          if (ch is List && ch.isNotEmpty && ch[0] is Map) {
            final msg = (ch[0] as Map)['message'];
            var out = msg is Map ? (msg['content'] ?? '').toString() : '';
            out = out.replaceAll(RegExp(r'<think>[\s\S]*?</think>', caseSensitive: false), '');
            out = out.replaceAll(RegExp(r'<[^>]+>'), '').replaceAll(RegExp(r'["“”]'), '').trim();
            if (out.length > 80) out = out.substring(0, 80);
            if (out.isNotEmpty) return out;
          }
        }
      } catch (_) {
      } finally {
        client.close(force: true);
      }
    }
    return completed ? '专注了$planned分钟，做得怎么样？辛苦了，先喝口水歇一会儿。' : '专注了$elapsed分钟，做得怎么样？先歇一会儿吧。';
  }

  static Future<void> scheduleNativeAlarm(int endAt) async {
    try {
      await _ch.invokeMethod('scheduleFocus', {'at': endAt});
    } catch (_) {}
  }

  static Future<void> cancelNativeAlarm() async {
    try {
      await _ch.invokeMethod('cancelFocus');
    } catch (_) {}
  }

  static Future<void> stopNativeProactive() async {
    try {
      await _ch.invokeMethod('scheduleProactive', {'on': false, 'times': <String>[]});
    } catch (_) {}
  }

  static Future<void> restoreNativeProactive(ChatStore store) async {
    try {
      await _ch.invokeMethod('scheduleProactive', {
        'on': store.settings['proactiveOn'] == true,
        'times': ((store.settings['proactiveTimes'] as List?) ?? const []).map((e) => e.toString()).toList(),
      });
    } catch (_) {}
  }

  static String fmtRemain(int ms) {
    final total = (ms / 1000).ceil();
    final m = total ~/ 60;
    final s = total % 60;
    return '${m.toString().padLeft(2, '0')}:${s.toString().padLeft(2, '0')}';
  }
}

class _FocusRingPainter extends CustomPainter {
  final double progress;
  final Color track;
  final Color arc;
  _FocusRingPainter({required this.progress, required this.track, required this.arc});
  @override
  void paint(Canvas canvas, Size size) {
    final center = Offset(size.width / 2, size.height / 2);
    final stroke = size.shortestSide * 0.028;
    final radius = (size.shortestSide - stroke) / 2;
    final bg = Paint()
      ..color = track
      ..style = PaintingStyle.stroke
      ..strokeWidth = stroke;
    canvas.drawCircle(center, radius, bg);
    final fg = Paint()
      ..color = arc
      ..style = PaintingStyle.stroke
      ..strokeWidth = stroke
      ..strokeCap = StrokeCap.round;
    final sweep = (progress.clamp(0.0, 1.0)) * 6.283185307179586;
    if (sweep > 0) {
      canvas.drawArc(Rect.fromCircle(center: center, radius: radius), -1.5707963267948966, sweep, false, fg);
    }
  }
  @override
  bool shouldRepaint(covariant _FocusRingPainter old) => old.progress != progress || old.arc != arc || old.track != track;
}

class FocusModePage extends StatefulWidget {
  final ChatStore store;
  final VoidCallback? onFinished;
  const FocusModePage({super.key, required this.store, this.onFinished});
  @override
  State<FocusModePage> createState() => _FocusModePageState();
}

class _FocusModePageState extends State<FocusModePage> {
  final TextEditingController _custom = TextEditingController();
  Timer? _tick;
  bool _finishing = false;
  int? _selectedPreset = 25;
  bool _customMode = false;

  @override
  void initState() {
    super.initState();
    final c = FocusMode.cfgOf(widget.store.settings);
    final m = int.tryParse((c['minutes'] ?? 25).toString()) ?? 25;
    if (m != 25 && m != 45 && m != 60) {
      _customMode = true;
      _selectedPreset = null;
      _custom.text = '$m';
    } else {
      _selectedPreset = m;
    }
    _tick = Timer.periodic(const Duration(seconds: 1), (_) => _onTick());
    unawaited(_maybeAutoFinish());
  }

  Future<void> _maybeAutoFinish() async {
    final c = FocusMode.cfgOf(widget.store.settings);
    if ((c['state'] ?? '') == 'running' && FocusMode.remainMsOf(widget.store.settings) <= 0) {
      await _finish(completed: true);
    }
  }

  void _onTick() {
    if (!mounted || _finishing) return;
    final c = FocusMode.cfgOf(widget.store.settings);
    if ((c['state'] ?? '') == 'running' && FocusMode.remainMsOf(widget.store.settings) <= 0) {
      unawaited(_finish(completed: true));
      return;
    }
    if ((c['state'] ?? '') == 'running') {
      final left = FocusMode.remainMsOf(widget.store.settings);
      if (left % 1000 < 100) unawaited(WidgetCard.setFocus(c['endAt'] as int));
    }
    setState(() {});
  }

  Future<void> _finish({required bool completed}) async {
    if (_finishing) return;
    _finishing = true;
    try {
      final info = await FocusMode.stopNow(widget.store, completed: completed);
      if (mounted) setState(() {});
      if (info != null) {
        unawaited(FocusMode.generateAfterMessage(widget.store, info).then((_) {
          widget.onFinished?.call();
          if (mounted) setState(() {});
        }));
      }
    } finally {
      _finishing = false;
    }
  }

  Future<void> _pauseNow() async {
    await FocusMode.pause(widget.store);
    if (mounted) setState(() {});
  }

  Future<void> _resumeNow() async {
    await FocusMode.resume(widget.store);
    if (mounted) setState(() {});
  }

  Future<void> _onEndPressed() async {
    if (_finishing) return;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('结束专注'),
        content: const Text('确定要结束这次一起专注吗？'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('确认结束')),
        ],
      ),
    );
    if (ok == true) await _finish(completed: false);
  }

  Future<void> _start(int minutes) async {
    if (minutes <= 0) return;
    await FocusMode.start(widget.store, minutes);
    setState(() {});
  }

  @override
  void dispose() {
    _tick?.cancel();
    _custom.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = FocusMode.cfgOf(widget.store.settings);
    final st = (c['state'] ?? 'idle').toString();
    final active = st == 'running' || st == 'paused';
    final left = FocusMode.remainMsOf(widget.store.settings);
    final mins = int.tryParse((c['minutes'] ?? 25).toString()) ?? 25;
    final screenW = MediaQuery.sizeOf(context).width;
    final scheme = Theme.of(context).colorScheme;

    if (!active) {
      return Scaffold(
        appBar: AppBar(title: const Text('一起专注')),
        body: SizedBox.expand(
          child: SingleChildScrollView(
            padding: EdgeInsets.fromLTRB(20, MediaQuery.sizeOf(context).height * 0.12, 20, 28),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.center,
              children: [
                const Text('选一个专注时长', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w600)),
                const SizedBox(height: 22),
                Wrap(
                  alignment: WrapAlignment.center,
                  spacing: 12,
                  runSpacing: 10,
                  children: [25, 45, 60].map((m) {
                    return ChoiceChip(
                      label: Text('$m 分钟'),
                      selected: !_customMode && _selectedPreset == m,
                      onSelected: (_) => setState(() {
                        _customMode = false;
                        _selectedPreset = m;
                      }),
                    );
                  }).toList(),
                ),
                const SizedBox(height: 18),
                Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    FilterChip(
                      label: const Text('自定义'),
                      selected: _customMode,
                      onSelected: (_) => setState(() {
                        _customMode = true;
                        _selectedPreset = null;
                      }),
                    ),
                    const SizedBox(width: 12),
                    SizedBox(
                      width: 170,
                      child: TextField(
                        controller: _custom,
                        keyboardType: TextInputType.number,
                        decoration: const InputDecoration(hintText: '输入分钟数', suffixText: '分钟', isDense: true),
                        onTap: () => setState(() {
                          _customMode = true;
                          _selectedPreset = null;
                        }),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 36),
                SizedBox(
                  width: double.infinity,
                  height: 56,
                  child: FilledButton.icon(
                    onPressed: () {
                      final m = _customMode ? (int.tryParse(_custom.text.trim()) ?? 0) : (_selectedPreset ?? 25);
                      if (m <= 0 || m > 600) {
                        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('请输入 1～600 的分钟数')));
                        return;
                      }
                      _start(m);
                    },
                    icon: const Icon(Icons.play_arrow_rounded, size: 24),
                    label: const Text('开始', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
                  ),
                ),
              ],
            ),
          ),
        ),
      );
    }

    final totalMs = mins * 60 * 1000;
    final progress = totalMs <= 0 ? 0.0 : (1.0 - (left / totalMs)).clamp(0.0, 1.0);
    final ringSize = (screenW * 0.72).clamp(180.0, 420.0);
    return Scaffold(
      appBar: AppBar(title: const Text('一起专注')),
      body: SizedBox.expand(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 18),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            crossAxisAlignment: CrossAxisAlignment.center,
            children: [
              Text(
                st == 'paused' ? '已暂停' : '一起专注中',
                textAlign: TextAlign.center,
                style: const TextStyle(fontSize: 23, fontWeight: FontWeight.w600),
              ),
              const SizedBox(height: 26),
              SizedBox(
                width: ringSize,
                height: ringSize,
                child: CustomPaint(
                  painter: _FocusRingPainter(
                    progress: progress,
                    track: scheme.outlineVariant.withValues(alpha: 0.35),
                    arc: scheme.primary,
                  ),
                  child: Center(
                    child: Text(
                      FocusMode.fmtRemain(left),
                      maxLines: 1,
                      style: TextStyle(fontSize: ringSize * 0.21, fontWeight: FontWeight.w300, fontFeatures: const [FontFeature.tabularFigures()]),
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 18),
              Text('本次设定 $mins 分钟', textAlign: TextAlign.center, style: const TextStyle(fontSize: 14.5, color: Colors.grey)),
              const SizedBox(height: 34),
              Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  SizedBox(
                    width: (screenW - 36 - 14) / 2,
                    height: 54,
                    child: st == 'running'
                        ? OutlinedButton.icon(
                            onPressed: _pauseNow,
                            icon: const Icon(Icons.pause_rounded, size: 22),
                            label: const Text('暂停', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w500)),
                          )
                        : FilledButton.icon(
                            onPressed: _resumeNow,
                            icon: const Icon(Icons.play_arrow_rounded, size: 22),
                            label: const Text('继续', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w500)),
                          ),
                  ),
                  const SizedBox(width: 14),
                  SizedBox(
                    width: (screenW - 36 - 14) / 2,
                    height: 54,
                    child: OutlinedButton.icon(
                      onPressed: _finishing ? null : _onEndPressed,
                      icon: const Icon(Icons.stop_circle_outlined, size: 22),
                      label: const Text('结束', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w500)),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 26),
              const SizedBox(
                width: double.infinity,
                child: Text(
                  '专注期间 Ash 不会主动发消息，到点会提醒你。',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 14, height: 1.6, color: Colors.grey),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
