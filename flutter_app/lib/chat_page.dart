import 'dart:async';
import 'dart:math' as math;
import 'package:flutter/scheduler.dart';
import 'dart:io';
import 'package:record/record.dart';
import 'dart:typed_data';
import 'dart:ui' as ui;
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/painting.dart';
import 'package:image_picker/image_picker.dart';
import 'package:flutter/services.dart';
import 'chat_api.dart';
import 'chat_store.dart';
import 'daily_summary.dart';
import 'backup.dart';
import 'widget_state.dart';
import 'env.dart';
import 'memory_repo.dart';
import 'chat_view.dart';
import 'theme.dart';
import 'theme_skin.dart';
import 'memory3d_page.dart';
import 'notify.dart';
import 'tts.dart';
import 'sfx.dart';
import 'whale.dart';
import 'html_preview.dart';
import 'old_pages_page.dart';
import 'music_page.dart';
import 'sleep_mode.dart';
import 'focus_mode.dart';
import 'pet.dart';
import 'vision.dart';
import 'asr.dart';
import 'settings_page.dart';
import 'stickers_page.dart';
import 'call_page.dart';
import 'link_page.dart';
import 'chat_search_page.dart';
import 'reminders.dart';

class ChatPage extends StatefulWidget {
  static Map<String, dynamic> settings = <String, dynamic>{};
  const ChatPage({super.key});

  @override
  State<ChatPage> createState() => _ChatPageState();
}

