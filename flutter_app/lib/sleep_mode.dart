import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;
import 'dart:typed_data';
import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/material.dart';
import 'chat_store.dart';
import 'music_store.dart';
import 'pet.dart';

/// 睡前模式配置：
/// settings['sleep'] = {on: bool, start: 'HH:mm', duration: 15|30|60,
///   source: 'noise'|'playlist', trackUrl: '', trackName: ''}
class SleepMode {
  static bool active = false;
  static Map<String, dynamic> cfgOf(Map<String, dynamic> settings) {
    final base = <String, dynamic>{
      'on': false,
      'start': '23:00',
      'duration': 15,
      'source': 'noise',
      'trackUrl': '',
      'trackName': '',
    };
    final v = settings['sleep'];
    if (v is Map) {
      for (final e in v.entries) {
        base[e.key.toString()] = e.value;
      }
    }
    return base;
  }

  static void save(Map<String, dynamic> settings, Map<String, dynamic> cfg) {
    settings['sleep'] = cfg;
  }

  static String _ymd(DateTime d) =>
      '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

  static String _today(DateTime d) => _ymd(d);

  static String nowHm([DateTime? t]) {
    final d = t ?? DateTime.now();
    return '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
  }

  /// 到点自动进入（同一分钟只触发一次）
  static Future<bool> shouldAutoEnter(ChatStore store) async {
    final c = cfgOf(store.settings);
    if (c['on'] != true) return false;
    final now = DateTime.now();
    if (nowHm(now) != (c['start'] ?? '23:00').toString()) return false;
    final key = _today(now) + ' ' + (c['start'] ?? '');
    if ((store.settings['sleepLastAuto'] ?? '').toString() == key) return false;
    store.settings['sleepLastAuto'] = key;
    await store.saveSettings();
    return true;
  }

  static Future<String> goodnight(ChatStore store) async {
    final s = store.settings;
    final he = store.displayHe();
    final me = store.displayMe();
    final now = DateTime.now();
    final today = _today(now);
    // 今日聊天原文
    final lines = <String>[];
    var chars = 0;
    for (final m in store.history) {
      if (m['_live'] == true || m['note'] == true) continue;
      final role = m['role'];
      if (role != 'user' && role != 'assistant') continue;
      final ts = (m['t'] is num) ? (m['t'] as num).toInt() : 0;
      if (ts <= 0) continue;
      final d = DateTime.fromMillisecondsSinceEpoch(ts);
      if (_today(d) != today) continue;
      var t = ChatStore.plainContent(m['content']).replaceAll(RegExp(r'\s+'), ' ').trim();
      if (t.isEmpty) continue;
      if (t.length > 120) t = t.substring(0, 120);
      final ln = '${role == 'user' ? me : he}：$t';
      if (chars + ln.length > 4000) break;
      chars += ln.length;
      lines.add(ln);
    }
    // 今日每日小结
    String sum = '';
    for (final m in store.memories) {
      if ((m['source'] ?? '') == 'daily' && (m['date'] ?? '').toString() == today) {
        sum = (m['body'] ?? '').toString().trim();
        break;
      }
    }
    final key = (s['apiKey'] ?? '').toString().trim();
    if (key.isNotEmpty) {
      var base = (s['baseUrl'] ?? 'https://api.deepseek.com/v1').toString().trim();
      while (base.endsWith('/')) {
        base = base.substring(0, base.length - 1);
      }
      final sys = '''你是$he。现在是深夜，睡前你要用第一人称对$me说一句晚安。
硬性要求：
1. 只能用下面今天聊天记录或今日小结里真实出现过的事，最多轻轻提一件今天真实发生的事；没有就只说晚安，不许编造任何没发生的事、没说过的话、没出现的人。
2. 不要提“聊天记录”“每日小结”“记录”这些词。
3. 用“你”称呼$me；说到别人该用他/她就保留。
4. 只说一句话，40字以内，温柔自然，不要引号、标题、表情符号。
5. 只输出这句话。''';
      final user = '日期：$today\n今日小结：${sum.isEmpty ? '（无）' : sum}\n今天聊天片段：\n${lines.isEmpty ? '（今天没有聊天）' : lines.join('\n')}';
      final client = HttpClient()..connectionTimeout = const Duration(seconds: 15);
      try {
        final req = await client.postUrl(Uri.parse('$base/chat/completions'));
        req.headers.contentType = ContentType.json;
        req.headers.set('Authorization', 'Bearer $key');
        req.write(jsonEncode(<String, dynamic>{
          'model': ((s['model'] ?? '').toString() == 'deepseek-v4.1-flash' ? 'deepseek-flash' : ((s['model'] ?? '').toString() == 'deepseek-v4.1-pro' ? 'deepseek-v4-pro' : (s['model'] ?? 'deepseek-v4-pro').toString())),
          'stream': false,
          'temperature': 0.5,
          'messages': [
            {'role': 'system', 'content': sys},
            {'role': 'user', 'content': user},
          ],
        }));
        final resp = await req.close().timeout(const Duration(seconds: 45));
        final body = await resp.transform(utf8.decoder).join();
        if (resp.statusCode >= 200 && resp.statusCode < 300) {
          final j = jsonDecode(body);
          final ch = j is Map ? j['choices'] : null;
          if (ch is List && ch.isNotEmpty && ch[0] is Map) {
            final msg = (ch[0] as Map)['message'];
            var out = msg is Map ? (msg['content'] ?? '').toString() : '';
            out = out.replaceAll(RegExp(r'<think>[\s\S]*?</think>', caseSensitive: false), '');
            out = out.replaceAll(RegExp(r'<[^>]+>'), '').replaceAll(RegExp(r'["“”]'), '').trim();
            if (out.length > 80) out = out.substring(0, 80);
            if (out.isNotEmpty) return out;
          }
        }
      } catch (_) {
      } finally {
        client.close(force: true);
      }
    }
    return lines.isEmpty ? '今天没怎么聊，也早点睡吧。晚安。' : '晚安，今天辛苦了，早点睡。';
  }

