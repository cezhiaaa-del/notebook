import 'package:flutter/services.dart';

/// 手机操作（无障碍）设置：对齐旧页面 autoui.js 的配置
///   settings['autoui'] = {auto:true, chatMode:true, maxSteps:40, whitelist:''}
class A11y {
  static const MethodChannel _ch = MethodChannel('lunelay/native');

  static Map<String, dynamic> cfgOf(Map<String, dynamic> settings) {
    final v = settings['autoui'];
    if (v is Map) {
      final m = Map<String, dynamic>.from(v);
      m['auto'] = m['auto'] != false;
      m['chatMode'] = m['chatMode'] != false;
      final n = m['maxSteps'];
      m['maxSteps'] = (n is num && n > 0) ? n.clamp(1, 60).toInt() : 40;
      m['whitelist'] = (m['whitelist'] ?? '').toString();
      return m;
    }
    return <String, dynamic>{
      'auto': true,
      'chatMode': true,
      'maxSteps': 40,
      'whitelist': '',
    };
  }

  static void save(Map<String, dynamic> settings, Map<String, dynamic> cfg) {
    settings['autoui'] = cfg;
  }

  /// 无障碍服务是否已开启（读 settings 里的系统开关无法判断，需要原生查）
  static Future<bool> isEnabled() async {
    try {
      final r = await _ch.invokeMethod('isAccessibilityEnabled');
      return r == true;
    } catch (_) {
      return false;
    }
  }

  /// 跳到系统无障碍设置页
  static Future<void> openSettings() async {
    try {
      await _ch.invokeMethod('openAccessibilitySettings');
    } catch (_) {}
  }

  /// 读当前屏幕节点（原生 dump 后传回来）
  static Future<Map<String, dynamic>> dump() async {
    try {
      final r = await _ch.invokeMethod<Map>('dumpScreen');
      if (r != null) return Map<String, dynamic>.from(r);
    } catch (_) {}
    return <String, dynamic>{'ok': false, 'reason': '这个版本没带原生能力'};
  }

  static Future<bool> clickAt(int x, int y) async {
    try {
      final r = await _ch.invokeMethod('clickAt', {'x': x, 'y': y});
      return r == true;
    } catch (_) {
      return false;
    }
  }

  static Future<bool> clickText(String text) async {
    try {
      final r = await _ch.invokeMethod('clickText', {'text': text});
      return r == true;
    } catch (_) {
      return false;
    }
  }

  static Future<bool> inputText(String text) async {
    try {
      final r = await _ch.invokeMethod('inputText', {'text': text});
      return r == true;
    } catch (_) {
      return false;
    }
  }

  static Future<List<String>> logs() async {
    try {
      final r = await _ch.invokeMethod<List>('a11yLogs');
      if (r != null) return r.map((e) => e.toString()).toList();
    } catch (_) {}
    return <String>[];
  }

  static Future<void> clearLogs() async {
    try {
      await _ch.invokeMethod('clearA11yLogs');
    } catch (_) {}
  }
}