class _ChatPageState extends State<ChatPage> with WidgetsBindingObserver {
  final _store = ChatStore();
  final _input = TextEditingController();
  static const MethodChannel _shareCh = MethodChannel('lunelay/native');
  final List<String> _pendingImgs = <String>[];
  Map<String, String>? _replyTarget;
  final _scroll = ScrollController();
  final _bgParallax = ValueNotifier<double>(0);
  final _focus = FocusNode();
  bool _loading = true;
  bool _busy = false;
  Timer? _idleTimer;
  String _webStatus = '';
  bool _pendingReply = false;
  String? _error;
  int _showCount = 80;
  Timer? _paintTimer;
  Map<String, dynamic>? _live;
  final Map<Map<String, dynamic>, _BubbleReveal> _bubbleReveals = <Map<String, dynamic>, _BubbleReveal>{};
  int? _thinkStart;
  bool _rec = false;
  final AudioRecorder _recorder = AudioRecorder();
  String? _recPath;
  int _recStartMs = 0;
  bool _asrBusy = false;
  Timer? _recTimer;
  int _recSec = 0;
  Timer? _proactiveTimer;
  bool _proactiveChecking = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _scroll.addListener(_onScrollParallax);
    _boot();
    _setupShareReceiver();
    _proactiveTimer = Timer.periodic(const Duration(seconds: 30), (_) {
      unawaited(_checkProactive());
      unawaited(_checkDaily());
      unawaited(_checkSleep());
      unawaited(_checkFocus());
    });
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState st) {
    // 回到前台清掉通知，和旧页面 handleLaunch 一样
    if (st == AppLifecycleState.resumed) {
      unawaited(NotifyService.cancel());
      unawaited(_syncProactive());
      if (!FocusMode.isActive(_store.settings)) unawaited(WidgetCard.goOnline());
      unawaited(_checkFocus());
      unawaited(_syncPet());
      _resetIdle();
    } else if (st == AppLifecycleState.paused) {
      _idleTimer?.cancel();
      if (!FocusMode.isActive(_store.settings)) unawaited(WidgetCard.goOffline());
    }
  }

  void _resetIdle() {
    _idleTimer?.cancel();
    _idleTimer = Timer(const Duration(minutes: 3), () {
      unawaited(WidgetCard.goIdle());
    });
  }

  @override
  void dispose() {
    _idleTimer?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    _paintTimer?.cancel();
    _recTimer?.cancel();
    _proactiveTimer?.cancel();
    for (final reveal in _bubbleReveals.values) {
      reveal.timer?.cancel();
    }
    _bubbleReveals.clear();
    unawaited(_recorder.dispose());
    _input.dispose();
    _scroll.removeListener(_onScrollParallax);
    _bgParallax.dispose();
    _scroll.dispose();
    _focus.dispose();
    super.dispose();
  }

  void _onScrollParallax() {
    if (_scroll.hasClients) _bgParallax.value = _scroll.position.pixels;
  }

  Future<void> _boot() async {
    try {
      await _store.load();
    } catch (e) {
      _store.loadError = e.toString();
    }
    if (!mounted) return;
    setState(() {
      _loading = false;
      _error = _store.loadError;
    });
    _jumpToBottom();
    unawaited(NotifyService.ensurePermission());
    final root = _store.root;
    if (root != null) unawaited(ReminderStore.rescheduleAll(root));
    unawaited(_scheduleProactiveNative());
    unawaited(_syncPet());
    unawaited(_checkProactive());
    unawaited(_checkDaily());
  }

  Future<void> _checkDaily() async {
    if (_loading || _busy || _proactiveChecking) return;
    await DailySummary.normalizeExisting(_store);
    await DailySummary.maybeRun(_store);
    await Backup.maybeAutoDaily(_store);
  }

  Future<void> _syncProactive() async {
    await _store.syncFromDisk();
    if (mounted && !_busy) setState(() {});
    unawaited(_checkProactive());
    unawaited(_checkDaily());
  }
  Future<void> _scheduleProactiveNative() async {
    try {
      await _shareCh.invokeMethod('scheduleProactive', {
        'on': _store.settings['proactiveOn'] == true,
        'times': ((_store.settings['proactiveTimes'] as List?) ?? const []).map((e) => e.toString()).toList(),
      });
    } catch (_) {}
  }
  Future<void> _checkProactive() async {
    if (WidgetsBinding.instance.lifecycleState != AppLifecycleState.resumed) return;
    try {
      final fg = await _shareCh.invokeMethod<bool>('isForeground');
      if (fg != true) return;
    } catch (_) {}
    if (_loading || _busy || _proactiveChecking) return;
    if (_store.settings['proactiveOn'] != true) return;
    if (FocusMode.isActive(_store.settings)) return;
    if ((_store.settings['apiKey'] ?? '').toString().trim().isEmpty) return;
    final rawTimes = _store.settings['proactiveTimes'];
    final times = rawTimes is List
        ? rawTimes.map((e) => e.toString()).where((e) => RegExp(r'^\d{1,2}:\d{2}$').hasMatch(e)).toList()
        : <String>[];
    if (times.isEmpty) return;
    final now = DateTime.now();
    final y = now.year.toString().padLeft(4, '0');
    final mo = now.month.toString().padLeft(2, '0');
    final d = now.day.toString().padLeft(2, '0');
    final dateKey = '$y-$mo-$d';
    for (final t in times) {
      final p = t.split(':');
      final h = int.tryParse(p[0]) ?? 0;
      final mi = int.tryParse(p[1]) ?? 0;
      final slot = DateTime(now.year, now.month, now.day, h, mi);
      final diff = now.difference(slot);
      if (diff.isNegative || diff > const Duration(minutes: 15)) continue;
      final key = '$dateKey $t';
      if ((_store.settings['proactiveLastKey'] ?? '').toString() == key) continue;
      _proactiveChecking = true;
      try {
        int lastT = 0;
        for (var i = _store.history.length - 1; i >= 0; i--) {
          final m = _store.history[i];
          if (m['_live'] == true || m['note'] == true) continue;
          final mt = (m['t'] is num) ? (m['t'] as num).toInt() : 0;
          if (mt > lastT) lastT = mt;
          break;
        }
        if (lastT > 0 && now.millisecondsSinceEpoch - lastT < 8 * 60 * 1000) {
          _store.settings['proactiveLastKey'] = key;
          await _store.saveSettings();
          continue;
        }
        final hm = '${h.toString().padLeft(2, '0')}:${mi.toString().padLeft(2, '0')}';
        final prompt = '（系统提醒：现在是 $hm，她还没有发新消息。请你主动找她说话，像平时聊天一样发 2 到 4 条短句，自然一点；可以接着之前的话题、问她在干嘛、提醒她吃饭或休息，但不要提到系统、定时、主动消息，也不要重复你上一条。）';
        await _runAssistant(now.millisecondsSinceEpoch, proactivePrompt: prompt, proactiveKey: key);
      } finally {
        _proactiveChecking = false;
      }
      break;
    }
  }

  void _jumpToBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || !_scroll.hasClients) return;
      _scroll.jumpTo(_scroll.position.maxScrollExtent);
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted || !_scroll.hasClients) return;
        _scroll.jumpTo(_scroll.position.maxScrollExtent);
      });
    });
  }

  bool get _nearBottom {
    if (!_scroll.hasClients) return true;
    return _scroll.position.pixels >= _scroll.position.maxScrollExtent - 140;
  }

  void _scrollToBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!_scroll.hasClients) return;
      final target = _scroll.position.maxScrollExtent;
      _scroll.animateTo(target, duration: const Duration(milliseconds: 120), curve: Curves.easeOut);
    });
  }

  void _schedulePaint() {
    if (_paintTimer != null) return;
    _paintTimer = Timer(const Duration(milliseconds: 40), () {
      _paintTimer = null;
      if (mounted) setState(() {});
    });
  }

  List<int> _bubbleGapsFor(Map<String, dynamic> m) {
    final isUser = m['role'] == 'user';
    final text = ChatStore.plainContent(m['content']);
    final live = m['_live'] == true;
    final thinking = (m['thinking'] ?? '').toString();
    final emptyLive = live && text.isEmpty && thinking.trim().isEmpty;
    final segments = (!isUser && _store.settings['bubbleSplit'] != false && !emptyLive && text.trim().isNotEmpty)
        ? splitBubbles(text)
        : <String>[text];
    final shown = segments.isEmpty ? <String>[text] : segments;
    final gaps = <int>[];
    for (var i = 0; i < shown.length; i++) {
      final seg = shown[i];
      gaps.add(i == 0 ? 0 : (500 + (_visibleLen(seg) * 15).clamp(0, 700)).toInt());
    }
    return gaps;
  }

  void _startBubbleReveal(Map<String, dynamic> m) {
    if (m['role'] == 'user') return;
    if (_bubbleReveals.containsKey(m)) return;
    _bubbleReveals[m] = _BubbleReveal();
    _scheduleBubbleReveal(m);
  }

  void _scheduleBubbleReveal(Map<String, dynamic> m) {
    final reveal = _bubbleReveals[m];
    if (reveal == null) return;
    if (reveal.timer?.isActive ?? false) return;
    final gaps = _bubbleGapsFor(m);
    if (reveal.visible >= gaps.length) return;
    final ms = reveal.visible < gaps.length ? gaps[reveal.visible] : 700;
    reveal.timer = Timer(Duration(milliseconds: ms), () {
      reveal.timer = null;
      final cur = _bubbleReveals[m];
      if (cur == null) return;
      final curGaps = _bubbleGapsFor(m);
      if (cur.visible < curGaps.length) {
        cur.visible += 1;
        if (mounted) setState(() {});
      }
      _scheduleBubbleReveal(m);
    });
  }

  void _dropBubbleReveal(Map<String, dynamic> m) {
    final reveal = _bubbleReveals.remove(m);
    reveal?.timer?.cancel();
  }

  Future<void> _recordToggle() async {
    if (_asrBusy) return;
    if (_rec) {
      _stopRecord();
      return;
    }
    final root = _store.root;
    if (root == null) return;
    final cfg = await AsrStore.load(root);
    final prob = AsrStore.problem(cfg);
    if (prob.isNotEmpty) {
      if (mounted) {
        setState(() => _error = prob);
      }
      return;
    }
    try {
      final dir = Directory('${root.path}/voice/clips');
      await dir.create(recursive: true);
      final path = '${dir.path}/rec-${DateTime.now().millisecondsSinceEpoch}.wav';
      await _recorder.start(const RecordConfig(
        encoder: AudioEncoder.wav,
        bitRate: 256000,
        sampleRate: 16000,
        numChannels: 1,
      ), path: path);
      _recPath = path;
      _recStartMs = DateTime.now().millisecondsSinceEpoch;
      _recSec = 0;
      _recTimer?.cancel();
      _recTimer = Timer.periodic(const Duration(seconds: 1), (_) {
        if (mounted) setState(() => _recSec++);
      });
      if (mounted) setState(() { _rec = true; _error = null; });
    } catch (e) {
      if (mounted) setState(() => _error = '录音失败：$e');
    }
  }

  Future<void> _stopRecord() async {
    _recTimer?.cancel();
    _recTimer = null;
    if (!_rec) return;
    final dur = ((DateTime.now().millisecondsSinceEpoch - _recStartMs) / 1000.0);
    _recStartMs = 0;
    setState(() => _rec = false);
    String? path;
    try {
      path = await _recorder.stop();
    } catch (_) {}
    path ??= _recPath;
    _recPath = null;
    if (path == null) return;
    if (dur < 0.6) {
      try { await File(path).delete(); } catch (_) {}
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('说话太短了'), duration: Duration(milliseconds: 1200), behavior: SnackBarBehavior.floating),
        );
      }
      return;
    }
    await _handleVoiceFile(path, dur);
  }

  Future<void> _sendVoiceMessage(String path, double dur, String txt) async {
    final now = DateTime.now().millisecondsSinceEpoch;
    final t = txt.trim();
    _store.history.add(<String, dynamic>{
      'role': 'user',
      'content': t.isEmpty ? '[用户发了语音]' : '[用户发了语音：$t]',
      't': now,
      'v': 1,
      'vtext': t,
      'vdur': dur,
      'va': path,
    });
    unawaited(Sfx.send(_store.settings));
    _showCount = 80;
    await _runAssistant(now);
  }

  Future<void> _handleVoiceFile(String path, double dur) async {
    final root = _store.root;
    if (root == null) return;
    while (mounted) {
      setState(() => _asrBusy = true);
      String errMsg = '';
      try {
        final cfg = await AsrStore.load(root);
        final prob = AsrStore.problem(cfg);
        if (prob.isNotEmpty) throw Exception(prob);
        final txt = await AsrStore.transcribe(cfg, path, mime: 'audio/wav');
        if (txt.trim().isEmpty) throw Exception('没有识别到内容');
        if (mounted) setState(() => _asrBusy = false);
        await _sendVoiceMessage(path, dur, txt.trim());
        return;
      } catch (e) {
        errMsg = e.toString().replaceFirst('Exception: ', '');
      }
      if (!mounted) return;
      setState(() => _asrBusy = false);
      final act = await showDialog<String>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('语音识别失败'),
          content: Text('$errMsg\n\n可以重试，或者只发语音。'),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, 'cancel'), child: const Text('取消')),
            TextButton(onPressed: () => Navigator.pop(ctx, 'raw'), child: const Text('只发语音')),
            FilledButton(onPressed: () => Navigator.pop(ctx, 'retry'), child: const Text('重试')),
          ],
        ),
      );
      if (act == 'raw') {
        await _sendVoiceMessage(path, dur, '');
        return;
      }
      if (act == 'retry') continue;
      try { await File(path).delete(); } catch (_) {}
      return;
    }
  }

  Future<void> _setupShareReceiver() async {
    _shareCh.setMethodCallHandler((call) async {
      if (call.method == 'shared') {
        await _applyShared(call.arguments);
      }
    });
    try {
      final first = await _shareCh.invokeMethod('getShared');
      if (first != null) await _applyShared(first);
    } catch (_) {}
  }

  Future<void> _applyShared(dynamic data) async {
    if (data is! Map) return;
    final text = (data['text'] ?? '').toString().trim();
    final paths = data['images'] is List ? (data['images'] as List).map((e) => e.toString()).toList() : <String>[];
    final add = <String>[];
    for (final p in paths) {
      if (_pendingImgs.length + add.length >= 4) break;
      try {
        final f = File(p);
        if (!await f.exists()) continue;
        final bytes = await f.readAsBytes();
        if (bytes.length > 6 * 1024 * 1024) continue;
        final low = p.toLowerCase();
        final mime = low.endsWith('.png')
            ? 'image/png'
            : low.endsWith('.webp')
                ? 'image/webp'
                : low.endsWith('.gif')
                    ? 'image/gif'
                    : 'image/jpeg';
        add.add('data:$mime;base64,${base64Encode(bytes)}');
      } catch (_) {}
    }
    if (!mounted) return;
    setState(() {
      if (text.isNotEmpty) {
        final cur = _input.text.trim();
        if (cur.isEmpty) {
          _input.text = text;
        } else if (!cur.contains(text)) {
          _input.text = '$cur\n$text';
        }
        _input.selection = TextSelection.collapsed(offset: _input.text.length);
      }
      if (add.isNotEmpty) _pendingImgs.addAll(add);
      _showCount = 80;
    });
    if (text.isNotEmpty || add.isNotEmpty) {
      _jumpToBottom();
      final auto = _store.settings['shareAuto'] != false;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(auto ? '已接收分享内容，正在发送…' : '已接收分享内容'), duration: const Duration(milliseconds: 1100), behavior: SnackBarBehavior.floating),
      );
      if (auto) {
        unawaited(_autoSendShared());
      } else {
        _focus.requestFocus();
      }
    }
  }
  Future<void> _autoSendShared() async {
    for (var i = 0; i < 50 && _loading; i++) {
      await Future<void>.delayed(const Duration(milliseconds: 200));
    }
    if (!mounted || _busy) return;
    await Future<void>.delayed(const Duration(milliseconds: 180));
    if (!mounted || _busy) return;
    await _send();
  }

  Future<void> _pickImage() async {
    final left = 4 - _pendingImgs.length;
    if (left <= 0) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('一次最多 4 张图'), duration: Duration(milliseconds: 1100), behavior: SnackBarBehavior.floating),
      );
      return;
    }
    try {
      final xs = await ImagePicker().pickMultiImage(maxWidth: 1600, imageQuality: 85, limit: left);
      if (xs.isEmpty) return;
      final add = <String>[];
      for (final x in xs) {
        if (_pendingImgs.length + add.length >= 4) break;
        final bytes = await x.readAsBytes();
        if (bytes.length > 6 * 1024 * 1024) continue;
        final mime = x.mimeType ?? (x.name.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg');
        add.add('data:$mime;base64,${base64Encode(bytes)}');
      }
      if (mounted && add.isNotEmpty) setState(() => _pendingImgs.addAll(add));
      if (mounted && xs.length > add.length) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('有些图处理后太大，已跳过'), duration: Duration(milliseconds: 1400), behavior: SnackBarBehavior.floating),
        );
      }
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('选图失败了，再试一次'), duration: Duration(milliseconds: 1400), behavior: SnackBarBehavior.floating),
        );
      }
    }
  }
  void _openStickers() {
    if (_busy) return;
    FocusScope.of(context).unfocus();
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: AppTheme.of((_store.settings['theme'] ?? 'day').toString()).paper2,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(18))),
      builder: (ctx) => StickerSheet(
        store: _store,
        onPick: (st) {
          final name = (st['name'] ?? '').toString();
          final tag = (st['tag'] ?? '').toString();
          final marker = '[用户发了表情:$name${tag.isNotEmpty ? '（$tag）' : ''}]';
          _store.history.add(<String, dynamic>{
            'role': 'user',
            'content': marker,
            't': DateTime.now().millisecondsSinceEpoch,
            '_stk': (st['data'] ?? '').toString(),
          });
          _store.saveHistory();
          if (mounted) setState(() {});
          _jumpToBottom();
          _runAssistant(DateTime.now().millisecondsSinceEpoch);
        },
      ),
    );
  }

  Future<void> _send() async {
    final text = _input.text.trim();
    if (text.isEmpty && _pendingImgs.isEmpty) return;
    if ((_store.settings['apiKey'] ?? '').toString().trim().isEmpty) {
      setState(() => _error = '还没有填 API Key，请先到旧页面设置里填好。');
      return;
    }
    final now = DateTime.now().millisecondsSinceEpoch;
    dynamic content = text;
    var outText = text;
    List<String> vdesc = <String>[];
    if (_pendingImgs.isNotEmpty) {
      // 识图：先把图拿给视觉模型写描述，再交给聊天模型
      final root = _store.root;
      if (root != null) {
        try {
          final vc = await VisionStore.load(root);
          if (vc['on'] == true) {
            final descMode = (vc['mode'] ?? 'desc').toString() == 'text';
            final descs = <String>[];
            for (final u in _pendingImgs) {
              try {
                final d = await VisionStore.ask(
                  vc,
                  u,
                  prompt: descMode ? VisionStore.promptText : VisionStore.promptDesc,
                );
                if (d.trim().isNotEmpty) descs.add(d.trim());
              } catch (_) {}
            }
            if (descs.isNotEmpty) {
              vdesc = descs;
            }
          }
        } catch (_) {}
      }
      final parts = <Map<String, dynamic>>[];
      if (outText.isNotEmpty) parts.add({'type': 'text', 'text': outText});
      for (final u in _pendingImgs) {
        parts.add({'type': 'image_url', 'image_url': {'url': u}});
      }
      content = parts;
    }
    final userMsg = <String, dynamic>{'role': 'user', 'content': content, 't': now};
    if (vdesc.isNotEmpty) userMsg['vdesc'] = vdesc;
    if (_replyTarget != null) userMsg['reply'] = Map<String, String>.from(_replyTarget!);
    _store.history.add(userMsg);
    unawaited(Sfx.send(_store.settings));
    _input.clear();
    _pendingImgs.clear();
    _replyTarget = null;
    _showCount = 80;
    if (_busy) {
      _pendingReply = true;
      if (mounted) setState(() {});
      _jumpToBottom();
      return;
    }
    await _runAssistant(now);
  }

  /// 对齐旧页面 memory.js 的 tidy()：读历史 → 调模型 → 逐条校验原话 → 去重 → 进待确认
  Future<void> _captureMemories() async {
    try {
      final hist = _store.history.where((m) => m['note'] != true && m['_live'] != true).toList();
      if (hist.length < 4) return;
      // 只取最后 8 轮（16 条），和旧页面「一轮 = 问 + 答」一致
      final tail = hist.length > 16 ? hist.sublist(hist.length - 16) : hist;
      final rounds = (tail.length / 2).floor();
      if (rounds < 2) return;
      if (_store.pendingMem.length >= 60) return;

      final lines = <String>[];
      var n = 0;
      for (final m in tail) {
        final role = m['role'];
        if (role != 'user' && role != 'assistant') continue;
        var t = ChatStore.plainContent(m['content']);
        if (t.trim().isEmpty) continue;
        if (t.length > 300) t = t.substring(0, 300);
        n++;
        lines.add('[M$n] ${role == 'user' ? _store.displayMe() : _store.displayHe()}：$t');
      }
      if (lines.isEmpty) return;

      final added = await ChatApi.extractMemories(
        settings: _store.settings,
        history: tail,
        existing: _store.memories,
      );
      if (added.isEmpty) return;

      final now = DateTime.now().millisecondsSinceEpoch;
      var changed = false;
      for (final it in added) {
        final title = (it['title'] ?? '').toString().trim();
        final body = (it['body'] ?? '').toString().trim();
        if (title.isEmpty && body.isEmpty) continue;
        // 写入前查重：同一件事就更新旧条（保留细节），不新增
        final owner = (it['owner'] ?? 'user').toString();
        final incoming = <String, dynamic>{
          'title': title,
          'body': body,
          'owner': owner,
          'score': (it['score'] as num? ?? 3).toInt(),
          'tags': it['tags'] ?? <String>[],
          'evidence': (it['evidence'] ?? '').toString(),
          'date': (it['date'] ?? '').toString(),
          'created': now,
        };
        if (MemoryRepo.mergeInto(_store.memories, incoming, sameDayOnly: true) != null) {
          changed = true;
          continue;
        }
        if (MemoryRepo.mergeInto(_store.pendingMem, incoming, sameDayOnly: true) != null) {
          changed = true;
          continue;
        }

        final rnd = DateTime.now().microsecondsSinceEpoch.toRadixString(36);
        final item = <String, dynamic>{
          'id': 'mn${now.toRadixString(36)}$rnd',
          'title': title.length > 24 ? title.substring(0, 24) : title,
          'body': body,
          'owner': owner,
          'score': (it['score'] as num? ?? 3).toInt(),
          'hits': 0,
          'created': now,
          'source': 'chat',
          'pinned': false,
          'evidence': (it['evidence'] ?? '').toString(),
          'kind': (it['kind'] ?? 'fact').toString(),
          'tags': it['tags'] ?? <String>[],
          'mood': (it['mood'] ?? '').toString(),
          'date': (it['date'] ?? '').toString(),
          'links': it['links'] ?? <String>[],
        };
        // 自动确认开：直接入库；否则进待确认（旧页面默认也是先确认）
        if (_store.settings['memoryAutoConfirm'] == true) {
          _store.memories.add(item);
          changed = true;
        } else if (_store.pendingMem.length < 60) {
          _store.pendingMem.add(item);
          changed = true;
        }
      }
      if (changed) {
        await _store.saveMemories();
        await _store.savePending();
      }
    } catch (_) {}
  }

  /// 回复刚完成：后台合成语音并写回时长，键盘面才看得出几分几秒
  Future<void> _prepareVoice(Map<String, dynamic> m) async {
    try {
      final vt = (m['vtext'] ?? '').toString();
      if (vt.trim().isEmpty) return;
      final path = await _audioPathFor(vt);
      if (path.isEmpty) return;
      m['va'] = path;
      if (m['vdur'] == null) {
        final f = File(path);
        if (await f.exists()) {
          m['vdur'] = (await f.length()) / 16000; // 估算：mp3 64kbps 约 16KB/s
        }
      }
      await _store.saveHistory();
    } catch (_) {}
  }

  /// 语音气泡播放：先看本地 clip/缓存，再调豆包合成到临时文件
  Future<String> _audioPathFor(String text) async {
    final root = _store.root;
    if (root == null) return '';
    if (text.trim().isEmpty) return '';
    final dir = Directory('${root.path}/voice/clips');
    await dir.create(recursive: true);
    final clean = TtsService.clean(text);
    final key = clean.hashCode.abs().toRadixString(36);
    final cached = File('${dir.path}/v_$key.mp3');
    if (await cached.exists() && await cached.length() > 200) return cached.path;
    try {
      final bytes = await TtsService.doubaoSynthesize(clean, TtsService.doubaoOf(_store.settings));
      await cached.writeAsBytes(bytes, flush: true);
      return cached.path;
    } catch (e) {
      return '';
    }
  }

  bool _speakBusy = false;
  bool _minCall = false;

  Future<void> _autoSpeak(String text) async {
    try {
      final cfg = TtsService.cfgOf(_store.settings);
      if (cfg['auto'] != true) return;
      if (_speakBusy) return;
      final clean = TtsService.clean(text);
      if (clean.isEmpty) return;
      _speakBusy = true;
      final tmp = '${_store.root!.path}/tts_play';
      final path = await TtsService.synthesizeToFile(clean, _store.settings, tmp);
      await TtsService.playFile(path);
    } catch (_) {
    } finally {
      _speakBusy = false;
    }
  }

  Future<void> _regenerate() async {
    if (_busy || _store.history.isEmpty) return;
    final last = _store.history.last;
    if (last['role'] != 'assistant' || last['_live'] == true) return;
    _dropBubbleReveal(last);
    _store.history.removeLast();
    await _runAssistant(DateTime.now().millisecondsSinceEpoch);
  }

  Future<void> _runAssistant(int now, {String? proactivePrompt, String? proactiveKey}) async {
    if ((_store.settings['apiKey'] ?? '').toString().trim().isEmpty) {
      setState(() => _error = '还没有填 API Key，请先到旧页面设置里填好。');
      await _store.saveHistory();
      return;
    }
    final live = <String, dynamic>{'role': 'assistant', 'content': '', 't': now, '_live': true};
    _store.history.add(live);
    _live = live;
    _startBubbleReveal(live);
    _thinkStart = now;
    setState(() {
      _busy = true;
      _error = null;
    });
    unawaited(WidgetCard.setStatus('正在回你…', 'busy'));
    _jumpToBottom();
    final snapshot = _store.history.sublist(0, _store.history.length - 1);
    if (proactivePrompt != null) {
      snapshot.add(<String, dynamic>{'role': 'user', 'content': proactivePrompt, 't': now, 'note': true});
    }
    var prevHadSticker = false;
    for (var i = snapshot.length - 1; i >= 0; i--) {
      if (snapshot[i]['role'] != 'assistant') continue;
      final pt = ChatStore.plainContent(snapshot[i]['content']);
      prevHadSticker = RegExp(r'\[(?:表情|用户发了表情)[:：]').hasMatch(pt);
      break;
    }
    await EnvStatus.refresh(_store);
    final envLine = EnvStatus.line;
    final debugInfo = <String, dynamic>{};
    try {
      final res = await ChatApi.stream(
        settings: _store.settings,
        history: snapshot,
        memories: _store.memories,
        envInfo: envLine,
        onRequest: (d) {
          debugInfo
            ..clear()
            ..addAll(d);
        },
        onStatus: (status) {
          if (!mounted) return;
          if (_webStatus != status) setState(() => _webStatus = status);
        },
        onDelta: (content, thinking) {
          live['content'] = prevHadSticker ? _stripStickerLines(content) : content;
          if (thinking.trim().isNotEmpty) live['thinking'] = thinking;
          _scheduleBubbleReveal(live);
          _schedulePaint();
          if (_nearBottom) _scrollToBottom();
        },
      );
      var finalContent = res.content;
      if (prevHadSticker) finalContent = _stripStickerLines(finalContent);
      final wantVoice = RegExp(r'^\s*\[语音\]').hasMatch(finalContent);
      if (wantVoice) {
        finalContent = finalContent.replaceFirst(RegExp(r'^\s*\[语音\]\s*'), '');
      }
      live['content'] = finalContent;
      if (res.sources.isNotEmpty) live['webSources'] = res.sources;
      _scheduleBubbleReveal(live);
      if (res.thinking.trim().isEmpty) {
        live.remove('thinking');
      } else {
        live['thinking'] = res.thinking;
        final t1 = DateTime.now().millisecondsSinceEpoch;
        final secs = ((t1 - (_thinkStart ?? t1)) / 1000).round();
        live['thinkSecs'] = secs < 1 ? 1 : secs;
      }
      if (wantVoice) {
        live['v'] = 2;
        live['vtext'] = finalContent;
        unawaited(_prepareVoice(live));
      }
      if (res.promptTokens != null || res.completionTokens != null || res.totalTokens != null) {
        final p = res.promptTokens ?? 0;
        final c = res.completionTokens ?? 0;
        live['tokens'] = <String, dynamic>{
          'prompt': p,
          'completion': c,
          'total': res.totalTokens ?? (p + c),
        };
      }
      live.remove('_live');
      if (debugInfo.isNotEmpty) {
        live['_debug'] = debugInfo;
      }
      _scheduleBubbleReveal(live);
      if (proactiveKey != null) {
        _store.settings['proactiveLastKey'] = proactiveKey;
        await _store.saveSettings();
      }
      await _store.saveHistory();
      if (_store.settings['memoryAuto'] != false) unawaited(_captureMemories());
      unawaited(Sfx.recv(_store.settings));
      if (_store.settings['notifyOn'] != false &&
          WidgetsBinding.instance.lifecycleState != AppLifecycleState.resumed) {
        unawaited(NotifyService.notifyReply(
          settings: _store.settings,
          title: _store.displayHe(),
          text: finalContent,
          avatar: _store.avatarHe(),
        ));
      }
      unawaited(_autoSpeak(finalContent));
    } catch (e) {
      _dropBubbleReveal(live);
      _store.history.remove(live);
      unawaited(Sfx.err(_store.settings));
      _error = ChatApi.humanError(e);
      await _store.saveHistory();
    } finally {
      _paintTimer?.cancel();
      _paintTimer = null;
      _live = null;
      _busy = false;
      unawaited(WidgetCard.goOnline());
      _resetIdle();
      if (mounted) setState(() {});
      if (_nearBottom) _scrollToBottom();
      if (_pendingReply) {
        _pendingReply = false;
        unawaited(_runAssistant(DateTime.now().millisecondsSinceEpoch));
      }
    }
  }

  Future<void> _openSettings() async {
    await Navigator.of(context).push(MaterialPageRoute<void>(
      builder: (_) => SettingsPage(store: _store, onOpenOldPages: _openOldPages),
    ));
    if (mounted) {
      setState(() {});
      _jumpToBottom();
    }
  }

  bool _sleepOpen = false;
  Future<void> _openSleep() async {
    if (_sleepOpen) return;
    _sleepOpen = true;
    try {
      await Navigator.of(context).push(MaterialPageRoute<void>(
        builder: (_) => SleepModePage(store: _store),
      ));
    } finally {
      _sleepOpen = false;
    }
  }
  Future<void> _syncPet() async {
    try {
      await DesktopPet.sync(_store.settings, focus: FocusMode.isActive(_store.settings), sleep: SleepMode.active);
    } catch (_) {}
  }

  Future<void> _toggleDesktopPet() async {
    final c = DesktopPet.cfgOf(_store.settings);
    if (c['on'] != true) {
      final has = await DesktopPet.hasPermission();
      if (!mounted) return;
      if (!has) {
        final go = await showDialog<bool>(
          context: context,
          builder: (ctx) => AlertDialog(
            title: const Text('需要悬浮窗权限'),
            content: const Text('桌面小宠物要显示在其他应用上方，所以需要「显示在其他应用上层 / 悬浮窗」权限。\n\n不会读取屏幕内容，只显示一只小鲸鱼。点“去授权”后，请在系统设置里打开 Lunelay 的开关，然后回来再点一次开启。'),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('先不用')),
              FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('去授权')),
            ],
          ),
        );
        if (go == true) await DesktopPet.requestPermission();
        return;
      }
      c['on'] = true;
    } else {
      c['on'] = false;
    }
    _store.settings['desktopPet'] = c;
    await _store.saveSettings();
    await _syncPet();
  }
  Future<void> _openFocus() async {
    await Navigator.of(context).push(MaterialPageRoute<void>(
      builder: (_) => FocusModePage(store: _store, onFinished: () { if (mounted) setState(() {}); }),
    ));
    if (mounted) setState(() {});
  }
  Future<void> _checkFocus() async {
    if (_loading) return;
    final c = FocusMode.cfgOf(_store.settings);
    if ((c['state'] ?? '') == 'running' && FocusMode.remainMsOf(_store.settings) <= 0) {
      final info = await FocusMode.stopNow(_store, completed: true);
      if (mounted) setState(() {});
      if (info != null) {
        unawaited(FocusMode.generateAfterMessage(_store, info).then((_) {
          if (mounted) setState(() {});
        }));
      }
    }
  }
  Future<void> _checkSleep() async {
    if (_sleepOpen || _loading) return;
    try {
      if (await SleepMode.shouldAutoEnter(_store)) {
        if (mounted) await _openSleep();
      }
    } catch (_) {}
  }
  void _openMusic() {
    Navigator.of(context).push(MaterialPageRoute<void>(
      builder: (_) => MusicPage(
        store: _store,
        onSend: (text) {
          _input.text = text;
          unawaited(_send());
        },
      ),
    ));
  }

  void _openSearch() {
    Navigator.of(context).push(MaterialPageRoute<void>(
      builder: (_) => ChatSearchPage(store: _store),
    ));
  }

  void _openMemory() {
    Navigator.of(context).push(MaterialPageRoute<void>(
      builder: (_) => Memory3dPage(store: _store),
    ));
  }

  void _openOldPages() {
    Navigator.of(context).push(MaterialPageRoute<void>(
      builder: (_) => OldPagesPage(baseDir: _store.root?.path ?? ''),
    ));
  }
  Future<void> _openCall() async {
    if (_rec) return;
    await Navigator.of(context).push(MaterialPageRoute<void>(
      builder: (_) => CallPage(store: _store),
    ));
    if (mounted) setState(() {});
  }

  Widget _topAvatar(String url, double size, AppTheme theme) {
    Widget? img;
    if (url.startsWith('data:')) {
      try {
        final i = url.indexOf(',');
        final bytes = base64Decode(i >= 0 ? url.substring(i + 1) : url);
        img = Image.memory(bytes, width: size, height: size, fit: BoxFit.cover, gaplessPlayback: true);
      } catch (_) {}
    } else if (url.startsWith('http')) {
      img = Image.network(url, width: size, height: size, fit: BoxFit.cover);
    }
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: theme.paper2,
        border: Border.all(color: theme.accent, width: 1.5),
      ),
      child: ClipOval(
        child: img == null
            ? Icon(Icons.person, size: size * 0.55, color: theme.soft.withValues(alpha: 0.8))
            : SizedBox.expand(child: img),
      ),
    );
  }

  Widget _moreAction(AppTheme theme) {
    Widget row(IconData ic, String label) => Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(ic, size: 19, color: theme.soft),
        const SizedBox(width: 10),
        Text(label, style: TextStyle(fontSize: 14, color: theme.ink)),
      ],
    );
    final btn = PopupMenuButton<String>(
      tooltip: '更多',
      position: PopupMenuPosition.under,
      offset: const Offset(0, 4),
      padding: EdgeInsets.zero,
      icon: Icon(Icons.more_horiz_rounded, size: 22, color: theme.accent),
      color: theme.paper2,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      onSelected: (v) {
        if (v == 'memory') _openMemory();
        if (v == 'focus') _openFocus();
        if (v == 'pet') _toggleDesktopPet();
        if (v == 'music') _openMusic();
        if (v == 'sleep') _openSleep();
      },
      itemBuilder: (context) => [
        PopupMenuItem<String>(value: 'memory', height: 42, padding: const EdgeInsets.symmetric(horizontal: 14), child: row(Icons.favorite_border_rounded, '记忆库')),
        PopupMenuItem<String>(value: 'focus', height: 42, padding: const EdgeInsets.symmetric(horizontal: 14), child: row(Icons.timer_outlined, '一起专注')),
        PopupMenuItem<String>(value: 'pet', height: 42, padding: const EdgeInsets.symmetric(horizontal: 14), child: row(Icons.pets_outlined, DesktopPet.enabled(_store.settings) ? '桌面小宠物：开' : '桌面小宠物：关')),
        PopupMenuItem<String>(value: 'sleep', height: 42, padding: const EdgeInsets.symmetric(horizontal: 14), child: row(Icons.nightlight_round, '睡前模式')),
        PopupMenuItem<String>(value: 'music', height: 42, padding: const EdgeInsets.symmetric(horizontal: 14), child: row(Icons.music_note_rounded, '音乐')),
      ],
    );
    if (theme.isWard) {
      return Container(
        width: 40,
        height: 40,
        margin: const EdgeInsets.symmetric(horizontal: 1),
        decoration: BoxDecoration(shape: BoxShape.circle, color: const Color(0x88F4EEE6)),
        child: btn,
      );
    }
    return SizedBox(width: 40, height: 40, child: btn);
  }
  Widget _topAction(IconData icon, String tip, VoidCallback? onTap, AppTheme theme) {
    final btn = IconButton(
      tooltip: tip,
      padding: EdgeInsets.zero,
      constraints: const BoxConstraints.tightFor(width: 40, height: 40),
      iconSize: 22,
      onPressed: onTap,
      icon: Icon(icon, size: 22, color: theme.isWard ? theme.accent : theme.accent),
    );
    if (theme.isWard) {
      return Container(
        width: 40,
        height: 40,
        margin: const EdgeInsets.symmetric(horizontal: 1),
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          color: const Color(0x88F4EEE6),
        ),
        child: btn,
      );
    }
    return SizedBox(width: 40, height: 40, child: btn);
  }

  @override
  Widget build(BuildContext context) {
    final title = _store.displayHe();
    ChatPage.settings = _store.settings;
    final theme = AppTheme.of((_store.settings['theme'] ?? 'day').toString());
    final topPad = MediaQuery.of(context).padding.top;
    final customChrome = theme.isPearl || theme.isVinyl || theme.isPaper;
    final screenSize = MediaQuery.sizeOf(context);
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: (theme.dark ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark).copyWith(
        statusBarColor: Colors.transparent,
        systemNavigationBarColor: Colors.transparent,
        systemNavigationBarDividerColor: Colors.transparent,
        systemNavigationBarIconBrightness: theme.dark ? Brightness.light : Brightness.dark,
      ),
      child: Stack(
        children: [
          Positioned(
            left: 0,
            top: 0,
            width: screenSize.width,
            height: screenSize.height,
            child: IgnorePointer(child: _buildFixedBackground(theme)),
          ),
          Positioned.fill(
            child: Scaffold(
      backgroundColor: Colors.transparent,
      resizeToAvoidBottomInset: true,
      extendBodyBehindAppBar: customChrome,
      extendBody: customChrome,
      appBar: customChrome ? null : AppBar(
        backgroundColor: theme.isWard ? Colors.transparent : theme.bg,
        surfaceTintColor: Colors.transparent,
        scrolledUnderElevation: 0,
        elevation: 0,
        systemOverlayStyle: (theme.dark ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark).copyWith(
          statusBarColor: Colors.transparent,
        ),
        toolbarHeight: theme.isWard ? 98 : 56,
        automaticallyImplyLeading: false,
        centerTitle: false,
        titleSpacing: 16,
        flexibleSpace: theme.isPearl
            ? PearlGlass(theme: theme, child: const SizedBox.expand())
            : theme.isWard
            ? Stack(
                children: [
                  Positioned.fill(child: WardBarBackdrop(theme: theme, topPad: topPad)),
                  Positioned(
                    left: 12,
                    right: 12,
                    bottom: 10,
                    height: 16,
                    child: WardEcg(theme: theme, animate: _store.settings['motion'] != 'off'),
                  ),
                ],
              )
            : (theme.isTicket || theme.isVinyl || theme.isPaper)
                ? Stack(children: [Positioned.fill(child: ThemeTopEdge(theme: theme))])
                : null,
        title: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            _topAvatar(_store.avatarHe(), 36, theme),
            const SizedBox(width: 8),
            if (themeTitlePrefix(theme).isNotEmpty)
              Text(
                themeTitlePrefix(theme),
                style: TextStyle(fontSize: 15, color: theme.accent, fontWeight: FontWeight.w400),
              ),
            Flexible(
              child: theme.isWard
                  ? Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 19,
                            fontWeight: FontWeight.w600,
                            color: theme.ink,
                            letterSpacing: 0.6,
                          ),
                        ),
                        Text(
                          'ID 0001 · 病房 0 · 观察中',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 9,
                            fontFamily: 'monospace',
                            color: theme.ink.withValues(alpha: 0.65),
                          ),
                        ),
                      ],
                    )
                  : Text(
                      title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 19,
                        fontWeight: theme.isDefault ? FontWeight.w600 : FontWeight.w500,
                        fontFamily: theme.isDefault ? null : 'Georgia',
                        fontStyle: theme.isDefault ? FontStyle.normal : FontStyle.italic,
                        fontFamilyFallback: const ['Georgia', 'Songti SC', 'serif'],
                        letterSpacing: 0.76,
                        color: theme.isWard ? theme.ink : (theme.isDefault ? theme.ink : (theme.isNight ? theme.ink : theme.accent)),
                      ),
                    ),
            ),
            if (themeTitleSuffix(theme).isNotEmpty)
              Text(
                themeTitleSuffix(theme),
                style: TextStyle(fontSize: 15, color: theme.accent, fontWeight: FontWeight.w400),
              ),
          ],
        ),
        leading: null,
        actions: [
          _topAction(Icons.phone_in_talk_outlined, '语音通话', _loading ? null : _openCall, theme),

          _topAction(Icons.search_rounded, '搜索聊天记录', _loading ? null : _openSearch, theme),

          _topAction(Icons.settings_outlined, '设置', _loading ? null : _openSettings, theme),

          _moreAction(theme),
          const SizedBox(width: 8),
        ],
      ),
      body: Stack(
        children: [
          DefaultTextStyle.merge(
        style: TextStyle(fontFamily: _fontFamilyOf(_store.settings).isEmpty ? null : _fontFamilyOf(_store.settings)),
        child: customChrome
            ? Stack(
                children: [
                  Positioned.fill(
                    child: _loading ? const Center(child: CircularProgressIndicator(strokeWidth: 2)) : _buildList(),
                  ),
                  if (_error != null && _error!.isNotEmpty)
                    Positioned(
                      left: 10,
                      right: 10,
                      top: topPad + 62,
                      child: Material(
                        color: theme.danger.withValues(alpha: 0.14),
                        borderRadius: BorderRadius.circular(12),
                        child: InkWell(
                          onTap: () => setState(() => _error = null),
                          child: Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                            child: Row(
                              children: [
                                Expanded(child: Text(_error!, style: TextStyle(fontSize: 13, color: theme.danger, height: 1.5))),
                                const SizedBox(width: 8),
                                Icon(Icons.close, size: 16, color: theme.accent),
                              ],
                            ),
                          ),
                        ),
                      ),
                    ),
                  if (theme.isPearl)
                    _buildPearlTop(topPad, theme, title)
                  else if (theme.isVinyl)
                    _buildVinylTop(topPad, theme, title)
                  else
                    _buildPaperTop(topPad, theme, title),
                  Positioned(
                    left: 0,
                    right: 0,
                    bottom: 0,
                    child: theme.isPearl
                        ? _buildPearlInput()
                        : theme.isVinyl
                            ? _buildVinylInput()
                            : _buildPaperInput(),
                  ),
                ],
              )
            : Column(
                children: [
                  if (_error != null && _error!.isNotEmpty)
                    Material(
                      color: theme.danger.withValues(alpha: 0.14),
                      child: InkWell(
                        onTap: () => setState(() => _error = null),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                          child: Row(
                            children: [
                              Expanded(child: Text(_error!, style: TextStyle(fontSize: 13, color: theme.danger, height: 1.5))),
                              const SizedBox(width: 8),
                              Icon(Icons.close, size: 16, color: theme.accent),
                            ],
                          ),
                        ),
                      ),
                    ),
                  Expanded(child: _loading ? const Center(child: CircularProgressIndicator(strokeWidth: 2)) : _buildList()),
                  _buildInput(),
                ],
              ),
      ),
          Positioned.fill(
            child: IgnorePointer(
              child: ThemeSwitchBurst(
                key: ValueKey(theme.id),
                theme: theme,
                animate: _store.settings['motion'] != 'off',
              ),
            ),
          ),
          if (Whale.visible(_store.settings)) _buildWhale(),
        ],
      ),
    ),
          ),
        ],
      ),
    );
  }

  Widget _buildFixedBackground(AppTheme theme) {
    final dots = _store.settings['dots'] == true;
    return ColoredBox(
      color: theme.bg,
      child: Container(
        decoration: BoxDecoration(
          gradient: _bgGradient(theme),
          image: dots
              ? DecorationImage(
                  image: _DotImage(theme.dot, 18),
                  repeat: ImageRepeat.repeat,
                )
              : null,
        ),
        child: theme.isBlue
          ? ValueListenableBuilder<double>(
              valueListenable: _bgParallax,
              builder: (_, off, __) => ThemeBackdrop(
                theme: theme,
                animate: _store.settings['motion'] != 'off',
                parallax: off,
              ),
            )
          : ThemeBackdrop(theme: theme, animate: _store.settings['motion'] != 'off'),
      ),
    );
  }

  Widget _buildWhale() {
    final sz = MediaQuery.of(context).size;

    final size = Whale.sizeOf(_store.settings);
    final pos = Whale.clampPos(Whale.x(_store.settings), Whale.y(_store.settings), sz.width, sz.height, size);
    return Positioned(
      left: pos.dx,
      top: pos.dy,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: () {
          // 点一下：如果有最小化的通话就恢复
          if (_minCall) {
            setState(() => _minCall = false);
          }
        },
        onPanUpdate: (d) {
          final np = Whale.clampPos(pos.dx + d.delta.dx, pos.dy + d.delta.dy, sz.width, sz.height, size);
          Whale.patch(_store.settings, {'x': np.dx, 'y': np.dy});
          setState(() {});
        },
        onPanEnd: (_) {
          final nx = Whale.snapX(Whale.x(_store.settings), sz.width, size);
          Whale.patch(_store.settings, {'x': nx});
          setState(() {});
          unawaited(_store.saveSettings());
        },
        child: Opacity(
          opacity: 0.92,
          child: Whale.buildBody(size: size, mini: Whale.mini(_store.settings)),
        ),
      ),
    );
  }

  Widget _buildList() {
    final theme = AppTheme.of((_store.settings['theme'] ?? 'day').toString());
    final hist = _store.history;
    if (hist.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(28),
          child: Text('还没有聊天记录。\n左上角是旧页面入口，设置好接口、API Key 和角色后就可以聊了。',
              textAlign: TextAlign.center, style: TextStyle(fontSize: 14, height: 1.8, color: theme.soft)),
        ),
      );
    }
    final shown = hist.length < _showCount ? hist.length : _showCount;
    final start = hist.length - shown;
    final hasMore = start > 0;
    final rows = <Widget>[];
    final rowKinds = <String>[];
    if (hasMore) {
      rows.add(Center(
        child: TextButton(
          onPressed: () => setState(() => _showCount += 80),
          child: Text('↑ 还有 ${start > 80 ? 80 : start} 条更早的，点开看看', style: TextStyle(fontSize: 12, color: theme.soft)),
        ),
      ));
      rowKinds.add('other');
    }
    int? prevT;
    String? prevDay;
    String? prevMsgRole;
    for (var i = 0; i < shown; i++) {
      final idx = start + i;
      final m = hist[idx];
      if (m['note'] == true) {
        final note = ChatStore.plainContent(m['content']);
        rows.add(Padding(
          padding: const EdgeInsets.symmetric(vertical: 8),
          child: Center(
            child: Text(note, textAlign: TextAlign.center, style: TextStyle(fontSize: 12, color: theme.soft, height: 1.5)),
          ),
        ));
        rowKinds.add('note');
        continue;
      }
      final t = (m['t'] is num) ? (m['t'] as num).toInt() : null;
      final day = dayOf(t);
      if (needTimeMark(t, prevT, prevDay)) {
        rows.add(OldTimeMark(timeMarkText(t, prevT, prevDay), theme: theme));
        rowKinds.add('mark');
      }
      prevT = t;
      prevDay = day;
      final isUser = m['role'] == 'user';
      final roleKind = isUser ? 'user' : 'assistant';
      final showHeader = true; // 每条消息开头都显示头像；同一条消息拆出的后续气泡不重复显示
      prevMsgRole = roleKind;
      final images = ChatStore.imagesOf(m['content']);
      final rawText = ChatStore.plainContent(m['content']);
      var text = rawText.replaceAll(RegExp(r'\[图[:：][^\]]*\]'), '');
      if (images.isNotEmpty) text = text.replaceAll('[图片]', '');
      text = text.replaceAll(RegExp(r'\n{2,}'), '\n').trim();
      final stickerData = _stickerDataFor(m, text);
      final thinkingRaw = (m['thinking'] ?? '').toString();
      final isLive = m['_live'] == true;
      final thinkShow = _store.settings['thinkShow'] != false;
      final thinkSecs = (m['thinkSecs'] is num) ? (m['thinkSecs'] as num).toInt() : null;
      final thinking = isUser || !thinkShow
          ? ''
          : (isLive
              ? (thinkingRaw.trim().isNotEmpty ? '✳ 思考中…' : '')
              : (thinkSecs != null || thinkingRaw.trim().isNotEmpty ? '✳ 思考了${thinkSecs ?? 1}秒' : ''));
      rows.add(_MessageBubble(
        isUser: isUser,
        text: text,
        images: images,
        stickerData: stickerData,
        name: isUser ? _store.displayMe() : _store.displayHe(),
        avatarUrl: isUser ? _store.avatarMe() : _store.avatarHe(),
        thinking: thinking,
        thinkingBody: !isLive && thinkShow ? thinkingRaw.trim() : '',
        emptyLive: isLive && text.isEmpty && thinking.trim().isEmpty,
        bubbleSplit: _store.settings['bubbleSplit'] != false,
        voice: m,
        getAudioPath: _audioPathFor,
        stickers: _store.stickers,
        theme: theme,
        showHeader: showHeader,
        visibleBubbles: isUser ? null : _bubbleReveals[m]?.visible,
        debugInfo: m['_debug'] is Map ? Map<String, dynamic>.from(m['_debug'] as Map) : null,
        showRequestDebug: _store.settings['showRequestDebug'] != false,
        tokenInfo: !isUser && _store.settings['showTokenUsage'] != false && m['tokens'] is Map
            ? Map<String, dynamic>.from(m['tokens'] as Map)
            : null,
        webSources: !isUser && m['webSources'] is List
            ? (m['webSources'] as List).whereType<Map>().map((e) => Map<String, String>.from(e.map((k, v) => MapEntry(k.toString(), v.toString())))).toList()
            : const <Map<String, String>>[],
        reply: m['reply'] is Map ? Map<String, String>.from((m['reply'] as Map).map((k, v) => MapEntry(k.toString(), v.toString()))) : null,
        onLongPress: isLive ? null : () => _showActions(idx),
      ));
      rowKinds.add(roleKind);
    }
    if (_webStatus.isNotEmpty) {
      rows.add(Padding(
        padding: const EdgeInsets.fromLTRB(52, 4, 16, 4),
        child: Text(_webStatus, style: TextStyle(fontSize: 12, color: theme.soft)),
      ));
      rowKinds.add('note');
    }
    return ListView.separated(
            controller: _scroll,
            padding: theme.isPearl
                ? EdgeInsets.fromLTRB(16, MediaQuery.of(context).padding.top + 74, 16, MediaQuery.of(context).padding.bottom + 100)
                : theme.isVinyl
                    ? EdgeInsets.fromLTRB(16, MediaQuery.of(context).padding.top + 96, 16, MediaQuery.of(context).padding.bottom + 112)
                    : theme.isPaper
                        ? EdgeInsets.fromLTRB(16, MediaQuery.of(context).padding.top + 134, 16, MediaQuery.of(context).padding.bottom + 88)
                        : const EdgeInsets.fromLTRB(16, 14, 16, 14),
            itemCount: rows.length,
            separatorBuilder: (_, index) {
              final a = index < rowKinds.length ? rowKinds[index] : 'other';
              final b = index + 1 < rowKinds.length ? rowKinds[index + 1] : 'other';
              final bothMsg = (a == 'user' || a == 'assistant') && (b == 'user' || b == 'assistant');
              final gap = bothMsg ? (a == b ? 6.0 : 18.0) : 14.0;
              return SizedBox(height: gap);
            },
      itemBuilder: (_, i) => rows[i],
    );
  }

  /// 判断这条消息是否整条就是一张表情（用户发的或 AI 发的），返回表情图片 data。
  String? _stickerDataFor(Map<String, dynamic> m, String plain) {
    final saved = (m['_stk'] ?? '').toString();
    if (saved.isNotEmpty) return saved;
    final t = plain.trim();
    String? inner;
    if (t.startsWith('[用户发了表情:')) inner = t.substring('[用户发了表情:'.length);
    else if (t.startsWith('[用户发了表情：')) inner = t.substring('[用户发了表情：'.length);
    else if (t.startsWith('[表情:')) inner = t.substring('[表情:'.length);
    else if (t.startsWith('[表情：')) inner = t.substring('[表情：'.length);
    if (inner == null) return null;
    if (!inner.endsWith(']')) return null;
    inner = inner.substring(0, inner.length - 1).trim();
    var name = inner;
    var tag = '';
    final p1 = inner.indexOf('（');
    final p2 = inner.indexOf('(');
    final p = (p1 >= 0 && (p2 < 0 || p1 < p2)) ? p1 : p2;
    if (p > 0) {
      name = inner.substring(0, p).trim();
      var tail = inner.substring(p + 1).trim();
      if (tail.endsWith('）')) tail = tail.substring(0, tail.length - 1);
      if (tail.endsWith(')')) tail = tail.substring(0, tail.length - 1);
      tag = tail.trim();
    }
    for (final st in _store.stickers) {
      if ((st['name'] ?? '').toString().trim() == name) return (st['data'] ?? '').toString();
      if (tag.isNotEmpty && (st['tag'] ?? '').toString().trim() == tag) return (st['data'] ?? '').toString();
    }
    return null;
  }

  Widget _replyBar(AppTheme theme) {
    final r = _replyTarget;
    if (r == null) return const SizedBox.shrink();
    return Container(
      margin: const EdgeInsets.fromLTRB(10, 6, 10, 0),
      padding: const EdgeInsets.fromLTRB(10, 6, 4, 6),
      decoration: BoxDecoration(
        color: theme.accent.withValues(alpha: 0.10),
        borderRadius: BorderRadius.circular(10),
        border: Border(left: BorderSide(color: theme.accent, width: 2.5)),
      ),
      child: Row(children: [
        Expanded(child: Text('回复 ${r['name']}：${r['text']}', maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12, color: theme.soft))),
        GestureDetector(onTap: () => setState(() => _replyTarget = null), child: Padding(padding: const EdgeInsets.all(4), child: Icon(Icons.close_rounded, size: 16, color: theme.soft))),
      ]),
    );
  }
  void _showActions(int index) {
    final theme = AppTheme.of((_store.settings['theme'] ?? 'day').toString());
    if (index < 0 || index >= _store.history.length) return;
    final msg = _store.history[index];
    final text = ChatStore.plainContent(msg['content']);
    final canRegen = !_busy && index == _store.history.length - 1 && msg['role'] == 'assistant';
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: theme.paper2,
      builder: (ctx) => SafeArea(
        child: Wrap(
          children: [
            ListTile(
              leading: const Icon(Icons.reply_rounded, size: 20),
              title: const Text('回复这条消息'),
              onTap: () {
                final nm = msg['role'] == 'user' ? _store.displayMe() : _store.displayHe();
                var qt = text.trim();
                if (qt.isEmpty) qt = ChatStore.imagesOf(msg['content']).isNotEmpty ? '[图片]' : '[消息]';
                if (qt.length > 80) qt = '${qt.substring(0, 80)}…';
                setState(() => _replyTarget = <String, String>{'name': nm, 'text': qt});
                Navigator.pop(ctx);
                _focus.requestFocus();
              },
            ),
            ListTile(
              leading: const Icon(Icons.copy_rounded, size: 20),
              title: const Text('复制这条消息'),
              onTap: () async {
                await Clipboard.setData(ClipboardData(text: text));
                if (ctx.mounted) Navigator.pop(ctx);
                if (mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(content: Text('已复制'), duration: Duration(milliseconds: 900), behavior: SnackBarBehavior.floating),
                  );
                }
              },
            ),
            if (canRegen)
              ListTile(
                leading: const Icon(Icons.refresh_rounded, size: 20),
                title: const Text('重新生成'),
                onTap: () {
                  Navigator.pop(ctx);
                  _regenerate();
                },
              ),
            ListTile(
              leading: Icon(Icons.delete_outline_rounded, size: 20, color: theme.danger),
              title: Text('删除这条消息', style: TextStyle(color: theme.danger)),
              onTap: () async {
                Navigator.pop(ctx);
                if (index < _store.history.length) {
                  _dropBubbleReveal(_store.history[index]);
                  _store.history.removeAt(index);
                  await _store.saveHistory();
                  if (mounted) setState(() {});
                }
              },
            ),
          ],
        ),
      ),
    );
  }

  Widget _themedHeaderShell({required double height, required AppTheme theme, required Widget child}) {
    return Positioned(
      left: 0,
      right: 0,
      top: 0,
      child: SizedBox(
        height: height,
        child: Stack(
          children: [
            Positioned.fill(
              child: ClipRect(
                child: ColoredBox(
                  color: theme.bg,
                  child: ThemeBackdrop(theme: theme, animate: false),
                ),
              ),
            ),
            Positioned(
              left: 0,
              right: 0,
              bottom: 0,
              height: 16,
              child: IgnorePointer(
                child: DecoratedBox(
                  decoration: BoxDecoration(
                    gradient: LinearGradient(
                      begin: Alignment.topCenter,
                      end: Alignment.bottomCenter,
                      colors: [theme.bg, theme.bg.withValues(alpha: 0.0)],
                    ),
                  ),
                ),
              ),
            ),
            Positioned.fill(child: child),
          ],
        ),
      ),
    );
  }

  Widget _buildVinylTop(double topPad, AppTheme theme, String title) {
    final h = topPad + 84;
    return _themedHeaderShell(
      height: h,
      theme: theme,
      child: Padding(
        padding: EdgeInsets.fromLTRB(12, topPad + 4, 12, 8),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Row(
              children: [
                _VinylDisc(size: 46, theme: theme, center: _topAvatar(_store.avatarHe(), 24, theme)),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(fontSize: 19, fontFamily: 'Georgia', fontStyle: FontStyle.italic, color: theme.accent, letterSpacing: 1.2),
                  ),
                ),
                _topAction(Icons.phone_in_talk_outlined, '语音通话', _loading ? null : _openCall, theme),

                _topAction(Icons.search_rounded, '搜索聊天记录', _loading ? null : _openSearch, theme),

                _topAction(Icons.settings_outlined, '设置', _loading ? null : _openSettings, theme),

                _moreAction(theme),
              ],
            ),
            const SizedBox(height: 5),
            Container(height: 1, color: theme.accent.withValues(alpha: 0.75)),
            const SizedBox(height: 3),
            Container(height: 1, color: theme.accent.withValues(alpha: 0.42)),
          ],
        ),
      ),
    );
  }

  Widget _vinylActionIcon(Widget icon, {VoidCallback? onTap}) {
    return _pearlIcon(icon, onTap: onTap);
  }

  Widget _buildVinylInput() {
    final theme = AppTheme.of((_store.settings['theme'] ?? 'day').toString());
    final bottom = MediaQuery.of(context).padding.bottom;
    return Padding(
      padding: EdgeInsets.fromLTRB(12, 0, 12, bottom + 8),
      child: ValueListenableBuilder<TextEditingValue>(
        valueListenable: _input,
        builder: (_, value, __) {
          final hasInput = value.text.trim().isNotEmpty || _pendingImgs.isNotEmpty;
          final loading = !hasInput && _busy;
          final Widget micIcon = _asrBusy
              ? SizedBox(width: 17, height: 17, child: CircularProgressIndicator(strokeWidth: 2, color: theme.accent))
              : Icon(_rec ? Icons.stop_rounded : Icons.mic_none_rounded, size: 21, color: theme.accent);
          return Container(
            decoration: BoxDecoration(
              color: const Color(0xF21B1E26),
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: theme.accent.withValues(alpha: 0.55), width: 1),
              boxShadow: const [BoxShadow(color: Color(0x66000000), blurRadius: 18, offset: Offset(0, 6))],
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                _replyBar(theme),
                if (_pendingImgs.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.fromLTRB(12, 6, 12, 0),
                    child: SizedBox(
                      height: 52,
                      child: ListView.separated(
                        scrollDirection: Axis.horizontal,
                        itemCount: _pendingImgs.length,
                        separatorBuilder: (_, __) => const SizedBox(width: 6),
                        itemBuilder: (ctx, i) => GestureDetector(
                          onTap: () => setState(() => _pendingImgs.removeAt(i)),
                          child: ClipRRect(borderRadius: BorderRadius.circular(6), child: _ImgThumb(url: _pendingImgs[i], width: 52, height: 52)),
                        ),
                      ),
                    ),
                  ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(4, 2, 4, 4),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      if (_rec)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 12, right: 2),
                          child: Text('$_recSec"', style: TextStyle(fontSize: 11, color: theme.accent)),
                        ),
                      _vinylActionIcon(micIcon, onTap: _busy ? null : _recordToggle),
                      Expanded(
                        child: TextField(
                          controller: _input,
                          focusNode: _focus,
                          minLines: 1,
                          maxLines: 4,
                          textInputAction: TextInputAction.newline,
                          cursorColor: theme.accent,
                          style: TextStyle(fontSize: 15, height: 1.4, color: theme.ink),
                          decoration: InputDecoration(
                            hintText: '说点什么…',
                            hintStyle: TextStyle(color: theme.soft.withValues(alpha: 0.7), fontSize: 14),
                            border: InputBorder.none,
                            enabledBorder: InputBorder.none,
                            focusedBorder: InputBorder.none,
                            isDense: true,
                            filled: false,
                            contentPadding: const EdgeInsets.symmetric(horizontal: 4, vertical: 10),
                            suffixIcon: _expandInputButton(theme),
                            suffixIconConstraints: const BoxConstraints(minWidth: 34, minHeight: 34),
                          ),
                        ),
                      ),
                      _vinylActionIcon(Icon(Icons.emoji_emotions_outlined, size: 21, color: theme.accent), onTap: _busy ? null : _openStickers),
                      _vinylStylusButton(theme, hasInput, loading),
                    ],
                  ),
                ),
              ],
            ),
          );
        },
      ),
    );
  }

  Widget _vinylStylusButton(AppTheme theme, bool hasInput, bool loading) {
    final Widget inner = loading
        ? SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: theme.accent))
        : Icon(hasInput ? Icons.send_rounded : Icons.add_rounded, size: 19, color: theme.accent);
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: hasInput ? _send : (loading ? null : _pickImage),
      child: SizedBox(
        width: 54,
        height: 52,
        child: Stack(
          children: [
            Positioned(
              left: 2,
              bottom: 2,
              child: Container(
                width: 40,
                height: 40,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: const Color(0xFF2A2420),
                  border: Border.all(color: theme.accent.withValues(alpha: 0.9), width: 1.4),
                  boxShadow: const [BoxShadow(color: Color(0x55000000), blurRadius: 6, offset: Offset(0, 2))],
                ),
                child: Center(child: inner),
              ),
            ),
            Positioned.fill(
              child: IgnorePointer(
                child: CustomPaint(painter: _TonearmPainter(theme.accent)),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildPaperTop(double topPad, AppTheme theme, String title) {
    final h = topPad + 126;
    return _themedHeaderShell(
      height: h,
      theme: theme,
      child: Padding(
        padding: EdgeInsets.fromLTRB(12, topPad + 6, 12, 10),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.center,
              children: [
                Expanded(
                  child: Text(
                    '致 $title',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(fontSize: 23, fontFamily: 'Georgia', fontStyle: FontStyle.italic, color: theme.ink, letterSpacing: 2),
                  ),
                ),
                const SizedBox(width: 8),
                Transform.rotate(
                  angle: 3 * math.pi / 180,
                  child: CustomPaint(
                    painter: _StampPainter(bg: theme.bg, line: theme.accent),
                    child: SizedBox(
                      width: 48,
                      height: 56,
                      child: Column(
                        children: [
                          Expanded(child: Center(child: _topAvatar(_store.avatarHe(), 28, theme))),
                          Text('助手', style: TextStyle(fontSize: 5.5, color: theme.accent, letterSpacing: 0.8)),
                          const SizedBox(height: 2),
                        ],
                      ),
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 2),
            Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: [
                _topAction(Icons.phone_in_talk_outlined, '语音通话', _loading ? null : _openCall, theme),

                _topAction(Icons.search_rounded, '搜索聊天记录', _loading ? null : _openSearch, theme),

                _topAction(Icons.settings_outlined, '设置', _loading ? null : _openSettings, theme),

                _moreAction(theme),
              ],
            ),
            const SizedBox(height: 4),
            Container(height: 1, color: theme.ink.withValues(alpha: 0.35)),
          ],
        ),
      ),
    );
  }

  Widget _paperSealButton(AppTheme theme, bool hasInput, bool loading) {
    final Widget inner = loading
        ? SizedBox(width: 15, height: 15, child: CircularProgressIndicator(strokeWidth: 2, color: const Color(0xFFF7EBDD)))
        : Icon(hasInput ? Icons.send_rounded : Icons.add_rounded, size: 18, color: const Color(0xFFF7EBDD));
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: hasInput ? _send : (loading ? null : _pickImage),
      child: SizedBox(
        width: 44,
        height: 44,
        child: Center(
          child: Container(
            width: 36,
            height: 36,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              gradient: const RadialGradient(
                center: Alignment(-0.25, -0.3),
                colors: [Color(0xFFC05748), Color(0xFF98382D), Color(0xFF74261E)],
              ),
              border: Border.all(color: const Color(0xFF6E2019), width: 1),
              boxShadow: const [BoxShadow(color: Color(0x33983A2A), blurRadius: 4, offset: Offset(0, 2))],
            ),
            child: Container(
              width: 26,
              height: 26,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                border: Border.all(color: const Color(0x66F7EBDD), width: 0.8),
              ),
              child: inner,
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildPaperInput() {
    final theme = AppTheme.of((_store.settings['theme'] ?? 'day').toString());
    final bottom = MediaQuery.of(context).padding.bottom;
    return Padding(
      padding: EdgeInsets.fromLTRB(12, 0, 12, bottom + 6),
      child: ValueListenableBuilder<TextEditingValue>(
        valueListenable: _input,
        builder: (_, value, __) {
          final hasInput = value.text.trim().isNotEmpty || _pendingImgs.isNotEmpty;
          final loading = !hasInput && _busy;
          final Widget micIcon = _asrBusy
              ? SizedBox(width: 17, height: 17, child: CircularProgressIndicator(strokeWidth: 2, color: theme.accent))
              : Icon(_rec ? Icons.stop_rounded : Icons.mic_none_rounded, size: 21, color: theme.ink);
          return Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              _replyBar(theme),
              if (_pendingImgs.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(bottom: 6),
                  child: SizedBox(
                    height: 48,
                    child: ListView.separated(
                      scrollDirection: Axis.horizontal,
                      itemCount: _pendingImgs.length,
                      separatorBuilder: (_, __) => const SizedBox(width: 6),
                      itemBuilder: (ctx, i) => GestureDetector(
                        onTap: () => setState(() => _pendingImgs.removeAt(i)),
                        child: ClipRRect(borderRadius: BorderRadius.circular(4), child: _ImgThumb(url: _pendingImgs[i], width: 48, height: 48)),
                      ),
                    ),
                  ),
                ),
              Row(
                crossAxisAlignment: CrossAxisAlignment.center,
                children: [
                  _pearlIcon(micIcon, onTap: _busy ? null : _recordToggle),
                  Expanded(
                    child: Container(
                      decoration: BoxDecoration(
                        border: Border(bottom: BorderSide(color: theme.ink.withValues(alpha: 0.55), width: 1)),
                      ),
                      child: TextField(
                        controller: _input,
                        focusNode: _focus,
                        minLines: 1,
                        maxLines: 4,
                        textInputAction: TextInputAction.newline,
                        cursorColor: theme.accent,
                        style: TextStyle(fontSize: 15, height: 1.4, color: theme.ink),
                        decoration: InputDecoration(
                          hintText: '写点什么…',
                          hintStyle: TextStyle(color: theme.soft.withValues(alpha: 0.65), fontSize: 14),
                          border: InputBorder.none,
                          enabledBorder: InputBorder.none,
                          focusedBorder: InputBorder.none,
                          isDense: true,
                          filled: false,
                          contentPadding: const EdgeInsets.symmetric(horizontal: 4, vertical: 4),
                          suffixIcon: _expandInputButton(theme),
                          suffixIconConstraints: const BoxConstraints(minWidth: 34, minHeight: 34),
                        ),
                      ),
                    ),
                  ),
                  _pearlIcon(Icon(Icons.emoji_emotions_outlined, size: 21, color: theme.ink), onTap: _busy ? null : _openStickers),
                  _paperSealButton(theme, hasInput, loading),
                ],
              ),
            ],
          );
        },
      ),
    );
  }

  Widget _buildPearlTop(double topPad, AppTheme theme, String title) {
    return Positioned(
      left: 12,
      right: 12,
      top: topPad + 8,
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          PearlFloatingCapsule(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(8, 6, 14, 6),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  _topAvatar(_store.avatarHe(), 32, theme),
                  const SizedBox(width: 8),
                  Text(
                    title,
                    style: TextStyle(fontSize: 17, fontWeight: FontWeight.w500, color: theme.accent, letterSpacing: 0.5),
                  ),
                ],
              ),
            ),
          ),
          PearlFloatingCapsule(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 2),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  _topAction(Icons.phone_in_talk_outlined, '语音通话', _loading ? null : _openCall, theme),

                  _topAction(Icons.search_rounded, '搜索聊天记录', _loading ? null : _openSearch, theme),

                  _topAction(Icons.settings_outlined, '设置', _loading ? null : _openSettings, theme),

                  _moreAction(theme),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _pearlIcon(Widget icon, {VoidCallback? onTap}) {
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: onTap,
      child: SizedBox(
        width: 40,
        height: 40,
        child: Center(child: Opacity(opacity: onTap == null ? 0.4 : 1, child: icon)),
      ),
    );
  }

  Widget _buildPearlInput() {
    final theme = AppTheme.of((_store.settings['theme'] ?? 'day').toString());
    final bottom = MediaQuery.of(context).padding.bottom;
    return Padding(
      padding: EdgeInsets.fromLTRB(12, 0, 12, bottom + 8),
      child: ValueListenableBuilder<TextEditingValue>(
        valueListenable: _input,
        builder: (_, value, __) {
          final hasInput = value.text.trim().isNotEmpty || _pendingImgs.isNotEmpty;
          final multi = value.text.contains('\n') || value.text.length > 14;
          final radius = BorderRadius.circular(multi ? 26 : 999);
          final loading = !hasInput && _busy;
          final Widget thirdIcon;
          if (hasInput) {
            thirdIcon = Icon(Icons.send_rounded, size: 20, color: theme.accent);
          } else if (loading) {
            thirdIcon = SizedBox(width: 17, height: 17, child: CircularProgressIndicator(strokeWidth: 2, color: theme.accent));
          } else {
            thirdIcon = Icon(Icons.add_rounded, size: 23, color: theme.accent);
          }
          final Widget micIcon = _asrBusy
              ? SizedBox(width: 17, height: 17, child: CircularProgressIndicator(strokeWidth: 2, color: theme.accent))
              : Icon(_rec ? Icons.stop_rounded : Icons.mic_none_rounded, size: 22, color: theme.accent);
          return PearlFloatingCapsule(
            borderRadius: radius,
            child: Padding(
              padding: const EdgeInsets.all(4),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  _replyBar(theme),
                if (_pendingImgs.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(6, 4, 6, 6),
                      child: SizedBox(
                        height: 52,
                        child: ListView.separated(
                          scrollDirection: Axis.horizontal,
                          itemCount: _pendingImgs.length,
                          separatorBuilder: (_, __) => const SizedBox(width: 6),
                          itemBuilder: (context, i) => Stack(
                            children: [
                              ClipRRect(
                                borderRadius: BorderRadius.circular(8),
                                child: _ImgThumb(url: _pendingImgs[i], width: 52, height: 52),
                              ),
                              Positioned(
                                right: 0,
                                top: 0,
                                child: GestureDetector(
                                  onTap: () => setState(() => _pendingImgs.removeAt(i)),
                                  child: Container(
                                    width: 18,
                                    height: 18,
                                    alignment: Alignment.center,
                                    decoration: const BoxDecoration(
                                      color: Color(0x9E000000),
                                      borderRadius: BorderRadius.only(bottomLeft: Radius.circular(8)),
                                    ),
                                    child: const Text('×', style: TextStyle(fontSize: 12, color: Colors.white, height: 1)),
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      if (_rec)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 12, right: 2),
                          child: Text('$_recSec"', style: TextStyle(fontSize: 11, color: theme.accent)),
                        ),
                      _pearlIcon(micIcon, onTap: _busy ? null : _recordToggle),
                      Expanded(
                        child: TextField(
                          controller: _input,
                          focusNode: _focus,
                          minLines: 1,
                          maxLines: 4,
                          textInputAction: TextInputAction.newline,
                          cursorColor: const Color(0xFF8C8782),
                          style: TextStyle(fontSize: 15, height: 1.4, color: theme.ink),
                          decoration: InputDecoration(
                            hintText: '说点什么…',
                            hintStyle: TextStyle(color: theme.soft.withValues(alpha: 0.6), fontSize: 14),
                            border: InputBorder.none,
                            enabledBorder: InputBorder.none,
                            focusedBorder: InputBorder.none,
                          isDense: true,
                          filled: false,
                          contentPadding: const EdgeInsets.symmetric(horizontal: 4, vertical: 4),
                          suffixIcon: _expandInputButton(theme),
                          suffixIconConstraints: const BoxConstraints(minWidth: 34, minHeight: 34),
                        ),
                        ),
                      ),
                      _pearlIcon(Icon(Icons.emoji_emotions_outlined, size: 22, color: theme.accent), onTap: _busy ? null : _openStickers),
                      _pearlIcon(thirdIcon, onTap: hasInput ? _send : (loading ? null : _pickImage)),
                    ],
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }

  Widget _buildInput() {
    final theme = AppTheme.of((_store.settings['theme'] ?? 'day').toString());
    final isDay = theme.isDefault;
    final isPink = theme.isPink;
    final isWard = theme.isWard;
    final barBg = theme.isPearl ? Colors.transparent : (theme.isNight ? theme.paper : theme.bg);
    final body = Container(
      decoration: BoxDecoration(
        color: barBg,
        border: theme.isPearl
            ? null
            : Border(
                top: BorderSide(color: theme.line, width: 1),
              ),
      ),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(10, 8, 10, 12),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (theme.isBlue && _busy) _BlueTypingLine(theme: theme),
              // 图片预览条
              _replyBar(theme),
              if (_pendingImgs.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: SizedBox(
                    height: 64,
                    child: ListView.separated(
                      scrollDirection: Axis.horizontal,
                      itemCount: _pendingImgs.length,
                      separatorBuilder: (_, __) => const SizedBox(width: 8),
                      itemBuilder: (context, i) => Stack(
                        children: [
                          ClipRRect(
                            borderRadius: BorderRadius.circular(8),
                            child: _ImgThumb(url: _pendingImgs[i], width: 64, height: 64),
                          ),
                          Positioned(
                            right: 0,
                            top: 0,
                            child: GestureDetector(
                              onTap: () => setState(() => _pendingImgs.removeAt(i)),
                              child: Container(
                                width: 18,
                                height: 18,
                                alignment: Alignment.center,
                                decoration: const BoxDecoration(
                                  color: Color(0x9E000000),
                                  borderRadius: BorderRadius.only(bottomLeft: Radius.circular(8)),
                                ),
                                child: const Text('×', style: TextStyle(fontSize: 12, color: Colors.white, height: 1)),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              Row(
                crossAxisAlignment: CrossAxisAlignment.center,
                children: [
                  _circleBtn(
                    icon: _asrBusy
                        ? const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2))
                        : Icon(_rec ? Icons.stop_rounded : Icons.mic_none_rounded, size: 20),
                    onTap: _busy ? null : _recordToggle,
                    filled: _rec,
                    tip: _rec ? '停止录音' : '语音',
                    theme: theme,
                    size: 40,
                  ),
                  const SizedBox(width: 8),
                  if (_rec) ...[
                    Text('$_recSec"', style: TextStyle(fontSize: 11, color: theme.accent)),
                    const SizedBox(width: 8),
                  ],
                  Expanded(
                    child: isWard
                        ? _WardInputShell(
                            controller: _input,
                            theme: theme,
                            child: _buildInputField(theme, isDay, isPink, isWard),
                          )
                        : _buildInputField(theme, isDay, isPink, isWard),
                  ),
                  const SizedBox(width: 8),
                  _circleBtn(icon: const Icon(Icons.emoji_emotions_outlined, size: 20), onTap: _busy ? null : _openStickers, tip: '表情', theme: theme, size: 40),
                  const SizedBox(width: 8),
                  ValueListenableBuilder<TextEditingValue>(
                    valueListenable: _input,
                    builder: (_, value, __) {
                      final hasInput = value.text.trim().isNotEmpty || _pendingImgs.isNotEmpty;
                      final loading = !hasInput && _busy;
                      final Widget icon;
                      if (hasInput) {
                        icon = const Icon(Icons.send_rounded, size: 19);
                      } else if (loading) {
                        icon = SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: theme.accent));
                      } else {
                        icon = const Icon(Icons.add_rounded, size: 22);
                      }
                      return _circleBtn(
                        icon: icon,
                        onTap: hasInput ? _send : (loading ? null : _pickImage),
                        filled: hasInput || loading,
                        tip: hasInput ? '发送' : (loading ? '回复中' : '图片'),
                        theme: theme,
                        size: 40,
                      );
                    },
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
    return theme.isPearl ? PearlGlass(theme: theme, child: body) : body;
  }

  Widget _expandInputButton(AppTheme theme) {
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: () => _openFullscreenInput(theme),
      child: SizedBox(
        width: 34,
        height: 34,
        child: Center(child: Icon(Icons.open_in_full, size: 17, color: theme.accent.withValues(alpha: 0.85))),
      ),
    );
  }

  Future<void> _openFullscreenInput(AppTheme theme) async {
    _focus.unfocus();
    await Navigator.of(context).push(PageRouteBuilder<void>(
      opaque: true,
      pageBuilder: (_, __, ___) => _FullscreenInputPage(
        controller: _input,
        theme: theme,
        hintText: '说点什么…',
        onSend: _send,
      ),
      transitionsBuilder: (_, anim, __, child) => FadeTransition(opacity: anim, child: child),
      transitionDuration: const Duration(milliseconds: 160),
    ));
  }

  Widget _buildInputField(AppTheme theme, bool isDay, bool isPink, bool isWard) {
    final noBorder = isDay || isPink || isWard || theme.isPearl;
    return TextField(
      controller: _input,
      focusNode: _focus,
      minLines: 1,
      maxLines: 4,
      textInputAction: TextInputAction.newline,
      cursorColor: theme.accent,
      style: TextStyle(fontSize: 15, height: 1.5, color: theme.ink),
      decoration: InputDecoration(
        hintText: '说点什么…',
        hintStyle: TextStyle(color: theme.soft.withValues(alpha: 0.6), fontSize: 14),
        filled: isDay || isPink || theme.isPearl,
        fillColor: theme.isPearl ? const Color(0x80FFFFFF) : theme.paper2,
        contentPadding: const EdgeInsets.symmetric(vertical: 10, horizontal: 14),
        border: theme.isPearl
            ? OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: Color(0xFFDEDCD8), width: 1))
            : noBorder
            ? OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none)
            : OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide(color: theme.line)),
        enabledBorder: theme.isPearl
            ? OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: Color(0xFFDEDCD8), width: 1))
            : noBorder
            ? OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none)
            : OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide(color: theme.line)),
        focusedBorder: theme.isPearl
            ? OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: Color(0xFF8C8782), width: 1.5))
            : noBorder
            ? OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none)
            : OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide(color: theme.accent)),
        suffixIcon: _expandInputButton(theme),
        suffixIconConstraints: const BoxConstraints(minWidth: 34, minHeight: 34),
      ),
    );
  }

  Widget _circleBtn({required Widget icon, VoidCallback? onTap, bool filled = false, String? tip, AppTheme theme = AppTheme.kDefault, double size = 38}) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        width: size,
        height: size,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          color: filled ? (onTap == null ? theme.soft.withOpacity(0.4) : theme.accent) : (theme.isWard ? theme.paper : (theme.isDefault || theme.isPink ? theme.paper2 : Colors.transparent)),
          border: theme.isDefault ? null : Border.all(color: theme.accent.withOpacity(theme.isWard ? 0.9 : 0.7), width: theme.isWard ? 1.5 : 1.2),
        ),
        child: IconTheme(data: IconThemeData(color: filled ? (theme.isTicket ? theme.userTextColor : Colors.white) : theme.accent), child: icon),
      ),
    );
  }
}

String _stripStickerLines(String raw) {
  final kept = <String>[];
  for (final line in raw.split('\n')) {
    if (RegExp(r'^\s*\[(?:表情|用户发了表情)[:：]').hasMatch(line)) continue;
    kept.add(line);
  }
  return kept.join('\n').replaceAll(RegExp(r'\n{3,}'), '\n\n').trim();
}

int _visibleLen(String s) => s.replaceAll(RegExp(r'\[(?:表情|用户发了表情)[:：][^\]]*\]'), '').length;

const String _stkSegPat = r'\[(?:表情|用户发了表情)[:：][^\]]*\]';

List<String> splitBubbles(String raw) {
  final src = raw.replaceAll('\r', '').trim();
  if (src.isEmpty) return <String>[];
  final blocks = <String>[];
  const mark = '@@LUNELAY_BLOCK_';
  String stash(String mm) {
    blocks.add(mm.trim());
    return '$mark${blocks.length - 1}@@';
  }
  var work = src.replaceAllMapped(RegExp(r'```[\s\S]*?```'), (m) => '\n${stash(m.group(0) ?? '')}\n');
  final open = work.indexOf('```');
  if (open >= 0) {
    final tail = work.substring(open);
    work = '${work.substring(0, open)}\n${stash(tail)}\n';
  }
  bool isBlock(String x) {
    final t = x.trim();
    return t.startsWith(mark) && t.endsWith('@@') && RegExp(r'^@@LUNELAY_BLOCK_\d+@@$').hasMatch(t);
  }
  String restore(String x) {
    return x.replaceAllMapped(RegExp(r'@@LUNELAY_BLOCK_(\d+)@@'), (m) {
      final i = int.tryParse(m.group(1) ?? '') ?? -1;
      return i >= 0 && i < blocks.length ? blocks[i] : m.group(0)!;
    });
  }
  final out = <String>[];
  final sentenceRe = RegExp(r'\[(?:表情|用户发了表情)[:：][^\]]*\]|[^。！？!?…~～；;]+[。！？!?…~～；;]*');
  for (final block0 in work.split(RegExp(r'\n+'))) {
    final block = block0.trim();
    if (block.isEmpty) continue;
    if (isBlock(block)) {
      out.add(block);
      continue;
    }
    final ms = sentenceRe.allMatches(block).toList();
    if (ms.isEmpty) {
      out.add(block);
    } else {
      for (final m in ms) {
        final seg = (m.group(0) ?? '').trim();
        if (seg.isNotEmpty) out.add(seg);
      }
    }
  }
  final res = <String>[];
  for (final seg in out) {
    if (isBlock(seg)) {
      res.add(seg);
      continue;
    }
    final isStk = RegExp('^$_stkSegPat\$').hasMatch(seg);
    final bare = seg.replaceAll(RegExp(_stkSegPat), '').replaceAll(RegExp(r'[\s，,。！？!?…~～；;、]'), '');
    if (!isStk && res.isNotEmpty && bare.length <= 2 && !isBlock(res.last) && !RegExp(r'^\[(?:表情|用户发了表情)[:：]').hasMatch(res.last)) {
      res[res.length - 1] = res.last + seg;
    } else {
      res.add(seg);
    }
  }
  return res.map(restore).map((x) => x.trim()).where((x) => x.isNotEmpty).toList();
}

class _WebSourcesTile extends StatefulWidget {
  final List<Map<String, String>> sources;
  final AppTheme theme;
  const _WebSourcesTile({required this.sources, required this.theme});
  @override
  State<_WebSourcesTile> createState() => _WebSourcesTileState();
}

class _WebSourcesTileState extends State<_WebSourcesTile> {
  bool _open = false;
  @override
  Widget build(BuildContext context) {
    final t = widget.theme;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        GestureDetector(
          onTap: () => setState(() => _open = !_open),
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            Icon(_open ? Icons.expand_less : Icons.expand_more, size: 16, color: t.soft),
            const SizedBox(width: 3),
            Text('来源 ${widget.sources.length}', style: TextStyle(fontSize: 12, color: t.soft)),
          ]),
        ),
        if (_open)
          Padding(
            padding: const EdgeInsets.only(top: 4, left: 6),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: widget.sources.map((s) {
                final title = (s['title'] ?? '').toString();
                final url = (s['url'] ?? '').toString();
                return Padding(
                  padding: const EdgeInsets.only(bottom: 4),
                  child: GestureDetector(
                    onTap: () {
                      if (url.startsWith('http://') || url.startsWith('https://')) {
                        Navigator.of(context).push(MaterialPageRoute(builder: (_) => LinkPage(url: url)));
                      }
                    },
                    child: Text('· ${title.isEmpty ? url : title}', maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12, color: t.accent, decoration: TextDecoration.underline, decorationColor: t.accent)),
                  ),
                );
              }).toList(),
            ),
          ),
      ],
    );
  }
}

