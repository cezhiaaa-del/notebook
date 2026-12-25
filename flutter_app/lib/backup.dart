import 'dart:convert';
import 'dart:io';
import 'package:flutter/services.dart';
import 'chat_store.dart';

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
                _stripKeys(o);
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
  static bool _isSecretName(String k) {
    final l = k.toLowerCase();
    return l.contains('key') || l.contains('secret') || l.endsWith('token') || l.contains('authorization');
  }
  static void _stripKeys(dynamic o) {
    if (o is Map) {
      final rm = <dynamic>[];
      o.forEach((k, v) {
        if (_isSecretName(k.toString())) {
          rm.add(k);
        } else {
          _stripKeys(v);
        }
      });
      for (final k in rm) {
        o.remove(k);
      }
    } else if (o is List) {
      for (final v in o) {
        _stripKeys(v);
      }
    }
  }
  static Future<int> restore(Directory root, Map<String, String> files) async {
    final keepKeys = <String, dynamic>{};
    try {
      final sf = File('${root.path}/chat/settings.json');
      if (await sf.exists()) {
        final o = jsonDecode(await sf.readAsString());
        if (o is Map) {
          o.forEach((k, v) {
            if (_isSecretName(k.toString())) keepKeys[k.toString()] = v;
          });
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
            keepKeys.forEach((k, v) => o[k] = v);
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

  // ===== 自动备份到公共目录 Download/AshBackup =====
  static Directory get publicDir => Directory('/storage/emulated/0/Download/AshBackup');
  static Future<bool> hasAllFiles() async {
    try {
      final b = await const MethodChannel('lunelay/native').invokeMethod('hasAllFiles');
      return b == true;
    } catch (_) {
      return false;
    }
  }
  static Future<void> openAllFiles() async {
    try {
      await const MethodChannel('lunelay/native').invokeMethod('openAllFiles');
    } catch (_) {}
  }
  static Future<({String path, int count})> exportPublic(Directory root) async {
    final files = await collect(root);
    final dir = publicDir;
    await dir.create(recursive: true);
    final now = DateTime.now();
    final pack = jsonEncode({
      'app': 'chat-backup',
      'v': 1,
      'at': now.toIso8601String(),
      'files': files,
    });
    final f = File('${dir.path}/Lunelay-backup-${stamp(now)}.json');
    await f.writeAsString(pack, flush: true);
    await prune(dir, 7);
    return (path: f.path, count: files.length);
  }
  static Future<void> prune(Directory dir, int keep) async {
    try {
      final list = await listPublic(dir);
      for (var i = keep; i < list.length; i++) {
        try {
          await list[i].delete();
        } catch (_) {}
      }
    } catch (_) {}
  }
  static Future<List<File>> listPublic([Directory? d]) async {
    final dir = d ?? publicDir;
    final out = <File>[];
    try {
      if (!await dir.exists()) return out;
      await for (final e in dir.list(followLinks: false)) {
        if (e is File) {
          final n = e.path.split('/').last;
          if (n.startsWith('Lunelay-backup-') && n.endsWith('.json')) out.add(e);
        }
      }
    } catch (_) {}
    out.sort((a, b) => b.path.split('/').last.compareTo(a.path.split('/').last));
    return out;
  }
  static Future<bool> maybeAutoDaily(ChatStore store) async {
    final root = store.root;
    if (root == null) return false;
    final last = (store.settings['lastBackupAt'] is num) ? (store.settings['lastBackupAt'] as num).toInt() : 0;
    final now = DateTime.now();
    if (last > 0) {
      final d = DateTime.fromMillisecondsSinceEpoch(last);
      if (d.year == now.year && d.month == now.month && d.day == now.day) return false;
    }
    if (!await hasAllFiles()) return false;
    try {
      final r = await exportPublic(root);
      store.settings['lastBackupAt'] = DateTime.now().millisecondsSinceEpoch;
      store.settings['lastBackupPath'] = r.path;
      await store.saveSettings();
      return true;
    } catch (_) {
      return false;
    }
  }
}
