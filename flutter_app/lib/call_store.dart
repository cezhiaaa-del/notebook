import 'dart:convert';
import 'dart:io';

/// 通话数据：与旧页面 call.js 一致
///   call/config.json → {voiceLimit, videoLimit, snapMode}
///   call/logs.json   → [{id, kind, start, dur, lines:[{who,text}]}]
class CallStore {
  static const int maxLogs = 60;

  static Map<String, dynamic> cfgOf(Map<String, dynamic> settings) {
    final v = settings['callCfg'];
    if (v is Map) return Map<String, dynamic>.from(v);
    return <String, dynamic>{
      'voiceLimit': 30,
      'videoLimit': 20,
      'snapMode': 'sentence',
      'callMode': 'live',
    };
  }

  static File _cfgFile(String root) => File('$root/call/config.json');
  static File _logsFile(String root) => File('$root/call/logs.json');

  static Future<Map<String, dynamic>> loadCfg(String root) async {
    final base = cfgOf(<String, dynamic>{});
    try {
      final f = _cfgFile(root);
      if (!await f.exists()) return base;
      final v = jsonDecode(await f.readAsString());
      if (v is Map) {
        for (final e in v.entries) {
          base[e.key.toString()] = e.value;
        }
      }
    } catch (_) {}
    return base;
  }

  static Future<void> saveCfg(String root, Map<String, dynamic> cfg) async {
    try {
      final f = _cfgFile(root);
      await f.parent.create(recursive: true);
      await f.writeAsString(jsonEncode(cfg), flush: true);
    } catch (_) {}
  }

  static Future<List<Map<String, dynamic>>> loadLogs(String root) async {
    try {
      final f = _logsFile(root);
      if (!await f.exists()) return <Map<String, dynamic>>[];
      final v = jsonDecode(await f.readAsString());
      if (v is List) {
        return v
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList()
            .reversed
            .toList();
      }
    } catch (_) {}
    return <Map<String, dynamic>>[];
  }

  static Future<void> appendLog(String root, Map<String, dynamic> log) async {
    try {
      final f = _logsFile(root);
      var arr = <dynamic>[];
      if (await f.exists()) {
        try {
          final v = jsonDecode(await f.readAsString());
          if (v is List) arr = List<dynamic>.from(v);
        } catch (_) {}
      }
      arr.add(log);
      if (arr.length > maxLogs) {
        arr = arr.sublist(arr.length - maxLogs);
      }
      await f.parent.create(recursive: true);
      await f.writeAsString(jsonEncode(arr), flush: true);
    } catch (_) {}
  }

  static Future<void> clearLogs(String root) async {
    try {
      final f = _logsFile(root);
      if (await f.exists()) await f.delete();
    } catch (_) {}
  }

  static String fmtDur(num sec) {
    final s = sec < 0 ? 0 : sec.floor();
    final m = s ~/ 60;
    final r = s % 60;
    return '${m.toString().padLeft(2, '0')}:${r.toString().padLeft(2, '0')}';
  }
}