class _MessageBubble extends StatelessWidget {
  final bool isUser;
  final String text;
  final List<String> images;
  final String? stickerData;
  final String name;
  final String avatarUrl;
  final String thinking;
  final String thinkingBody;
  final bool emptyLive;
  final bool bubbleSplit;
  final Map<String, dynamic>? voice;
  final Future<String> Function(String text)? getAudioPath;
  final List<Map<String, dynamic>> stickers;
  final AppTheme theme;
  final VoidCallback? onLongPress;
  final bool showHeader;
  final int? visibleBubbles;
  final Map<String, dynamic>? debugInfo;
  final Map<String, dynamic>? tokenInfo;
  final bool showRequestDebug;
  final List<Map<String, String>> webSources;
  final Map<String, String>? reply;

  const _MessageBubble({
    required this.isUser,
    required this.text,
    this.images = const <String>[],
    this.stickerData,
    required this.name,
    this.avatarUrl = '',
    required this.thinking,
    this.thinkingBody = '',
    required this.emptyLive,
    required this.bubbleSplit,
    this.voice,
    this.getAudioPath,
    this.stickers = const <Map<String, dynamic>>[],
    this.theme = AppTheme.kDefault,
    this.onLongPress,
    this.showHeader = true,
    this.visibleBubbles,
    this.debugInfo,
    this.tokenInfo,
    this.showRequestDebug = true,
    this.webSources = const <Map<String, String>>[],
    this.reply,
  });

