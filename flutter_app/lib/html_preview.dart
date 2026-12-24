import 'package:flutter/material.dart';
import 'package:webview_flutter/webview_flutter.dart';

class HtmlPreview extends StatefulWidget {
  final String html;
  const HtmlPreview({super.key, required this.html});

  @override
  State<HtmlPreview> createState() => _HtmlPreviewState();
}

class _HtmlPreviewState extends State<HtmlPreview> {
  late final WebViewController _controller;

  @override
  void initState() {
    super.initState();
    _controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(Colors.white);
    final src = widget.html;
    final hasLayout = src.contains('viewport');
    final head = hasLayout
        ? ''
        : '<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:12px;font-family:system-ui,-apple-system,sans-serif}</style>';
    _controller.loadHtmlString(head.isEmpty ? src : _injectHead(src, head));
  }

  static String _injectHead(String src, String head) {
    final i = src.toLowerCase().indexOf('<head>');
    if (i >= 0) return src.replaceRange(i + 6, i + 6, head);
    return '<!DOCTYPE html><html><head>$head</head><body>$src</body></html>';
  }

  @override
  Widget build(BuildContext context) {
    return WebViewWidget(controller: _controller);
  }
}
