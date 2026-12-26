import 'dart:convert';
import 'dart:io';
import 'package:flutter/services.dart';
import 'memory_repo.dart';
import 'widget_state.dart';

class ChatStore {
  static const _channel = MethodChannel('lunelay/native');
  Directory? root;
  Map<String, dynamic> settings = <String, dynamic>{};
  List<Map<String, dynamic>> history = <Map<String, dynamic>>[];
  List<Map<String, dynamic>> memories = <Map<String, dynamic>>[];
  List<Map<String, dynamic>> stickers = <Map<String, dynamic>>[];
  static List<Map<String, dynamic>> lastStickers = <Map<String, dynamic>>[];
  List<String> stickerGroups = <String>[];
  String? loadError;

  String get chatDir => '${root!.path}/chat';

  Future<void> load() async {
    loadError = null;
    final base = await _channel.invokeMethod<String>('filesDir');
    if (base == null || base.isEmpty) throw StateError('无法取得应用数据目录');
    root = Directory(base);
    await root!.create(recursive: true);
    await Directory(chatDir).create(recursive: true);
    await WidgetCard.attach(chatDir);

    final sf = File('$chatDir/settings.json');
    if (await sf.exists()) {
      try {
        final v = jsonDecode(await sf.readAsString());
        if (v is Map) settings = Map<String, dynamic>.from(v);
      } catch (e) {
        loadError = '设置读取失败：$e';
      }
    }

    Future<List<Map<String, dynamic>>> readList(File f) async {
      try {
        if (!await f.exists()) return <Map<String, dynamic>>[];
        final v = jsonDecode(await f.readAsString());
        if (v is List) {
          return v.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
        }
      } catch (_) {}
      return <Map<String, dynamic>>[];
    }

    final recent = await readList(File('$chatDir/recent.json'));
    final full = await readList(File('$chatDir/history.json'));
    final picked = full.length >= recent.length ? full : recent;
    for (final m in picked) {
      m.remove('_vurl');
      m.remove('_live');
      final va = (m['va'] ?? '').toString().trim();
      if (va.isNotEmpty && !va.startsWith('/')) {
        m['va'] = '${root!.path}/$va';
      }
    }
    history = picked;
    try { await mergeProactivePending(); } catch (_) {}

    memories = await MemoryRepo.load(root!);
    await _loadStickers();
  }

  Future<void> _loadStickers() async {
    stickers = <Map<String, dynamic>>[];
    stickerGroups = <String>[];
    final metaFile = File('$chatDir/stk-meta.json');
    final dataFile = File('$chatDir/stk-data.json');
    final groupFile = File('$chatDir/stk-groups.json');
    if (await groupFile.exists()) {
      try {
        final g = jsonDecode(await groupFile.readAsString());
        if (g is List) stickerGroups = g.map((e) => e.toString()).toList();
      } catch (_) {}
    }
    if (!stickerGroups.contains('未分类')) stickerGroups.add('未分类');
    if (await metaFile.exists()) {
      try {
        final m = jsonDecode(await metaFile.readAsString());
        Map<String, dynamic> dataMap = <String, dynamic>{};
        if (await dataFile.exists()) {
          try {
            final d = jsonDecode(await dataFile.readAsString());
            if (d is Map) dataMap = Map<String, dynamic>.from(d);
          } catch (_) {}
        }
        if (m is List) {
          for (var i = 0; i < m.length; i++) {
            if (m[i] is! Map) continue;
            final x = Map<String, dynamic>.from(m[i] as Map);
            final data = dataMap['$i|${x['name'] ?? ''}'];
            if (data == null || data.toString().isEmpty) continue;
            x['data'] = data.toString();
            if ((x['group'] ?? '').toString().isEmpty) x['group'] = '未分类';
            stickers.add(x);
            final gp = x['group'].toString();
            if (!stickerGroups.contains(gp)) stickerGroups.add(gp);
          }
        }
      } catch (_) {}
    } else {
      final old = File('$chatDir/stickers.json');
      if (await old.exists()) {
        try {
          final arr = jsonDecode(await old.readAsString());
          if (arr is List) {
            for (final it in arr) {
              if (it is! Map) continue;
              final x = Map<String, dynamic>.from(it);
              if ((x['data'] ?? '').toString().isEmpty) continue;
              if ((x['group'] ?? '').toString().isEmpty) x['group'] = '未分类';
              stickers.add(x);
              final gp = x['group'].toString();
              if (!stickerGroups.contains(gp)) stickerGroups.add(gp);
            }
            await saveStickers();
          }
        } catch (_) {}
      }
    }
    lastStickers = stickers;
  }