  String? _stickerFor(String seg) {
    final t = seg.trim();
    String? inner;
    if (t.startsWith('[表情:')) inner = t.substring('[表情:'.length);
    else if (t.startsWith('[表情：')) inner = t.substring('[表情：'.length);
    else if (t.startsWith('[用户发了表情:')) inner = t.substring('[用户发了表情:'.length);
    else if (t.startsWith('[用户发了表情：')) inner = t.substring('[用户发了表情：'.length);
    else if (t.startsWith('[用户发了表情:')) inner = t.substring('[用户发了表情:'.length);
    else if (t.startsWith('[用户发了表情：')) inner = t.substring('[用户发了表情：'.length);
    else return null;
    if (!inner.contains(']')) return null;
    var body = inner;
    while (body.endsWith(']')) {
      body = body.substring(0, body.length - 1).trim();
    }
    if (body.isEmpty) return null;
    var nm = body;
    final p1 = body.indexOf('（');
    final p2 = body.indexOf('(');
    final p3 = body.indexOf('[');
    int cut = -1;
    for (final p in [p1, p2, p3]) {
      if (p > 0 && (cut < 0 || p < cut)) cut = p;
    }
    if (cut > 0) nm = body.substring(0, cut).trim();
    // 名字里若还带着 [ 说明/颜文字，按第一个空白+[ 再截一次
    final sp = nm.indexOf(' [');
    if (sp > 0) nm = nm.substring(0, sp).trim();
    for (final st in stickers) {
      final n = (st['name'] ?? '').toString().trim();
      if (n.isEmpty) continue;
      if (n == nm || n == body) return (st['data'] ?? '').toString();
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final v = voice;
    if (v != null && (v['v'] == 1 || v['v'] == 2)) {
      return OldMessageRow(
        isUser: isUser,
        name: name,
        avatarUrl: avatarUrl,
        onLongPress: onLongPress,
        theme: theme,
        showHeader: showHeader,
        children: [
          _VoiceBubble(
            m: v,
            isUser: isUser,
            theme: theme,
            getAudioPath: getAudioPath ?? (t) async => '',
          ),
        ],
      );
    }
    if (stickerData != null && stickerData!.isNotEmpty) {
      return OldMessageRow(
        isUser: isUser,
        name: name,
        avatarUrl: avatarUrl,
        onLongPress: onLongPress,
        theme: theme,
        showHeader: showHeader,
        children: [
          ClipRRect(
            borderRadius: BorderRadius.circular(8),
            child: SizedBox(width: 130, height: 130, child: stickerImage(stickerData!)),
          ),
        ],
      );
    }
    final segments = (!isUser && bubbleSplit && !emptyLive && text.trim().isNotEmpty)
        ? splitBubbles(text)
        : <String>[text];
    final shown = segments.isEmpty ? <String>[text] : segments;
    final bubbles = <Widget>[];
    for (var i = 0; i < shown.length; i++) {
      final seg = shown[i];
      final isStk = _stickerFor(seg);
      if (isStk != null) {
        bubbles.add(Padding(
          padding: EdgeInsets.only(bottom: i < shown.length - 1 ? 6 : 0),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(8),
            child: SizedBox(width: 130, height: 130, child: stickerImage(isStk)),
          ),
        ));
        continue;
      }
      final content = _MessageContent(text: seg, isUser: isUser, theme: theme, stickers: stickers);
      bubbles.add(Padding(
        padding: EdgeInsets.only(bottom: i < shown.length - 1 ? 6 : 0),
        child: Column(
          crossAxisAlignment: isUser ? CrossAxisAlignment.end : CrossAxisAlignment.start,
          children: [
            if (content.hasBubble)
              OldBubble(
                isUser: isUser,
                theme: theme,
                showTape: i == 0,
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (i == 0 && reply != null && reply!.isNotEmpty)
                      Container(
                        margin: const EdgeInsets.only(bottom: 6),
                        padding: const EdgeInsets.fromLTRB(8, 4, 8, 4),
                        decoration: BoxDecoration(
                          color: theme.accent.withValues(alpha: 0.10),
                          borderRadius: BorderRadius.circular(7),
                          border: Border(left: BorderSide(color: theme.accent, width: 2)),
                        ),
                        child: Text('回复 ${reply!['name'] ?? ''}：${reply!['text'] ?? ''}', maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 11.5, color: theme.soft)),
                      ),
                    if (i == 0 && images.isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 6),
                        child: Wrap(
                          spacing: 6,
                          runSpacing: 6,
                          children: images.map((u) => ClipRRect(borderRadius: BorderRadius.circular(8), child: _ImgThumb(url: u, width: 150, height: 150))).toList(),
                        ),
                      ),
                    if (emptyLive && i == 0)
                      const SizedBox(
                        width: 28,
                        height: 14,
                        child: Align(alignment: Alignment.centerLeft, child: SizedBox(width: 12, height: 12, child: CircularProgressIndicator(strokeWidth: 1.6))),
                      )
                    else
                      content,
                  ],
                ),
              )
            else
              content,
            if (i == 0 && images.isNotEmpty && !content.hasBubble)
              Padding(
                padding: const EdgeInsets.only(bottom: 6),
                child: Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: images.map((u) => ClipRRect(borderRadius: BorderRadius.circular(8), child: _ImgThumb(url: u, width: 150, height: 150))).toList(),
                ),
              ),
          ],
        ),
      ));
    }
    final limit = (!isUser && visibleBubbles != null)
        ? visibleBubbles!.clamp(0, bubbles.length).toInt()
        : bubbles.length;
    final shownBubbles = limit == bubbles.length ? bubbles : bubbles.take(limit).toList();
    return Padding(
      padding: EdgeInsets.zero,
      child: OldMessageRow(
        isUser: isUser,
        name: name,
        avatarUrl: avatarUrl,
        onLongPress: onLongPress,
        theme: theme,
        showHeader: showHeader,
        children: <Widget>[
          if (!isUser && thinking.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(bottom: 4),
              child: ThinkingPill(
                label: thinking,
                body: thinkingBody,
                theme: theme,
              ),
            ),
          ...shownBubbles,
          if (!isUser && webSources.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: _WebSourcesTile(sources: webSources, theme: theme),
            ),
          if (!isUser && (debugInfo != null || tokenInfo != null))
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Wrap(
                spacing: 6,
                runSpacing: 6,
                children: [
                  if (tokenInfo != null) TokenUsageBadge(info: tokenInfo!, theme: theme),
                  if (debugInfo != null && showRequestDebug) ModelRequestTile(info: debugInfo!, theme: theme),
                ],
              ),
            ),
        ],
      ),
    );
  }
}

