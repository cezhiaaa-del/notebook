import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui' show FontFeature;
import 'package:flutter/material.dart';
import 'package:record/record.dart';
import 'asr.dart';
import 'call_store.dart';
import 'widget_state.dart';
import 'chat_api.dart';
import 'chat_store.dart';
import 'realtime_call.dart';
import 'theme.dart';
import 'tts.dart';

/// 语音通话：点麦克风说话，识别后发给模型，模型回复用豆包语音念出来。
class CallPage extends StatefulWidget {
  final ChatStore store;
  const CallPage({super.key, required this.store});
  @override
  State<CallPage> createState() => _CallPageState();
}

class _CallPageState extends State<CallPage> {
  final AudioRecorder _recorder = AudioRecorder();
  final ScrollController _scroll = ScrollController();
  Timer? _tick;
  final List<Map<String, String>> _lines = <Map<String, String>>[];
  int _startMs = 0;
  int _elapsed = 0;
  bool _recording = false;
  bool _busy = false;
  bool _muted = false;
  bool _ended = false;
  bool isHangingUp = false;
  bool _cleanupStarted = false;
  String _state = '在听';
  String _partial = '';
  String? _recPath;
  int _recStart = 0;
  String _callMode = 'live';
  bool _liveRunning = false;
  StreamSubscription<Uint8List>? _pcmSub;
  final List<Uint8List> _liveRing = <Uint8List>[];
  int _ringSamples = 0;
  final List<Uint8List> _segChunks = <Uint8List>[];
  int _segSamples = 0;
  bool _segActive = false;
  int _silentMs = 0;
  int _segMs = 0;
  final List<int> _pcmQueue = <int>[];
  final List<int> _bargeQueue = <int>[];
  int _bargeVoicedMs = 0;
  static const int _liveRate = 16000;
  static const int _pcmBatchBytes = 6400; // 200ms @ 16k/16bit/mono
  RealtimeCall? _rt;
  bool _rtConnected = false;
  String _rtLastUser = '';
  String _rtReplyId = '';
  int? _rtReplyIndex;
  int _asrToken = 0;
  int _connToken = 0;
  void Function()? _cancelConnection;
  Uint8List? _avatarBytes;
  late final Widget _avatarView;

  Map<String, dynamic> get _settings => widget.store.settings;
  AppTheme get _theme => AppTheme.of((_settings['theme'] ?? 'day').toString());

  @override
  void initState() {
    super.initState();
    _avatarView = _buildAvatarOnce(widget.store.avatarHe(), 86);
    _startMs = DateTime.now().millisecondsSinceEpoch;
    _tick = Timer.periodic(const Duration(seconds: 1), (_) {
      if (!mounted || _ended || isHangingUp) return;
      setState(() => _elapsed = ((DateTime.now().millisecondsSinceEpoch - _startMs) / 1000).floor());
      final limit = (CallStore.cfgOf(_settings)['voiceLimit'] is num)
          ? (CallStore.cfgOf(_settings)['voiceLimit'] as num).toInt()
          : 30;
      if (limit > 0 && _elapsed >= limit * 60 && !isHangingUp) _end();
    });
    unawaited(WidgetState.setStatus('通话中', 'busy'));
    WidgetsBinding.instance.addPostFrameCallback((_) => _bootCall());
  }

  @override
  void dispose() {
    unawaited(WidgetState.goOnline());
    _tick?.cancel();
    _pcmSub?.cancel();
    _pcmSub = null;
    try { unawaited(_rt?.close()); } catch (_) {}
    try {
      unawaited(_recorder.stop());
    } catch (_) {}
    try {
      _recorder.dispose();
    } catch (_) {}
    if (!isHangingUp) {
      try {
        unawaited(TtsService.stopPlay());
      } catch (_) {}
    }
    _scroll.dispose();
    super.dispose();
  }

  String _tpl(String s) => s
      .replaceAll('{{用户}}', widget.store.displayMe())
      .replaceAll('{{角色}}', widget.store.displayHe());

  String _cleanCallText(String s) {
    final x = s.replaceAll(RegExp(r'^\s*\[语音\]\s*'), '').replaceAll('[语音]', ' ');
    return TtsService.clean(x);
  }