  Future<void> saveStickers() async {
    if (root == null) return;
    final map = <String, dynamic>{};
    final meta = <Map<String, dynamic>>[];
    for (var i = 0; i < stickers.length; i++) {
      final x = stickers[i];
      final data = (x['data'] ?? '').toString();
      if (data.isNotEmpty) map['$i|${x['name'] ?? ''}'] = data;
      meta.add({
        'name': x['name'] ?? '',
        'tag': x['tag'] ?? '',
        'group': x['group'] ?? '未分类',
        'fav': x['fav'] == true,
        'lastUse': x['lastUse'] ?? 0,
      });
    }
    await File('$chatDir/stk-data.json').writeAsString(jsonEncode(map), flush: true);
    await File('$chatDir/stk-meta.json').writeAsString(jsonEncode(meta), flush: true);
    await File('$chatDir/stk-groups.json').writeAsString(jsonEncode(stickerGroups), flush: true);
    lastStickers = stickers;
  }

  Future<void> saveHistory() async {
    if (root == null) return;
    final clean = history.map((m) {
      final x = Map<String, dynamic>.from(m);
      x.remove('_live');
      x.remove('_vurl');
      return x;
    }).toList();
    await File('$chatDir/history.json').writeAsString(jsonEncode(clean), flush: true);
    final tail = clean.length > 30 ? clean.sublist(clean.length - 30) : clean;
    await File('$chatDir/recent.json').writeAsString(jsonEncode(tail), flush: true);
    await _saveWidget(clean);
    try {
      if (clean.isNotEmpty && clean.last['role'] == 'assistant' && clean.last['focusDone'] != true) {
        await _channel.invokeMethod('petNewMessage');
      }
    } catch (_) {}
  }

  Future<void> _saveWidget(List<Map<String, dynamic>> clean) async {
    if (root == null) return;
    try {
      final name = displayHe();
      var text = '点一下，回到对话';
      var time = '';
      if (clean.isNotEmpty) {
        final m = clean.last;
        var body = plainContent(m['content']).replaceAll(RegExp(r'\s+'), ' ').trim();
        if (body.isEmpty) body = '[图片]';
        text = body;
        final ts = m['t'];
        if (ts is num) {
          final d = DateTime.fromMillisecondsSinceEpoch(ts.toInt());
          final now = DateTime.now();
          String two(int v) => v.toString().padLeft(2, '0');
          time = (d.year == now.year && d.month == now.month && d.day == now.day)
              ? '${two(d.hour)}:${two(d.minute)}'
              : '${d.month}/${d.day} ${two(d.hour)}:${two(d.minute)}';
        }
      }
      try {
        final av = avatarHe();
        final af = File('$chatDir/widget_avatar.png');
        if (av.startsWith('data:')) {
          final ci = av.indexOf('base64,');
          if (ci > 0) {
            final bytes = base64Decode(av.substring(ci + 7));
            await af.writeAsBytes(bytes, flush: true);
          }
        } else if (await af.exists()) {
          await af.delete();
        }
      } catch (_) {}
      await WidgetCard.setMessage(name, text, time);
    } catch (_) {}
  }
  Future<void> saveMemories() async {
    if (root == null) return;
    await MemoryRepo.save(root!, memories);
  }

  List<Map<String, dynamic>> pendingMem = <Map<String, dynamic>>[];

  Future<void> loadPending() async {
    if (root == null) return;
    try {
      final f = File('${root!.path}/memory/pending.json');
      if (!await f.exists()) return;
      final v = jsonDecode(await f.readAsString());
      if (v is List) {
        pendingMem = v.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
      }
    } catch (_) {}
  }

  Future<void> savePending() async {
    if (root == null) return;
    final dir = Directory('${root!.path}/memory');
    await dir.create(recursive: true);
    await File('${dir.path}/pending.json').writeAsString(jsonEncode(pendingMem), flush: true);
  }

  Future<void> saveSettings() async {
    if (root == null) return;
    await File('$chatDir/settings.json').writeAsString(jsonEncode(settings), flush: true);
  }

  String displayMe() {
    final s = settings;
    final nick = (s['nick'] ?? '').toString().trim();
    final name = (s['nameMe'] ?? '').toString().trim();
    return nick.isNotEmpty ? nick : (name.isNotEmpty ? name : '你');
  }

  String displayHe() {
    final s = settings;
    final en = (s['nameEn'] ?? '').toString().trim();
    if (en.isNotEmpty) return en;
    final name = (s['nameHe'] ?? '').toString().trim();
    return name.isNotEmpty ? name : '助手';
  }

  /// 头像：设置里 avatarMe / avatarHe（data URL 或 http 链接），没有就返回空串。
  String avatarMe() => (settings['avatarMe'] ?? '').toString().trim();
  String avatarHe() => (settings['avatarHe'] ?? '').toString().trim();

