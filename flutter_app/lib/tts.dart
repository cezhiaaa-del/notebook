import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';
import 'package:flutter/services.dart';

/// 原生 TTS：对齐旧页面 tts.js 的豆包（火山引擎）HTTP 非流式接口。
/// 配置存 settings['tts']，结构：{provider, auto, doubao:{appid,token,voice,cluster}, sample}
class TtsService {
  static const String defaultVoice = 'zh_female_shuangkuaisisi_moon_bigtts';
  static const String defaultSample = '你好，这是一段试听语音，听听声音合不合适。';

  static Map<String, dynamic> cfgOf(Map<String, dynamic> settings) {
    final v = settings['tts'];
    if (v is Map) return Map<String, dynamic>.from(v);
    return <String, dynamic>{};
  }

  static Map<String, dynamic> doubaoOf(Map<String, dynamic> settings) {
    final c = cfgOf(settings);
    final d = c['doubao'];
    if (d is Map) return Map<String, dynamic>.from(d);
    return <String, dynamic>{};
  }

  /// 清理文本：去掉 [表情:xxx]、HTML、代码块、颜文字（对齐 tts.js clean）
  static String clean(String t) {
    var s = t;
    s = s.replaceAll('[语音]', ' ');
    s = s.replaceAll(RegExp(r'\[(?:用户发了表情|表情)[:：][^\]]*\]'), ' ');
    s = s.replaceAll(RegExp(r'<[^>]+>'), ' ');
    s = s.replaceAll(RegExp(r'```[\s\S]*?```'), ' ');
    s = s.replaceAll(RegExp(r'[*_`#>|]'), ' ');
    s = s.replaceAll(RegExp(r'[~～^°▽ω∀`´◡‿≧≦ಥツシว]+'), ' ');
    s = s.replaceAll(RegExp(r'[\u0600-\u06FF\u0E00-\u0E7F]+'), ' ');
    s = s.replaceAll(RegExp(r'\s+'), ' ');
    return s.trim();
  }

  /// 豆包 HTTP 非流式合成，返回 mp3 字节
  static Future<Uint8List> doubaoSynthesize(String text, Map<String, dynamic> cfg) async {
    final appid = (cfg['appid'] ?? '').toString().trim();
    final token = (cfg['token'] ?? '').toString().trim();
    final voice = (cfg['voice'] ?? '').toString().trim();
    final cluster = (cfg['cluster'] ?? 'volcano_tts').toString().trim();
    if (appid.isEmpty || token.isEmpty) throw StateError('还没填豆包的 AppID / Token');
    if (voice.isEmpty) throw StateError('还没填音色 ID');
    final body = <String, dynamic>{
      'app': {'appid': appid, 'token': 'access_token', 'cluster': cluster},
      'user': {'uid': 'lunelay-${DateTime.now().millisecondsSinceEpoch}'},
      'audio': {
        'voice_type': voice,
        'encoding': 'mp3',
        'speed_ratio': 1.0,
        'volume_ratio': 1.0,
        'pitch_ratio': 1.0,
      },
      'request': {
        'reqid': 'req-${DateTime.now().millisecondsSinceEpoch}-${DateTime.now().microsecondsSinceEpoch % 100000}',
        'text': text,
        'text_type': 'plain',
        'operation': 'query',
      },
    };
    final client = HttpClient()..connectionTimeout = const Duration(seconds: 20);
    try {
      final req = await client.postUrl(Uri.parse('https://openspeech.bytedance.com/api/v1/tts'));
      req.headers.set('Content-Type', 'application/json');
      req.headers.set('Authorization', 'Bearer;$token');
      req.add(utf8.encode(jsonEncode(body)));
      final resp = await req.close().timeout(const Duration(seconds: 60));
      final raw = await resp.transform(utf8.decoder).join();
      if (resp.statusCode < 200 || resp.statusCode >= 300) {
        throw StateError('豆包 HTTP ${resp.statusCode}：${raw.length > 200 ? raw.substring(0, 200) : raw}');
      }
      final j = jsonDecode(raw);
      if (j is! Map) throw StateError('豆包返回不是 JSON');
      final code = j['code'];
      if (code != 3000) {
        throw StateError('豆包合成失败 code=$code：${j['message'] ?? ''}');
      }
      final data = (j['data'] ?? '').toString();
      if (data.isEmpty) throw StateError('豆包没有返回音频数据');
      return base64Decode(data);
    } finally {
      client.close(force: true);
    }
  }

  /// 播放本地 mp3 文件（调用 Android 原生 MediaPlayer）
  static Future<void> playFile(String path) async {
    const MethodChannel ch = MethodChannel('lunelay/native');
    await ch.invokeMethod('playAudio', {'path': path});
  }
  static Future<void> playFileAndWait(String path) async {
    const MethodChannel ch = MethodChannel('lunelay/native');
    await ch.invokeMethod('playAudioWait', {'path': path});
  }

  static Future<void> stopPlay() async {
    const MethodChannel ch = MethodChannel('lunelay/native');
    await ch.invokeMethod('stopAudio');
  }

  /// 试听：合成后写入临时文件，返回文件路径（供播放器播放）
  static Future<String> synthesizeToFile(String text, Map<String, dynamic> settings, String tmpDir) async {
    final cleanText = clean(text);
    if (cleanText.isEmpty) throw StateError('没有可朗读的文字');
    final bytes = await doubaoSynthesize(cleanText, doubaoOf(settings));
    final f = File('$tmpDir/tts_try_${DateTime.now().millisecondsSinceEpoch}.mp3');
    await f.parent.create(recursive: true);
    await f.writeAsBytes(bytes, flush: true);
    return f.path;
  }

  // 常见豆包音色（可选，方便填写）
  static const List<Map<String, String>> voicePresets = [
    {'id': 'zh_female_shuangkuaisisi_moon_bigtts', 'name': '爽快思思（女）'},
    {'id': 'zh_female_tianmeixiaoyuan_moon_bigtts', 'name': '甜美小源（女）'},
    {'id': 'zh_female_wenrouxiaoya_moon_bigtts', 'name': '温柔小雅（女）'},
    {'id': 'zh_male_yuanboxiaoshu_moon_bigtts', 'name': '渊博小叔（男）'},
    {'id': 'zh_male_shaonianzixin_moon_bigtts', 'name': '少年梓辛（男）'},
  ];
}