class _BubbleReveal {
  int visible = 1;
  Timer? timer;
}

class _MessageContent extends StatelessWidget {
  final String text;
  final bool isUser;
  final AppTheme theme;
  final List<Map<String, dynamic>> stickers;
  const _MessageContent({required this.text, this.isUser = false, this.theme = AppTheme.kDefault, this.stickers = const <Map<String, dynamic>>[]});

  /// 这一块里有没有「真气泡」内容（纯 HTML/代码卡片不算）
  bool get hasBubble {
    return text.trim().isNotEmpty;
  }

  /// 从文本里找出表情名 → 图片 data（交给统一匹配器做相似度和轮换兜底）
  String? _stickerByName(String rawName) => ChatStore.stickerDataOf(rawName, stickers);

  /// 把一段文本拆成「文字 / 表情图片」混合的 Widget 列表
  List<Widget> _withInlineStickers(String seg) {
    final re = RegExp(r'\[(?:表情|用户发了表情)[:：]\s*([^\]）)\[（(]+?)(?=\s*(?:[（(\[\]|]))');
    final out = <Widget>[];
    var last = 0;
    var hasSticker = false;
    for (final m in re.allMatches(seg)) {
      final data = _stickerByName((m.group(1) ?? '').trim());
      if (data == null || data.isEmpty) continue;
      hasSticker = true;
      if (m.start > last) {
        final t = seg.substring(last, m.start).trim();
        if (t.isNotEmpty) {
          out.add(_MarkdownPlain(text: t, isUser: isUser, theme: theme, fs: _fsBaseOf(ChatPage.settings)));
        }
      }
      out.add(Padding(
        padding: const EdgeInsets.symmetric(vertical: 3),
        child: ClipRRect(
          borderRadius: BorderRadius.circular(8),
          child: Image.memory(_b64(data), width: 130, height: 130, fit: BoxFit.contain, gaplessPlayback: true),
        ),
      ));
      last = m.end;
      // 如果表情标记里嵌了说明尾巴（[表情:猫猫 [描述] ]），把整段标记吃掉，别把尾巴字再渲染出来
      final tail = RegExp(r'^\s*(?:\[[^\]]*\]|（[^）]*）|\([^)]*\))*\s*\]').firstMatch(seg.substring(m.end));
      if (tail != null) last = m.end + tail.end;
    }
    if (!hasSticker) return <Widget>[_MarkdownPlain(text: seg, isUser: isUser, theme: theme, fs: _fsBaseOf(ChatPage.settings))];
    if (last < seg.length) {
      final t = seg.substring(last).trim();
      if (t.isNotEmpty) out.add(_MarkdownPlain(text: t, isUser: isUser, theme: theme, fs: _fsBaseOf(ChatPage.settings)));
    }
    return out;
  }