  /// 把表情库按旧页面同样的格式整理成提示词片段（列出名字+标签+分组）。
  /// 表情为空时返回空字符串，调用方就不注入。
  static String stickerListText(List<Map<String, dynamic>> stickers) {
    final groups = <String, List<String>>{};
    for (final st in stickers) {
      final name = (st['name'] ?? '').toString().trim();
      if (name.isEmpty) continue;
      final tag = (st['tag'] ?? '').toString().trim();
      final g = (st['group'] ?? '未分类').toString().trim().isEmpty ? '未分类' : (st['group'] ?? '').toString().trim();
      groups.putIfAbsent(g, () => <String>[]).add(tag.isEmpty ? name : '$name（$tag）');
    }
    if (groups.isEmpty) return '';
    final line = groups.entries.map((e) => '${e.key}：${e.value.join('、')}').join('；');
    return line;
  }

  static String _normStkName(String s) => s
      .replaceAll('［', '[')
      .replaceAll('］', ']')
      .replaceAll('（', '(')
      .replaceAll('）', ')')
      .replaceAll('【', '[')
      .replaceAll('】', ']')
      .replaceAll(RegExp(r'\s+'), '')
      .trim();

  static String _stkBase(String s) {
    final t = s.trim();
    final m = RegExp(r'[（(\[［【]').firstMatch(t);
    if (m != null && m.start > 0) return t.substring(0, m.start).trim();
    return t;
  }

  static String _stkDesc(String s) {
    final t = s.trim();
    final m = RegExp(r'[（(\[［【]').firstMatch(t);
    if (m == null || m.start <= 0) return '';
    var d = t.substring(m.start);
    d = d.replaceAll(RegExp(r'^[（(\[［【]+|[）)\]］】]+$'), '');
    return _normStkName(d);
  }

  static Set<String> _stkBigrams(String s) {
    final out = <String>{};
    if (s.length < 2) {
      if (s.isNotEmpty) out.add(s);
      return out;
    }
    for (var i = 0; i < s.length - 1; i++) // ignore: curly_braces_in_flow_control_structures
      out.add(s.substring(i, i + 2));
    return out;
  }

  static int _stkScore(String rawDesc, String full) {
    final a = _stkBigrams(rawDesc);
    final b = _stkBigrams(_stkDesc(full));
    if (a.isEmpty || b.isEmpty) return 0;
    var n = 0;
    for (final x in a) {
      if (b.contains(x)) n++;
    }
    return n;
  }

  static int _stkHash(String s) {
    var h = 7;
    for (final c in s.codeUnits) {
      h = (h * 31 + c) & 0x7fffffff;
    }
    return h;
  }

  /// 表情名统一匹配：完全匹配 → 基础名匹配 → 描述相似度 → 确定性兜底。
  /// 同一个名字必须永远匹配到同一张图，不能在重绘时轮换。
  static Map<String, dynamic>? matchSticker(String rawName, List<Map<String, dynamic>> list) {
    final nm = rawName.trim();
    if (nm.isEmpty || list.isEmpty) return null;
    final nNorm = _normStkName(nm);
    for (final st in list) {
      final full = (st['name'] ?? '').toString().trim();
      final data = (st['data'] ?? '').toString();
      if (full.isEmpty || data.isEmpty) continue;
      if (full == nm || _normStkName(full) == nNorm) return st;
    }
    final baseNorm = _normStkName(_stkBase(nm));
    if (baseNorm.isEmpty) return null;
    Map<String, dynamic>? pick(List<Map<String, dynamic>> group) {
      if (group.isEmpty) return null;
      if (group.length == 1) return group.first;
      final rawDesc = _stkDesc(nm);
      var best = group.first;
      var bestScore = -1;
      for (final st in group) {
        final sc = _stkScore(rawDesc, (st['name'] ?? '').toString());
        if (sc > bestScore) {
          bestScore = sc;
          best = st;
        }
      }
      if (bestScore <= 0) {
        final idx = _stkHash(nm) % group.length;
        best = group[idx];
      }
      return best;
    }

    final same = <Map<String, dynamic>>[];
    for (final st in list) {
      final full = (st['name'] ?? '').toString().trim();
      final data = (st['data'] ?? '').toString();
      if (full.isEmpty || data.isEmpty) continue;
      if (_normStkName(_stkBase(full)) == baseNorm) same.add(st);
    }
    final p1 = pick(same);
    if (p1 != null) return p1;

    final loose = <Map<String, dynamic>>[];
    if (baseNorm.length >= 2) {
      for (final st in list) {
        final full = (st['name'] ?? '').toString().trim();
        final data = (st['data'] ?? '').toString();
        if (full.isEmpty || data.isEmpty) continue;
        final sb = _normStkName(_stkBase(full));
        if (sb.isNotEmpty && (sb.contains(baseNorm) || baseNorm.contains(sb))) loose.add(st);
      }
      final p2 = pick(loose);
      if (p2 != null) return p2;
      final uniq = baseNorm.split('').toSet();
      if (uniq.length == 1) {
        final ch = uniq.first;
        final byChar = <Map<String, dynamic>>[];
        for (final st in list) {
          final full = (st['name'] ?? '').toString().trim();
          final data = (st['data'] ?? '').toString();
          if (full.isEmpty || data.isEmpty) continue;
          if (_normStkName(_stkBase(full)).contains(ch)) byChar.add(st);
        }
        return pick(byChar);
      }
    }
    return null;
  }

