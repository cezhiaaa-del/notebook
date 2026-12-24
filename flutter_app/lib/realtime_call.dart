import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'dart:typed_data';
import 'package:flutter/services.dart';

/// 豆包 Doubao-Seed-Realtime-1.0 端到端实时音视频通话（JSON WebSocket 协议）。
/// Endpoint: wss://openspeech.bytedance.com/api/v3/realtime
class RealtimeCall {
  final String apiKey;
  final String speaker;
  final String model;
  final String botName;
  final String systemRole;
  final String speakingStyle;
  final void Function(String state)? onState;
  final void Function(String text, bool interim)? onUserText;
  final void Function(String replyId, String fullText, bool isNew)? onAssistantText;
  final void Function(String message)? onError;

  RealtimeCall({
    required this.apiKey,
    required this.speaker,
    required this.model,
    required this.botName,
    required this.systemRole,
    required this.speakingStyle,
    this.onState,
    this.onUserText,
    this.onAssistantText,
    this.onError,
  });

  static const _channel = MethodChannel('lunelay/native');
  static const String wsUrl = 'wss://openspeech.bytedance.com/api/v3/realtime';

  WebSocket? _ws;
  StreamSubscription? _sub;
  bool _closed = false;
  bool _sessionReady = false;
  bool _muted = false;
  final Completer<void> _sessReady = Completer<void>();
  final List<int> _audioQueue = <int>[];
  final Map<String, String> _replyText = <String, String>{};
  final Set<String> _seenReplies = <String>{};
  bool _playing = false;
  int _eventSeq = 0;

  Future<void> connect() async {
    final headers = <String, dynamic>{'X-Api-Key': apiKey};
    try {
      onState?.call('connecting');
      final ws = await WebSocket.connect(wsUrl, headers: headers, compression: CompressionOptions.compressionOff)
          .timeout(const Duration(seconds: 20));
      _ws = ws;
      _sub = ws.listen(_onMessage, onError: (e) => _fail('实时连接出错：$e'), onDone: () {
        if (!_closed) {
          _sessionReady = false;
          onState?.call('disconnected');
          if (!_sessReady.isCompleted) _fail('实时连接已断开');
        }
      });
      _sendSessionCreate();
      await _sessReady.future.timeout(const Duration(seconds: 20));
      _sessionReady = true;
      onState?.call('listening');
    } catch (e) {
      _fail('实时语音连接失败：$e');
      rethrow;
    }
  }

  String _eventId() => 'evt_${DateTime.now().microsecondsSinceEpoch}_${_eventSeq++}';

  void _sendJson(Map<String, dynamic> event) {
    final ws = _ws;
    if (ws == null || _closed) return;
    if (!event.containsKey('event_id')) event['event_id'] = _eventId();
    ws.add(jsonEncode(event));
  }

  void _sendSessionCreate() {
    final instructions = [
      if (botName.isNotEmpty) '你的名字是$botName。',
      if (systemRole.trim().isNotEmpty) systemRole.trim(),
      if (speakingStyle.trim().isNotEmpty) speakingStyle.trim(),
    ].join('\n');
    _sendJson({
      'type': 'session.create',
      'session': {
        'model': model.isEmpty ? '1.3.0.0' : model,
        'instructions': instructions,
        'audio': {
          'input': {
            'format': {'type': 'pcm', 'rate': 16000},
          },
          'output': {
            'format': {'type': 'pcm_s16le', 'rate': 24000},
            'voice': speaker.isEmpty ? 'zh_female_vv_jupiter_bigtts' : speaker,
            'speed': 0,
            'loudness': 0,
          },
        },
      },
    });
  }

  void addAudio(Uint8List data) {
    if (_closed || !_sessionReady || _muted || data.isEmpty) return;
    _audioQueue.addAll(data);
    while (_audioQueue.length >= 640) {
      final chunk = Uint8List.fromList(_audioQueue.sublist(0, 640));
      _audioQueue.removeRange(0, 640);
      _sendJson({
        'type': 'input_audio_buffer.append',
        'audio': base64Encode(chunk),
      });
    }
  }

  void clearAudioQueue() {
    _audioQueue.clear();
  }

  void setMuted(bool muted) {
    if (_muted == muted) return;
    _muted = muted;
    _audioQueue.clear();
    if (!_sessionReady) return;
    _sendJson({'type': muted ? 'input_audio_mute.commit' : 'input_audio_unmute.commit'});
    if (muted) stopPlayback();
  }

