import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'chat_store.dart';
import 'theme.dart';

class ProactivePage extends StatefulWidget {
  final ChatStore store;
  const ProactivePage({super.key, required this.store});

  @override
  State<ProactivePage> createState() => _ProactivePageState();
}

class _ProactivePageState extends State<ProactivePage> {
  bool _enabled = false;
  bool _daily = true;
  List<String> _times = <String>['09:00', '22:00'];

  @override
  void initState() {
    super.initState();
    final s = widget.store.settings;
    _enabled = s['proactiveOn'] == true;
    _daily = s['dailySummaryOn'] != false;
    final raw = s['proactiveTimes'];
    if (raw is List) {
      final ts = raw.map((e) => e.toString()).where((e) => RegExp(r'^\d{1,2}:\d{2}$').hasMatch(e)).toList();
      if (ts.isNotEmpty) _times = ts;
    }
    _times.sort();
  }

  String _fmt(TimeOfDay t) => '${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}';

  Future<void> _addTime() async {
    final t = await showTimePicker(
      context: context,
      initialTime: const TimeOfDay(hour: 9, minute: 0),
      helpText: '选择主动消息时间',
    );
    if (t == null) return;
    final v = _fmt(t);
    if (_times.contains(v)) return;
    setState(() {
      _times.add(v);
      _times.sort();
    });
  }

  Future<void> _save() async {
    final s = widget.store.settings;
    s['proactiveOn'] = _enabled;
    s['proactiveTimes'] = _times;
    s['dailySummaryOn'] = _daily;
    await widget.store.saveSettings();
    try {
      await const MethodChannel('lunelay/native').invokeMethod('scheduleProactive', {
        'on': _enabled,
        'times': _times,
      });
    } catch (_) {}
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('主动消息设置已保存'), duration: Duration(milliseconds: 1200), behavior: SnackBarBehavior.floating),
      );
      Navigator.of(context).pop();
    }
  }

  @override
  Widget build(BuildContext context) {
    final th = AppTheme.of((widget.store.settings['theme'] ?? 'day').toString());
    return Scaffold(
      backgroundColor: th.bg,
      appBar: AppBar(
        backgroundColor: th.bg,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        title: Text('主动消息', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w600, color: th.ink)),
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 6, 16, 28),
        children: [
          Material(
            color: th.paper2,
            borderRadius: BorderRadius.circular(14),
            child: SwitchListTile(
              title: Text('到点主动来找我', style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w600, color: th.ink)),
              subtitle: Text('到了下面的时间，角色会自己发消息', style: TextStyle(fontSize: 12.5, color: th.soft)),
              value: _enabled,
              onChanged: (v) => setState(() => _enabled = v),
            ),
          ),
          const SizedBox(height: 14),
          Text('主动消息时间', style: TextStyle(fontSize: 13, color: th.soft)),
          const SizedBox(height: 8),
          ..._times.map((t) => Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Material(
                  color: th.paper2,
                  borderRadius: BorderRadius.circular(12),
                  child: ListTile(
                    dense: true,
                    leading: Icon(Icons.schedule_rounded, color: th.soft, size: 21),
                    title: Text(t, style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600, color: th.ink)),
                    trailing: IconButton(
                      tooltip: '删除',
                      icon: Icon(Icons.close_rounded, size: 20, color: th.soft),
                      onPressed: () => setState(() => _times.remove(t)),
                    ),
                  ),
                ),
              )),
          const SizedBox(height: 4),
          Align(
            alignment: Alignment.centerLeft,
            child: OutlinedButton.icon(
              onPressed: _addTime,
              icon: const Icon(Icons.add_rounded, size: 18),
              label: const Text('添加时间'),
            ),
          ),
          const SizedBox(height: 18),
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('每日小结', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: th.ink)),
                    const SizedBox(height: 4),
                    Text('每晚 23 点后，Ash 用第一人称写几句当天真的聊过的事，带日期存进记忆库；没聊天那天就不写。', style: TextStyle(fontSize: 12.5, color: th.soft, height: 1.5)),
                  ],
                ),
              ),
              Switch(value: _daily, onChanged: (v) => setState(() => _daily = v)),
            ],
          ),
          const SizedBox(height: 18),
          Material(
            color: th.paper2,
            borderRadius: BorderRadius.circular(12),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('后台被系统拦住？', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: th.ink)),
                  const SizedBox(height: 6),
                  Text('OPPO / 一加 / 真我在“自启动管理”里默认拦截后台唤醒。点下面按钮，把 Lunelay 的「允许自启动」和「允许后台运行」打开即可；不要在系统设置里点“强行停止”。', style: TextStyle(fontSize: 12.5, color: th.soft, height: 1.55)),
                  const SizedBox(height: 8),
                  OutlinedButton.icon(
                    onPressed: () async {
                      try {
                        await const MethodChannel('lunelay/native').invokeMethod('openAutoStart');
                      } catch (_) {}
                    },
                    icon: const Icon(Icons.battery_charging_full_rounded, size: 17),
                    label: const Text('去开启自启动'),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 14),
          Text(
            '说明：到点时即使 Lunelay 在后台或已经关掉，系统也会唤醒角色主动发一段话；如果你们最近 8 分钟正在聊，这一档会跳过，避免打断。提到的“系统/主动消息”不会出现在对话里。',
            style: TextStyle(fontSize: 12.5, color: th.soft, height: 1.6),
          ),
          const SizedBox(height: 24),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: th.accent,
              foregroundColor: th.userTextColor,
              minimumSize: const Size.fromHeight(46),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
            ),
            onPressed: _save,
            child: const Text('保存'),
          ),
        ],
      ),
    );
  }
}
