import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'chat_store.dart';
import 'theme.dart';

class ChatSearchPage extends StatefulWidget {
  final ChatStore store;
  const ChatSearchPage({super.key, required this.store});

  @override
  State<ChatSearchPage> createState() => _ChatSearchPageState();
}

class _Hit {
  final int index;
  final bool isUser;
  final String text;
  final dynamic time;
  const _Hit(this.index, this.isUser, this.text, this.time);
}

class _ChatSearchPageState extends State<ChatSearchPage> {
  final _ctrl = TextEditingController();
  String _q = '';
  final Set<int> _sel = <int>{};
  bool get _selectMode => _sel.isNotEmpty;

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  String _fmtTime(dynamic t) {
    if (t is! num) return '';
    final d = DateTime.fromMillisecondsSinceEpoch(t.toInt());
    String two(int n) => n.toString().padLeft(2, '0');
    return '${d.year}/${two(d.month)}/${two(d.day)} ${two(d.hour)}:${two(d.minute)}';
  }

  List<_Hit> _search() {
    final q = _q.trim().toLowerCase();
    if (q.isEmpty) return <_Hit>[];
    final out = <_Hit>[];
    final hist = widget.store.history;
    for (var i = 0; i < hist.length; i++) {
      final m = hist[i];
      if (m['note'] == true) continue;
      final text = ChatStore.plainContent(m['content']);
      if (text.toLowerCase().contains(q)) {
        out.add(_Hit(i, m['role'] == 'user', text, m['t']));
      }
    }
    return out.reversed.toList();
  }

  String _snippet(String text, String q) {
    final lower = text.toLowerCase();
    final ql = q.toLowerCase();
    final idx = lower.indexOf(ql);
    if (idx < 0) {
      final t = text.replaceAll('\n', ' ');
      return t.length > 60 ? '${t.substring(0, 60)}…' : t;
    }
    var s = idx - 16;
    if (s < 0) s = 0;
    var e = idx + ql.length + 44;
    if (e > text.length) e = text.length;
    var out = text.substring(s, e).replaceAll('\n', ' ');
    if (s > 0) out = '…$out';
    if (e < text.length) out = '$out…';
    return out;
  }

  List<TextSpan> _hl(String text, String q, TextStyle base, AppTheme theme) {
    final lower = text.toLowerCase();
    final ql = q.toLowerCase();
    final spans = <TextSpan>[];
    var start = 0;
    while (true) {
      final idx = lower.indexOf(ql, start);
      if (idx < 0) {
        if (start < text.length) spans.add(TextSpan(text: text.substring(start), style: base));
        break;
      }
      if (idx > start) spans.add(TextSpan(text: text.substring(start, idx), style: base));
      spans.add(TextSpan(
        text: text.substring(idx, idx + ql.length),
        style: base.copyWith(
          color: theme.accent,
          fontWeight: FontWeight.w700,
          backgroundColor: theme.accent.withValues(alpha: 0.14),
        ),
      ));
      start = idx + ql.length;
    }
    return spans;
  }

