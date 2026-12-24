import 'dart:convert';
import 'package:flutter/services.dart';

/// 系统通知（对齐旧插件 notify-io）：
/// 通道 chat_message，点了打开聊天页。
class NotifyService {
  static const MethodChannel _ch = MethodChannel('lunelay/native');

  /// 请求 Android 13+ 的通知权限（旧页面首次启动也会弹）。
  static Future<bool> ensurePermission() async {
    try {
      final v = await _ch.invokeMethod<bool>('ensureNotifyPermission');
      return v == true;
    } catch (_) {
      return false;
    }
  }

  static Future<bool> hasPermission() async {
    try {
      final v = await _ch.invokeMethod<bool>('hasNotifyPermission');
      return v == true;
    } catch (_) {
      return false;
    }
  }

  /// 弹一条消息通知。预览关掉时只写「发来一条消息」。
  static Future<void> notifyReply({
    required Map<String, dynamic> settings,
    required String title,
    required String text,
    String avatar = '',
  }) async {
    if (settings['notifyOn'] == false) return;
    final preview = settings['notifyPreview'] != false;
    final body0 = _cleanText(text);
    var body = preview ? body0 : '发来一条消息';
    if (body.isEmpty) body = '发来一条消息';
    if (body.length > 160) body = '${body.substring(0, 160)}…';
    try {
      await _ch.invokeMethod('notify', <String, dynamic>{
        'id': 9801,
        'title': title,
        'body': body,
        'avatar': avatar,
      });
    } catch (_) {}
  }

  /// 回到前台时把通知撤掉。
  static Future<void> cancel() async {
    try {
      await _ch.invokeMethod('cancelNotify');
    } catch (_) {}
  }

  static String _cleanText(String raw) {
    var t = raw;
    t = t.replaceAll(RegExp(r'\[\s*(?:用户发了语音|语音|表情)[:：]?[^\]]*\]'), ' ');
    t = t.replaceAll(RegExp(r'\[[^\[\]\n]{1,40}\]'), ' ');
    t = t.replaceAll(RegExp(r'\s+'), ' ').trim();
    return t;
  }
}
