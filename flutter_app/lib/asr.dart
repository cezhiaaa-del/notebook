import 'dart:convert';
import 'dart:io';

/// 语音识别（ASR）：对齐旧页面 voice.js
/// 配置存 DATA:voice/config.json
/// 适配器：whisper（OpenAI 兼容 multipart）/ volcano_bm（火山·大模型识别，API Key）
class AsrStore {
  static const Map<String, String> providers = {
    'whisper': 'OpenAI 兼容（Whisper）',
    'volcano': '火山·极速版（AppID + Token）',
    'volcano_bm': '火山·大模型识别（API Key）',
  };

  static void Function()? _cancelActiveFn;

  static void cancelActive() {
    final f = _cancelActiveFn;
    _cancelActiveFn = null;
    try {
      f?.call();
    } catch (_) {}
  }

  static void _bindClient(HttpClient c) {
    _cancelActiveFn = () {
      try {
        c.close(force: true);
      } catch (_) {}
    };
  }

  static void _closeClient(HttpClient c) {
    _cancelActiveFn = null;
    try {
      c.close(force: true);
    } catch (_) {}
  }

  static Map<String, dynamic> defaultCfg() => <String, dynamic>{
        'provider': 'whisper',
        'whisper': <String, dynamic>{
          'url': 'https://api.openai.com/v1/audio/transcriptions',
          'key': '',
          'model': 'whisper-1',
          'lang': '',
        },
        'volcano': <String, dynamic>{
          'appid': '',
          'token': '',
          'resource': 'volc.bigasr.auc_turbo',
        },
        'volcano_bm': <String, dynamic>{
          'apiKey': '',
          'resource': 'volc.seedasr.auc',
        },
      };

  static Future<Map<String, dynamic>> load(Directory root) async {
    final cfg = defaultCfg();
    try {
      final f = File('${root.path}/voice/config.json');
      if (await f.exists()) {
        final v = jsonDecode(await f.readAsString());
        if (v is Map) {
          v.forEach((k, val) {
            final key = k.toString();
            if (val is Map && cfg[key] is Map) {
              final sub = cfg[key] as Map;
              val.forEach((kk, vv) => sub[kk.toString()] = vv);
            } else {
              cfg[key] = val;
            }
          });
        }
      }
    } catch (_) {}
    return cfg;
  }

  static Future<void> save(Directory root, Map<String, dynamic> cfg) async {
    try {
      final f = File('${root.path}/voice/config.json');
      await f.parent.create(recursive: true);
      await f.writeAsString(jsonEncode(cfg), flush: true);
    } catch (_) {}
  }

  /// 配置是否完整，返回空串表示可以
  static String problem(Map<String, dynamic> cfg) {
    final pv = (cfg['provider'] ?? 'whisper').toString();
    final c = (cfg[pv] is Map) ? Map<String, dynamic>.from(cfg[pv] as Map) : <String, dynamic>{};
    if (pv == 'whisper') {
      if ((c['url'] ?? '').toString().trim().isEmpty) return '还没填识别接口地址。';
      if ((c['key'] ?? '').toString().trim().isEmpty && RegExp(r'api\.openai\.com', caseSensitive: false).hasMatch((c['url'] ?? '').toString())) {
        return '还没配置语音识别（API Key 是空的）。';
      }
      return '';
    }
    if (pv == 'volcano_bm') {
      return (c['apiKey'] ?? '').toString().trim().isEmpty ? '还没配置语音识别（火山 API Key 是空的）。' : '';
    }
    if (pv == 'volcano') {
      final appid = (c['appid'] ?? '').toString().trim();
      final token = (c['token'] ?? '').toString().trim();
      if (appid.isEmpty || token.isEmpty) return '还没配置语音识别（火山的 AppID / Access Token 是空的）。';
      if ((c['resource'] ?? '').toString().trim().isEmpty) return '还没填 Resource ID。';
      return '';
    }
    return '';
  }

