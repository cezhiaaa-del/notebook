import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'chat_store.dart';
import 'theme.dart';

class ReminderStore {
  static const MethodChannel _ch = MethodChannel('lunelay/native');
  static const _fileName = 'reminders.json';

  static File _file(Directory root) => File('${root.path}/chat/$_fileName');

  static Future<List<Map<String, dynamic>>> load(Directory root) async {
    try {
      final f = _file(root);
      if (!await f.exists()) return <Map<String, dynamic>>[];
      final v = jsonDecode(await f.readAsString());
      if (v is List) {
        return v.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
      }
    } catch (_) {}
    return <Map<String, dynamic>>[];
  }

  static Future<void> save(Directory root, List<Map<String, dynamic>> items) async {
    await Directory('${root.path}/chat').create(recursive: true);
    await _file(root).writeAsString(jsonEncode(items), flush: true);
  }

  static Future<void> schedule(Map<String, dynamic> item) async {
    final id = (item['id'] is num) ? (item['id'] as num).toInt() : 0;
    final at = (item['at'] is num) ? (item['at'] as num).toInt() : 0;
    final repeat = (item['repeat'] ?? 'none').toString();
    final ringtone = (item['ringtoneUri'] ?? '').toString();
    final snooze = (item['snoozeMin'] is num) ? (item['snoozeMin'] as num).toInt() : 10;
    final rawDays = item['days'];
    final days = rawDays is List ? rawDays.map((e) => (e as num).toInt()).toList() : <int>[];
    final now = DateTime.now().millisecondsSinceEpoch;
    final effectiveAt = reminderNextAt(at, repeat, now, days);
    if (id == 0 || effectiveAt <= 0) return;
    final title = (item['title'] ?? '提醒').toString().trim();
    final note = (item['note'] ?? '').toString().trim();
    try {
      await _ch.invokeMethod('scheduleReminder', <String, dynamic>{
        'id': id,
        'title': title.isEmpty ? '提醒' : title,
        'body': note,
        'at': effectiveAt,
        'repeat': repeat,
        'days': days.join(','),
        'ringtone': ringtone,
        'snooze': snooze,
      });
    } catch (_) {}
  }

  static Future<void> cancel(int id) async {
    try {
      await _ch.invokeMethod('cancelReminder', <String, dynamic>{'id': id});
    } catch (_) {}
  }

  static Future<Map<String, String>?> pickRingtone() async {
    try {
      final v = await _ch.invokeMethod('pickRingtone');
      if (v is Map) {
        return {
          'uri': (v['uri'] ?? '').toString(),
          'name': (v['name'] ?? '').toString(),
        };
      }
    } catch (_) {}
    return null;
  }

  static Future<void> rescheduleAll(Directory root) async {
    final items = await load(root);
    for (final it in items) {
      if (it['done'] == true) continue;
      await schedule(it);
    }
  }
}

const List<List<String>> reminderRepeatOptions = [
  ['none', '不重复'],
  ['daily', '每天'],
  ['weekly', '每周'],
  ['monthly', '每月'],
  ['custom', '自定义'],
  ['interval', '每 N 天'],
];

String reminderRepeatLabel(String repeat) {
  for (final o in reminderRepeatOptions) {
    if (o[0] == repeat) return o[1];
  }
  return '不重复';
}

String reminderRepeatText(String repeat, List<int> days) {
  if (repeat == 'interval') {
    final n = days.isNotEmpty ? days.first : 1;
    return n <= 1 ? '每天' : '每$n天';
  }
  if (repeat == 'custom') return reminderDaysLabel(days);
  return reminderRepeatLabel(repeat);
}
String reminderDaysLabel(List<int> days) {
  const names = ['一', '二', '三', '四', '五', '六', '日'];
  final ds = days.toSet().where((d) => d >= 1 && d <= 7).toList()..sort();
  if (ds.isEmpty) return '自定义';
  if (ds.length == 7) return '每天';
  if (ds.length == 5 && ds.every((d) => d <= 5)) return '工作日';
  if (ds.length == 2 && ds.contains(6) && ds.contains(7)) return '周末';
  return '周${ds.map((d) => names[d - 1]).join('、')}';
}

