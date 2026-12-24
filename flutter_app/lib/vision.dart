import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

/// 识图（两段式）：先把图发给视觉模型拿文字描述，再交给聊天模型
/// 对齐旧页面 vision.js：配置存 DATA:vision/config.json，描述缓存 DATA:vision/cache.json
class VisionStore {
  static const String promptDesc =
      '用自然、具体的中文描述这张图。先说最要紧的：画面里是谁或什么、在做什么、表情和情绪如何；如果有文字，把文字按原文写出来并说明它在什么位置。不要用「这是一张图片」「图中」开头，不要评论、不要加评价，直接给内容，尽量在 120 字以内。';
  static const String promptText =
      '只把图里的文字原样提取出来，保持原有的换行和顺序。不要描述画面，不要任何解释。如果没有任何文字，就只回答：（无文字）。';

  static Map<String, dynamic> defaultCfg() => <String, dynamic>{
        'on': false,
        'url': 'https://open.bigmodel.cn/api/paas/v4',
        'key': '',
        'model': 'glm-4v-flash',
        'mode': 'desc',
      };

  static Future<Map<String, dynamic>> load(Directory root) async {
    final cfg = defaultCfg();
    try {
      final f = File('${root.path}/vision/config.json');
      if (await f.exists()) {
        final v = jsonDecode(await f.readAsString());
        if (v is Map) {
          v.forEach((k, val) => cfg[k.toString()] = val);
        }
      }
    } catch (_) {}
    return cfg;
  }

  static Future<void> save(Directory root, Map<String, dynamic> cfg) async {
    try {
      final f = File('${root.path}/vision/config.json');
      await f.parent.create(recursive: true);
      await f.writeAsString(jsonEncode(cfg), flush: true);
    } catch (_) {}
  }

  /// 把 dataUrl 或本地文件读成 base64 + mime
  static Future<({String b64, String mime})?> readImage(String src) async {
    if (src.startsWith('data:image/')) {
      final i = src.indexOf(',');
      if (i < 0) return null;
      final head = src.substring(5, i);
      final mime = head.split(';').first;
      return (b64: src.substring(i + 1), mime: mime);
    }
    try {
      var path = src;
      if (path.startsWith('file://')) path = path.substring(7);
      final f = File(path);
      if (!await f.exists()) return null;
      final bytes = await f.readAsBytes();
      final low = path.toLowerCase();
      final mime = low.endsWith('.png')
          ? 'image/png'
          : low.endsWith('.webp')
              ? 'image/webp'
              : low.endsWith('.gif')
                  ? 'image/gif'
                  : 'image/jpeg';
      return (b64: base64Encode(bytes), mime: mime);
    } catch (_) {
      return null;
    }
  }

  /// 调视觉模型拿描述
  static Future<String> ask(
    Map<String, dynamic> cfg,
    String src, {
    String? prompt,
  }) async {
    final img = await readImage(src);
    if (img == null) throw Exception('图片读不出来');
    var base = (cfg['url'] ?? '').toString().trim();
    if (base.endsWith('/')) base = base.substring(0, base.length - 1);
    if (base.isEmpty) throw Exception('还没填识图接口地址');
    final url = Uri.parse('$base/chat/completions');
    final body = <String, dynamic>{
      'model': (cfg['model'] ?? 'glm-4v-flash').toString(),
      'messages': [
        {
          'role': 'user',
          'content': [
            {'type': 'text', 'text': prompt ?? promptDesc},
            {
              'type': 'image_url',
              'image_url': {'url': 'data:${img.mime};base64,${img.b64}'},
            },
          ],
        }
      ],
      'max_tokens': 512,
    };
    final client = HttpClient()..connectionTimeout = const Duration(seconds: 30);
    try {
      final req = await client.postUrl(url).timeout(const Duration(seconds: 30));
      req.headers.set('Content-Type', 'application/json');
      req.headers.set('Authorization', 'Bearer ${(cfg['key'] ?? '').toString()}');
      req.add(utf8.encode(jsonEncode(body)));
      final resp = await req.close().timeout(const Duration(seconds: 60));
      final raw = await resp.transform(utf8.decoder).join();
      if (resp.statusCode < 200 || resp.statusCode >= 300) {
        throw Exception('识图失败 ${resp.statusCode}：${raw.length > 200 ? raw.substring(0, 200) : raw}');
      }
      final j = jsonDecode(raw);
    final msg = (j is Map && j['choices'] is List && (j['choices'] as List).isNotEmpty)
        ? (j['choices'][0]['message']['content'] ?? '')
        : '';
    var out = '';
    if (msg is String) {
      out = msg;
    } else if (msg is List) {
      for (final p in msg) {
        if (p is Map && p['text'] != null) out += p['text'].toString();
      }
    }
    return out.trim();
      } finally {
        client.close();
      }
  }
}
