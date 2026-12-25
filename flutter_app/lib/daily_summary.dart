import 'dart:convert';
import 'dart:io';

import 'chat_store.dart';

/// 每日小结：每晚由 Ash 用第一人称写今天真实发生过的聊天，存进记忆库（带日期）。
/// - 只用当天聊天记录做素材，不许编造
/// - 没聊天的那天不写
/// - 同一天只写一次
class DailySummary {
  static bool _running = false;

  static String _ymd(DateTime d) =>
      '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

  static bool _hasDaily(ChatStore store, String date) {
    return store.memories.any((m) => (m['source'] ?? '') == 'daily' && (m['date'] ?? '').toString() == date);
  }

  /// 由定时器 / 启动时调用。
  static Future<void> maybeRun(ChatStore store) async {
    if (_running) return;
    if (store.root == null) return;
    if (store.settings['dailySummaryOn'] == false) return;
    if ((store.settings['apiKey'] ?? '').toString().trim().isEmpty) return;

    // 按日期分组当天真实消息
    final groups = <String, List<Map<String, dynamic>>>{};
    for (final m in store.history) {
      if (m['_live'] == true || m['note'] == true) continue;
      final role = m['role'];
      if (role != 'user' && role != 'assistant') continue;
      final ts = (m['t'] is num) ? (m['t'] as num).toInt() : 0;
      if (ts <= 0) continue;
      final pt = ChatStore.plainContent(m['content']).trim();
      if (pt.isEmpty) continue;
      final key = _ymd(DateTime.fromMillisecondsSinceEpoch(ts));
      groups.putIfAbsent(key, () => <Map<String, dynamic>>[]).add(m);
    }
    if (groups.isEmpty) return;

    final now = DateTime.now();
    final today = _ymd(now);
    final keys = groups.keys.toList()..sort();
    _running = true;
    var changed = false;
    try {
      for (final key in keys) {
        // 今天要等到晚上 23 点后才写
        if (key == today && now.hour < 23) continue;
        if (_hasDaily(store, key)) continue;
        // 太久以前的旧账就不补了（只补最近 7 天）
        final day = DateTime.tryParse(key);
        if (day != null && now.difference(day).inDays > 7) continue;
        try {
          final summary = await _generate(store, key, groups[key]!);
          if (summary == null || summary.trim().isEmpty) continue;
          _addMemory(store, key, summary.trim());
          changed = true;
        } catch (_) {}
      }
      if (changed) await store.saveMemories();
    } finally {
      _running = false;
    }
  }

  static Future<String?> _generate(ChatStore store, String date, List<Map<String, dynamic>> msgs) async {
    final s = store.settings;
    final key = (s['apiKey'] ?? '').toString().trim();
    if (key.isEmpty) return null;
    var base = (s['baseUrl'] ?? 'https://api.deepseek.com/v1').toString().trim();
    while (base.endsWith('/')) {
      base = base.substring(0, base.length - 1);
    }
    final me = store.displayMe();
    final he = store.displayHe();
    final lines = <String>[];
    var total = 0;
    for (final m in msgs) {
      var t = ChatStore.plainContent(m['content']).replaceAll(RegExp(r'\s+'), ' ').trim();
      if (t.isEmpty) continue;
      if (t.length > 160) t = t.substring(0, 160);
      final ln = '${m['role'] == 'user' ? me : he}：$t';
      if (total + ln.length > 9000) break;
      total += ln.length;
      lines.add(ln);
    }
    if (lines.isEmpty) return null;

    final sys = '''你是${he}。现在是深夜，她在写今天的日记小结。
请用第一人称（“我”）写几句今天发生的事，存进自己的记忆里。
硬性要求：
1. 只能写下面聊天记录里真实出现过的内容，不许编造任何没发生的事、没说过的话、没出现的人、没去过的地方、没有的情绪。
2. 拿不准是不是真发生过，就不写。
3. 写 2～5 句中文短句，像自己随手记的，自然口语，不要标题、日期、列表、引号，不要提到“聊天记录”“小结”这些词。
4. 只输出正文，不要任何解释。''';
    final user = '日期：$date\n今天的聊天记录：\n${lines.join('\n')}';

    final client = HttpClient()..connectionTimeout = const Duration(seconds: 25);
    try {
      final uri = Uri.parse('$base/chat/completions');
      final req = await client.postUrl(uri);
      req.headers.contentType = ContentType.json;
      req.headers.set('Authorization', 'Bearer $key');
      req.write(jsonEncode(<String, dynamic>{
        'model': (s['model'] ?? 'deepseek-v4-pro').toString(),
        'stream': false,
        'temperature': 0.4,
        'messages': [
          {'role': 'system', 'content': sys},
          {'role': 'user', 'content': user},
        ],
      }));
      final resp = await req.close().timeout(const Duration(seconds: 90));
      final body = await resp.transform(utf8.decoder).join();
      if (resp.statusCode < 200 || resp.statusCode >= 300) return null;
      final j = jsonDecode(body);
      if (j is! Map) return null;
      final choices = j['choices'];
      if (choices is! List || choices.isEmpty) return null;
      final msg = choices[0] is Map ? (choices[0] as Map)['message'] : null;
      var out = msg is Map ? (msg['content'] ?? '').toString() : '';
      out = out.replaceAll(RegExp(r'<think>[\s\S]*?</think>', caseSensitive: false), '');
      out = out.replaceAll(RegExp(r'<thinking>[\s\S]*?</thinking>', caseSensitive: false), '');
      out = out.replaceAll(RegExp(r'<[^>]+>'), '');
      out = out.trim();
      if (out.length > 600) out = out.substring(0, 600);
      return out;
    } finally {
      client.close(force: true);
    }
  }

  static void _addMemory(ChatStore store, String date, String body) {
    final now = DateTime.now().millisecondsSinceEpoch;
    final item = <String, dynamic>{
      'id': 'daily_$date',
      'title': '每日小结 $date',
      'body': body,
      'owner': 'assistant',
      'score': 4,
      'hits': 0,
      'created': now,
      'source': 'daily',
      'pinned': false,
      'evidence': '',
      'kind': 'daily',
      'tags': <String>['每日小结', '日记', date],
      'mood': '',
      'date': date,
      'links': <String>[],
    };
    // 已有同一天的就只更新内容
    for (var i = 0; i < store.memories.length; i++) {
      final m = store.memories[i];
      if ((m['source'] ?? '') == 'daily' && (m['date'] ?? '').toString() == date) {
        store.memories[i] = item;
        return;
      }
    }
    store.memories.add(item);
  }
}