int reminderNextAt(int at, String repeat, int now, [List<int>? days]) {
  if (at <= 0) return 0;
  if (repeat == 'none' || repeat.isEmpty) return at > now ? at : 0;
  final d = DateTime.fromMillisecondsSinceEpoch(at);
  var cur = d;
  var guard = 0;
  if (repeat == 'interval') {
    var n = (days != null && days.isNotEmpty) ? days.first : 1;
    if (n < 1) n = 1;
    if (n > 365) n = 365;
    while (cur.millisecondsSinceEpoch <= now && guard < 5000) {
      guard++;
      cur = DateTime(cur.year, cur.month, cur.day + n, cur.hour, cur.minute);
    }
    return cur.millisecondsSinceEpoch > now ? cur.millisecondsSinceEpoch : 0;
  }
  if (repeat == 'custom') {
    final ds = (days ?? <int>[]).toSet();
    if (ds.isEmpty) return 0;
    while (cur.millisecondsSinceEpoch <= now && guard < 5000) {
      guard++;
      cur = DateTime(cur.year, cur.month, cur.day + 1, cur.hour, cur.minute);
    }
    while (!ds.contains(cur.weekday) && guard < 5014) {
      guard++;
      cur = DateTime(cur.year, cur.month, cur.day + 1, cur.hour, cur.minute);
    }
    return cur.millisecondsSinceEpoch > now ? cur.millisecondsSinceEpoch : 0;
  }
  while (cur.millisecondsSinceEpoch <= now && guard < 5000) {
    guard++;
    if (repeat == 'daily') {
      cur = DateTime(cur.year, cur.month, cur.day + 1, cur.hour, cur.minute);
    } else if (repeat == 'weekly') {
      cur = DateTime(cur.year, cur.month, cur.day + 7, cur.hour, cur.minute);
    } else if (repeat == 'monthly') {
      cur = DateTime(cur.year, cur.month + 1, cur.day, cur.hour, cur.minute);
    } else {
      return 0;
    }
  }
  return cur.millisecondsSinceEpoch > now ? cur.millisecondsSinceEpoch : 0;
}

String _two(int n) => n.toString().padLeft(2, '0');

String fmtReminderTime(int ms, {bool weekday = true}) {
  final d = DateTime.fromMillisecondsSinceEpoch(ms);
  const w = ['一', '二', '三', '四', '五', '六', '日'];
  return '${d.month}月${d.day}日${weekday ? ' 周${w[d.weekday - 1]}' : ''} ${_two(d.hour)}:${_two(d.minute)}';
}

class RemindersPage extends StatefulWidget {
  final ChatStore store;
  const RemindersPage({super.key, required this.store});
  @override
  State<RemindersPage> createState() => _RemindersPageState();
}