  Future<void> _bootCall() async {
    final root = widget.store.root?.path;
    if (root != null) {
      try {
        final c = await CallStore.loadCfg(root);
        _callMode = (c['callMode'] ?? 'live').toString();
      } catch (_) {}
    }
    if (_ended || isHangingUp) return;
    // 等页面切换动画结束再初始化麦克风和开场语音，避免一进页面就卡在转场中间
    await Future<void>.delayed(const Duration(milliseconds: 520));
    if (_ended || isHangingUp) return;
    if (_callMode == 'realtime') {
      await _startRealtime();
      return;
    }
    if (_callMode == 'live') await _startLive(false);
    if (!_ended && !isHangingUp) await _intro();
  }

  String _rtStateText(String st) {
    switch (st) {
      case 'connecting': return '连接中';
      case 'listening': return '在听';
      case 'thinking': return '在想';
      case 'speaking': return '在说';
      case 'disconnected': return '实时连接已断开';
      default: return _state;
    }
  }

  Future<void> _startRealtime() async {
    if (_rtConnected || _ended || isHangingUp) return;
    final st = widget.store.settings;
    final rtMap = (st['callRealtime'] is Map) ? Map<String, dynamic>.from(st['callRealtime'] as Map) : <String, dynamic>{};
    final token = (rtMap['token'] ?? '').toString().trim();
    if (token.isEmpty) {
      _addLine('note', '还没配置豆包实时语音：去 设置 → 通话 → 豆包实时 填 API Key');
      if (mounted) setState(() => _state = '未配置实时语音');
      return;
    }
    final cp0 = (st['callPrompt'] ?? '').toString().trim();
    final cp = _tpl(cp0.isEmpty ? '现在是实时语音通话，请用简短、口语化的中文回应。' : cp0);
    final personaMe = (st['personaMe'] ?? '').toString().trim();
    final role = '${(st['persona'] ?? '').toString()}\n${personaMe.isEmpty ? '' : '\n【关于对方】\n$personaMe\n'}\n【通话规则】\n你现在是角色本人，不是通用语音助手。只以角色身份、角色口吻直接说话；不要自称豆包、火山或 AI，不要解释自己是模型。\n$cp';


    final intro = _tpl((st['callIntro'] ?? '').toString().trim());
    final rt = RealtimeCall(
      apiKey: token,
      speaker: ((rtMap['speaker'] ?? '').toString().trim().isEmpty || (rtMap['speaker'] ?? '').toString().trim() == 'zh_female_vv_jupiter_bigtts') ? ((TtsService.doubaoOf(st)['voice'] ?? '').toString().trim().isEmpty ? 'zh_female_vv_jupiter_bigtts' : (TtsService.doubaoOf(st)['voice'] ?? '').toString().trim()) : (rtMap['speaker'] ?? '').toString().trim(),
      model: ((rtMap['model'] ?? '1.3.0.0').toString().trim() == '1.2.1.1' || (rtMap['model'] ?? '1.3.0.0').toString().trim() == '2.2.0.0') ? '1.3.0.0' : (rtMap['model'] ?? '1.3.0.0').toString().trim(),
      botName: widget.store.displayHe(),
      systemRole: role,
      speakingStyle: '',
      onState: _onRtState,
      onUserText: _onRtUserText,
      onAssistantText: _onRtAssistantText,
      onError: _onRtError,
    );
    _rt = rt;
    if (mounted) setState(() => _state = '连接中');
    try {
      await rt.connect();
      if (_ended || isHangingUp) { await rt.close(); return; }
      final stream = await _recorder.startStream(const RecordConfig(
        encoder: AudioEncoder.pcm16bits,
        sampleRate: _liveRate,
        numChannels: 1,
        echoCancel: true,
        noiseSuppress: true,
        autoGain: true,
      ));
      if (_ended || isHangingUp) {
        try { await _recorder.stop(); } catch (_) {}
        await rt.close();
        return;
      }
      _liveRunning = true;
      _rtConnected = true;
      _pcmSub = stream.listen((chunk) => _onPcm(chunk), onError: (e) {
        _onRtError('麦克风出错：$e');
      });
      if (mounted) setState(() => _state = '在听');
    } catch (e) {
      _rtConnected = false;
      if (mounted && !isHangingUp) setState(() => _state = '连接失败');
      _addLine('note', '实时语音连接失败：$e');
      try { await rt.close(); } catch (_) {}
    }
  }

  void _onRtState(String st) {
    if (!mounted || _ended || isHangingUp) return;
    if (st == 'listening') _rtLastUser = '';
    final label = _rtStateText(st);
    if (_state != label) setState(() => _state = label);
  }

