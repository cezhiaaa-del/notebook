import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:audioplayers/audioplayers.dart';
import 'package:file_picker/file_picker.dart';
import 'package:image_picker/image_picker.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'chat_store.dart';
import 'lrc.dart';
import 'music_store.dart';
import 'widget_state.dart';
import 'theme.dart';

/// 音乐播放页：对齐旧页面 music.js 的监听 / 进度 / 逐句轮播 / 播放模式 / 音乐库
class MusicPage extends StatefulWidget {
  final ChatStore store;
  final void Function(String text)? onSend;
  const MusicPage({super.key, required this.store, this.onSend});
  @override
  State<MusicPage> createState() => _MusicPageState();
}

class _MusicPageState extends State<MusicPage> {
  late Map<String, dynamic> _cfg;
  List<Map<String, dynamic>> _pl = <Map<String, dynamic>>[];
  List<Map<String, dynamic>> _lib = <Map<String, dynamic>>[];
  final AudioPlayer _player = AudioPlayer();

  int _idx = -1;
  bool _playing = false;
  List<Map<String, dynamic>> _lrc = <Map<String, dynamic>>[];
  int _lrcIdx = -2;
  String _bubA = '';
  String _bubB = '';
  int _lastSig = 0;
  Timer? _bubTimer;
  final TextEditingController _say = TextEditingController();
  final ScrollController _scroll = ScrollController();
  Timer? _lrcTimer;
  bool _anim = true;
  Duration _pos = Duration.zero;
  Duration _dur = Duration.zero;
  StreamSubscription<Duration>? _pSub, _dSub;
  StreamSubscription<void>? _cSub;
  StreamSubscription<PlayerState>? _sSub;
  Timer? _sleepTimer;
  Timer? _sleepTick;
  DateTime? _sleepAt;
  bool _sleepAfterSong = false;

  @override
  void initState() {
    super.initState();
    _cfg = MusicStore.cfgOf(widget.store.settings);
    _pl = MusicStore.playlistOf(_cfg);
    _anim = _cfg['anim'] != false;
    _bindPlayer();
    _bubTimer = Timer.periodic(const Duration(milliseconds: 1500), (_) {
      if (!mounted) return;
      _pollBubbles();
    });
    _pollBubbles();
    _lrcTimer = Timer.periodic(const Duration(milliseconds: 120), (_) {
      if (!mounted) return;
      final i = Lrc.indexAt(_lrc, _pos.inMilliseconds);
      if (i != _lrcIdx) setState(() => _lrcIdx = i);
    });
    _scanLib();
    unawaited(_syncLegacyAvatars());
  }