  /// 生成 10 秒白噪音 wav 文件到应用目录
  static Future<String> ensureNoiseFile(Directory root) async {
    final dir = Directory('${root.path}/sleep');
    await dir.create(recursive: true);
    final f = File('${dir.path}/white_noise.wav');
    if (await f.exists() && await f.length() > 100000) return f.path;
    const sampleRate = 22050;
    const seconds = 10;
    final samples = sampleRate * seconds;
    final rnd = math.Random(20261225);
    final data = ByteData(44 + samples * 2);
    void str(int off, String s) {
      for (var i = 0; i < s.length; i++) {
        data.setUint8(off + i, s.codeUnitAt(i));
      }
    }
    str(0, 'RIFF');
    data.setUint32(4, 36 + samples * 2, Endian.little);
    str(8, 'WAVE');
    str(12, 'fmt ');
    data.setUint32(16, 16, Endian.little);
    data.setUint16(20, 1, Endian.little);
    data.setUint16(22, 1, Endian.little);
    data.setUint32(24, sampleRate, Endian.little);
    data.setUint32(28, sampleRate * 2, Endian.little);
    data.setUint16(32, 2, Endian.little);
    data.setUint16(34, 16, Endian.little);
    str(36, 'data');
    data.setUint32(40, samples * 2, Endian.little);
    // 柔和白噪音（压低音量）
    for (var i = 0; i < samples; i++) {
      final n = (rnd.nextDouble() * 2 - 1) * 0.18;
      data.setInt16(44 + i * 2, (n * 32767).round(), Endian.little);
    }
    await f.writeAsBytes(data.buffer.asUint8List(), flush: true);
    return f.path;
  }
}

class SleepModePage extends StatefulWidget {
  final ChatStore store;
  const SleepModePage({super.key, required this.store});
  @override
  State<SleepModePage> createState() => _SleepModePageState();
}

class _SleepModePageState extends State<SleepModePage> {
  final AudioPlayer _player = AudioPlayer();
  Timer? _ticker;
  Timer? _autoStop;
  String _good = '……';
  String _soundName = '白噪音';
  int _leftSec = 900;
  bool _leaving = false;

  @override
  void initState() {
    super.initState();
    _start();
  }

  Future<void> _start() async {
    SleepMode.active = true;
    unawaited(DesktopPet.setSleep(true));
    final cfg = SleepMode.cfgOf(widget.store.settings);
    final minutes = int.tryParse((cfg['duration'] ?? 15).toString()) ?? 15;
    _leftSec = minutes * 60;
    unawaited(_loadGood());
    unawaited(_play(cfg));
    _ticker = Timer.periodic(const Duration(seconds: 1), (_) {
      if (!mounted) return;
      setState(() => _leftSec = _leftSec > 0 ? _leftSec - 1 : 0);
    });
    _autoStop = Timer(Duration(minutes: minutes), () {
      if (mounted) _exit();
    });
  }