  void _onRtUserText(String text, bool interim) {
    if (!mounted || _ended || isHangingUp) return;
    if (interim) {
      final label = '在听：$text';
      if (_state != label) setState(() => _state = label);
      return;
    }
    if (text.isNotEmpty && text != _rtLastUser) {
      _rtLastUser = text;
      _addLine('me', text);
    }
  }

  void _onRtAssistantText(String replyId, String fullText, bool isNew) {
    if (!mounted || _ended || isHangingUp) return;
    if (_rtReplyIndex != null && _rtReplyIndex! < _lines.length && _lines[_rtReplyIndex!]['who'] == 'he' && _rtReplyId == replyId) {
      setState(() => _lines[_rtReplyIndex!]['text'] = fullText);
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted && _scroll.hasClients) {
          _scroll.animateTo(_scroll.position.maxScrollExtent, duration: const Duration(milliseconds: 120), curve: Curves.easeOut);
        }
      });
    } else {
      _addLine('he', fullText);
      _rtReplyId = replyId;
      _rtReplyIndex = _lines.length - 1;
    }
  }

  void _onRtError(String msg) {
    if (!mounted || _ended || isHangingUp) return;
    _rtConnected = false;
    setState(() => _state = '实时出错');
    _addLine('note', msg);
  }

  void _clearLiveAudio() {
    _liveRing.clear();
    _ringSamples = 0;
    _segChunks.clear();
    _segSamples = 0;
    _segActive = false;
    _silentMs = 0;
    _segMs = 0;
    _pcmQueue.clear();
    _bargeQueue.clear();
    _bargeVoicedMs = 0;
  }

  Future<void> _startLive([bool notify = true]) async {
    if (_liveRunning || _muted || _ended || isHangingUp) return;
    _clearLiveAudio();
    try {
      final stream = await _recorder.startStream(const RecordConfig(
        encoder: AudioEncoder.pcm16bits,
        sampleRate: _liveRate,
        numChannels: 1,
        echoCancel: true,
        noiseSuppress: true,
        autoGain: true,
      ));
      if (_ended || isHangingUp) {
        try { await _recorder.stop(); } catch (_) {}
        return;
      }
      _liveRunning = true;
      _pcmSub = stream.listen(_onPcm, onError: (e) {
        if (mounted && !isHangingUp) setState(() => _state = '麦克风出错');
      }, cancelOnError: false);
      if (mounted && !_busy) setState(() => _state = '在听');
      if (notify) _addLine('note', '连续对话已开启，直接说话就行');
    } catch (e) {
      _liveRunning = false;
      if (mounted && !isHangingUp) {
        setState(() => _state = '麦克风打不开');
        _addLine('note', '连续对话启动失败，可切回点按说话：$e');
      }
    }
  }

  Future<void> _stopLive() async {
    _liveRunning = false;
    final sub = _pcmSub;
    _pcmSub = null;
    try { await sub?.cancel(); } catch (_) {}
    _clearLiveAudio();
    try { await _recorder.stop().timeout(const Duration(seconds: 2)); } catch (_) {}
  }

  void _pushRing(Uint8List ch) {
    _liveRing.add(ch);
    _ringSamples += ch.length ~/ 2;
    const maxSamples = _liveRate * 8 / 10;
    while (_liveRing.length > 1 && _ringSamples - (_liveRing.first.length ~/ 2) >= maxSamples) {
      _ringSamples -= _liveRing.removeAt(0).length ~/ 2;
    }
  }

  void _beginLiveSeg() {
    _segChunks.clear();
    _segSamples = 0;
    final need = _liveRate * 300 ~/ 1000;
    final picked = <Uint8List>[];
    var got = 0;
    for (var i = _liveRing.length - 1; i >= 0 && got < need; i--) {
      final c = _liveRing[i];
      picked.insert(0, c);
      got += c.length ~/ 2;
    }
    _segChunks.addAll(picked);
    _segSamples = got;
    _segActive = true;
    _silentMs = 0;
    _segMs = 0;
  }

  void _onPcm(Uint8List raw) {
    if (!_liveRunning || _muted || _ended || isHangingUp) return;
    if (_callMode == 'realtime') {
      _rt?.addAudio(Uint8List.fromList(raw));
      return;
    }
    if (_busy || _state == '在说' || _state == '在想') {
      _liveRing.clear();
      _ringSamples = 0;
      _segChunks.clear();
      _segSamples = 0;
      _segActive = false;
      _pcmQueue.clear();
      _bargeQueue.addAll(raw);
      while (_bargeQueue.length >= _pcmBatchBytes) {
        final bc = Uint8List.fromList(_bargeQueue.sublist(0, _pcmBatchBytes));
        _bargeQueue.removeRange(0, _pcmBatchBytes);
        final bd = ByteData.sublistView(bc);
        final bn = bc.length ~/ 2;
        var sum = 0.0;
        for (var i = 0; i < bn; i++) {
          final v = bd.getInt16(i * 2, Endian.little) / 32768.0;
          sum += v * v;
        }
        final vol = bn == 0 ? 0.0 : math.sqrt(sum / bn);
        if (vol > 0.07) {
          _bargeVoicedMs += 200;
          if (_bargeVoicedMs >= 300) {
            _bargeVoicedMs = 0;
            _bargeQueue.clear();
            unawaited(_interruptByVoice());
            return;
          }
        } else if (vol < 0.03) {
          _bargeVoicedMs = 0;
        }
      }
      return;
    }
    if (raw.isEmpty) return;
    _pcmQueue.addAll(raw);
    while (_pcmQueue.length >= _pcmBatchBytes) {
      final ch = Uint8List.fromList(_pcmQueue.sublist(0, _pcmBatchBytes));
      _pcmQueue.removeRange(0, _pcmBatchBytes);
      _processPcmBatch(ch);
      if (_busy || !_liveRunning || _ended || isHangingUp) {
        _pcmQueue.clear();
        return;
      }
    }
  }

  Future<void> _interruptByVoice() async {
    if (!_liveRunning || _muted || _ended || isHangingUp) return;
    _connToken++;
    _asrToken++;
    final cancel = _cancelConnection;
    _cancelConnection = null;
    try { cancel?.call(); } catch (_) {}
    try { await TtsService.stopPlay().timeout(const Duration(seconds: 1)); } catch (_) {}
    _clearLiveAudio();
    _bargeQueue.clear();
    _bargeVoicedMs = 0;
    if (mounted && !_ended && !isHangingUp) {
      setState(() { _busy = false; _state = '在听'; _partial = ''; });
    }
  }

  void _processPcmBatch(Uint8List ch) {
    final bd = ByteData.sublistView(ch);
    final n = ch.length ~/ 2;
    var sum = 0.0;
    for (var i = 0; i < n; i++) {
      final s = bd.getInt16(i * 2, Endian.little) / 32768.0;
      sum += s * s;
    }
    final rms = n == 0 ? 0.0 : (sum / n);
    final vol = rms <= 0 ? 0.0 : math.sqrt(rms);
    final ms = n * 1000 / _liveRate;
    final voiced = vol > 0.030;
    final quiet = vol < 0.016;
    if (voiced) {
      _silentMs = 0;
      if (!_segActive) _beginLiveSeg();
      _segChunks.add(ch);
      _segSamples += n;
      _segMs += ms.round();
    } else if (_segActive) {
      _segChunks.add(ch);
      _segSamples += n;
      _segMs += ms.round();
      if (quiet) _silentMs += ms.round(); else _silentMs = 0;
      if (_silentMs >= 600 || _segMs >= 30000) {
        unawaited(_finishLiveSeg());
      }
    }
    _pushRing(ch);
  }

  Future<void> _finishLiveSeg() async {
    if (!_segActive) return;
    final chunks = List<Uint8List>.from(_segChunks);
    final samples = _segSamples;
    _segChunks.clear();
    _segSamples = 0;
    _segActive = false;
    _silentMs = 0;
    _segMs = 0;
    if (samples < _liveRate * 0.3 || _ended || isHangingUp) return;
    final root = widget.store.root;
    if (root == null) return;
    if (mounted) setState(() { _busy = true; _state = '在想'; _partial = ''; });
    try {
      final dir = Directory('${root.path}/call/clips');
      await dir.create(recursive: true);
      final path = '${dir.path}/live-${DateTime.now().millisecondsSinceEpoch}.wav';
      await File(path).writeAsBytes(_pcmToWav(chunks, _liveRate), flush: true);
      if (_ended || isHangingUp) return;
      await _handleAudioFile(path, samples / _liveRate, live: true);
    } catch (e) {
      if (mounted && !isHangingUp) setState(() { _busy = false; _state = '在听'; });
    }
  }

  Uint8List _pcmToWav(List<Uint8List> chunks, int rate) {
    var total = 0;
    for (final c in chunks) {
      total += c.length;
    }
    final out = Uint8List(44 + total);
    final b = ByteData.sublistView(out);
    void ws(int o, String str) {
      for (var i = 0; i < str.length; i++) {
        out[o + i] = str.codeUnitAt(i);
      }
    }
    ws(0, 'RIFF');
    b.setUint32(4, 36 + total, Endian.little);
    ws(8, 'WAVE');
    ws(12, 'fmt ');
    b.setUint32(16, 16, Endian.little);
    b.setUint16(20, 1, Endian.little);
    b.setUint16(22, 1, Endian.little);
    b.setUint32(24, rate, Endian.little);
    b.setUint32(28, rate * 2, Endian.little);
    b.setUint16(32, 2, Endian.little);
    b.setUint16(34, 16, Endian.little);
    ws(36, 'data');
    b.setUint32(40, total, Endian.little);
    var off = 44;
    for (final c in chunks) {
      out.setRange(off, off + c.length, c);
      off += c.length;
    }
    return out;
  }

  Future<void> _handleAudioFile(String path, double dur, {bool live = false}) async {
    final root = widget.store.root;
    if (root == null) return;
    final asrToken = ++_asrToken;
    if (mounted && !isHangingUp) setState(() { _busy = true; _state = '在想'; });
    String txt = '';
    try {
      final cfg = await AsrStore.load(root);
      final prob = AsrStore.problem(cfg);
      if (prob.isNotEmpty) throw Exception(prob);
      txt = (await AsrStore.transcribe(cfg, path, mime: 'audio/wav')).trim();
    } catch (e) {
      if (isHangingUp || _ended || asrToken != _asrToken) return;
      if (mounted) setState(() { _busy = false; _state = '在听'; _partial = ''; });
      _addLine('note', '识别失败：${e.toString().replaceFirst('Exception: ', '')}');
      return;
    }
    try { await File(path).delete(); } catch (_) {}
    if (isHangingUp || _ended || asrToken != _asrToken) return;
    if (txt.isEmpty) {
      if (mounted) setState(() { _busy = false; _state = '在听'; _partial = ''; });
      if (!live) _addLine('note', '没听清，再说一次');
      return;
    }
    _addLine('me', txt);
    await _ask(txt);
  }

  Future<void> _intro() async {
    final intro = _tpl((_settings['callIntro'] ?? '').toString().trim());
    if (intro.isEmpty || _ended || isHangingUp) return;
    _addLine('he', intro);
    await _speak(intro);
  }

  void _addLine(String who, String text) {
    if (!mounted || _ended) return;
    setState(() => _lines.add({'who': who, 'text': text}));
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || !_scroll.hasClients) return;
      _scroll.animateTo(_scroll.position.maxScrollExtent, duration: const Duration(milliseconds: 160), curve: Curves.easeOut);
    });
  }

  Future<void> _toggleMic() async {
    if (_busy || _ended || isHangingUp) return;
    if (_recording) {
      await _stopRecord();
      return;
    }
    if (_muted || isHangingUp) return;
    await _startRecord();
  }

  Future<void> _startRecord() async {
    if (isHangingUp || _ended) return;
    final root = widget.store.root;
    if (root == null) return;
    try {
      await TtsService.stopPlay().timeout(const Duration(seconds: 2));
    } catch (_) {}
    if (isHangingUp || _ended) return;
    try {
      final dir = Directory('${root.path}/call/clips');
      await dir.create(recursive: true);
      final path = '${dir.path}/call-${DateTime.now().millisecondsSinceEpoch}.wav';
      await _recorder.start(const RecordConfig(
        encoder: AudioEncoder.wav,
        bitRate: 256000,
        sampleRate: 16000,
        numChannels: 1,
      ), path: path);
      if (isHangingUp || _ended) {
        try {
          await _recorder.stop().timeout(const Duration(seconds: 2));
        } catch (_) {}
        return;
      }
      _recPath = path;
      _recStart = DateTime.now().millisecondsSinceEpoch;
      if (mounted && !isHangingUp) setState(() { _recording = true; _state = '在听'; _partial = ''; });
    } catch (e) {
      if (isHangingUp || _ended) return;
      if (mounted) setState(() { _state = '麦克风打不开'; });
      _addLine('note', '麦克风打不开：$e');
    }
  }

  Future<void> _stopRecord() async {
    if (!_recording || isHangingUp || _ended) return;
    final dur = (DateTime.now().millisecondsSinceEpoch - _recStart) / 1000.0;
    final asrToken = ++_asrToken;
    if (mounted) setState(() => _recording = false);
    String? path;
    try { path = await _recorder.stop().timeout(const Duration(seconds: 2)); } catch (_) {}
    path ??= _recPath;
    _recPath = null;
    if (path == null || _ended || isHangingUp || asrToken != _asrToken) return;
    if (dur < 0.5) {
      try { await File(path).delete(); } catch (_) {}
      if (mounted && !isHangingUp) setState(() => _state = '在听');
      return;
    }
    await _handleAudioFile(path, dur);
  }

  Future<void> _ask(String txt) async {
    if (isHangingUp || _ended) return;
    final root = widget.store.root;
    if (root == null) return;
    final connToken = ++_connToken;
    final history = _lines.where((m) => m['who'] == 'me' || m['who'] == 'he').map((m) {
      return <String, dynamic>{
        'role': m['who'] == 'me' ? 'user' : 'assistant',
        'content': m['text'] ?? '',
      };
    }).toList();
    final callSettings = Map<String, dynamic>.from(_settings);
    final cp0 = (_settings['callPrompt'] ?? '').toString().trim();
    final cp = _tpl(cp0.isEmpty ? '现在是语音通话，请用一两句简短、口语化的话回应，不要使用表情符号、列表或格式符号。' : cp0);
    callSettings['persona'] = '${(_settings['persona'] ?? '').toString()}\n\n$cp\n（这是语音通话，只输出能直接念出来的口语，不要表情标记、动作描写、列表、Markdown。）';
    try {
      final res = await ChatApi.stream(
        settings: callSettings,
        history: history,
        memories: widget.store.memories,
        callMode: true,
        onCancelReady: (cancel) {
          if (connToken == _connToken) _cancelConnection = cancel;
        },
        onDelta: (content, thinking) {
          if (mounted && !_ended && !isHangingUp && connToken == _connToken && content.trim().isNotEmpty) {
            setState(() => _partial = _cleanCallText(content));
          }
        },
      );
      if (_ended || isHangingUp || connToken != _connToken) return;
      _cancelConnection = null;
      final reply = _cleanCallText(res.content);
      if (reply.isEmpty) throw StateError('没有回复内容');
      if (mounted && !isHangingUp) setState(() => _partial = '');
      _addLine('he', reply);
      await _speak(reply);
    } catch (e) {
      if (_ended || isHangingUp || connToken != _connToken) return;
      if (mounted) setState(() { _partial = ''; _busy = false; _state = '在听'; });
      _addLine('note', '通话出错：${ChatApi.humanError(e)}');
    }
  }

  Future<void> _speak(String text) async {
    final root = widget.store.root;
    if (root == null || _ended || isHangingUp) return;
    if (mounted) setState(() => _state = '在说');
    try {
      final path = await TtsService.synthesizeToFile(text, _settings, '${root.path}/call/audio');
      if (_ended || isHangingUp) return;
      await TtsService.playFileAndWait(path);
    } catch (_) {
      // 没有配置 TTS 时仍然把文字显示在通话里
    }
    if (mounted && !_ended && !isHangingUp) {
      _clearLiveAudio();
      setState(() { _busy = false; _state = '在听'; });
    }
  }

  Future<void> _end() async {
    if (isHangingUp) return;
    isHangingUp = true;
    _ended = true;
    debugPrint('[CallPage][hangup] start: isHangingUp=true');
    if (mounted) {
      try {
        debugPrint('[CallPage][hangup] close page: pop');
        Navigator.of(context).pop();
        debugPrint('[CallPage][hangup] close page: pop called');
      } catch (e) {
        debugPrint('[CallPage][hangup] close page failed: $e');
      }
    }
    await _finishHangup();
  }

  Future<void> _hangupStep(String name, Future<void> Function() fn) async {
    debugPrint('[CallPage][hangup] $name: start');
    try {
      await fn().timeout(const Duration(seconds: 2));
      debugPrint('[CallPage][hangup] $name: ok');
    } catch (e) {
      debugPrint('[CallPage][hangup] $name: failed: $e');
    }
  }

  Future<void> _finishHangup() async {
    if (_cleanupStarted) return;
    _cleanupStarted = true;
    final wasRecording = _recording;
    _recording = false;

    await _hangupStep('stop recorder', () async {
      _liveRunning = false;
      _rtConnected = false;
      await _pcmSub?.cancel();
      _pcmSub = null;
      try { await _rt?.close(); } catch (_) {}
      _rt = null;
      try {
        if (wasRecording || _recPath != null || _callMode == 'live') {
          await _recorder.stop().timeout(const Duration(seconds: 2));
        }
      } finally {
        _recPath = null;
      }
    });

    await _hangupStep('stop recognition', () async {
      _asrToken++;
      AsrStore.cancelActive();
    });

    await _hangupStep('stop tts', () async {
      await TtsService.stopPlay();
    });

    await _hangupStep('stop timer', () async {
      _tick?.cancel();
      _tick = null;
    });

    await _hangupStep('stop connection', () async {
      _connToken++;
      final cancel = _cancelConnection;
      _cancelConnection = null;
      cancel?.call();
    });

    final root = widget.store.root;
    if (root != null && _lines.isNotEmpty) {
      await _hangupStep('save call log', () async {
        final dur = ((DateTime.now().millisecondsSinceEpoch - _startMs) / 1000).floor();
        final log = <String, dynamic>{
          'id': 'c${DateTime.now().millisecondsSinceEpoch.toRadixString(36)}',
          'kind': 'voice',
          'start': _startMs,
          'dur': dur,
          'lines': _lines.where((m) => m['who'] == 'me' || m['who'] == 'he').map((m) {
            return {'who': m['who'] == 'me' ? 'me' : 'he', 'text': m['text'] ?? ''};
          }).toList(),
        };
        await CallStore.appendLog(root.path, log);
      });
    }

    debugPrint('[CallPage][hangup] done');
  }

  String _fmt(int sec) {
    final m = sec ~/ 60;
    final s = sec % 60;
    return '${m.toString().padLeft(2, '0')}:${s.toString().padLeft(2, '0')}';
  }

  Widget _buildAvatarOnce(String url, double size) {
    final t = _theme;
    Widget? img;
    if (url.startsWith('data:')) {
      try {
        final i = url.indexOf(',');
        _avatarBytes ??= base64Decode(i >= 0 ? url.substring(i + 1) : url);
        img = Image.memory(_avatarBytes!, width: size, height: size, fit: BoxFit.cover, gaplessPlayback: true);
      } catch (_) {}
    } else if (url.startsWith('http')) {
      img = Image.network(url, width: size, height: size, fit: BoxFit.cover, gaplessPlayback: true);
    }
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: t.paper2,
        border: Border.all(color: t.accent, width: 2),
      ),
      child: ClipOval(
        child: img == null ? Icon(Icons.person, size: size * 0.5, color: t.soft) : SizedBox.expand(child: img),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final t = _theme;
    final name = widget.store.displayHe();
    final lines = List<Map<String, String>>.from(_lines);
    if (_partial.isNotEmpty) lines.add({'who': 'he', 'text': _partial});
    return PopScope(
      canPop: true,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) return;
        if (isHangingUp) return;
        isHangingUp = true;
        _ended = true;
        debugPrint('[CallPage][hangup] page closed by back');
        unawaited(_finishHangup());
      },
      child: Scaffold(
        backgroundColor: t.bg,
        body: SafeArea(
          child: Column(
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(18, 10, 18, 0),
                child: Row(
                  children: [
                    Text('语音通话', style: TextStyle(fontSize: 13, letterSpacing: 2, color: t.soft)),
                    const Spacer(),
                    Text(_fmt(_elapsed), style: TextStyle(fontSize: 13, color: t.soft, fontFeatures: const [FontFeature.tabularFigures()])),
                  ],
                ),
              ),
              Padding(
                padding: const EdgeInsets.only(top: 18, bottom: 12),
                child: Column(
                  children: [
                    _avatarView,
                    const SizedBox(height: 10),
                    Text(name, style: TextStyle(fontSize: 20, fontWeight: FontWeight.w600, color: t.ink)),
                    const SizedBox(height: 4),
                    Text(_busy ? _state : (_recording ? '正在听你说…' : (_muted ? '已静音' : (_callMode == 'realtime' ? (_state == '在听' ? '实时语音中，直接说话' : _state) : (_callMode == 'live' && _liveRunning ? '连续对话中，直接说话' : _state)))),
                        style: TextStyle(fontSize: 12.5, color: t.soft)),
                  ],
                ),
              ),
              Expanded(
                child: lines.isEmpty
                    ? Center(child: Text('点下面麦克风，直接说就行', style: TextStyle(fontSize: 13, color: t.soft.withValues(alpha: 0.8))))
                    : ListView.builder(
                        controller: _scroll,
                        padding: const EdgeInsets.fromLTRB(18, 8, 18, 12),
                        itemCount: lines.length,
                        itemBuilder: (_, i) {
                          final m = lines[i];
                          final who = m['who'] ?? 'he';
                          final text = m['text'] ?? '';
                          if (who == 'note') {
                            return Padding(
                              padding: const EdgeInsets.symmetric(vertical: 6),
                              child: Center(child: Text(text, style: TextStyle(fontSize: 12, color: t.soft), textAlign: TextAlign.center)),
                            );
                          }
                          final me = who == 'me';
                          return Align(
                            alignment: me ? Alignment.centerRight : Alignment.centerLeft,
                            child: Container(
                              margin: const EdgeInsets.symmetric(vertical: 5),
                              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                              constraints: BoxConstraints(maxWidth: MediaQuery.of(context).size.width * 0.74),
                              decoration: BoxDecoration(
                                color: me ? t.accent : t.paper2,
                                borderRadius: BorderRadius.circular(me ? 16 : 14),
                                border: me ? null : Border.all(color: t.line),
                              ),
                              child: Text(
                                text,
                                style: TextStyle(fontSize: 14, height: 1.45, color: me ? t.userTextColor : t.aiTextColor),
                              ),
                            ),
                          );
                        },
                      ),
              ),
              Padding(
                padding: EdgeInsets.fromLTRB(26, 10, 26, 18),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    _roundBtn(
                      icon: _muted ? Icons.mic_off_rounded : Icons.mic_rounded,
                      size: 52,
                      onTap: () {
                        if (_recording) return;
                        setState(() => _muted = !_muted);
                        if (_muted) {
                          _clearLiveAudio();
                          if (_callMode == 'realtime') {
                            _rt?.clearAudioQueue();
                            _rt?.stopPlayback();
                          }
                        } else {
                          if (_callMode == 'realtime') {
                            _rt?.setMuted(false);
                          } else if (_callMode == 'live' && !_liveRunning) {
                            _startLive(false);
                          }
                        }
                      },
                      theme: t,
                      filled: false,
                    ),
                    GestureDetector(
                      onTap: () {
                        if (_callMode != 'tap') {
                          if (_recording) return;
                          setState(() => _muted = !_muted);
                          if (_muted) {
                            _clearLiveAudio();
                            if (_callMode == 'realtime') {
                              _rt?.setMuted(true);
                            }
                          } else if (!_liveRunning) {
                            if (_callMode == 'realtime') {
                              _rt?.setMuted(false);
                              if (!_rtConnected) _startRealtime();
                            } else {
                              _startLive(false);
                            }
                          }
                          return;
                        }
                        _toggleMic();
                      },
                      child: Container(
                        width: 84,
                        height: 84,
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          color: _recording ? t.danger : t.accent,
                          boxShadow: [BoxShadow(color: t.accent.withValues(alpha: 0.28), blurRadius: 18, offset: const Offset(0, 8))],
                        ),
                        child: Icon(
                          _callMode != 'tap'
                              ? (_muted ? Icons.mic_off_rounded : Icons.graphic_eq_rounded)
                              : (_recording ? Icons.stop_rounded : Icons.mic_none_rounded),
                          size: 38,
                          color: Colors.white,
                        ),
                      ),
                    ),
                    _roundBtn(icon: Icons.call_end_rounded, size: 52, onTap: _end, theme: t, filled: true, danger: true),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _roundBtn({
    required IconData icon,
    required double size,
    required VoidCallback onTap,
    required AppTheme theme,
    bool filled = false,
    bool danger = false,
  }) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        width: size,
        height: size,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          color: danger ? theme.danger : (filled ? theme.accent : theme.paper2),
          border: Border.all(color: danger ? theme.danger : theme.accent.withValues(alpha: 0.45)),
        ),
        child: Icon(icon, size: 24, color: danger || filled ? Colors.white : theme.accent),
      ),
    );
  }
}