  void _showFull(_Hit hit, AppTheme theme) {
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: theme.paper2,
      isScrollControlled: true,
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(18, 16, 18, 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Text(hit.isUser ? widget.store.displayMe() : widget.store.displayHe(),
                      style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: theme.accent)),
                  const SizedBox(width: 8),
                  Text(_fmtTime(hit.time), style: TextStyle(fontSize: 11, color: theme.soft)),
                  const Spacer(),
                  GestureDetector(
                    onTap: () async {
                      await Clipboard.setData(ClipboardData(text: hit.text));
                      if (ctx.mounted) Navigator.pop(ctx);
                      if (mounted) {
                        ScaffoldMessenger.of(context).showSnackBar(
                          const SnackBar(content: Text('已复制'), duration: Duration(milliseconds: 900), behavior: SnackBarBehavior.floating),
                        );
                      }
                    },
                    child: Icon(Icons.copy_rounded, size: 19, color: theme.accent),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              ConstrainedBox(
                constraints: BoxConstraints(maxHeight: MediaQuery.of(ctx).size.height * 0.55),
                child: SingleChildScrollView(
                  child: Text.rich(
                    TextSpan(children: _hl(hit.text, _q.trim(), TextStyle(fontSize: 14.5, height: 1.55, color: theme.ink), theme)),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _toggleSel(int idx) {
    setState(() {
      if (_sel.contains(idx)) {
        _sel.remove(idx);
      } else {
        _sel.add(idx);
      }
    });
  }
  Future<void> _deleteSelected() async {
    final theme = AppTheme.of((widget.store.settings['theme'] ?? 'day').toString());
    final n = _sel.length;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: theme.paper2,
        title: Text('删除选中的 $n 条消息？', style: TextStyle(fontSize: 16, color: theme.ink)),
        content: Text('删除后无法恢复', style: TextStyle(fontSize: 13, color: theme.soft)),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
          TextButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('删除', style: TextStyle(color: Colors.red))),
        ],
      ),
    );
    if (ok != true) return;
    final idxs = _sel.toList()..sort((a, b) => b.compareTo(a));
    final hist = widget.store.history;
    for (final i in idxs) {
      if (i >= 0 && i < hist.length) hist.removeAt(i);
    }
    _sel.clear();
    await widget.store.saveHistory();
    if (mounted) {
      setState(() {});
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('已删除 $n 条'), duration: const Duration(milliseconds: 1200), behavior: SnackBarBehavior.floating),
      );
    }
  }
  @override
  Widget build(BuildContext context) {
    final theme = AppTheme.of((widget.store.settings['theme'] ?? 'day').toString());
    final hits = _search();
    final q = _q.trim();
    return Scaffold(
      backgroundColor: theme.bg,
      appBar: AppBar(
        backgroundColor: theme.bg,
        elevation: 0,
        surfaceTintColor: Colors.transparent,
        leading: IconButton(
          icon: Icon(_selectMode ? Icons.close_rounded : Icons.arrow_back_ios_new_rounded, size: 19, color: theme.ink),
          onPressed: () {
            if (_selectMode) {
              setState(() => _sel.clear());
            } else {
              Navigator.of(context).maybePop();
            }
          },
        ),
        title: Text(_selectMode ? '已选 ${_sel.length} 条' : '搜索聊天记录', style: TextStyle(fontSize: 17, color: theme.ink, fontWeight: FontWeight.w500)),
        actions: [
          if (_selectMode)
            IconButton(
              tooltip: '删除选中',
              icon: const Icon(Icons.delete_outline_rounded),
              onPressed: _deleteSelected,
            ),
        ],
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 4, 14, 8),
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 12),
              decoration: BoxDecoration(
                color: theme.paper2,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: theme.line),
              ),
              child: Row(
                children: [
                  Icon(Icons.search_rounded, size: 20, color: theme.soft),
                  const SizedBox(width: 8),
                  Expanded(
                    child: TextField(
                      controller: _ctrl,
                      autofocus: true,
                      style: TextStyle(fontSize: 15, color: theme.ink),
                      cursorColor: theme.accent,
                      decoration: InputDecoration(
                        hintText: '输入关键词…',
                        hintStyle: TextStyle(fontSize: 14, color: theme.soft.withValues(alpha: 0.7)),
                        border: InputBorder.none,
                        isDense: true,
                        contentPadding: const EdgeInsets.symmetric(vertical: 12),
                      ),
                      onChanged: (v) => setState(() => _q = v),
                    ),
                  ),
                  if (_q.isNotEmpty)
                    GestureDetector(
                      onTap: () {
                        _ctrl.clear();
                        setState(() => _q = '');
                      },
                      child: Icon(Icons.close_rounded, size: 18, color: theme.soft),
                    ),
                ],
              ),
            ),
          ),
          if (q.isNotEmpty)
            Padding(
              padding: const EdgeInsets.fromLTRB(18, 0, 18, 6),
              child: Align(
                alignment: Alignment.centerLeft,
                child: Text(_selectMode ? '点消息可多选，长按也能选' : '找到 ${hits.length} 条 · 长按可多选', style: TextStyle(fontSize: 12, color: theme.soft)),
              ),
            ),
          Expanded(
            child: q.isEmpty
                ? Center(
                    child: Text('搜搜看以前的聊天吧', style: TextStyle(fontSize: 13, color: theme.soft)),
                  )
                : hits.isEmpty
                    ? Center(
                        child: Text('没有找到相关的聊天', style: TextStyle(fontSize: 13, color: theme.soft)),
                      )
                    : ListView.separated(
                        padding: const EdgeInsets.fromLTRB(14, 0, 14, 24),
                        itemCount: hits.length,
                        separatorBuilder: (_, __) => const SizedBox(height: 8),
                        itemBuilder: (_, i) {
                          final h = hits[i];
                          final base = TextStyle(fontSize: 13.5, height: 1.5, color: theme.soft);
                          final picked = _sel.contains(h.index);
                          return GestureDetector(
                            behavior: HitTestBehavior.opaque,
                            onTap: () {
                              if (_selectMode) {
                                _toggleSel(h.index);
                              } else {
                                _showFull(h, theme);
                              }
                            },
                            onLongPress: () => _toggleSel(h.index),
                            child: Container(
                              padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
                              decoration: BoxDecoration(
                                color: theme.paper2,
                                borderRadius: BorderRadius.circular(12),
                                border: Border.all(color: picked ? theme.accent : theme.line),
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    children: [
                                      if (_selectMode) ...[
                                        Icon(picked ? Icons.check_circle_rounded : Icons.radio_button_unchecked_rounded,
                                            size: 18, color: picked ? theme.accent : theme.soft),
                                        const SizedBox(width: 6),
                                      ],
                                      Text(h.isUser ? widget.store.displayMe() : widget.store.displayHe(),
                                          style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: theme.accent)),
                                      const SizedBox(width: 8),
                                      Text(_fmtTime(h.time), style: TextStyle(fontSize: 10.5, color: theme.soft)),
                                    ],
                                  ),
                                  const SizedBox(height: 5),
                                  Text.rich(
                                    TextSpan(children: _hl(_snippet(h.text, q), q, base, theme)),
                                    maxLines: 3,
                                    overflow: TextOverflow.ellipsis,
                                  ),
                                ],
                              ),
                            ),
                          );
                        },
                      ),
          ),
        ],
      ),
    );
  }
}