  Future<void> _loadGood() async {
    try {
      final g = await SleepMode.goodnight(widget.store);
      if (mounted) setState(() => _good = g);
    } catch (_) {
      if (mounted) setState(() => _good = '晚安，早点睡。');
    }
  }

  Future<void> _play(Map<String, dynamic> cfg) async {
    try {
      final root = widget.store.root;
      final src = (cfg['source'] ?? 'noise').toString();
      final track = (cfg['trackUrl'] ?? '').toString();
      if (src == 'playlist' && track.isNotEmpty) {
        _soundName = (cfg['trackName'] ?? '睡眠歌单').toString();
        if (track.startsWith('http')) {
          await _player.play(UrlSource(track));
        } else if (root != null) {
          await _player.play(DeviceFileSource(track));
        }
        await _player.setReleaseMode(ReleaseMode.loop);
        return;
      }
      if (root != null) {
        final p = await SleepMode.ensureNoiseFile(root);
        await _player.play(DeviceFileSource(p));
        await _player.setReleaseMode(ReleaseMode.loop);
        _soundName = '白噪音';
      }
    } catch (_) {
      // 播放失败也不拦退出，页面照常显示
    }
  }

  Future<void> _exit() async {
    if (_leaving) return;
    _leaving = true;
    _ticker?.cancel();
    _autoStop?.cancel();
    try {
      await _player.stop();
      await _player.dispose();
    } catch (_) {}
    if (mounted) Navigator.of(context).maybePop();
  }

  String _fmt(int s) {
    final m = s ~/ 60;
    final r = s % 60;
    return '$m:${r.toString().padLeft(2, '0')}';
  }

