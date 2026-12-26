import 'dart:convert';
import 'dart:io';

/// 记忆库数据层：对齐旧页面 www/memory.js 的读取/合并/去重/备份逻辑。
/// - 主文件 + .bak 合并去重（防坏文件把记忆弄丢）
/// - 写回前先留上一版备份
/// - 按 title+body 相似度（二元组）合并重复
class MemoryRepo {
  static const int cap = 8; // CORE_CAP

  /// 按 id 或 title|body|owner 去重
  static List<Map<String, dynamic>> dedupe(List<Map<String, dynamic>> list) {
    final seen = <String>{};
    final out = <Map<String, dynamic>>[];
    for (final m in list) {
      final k = (m['id'] ?? '${m['title']}|${m['body']}|${m['owner']}').toString();
      if (seen.contains(k)) continue;
      seen.add(k);
      out.add(m);
    }
    return out;
  }

  /// 读主文件 + 备份，合并去重
  static Future<List<Map<String, dynamic>>> load(Directory root) async {
    Future<List<Map<String, dynamic>>> read(File f) async {
      try {
        if (!await f.exists()) return <Map<String, dynamic>>[];
        final v = jsonDecode(await f.readAsString());
        if (v is List) return v.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
      } catch (_) {}
      return <Map<String, dynamic>>[];
    }
    final dir = Directory('${root.path}/memory');
    final a = await read(File('${dir.path}/memories.json'));
    final b = await read(File('${dir.path}/memories.bak.json'));
    return dedupe([...a, ...b]);
  }

  /// 写回：先备份上一版，再写当前
  static Future<void> save(Directory root, List<Map<String, dynamic>> list) async {
    final dir = Directory('${root.path}/memory');
    await dir.create(recursive: true);
    final mf = File('${dir.path}/memories.json');
    if (await mf.exists()) {
      try {
        final old = await mf.readAsString();
        await File('${dir.path}/memories.bak.json').writeAsString(old, flush: true);
      } catch (_) {}
    }
    await mf.writeAsString(jsonEncode(list), flush: true);
  }

  static Set<String> _grams(String s) {
    final t = s.replaceAll(RegExp(r'[\s\p{P}]', unicode: true), '');
    final g = <String>{};
    if (t.length == 1) {
      g.add(t);
    }
    for (var i = 0; i + 1 < t.length; i++) {
      g.add(t.substring(i, i + 2));
    }
    return g;
  }

  static double sim(String a, String b) {
    final ga = _grams(a), gb = _grams(b);
    if (ga.isEmpty || gb.isEmpty) return 0;
    var hit = 0;
    for (final x in ga) {
      if (gb.contains(x)) hit++;
    }
    final total = ga.length + gb.length;
    return total == 0 ? 0 : (2.0 * hit) / total;
  }

  /// 扫描重复组（相似度 ≥ th，同 owner、同 kind）
  static List<List<int>> scanDupes(List<Map<String, dynamic>> list, {double th = 0.6}) {
    final n = list.length;
    final par = List<int>.generate(n, (i) => i);
    int find(int x) => par[x] == x ? x : (par[x] = find(par[x]));
    for (var i = 0; i < n; i++) {
      if ((list[i]['status'] ?? '') == 'superseded') continue;
      for (var j = i + 1; j < n; j++) {
        if ((list[j]['status'] ?? '') == 'superseded') continue;
        if ((list[i]['owner'] ?? 'user') != (list[j]['owner'] ?? 'user')) continue;
        if ((list[i]['kind'] ?? 'fact') != (list[j]['kind'] ?? 'fact')) continue;
        final t = (list[i]['kind'] == 'episode') ? (th > 0.78 ? th : 0.78) : th;
        final a = '${list[i]['title'] ?? ''}${list[i]['body'] ?? ''}';
        final b = '${list[j]['title'] ?? ''}${list[j]['body'] ?? ''}';
        if (sim(a, b) >= t) {
          final ra = find(i), rb = find(j);
          if (ra != rb) par[ra] = rb;
        }
      }
    }
    final groups = <int, List<int>>{};
    for (var i = 0; i < n; i++) {
      groups.putIfAbsent(find(i), () => <int>[]).add(i);
    }
    return groups.values.where((g) => g.length > 1).toList();
  }