  static Uint8List _b64(String data) {
    var d = data;
    final i = d.indexOf(',');
    if (d.startsWith('data:') && i >= 0) d = d.substring(i + 1);
    return base64Decode(d);
  }

  @override
  Widget build(BuildContext context) {
    final parts = _parseBlocks(text);
    final widgets = <Widget>[];
    for (final p in parts) {
      if (p.type == _BlockType.text) {
        widgets.addAll(_withInlineStickers(p.body));
      } else if (p.type == _BlockType.code) {
        widgets.add(_CodeBlock(code: p.body, lang: p.lang, isUser: isUser, theme: theme));
      } else {
        widgets.add(HtmlCard(
          code: p.body,
          fileName: 'page_${p.body.codeUnits.length % 99991}.html',
          onTap: () => _openHtml(context, p.body, 'page.html', theme: theme),
        ));
      }
    }
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: widgets);
  }

  static void _openHtml(BuildContext context, String html, String title, {AppTheme? theme}) {
    final t = theme ?? AppTheme.kDefault;
    Navigator.of(context).push(MaterialPageRoute<void>(
      builder: (_) => Scaffold(
        backgroundColor: t.bg,
        appBar: AppBar(
          title: Text(title, style: TextStyle(fontSize: 15, color: t.ink)),
          backgroundColor: t.bg,
          foregroundColor: t.ink,
          elevation: 0,
        ),
        body: HtmlPreview(html: html),
      ),
    ));
  }
}

