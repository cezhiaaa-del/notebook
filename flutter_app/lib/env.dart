import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter/services.dart';
import 'chat_store.dart';

class EnvStatus {
  static const _ch = MethodChannel('lunelay/native');
  static String line = '';
  static Future<void> refresh(ChatStore store) async {
    final s = store.settings;
    final parts = <String>[];
    if (s['envBattery'] != false) {
      try {
        final r = await _ch.invokeMethod('deviceStatus');
        if (r is Map) {
          final pct = (r['battery'] is num) ? (r['battery'] as num).toInt() : -1;
          if (pct >= 0) {
            final chg = r['charging'] == true;
            parts.add('手机电量 $pct%${chg ? '（正在充电）' : ''}');
          }
        }
      } catch (_) {}
    }
    if (s['envWeather'] == true) {
      final city = (s['envCity'] ?? '').toString().trim();
      if (city.isNotEmpty) {
        final w = await _weather(store, city);
        if (w != null && w.isNotEmpty) parts.add('天气 $w');
      }
    }
    line = parts.join('；');
  }

  static String _desc(int c) {
    if (c == 0) return '晴';
    if (c <= 2) return '多云';
    if (c == 3) return '阴';
    if (c == 45 || c == 48) return '雾';
    if (c >= 51 && c <= 57) return '毛毛雨';
    if (c >= 61 && c <= 67) return '雨';
    if (c >= 71 && c <= 77) return '雪';
    if (c >= 80 && c <= 82) return '阵雨';
    if (c == 85 || c == 86) return '阵雪';
    if (c >= 95) return '雷雨';
    return '天气未知';
  }

  static Future<String?> _weather(ChatStore store, String city) async {
    final now = DateTime.now().millisecondsSinceEpoch;
    final cacheFile = File('${store.chatDir}/env_cache.json');
    Map<String, dynamic>? cache;
    try {
      if (await cacheFile.exists()) {
        final v = jsonDecode(await cacheFile.readAsString());
        if (v is Map) cache = Map<String, dynamic>.from(v);
      }
    } catch (_) {}
    if (cache != null &&
        cache['city'] == city &&
        now - ((cache['at'] is num) ? (cache['at'] as num).toInt() : 0) < 30 * 60 * 1000) {
      return (cache['text'] ?? '').toString();
    }
    final client = HttpClient()..connectionTimeout = const Duration(seconds: 8);
    try {
      Future<String> getJson(Uri u) async {
        final req = await client.getUrl(u);
        req.headers.set('User-Agent', 'Lunelay/1.0');
        final res = await req.close();
        final body = await res.transform(utf8.decoder).join();
        if (res.statusCode != 200) throw StateError('http ${res.statusCode}');
        return body;
      }

      Future<Map?> geo(String q) async {
        final raw = await getJson(Uri.parse(
            'https://geocoding-api.open-meteo.com/v1/search?name=${Uri.encodeQueryComponent(q)}&count=5&language=zh&format=json'));
        final g = jsonDecode(raw) as Map;
        final list = g['results'];
        if (list is! List || list.isEmpty) return null;
        return list.first as Map;
      }
      var loc = await geo(city);
      final fc0 = (loc?['feature_code'] ?? '').toString();
      if (loc == null || !fc0.startsWith('PPLA')) {
        final hasSuffix = RegExp(r'[市县区州盟旗]$').hasMatch(city);
        if (!hasSuffix) {
          final loc2 = await geo('${city}市');
          if (loc2 != null) loc = loc2;
        }
      }
      if (loc == null) {
        client.close();
        return null;
      }
      final lat = loc['latitude'];
      final lon = loc['longitude'];
      final nm = (loc['name'] ?? city).toString();
      final fRaw = await getJson(Uri.parse(
          'https://api.open-meteo.com/v1/forecast?latitude=$lat&longitude=$lon&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m&timezone=auto'));
      final f = jsonDecode(fRaw) as Map;
      final cur = (f['current'] is Map) ? Map<String, dynamic>.from(f['current'] as Map) : <String, dynamic>{};
      final code = (cur['weather_code'] is num) ? (cur['weather_code'] as num).toInt() : -1;
      final t = cur['temperature_2m'];
      final feel = cur['apparent_temperature'];
      final hum = cur['relative_humidity_2m'];
      final wind = cur['wind_speed_10m'];
      final desc = _desc(code);
      final text = '$nm $desc ${t ?? '-'}°C（体感 ${feel ?? '-'}°C，湿度 ${hum ?? '-'}%，风速 ${wind ?? '-'}km/h）';
      try {
        await cacheFile.writeAsString(jsonEncode({'city': city, 'at': DateTime.now().millisecondsSinceEpoch, 'text': text}));
      } catch (_) {}
      client.close();
      return text;
    } catch (_) {
      client.close();
      if (cache != null && cache['city'] == city) return (cache['text'] ?? '').toString();
      return null;
    }
  }
}
