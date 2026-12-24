import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'chat_store.dart';

/// 表情选择面板：以底部弹窗形式打开，不占全屏，方便一边看聊天一边挑。
class StickerSheet extends StatefulWidget {
  final ChatStore store;

  /// 选中一张表情时回调（由聊天页写入历史并触发回复）。
  final void Function(Map<String, dynamic> sticker) onPick;

  const StickerSheet({super.key, required this.store, required this.onPick});

  @override
  State<StickerSheet> createState() => _StickerSheetState();
}

class _StickerSheetState extends State<StickerSheet> {
  String _tab = '全部';

  List<Map<String, dynamic>> get _list {
    final all = widget.store.stickers;
    if (_tab == '全部') return all;
    if (_tab == '最近') {
      final used = all.where((x) => ((x['lastUse'] ?? 0) as num) > 0).toList();
      used.sort((a, b) => ((b['lastUse'] ?? 0) as num).compareTo((a['lastUse'] ?? 0) as num));
      return used;
    }
    if (_tab == '收藏') return all.where((x) => x['fav'] == true).toList();
    return all.where((x) => (x['group'] ?? '未分类').toString() == _tab).toList();
  }

  Future<void> _add() async {
    if (widget.store.stickers.length >= 300) {
      _toast('表情包最多 300 张，先删一些吧');
      return;
    }
    XFile? x;
    try {
      x = await ImagePicker().pickImage(source: ImageSource.gallery, maxWidth: 480, imageQuality: 82);
    } catch (_) {
      _toast('选图失败');
      return;
    }
    if (x == null) return;
    final bytes = await x.readAsBytes();
    final isGif = x.name.toLowerCase().endsWith('.gif') || (x.mimeType ?? '').contains('gif');
    final mime = isGif ? 'image/gif' : (x.mimeType ?? 'image/jpeg');
    final dataUrl = 'data:$mime;base64,${base64Encode(bytes)}';
    if (!mounted) return;
    final nameCtl = TextEditingController(text: x.name.replaceAll(RegExp(r'\.[a-zA-Z0-9]+$'), ''));
    final tagCtl = TextEditingController();
    String group = widget.store.stickerGroups.contains(_tab) ? _tab : '未分类';
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) => AlertDialog(
          title: const Text('添加表情'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                ClipRRect(borderRadius: BorderRadius.circular(10), child: Image.memory(bytes, height: 110, fit: BoxFit.contain)),
                const SizedBox(height: 12),
                TextField(controller: nameCtl, decoration: const InputDecoration(labelText: '名字（如：无语猫）')),
                TextField(controller: tagCtl, decoration: const InputDecoration(labelText: '情绪标签（如：无语/嫌弃）')),
                const SizedBox(height: 8),
                DropdownButtonFormField<String>(
                  value: group,
                  decoration: const InputDecoration(labelText: '分组'),
                  items: widget.store.stickerGroups.map((g) => DropdownMenuItem(value: g, child: Text(g))).toList(),
                  onChanged: (v) => setS(() => group = v ?? '未分类'),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('添加')),
          ],
        ),
      ),
    );
    if (ok != true) return;
    final name = nameCtl.text.trim();
    if (name.isEmpty) {
      _toast('名字不能为空');
      return;
    }
    if (!widget.store.stickerGroups.contains(group)) widget.store.stickerGroups.add(group);
    setState(() {
      widget.store.stickers.add({
        'name': name,
        'tag': tagCtl.text.trim(),
        'group': group,
        'fav': false,
        'lastUse': 0,
        'data': dataUrl,
      });
    });
    await widget.store.saveStickers();
  }

  Future<void> _edit(int index) async {
    final st = widget.store.stickers[index];
    final nameCtl = TextEditingController(text: (st['name'] ?? '').toString());
    final tagCtl = TextEditingController(text: (st['tag'] ?? '').toString());
    String group = (st['group'] ?? '未分类').toString();
    bool fav = st['fav'] == true;
    final act = await showDialog<String>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) => AlertDialog(
          title: Text('编辑「${st['name'] ?? ''}」'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(controller: nameCtl, decoration: const InputDecoration(labelText: '名字')),
                TextField(controller: tagCtl, decoration: const InputDecoration(labelText: '标签')),
                const SizedBox(height: 8),
                DropdownButtonFormField<String>(
                  value: widget.store.stickerGroups.contains(group) ? group : '未分类',
                  decoration: const InputDecoration(labelText: '分组'),
                  items: widget.store.stickerGroups.map((g) => DropdownMenuItem(value: g, child: Text(g))).toList(),
                  onChanged: (v) => setS(() => group = v ?? '未分类'),
                ),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('收藏'),
                  value: fav,
                  onChanged: (v) => setS(() => fav = v),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, 'delete'), child: const Text('删除', style: TextStyle(color: Color(0xFF9A3F32)))),
            TextButton(onPressed: () => Navigator.pop(ctx, 'cancel'), child: const Text('取消')),
            FilledButton(onPressed: () => Navigator.pop(ctx, 'save'), child: const Text('保存')),
          ],
        ),
      ),
    );
    if (act == 'delete') {
      setState(() => widget.store.stickers.removeAt(index));
      await widget.store.saveStickers();
      return;
    }
    if (act != 'save') return;
    st['name'] = nameCtl.text.trim().isEmpty ? st['name'] : nameCtl.text.trim();
    st['tag'] = tagCtl.text.trim();
    st['group'] = group;
    st['fav'] = fav;
    setState(() {});
    await widget.store.saveStickers();
  }

  void _toast(String s) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(s), duration: const Duration(milliseconds: 1200), behavior: SnackBarBehavior.floating),
    );
  }

  @override
  Widget build(BuildContext context) {
    final tabs = <String>['全部', '最近', '收藏', ...widget.store.stickerGroups];
    final list = _list;
    final maxH = MediaQuery.of(context).size.height * 0.46;
    return SizedBox(
      height: maxH,
      child: Column(
        children: [
          const SizedBox(height: 8),
          Container(
            width: 36,
            height: 4,
            decoration: BoxDecoration(color: const Color(0x333A342D), borderRadius: BorderRadius.circular(2)),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 8, 6, 0),
            child: Row(
              children: [
                const Text('表情包', style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w600, color: Color(0xFF3A342D))),
                const Spacer(),
                TextButton.icon(
                  onPressed: _add,
                  style: TextButton.styleFrom(foregroundColor: const Color(0xFF6A625A), padding: const EdgeInsets.symmetric(horizontal: 8)),
                  icon: const Icon(Icons.add_rounded, size: 18),
                  label: const Text('添加', style: TextStyle(fontSize: 13)),
                ),
              ],
            ),
          ),
          SizedBox(
            height: 40,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
              itemCount: tabs.length,
              separatorBuilder: (_, __) => const SizedBox(width: 6),
              itemBuilder: (context, i) {
                final t = tabs[i];
                final on = t == _tab;
                return GestureDetector(
                  onTap: () => setState(() => _tab = t),
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 12),
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: on ? const Color(0xFF8A7A66) : const Color(0xFFFFFBF5),
                      borderRadius: BorderRadius.circular(13),
                      border: Border.all(color: const Color(0x1F3A342D)),
                    ),
                    child: Text(t, style: TextStyle(fontSize: 12.5, color: on ? Colors.white : const Color(0xFF6A625A))),
                  ),
                );
              },
            ),
          ),
          Expanded(
            child: list.isEmpty
                ? Center(
                    child: Text(
                      _tab == '最近'
                          ? '还没有用过的表情'
                          : _tab == '收藏'
                              ? '还没有收藏的表情'
                              : '这个分组还没有表情，点右上角添加',
                      style: const TextStyle(fontSize: 13, color: Color(0xFF8A8078)),
                    ),
                  )
                : GridView.builder(
                    padding: const EdgeInsets.fromLTRB(12, 6, 12, 16),
                    gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                      crossAxisCount: 5,
                      mainAxisSpacing: 8,
                      crossAxisSpacing: 8,
                      childAspectRatio: 1,
                    ),
                    itemCount: list.length,
                    itemBuilder: (context, i) {
                      final st = list[i];
                      final realIndex = widget.store.stickers.indexOf(st);
                      return GestureDetector(
                        onTap: () {
                          st['lastUse'] = DateTime.now().millisecondsSinceEpoch;
                          widget.store.saveStickers();
                          Navigator.of(context).pop();
                          widget.onPick(st);
                        },
                        onLongPress: realIndex >= 0 ? () => _edit(realIndex) : null,
                        child: Container(
                          decoration: BoxDecoration(
                            color: const Color(0xFFFFFBF5),
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: const Color(0x143A342D)),
                          ),
                          clipBehavior: Clip.antiAlias,
                          child: Stack(
                            fit: StackFit.expand,
                            children: [
                              Padding(
                                padding: const EdgeInsets.fromLTRB(2, 2, 2, 17),
                                child: stickerImage((st['data'] ?? '').toString()),
                              ),
                              Positioned(
                                left: 0,
                                right: 0,
                                bottom: 0,
                                child: Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 3, vertical: 2),
                                  decoration: BoxDecoration(
                                    color: const Color(0x59000000),
                                    borderRadius: const BorderRadius.vertical(bottom: Radius.circular(10)),
                                  ),
                                  child: Text(
                                    (st['name'] ?? '').toString(),
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    textAlign: TextAlign.center,
                                    style: const TextStyle(fontSize: 9, color: Colors.white, height: 1.1),
                                  ),
                                ),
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

Widget stickerImage(String dataUrl) {
  if (dataUrl.startsWith('data:')) {
    try {
      final i = dataUrl.indexOf(',');
      final bytes = base64Decode(i >= 0 ? dataUrl.substring(i + 1) : dataUrl);
      return Image.memory(bytes, fit: BoxFit.contain, gaplessPlayback: true);
    } catch (_) {}
  }
  return const Icon(Icons.broken_image_outlined, color: Color(0xFF9A9188));
}