enum _BlockType { text, code, html }

class _Block {
  final _BlockType type;
  final String body;
  final String lang;
  const _Block(this.type, this.body, {this.lang = ''});
}

List<_Block> _parseBlocks(String src) {
  final out = <_Block>[];
  final re = RegExp(r'```([^\n`]*)\n?([\s\S]*?)```');
  var last = 0;
  for (final m in re.allMatches(src)) {
    if (m.start > last) {
      final t = src.substring(last, m.start).trim();
      if (t.isNotEmpty) out.add(_Block(_BlockType.text, t));
    }
    final lang = (m.group(1) ?? '').trim().toLowerCase();
    final body = (m.group(2) ?? '').trimRight();
    if (body.isNotEmpty) {
      final isHtml = lang == 'html' || lang == 'htm' || body.trimLeft().toLowerCase().startsWith('<!doctype html') || body.trimLeft().toLowerCase().startsWith('<html');
      out.add(_Block(isHtml ? _BlockType.html : _BlockType.code, body, lang: lang));
    }
    last = m.end;
  }
  if (last < src.length) {
    final rest = src.substring(last);
    final open = rest.indexOf('```');
    if (open >= 0) {
      final before = rest.substring(0, open).trim();
      if (before.isNotEmpty) out.add(_Block(_BlockType.text, before));
      final after = rest.substring(open + 3);
      final nl = after.indexOf('\n');
      final lang = (nl >= 0 ? after.substring(0, nl) : after).trim().toLowerCase();
      final body = (nl >= 0 ? after.substring(nl + 1) : '').trimRight();
      if (body.isNotEmpty) {
        final low = body.trimLeft().toLowerCase();
        final isHtml = lang == 'html' || lang == 'htm' || low.startsWith('<!doctype html') || low.startsWith('<html');
        out.add(_Block(isHtml ? _BlockType.html : _BlockType.code, body, lang: lang));
      }
    } else {
      final t = rest.trim();
      if (t.isNotEmpty) out.add(_Block(_BlockType.text, t));
    }
  }
  if (out.isEmpty) out.add(_Block(_BlockType.text, src));
  return out;
}

class _CodeBlock extends StatelessWidget {
  final String code;
  final String lang;
  final bool isUser;
  final AppTheme theme;
  const _CodeBlock({required this.code, this.lang = '', this.isUser = false, this.theme = AppTheme.kDefault});

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.symmetric(vertical: 4),
      padding: const EdgeInsets.all(10),
      width: double.infinity,
      decoration: BoxDecoration(
        color: theme.dark ? theme.paper2 : theme.ink.withValues(alpha: 0.9),
        borderRadius: BorderRadius.circular(10),
      ),
      child: SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: Text(
          code,
          style: TextStyle(fontFamily: 'monospace', fontSize: 12.5, height: 1.6, color: theme.dark ? theme.ink : theme.paper2),
        ),
      ),
    );
  }
}

class _MarkdownPlain extends StatelessWidget {
  final String text;
  final bool isUser;
  final AppTheme theme;
  final double fs;
  const _MarkdownPlain({required this.text, this.isUser = false, this.theme = AppTheme.kDefault, this.fs = 15});

  static List<InlineSpan> _inline(String line, TextStyle base, {AppTheme theme = AppTheme.kDefault}) {
    final spans = <InlineSpan>[];
    final re = RegExp(r'\*\*(.+?)\*\*|`([^`]+)`');
    var last = 0;
    for (final m in re.allMatches(line)) {
      if (m.start > last) spans.add(TextSpan(text: line.substring(last, m.start), style: base));
      if (m.group(1) != null) {
        spans.add(TextSpan(text: m.group(1), style: base.copyWith(fontWeight: FontWeight.w700)));
      } else {
        spans.add(TextSpan(
          text: m.group(2),
          style: base.copyWith(fontFamily: 'monospace', fontSize: 13.5, backgroundColor: theme.ink.withValues(alpha: 0.08)),
        ));
      }
      last = m.end;
    }
    if (last < line.length) spans.add(TextSpan(text: line.substring(last), style: base));
    return spans;
  }

  @override
  Widget build(BuildContext context) {
    final base = TextStyle(fontSize: fs, height: 1.45, color: isUser ? theme.userTextColor : theme.aiTextColor);
    final lines = text.split('\n');
    final widgets = <Widget>[];
    for (var i = 0; i < lines.length; i++) {
      final line = lines[i];
      if (line.trim().isEmpty) {
        widgets.add(const SizedBox(height: 6));
        continue;
      }
      if (line.startsWith('# ')) {
        widgets.add(Text(line.substring(2), style: base.copyWith(fontSize: 18, fontWeight: FontWeight.w700, height: 1.5)));
      } else if (line.startsWith('## ')) {
        widgets.add(Text(line.substring(3), style: base.copyWith(fontSize: 16.5, fontWeight: FontWeight.w700, height: 1.5)));
      } else if (line.startsWith('> ')) {
        widgets.add(Container(
          padding: const EdgeInsets.only(left: 8),
          decoration: BoxDecoration(border: Border(left: BorderSide(color: isUser ? theme.userTextColor.withValues(alpha: 0.7) : theme.accent.withValues(alpha: 0.6), width: 2))),
          child: Text.rich(TextSpan(children: _inline(line.substring(2), base.copyWith(color: isUser ? theme.userTextColor.withValues(alpha: 0.7) : theme.soft), theme: theme)), textScaler: TextScaler.noScaling),
        ));
      } else {
        widgets.add(Text.rich(TextSpan(children: _inline(line, base, theme: theme)), textScaler: TextScaler.noScaling));
      }
      if (i != lines.length - 1 && line.trim().isNotEmpty) widgets.add(const SizedBox(height: 2));
    }
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: widgets);
  }
}

class _ImgThumb extends StatelessWidget {
  final String url;
  final double width;
  final double height;
  final AppTheme theme;
  const _ImgThumb({required this.url, required this.width, required this.height, this.theme = AppTheme.kDefault});

  @override
  Widget build(BuildContext context) {
    Widget? child;
    if (url.startsWith('data:')) {
      try {
        final idx = url.indexOf(',');
        final bytes = base64Decode(idx >= 0 ? url.substring(idx + 1) : url);
        child = Image.memory(bytes, width: width, height: height, fit: BoxFit.cover, gaplessPlayback: true);
      } catch (_) {
        child = null;
      }
    } else if (url.startsWith('http')) {
      child = Image.network(url, width: width, height: height, fit: BoxFit.cover);
    }
    if (child == null) {
      return Container(
        width: width,
        height: height,
        color: theme.paper2,
        alignment: Alignment.center,
        child: Icon(Icons.broken_image_outlined, color: theme.soft),
      );
    }
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: () => _openImageViewer(context, url),
      child: Hero(tag: 'img_${url.hashCode}_${width.toInt()}', child: child),
    );
  }
}

void _openImageViewer(BuildContext context, String url) {
  Navigator.of(context).push(PageRouteBuilder<void>(
    opaque: false,
    barrierColor: Colors.transparent,
    pageBuilder: (_, __, ___) => _ImageViewerPage(url: url),
    transitionsBuilder: (_, anim, __, child) => FadeTransition(opacity: anim, child: child),
    transitionDuration: const Duration(milliseconds: 180),
  ));
}

class _ImageViewerPage extends StatefulWidget {
  final String url;
  const _ImageViewerPage({required this.url});
  @override
  State<_ImageViewerPage> createState() => _ImageViewerPageState();
}

class _ImageViewerPageState extends State<_ImageViewerPage> {
  final TransformationController _tc = TransformationController();
  late final String _name;
  late final double _bytes;

  @override
  void initState() {
    super.initState();
    final u = widget.url;
    var name = 'image.jpg';
    var bytes = 0.0;
    if (u.startsWith('data:')) {
      final head = u.substring(5, u.indexOf(',') > 0 ? u.indexOf(',') : u.length);
      final mime = head.split(';').first;
      final ext = mime.contains('png') ? 'png' : mime.contains('gif') ? 'gif' : mime.contains('webp') ? 'webp' : 'jpg';
      name = 'image.$ext';
      try {
        final raw = u.substring(u.indexOf(',') + 1);
        bytes = raw.length * 3 / 4;
      } catch (_) {}
    } else {
      try {
        final uri = Uri.parse(u);
        name = uri.pathSegments.isNotEmpty ? uri.pathSegments.last : 'image.jpg';
      } catch (_) {}
    }
    _name = name;
    _bytes = bytes;
  }

  @override
  void dispose() {
    _tc.dispose();
    super.dispose();
  }

  String _sizeText(double b) {
    if (b <= 0) return '';
    if (b >= 1024 * 1024) return '${(b / 1024 / 1024).toStringAsFixed(1)} MB';
    return '${(b / 1024).toStringAsFixed(1)} KB';
  }

  Widget _pic() {
    final u = widget.url;
    if (u.startsWith('data:')) {
      try {
        final i = u.indexOf(',');
        return Image.memory(base64Decode(i >= 0 ? u.substring(i + 1) : u), fit: BoxFit.contain, gaplessPlayback: true);
      } catch (_) {}
    } else if (u.startsWith('http')) {
      return Image.network(u, fit: BoxFit.contain);
    }
    return const Icon(Icons.broken_image_outlined, color: Colors.white54, size: 48);
  }