  /// 把音频文件转成文字
  static Future<String> transcribe(
    Map<String, dynamic> cfg,
    String audioPath, {
    String mime = 'audio/webm',
  }) async {
    final pv = (cfg['provider'] ?? 'whisper').toString();
    final c = (cfg[pv] is Map) ? Map<String, dynamic>.from(cfg[pv] as Map) : <String, dynamic>{};
    if (pv == 'whisper') {
      return _whisper(c, audioPath, mime);
    }
    if (pv == 'volcano_bm') {
      return _volcanoBm(c, audioPath, mime);
    }
    return _volcano(c, audioPath, mime);
  }

  static Future<String> _whisper(Map<String, dynamic> c, String path, String mime) async {
    final url = Uri.parse((c['url'] ?? '').toString().trim());
    final bytes = await File(path).readAsBytes();
    var ext = path.contains('.') ? path.split('.').last : 'webm';
    if (ext.length > 5) ext = 'webm';
    final isWav = bytes.length >= 12 && String.fromCharCodes(bytes.sublist(0, 4)) == 'RIFF';
    if (isWav) {
      ext = 'wav';
      mime = 'audio/wav';
    }
    final boundary = '----lunelay${DateTime.now().microsecondsSinceEpoch}';
    final b = BytesBuilder();
    void field(String name, String value) {
      b.add(utf8.encode('--$boundary\r\nContent-Disposition: form-data; name="$name"\r\n\r\n$value\r\n'));
    }

    field('model', (c['model'] ?? 'whisper-1').toString());
    final lang = (c['lang'] ?? '').toString().trim();
    if (lang.isNotEmpty) field('language', lang);
    b.add(utf8.encode('--$boundary\r\nContent-Disposition: form-data; name="file"; filename="a.$ext"\r\nContent-Type: $mime\r\n\r\n'));
    b.add(bytes);
    b.add(utf8.encode('\r\n--$boundary--\r\n'));

    final client = HttpClient()..connectionTimeout = const Duration(seconds: 30);
    _bindClient(client);
    try {
      final req = await client.postUrl(url).timeout(const Duration(seconds: 30));
      req.headers.set('Content-Type', 'multipart/form-data; boundary=$boundary');
      final key = (c['key'] ?? '').toString().trim();
      if (key.isNotEmpty) req.headers.set('Authorization', 'Bearer $key');
      req.add(b.toBytes());
      final resp = await req.close().timeout(const Duration(seconds: 120));
      final raw = await resp.transform(utf8.decoder).join();
      if (resp.statusCode < 200 || resp.statusCode >= 300) {
        throw Exception('识别失败 ${resp.statusCode}：${raw.length > 200 ? raw.substring(0, 200) : raw}');
      }
      final j = jsonDecode(raw);
      final t = (j is Map) ? (j['text'] ?? '') : '';
      return t.toString().trim();
    } finally {
      _closeClient(client);
    }
  }

  static const Map<String, String> volcErr = {
    '45000030': '这个 AppID/Key 没有开通该识别服务（Resource ID 未被授权），或 Resource ID 填错了。',
    '45000010': 'AppID 或 Access Token 不正确，或该应用在控制台不存在。',
    '45000009': '鉴权失败：Access Token 可能已过期，请到控制台重新获取。',
    '45000013': '请求过于频繁或额度不足，稍后再试。',
    '20000001': '识别还在处理中，稍后重试。',
    '45000002': '音频内容有问题（可能太短或全是静音）。',
  };

  static String _volcErrText(String code, String fallback) {
    final m = volcErr[code];
    if (m != null) return m;
    return fallback.isEmpty ? '火山返回错误 $code' : '火山返回错误 $code：$fallback';
  }

  static Map<String, dynamic> _headerOf(Map<String, dynamic> j) {
    final h = j['header'];
    return h is Map ? Map<String, dynamic>.from(h) : <String, dynamic>{};
  }