  Future<void> stopPlayback() async {
    _playing = false;
    if (_sessionReady && !_closed) {
      try { _sendJson({'type': 'response.cancel'}); } catch (_) {}
    }
    try { await _channel.invokeMethod('stopAudioStream'); } catch (_) {}
  }

  Future<void> close() async {
    if (_closed) return;
    _closed = true;
    _sessionReady = false;
    try {
      if (_ws != null) _sendJson({'type': 'session.close'});
    } catch (_) {}
    await stopPlayback();
    try { await _sub?.cancel(); } catch (_) {}
    try { await _ws?.close(); } catch (_) {}
    _ws = null;
    _sub = null;
  }

  void _fail(String msg) {
    if (_closed) return;
    onError?.call(msg);
    if (!_sessReady.isCompleted) _sessReady.completeError(StateError(msg));
  }

  void _onMessage(dynamic raw) {
    if (_closed) return;
    String text;
    if (raw is String) {
      text = raw;
    } else if (raw is List<int>) {
      text = utf8.decode(raw, allowMalformed: true);
    } else {
      return;
    }
    dynamic data;
    try {
      data = jsonDecode(text);
    } catch (_) {
      return;
    }
    if (data is! Map) return;
    _handleEvent(data);
  }

  void _handleEvent(Map data) {
    final type = (data['type'] ?? '').toString();
    switch (type) {
      case 'session.created':
        if (!_sessReady.isCompleted) _sessReady.complete();
        _startPlayback();
        break;
      case 'session.closed':
        if (!_closed) onState?.call('disconnected');
        break;
      case 'response.created':
        _playing = true;
        onState?.call('speaking');
        break;
      case 'response.canceled':
        _playing = false;
        try { _channel.invokeMethod('stopAudioStream'); } catch (_) {}
        onState?.call('listening');
        break;
      case 'response.done':
        _playing = false;
        onState?.call('listening');
        break;
      case 'conversation.item.input_audio_transcription.started':
        onState?.call('listening');
        break;
      case 'conversation.item.input_audio_transcription.delta':
        final txt = (data['delta'] ?? data['text'] ?? '').toString().trim();
        if (txt.isNotEmpty) onUserText?.call(txt, true);
        break;
      case 'conversation.item.input_audio_transcription.completed':
        final txt = (data['transcript'] ?? data['text'] ?? data['delta'] ?? '').toString().trim();
        if (txt.isNotEmpty) onUserText?.call(txt, false);
        onState?.call('thinking');
        break;
      case 'conversation.item.input_audio_transcription.failed':
        onError?.call('实时识别失败：${data['error'] ?? data['message'] ?? ''}');
        break;
      case 'response.output_text.delta':
        final rid = (data['item_id'] ?? data['response_id'] ?? 'reply').toString();
        final piece = (data['delta'] ?? data['text'] ?? '').toString();
        if (piece.isNotEmpty) {
          final prev = _replyText[rid] ?? '';
          final full = (data['delta'] != null) ? (prev + piece) : piece;
          _replyText[rid] = full;
          final isNew = !_seenReplies.contains(rid);
          _seenReplies.add(rid);
          onAssistantText?.call(rid, full, isNew);
        }
        break;
      case 'response.output_text.done':
        final rid = (data['item_id'] ?? data['response_id'] ?? 'reply').toString();
        final full = (data['text'] ?? _replyText[rid] ?? '').toString();
        if (full.isNotEmpty) {
          final isNew = !_seenReplies.contains(rid);
          _replyText[rid] = full;
          _seenReplies.add(rid);
          onAssistantText?.call(rid, full, isNew);
        }
        break;
      case 'response.output_audio.started':
        _playing = true;
        onState?.call('speaking');
        break;
      case 'response.output_audio.delta':
        _playing = true;
        final b64 = (data['delta'] ?? data['audio'] ?? '').toString();
        if (b64.isNotEmpty) {
          try { _writeAudio(base64Decode(b64)); } catch (_) {}
        }
        break;
      case 'response.output_audio.done':
        break;
      case 'error':
        final err = data['error'];
        final msg = err is Map ? (err['message'] ?? err.toString()) : (data['message'] ?? err ?? data.toString());
        _fail('实时服务错误：$msg');
        break;
      default:
        break;
    }
  }

  Future<void> _startPlayback() async {
    try {
      await _channel.invokeMethod('startAudioStream', {'sampleRate': 24000});
    } catch (_) {}
  }

  void _writeAudio(Uint8List data) {
    _channel.invokeMethod('writeAudioStream', {'data': data}).catchError((_) {});
  }
}