  static String? stickerDataOf(String rawName, List<Map<String, dynamic>> list) {
    final st = matchSticker(rawName, list);
    if (st == null) return null;
    return (st['data'] ?? '').toString();
  }

  /// 发给模型的历史里，把模型自己编的假表情名换成图库里真实存在的名字，断开错误模仿循环。
  static String canonicalizeStickerMarkers(String text) {
    if (text.isEmpty || lastStickers.isEmpty || !text.contains('[表情')) return text;
    final re = RegExp(r'\[(表情|用户发了表情)[:：]([^\]]+)\]');
    return text.replaceAllMapped(re, (m) {
      final kind = m.group(1) ?? '表情';
      final raw = m.group(2) ?? '';
      final nm = (matchSticker(raw, lastStickers)?['name'] ?? '').toString();
      if (nm.isEmpty) return m.group(0) ?? '';
      return '[$kind:$nm]';
    });
  }

  static List<String> imagesOf(dynamic c) {
    final out = <String>[];
    if (c is List) {
      for (final p in c) {
        if (p is Map && p['type'] == 'image_url') {
          final iu = p['image_url'];
          final u = iu is Map ? (iu['url'] ?? '').toString() : '';
          if (u.isNotEmpty) out.add(u);
        }
      }
    }
    return out;
  }

  Future<bool> mergeProactivePending() async {
    if (root == null) return false;
    final f = File('$chatDir/proactive_pending.json');
    if (!await f.exists()) return false;
    try {
      final v = jsonDecode(await f.readAsString());
      if (v is List) {
        final have = history.map((m) => '${m['t']}|${m['role']}|${plainContent(m['content'])}').toSet();
        var added = false;
        for (final raw in v) {
          if (raw is! Map) continue;
          final m = Map<String, dynamic>.from(raw);
          m.remove('proactiveKey');
          final sig = '${m['t']}|${m['role']}|${plainContent(m['content'])}';
          if (have.contains(sig)) continue;
          history.add(m);
          have.add(sig);
          added = true;
        }
        if (added) {
          history.sort((a, b) => ((a['t'] as num?)?.toInt() ?? 0).compareTo((b['t'] as num?)?.toInt() ?? 0));
        }
        await f.delete();
        if (added) await saveHistory();
        return added;
      }
    } catch (_) {}
    return false;
  }
  Future<void> syncFromDisk() async {
    if (root == null) return;
    try {
      final sf = File('$chatDir/settings.json');
      if (await sf.exists()) {
        final v = jsonDecode(await sf.readAsString());
        if (v is Map && v['proactiveLastKey'] != null) {
          settings['proactiveLastKey'] = v['proactiveLastKey'];
        }
      }
    } catch (_) {}
    try {
      final f = File('$chatDir/history.json');
      if (await f.exists()) {
        final v = jsonDecode(await f.readAsString());
        if (v is List) {
          final disk = v.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
          String sig(Map<String, dynamic> m) => '${m['t']}|${m['role']}|${plainContent(m['content'])}';
          final have = history.map(sig).toSet();
          var added = false;
          for (final m in disk) {
            if (have.contains(sig(m))) continue;
            history.add(m);
            have.add(sig(m));
            added = true;
          }
          if (added) {
            history.sort((a, b) => ((a['t'] as num?)?.toInt() ?? 0).compareTo((b['t'] as num?)?.toInt() ?? 0));
          }
        }
      }
    } catch (_) {}
    await mergeProactivePending();
  }
  static String plainContent(dynamic c) {
    if (c is String) return c;
    if (c is List) {
      final out = <String>[];
      for (final p in c) {
        if (p is Map) {
          if (p['type'] == 'text' && p['text'] != null) out.add(p['text'].toString());
          else if (p['type'] == 'image_url') out.add('[图片]');
        }
      }
      return out.join('\n');
    }
    return c == null ? '' : c.toString();
  }
}
