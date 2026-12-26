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

  static Future<void> clearDot() async {
    try {
      await _ch.invokeMethod('petClearDot');
    } catch (_) {}
  }
}