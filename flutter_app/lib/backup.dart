import 'dart:convert';
import 'dart:io';

/// 备份导出 / 恢复：对齐旧页面 chat-extras.js 里的 Backup
///   pack = {app:'chat-backup', v:1, at:ISO, files:{相对路径: 文本}}
///   目录范围：chat / notebook / wallet / call / memory，只收 *.json
///   永远不导出 apiKey；背景图 chat/bg.json 也不收
class Backup {
  static const List<String> dirs = ['chat', 'notebook', 'wallet', 'call', 'memory'];

  static final RegExp _ok = RegExp(r'^(chat|notebook|wallet|call|memory)/[\w\-./]+\.json$');

  static bool okPath(String p) => _ok.hasMatch(p) && !p.contains('..') && p != 'chat/bg.json';

  static Future<List<String>> _walk(Directory root, String rel) async {
    final d = Directory('${root.path}/$rel');
    if (!await d.exists()) return <String>[];
    final out = <String>[];
    try {
      await for (final e in d.list(followLinks: false)) {
        final name = e.path.split('/').last;
        if (e is Directory) {
          out.addAll(await _walk(root, '$rel/$name'));
        } else if (e is File) {
          out.add('$rel/$name');
        }
      }
    } catch (_) {}
    return out;
  }

  /// 收集所有要进备份的文本文件
  static Future<Map<String, String>> collect(Directory root) async {
    final files = <String, String>{};
    for (final d in dirs) {
      for (final p in await _walk(root, d)) {
        if (!okPath(p)) continue;
        try {
          final f = File('${root.path}/$p');
          var s = await f.readAsString();
          if (p == 'chat/settings.json') {
            try {
              final o = jsonDecode(s);
              if (o is Map) {
                o.remove('apiKey');
                o.remove('webSearchKey');
                s = jsonEncode(o);
              }
            } catch (_) {}
          }
          files[p] = s;
        } catch (_) {}
      }
    }
    return files;
  }

  static String stamp([DateTime? t]) {
    final d = t ?? DateTime.now();
    String p(int n) => n.toString().padLeft(2, '0');
    return '${d.year}${p(d.month)}${p(d.day)}-${p(d.hour)}${p(d.minute)}';
  }

  /// 导出到 Documents 外的本地目录（应用私有 files/backup/）
  static Future<({String path, int count})> exportAll(Directory root) async {
    final files = await collect(root);
    final pack = jsonEncode({
      'app': 'chat-backup',
      'v': 1,
      'at': DateTime.now().toIso8601String(),
      'files': files,
    });
    final dir = Directory('${root.path}/backup');
    await dir.create(recursive: true);
    final f = File('${dir.path}/Lunelay-backup-${stamp()}.json');
    await f.writeAsString(pack, flush: true);
    return (path: f.path, count: files.length);
  }

  /// 导出聊天记录为纯文本
  static Future<({String path, int count})> exportChatText(
    Directory root,
    List<Map<String, dynamic>> history,
  ) async {
    String fmtT(int ms) {
      if (ms <= 0) return '';
      final d = DateTime.fromMillisecondsSinceEpoch(ms);
      String p(int n) => n.toString().padLeft(2, '0');
      return '${d.year}-${p(d.month)}-${p(d.day)} ${p(d.hour)}:${p(d.minute)}';
    }

    final lines = <String>[];
    for (final m in history) {
      final who = (m['role'] == 'user') ? 'user' : 'char';
      final body = (m['v'] == 1)
          ? '[语音：${(m['vtext'] ?? '').toString().replaceAll('[语音]', '')}]'
          : (m['content'] ?? '').toString();
      lines.add('[${fmtT((m['t'] as num?)?.toInt() ?? 0)}] $who：$body'.replaceAll('\r\n', ' '));
    }
    final dir = Directory('${root.path}/backup');
    await dir.create(recursive: true);
    final d = DateTime.now();
    String p(int n) => n.toString().padLeft(2, '0');
    final name = 'chat-${d.year}${p(d.month)}${p(d.day)}.txt';
    final f = File('${dir.path}/$name');
    await f.writeAsString(lines.join('\r\n'), flush: true);
    return (path: f.path, count: history.length);
  }

  /// 校验并解析备份文本
  static Map<String, String> parse(String text) {
    dynamic pack;
    try {
      pack = jsonDecode(text);
    } catch (_) {
      throw const FormatException('这不是有效的备份文件');
    }
    if (pack is! Map || pack['app'] != 'chat-backup' || pack['files'] is! Map) {
      throw const FormatException('这不是本 App 的备份文件');
    }
    final out = <String, String>{};
    for (final e in (pack['files'] as Map).entries) {
      final k = e.key.toString();
      if (!okPath(k)) continue;
      out[k] = (e.value ?? '').toString();
    }
    if (out.isEmpty) {
      throw const FormatException('备份里没有可恢复的文件');
    }
    return out;
  }

  /// 恢复：覆盖对应文件，但保留现在的 apiKey 与联网 Key
  static Future<int> restore(Directory root, Map<String, String> files) async {
    String keepKey = '';
    String keepWebKey = '';
    try {
      final sf = File('${root.path}/chat/settings.json');
      if (await sf.exists()) {
        final o = jsonDecode(await sf.readAsString());
        if (o is Map) {
          keepKey = (o['apiKey'] ?? '').toString();
          keepWebKey = (o['webSearchKey'] ?? '').toString();
        }
      }
    } catch (_) {}

    var n = 0;
    for (final e in files.entries) {
      var s = e.value;
      if (e.key == 'chat/settings.json') {
        try {
          final o = jsonDecode(s);
          if (o is Map) {
            o['apiKey'] = keepKey;
            o['webSearchKey'] = keepWebKey;
            s = jsonEncode(o);
          }
        } catch (_) {}
      }
      final f = File('${root.path}/${e.key}');
      await f.parent.create(recursive: true);
      await f.writeAsString(s, flush: true);
      n++;
    }
    return n;
  }
}
