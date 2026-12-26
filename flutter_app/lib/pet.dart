import 'dart:convert';
import 'package:flutter/services.dart';

/// 桌面小宠物：原生悬浮窗（小鲸鱼）
class DesktopPet {
  static const MethodChannel _ch = MethodChannel('lunelay/native');

  static Map<String, dynamic> cfgOf(Map<String, dynamic> settings) {
    final base = <String, dynamic>{'on': false, 'size': 72, 'v': 2};
    final v = settings['desktopPet'];
    if (v is Map) {
      for (final e in v.entries) base[e.key.toString()] = e.value;
    }
    final s = int.tryParse((base['size'] ?? 72).toString()) ?? 72;
    // 旧默认 48dp 太小，首次迁移到 72dp；之后用户自己调小不再改
    if ((base['v'] as num?)?.toInt() != 2) {
      if (s <= 48) base['size'] = 72;
      base['v'] = 2;
    } else {
      base['size'] = s.clamp(40, 120);
    }
    base['size'] = (base['size'] as num).toInt().clamp(40, 120);
    base['on'] = base['on'] == true;
    return base;
    base['on'] = base['on'] == true;
    return base;
  }

  static bool enabled(Map<String, dynamic> settings) => cfgOf(settings)['on'] == true;
  static double sizeOf(Map<String, dynamic> settings) => (cfgOf(settings)['size'] as int).toDouble();

  static Future<void> save(Map<String, dynamic> settings, Map<String, dynamic> cfg) async {
    settings['desktopPet'] = cfg;
  }

  static Future<bool> hasPermission() async {
    try {
      return await _ch.invokeMethod<bool>('petHasPermission') == true;
    } catch (_) {
      return false;
    }
  }

  static Future<void> requestPermission() async {
    try {
      await _ch.invokeMethod('petRequestPermission');
    } catch (_) {}
  }

  static Future<void> sync(Map<String, dynamic> settings, {bool focus = false, bool sleep = false}) async {
    final c = cfgOf(settings);
    try {
      await _ch.invokeMethod('petSync', <String, dynamic>{
        'on': c['on'] == true,
        'size': c['size'],
        'focus': focus,
        'sleep': sleep,
      });
    } catch (_) {}
  }

  static Future<void> setFocus(bool focus) async {
    try {
      await _ch.invokeMethod('petFocus', {'focus': focus});
    } catch (_) {}
  }

  static Future<void> setSleep(bool sleep) async {
    try {
      await _ch.invokeMethod('petSleep', {'sleep': sleep});
    } catch (_) {}
  }

  static Map<String, dynamic> stats = <String, dynamic>{};

  static Future<void> refreshStats() async {
    try {
      final raw = await _ch.invokeMethod<String>('petGetStats');
      if (raw != null && raw.isNotEmpty) {
        final m = jsonDecode(raw);
        if (m is Map) stats = Map<String, dynamic>.from(m);
      }
    } catch (_) {}
  }

  static String promptLine() {
    if (stats.isEmpty) return '';
    final d = stats['date']?.toString() ?? '';
    final now = DateTime.now();
    final today = '${now.year.toString().padLeft(4, '0')}-${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')}';
    if (d != today) return '';
    int n(String k) => int.tryParse((stats[k] ?? 0).toString()) ?? 0;
    final parts = <String>[];
    if (n('touch') > 0) parts.add('被摸/点 ${n('touch')} 次');
    if (n('poke') > 0) parts.add('被戳生气 ${n('poke')} 次');
    if (n('feed') > 0) parts.add('被喂食 ${n('feed')} 次');
    if (n('drag') > 0) parts.add('被拖动 ${n('drag')} 次');
    if (n('dizzy') > 0) parts.add('被甩晕 ${n('dizzy')} 次');
    if (n('peek') > 0) parts.add('躲边偷看 ${n('peek')} 次');
    if (n('miss') > 0) parts.add('没人理自己撒娇 ${n('miss')} 次');
    if (parts.isEmpty) return '';
    return parts.join('，');
  }

  static Future<void> clearDot() async {
    try {
      await _ch.invokeMethod('petClearDot');
    } catch (_) {}
  }
}