import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:webview_flutter/webview_flutter.dart';

class OldPagesPage extends StatefulWidget {
  final String baseDir;
  final bool openMusic;
  const OldPagesPage({super.key, required this.baseDir, this.openMusic = false});

  @override
  State<OldPagesPage> createState() => _OldPagesPageState();
}

class _OldPagesPageState extends State<OldPagesPage> {
  late final WebViewController _controller;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(const Color(0xFFF6F4F1))
      ..addJavaScriptChannel('NativeFS', onMessageReceived: _onFsMessage)
      ..setNavigationDelegate(NavigationDelegate(
        onPageFinished: (_) async {
          if (widget.openMusic) {
            await Future<void>.delayed(const Duration(milliseconds: 450));
            try { await _controller.runJavaScript('if (window.MUSIC) window.MUSIC.open();'); } catch (_) {}
          }
          if (mounted) setState(() => _loading = false);
        },
        onWebResourceError: (e) {
          if (e.isForMainFrame == true && mounted) {
            setState(() {
              _loading = false;
              _error = '旧页面加载失败：${e.description}';
            });
          }
        },
      ))
      ..loadFlutterAsset('assets/www/index.html');
  }

  String? _safePath(String rel) {
    if (widget.baseDir.isEmpty) return null;
    final normalized = rel.replaceAll('\\', '/');
    if (normalized.contains('..')) return null;
    final clean = normalized.startsWith('/') ? normalized.substring(1) : normalized;
    return '${widget.baseDir}/$clean';
  }

  Future<void> _onFsMessage(JavaScriptMessage message) async {
    String id = '';
    try {
      final req = jsonDecode(message.message);
      if (req is! Map) return;
      id = (req['id'] ?? '').toString();
      final op = (req['op'] ?? '').toString();
      final path = (req['path'] ?? '').toString();
      final full = _safePath(path);
      if (full == null) throw StateError('bad path');
      dynamic result;
      switch (op) {
        case 'read':
          result = await File(full).readAsString();
          break;
        case 'readBytes':
          result = base64Encode(await File(full).readAsBytes());
          break;
        case 'write':
          final f = File(full);
          await f.parent.create(recursive: true);
          await f.writeAsString((req['data'] ?? '').toString(), flush: true);
          result = null;
          break;
        case 'append':
          final f = File(full);
          await f.parent.create(recursive: true);
          await f.writeAsString((req['data'] ?? '').toString(), mode: FileMode.append, flush: true);
          result = null;
          break;
        case 'mkdir':
          await Directory(full).create(recursive: true);
          result = null;
          break;
        case 'readdir':
          final items = <Map<String, dynamic>>[];
          final dir = Directory(full);
          if (await dir.exists()) {
            await for (final e in dir.list(followLinks: false)) {
              final name = e.path.split('/').last;
              final st = await e.stat();
              items.add({
                'name': name,
                'type': st.type == FileSystemEntityType.directory ? 'directory' : 'file',
                'size': st.size,
                'mtime': st.modified.millisecondsSinceEpoch,
              });
            }
          }
          result = items;
          break;
        case 'stat':
          final st = await FileSystemEntity.type(full) == FileSystemEntityType.notFound
              ? null
              : await FileStat.stat(full);
          result = st == null
              ? null
              : {
                  'type': st.type == FileSystemEntityType.directory ? 'directory' : 'file',
                  'size': st.size,
                  'mtime': st.modified.millisecondsSinceEpoch,
                };
          break;
        case 'delete':
          final t = await FileSystemEntity.type(full);
          if (t == FileSystemEntityType.directory) {
            await Directory(full).delete(recursive: true);
          } else if (t != FileSystemEntityType.notFound) {
            await File(full).delete();
          }
          result = null;
          break;
        default:
          throw StateError('unknown op $op');
      }
      await _controller.runJavaScript('window.__fsResolve(${jsonEncode(id)}, true, ${jsonEncode(result)});');
    } catch (e) {
      try {
        await _controller.runJavaScript('window.__fsResolve(${jsonEncode(id)}, false, ${jsonEncode(e.toString())});');
      } catch (_) {}
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        backgroundColor: const Color(0xFFF6F4F1),
        surfaceTintColor: Colors.transparent,
        title: const Text('旧页面', style: TextStyle(fontSize: 17, color: Color(0xFF3A342D))),
      ),
      body: Stack(
        children: [
          WebViewWidget(controller: _controller),
          if (_loading) const Center(child: CircularProgressIndicator(strokeWidth: 2)),
          if (_error != null)
            Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Text(_error!, textAlign: TextAlign.center, style: const TextStyle(color: Color(0xFF9A3F32), height: 1.6)),
              ),
            ),
        ],
      ),
    );
  }
}