  /// 合并重复组：每组保留 body 最长的一条，hits 累加
  static ({int groups, int removed}) mergeDupes(List<Map<String, dynamic>> list) {
    final gs = scanDupes(list);
    final kill = <int>{};
    for (final g in gs) {
      var best = g.first;
      for (final i in g) {
        if ((list[i]['body'] ?? '').toString().length > (list[best]['body'] ?? '').toString().length) best = i;
      }
      final keep = list[best];
      for (final i in g) {
        if (i == best) continue;
        final m = list[i];
        keep['hits'] = ((keep['hits'] as num?) ?? 0).toInt() + ((m['hits'] as num?) ?? 0).toInt() + 1;
        kill.add(i);
      }
    }
    final removed = kill.length;
    if (removed > 0) {
      final out = <Map<String, dynamic>>[];
      for (var i = 0; i < list.length; i++) {
        if (!kill.contains(i)) out.add(list[i]);
      }
      list
        ..clear()
        ..addAll(out);
    }
    return (groups: gs.length, removed: removed);
  }

  /// 去空：标题和正文都空的直接丢掉
  static int dropEmpty(List<Map<String, dynamic>> list) {
    final before = list.length;
    list.removeWhere((m) => ((m['title'] ?? '').toString().trim().isEmpty &&
        (m['body'] ?? '').toString().trim().isEmpty));
    return before - list.length;
  }

  /// 写入前查重：找到同一件事（同 owner 且相似度 ≥ th）就更新旧条，不新增。
  static Map<String, dynamic>? mergeInto(
    List<Map<String, dynamic>> list,
    Map<String, dynamic> incoming, {
    double th = 0.6,
    bool sameDayOnly = true,
  }) {
    String dayOf(Map<String, dynamic> m) {
      final d = (m['date'] ?? '').toString().trim();
      if (d.isNotEmpty) return d;
      final ts = m['created'];
      if (ts is num && ts > 0) {
        final t = DateTime.fromMillisecondsSinceEpoch(ts.toInt());
        return '${t.year.toString().padLeft(4, '0')}-${t.month.toString().padLeft(2, '0')}-${t.day.toString().padLeft(2, '0')}';
      }
      final n = DateTime.now();
      return '${n.year.toString().padLeft(4, '0')}-${n.month.toString().padLeft(2, '0')}-${n.day.toString().padLeft(2, '0')}';
    }
    final owner = (incoming['owner'] ?? 'user').toString();
    final text = '${incoming['title'] ?? ''}${incoming['body'] ?? ''}';
    Map<String, dynamic>? hit;
    var best = 0.0;
    for (final m in list) {
      if ((m['owner'] ?? 'user').toString() != owner) continue;
      if (m['source'] == 'daily' || m['kind'] == 'daily') continue;
      if (sameDayOnly && dayOf(m) != dayOf(incoming)) continue;
      final r = sim('${m['title'] ?? ''}${m['body'] ?? ''}', text);
      if (r >= th && r > best) {
        best = r;
        hit = m;
      }
    }
    if (hit == null) return null;
    hit['hits'] = ((hit['hits'] as num?) ?? 0).toInt() + 1;
    // 正文：保留更长的，并把新增的细节补进去
    final oldBody = (hit['body'] ?? '').toString().trim();
    final newBody = (incoming['body'] ?? '').toString().trim();
    if (newBody.isNotEmpty && newBody != oldBody) {
      if (oldBody.isEmpty) {
        hit['body'] = newBody;
      } else if (!oldBody.contains(newBody)) {
        hit['body'] = sim(newBody, oldBody) >= 0.9 ? newBody : '$oldBody\n$newBody';
      }
    }
    final oldTitle = (hit['title'] ?? '').toString();
    final newTitle = (incoming['title'] ?? '').toString().trim();
    if (newTitle.isNotEmpty && newTitle.length > oldTitle.length) hit['title'] = newTitle;
    if ((incoming['evidence'] ?? '').toString().isNotEmpty && (hit['evidence'] ?? '').toString().isEmpty) {
      hit['evidence'] = incoming['evidence'];
    }
    final tags = <String>{};
    for (final t in (hit['tags'] as List? ?? const [])) { tags.add(t.toString()); }
    for (final t in (incoming['tags'] as List? ?? const [])) { tags.add(t.toString()); }
    hit['tags'] = tags.toList();
    hit['lastUsed'] = DateTime.now().millisecondsSinceEpoch;
    if ((incoming['date'] ?? '').toString().isNotEmpty) hit['date'] = incoming['date'];
    final sc = (incoming['score'] as num?)?.toInt() ?? 0;
    if (sc > ((hit['score'] as num?) ?? 0).toInt()) hit['score'] = sc;
    return hit;
  }
}
