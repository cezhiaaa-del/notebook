import 'dart:convert';
import 'dart:io';

/// 音乐播放页的数据：对齐旧页面 music.js 的 localStorage 结构
///   settings['music'] = {mode, anim, timer, lrc:{}, calA, calB, ncmUrl, ncmCookie, extOn,
///                        avA, avB, playlist:[{name,artist,url}]}
class MusicStore {
  static Map<String, dynamic> cfgOf(Map<String, dynamic> settings) {
    final v = settings['music'];
    final base = <String, dynamic>{
      'mode': 'order',
      'anim': true,
      'timer': 0,
      'lrc': <String, dynamic>{},
      'calA': <String, dynamic>{'x': 0, 'y': 0, 's': 1, 'r': 0},
      'calB': <String, dynamic>{'x': 0, 'y': 0, 's': 1, 'r': 0},
      'ncmUrl': '',
      'ncmCookie': '',
      'extOn': false,
      'avA': '',
      'avB': '',
      'playlist': <dynamic>[],
    };
    if (v is Map) {
      for (final e in v.entries) {
        base[e.key.toString()] = e.value;
      }
    }
    return base;
  }

  static void save(Map<String, dynamic> settings, Map<String, dynamic> cfg) {
    settings['music'] = cfg;
  }

  static List<Map<String, dynamic>> playlistOf(Map<String, dynamic> cfg) {
    final v = cfg['playlist'];
    if (v is! List) return <Map<String, dynamic>>[];
    return v
        .whereType<Map>()
        .map((e) => <String, dynamic>{
              'name': (e['name'] ?? '未知曲目').toString(),
              'artist': (e['artist'] ?? '').toString(),
              'url': (e['url'] ?? '').toString(),
            })
        .where((e) => (e['url'] as String).isNotEmpty)
        .toList();
  }

  static String fmt(num sec) {
    final s = sec < 0 ? 0 : sec.floor();
    final m = s ~/ 60;
    final r = s % 60;
    return '$m:${r.toString().padLeft(2, '0')}';
  }

  static const List<String> modes = ['order', 'single', 'shuffle'];
  static const Map<String, String> modeLabels = {
    'order': '顺序',
    'single': '单曲',
    'shuffle': '随机',
  };

  // ── 文件式音乐库（DATA:music/ 里放音频，列出来当播放列表）──
  static Future<List<Map<String, dynamic>>> scanLibrary(Directory root) async {
    final out = <Map<String, dynamic>>[];
    final d = Directory('${root.path}/music');
    if (!await d.exists()) return out;
    try {
      await for (final e in d.list(followLinks: false)) {
        if (e is! File) continue;
        final name = e.path.split('/').last;
        final low = name.toLowerCase();
        if (!(low.endsWith('.mp3') || low.endsWith('.m4a') || low.endsWith('.wav') || low.endsWith('.ogg') || low.endsWith('.flac'))) {
          continue;
        }
        final base = name.replaceAll(RegExp(r'\.[^.]+$'), '');
        String title = base;
        String artist = '';
        final i = base.indexOf(' - ');
        if (i > 0) {
          artist = base.substring(0, i).trim();
          title = base.substring(i + 3).trim();
        }
        out.add(<String, dynamic>{
          'name': title,
          'artist': artist,
          'url': e.path,
        });
      }
    } catch (_) {}
    out.sort((a, b) => (a['name'] as String).compareTo(b['name'] as String));
    return out;
  }
}