  @override
  Widget build(BuildContext context) {
    final sizeText = _sizeText(_bytes);
    return Scaffold(
      backgroundColor: const Color(0xD9000000),
      body: SafeArea(
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
              child: Row(
                children: [
                  Expanded(
                    child: Container(
                      height: 46,
                      padding: const EdgeInsets.symmetric(horizontal: 12),
                      decoration: BoxDecoration(
                        color: const Color(0xE61B1B1D),
                        borderRadius: BorderRadius.circular(23),
                        border: Border.all(color: Colors.white.withValues(alpha: 0.12)),
                      ),
                      child: Row(
                        children: [
                          const Icon(Icons.image_outlined, size: 18, color: Colors.white70),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Column(
                              mainAxisAlignment: MainAxisAlignment.center,
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(_name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.white, fontSize: 13, height: 1.1)),
                                if (sizeText.isNotEmpty)
                                  Text(sizeText, style: const TextStyle(color: Colors.white54, fontSize: 10.5, height: 1.3)),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  _viewerCircle(Icons.copy_rounded, () {
                    Clipboard.setData(ClipboardData(text: widget.url));
                    ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('已复制图片'), duration: Duration(milliseconds: 900)));
                  }),
                  const SizedBox(width: 8),
                  _viewerCircle(Icons.close, () => Navigator.of(context).maybePop()),
                ],
              ),
            ),
            Expanded(
              child: GestureDetector(
                behavior: HitTestBehavior.opaque,
                onTap: () => Navigator.of(context).maybePop(),
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(32, 12, 32, 32),
                  child: InteractiveViewer(
                    transformationController: _tc,
                    minScale: 1,
                    maxScale: 5,
                    clipBehavior: Clip.none,
                    child: Center(
                      child: ClipRRect(
                        borderRadius: BorderRadius.circular(16),
                        child: GestureDetector(
                          onTap: () {},
                          child: Hero(
                            tag: 'img_${widget.url.hashCode}_150',
                            child: _pic(),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _viewerCircle(IconData icon, VoidCallback onTap) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        width: 46,
        height: 46,
        decoration: BoxDecoration(
          color: const Color(0xE61B1B1D),
          shape: BoxShape.circle,
          border: Border.all(color: Colors.white.withValues(alpha: 0.12)),
        ),
        child: Icon(icon, size: 21, color: Colors.white),
      ),
    );
  }
}


class _FullscreenInputPage extends StatefulWidget {
  final TextEditingController controller;
  final AppTheme theme;
  final String hintText;
  final VoidCallback onSend;
  const _FullscreenInputPage({required this.controller, required this.theme, required this.hintText, required this.onSend});
  @override
  State<_FullscreenInputPage> createState() => _FullscreenInputPageState();
}

class _FullscreenInputPageState extends State<_FullscreenInputPage> {
  late final FocusNode _node;
  @override
  void initState() {
    super.initState();
    _node = FocusNode();
  }
  @override
  void dispose() {
    _node.dispose();
    super.dispose();
  }
  @override
  Widget build(BuildContext context) {
    final theme = widget.theme;
    return Scaffold(
      backgroundColor: theme.paper,
      body: SafeArea(
        child: Column(
          children: [
            Container(
              height: 54,
              padding: const EdgeInsets.symmetric(horizontal: 6),
              decoration: BoxDecoration(
                color: theme.paper,
                border: Border(bottom: BorderSide(color: theme.line.withValues(alpha: 0.7))),
              ),
              child: Row(
                children: [
                  IconButton(
                    icon: Icon(Icons.keyboard_arrow_down_rounded, color: theme.ink, size: 26),
                    tooltip: '收起（保留文字）',
                    onPressed: () => Navigator.of(context).maybePop(),
                  ),
                  Expanded(
                    child: Text('全屏输入', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: theme.ink)),
                  ),
                  ValueListenableBuilder<TextEditingValue>(
                    valueListenable: widget.controller,
                    builder: (_, value, __) {
                      final canSend = value.text.trim().isNotEmpty;
                      return Padding(
                        padding: const EdgeInsets.only(right: 6),
                        child: GestureDetector(
                          onTap: canSend
                              ? () {
                                  Navigator.of(context).maybePop();
                                  widget.onSend();
                                }
                              : null,
                          child: Container(
                            height: 36,
                            padding: const EdgeInsets.symmetric(horizontal: 16),
                            alignment: Alignment.center,
                            decoration: BoxDecoration(
                              color: canSend ? theme.accent : theme.soft.withValues(alpha: 0.3),
                              borderRadius: BorderRadius.circular(18),
                            ),
                            child: Text('发送', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: theme.isTicket ? theme.userTextColor : Colors.white)),
                          ),
                        ),
                      );
                    },
                  ),
                ],
              ),
            ),
            Expanded(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(18, 12, 18, 12),
                child: TextField(
                  controller: widget.controller,
                  focusNode: _node,
                  autofocus: true,
                  expands: true,
                  maxLines: null,
                  minLines: null,
                  keyboardType: TextInputType.multiline,
                  textInputAction: TextInputAction.newline,
                  cursorColor: theme.accent,
                  style: TextStyle(fontSize: 17, height: 1.65, color: theme.ink),
                  decoration: InputDecoration(
                    hintText: widget.hintText,
                    hintStyle: TextStyle(color: theme.soft.withValues(alpha: 0.55), fontSize: 16),
                    border: InputBorder.none,
                    enabledBorder: InputBorder.none,
                    focusedBorder: InputBorder.none,
                    contentPadding: EdgeInsets.zero,
                  ),
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(18, 0, 18, 8),
              child: Row(
                children: [
                  Text('左上角收起会保留已输入内容', style: TextStyle(fontSize: 11.5, color: theme.soft.withValues(alpha: 0.75))),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _StickerPreview extends StatelessWidget {
  final String data;
  final AppTheme theme;
  const _StickerPreview({required this.data, this.theme = AppTheme.kDefault});

  @override
  Widget build(BuildContext context) {
    if (data.startsWith('data:')) {
      try {
        final i = data.indexOf(',');
        final bytes = base64Decode(i >= 0 ? data.substring(i + 1) : data);
        return Image.memory(bytes, width: 130, fit: BoxFit.contain, gaplessPlayback: true);
      } catch (_) {}
    }
    return Icon(Icons.broken_image_outlined, color: theme.soft);
  }
}


class PaintImageBuilder {
  static ImageProvider dotPattern(Color color, double spacing) {
    return _DotImage(color, spacing);
  }
}

class _DotImage extends ImageProvider<_DotImage> {
  final Color color;
  final double spacing;
  final int size = 64;
  _DotImage(this.color, this.spacing);

  @override
  Future<_DotImage> obtainKey(ImageConfiguration configuration) => SynchronousFuture<_DotImage>(this);

  @override
  ImageStreamCompleter loadImage(_DotImage key, ImageDecoderCallback decode) {
    return OneFrameImageStreamCompleter(_load());
  }

  Future<ImageInfo> _load() async {
    final recorder = ui.PictureRecorder();
    final canvas = ui.Canvas(recorder);
    final paint = ui.Paint()..color = color;
    final step = size / 2;
    canvas.drawCircle(ui.Offset(step / 2, step / 2), 1.4, paint);
    canvas.drawCircle(ui.Offset(step + step / 2, step + step / 2), 1.4, paint);
    final pic = recorder.endRecording();
    final img = await pic.toImage(size, size);
    return ImageInfo(image: img);
  }
}


String _fontFamilyOf(Map<String, dynamic> s) {
  final f = (s['font'] ?? 'sys').toString();
  if (f == 'serif') return 'Georgia';
  if (f == 'round') return 'YouYuan';
  return '';
}

double _fsBaseOf(Map<String, dynamic> s) {
  final f = (s['fs'] ?? 'm').toString();
  if (f == 's') return 13.0;
  if (f == 'l') return 17.0;
  return 15.0;
}

/// 旧页面 .cl 的背景（各主题）
LinearGradient? _bgGradient(AppTheme t) {
  if (t.isPearl) return null;
  if (t.isNight) {
    return LinearGradient(
      begin: Alignment.topCenter, end: Alignment.bottomCenter,
      colors: [t.accent.withValues(alpha: 0.10), t.bg, t.bg],
    );
  }
  if (t.isPink) {
    return LinearGradient(
      begin: Alignment.topCenter, end: Alignment.bottomCenter,
      colors: [t.accent.withValues(alpha: 0.16), t.bg, t.bg],
    );
  }
  if (t.isBlue) {
    return LinearGradient(
      begin: Alignment.topCenter, end: Alignment.bottomCenter,
      colors: [t.accent.withValues(alpha: 0.14), t.bg, t.bg],
    );
  }
  if (t.isGreen) {
    return LinearGradient(
      begin: Alignment.topCenter, end: Alignment.bottomCenter,
      colors: [t.accent.withValues(alpha: 0.12), t.bg],
    );
  }
  return null;
}

/// 旧页面字号只影响消息气泡（.m），其余界面不动。

/// 语音气泡：对齐旧页面 voiceBubbleHtml（播放按钮 + 波形 + 时长 + 可展开的字幕）
class _BlueTypingLine extends StatefulWidget {
  final AppTheme theme;
  const _BlueTypingLine({required this.theme});
  @override
  State<_BlueTypingLine> createState() => _BlueTypingLineState();
}

class _BlueTypingLineState extends State<_BlueTypingLine> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 650))..repeat(reverse: true);
  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }
  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: Alignment.centerLeft,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(8, 0, 0, 5),
        child: FadeTransition(
          opacity: Tween<double>(begin: 0.25, end: 1).animate(_c),
          child: Text(
            '▮▮▮',
            style: TextStyle(fontSize: 13, color: widget.theme.accent, fontFamily: 'monospace', letterSpacing: 2, height: 1.1),
          ),
        ),
      ),
    );
  }
}

class _VoiceBubble extends StatefulWidget {
  final Map<String, dynamic> m;
  final bool isUser;
  final AppTheme theme;
  final Future<String> Function(String text) getAudioPath;
  const _VoiceBubble({
    required this.m,
    required this.isUser,
    required this.theme,
    required this.getAudioPath,
  });
  @override
  State<_VoiceBubble> createState() => _VoiceBubbleState();
}

class _VoiceBubbleState extends State<_VoiceBubble> {
  bool _playing = false;
  bool _loading = false;
  bool _showText = false;

  String _fmtDur(num? sec) {
    final s = (sec ?? 0).round();
    final m = s ~/ 60;
    final x = s % 60;
    return '$m:${x < 10 ? '0' : ''}$x';
  }

  Future<void> _toggle() async {
    if (_playing || _loading) {
      await TtsService.stopPlay();
      if (mounted) setState(() { _playing = false; _loading = false; });
      return;
    }
    final vtext = (widget.m['vtext'] ?? '').toString();
    final va = (widget.m['va'] ?? '').toString().trim();
    setState(() { _loading = true; });
    try {
      String path = '';
      if (va.isNotEmpty && await File(va).exists()) {
        path = va;
      } else {
        path = await widget.getAudioPath(vtext);
      }
      if (path.isEmpty) throw StateError('没有可播放的音频');
      await TtsService.playFile(path);
      if (mounted) setState(() { _playing = true; _loading = false; });
    } catch (e) {
      if (mounted) setState(() { _loading = false; _playing = false; });
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('播放失败：$e')));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.theme;
    final dur = _fmtDur(widget.m['vdur'] is num ? widget.m['vdur'] as num : 0);
    final vtext = (widget.m['vtext'] ?? '').toString();
    final bool isPearl = t.isPearl;
    final Color fg = isPearl ? const Color(0xFF3E3D3B) : (widget.isUser ? t.userTextColor : t.aiTextColor);
    if (t.isPaper) {
      final ink = t.ink;
      return Column(
        crossAxisAlignment: widget.isUser ? CrossAxisAlignment.end : CrossAxisAlignment.start,
        children: [
          GestureDetector(
            onTap: _toggle,
            onLongPress: vtext.isEmpty ? null : () => setState(() => _showText = !_showText),
            child: Container(
              padding: const EdgeInsets.fromLTRB(2, 6, 2, 10),
              decoration: BoxDecoration(
                border: Border(bottom: BorderSide(color: ink.withValues(alpha: 0.32), width: 1)),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    width: 34,
                    height: 34,
                    decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: ink.withValues(alpha: 0.55), width: 1)),
                    child: Center(
                      child: Icon(_loading ? Icons.hourglass_empty : (_playing ? Icons.pause : Icons.play_arrow), size: 18, color: ink),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: List.generate(5, (i) => Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 1.2),
                      child: Container(
                        width: 2,
                        height: _playing ? (6 + (i % 3) * 4.0) : (6 + (i % 2) * 3.0),
                        decoration: BoxDecoration(color: ink.withValues(alpha: 0.55), borderRadius: BorderRadius.circular(1)),
                      ),
                    )),
                  ),
                  const SizedBox(width: 26),
                  Text(dur, style: TextStyle(fontSize: 11.5, color: ink.withValues(alpha: 0.65))),
                ],
              ),
            ),
          ),
          if (_showText && vtext.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 260),
                child: Text(vtext, style: TextStyle(fontSize: 12.5, color: t.soft, height: 1.5)),
              ),
            ),
        ],
      );
    }
    return Column(
      crossAxisAlignment: widget.isUser ? CrossAxisAlignment.end : CrossAxisAlignment.start,
      children: [
        GestureDetector(
          onTap: _toggle,
          onLongPress: vtext.isEmpty ? null : () => setState(() => _showText = !_showText),
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
            decoration: BoxDecoration(
              color: isPearl ? const Color(0xCCFFFFFF) : (widget.isUser ? t.accent : t.paper2),
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: isPearl ? const Color(0xE6FFFFFF) : (widget.isUser ? t.accent : t.line)),
              boxShadow: isPearl
                  ? const [BoxShadow(color: Color(0x1F808080), blurRadius: 18, offset: Offset(0, 6))]
                  : null,
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(_loading ? Icons.hourglass_empty : (_playing ? Icons.pause : Icons.play_arrow),
                    size: 16, color: fg),
                const SizedBox(width: 6),
                Row(
                  mainAxisSize: MainAxisSize.min,
                  children: List.generate(5, (i) => Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 1),
                    child: Container(
                      width: 2,
                      height: _playing ? (6 + (i % 3) * 4.0) : (6 + (i % 2) * 3.0),
                      decoration: BoxDecoration(color: fg.withValues(alpha: 0.7), borderRadius: BorderRadius.circular(1)),
                    ),
                  )),
                ),
                const SizedBox(width: 6),
                Text(dur, style: TextStyle(fontSize: 11.5, color: fg.withValues(alpha: 0.85))),
              ],
            ),
          ),
        ),
        if (_showText && vtext.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 4),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 260),
              child: Text(vtext, style: TextStyle(fontSize: 12.5, color: t.soft, height: 1.5)),
            ),
          ),
      ],
    );
  }
}

class _WardInputShell extends StatefulWidget {
  final TextEditingController controller;
  final AppTheme theme;
  final Widget child;
  const _WardInputShell({required this.controller, required this.theme, required this.child});

  @override
  State<_WardInputShell> createState() => _WardInputShellState();
}

class _WardInputShellState extends State<_WardInputShell> with SingleTickerProviderStateMixin {
  late final Ticker _ticker;
  Duration _last = Duration.zero;
  final ValueNotifier<double> _phase = ValueNotifier<double>(0);
  double _speed = 1;
  Timer? _cool;

  @override
  void initState() {
    super.initState();
    _ticker = createTicker(_onTick)..start();
    widget.controller.addListener(_onText);
  }

  @override
  void didUpdateWidget(covariant _WardInputShell oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.controller != widget.controller) {
      oldWidget.controller.removeListener(_onText);
      widget.controller.addListener(_onText);
    }
  }

  void _onTick(Duration elapsed) {
    final dt = (elapsed - _last).inMicroseconds / 1000000.0;
    _last = elapsed;
    var p = _phase.value + dt * _speed * 0.22;
    if (p > 1) p -= 1;
    _phase.value = p;
  }

  void _onText() {
    _speed = 4.5;
    _cool?.cancel();
    _cool = Timer(const Duration(milliseconds: 900), () {
      if (mounted) _speed = 1;
    });
  }

  @override
  void dispose() {
    widget.controller.removeListener(_onText);
    _cool?.cancel();
    _phase.dispose();
    _ticker.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<TextEditingValue>(
      valueListenable: widget.controller,
      builder: (_, value, __) {
        final n = value.text.length.clamp(0, 50);
        final level = 0.22 + (n / 50.0) * 0.62;
        return Stack(
          clipBehavior: Clip.none,
          children: [
            Positioned(
              top: -10,
              left: 0,
              right: 0,
              child: Center(
                child: Container(
                  width: 16,
                  height: 12,
                  decoration: BoxDecoration(
                    color: widget.theme.paper,
                    border: Border(
                      top: BorderSide(color: widget.theme.accent, width: 2),
                      left: BorderSide(color: widget.theme.accent, width: 2),
                      right: BorderSide(color: widget.theme.accent, width: 2),
                    ),
                    borderRadius: const BorderRadius.vertical(top: Radius.circular(8)),
                  ),
                ),
              ),
            ),
            Container(
              decoration: BoxDecoration(
                color: widget.theme.paper,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: widget.theme.accent, width: 1.5),
              ),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(10.5),
                child: Stack(
                  children: [
                    Positioned.fill(
                      child: AnimatedBuilder(
                        animation: _phase,
                        builder: (_, __) => CustomPaint(
                          painter: _WardLiquidPainter(
                            color: widget.theme.accent,
                            level: level.toDouble(),
                            phase: _phase.value,
                          ),
                        ),
                      ),
                    ),
                    widget.child,
                  ],
                ),
              ),
            ),
          ],
        );
      },
    );
  }
}

class _WardLiquidPainter extends CustomPainter {
  final Color color;
  final double level;
  final double phase;
  _WardLiquidPainter({required this.color, required this.level, required this.phase});

  @override
  void paint(Canvas canvas, Size size) {
    final h = size.height * level.clamp(0.0, 1.0);
    final top = size.height - h;
    final amp = math.min(4.0, h * 0.35);
    final p = Path();
    const steps = 24;
    for (var i = 0; i <= steps; i++) {
      final x = size.width * i / steps;
      final y = top + math.sin((i / steps) * math.pi * 2 * 1.5 + phase * math.pi * 2) * amp;
      if (i == 0) {
        p.moveTo(x, y);
      } else {
        p.lineTo(x, y);
      }
    }
    p.lineTo(size.width, size.height);
    p.lineTo(0, size.height);
    p.close();
    canvas.drawPath(p, Paint()..color = color.withValues(alpha: 0.34));
    final line = Paint()
      ..color = color.withValues(alpha: 0.55)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.2;
    final wave = Path();
    for (var i = 0; i <= steps; i++) {
      final x = size.width * i / steps;
      final y = top + math.sin((i / steps) * math.pi * 2 * 1.5 + phase * math.pi * 2) * amp;
      if (i == 0) {
        wave.moveTo(x, y);
      } else {
        wave.lineTo(x, y);
      }
    }
    canvas.drawPath(wave, line);
  }

  @override
  bool shouldRepaint(covariant _WardLiquidPainter old) =>
      old.level != level || old.color != color || old.phase != phase;
}


class _VinylDisc extends StatefulWidget {
  final double size;
  final AppTheme theme;
  final Widget center;
  const _VinylDisc({required this.size, required this.theme, required this.center});
  @override
  State<_VinylDisc> createState() => _VinylDiscState();
}

class _VinylDiscState extends State<_VinylDisc> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(seconds: 12))..repeat();
  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }
  @override
  Widget build(BuildContext context) {
    return Container(
      width: widget.size,
      height: widget.size,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        boxShadow: const [BoxShadow(color: Color(0x66000000), blurRadius: 8, offset: Offset(0, 3))],
      ),
      child: Stack(
        alignment: Alignment.center,
        children: [
          Positioned.fill(
            child: RotationTransition(
              turns: _c,
              child: CustomPaint(painter: _VinylDiscPainter(widget.theme.accent)),
            ),
          ),
          widget.center,
        ],
      ),
    );
  }
}

class _VinylDiscPainter extends CustomPainter {
  final Color gold;
  _VinylDiscPainter(this.gold);
  @override
  void paint(Canvas canvas, Size size) {
    final center = size.center(Offset.zero);
    final radius = size.width / 2;
    canvas.drawCircle(center, radius, Paint()..color = const Color(0xFF0C0D11));
    final p = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 0.7
      ..color = gold.withValues(alpha: 0.28);
    for (double r = size.width * 0.29; r < radius - 2; r += 2.4) {
      canvas.drawCircle(center, r, p);
    }
    canvas.drawArc(
      Rect.fromCircle(center: center, radius: radius - 2),
      -2.3,
      0.85,
      false,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeCap = StrokeCap.round
        ..strokeWidth = 1.8
        ..color = Colors.white.withValues(alpha: 0.16),
    );
    canvas.drawCircle(center, radius - 1, Paint()..style = PaintingStyle.stroke..strokeWidth = 1.2..color = gold.withValues(alpha: 0.75));
  }
  @override
  bool shouldRepaint(covariant _VinylDiscPainter old) => old.gold != gold;
}

class _TonearmPainter extends CustomPainter {
  final Color gold;
  _TonearmPainter(this.gold);
  @override
  void paint(Canvas canvas, Size size) {
    final pivot = Offset(size.width - 7, 8);
    final needle = Offset(size.width - 18, 24);
    final arm = Paint()
      ..color = gold.withValues(alpha: 0.95)
      ..strokeWidth = 2
      ..strokeCap = StrokeCap.round;
    canvas.drawLine(pivot, needle, arm);
    canvas.drawCircle(pivot, 4, Paint()..color = const Color(0xFF2A2420));
    canvas.drawCircle(pivot, 4, Paint()..style = PaintingStyle.stroke..strokeWidth = 1.2..color = gold);
    canvas.drawCircle(needle, 2.2, Paint()..color = gold);
    canvas.drawLine(needle, needle + const Offset(-3, 4), arm..strokeWidth = 1.4);
  }
  @override
  bool shouldRepaint(covariant _TonearmPainter old) => old.gold != gold;
}

class _StampPainter extends CustomPainter {
  final Color bg;
  final Color line;
  _StampPainter({required this.bg, required this.line});
  @override
  void paint(Canvas canvas, Size size) {
    final rect = Offset.zero & size;
    final fill = Paint()..color = const Color(0xFFEDEFF1);
    canvas.drawRect(rect, fill);
    final hole = Paint()..color = bg;
    for (double x = 2.5; x < size.width; x += 6) {
      canvas.drawCircle(Offset(x, 0), 1.7, hole);
      canvas.drawCircle(Offset(x, size.height), 1.7, hole);
    }
    for (double y = 2.5; y < size.height; y += 6) {
      canvas.drawCircle(Offset(0, y), 1.7, hole);
      canvas.drawCircle(Offset(size.width, y), 1.7, hole);
    }
    final inner = rect.deflate(4);
    canvas.drawRect(
      inner,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1
        ..color = line.withValues(alpha: 0.65),
    );
  }
  @override
  bool shouldRepaint(covariant _StampPainter old) => old.bg != bg || old.line != line;
}