class _RemindersPageState extends State<RemindersPage> {
  List<Map<String, dynamic>> _items = <Map<String, dynamic>>[];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final root = widget.store.root;
    if (root == null) {
      setState(() => _loading = false);
      return;
    }
    final items = await ReminderStore.load(root);
    await ReminderStore.rescheduleAll(root);
    if (!mounted) return;
    setState(() {
      _items = items;
      _loading = false;
    });
  }

  Future<void> _save() async {
    final root = widget.store.root;
    if (root != null) await ReminderStore.save(root, _items);
  }

  Future<void> _add() => _openSheet(null);

  Future<void> _edit(Map<String, dynamic> item) => _openSheet(item);

  Future<void> _openSheet(Map<String, dynamic>? editing) async {
    final res = await showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      isScrollControlled: true,
      backgroundColor: AppTheme.of((widget.store.settings['theme'] ?? 'day').toString()).paper2,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(18))),
      builder: (_) => _ReminderEditSheet(initial: editing),
    );
    if (res == null) return;
    final root = widget.store.root;
    if (root == null) return;
    if (editing == null) {
      final id = (DateTime.now().millisecondsSinceEpoch % 1000000) + 100;
      final item = <String, dynamic>{
        'id': id,
        'title': res['title'],
        'note': res['note'],
        'at': res['at'],
        'repeat': res['repeat'] ?? 'none',
        'days': res['days'] ?? <int>[],
        'ringtoneUri': res['ringtoneUri'] ?? '',
        'ringtoneName': res['ringtoneName'] ?? '',
        'snoozeMin': res['snoozeMin'] ?? 10,
        'done': false,
        'createdAt': DateTime.now().millisecondsSinceEpoch,
      };
      _items.add(item);
      _sort();
      await _save();
      await ReminderStore.schedule(item);
    } else {
      final id = (editing['id'] as num).toInt();
      await ReminderStore.cancel(id);
      editing['title'] = res['title'];
      editing['note'] = res['note'];
      editing['at'] = res['at'];
      editing['repeat'] = res['repeat'] ?? 'none';
      editing['days'] = res['days'] ?? <int>[];
      editing['ringtoneUri'] = res['ringtoneUri'] ?? '';
      editing['ringtoneName'] = res['ringtoneName'] ?? '';
      editing['snoozeMin'] = res['snoozeMin'] ?? 10;
      _sort();
      await _save();
      if (editing['done'] != true) await ReminderStore.schedule(editing);
    }
    if (mounted) setState(() {});
  }

  void _sort() {
    _items.sort((a, b) {
      final ad = a['done'] == true ? 1 : 0;
      final bd = b['done'] == true ? 1 : 0;
      if (ad != bd) return ad.compareTo(bd);
      return ((a['at'] ?? 0) as num).compareTo((b['at'] ?? 0) as num);
    });
  }

  Future<void> _toggle(Map<String, dynamic> item) async {
    final id = (item['id'] as num).toInt();
    final nowDone = item['done'] != true;
    item['done'] = nowDone;
    if (nowDone) {
      await ReminderStore.cancel(id);
    } else {
      final at = (item['at'] is num) ? (item['at'] as num).toInt() : 0;
      if (at > DateTime.now().millisecondsSinceEpoch) await ReminderStore.schedule(item);
    }
    _sort();
    await _save();
    if (mounted) setState(() {});
  }

  Future<void> _delete(Map<String, dynamic> item) async {
    final id = (item['id'] as num).toInt();
    await ReminderStore.cancel(id);
    _items.remove(item);
    await _save();
    if (mounted) setState(() {});
  }

  bool _occursOn(Map<String, dynamic> it, DateTime day) {
    final at = (it['at'] is num) ? (it['at'] as num).toInt() : 0;
    if (at <= 0) return false;
    final d0 = DateTime.fromMillisecondsSinceEpoch(at);
    final repeat = (it['repeat'] ?? 'none').toString();
    final target = DateTime(day.year, day.month, day.day);
    final start = DateTime(d0.year, d0.month, d0.day);
    if (target.isBefore(start)) return false;
    if (repeat == 'none') return target == start;
    if (repeat == 'daily') return true;
    if (repeat == 'weekly') return target.weekday == start.weekday;
    if (repeat == 'monthly') return target.day == start.day;
    if (repeat == 'interval') {
      final raw = it['days'];
      final n = (raw is List && raw.isNotEmpty) ? (raw.first as num).toInt() : 1;
      final step = n < 1 ? 1 : n;
      final diff = target.difference(start).inDays;
      return diff >= 0 && diff % step == 0;
    }
    if (repeat == 'custom') {
      final raw = it['days'];
      final ds = raw is List ? raw.map((e) => (e as num).toInt()).toSet() : <int>{};
      return ds.contains(target.weekday);
    }
    return false;
  }

  Future<void> _openCalendar() async {
    final th = AppTheme.of((widget.store.settings['theme'] ?? 'day').toString());
    final today = DateTime.now();
    var month = DateTime(today.year, today.month);
    var sel = DateTime(today.year, today.month, today.day);
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: th.bg,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(18))),
      builder: (ctx) {
        return StatefulBuilder(builder: (ctx, setSheet) {
          final first = DateTime(month.year, month.month, 1);
          final daysInMonth = DateTime(month.year, month.month + 1, 0).day;
          final lead = first.weekday - 1;
          final total = ((lead + daysInMonth + 6) ~/ 7) * 7;
          final dayItems = _items.where((it) => it['done'] != true && _occursOn(it, sel)).toList();
          final wd = ['一', '二', '三', '四', '五', '六', '日'];
          return SafeArea(
            child: SizedBox(
              height: MediaQuery.of(ctx).size.height * 0.78,
              child: Column(
                children: [
                  Padding(
                    padding: const EdgeInsets.fromLTRB(12, 12, 8, 4),
                    child: Row(
                      children: [
                        Text('${month.year}年${month.month}月', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700, color: th.ink)),
                        const Spacer(),
                        TextButton(
                          onPressed: () {
                            setSheet(() {
                              month = DateTime(today.year, today.month);
                              sel = DateTime(today.year, today.month, today.day);
                            });
                          },
                          child: const Text('今天'),
                        ),
                        IconButton(
                          icon: Icon(Icons.chevron_left_rounded, color: th.ink),
                          onPressed: () => setSheet(() => month = DateTime(month.year, month.month - 1)),
                        ),
                        IconButton(
                          icon: Icon(Icons.chevron_right_rounded, color: th.ink),
                          onPressed: () => setSheet(() => month = DateTime(month.year, month.month + 1)),
                        ),
                      ],
                    ),
                  ),
                  Row(
                    children: wd
                        .map((w) => Expanded(
                              child: Center(
                                child: Text(w, style: TextStyle(fontSize: 12, color: th.soft)),
                              ),
                            ))
                        .toList(),
                  ),
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 8),
                    child: GridView.builder(
                      shrinkWrap: true,
                      physics: const NeverScrollableScrollPhysics(),
                      itemCount: total,
                      gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(crossAxisCount: 7, childAspectRatio: 1.05),
                      itemBuilder: (_, idx) {
                        final dnum = idx - lead + 1;
                        if (dnum < 1 || dnum > daysInMonth) return const SizedBox.shrink();
                        final d = DateTime(month.year, month.month, dnum);
                        final has = _items.any((it) => it['done'] != true && _occursOn(it, d));
                        final isSel = d == sel;
                        final isToday = d == DateTime(today.year, today.month, today.day);
                        return GestureDetector(
                          behavior: HitTestBehavior.opaque,
                          onTap: () => setSheet(() => sel = d),
                          child: Center(
                            child: Container(
                              width: 36,
                              height: 36,
                              decoration: BoxDecoration(
                                color: isSel ? th.accent : null,
                                shape: BoxShape.circle,
                                border: isToday && !isSel ? Border.all(color: th.accent, width: 1.2) : null,
                              ),
                              child: Column(
                                mainAxisAlignment: MainAxisAlignment.center,
                                children: [
                                  Text(
                                    '$dnum',
                                    style: TextStyle(
                                      fontSize: 13.5,
                                      fontWeight: isSel || isToday ? FontWeight.w700 : FontWeight.w400,
                                      color: isSel ? th.userTextColor : th.ink,
                                    ),
                                  ),
                                  if (has)
                                    Container(
                                      width: 5,
                                      height: 5,
                                      margin: const EdgeInsets.only(top: 2),
                                      decoration: BoxDecoration(
                                        color: isSel ? th.userTextColor : th.accent,
                                        shape: BoxShape.circle,
                                      ),
                                    )
                                  else
                                    const SizedBox(height: 7),
                                ],
                              ),
                            ),
                          ),
                        );
                      },
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 2, 16, 4),
                    child: Row(
                      children: [
                        Text('${sel.month}月${sel.day}日 · ${dayItems.length} 条', style: TextStyle(fontSize: 13, color: th.soft)),
                      ],
                    ),
                  ),
                  Expanded(
                    child: dayItems.isEmpty
                        ? Center(child: Text('这一天没有提醒', style: TextStyle(fontSize: 13.5, color: th.soft)))
                        : ListView.separated(
                            padding: const EdgeInsets.fromLTRB(14, 2, 14, 18),
                            itemCount: dayItems.length,
                            separatorBuilder: (_, __) => const SizedBox(height: 8),
                            itemBuilder: (_, i) {
                              final it = dayItems[i];
                              final at = (it['at'] is num) ? (it['at'] as num).toInt() : 0;
                              final repeat = (it['repeat'] ?? 'none').toString();
                              final rawDays = it['days'];
                              final days = rawDays is List ? rawDays.map((e) => (e as num).toInt()).toList() : <int>[];
                              final now = DateTime.now().millisecondsSinceEpoch;
                              final nextAt = reminderNextAt(at, repeat, now, days);
                              final title = (it['title'] ?? '提醒').toString();
                              return Material(
                                color: th.paper2,
                                borderRadius: BorderRadius.circular(12),
                                child: ListTile(
                                  dense: true,
                                  title: Text(title, style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w600, color: th.ink)),
                                  subtitle: Text(
                                    '${fmtReminderTime(nextAt > 0 ? nextAt : at)}${repeat != 'none' ? ' · ${reminderRepeatText(repeat, days)}' : ''}',
                                    style: TextStyle(fontSize: 12, color: th.soft),
                                  ),
                                  trailing: Icon(Icons.edit_outlined, size: 18, color: th.soft),
                                  onTap: () {
                                    Navigator.of(ctx).pop();
                                    _edit(it);
                                  },
                                ),
                              );
                            },
                          ),
                  ),
                ],
              ),
            ),
          );
        });
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final th = AppTheme.of((widget.store.settings['theme'] ?? 'day').toString());
    final now = DateTime.now().millisecondsSinceEpoch;
    return Scaffold(
      backgroundColor: th.bg,
      appBar: AppBar(
        backgroundColor: th.bg,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        title: Text('待办与提醒', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w600, color: th.ink)),
        actions: [
          IconButton(
            tooltip: '日历视图',
            icon: Icon(Icons.calendar_month_rounded, color: th.ink),
            onPressed: _openCalendar,
          ),
        ],
      ),
      floatingActionButton: FloatingActionButton.extended(
        backgroundColor: th.accent,
        foregroundColor: Colors.white,
        onPressed: _add,
        icon: const Icon(Icons.add_rounded),
        label: const Text('添加提醒'),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _items.isEmpty
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(32),
                    child: Text('还没有待办和提醒\n点右下角添加一个吧', textAlign: TextAlign.center, style: TextStyle(fontSize: 14, height: 1.7, color: th.soft)),
                  ),
                )
              : ListView.separated(
                  padding: const EdgeInsets.fromLTRB(14, 8, 14, 100),
                  itemCount: _items.length,
                  separatorBuilder: (_, __) => const SizedBox(height: 10),
                  itemBuilder: (_, i) {
                    final it = _items[i];
                    final done = it['done'] == true;
                    final at = (it['at'] is num) ? (it['at'] as num).toInt() : 0;
                    final repeat = (it['repeat'] ?? 'none').toString();
                    final rawDays = it['days'];
                    final days = rawDays is List ? rawDays.map((e) => (e as num).toInt()).toList() : <int>[];
                    final nextAt = done ? 0 : reminderNextAt(at, repeat, now, days);
                    final overdue = !done && repeat == 'none' && at > 0 && at < now;
                    final title = (it['title'] ?? '提醒').toString();
                    final note = (it['note'] ?? '').toString();
                    return Material(
                      color: th.paper2,
                      borderRadius: BorderRadius.circular(14),
                      child: Padding(
                        padding: const EdgeInsets.fromLTRB(6, 8, 6, 8),
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Checkbox(
                              value: done,
                              activeColor: th.accent,
                              onChanged: (_) => _toggle(it),
                            ),
                            Expanded(
                              child: Padding(
                                padding: const EdgeInsets.only(top: 7),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      title,
                                      style: TextStyle(
                                        fontSize: 15.5,
                                        fontWeight: FontWeight.w600,
                                        color: done ? th.soft : th.ink,
                                        decoration: done ? TextDecoration.lineThrough : null,
                                      ),
                                    ),
                                    if (note.trim().isNotEmpty)
                                      Padding(
                                        padding: const EdgeInsets.only(top: 3),
                                        child: Text(note, style: TextStyle(fontSize: 13, height: 1.4, color: th.soft)),
                                      ),
                                    Padding(
                                      padding: const EdgeInsets.only(top: 5),
                                      child: Row(
                                        children: [
                                          Icon(Icons.alarm_rounded, size: 14, color: overdue ? th.danger : th.soft),
                                          const SizedBox(width: 4),
                                          Text(
                                            fmtReminderTime(nextAt > 0 ? nextAt : at),
                                            style: TextStyle(fontSize: 12, color: overdue ? th.danger : th.soft),
                                          ),
                                          if (repeat != 'none') Padding(
                                            padding: const EdgeInsets.only(left: 6),
                                            child: Container(
                                              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                                              decoration: BoxDecoration(color: th.accent.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(6)),
                                              child: Text(reminderRepeatText(repeat, days), style: TextStyle(fontSize: 11, color: th.accent, fontWeight: FontWeight.w600)),
                                            ),
                                          ),
                                          if (overdue) Padding(padding: const EdgeInsets.only(left: 6), child: Text('已过期', style: TextStyle(fontSize: 11.5, color: th.danger))),
                                        ],
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                            IconButton(
                              tooltip: '编辑',
                              icon: Icon(Icons.edit_outlined, size: 19, color: th.soft),
                              onPressed: () => _edit(it),
                            ),
                            IconButton(
                              tooltip: '删除',
                              icon: Icon(Icons.delete_outline_rounded, size: 20, color: th.soft),
                              onPressed: () => _delete(it),
                            ),
                          ],
                        ),
                      ),
                    );
                  },
                ),
    );
  }
}

