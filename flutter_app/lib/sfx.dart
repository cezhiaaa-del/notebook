import 'package:flutter/services.dart';

/// 消息音效（对齐旧页面 chat-sfx.js 的三声）：
///   send  发送：轻轻的「啵」
///   recv  收到：两颗小铃
///   err   出错：低音
/// 配置存 settings['sfx'] = {on:true, vol:100}
class Sfx {
  static const MethodChannel _ch = MethodChannel('lunelay/native');

  static Map<String, dynamic> cfgOf(Map<String, dynamic> settings) {
    final v = settings['sfx'];
    if (v is Map) return Map<String, dynamic>.from(v);
    return <String, dynamic>{'on': true, 'vol': 100};
  }

  static bool enabled(Map<String, dynamic> settings) => cfgOf(settings)['on'] != false;

  static int volOf(Map<String, dynamic> settings) {
    final v = cfgOf(settings)['vol'];
    if (v is num) return v.clamp(0, 100).toInt();
    return 100;
  }

  static Future<void> _play(String kind, Map<String, dynamic> settings) async {
    if (!enabled(settings)) return;
    final v = volOf(settings);
    if (v <= 0) return;
    try {
      await _ch.invokeMethod('playSfx', {'kind': kind, 'vol': v});
    } catch (_) {}
  }

  static Future<void> send(Map<String, dynamic> s) => _play('send', s);
  static Future<void> recv(Map<String, dynamic> s) => _play('recv', s);
  static Future<void> err(Map<String, dynamic> s) => _play('err', s);
}