  Future<void> _syncLegacyAvatars() async {
    if (_avatarSrc('A').isNotEmpty && _avatarSrc('B').isNotEmpty) return;
    try {
      final ctrl = WebViewController()..setJavaScriptMode(JavaScriptMode.unrestricted);
      final done = Completer<void>();
      ctrl.setNavigationDelegate(NavigationDelegate(onPageFinished: (_) { if (!done.isCompleted) done.complete(); }, onWebResourceError: (e) { if (e.isForMainFrame == true && !done.isCompleted) done.complete(); }));
      await ctrl.loadFlutterAsset('assets/www/avatar_sync.html');
      await done.future.timeout(const Duration(seconds: 6), onTimeout: () {});
      Future<String> readKey(String k) async {
        final r = await ctrl.runJavaScriptReturningResult("localStorage.getItem('$k')||''");
        var t = r.toString();
        try { final j = jsonDecode(t); if (j is String) t = j; } catch (_) { if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) t = t.substring(1, t.length - 1); }
        return t.trim();
      }
      final a = await readKey('mu_av_A');
      final b = await readKey('mu_av_B');
      var changed = false;
      if (a.startsWith('data:image') && _avatarSrc('A').isEmpty) { _cfg['avA'] = a; widget.store.settings['avatarMe'] = a; changed = true; }
      if (b.startsWith('data:image') && _avatarSrc('B').isEmpty) { _cfg['avB'] = b; widget.store.settings['avatarHe'] = b; changed = true; }
      if (changed) { if (mounted) setState(() {}); await _save(); }
    } catch (_) {}
  }

  Future<void> _scanLib() async {
    final root = widget.store.root;
    if (root == null) return;
    final lib = await MusicStore.scanLibrary(root);
    if (mounted) setState(() => _lib = lib);
  }

  void _bindPlayer() {
    _pSub = _player.onPositionChanged.listen((d) {
      if (mounted) setState(() => _pos = d);
    });
    _dSub = _player.onDurationChanged.listen((d) {
      if (mounted) setState(() => _dur = d);
    });
    _cSub = _player.onPlayerComplete.listen((_) => _onComplete());
    _sSub = _player.onPlayerStateChanged.listen((st) {
      if (mounted) setState(() => _playing = st == PlayerState.playing);
      _syncWidgetStatus();
    });
  }

  String _nowName() {
    if (_idx >= 0 && _idx < _pl.length) return (_pl[_idx]['name'] ?? '').toString();
    return '';
  }
  void _syncWidgetStatus() {
    if (_playing) {
      final n = _nowName();
      unawaited(WidgetState.setStatus(n.isEmpty ? '在听歌' : '在听《$n》', 'busy'));
    } else {
      unawaited(WidgetState.goOnline());
    }
  }
  Future<void> _onComplete() async {
    if (_sleepAfterSong) {
      _sleepAfterSong = false;
      _sleepTimer?.cancel();
      _sleepTick?.cancel();
      _sleepAt = null;
      await _player.pause();
      if (mounted) {
        setState(() {});
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('这首播完啦，已暂停'), duration: Duration(milliseconds: 1400), behavior: SnackBarBehavior.floating));
      }
      return;
    }
    final mode = (_cfg['mode'] ?? 'order').toString();
    if (mode == 'single') {
      await _playIndex(_idx);
      return;
    }
    if (_pl.isEmpty) return;
    var next = _idx + 1;
    if (mode == 'shuffle') {
      next = DateTime.now().millisecondsSinceEpoch % _pl.length;
    }
    if (next >= _pl.length) next = 0;
    await _playIndex(next);
  }

  void _setSleep(int? minutes, {bool afterSong = false}) {
    _sleepTimer?.cancel();
    _sleepTick?.cancel();
    _sleepTimer = null;
    _sleepTick = null;
    _sleepAt = null;
    _sleepAfterSong = afterSong;
    if (afterSong) {
      if (mounted) setState(() {});
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('播完当前这首就暂停'), duration: Duration(milliseconds: 1400), behavior: SnackBarBehavior.floating));
      }
      return;
    }
    if (minutes != null && minutes > 0) {
      _sleepAt = DateTime.now().add(Duration(minutes: minutes));
      _sleepTimer = Timer(Duration(minutes: minutes), () async {
        _sleepTimer = null;
        _sleepAt = null;
        _sleepTick?.cancel();
        _sleepTick = null;
        await _player.pause();
        if (mounted) {
          setState(() {});
          ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('定时到了，已暂停播放'), duration: Duration(milliseconds: 1500), behavior: SnackBarBehavior.floating));
        }
      });
      _sleepTick = Timer.periodic(const Duration(seconds: 1), (_) {
        if (mounted) setState(() {});
      });
    }
    if (mounted) setState(() {});
  }
  String _sleepLabel() {
    if (_sleepAfterSong) return '播完这首暂停';
    final at = _sleepAt;
    if (at != null) {
      var left = at.difference(DateTime.now()).inSeconds;
      if (left < 0) left = 0;
      final m = left ~/ 60;
      final sec = left % 60;
      return '$m:${sec.toString().padLeft(2, '0')} 后暂停';
    }
    return '定时关闭';
  }
  Future<void> _openSleepSheet() async {
    final th = AppTheme.of((widget.store.settings['theme'] ?? 'day').toString());
    final active = _sleepAfterSong || _sleepAt != null;
    await showModalBottomSheet<void>(
      context: context,
      backgroundColor: th.paper,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 16, 20, 6),
              child: Row(
                children: [
                  Text('睡眠定时', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600, color: th.ink)),
                  const Spacer(),
                  Text(_sleepLabel(), style: TextStyle(fontSize: 12, color: th.accent)),
                ],
              ),
            ),
            for (final m in [15, 30, 45, 60])
              ListTile(
                dense: true,
                leading: Icon(Icons.bedtime_outlined, size: 20, color: th.accent),
                title: Text('$m 分钟后暂停', style: TextStyle(fontSize: 14.5, color: th.ink)),
                onTap: () {
                  Navigator.pop(ctx);
                  _setSleep(m);
                },
              ),
            ListTile(
              dense: true,
              leading: Icon(Icons.music_note_rounded, size: 20, color: th.accent),
              title: Text('播完当前这首暂停', style: TextStyle(fontSize: 14.5, color: th.ink)),
              onTap: () {
                Navigator.pop(ctx);
                _setSleep(null, afterSong: true);
              },
            ),
            if (active)
              ListTile(
                dense: true,
                leading: Icon(Icons.timer_off_outlined, size: 20, color: th.soft),
                title: Text('取消定时', style: TextStyle(fontSize: 14.5, color: th.soft)),
                onTap: () {
                  Navigator.pop(ctx);
                  _setSleep(null);
                },
              ),
            const SizedBox(height: 8),
          ],
        ),
      ),
    );
  }
  Future<void> _playIndex(int i) async {
    if (i < 0 || i >= _pl.length) return;
    final item = _pl[i];
    final url = (item['url'] ?? '').toString();
    if (url.isEmpty) return;
    setState(() {
      _idx = i;
      _pos = Duration.zero;
      _dur = Duration.zero;
      _lrc = <Map<String, dynamic>>[];
      _lrcIdx = -2;
    });
    if (!url.startsWith('http')) {
      final lines = await Lrc.loadFor(url);
      if (mounted) {
        setState(() {
          _lrc = lines;
          _lrcIdx = -2;
        });
      }
    }
    try {
      if (url.startsWith('http')) {
        await _player.play(UrlSource(url));
      } else {
        await _player.play(DeviceFileSource(url));
      }
      if (mounted) setState(() => _playing = true);
      _syncWidgetStatus();
    } catch (_) {
      if (mounted) setState(() => _playing = false);
      _syncWidgetStatus();
    }
  }

  static String _cleanBub(dynamic raw) {
    var t = (raw ?? '').toString();
    t = t.replaceAll(RegExp(r'\[(?:用户发了语音|语音)[:：]\s*([\s\S]*?)\]'), ' ');
    t = t.replaceAll(RegExp(r'\[表情[:：][^\]]*\]'), '');
    t = t.replaceAll(RegExp(r'\[[^\[\]\n]{1,40}\]'), '');
    t = t.replaceAll(RegExp(r'[ \t]+'), ' ').trim();
    return t;
  }

  void _pollBubbles() {
    final h = widget.store.history;
    String a = '';
    String b = '';
    for (var i = h.length - 1; i >= 0; i--) {
      final r = (h[i]['role'] ?? '').toString();
      final c = ChatStore.plainContent(h[i]['content']);
      if (r == 'user' && a.isEmpty) a = _cleanBub(c);
      if (r == 'assistant' && b.isEmpty) b = _cleanBub(c);
      if (a.isNotEmpty && b.isNotEmpty) break;
    }
    final sig = (h.isEmpty ? 0 : h.length) * 31 + (h.isEmpty ? 0 : (h.last['t'] as num? ?? 0).toInt()) + a.length + b.length * 7;
    if (sig == _lastSig) return;
    _lastSig = sig;
    if (mounted) {
      setState(() {
        _bubA = a;
        _bubB = b;
      });
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted && _scroll.hasClients) _scroll.animateTo(_scroll.position.maxScrollExtent, duration: const Duration(milliseconds: 180), curve: Curves.easeOut);
      });
    }
  }

  void _sendFromMusic() {
    final t = _say.text.trim();
    if (t.isEmpty) return;
    _say.clear();
    final cb = widget.onSend;
    if (cb != null) cb(t);
    Timer(const Duration(milliseconds: 500), _pollBubbles);
    Timer(const Duration(milliseconds: 1600), _pollBubbles);
  }

  Future<void> _toggle() async {
    if (_idx < 0) {
      if (_pl.isNotEmpty) {
        await _playIndex(0);
      } else if (_lib.isNotEmpty) {
        setState(() => _pl = List<Map<String, dynamic>>.from(_lib));
        await _playIndex(0);
      }
      return;
    }
    if (_playing) {
      await _player.pause();
      if (mounted) setState(() => _playing = false);
      _syncWidgetStatus();
    } else {
      await _player.resume();
      if (mounted) setState(() => _playing = true);
      _syncWidgetStatus();
    }
  }

  Future<void> _next() async {
    if (_pl.isEmpty) return;
    var n = _idx + 1;
    if (n >= _pl.length) n = 0;
    await _playIndex(n);
  }

  Future<void> _prev() async {
    if (_pl.isEmpty) return;
    var n = _idx - 1;
    if (n < 0) n = _pl.length - 1;
    await _playIndex(n);
  }

  Future<void> _save() async {
    MusicStore.save(widget.store.settings, _cfg);
    await widget.store.saveSettings();
  }

  @override
  void dispose() {
    _pSub?.cancel();
    _dSub?.cancel();
    _cSub?.cancel();
    _sSub?.cancel();
    _lrcTimer?.cancel();
    _bubTimer?.cancel();
    _sleepTimer?.cancel();
    _sleepTick?.cancel();
    _say.dispose();
    _scroll.dispose();
    _player.dispose();
    unawaited(WidgetState.goOnline());
    super.dispose();
  }

  String _avatarSrc(String side) {
    final key = side == 'A' ? 'avA' : 'avB';
    final fromCfg = (_cfg[key] ?? '').toString().trim();
    if (fromCfg.isNotEmpty) return fromCfg;
    return (side == 'A' ? widget.store.avatarMe() : widget.store.avatarHe()).trim();
  }

  String _srcSummary(String src) {
    final s = src.trim();
    if (s.isEmpty) return '空';
    final head = s.length > 42 ? s.substring(0, 42) : s;
    return 'len=${s.length} $head';
  }
  Future<void> _pickAvatar(String side) async {
    try {
      final picked = await ImagePicker().pickImage(source: ImageSource.gallery, maxWidth: 820, maxHeight: 1100, imageQuality: 72);
      if (picked == null) return;
      final bytes = await picked.readAsBytes();
      final name = picked.name.toLowerCase();
      final mime = name.endsWith('.png') ? 'image/png' : 'image/jpeg';
      final data = 'data:$mime;base64,${base64Encode(bytes)}';
      if (side == 'A') {
        _cfg['avA'] = data;
        widget.store.settings['avatarMe'] = data;
      } else {
        _cfg['avB'] = data;
        widget.store.settings['avatarHe'] = data;
      }
      setState(() {});
      await _save();
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(side == 'A' ? '已更换我的头像' : '已更换对方头像')));
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('头像更换失败：$e')));
    }
  }

  Widget _avatarPreview(String side, AppTheme th) {
    final src = _avatarSrc(side);
    Widget? child;
    try {
      if (src.startsWith('data:image')) {
        child = Image.memory(base64Decode(src.substring(src.indexOf(',') + 1)), fit: BoxFit.cover);
      } else if (src.startsWith('http')) {
        child = Image.network(src, fit: BoxFit.cover);
      }
    } catch (_) {}
    child ??= Icon(Icons.person_rounded, size: 22, color: th.soft);
    return SizedBox(width: 38, height: 38, child: ClipOval(child: child));
  }

  Future<void> _pickAudio() async {
    try {
      final root = widget.store.root;
      if (root == null) throw StateError('应用目录还没准备好');
      final f = await FilePicker.pickFile(type: FileType.audio);
      if (f == null) return;
      final rawName = f.name.trim().isEmpty ? 'audio_${DateTime.now().millisecondsSinceEpoch}.mp3' : f.name.trim();
      final safeName = rawName.replaceAll(RegExp(r'[\\/:*?"<>|]'), '_');
      final dir = Directory('${root.path}/music');
      await dir.create(recursive: true);
      var dest = File('${dir.path}/$safeName');
      if (await dest.exists()) {
        final dot = safeName.lastIndexOf('.');
        final base = dot > 0 ? safeName.substring(0, dot) : safeName;
        final ext = dot > 0 ? safeName.substring(dot) : '';
        dest = File('${dir.path}/${base}_${DateTime.now().millisecondsSinceEpoch}$ext');
      }
      if (f.path != null) {
        await File(f.path!).copy(dest.path);
      } else {
        await dest.writeAsBytes(await f.readAsBytes(), flush: true);
      }
      await _scanLib();
      var at = _pl.indexWhere((e) => e['url'] == dest.path);
      if (at < 0) {
        setState(() {
          _pl.add({'name': safeName.replaceAll(RegExp(r'\.[^.]+$'), ''), 'artist': '本地音频', 'url': dest.path});
          _cfg['playlist'] = _pl;
          at = _pl.length - 1;
        });
        await _save();
      }
      await _playIndex(at);
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('已导入并播放：${dest.path.split('/').last}')));
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('导入失败：$e')));
    }
  }

  Future<void> _openPickSheet() async {
    await showModalBottomSheet<void>(
      context: context,
      backgroundColor: Colors.transparent,
      isScrollControlled: true,
      builder: (_) {
        final th = AppTheme.of((widget.store.settings['theme'] ?? 'day').toString());
        return StatefulBuilder(builder: (ctx, setSheet) {
          return Container(
            constraints: BoxConstraints(maxHeight: MediaQuery.of(ctx).size.height * 0.72),
            padding: const EdgeInsets.fromLTRB(18, 16, 18, 24),
            decoration: BoxDecoration(color: th.paper, borderRadius: const BorderRadius.vertical(top: Radius.circular(22))),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                Text('选择音乐', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600, color: th.ink)),
                GestureDetector(onTap: () => Navigator.pop(ctx), child: Text('完成', style: TextStyle(fontSize: 14, color: th.accent))),
              ]),
              const SizedBox(height: 10),
              SizedBox(width: double.infinity, child: ElevatedButton.icon(onPressed: () async { Navigator.pop(ctx); await _pickAudio(); }, icon: const Icon(Icons.audio_file_rounded, size: 18), label: const Text('从手机选音频')),),
              const SizedBox(height: 8),
              if (_lib.isEmpty)
                Padding(padding: const EdgeInsets.symmetric(vertical: 26), child: Text('把音频放进 DATA:music/ 再刷新，就能在这里选', textAlign: TextAlign.center, style: TextStyle(fontSize: 13, color: th.soft))),
              if (_lib.isNotEmpty) Flexible(child: ListView(shrinkWrap: true, children: [
                for (var i = 0; i < _lib.length; i++)
                  ListTile(dense: true, contentPadding: EdgeInsets.zero, leading: Icon(Icons.music_note_rounded, color: th.accent), title: Text((_lib[i]['name'] ?? '').toString(), style: TextStyle(fontSize: 14, color: th.ink)), subtitle: Text((_lib[i]['artist'] ?? '').toString(), style: TextStyle(fontSize: 12, color: th.soft)), onTap: () async {
                    final item = Map<String, dynamic>.from(_lib[i]);
                    var at = _pl.indexWhere((e) => e['url'] == item['url']);
                    if (at < 0) { setState(() { _pl.add(item); _cfg['playlist'] = _pl; }); at = _pl.length - 1; unawaited(_save()); }
                    Navigator.pop(ctx);
                    await _playIndex(at);
                  }),
              ])),
              const SizedBox(height: 10),
              Row(children: [
                Expanded(child: OutlinedButton(onPressed: () async { await _scanLib(); setSheet(() {}); }, child: const Text('刷新音乐库'))),
                const SizedBox(width: 10),
                Expanded(child: OutlinedButton(onPressed: () { setState(() { _pl = List<Map<String, dynamic>>.from(_lib); _cfg['playlist'] = _pl; _idx = -1; }); unawaited(_save()); setSheet(() {}); }, child: const Text('全部导入'))),
              ]),
            ]),
          );
        });
      },
    );
  }

  Future<void> _openSettingsSheet() async {
    await showModalBottomSheet<void>(
      context: context,
      backgroundColor: Colors.transparent,
      isScrollControlled: true,
      builder: (_) {
        final th = AppTheme.of((widget.store.settings['theme'] ?? 'day').toString());
        return StatefulBuilder(builder: (ctx, setSheet) {
          return Container(
            constraints: BoxConstraints(maxHeight: MediaQuery.of(ctx).size.height * 0.78),
            padding: const EdgeInsets.fromLTRB(18, 16, 18, 24),
            decoration: BoxDecoration(color: th.paper, borderRadius: const BorderRadius.vertical(top: Radius.circular(22))),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                Text('设置', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600, color: th.ink)),
                GestureDetector(onTap: () => Navigator.pop(ctx), child: Text('完成', style: TextStyle(fontSize: 14, color: th.accent))),
              ]),
              const SizedBox(height: 8),
              Flexible(child: ListView(shrinkWrap: true, children: [
                ListTile(contentPadding: EdgeInsets.zero, title: Text('我的头像', style: TextStyle(fontSize: 14, color: th.ink)), trailing: Row(mainAxisSize: MainAxisSize.min, children: [_avatarPreview('A', th), const SizedBox(width: 8), Text('更换', style: TextStyle(fontSize: 13, color: th.soft))]), onTap: () async { setSheet(() {}); await _pickAvatar('A'); setSheet(() {}); }),
                ListTile(contentPadding: EdgeInsets.zero, title: Text('对方头像', style: TextStyle(fontSize: 14, color: th.ink)), trailing: Row(mainAxisSize: MainAxisSize.min, children: [_avatarPreview('B', th), const SizedBox(width: 8), Text('更换', style: TextStyle(fontSize: 13, color: th.soft))]), onTap: () async { setSheet(() {}); await _pickAvatar('B'); setSheet(() {}); }),
                const Divider(height: 12),
                SwitchListTile(contentPadding: EdgeInsets.zero, title: Text('戒指动画', style: TextStyle(fontSize: 14, color: th.ink)), value: _anim, activeColor: th.accent, onChanged: (v) { setState(() => _anim = v); _cfg['anim'] = v; unawaited(_save()); setSheet(() {}); }),
                const SizedBox(height: 6),
                Text('播放模式', style: TextStyle(fontSize: 13, color: th.soft)),
                const SizedBox(height: 6),
                Row(children: [for (final m in MusicStore.modes) Padding(padding: const EdgeInsets.only(right: 8), child: GestureDetector(onTap: () { setState(() => _cfg['mode'] = m); unawaited(_save()); setSheet(() {}); }, child: Container(padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 7), decoration: BoxDecoration(color: (_cfg['mode'] ?? 'order') == m ? th.accent : th.bg, borderRadius: BorderRadius.circular(18), border: Border.all(color: th.line)), child: Text(MusicStore.modeLabels[m] ?? m, style: TextStyle(fontSize: 13, color: (_cfg['mode'] ?? 'order') == m ? Colors.white : th.ink)))))]),
                const SizedBox(height: 16),
                Text('播放列表（${_pl.length}）', style: TextStyle(fontSize: 13, color: th.soft)),
                if (_pl.isEmpty) Padding(padding: const EdgeInsets.symmetric(vertical: 12), child: Text('还没有歌曲，点「选择音乐」导入。', style: TextStyle(fontSize: 13, color: th.soft))),
                for (var i = 0; i < _pl.length; i++)
                  ListTile(dense: true, contentPadding: EdgeInsets.zero, leading: Icon(i == _idx ? Icons.graphic_eq_rounded : Icons.music_note_outlined, size: 20, color: i == _idx ? th.accent : th.soft), title: Text((_pl[i]['name'] ?? '').toString(), style: TextStyle(fontSize: 14, color: th.ink)), subtitle: Text((_pl[i]['artist'] ?? '').toString(), style: TextStyle(fontSize: 12, color: th.soft)), onTap: () async { Navigator.pop(ctx); await _playIndex(i); }),
              ])),
            ]),
          );
        });
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final th = AppTheme.of((widget.store.settings['theme'] ?? 'day').toString());
    final cur = (_idx >= 0 && _idx < _pl.length) ? _pl[_idx] : null;
    final ringW = [MediaQuery.sizeOf(context).width - 44, 355.0, MediaQuery.sizeOf(context).height * 0.42].reduce((a, b) => a < b ? a : b);
    final top = (th.bg.computeLuminance() > 0.55) ? const LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Color(0xFFF4F5F6), Color(0xFFE7E9EB)]) : LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [th.bg, th.paper]);
    return Scaffold(
      backgroundColor: th.bg,
      resizeToAvoidBottomInset: false,
      body: Stack(children: [
        Positioned.fill(child: DecoratedBox(decoration: BoxDecoration(gradient: top))),
        Positioned.fill(child: IgnorePointer(child: AnimatedOpacity(opacity: _anim && _playing ? 1 : 0, duration: const Duration(milliseconds: 400), child: const _FloatingHearts()))),
        SafeArea(child: Column(children: [
          Padding(padding: const EdgeInsets.fromLTRB(14, 6, 14, 2), child: Row(children: [
            GestureDetector(onTap: () => Navigator.of(context).pop(), child: Container(width: 38, height: 38, decoration: BoxDecoration(color: th.paper.withValues(alpha: 0.8), shape: BoxShape.circle, border: Border.all(color: th.line)), child: Icon(Icons.close_rounded, size: 20, color: th.ink))),
            Expanded(child: Center(child: Text('NOW PLAYING', style: TextStyle(fontSize: 12.5, letterSpacing: 3.2, color: th.soft, fontWeight: FontWeight.w500)))),
            GestureDetector(onTap: _openSettingsSheet, child: Container(width: 38, height: 38, decoration: BoxDecoration(color: th.paper.withValues(alpha: 0.8), shape: BoxShape.circle, border: Border.all(color: th.line)), child: Icon(Icons.wb_sunny_outlined, size: 19, color: th.ink))),
          ])),
          Expanded(child: SingleChildScrollView(controller: _scroll, padding: const EdgeInsets.fromLTRB(22, 10, 22, 18), child: Column(children: [
            Center(child: _Ring(anim: _anim && _playing, th: th, width: ringW, avA: _avatarSrc('A'), avB: _avatarSrc('B'), onTapA: () => _pickAvatar('A'), onTapB: () => _pickAvatar('B'))),
            const SizedBox(height: 2),
            _BubbleRow(text: _bubA, side: 'A', th: th),
            _BubbleRow(text: _bubB, side: 'B', th: th),
            const SizedBox(height: 16),
            _ProgressBar(pos: _pos, dur: _dur, th: th, onSeek: (ms) => _player.seek(Duration(milliseconds: ms))),
            Padding(padding: const EdgeInsets.symmetric(horizontal: 4), child: Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
              Text(MusicStore.fmt(_pos.inSeconds), style: TextStyle(fontSize: 12, color: th.soft)),
              Text(MusicStore.fmt(_dur.inSeconds), style: TextStyle(fontSize: 12, color: th.soft)),
            ])),
            const SizedBox(height: 8),
            Text(cur == null ? '未选择音乐' : (cur['name'] ?? '未知曲目'), maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 18, fontWeight: FontWeight.w600, color: th.ink)),
            const SizedBox(height: 4),
            Text(cur == null ? '轻点下方「选择音乐」导入本地音频' : ((cur['artist'] ?? '').toString().isEmpty ? '未知歌手' : cur['artist'].toString()), style: TextStyle(fontSize: 12.5, color: th.soft)),
            const SizedBox(height: 10),
            _LyricBox(lines: _lrc, idx: _lrcIdx, th: th),
            const SizedBox(height: 16),
            Row(mainAxisAlignment: MainAxisAlignment.center, children: [
              GestureDetector(onTap: _pickAudio, child: Container(padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 11), decoration: BoxDecoration(color: th.paper.withValues(alpha: 0.9), borderRadius: BorderRadius.circular(24), boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: 0.05), blurRadius: 12, offset: const Offset(0, 4))]), child: Row(mainAxisSize: MainAxisSize.min, children: [Icon(Icons.add_rounded, size: 18, color: th.ink), const SizedBox(width: 5), Text('选择音乐', style: TextStyle(fontSize: 13.5, color: th.ink))]))),
              const SizedBox(width: 12),
              GestureDetector(onTap: () { ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('在线搜歌请在「旧页面」里使用，音乐页本页保持和旧界面一致'))); }, child: Container(padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 11), decoration: BoxDecoration(color: th.paper.withValues(alpha: 0.9), borderRadius: BorderRadius.circular(24), boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: 0.05), blurRadius: 12, offset: const Offset(0, 4))]), child: Row(mainAxisSize: MainAxisSize.min, children: [Icon(Icons.search_rounded, size: 18, color: th.ink), const SizedBox(width: 5), Text('在线搜歌', style: TextStyle(fontSize: 13.5, color: th.ink))]))),
            ]),
            const SizedBox(height: 10),
            Row(mainAxisAlignment: MainAxisAlignment.center, children: [
              IconButton(onPressed: _prev, icon: Icon(Icons.skip_previous_rounded, size: 30, color: th.soft)),
              const SizedBox(width: 18),
              GestureDetector(onTap: _toggle, child: Container(width: 58, height: 58, decoration: BoxDecoration(color: th.paper.withValues(alpha: 0.72), shape: BoxShape.circle), child: Icon(_playing ? Icons.pause_rounded : Icons.play_arrow_rounded, color: th.accent, size: 31))),
              const SizedBox(width: 18),
              IconButton(onPressed: _next, icon: Icon(Icons.skip_next_rounded, size: 30, color: th.soft)),
            ]),
            const SizedBox(height: 6),
            GestureDetector(
              onTap: _openSleepSheet,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 7),
                decoration: BoxDecoration(
                  color: th.paper.withValues(alpha: 0.85),
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(color: (_sleepAt != null || _sleepAfterSong) ? th.accent : th.line),
                ),
                child: Row(mainAxisSize: MainAxisSize.min, children: [
                  Icon(Icons.bedtime_outlined, size: 15, color: (_sleepAt != null || _sleepAfterSong) ? th.accent : th.soft),
                  const SizedBox(width: 5),
                  Text(_sleepLabel(), style: TextStyle(fontSize: 12, color: (_sleepAt != null || _sleepAfterSong) ? th.accent : th.soft, fontWeight: (_sleepAt != null || _sleepAfterSong) ? FontWeight.w600 : FontWeight.w400)),
                ]),
              ),
            ),
          ]))),
          Padding(
            padding: EdgeInsets.fromLTRB(18, 8, 18, 10 + MediaQuery.of(context).viewInsets.bottom),
            child: Row(children: [
              Expanded(child: TextField(controller: _say, style: TextStyle(fontSize: 13.5, color: th.ink), onTap: () { Future<void>.delayed(const Duration(milliseconds: 300), () { if (mounted && _scroll.hasClients) _scroll.animateTo(_scroll.position.maxScrollExtent, duration: const Duration(milliseconds: 180), curve: Curves.easeOut); }); }, decoration: InputDecoration(isDense: true, hintText: '说点什么…', hintStyle: TextStyle(fontSize: 13, color: th.soft), filled: true, fillColor: th.paper.withValues(alpha: 0.8), contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12), enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(24), borderSide: BorderSide(color: th.line)), focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(24), borderSide: BorderSide(color: th.accent))), onSubmitted: (_) => _sendFromMusic())),
              const SizedBox(width: 9),
              GestureDetector(onTap: _sendFromMusic, child: Container(width: 56, height: 42, alignment: Alignment.center, decoration: BoxDecoration(color: th.ink.withValues(alpha: 0.78), borderRadius: BorderRadius.circular(22)), child: const Text('发送', style: TextStyle(fontSize: 13, color: Colors.white)))),
            ]),
          ),
        ])),
      ]),
    );
  }
}