class _ReminderEditSheet extends StatefulWidget {
  final Map<String, dynamic>? initial;
  const _ReminderEditSheet({this.initial});
  @override
  State<_ReminderEditSheet> createState() => _ReminderEditSheetState();
}

class _ReminderEditSheetState extends State<_ReminderEditSheet> {
  final _title = TextEditingController();
  final _note = TextEditingController();
  late DateTime _when;
  String _repeat = 'none';
  final Set<int> _days = <int>{1, 2, 3, 4, 5};
  int _snoozeMin = 10;
  int _intervalDays = 2;
  String _ringtoneUri = '';
  String _ringtoneName = '默认闹钟铃声';

  @override
  void initState() {
    super.initState();
    final now = DateTime.now();
    _when = DateTime(now.year, now.month, now.day, now.hour, now.minute).add(const Duration(minutes: 30));
    final it = widget.initial;
    if (it != null) {
      _title.text = (it['title'] ?? '').toString();
      _note.text = (it['note'] ?? '').toString();
      final at = (it['at'] is num) ? (it['at'] as num).toInt() : 0;
      if (at > now.millisecondsSinceEpoch) _when = DateTime.fromMillisecondsSinceEpoch(at);
      _repeat = (it['repeat'] ?? 'none').toString();
      final rawDays = it['days'];
      if (rawDays is List) {
        _days.clear();
        for (final d in rawDays) {
          if (d is num) _days.add(d.toInt());
        }
        if (_repeat == 'interval' && rawDays.isNotEmpty && rawDays.first is num) {
          final iv = (rawDays.first as num).toInt();
          if (iv >= 1 && iv <= 365) _intervalDays = iv;
        }
      }
      _snoozeMin = (it['snoozeMin'] is num) ? (it['snoozeMin'] as num).toInt() : 10;
      _ringtoneUri = (it['ringtoneUri'] ?? '').toString();
      final n = (it['ringtoneName'] ?? '').toString();
      _ringtoneName = n.isEmpty ? '默认闹钟铃声' : n;
    }
  }