  static String _uuid() {
    String hex(int n) => n.toRadixString(16).padLeft(4, '0').substring(0, 4);
    final rnd = DateTime.now().microsecondsSinceEpoch;
    return '${hex(rnd & 0xffff)}-${hex((rnd >> 16) & 0xffff)}-4${hex((rnd >> 32) & 0x0fff)}-a${hex((rnd >> 48) & 0x0fff)}-${hex(rnd % 0xffff)}${hex((rnd >> 8) & 0xffff)}';
  }

  static Future<String> _volcano(Map<String, dynamic> c, String path, String mime) async {
    var appid = (c['appid'] ?? '').toString().trim();
    var token = (c['token'] ?? '').toString().trim();
    if (appid.isEmpty || token.isEmpty) throw Exception('还没配置语音识别（火山的 AppID / Access Token 是空的）。');
    final res0 = (c['resource'] ?? '').toString().trim();
    final res = res0.isEmpty ? 'volc.bigasr.auc_turbo' : res0;
    final bytes = await File(path).readAsBytes();
    var fmt = 'webm';
    if (bytes.length >= 12 && String.fromCharCodes(bytes.sublist(0, 4)) == 'RIFF') {
      fmt = 'wav';
    } else if (mime.contains('wav')) {
      fmt = 'wav';
    } else if (mime.contains('ogg')) {
      fmt = 'ogg';
    } else if (mime.contains('mp4')) {
      fmt = 'mp4';
    }
    final b64 = base64Encode(bytes);
    final url = Uri.parse('https://openspeech.bytedance.com/api/v3/auc/bigmodel/recognize/flash');
    final client = HttpClient()..connectionTimeout = const Duration(seconds: 30);
    _bindClient(client);
    try {
      final req = await client.postUrl(url).timeout(const Duration(seconds: 30));
      req.headers.set('Content-Type', 'application/json');
      req.headers.set('X-Api-App-Key', appid);
      req.headers.set('X-Api-Access-Key', token);
      req.headers.set('X-Api-Resource-Id', res);
      req.headers.set('X-Api-Request-Id', '${DateTime.now().millisecondsSinceEpoch}');
      req.add(utf8.encode(jsonEncode({
        'user': {'uid': 'lunelay-${DateTime.now().millisecondsSinceEpoch}'},
        'audio': {'format': fmt, 'data': b64},
        'request': {'model_name': 'bigmodel'},
      })));
      final resp = await req.close().timeout(const Duration(seconds: 120));
      final raw = await resp.transform(utf8.decoder).join();
      Map<String, dynamic>? j;
      try {
        final d = jsonDecode(raw);
        if (d is Map) j = Map<String, dynamic>.from(d);
      } catch (_) {
        throw Exception('火山返回不是 JSON：${raw.length > 120 ? raw.substring(0, 120) : raw}');
      }
      if (resp.statusCode < 200 || resp.statusCode >= 300) {
        final hd = j != null ? _headerOf(j) : <String, dynamic>{};
        final hc = (hd['code'] ?? '').toString();
        if (hc.isNotEmpty) {
          throw Exception('识别失败 ${resp.statusCode}：${_volcErrText(hc, (hd['message'] ?? '').toString())}');
        }
        throw Exception('识别失败 ${resp.statusCode}：${raw.length > 200 ? raw.substring(0, 200) : raw}');
      }
      if (j != null) {
        final r = j['result'];
        String t = '';
        if (r is Map) {
          if (r['text'] != null) t = r['text'].toString().trim();
          if (t.isEmpty && r['result'] is Map) {
            final rr = r['result'] as Map;
            if (rr['text'] != null) t = rr['text'].toString().trim();
          }
        }
        if (t.isEmpty && j['text'] != null) t = j['text'].toString().trim();
        if (t.isNotEmpty) return t;
        final hd = _headerOf(j);
        final hc = (hd['code'] ?? '').toString();
        if (hc.isNotEmpty && hc != '0' && hc != '20000000') {
          throw Exception('火山返回错误 $hc：${_volcErrText(hc, (hd['message'] ?? '').toString())}');
        }
        throw Exception('火山未返回识别文字：${raw.length > 120 ? raw.substring(0, 120) : raw}');
      }
      return '';
    } finally {
      _closeClient(client);
    }
  }