class _ProgressBar extends StatelessWidget {
  final Duration pos;
  final Duration dur;
  final AppTheme th;
  final ValueChanged<int> onSeek;
  const _ProgressBar({required this.pos, required this.dur, required this.th, required this.onSeek});
  @override
  Widget build(BuildContext context) {
    final max = dur.inMilliseconds <= 0 ? 1 : dur.inMilliseconds;
    final frac = (pos.inMilliseconds / max).clamp(0.0, 1.0);
    return LayoutBuilder(builder: (context, box) {
      void go(double x) => onSeek(((x / box.maxWidth).clamp(0.0, 1.0) * max).round());
      return GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTapDown: (d) => go(d.localPosition.dx),
        onHorizontalDragUpdate: (d) => go(d.localPosition.dx),
        child: SizedBox(height: 20, child: CustomPaint(painter: _DashPainter(frac: frac, color: th.line, accent: th.accent.withValues(alpha: 0.65)))),
      );
    });
  }
}

class _DashPainter extends CustomPainter {
  final double frac;
  final Color color;
  final Color accent;
  _DashPainter({required this.frac, required this.color, required this.accent});
  @override
  void paint(Canvas canvas, Size size) {
    final y = size.height / 2;
    final p = Paint()..strokeWidth = 1.5..strokeCap = StrokeCap.round;
    for (double x = 0; x < size.width; x += 9) {
      p.color = (x / size.width) <= frac ? accent : color;
      canvas.drawLine(Offset(x, y), Offset((x + 3).clamp(0, size.width).toDouble(), y), p);
    }
  }
  @override
  bool shouldRepaint(covariant _DashPainter old) => old.frac != frac || old.color != color || old.accent != accent;
}