  @override
  void dispose() {
    _title.dispose();
    _note.dispose();
    super.dispose();
  }

  Future<void> _pickDate() async {
    final d = await showDatePicker(
      context: context,
      initialDate: _when,
      firstDate: DateTime.now().subtract(const Duration(days: 1)),
      lastDate: DateTime.now().add(const Duration(days: 3650)),
    );
    if (d == null) return;
    setState(() => _when = DateTime(d.year, d.month, d.day, _when.hour, _when.minute));
  }

  Future<void> _pickTime() async {
    final t = await showTimePicker(context: context, initialTime: TimeOfDay.fromDateTime(_when));
    if (t == null) return;
    setState(() => _when = DateTime(_when.year, _when.month, _when.day, t.hour, t.minute));
  }

  void _submit() {
    final title = _title.text.trim();
    if (title.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('先写点要提醒什么'), duration: Duration(milliseconds: 1200), behavior: SnackBarBehavior.floating),
      );
      return;
    }
    if (_when.millisecondsSinceEpoch <= DateTime.now().millisecondsSinceEpoch) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('提醒时间要晚于现在'), duration: Duration(milliseconds: 1200), behavior: SnackBarBehavior.floating),
      );
      return;
    }
    if (_repeat == 'interval' && (_intervalDays < 1 || _intervalDays > 365)) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('间隔天数要在 1 到 365 之间'), duration: Duration(milliseconds: 1200), behavior: SnackBarBehavior.floating),
      );
      return;
    }
    if (_repeat == 'custom' && _days.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('先选周几提醒'), duration: Duration(milliseconds: 1200), behavior: SnackBarBehavior.floating),
      );
      return;
    }
    Navigator.pop(context, <String, dynamic>{
      'title': title,
      'note': _note.text.trim(),
      'at': _when.millisecondsSinceEpoch,
      'repeat': _repeat,
      'days': _repeat == 'interval' ? <int>[_intervalDays.clamp(1, 365)] : (_days.toList()..sort()),
      'snoozeMin': _snoozeMin,
      'ringtoneUri': _ringtoneUri,
      'ringtoneName': _ringtoneName,
    });
  }

  @override
  Widget build(BuildContext context) {
    final th = AppTheme.of(AppTheme.kDefault.id);
    final bottom = MediaQuery.of(context).viewInsets.bottom;
    return Padding(
      padding: EdgeInsets.fromLTRB(18, 16, 18, bottom + 18),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(widget.initial == null ? '新提醒' : '编辑提醒', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w600, color: th.ink)),
            const SizedBox(height: 14),
            TextField(
              controller: _title,
              autofocus: true,
              decoration: InputDecoration(
                labelText: '提醒什么',
                hintText: '比如：晚上吃药、给妈妈打电话',
                border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _note,
              maxLines: 2,
              decoration: InputDecoration(
                labelText: '备注（可选）',
                hintText: '通知里会一起显示',
                border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
              ),
            ),
            const SizedBox(height: 16),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: _pickDate,
                    icon: const Icon(Icons.calendar_today_rounded, size: 17),
                    label: Text('${_when.month}月${_when.day}日'),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: _pickTime,
                    icon: const Icon(Icons.access_time_rounded, size: 17),
                    label: Text('${_two(_when.hour)}:${_two(_when.minute)}'),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 16),
            Text('响铃选择', style: TextStyle(fontSize: 13, color: th.soft)),
            const SizedBox(height: 8),
            OutlinedButton.icon(
              onPressed: () async {
                final r = await ReminderStore.pickRingtone();
                if (r == null) return;
                setState(() {
                  _ringtoneUri = r['uri'] ?? '';
                  final n = r['name'] ?? '';
                  _ringtoneName = n.isEmpty ? '默认闹钟铃声' : n;
                });
              },
              icon: const Icon(Icons.music_note_rounded, size: 17),
              label: Text(_ringtoneName, overflow: TextOverflow.ellipsis),
            ),
            const SizedBox(height: 16),
            Text('稍后提醒时长', style: TextStyle(fontSize: 13, color: th.soft)),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [5, 10, 15, 30].map((m) {
                return ChoiceChip(
                  label: Text('$m 分钟'),
                  selected: _snoozeMin == m,
                  onSelected: (_) => setState(() => _snoozeMin = m),
                );
              }).toList(),
            ),
            const SizedBox(height: 16),
            Text('重复', style: TextStyle(fontSize: 13, color: th.soft)),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: reminderRepeatOptions.map((o) {
                final selected = _repeat == o[0];
                return ChoiceChip(
                  label: Text(o[1]),
                  selected: selected,
                  onSelected: (_) => setState(() => _repeat = o[0]),
                );
              }).toList(),
            ),
            if (_repeat == 'custom') ...[
              const SizedBox(height: 10),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: List.generate(7, (i) {
                  final d = i + 1;
                  final on = _days.contains(d);
                  return FilterChip(
                    label: Text('周${['一', '二', '三', '四', '五', '六', '日'][i]}'),
                    selected: on,
                    onSelected: (v) => setState(() { if (v) _days.add(d); else _days.remove(d); }),
                  );
                }),
              ),
            ],
            if (_repeat == 'interval') ...[
              const SizedBox(height: 10),
              Row(
                children: [
                  Text('每', style: TextStyle(fontSize: 14, color: th.ink)),
                  IconButton(
                    icon: const Icon(Icons.remove_circle_outline_rounded),
                    onPressed: _intervalDays > 1 ? () => setState(() => _intervalDays--) : null,
                  ),
                  Text('$_intervalDays 天', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: th.ink)),
                  IconButton(
                    icon: const Icon(Icons.add_circle_outline_rounded),
                    onPressed: _intervalDays < 365 ? () => setState(() => _intervalDays++) : null,
                  ),
                  Text('提醒一次', style: TextStyle(fontSize: 13.5, color: th.soft)),
                ],
              ),
            ],
            const SizedBox(height: 18),
            SizedBox(
              width: double.infinity,
              child: FilledButton(
                onPressed: _submit,
                style: FilledButton.styleFrom(padding: const EdgeInsets.symmetric(vertical: 14)),
                child: Text(widget.initial == null ? '添加提醒' : '保存修改'),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