  static Future<String> _volcanoBm(Map<String, dynamic> c, String path, String mime) async {
    final apiKey = (c['apiKey'] ?? '').toString().trim();
    if (apiKey.isEmpty) throw Exception('还没配置语音识别（火山 API Key 是空的）');
    final rid0 = (c['resource'] ?? '').toString().trim();
    final rid = rid0.isEmpty ? 'volc.seedasr.auc' : rid0;
    final bytes = await File(path).readAsBytes();
    final reqId = _uuid();
    final b64 = base64Encode(bytes);
    final client = HttpClient()..connectionTimeout = const Duration(seconds: 30);
    _bindClient(client);
    Future<({int status, String text})> postJson(String url, Map<String, String> extra, Map<String, dynamic> body) async {
      final req = await client.postUrl(Uri.parse(url)).timeout(const Duration(seconds: 30));
      req.headers.set('Content-Type', 'application/json');
      req.headers.set('x-api-key', apiKey);
      req.headers.set('x-api-resource-id', rid);
      req.headers.set('x-api-request-id', reqId);
      extra.forEach((k, v) => req.headers.set(k, v));
      req.add(utf8.encode(jsonEncode(body)));
      final resp = await req.close().timeout(const Duration(seconds: 120));
      final t = await resp.transform(utf8.decoder).join();
      return (status: resp.statusCode, text: t);
    }

    try {
      final sub = await postJson(
        'https://openspeech.bytedance.com/api/v3/auc/bigmodel/submit',
        {'x-api-sequence': '-1'},
        {
          'user': {'uid': 'lunelay'},
          'audio': {'data': b64, 'format': 'wav'},
          'request': {
            'model_name': 'bigmodel',
            'enable_itn': true,
            'enable_punc': true,
            'enable_ddc': false,
            'show_utterances': false,
          },
        },
      );
      Map<String, dynamic>? sj;
      try {
        final d = jsonDecode(sub.text);
        if (d is Map) sj = Map<String, dynamic>.from(d);
      } catch (_) {}
      final sh = sj != null ? _headerOf(sj) : <String, dynamic>{};
      final sc = (sh['code'] ?? '').toString();
      if (sc.isNotEmpty && sc != '20000000') {
        throw Exception('火山提交失败 $sc：${_volcErrText(sc, (sh['message'] ?? '').toString())}');
      }
      for (var tries = 0; tries < 20; tries++) {
        final q = await postJson(
          'https://openspeech.bytedance.com/api/v3/auc/bigmodel/query',
          const {},
          const <String, dynamic>{},
        );
        Map<String, dynamic>? qj;
        try {
          final d = jsonDecode(q.text);
          if (d is Map) qj = Map<String, dynamic>.from(d);
        } catch (_) {}
        if (qj != null) {
          final r = qj['result'];
          if (r is Map) {
            if (r['text'] != null && r['text'].toString().trim().isNotEmpty) {
              return r['text'].toString().trim();
            }
            final rr = r['result'];
            if (rr is Map && rr['text'] != null && rr['text'].toString().trim().isNotEmpty) {
              return rr['text'].toString().trim();
            }
          }
          final h = _headerOf(qj);
          final code = (h['code'] ?? '').toString();
          if (code.isNotEmpty && code != '20000000' && code != '20000001') {
            throw Exception('火山识别失败 $code：${_volcErrText(code, (h['message'] ?? '').toString())}');
          }
        }
        await Future<void>.delayed(const Duration(seconds: 1));
      }
      throw Exception('火山还在处理这段音频，稍后再点「重试」。');
    } finally {
      _closeClient(client);
    }
  }
}
