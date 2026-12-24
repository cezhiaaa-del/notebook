import 'dart:convert';
import 'dart:io';

/// LRC 歌词解析 + 逐句索引
///   支持 [mm:ss.xx] 单行多时间戳、[ti:]/[ar:] 元信息（忽略）
class Lrc {
  /// 解析成 [{t: 毫秒, text: 歌词}]，按时间升序，并去掉空行
  static List<Map<String, dynamic>> parse(String text) {
    final out = <Map<String, dynamic>>[];
    final tag = RegExp(r'\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]');
    for (final rawLine in text.split(RegExp(r'\r?\n'))) {
      final line = rawLine.trim();
      if (line.isEmpty) continue;
      final matches = tag.allMatches(line).toList();
      if (matches.isEmpty) continue;
      var body = line.substring(matches.last.end).trim();
      if (body.isEmpty) continue;
      for (final m in matches) {
        final min = int.parse(m.group(1)!);
        final sec = int.parse(m.group(2)!);
        var frac = 0;
        final f = m.group(3);
        if (f != null) {
          final f3 = f.padRight(3, '0').substring(0, 3);
          frac = int.parse(f3);
        }
        out.add({'t': (min * 60 + sec) * 1000 + frac, 'text': body});
      }
    }
    out.sort((a, b) => (a['t'] as int).compareTo(b['t'] as int));
    return out;
  }

  /// 当前行索引：最后一个 t <= pos 的行，都没到就 -1
  static int indexAt(List<Map<String, dynamic>> lines, int posMs) {
    var idx = -1;
    for (var i = 0; i < lines.length; i++) {
      if ((lines[i]['t'] as int) <= posMs) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }

  /// 读同名 .lrc 文件（音频旁边）
  static Future<List<Map<String, dynamic>>> loadFor(String audioPath) async {
    try {
      final base = audioPath.replaceAll(RegExp(r'\.[^.]+$'), '');
      final f = File('$base.lrc');
      if (!await f.exists()) return <Map<String, dynamic>>[];
      final bytes = await f.readAsBytes();
      String text;
      try {
        text = utf8.decode(bytes);
      } catch (_) {
        text = latin1.decode(bytes);
      }
      return parse(text);
    } catch (_) {
      return <Map<String, dynamic>>[];
    }
  }
}