/// 爱心戒指：两枚心形叠在环上，跟着节奏轻微起伏
class _Ring extends StatefulWidget {
  final bool anim;
  final AppTheme th;
  final String avA;
  final String avB;
  final double width;
  final VoidCallback? onTapA;
  final VoidCallback? onTapB;
  const _Ring({required this.anim, required this.th, this.width = 300, this.avA = '', this.avB = '', this.onTapA, this.onTapB});
  @override
  State<_Ring> createState() => _RingState();
}

class _RingState extends State<_Ring> with SingleTickerProviderStateMixin {
  final Map<String, Uint8List> _decoded = <String, Uint8List>{};
  late final AnimationController _c = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 4400),
  )..repeat(reverse: true);

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  Widget _placeholder(double size) {
    return Container(
      width: size,
      height: size,
      color: widget.th.paper2,
      alignment: Alignment.center,
      child: Icon(Icons.person_rounded, size: size * 0.5, color: widget.th.soft),
    );
  }
  Widget _avatar(String src, bool circle, double size, VoidCallback? onTap) {
    final s = src.trim();
    Widget child = _placeholder(size);
    if (s.startsWith('data:image')) {
      try {
        final comma = s.indexOf(',');
        if (comma > 0) {
          final b = _decoded.putIfAbsent(s, () => base64Decode(s.substring(comma + 1)));
          child = Image.memory(
            b,
            width: size,
            height: size,
            fit: BoxFit.cover,
            errorBuilder: (_, __, ___) => _placeholder(size),
          );
        }
      } catch (_) {
        child = _placeholder(size);
      }
    } else if (s.startsWith('http')) {
      child = Image.network(
        s,
        width: size,
        height: size,
        fit: BoxFit.cover,
        errorBuilder: (_, __, ___) => _placeholder(size),
      );
    }
    final shaped = circle
        ? ClipOval(child: child)
        : ClipPath(clipper: _RightPhotoClipper(), child: Transform.rotate(angle: -0.035, child: child));
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: onTap,
      child: SizedBox(width: size, height: size, child: shaped),
    );
  }
  String _srcSummary(String src) {
    final s = src.trim();
    if (s.isEmpty) return '空';
    final head = s.length > 42 ? s.substring(0, 42) : s;
    return 'len=${s.length} $head';
  }
  @override
  Widget build(BuildContext context) {
    final th = widget.th;
    return AnimatedBuilder(
      animation: _c,
      builder: (context, _) {
        final t = widget.anim ? _c.value : 0.5;
        final ang = (t - 0.5) * 0.28; // ±8°
        final dy = -(t - 0.5) * 7;
        return Transform.translate(
          offset: Offset(0, dy),
          child: Transform.rotate(
            angle: ang,
            child: SizedBox(
              width: widget.width,
              height: widget.width / 1.6,
              child: Stack(
                alignment: Alignment.center,
                children: [
                  Positioned(
                    left: widget.width * 0.363 - widget.width * 0.345 / 2,
                    top: (widget.width / 1.6) * 0.562 - widget.width * 0.345 / 2,
                    child: _avatar(widget.avA, true, widget.width * 0.345, widget.onTapA),
                  ),
                  Positioned.fill(
                    child: ClipPath(
                      clipper: _RingRightClipper(),
                      child: Stack(children: [
                        Positioned(
                          left: widget.width * 0.661 - widget.width * 0.38 / 2,
                          top: (widget.width / 1.6) * 0.56 - widget.width * 0.38 / 2,
                          child: _avatar(widget.avB, false, widget.width * 0.38, widget.onTapB),
                        ),
                      ]),
                    ),
                  ),
                  Positioned.fill(
                    child: Image.asset(
                      'assets/www/assets/ring.png',
                      fit: BoxFit.contain,
                      errorBuilder: (_, __, ___) => Icon(Icons.circle_outlined, size: 90, color: th.line),
                    ),
                  ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }
}

class _RightPhotoClipper extends CustomClipper<Path> {
  @override
  Path getClip(Size s) => Path()
    ..moveTo(s.width * 0.02, s.height * 0.045)
    ..lineTo(s.width * 0.92, s.height * 0.01)
    ..lineTo(s.width * 0.97, s.height * 0.91)
    ..lineTo(s.width * 0.05, s.height * 0.945)
    ..close();
  @override
  bool shouldReclip(covariant CustomClipper<Path> oldClipper) => false;
}
class _RingRightClipper extends CustomClipper<Path> {
  @override
  Path getClip(Size s) => Path()
    ..moveTo(s.width * 0.476, s.height * 0.282)
    ..lineTo(s.width * 0.819, s.height * 0.260)
    ..lineTo(s.width * 0.839, s.height * 0.811)
    ..lineTo(s.width * 0.491, s.height * 0.831)
    ..close();
  @override
  bool shouldReclip(covariant CustomClipper<Path> oldClipper) => false;
}
/// 播放时飘的小爱心
class _FloatingHearts extends StatefulWidget {
  const _FloatingHearts();
  @override
  State<_FloatingHearts> createState() => _FloatingHeartsState();
}

class _FloatingHeartsState extends State<_FloatingHearts> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(
    vsync: this,
    duration: const Duration(seconds: 6),
  )..repeat();

  static final _spots = <List<double>>[
    [0.18, 0.42, 14],
    [0.74, 0.38, 11],
    [0.38, 0.62, 9],
    [0.86, 0.58, 13],
    [0.56, 0.30, 8],
  ];

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, box) {
        return AnimatedBuilder(
          animation: _c,
          builder: (context, _) {
            final items = <Widget>[];
            for (var i = 0; i < _spots.length; i++) {
              final sp = _spots[i];
              final phase = (_c.value + i * 0.19) % 1.0;
              final y = box.maxHeight * sp[1] - phase * 60;
              final op = phase < 0.15
                  ? phase / 0.15
                  : (phase > 0.7 ? (1 - phase) / 0.3 : 1.0);
              items.add(Positioned(
                left: box.maxWidth * sp[0],
                top: y,
                child: Opacity(
                  opacity: (op * 0.35).clamp(0.0, 1.0),
                  child: Icon(Icons.favorite_rounded, size: sp[2], color: const Color(0xFFC98A86)),
                ),
              ));
            }
            return Stack(children: items);
          },
        );
      },
    );
  }
}

/// 歌词框：当前行高亮，上下渐隐
class _LyricBox extends StatelessWidget {
  final List<Map<String, dynamic>> lines;
  final int idx;
  final AppTheme th;
  const _LyricBox({required this.lines, required this.idx, required this.th});

  @override
  Widget build(BuildContext context) {
    if (lines.isEmpty) {
      return Container(
        width: double.infinity,
        padding: const EdgeInsets.symmetric(vertical: 14),
        child: Center(
          child: Text('暂无歌词', style: TextStyle(fontSize: 12.5, letterSpacing: 1.2, color: th.soft)),
        ),
      );
    }
    final cur = idx < 0 ? 0 : idx;
    final start = (cur - 2).clamp(0, lines.length - 1);
    final visible = lines.sublist(start, (start + 5).clamp(0, lines.length));
    return Container(
      width: double.infinity,
      height: 96,
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          for (var i = 0; i < visible.length; i++)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 3, horizontal: 12),
              child: Text(
                (visible[i]['text'] ?? '').toString(),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: start + i == cur ? 14.5 : 12.5,
                  fontWeight: start + i == cur ? FontWeight.w600 : FontWeight.w400,
                  color: start + i == cur ? th.ink : th.soft.withValues(alpha: 0.75),
                ),
              ),
            ),
        ],
      ),
    );
  }
}


/// 播放页里的聊天气泡：左右轮换、最多两行、超长收起
class _BubbleRow extends StatelessWidget {
  final String text;
  final String side;
  final AppTheme th;
  const _BubbleRow({required this.text, required this.side, required this.th});

  @override
  Widget build(BuildContext context) {
    if (text.trim().isEmpty) return const SizedBox(height: 0);
    final isA = side == 'A';
    return Align(
      alignment: isA ? Alignment.centerLeft : Alignment.centerRight,
      child: Container(
        constraints: const BoxConstraints(maxWidth: 235),
        margin: const EdgeInsets.only(top: 8, left: 4, right: 4),
        padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 9),
        decoration: BoxDecoration(
          color: th.paper.withValues(alpha: 0.86),
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: th.line),
          boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: 0.04), blurRadius: 10, offset: const Offset(0, 3))],
        ),
        child: Text(
          text,
          maxLines: 3,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(fontSize: 12.5, height: 1.5, color: th.ink),
        ),
      ),
    );
  }
}
