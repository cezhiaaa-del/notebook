import 'dart:convert';
import 'dart:io';
import 'package:flutter/services.dart';

/// 桌面小组件状态卡数据源：状态来自应用真实在做的事。
class WidgetCard {
  static const MethodChannel _ch = MethodChannel('lunelay/native');
  static String? _dir;
  static String _name = 'Lunelay';
  static String _text = '点一下，回到对话';
  static String _msgTime = '';
  static String _status = '在线';
  static String _kind = 'online';
  static int _statusTime = DateTime.now().millisecondsSinceEpoch;
  static int _focusEndAt = 0;
  static int _focusPaused = 0;

  static Future<void> attach(String chatDir) async {
    _dir = chatDir;
    try {
      final f = File('$chatDir/widget.json');
      if (await f.exists()) {
        final v = jsonDecode(await f.readAsString());
        if (v is Map) {
          _name = (v['name'] ?? _name).toString();
          _text = (v['text'] ?? _text).toString();
          _msgTime = (v['time'] ?? _msgTime).toString();
          _status = (v['status'] ?? _status).toString();
          _kind = (v['kind'] ?? _kind).toString();
          if (v['statusTime'] is num) _statusTime = (v['statusTime'] as num).toInt();
          if (v['focusEndAt'] is num) _focusEndAt = (v['focusEndAt'] as num).toInt();
          if (v['focusPaused'] is num) _focusPaused = (v['focusPaused'] as num).toInt();
        }
      }
    } catch (_) {}
  }

  static Future<void> _write() async {
    final d = _dir;
    if (d == null) return;
    try {
      await File('$d/widget.json').writeAsString(
        jsonEncode(<String, dynamic>{
          'name': _name,
          'text': _text,
          'time': _msgTime,
          'status': _status,
          'kind': _kind,
          'statusTime': _statusTime,
          'focusEndAt': _focusEndAt,
          'focusPaused': _focusPaused,
        }),
        flush: true,
      );
    } catch (_) {}
    try {
      await _ch.invokeMethod('updateWidget');
    } catch (_) {}
  }

  /// 有新消息时更新名字 / 最后一条消息。
  static Future<void> setMessage(String name, String text, String time) async {
    _name = name;
    _text = text;
    _msgTime = time;
    await _write();
  }

  /// kind: online（绿）/ busy（黄）/ offline（灰）
  static Future<void> setStatus(String status, String kind) async {
    _status = status;
    _kind = kind;
    _statusTime = DateTime.now().millisecondsSinceEpoch;
    await _write();
  }

  static Future<void> goOnline() => setStatus('在线', 'online');

  /// 应用退到后台：显示「xx:xx 在线过」。
  static Future<void> goOffline() async {
    _status = '在线';
    _kind = 'offline';
    _statusTime = DateTime.now().millisecondsSinceEpoch;
    await _write();
  }

  /// 前台闲置时切到「发呆中」（仅在真正在线、不在忙时）。
  static Future<void> goIdle() async {
    if (_kind != 'online' || _status != '在线') return;
    await setStatus('发呆中', 'online');
  }

  static String _fmtLeft(int ms) {
    final total = (ms / 1000).ceil();
    final m = total ~/ 60;
    final s2 = total % 60;
    return '${m.toString().padLeft(2, '0')}:${s2.toString().padLeft(2, '0')}';
  }
  static Future<void> setFocus(int endAt) async {
    _focusEndAt = endAt;
    _focusPaused = 0;
    final left = endAt - DateTime.now().millisecondsSinceEpoch;
    _status = '一起专注中 · ${_fmtLeft(left < 0 ? 0 : left)}';
    _kind = 'busy';
    _statusTime = DateTime.now().millisecondsSinceEpoch;
    await _write();
  }
  static Future<void> setFocusPaused() async {
    _focusEndAt = 0;
    _focusPaused = 1;
    _status = '一起专注已暂停';
    _kind = 'busy';
    _statusTime = DateTime.now().millisecondsSinceEpoch;
    await _write();
  }
  static Future<void> clearFocus() async {
    _focusEndAt = 0;
    _focusPaused = 0;
    _status = '在线';
    _kind = 'online';
    _statusTime = DateTime.now().millisecondsSinceEpoch;
    await _write();
  }
}