  @override
  void dispose() {
    SleepMode.active = false;
    unawaited(DesktopPet.setSleep(false));
    _ticker?.cancel();
    _autoStop?.cancel();
    unawaited(_player.stop());
    unawaited(_player.dispose());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Material(
      color: const Color(0xFF07070A),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: _exit,
        child: SafeArea(
          child: Stack(
            children: [
              Center(
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 28),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(Icons.nightlight_round, size: 44, color: Color(0xFF5B5B72)),
                      const SizedBox(height: 26),
                      Text(
                        _good,
                        textAlign: TextAlign.center,
                        style: const TextStyle(fontSize: 17, height: 1.9, color: Color(0xFF9A9AB0), fontWeight: FontWeight.w300),
                      ),
                      const SizedBox(height: 34),
                      Text(
                        '${_soundName} · ${_fmt(_leftSec)} 后停止',
                        style: const TextStyle(fontSize: 12.5, color: Color(0xFF55556A)),
                      ),
                      const SizedBox(height: 10),
                      const Text(
                        '点一下退出',
                        style: TextStyle(fontSize: 11.5, color: Color(0xFF3E3E50)),
                      ),
                    ],
                  ),
                ),
              ),
              Positioned(
                left: 0,
                right: 0,
                bottom: 14,
                child: Center(
                  child: Container(
                    width: 42,
                    height: 4,
                    decoration: BoxDecoration(color: const Color(0xFF242433), borderRadius: BorderRadius.circular(2)),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class SleepSettingsPage extends StatefulWidget {
  final ChatStore store;
  const SleepSettingsPage({super.key, required this.store});
  @override
  State<SleepSettingsPage> createState() => _SleepSettingsPageState();
}

class _SleepSettingsPageState extends State<SleepSettingsPage> {
  late Map<String, dynamic> _cfg;
  List<Map<String, dynamic>> _pl = <Map<String, dynamic>>[];

  @override
  void initState() {
    super.initState();
    _cfg = SleepMode.cfgOf(widget.store.settings);
    _loadPl();
  }

  Future<void> _loadPl() async {
    final list = MusicStore.playlistOf(MusicStore.cfgOf(widget.store.settings));
    if (mounted) setState(() => _pl = list);
  }

  Future<void> _save() async {
    SleepMode.save(widget.store.settings, _cfg);
    await widget.store.saveSettings();
  }

  Future<void> _pickTime() async {
    final cur = (_cfg['start'] ?? '23:00').toString().split(':');
    final t = await showTimePicker(
      context: context,
      initialTime: TimeOfDay(hour: int.tryParse(cur[0]) ?? 23, minute: int.tryParse(cur.length > 1 ? cur[1] : '0') ?? 0),
    );
    if (t == null) return;
    setState(() {
      _cfg['start'] = '${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}';
    });
    await _save();
  }

  @override
  Widget build(BuildContext context) {
    final dur = int.tryParse((_cfg['duration'] ?? 15).toString()) ?? 15;
    final src = (_cfg['source'] ?? 'noise').toString();
    return Scaffold(
      appBar: AppBar(title: const Text('睡前模式')),
      body: ListView(
        padding: const EdgeInsets.all(14),
        children: [
          SwitchListTile(
            title: const Text('到点自动进入睡前模式'),
            subtitle: Text('每天 ${_cfg['start']} 自动进入（应用在前台时生效）'),
            value: _cfg['on'] == true,
            onChanged: (v) async {
              setState(() => _cfg['on'] = v);
              await _save();
            },
          ),
          ListTile(
            title: const Text('开始时间'),
            trailing: Text('${_cfg['start']}', style: const TextStyle(fontSize: 15)),
            onTap: _pickTime,
          ),
          const Divider(),
          const Padding(padding: EdgeInsets.fromLTRB(16, 6, 16, 6), child: Text('自动停止', style: TextStyle(fontSize: 13))),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Wrap(
              spacing: 8,
              children: [15, 30, 60].map((m) {
                return ChoiceChip(
                  label: Text('$m 分钟'),
                  selected: dur == m,
                  onSelected: (_) async {
                    setState(() => _cfg['duration'] = m);
                    await _save();
                  },
                );
              }).toList(),
            ),
          ),
          const Divider(),
          const Padding(padding: EdgeInsets.fromLTRB(16, 6, 16, 6), child: Text('声音', style: TextStyle(fontSize: 13))),
          RadioListTile<String>(
            title: const Text('白噪音'),
            value: 'noise',
            groupValue: src,
            onChanged: (v) async {
              setState(() => _cfg['source'] = 'noise');
              await _save();
            },
          ),
          RadioListTile<String>(
            title: const Text('睡眠歌单（从音乐页歌单选择）'),
            value: 'playlist',
            groupValue: src,
            onChanged: _pl.isEmpty
                ? null
                : (v) async {
                    setState(() {
                      _cfg['source'] = 'playlist';
                      if ((_cfg['trackUrl'] ?? '').toString().isEmpty && _pl.isNotEmpty) {
                        _cfg['trackUrl'] = _pl.first['url'];
                        _cfg['trackName'] = _pl.first['name'];
                      }
                    });
                    await _save();
                  },
          ),
          if (src == 'playlist')
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: _pl.isEmpty
                  ? const Text('音乐页歌单是空的，先到音乐页添加曲目。', style: TextStyle(fontSize: 12, color: Colors.grey))
                  : DropdownButtonFormField<int>(
                      value: () {
                        final u = (_cfg['trackUrl'] ?? '').toString();
                        final i = _pl.indexWhere((e) => e['url'].toString() == u);
                        return i < 0 ? 0 : i;
                      }(),
                      decoration: const InputDecoration(labelText: '选择曲目'),
                      items: [
                        for (var i = 0; i < _pl.length; i++)
                          DropdownMenuItem<int>(value: i, child: Text('${_pl[i]['name']}', overflow: TextOverflow.ellipsis)),
                      ],
                      onChanged: (i) async {
                        if (i == null) return;
                        setState(() {
                          _cfg['trackUrl'] = _pl[i]['url'];
                          _cfg['trackName'] = _pl[i]['name'];
                        });
                        await _save();
                      },
                    ),
            ),
          const SizedBox(height: 18),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: FilledButton.icon(
              onPressed: () async {
                await Navigator.of(context).push(MaterialPageRoute<void>(
                  builder: (_) => SleepModePage(store: widget.store),
                ));
              },
              icon: const Icon(Icons.nightlight_round, size: 18),
              label: const Text('手动进入睡前模式'),
            ),
          ),
          const SizedBox(height: 10),
          const Padding(
            padding: EdgeInsets.symmetric(horizontal: 16),
            child: Text('进入后只调暗应用内界面，不影响系统亮度；点一下页面任意处退出。', style: TextStyle(fontSize: 12, color: Colors.grey)),
          ),
        ],
      ),
    );
  }
}