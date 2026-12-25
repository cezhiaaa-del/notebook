import 'package:flutter/material.dart';
import 'chat_store.dart';
import 'theme.dart';
import 'env.dart';

class EnvPage extends StatefulWidget {
  final ChatStore store;
  const EnvPage({super.key, required this.store});
  @override
  State<EnvPage> createState() => _EnvPageState();
}

class _EnvPageState extends State<EnvPage> {
  bool _battery = true;
  bool _weather = false;
  late TextEditingController _city;
  String _preview = '';
  bool _testing = false;

  @override
  void initState() {
    super.initState();
    final s = widget.store.settings;
    _battery = s['envBattery'] != false;
    _weather = s['envWeather'] == true;
    _city = TextEditingController(text: (s['envCity'] ?? '').toString());
  }

  @override
  void dispose() {
    _city.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final s = widget.store.settings;
    s['envBattery'] = _battery;
    s['envWeather'] = _weather;
    s['envCity'] = _city.text.trim();
    await widget.store.saveSettings();
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('环境感知设置已保存'), duration: Duration(milliseconds: 1200), behavior: SnackBarBehavior.floating),
      );
      Navigator.of(context).pop();
    }
  }

  Future<void> _test() async {
    if (_testing) return;
    setState(() {
      _testing = true;
      _preview = '正在获取…';
    });
    final s = widget.store.settings;
    s['envBattery'] = _battery;
    s['envWeather'] = _weather;
    s['envCity'] = _city.text.trim();
    await widget.store.saveSettings();
    await EnvStatus.refresh(widget.store);
    if (mounted) {
      setState(() {
        _testing = false;
        _preview = EnvStatus.line.isEmpty ? '没有取到环境信息（天气可能需要网络，或城市名没搜到）' : EnvStatus.line;
      });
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
        title: Text('环境感知', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w600, color: th.ink)),
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 6, 16, 28),
        children: [
          Material(
            color: th.paper2,
            borderRadius: BorderRadius.circular(14),
            child: Column(
              children: [
                SwitchListTile(
                  title: Text('让角色知道手机电量', style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w600, color: th.ink)),
                  subtitle: Text('聊天时会告诉它电量和是否在充电', style: TextStyle(fontSize: 12.5, color: th.soft)),
                  value: _battery,
                  onChanged: (v) => setState(() => _battery = v),
                ),
                const Divider(height: 1),
                SwitchListTile(
                  title: Text('让角色知道天气', style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w600, color: th.ink)),
                  subtitle: Text('按下面填的城市查天气，不读取定位', style: TextStyle(fontSize: 12.5, color: th.soft)),
                  value: _weather,
                  onChanged: (v) => setState(() => _weather = v),
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          Text('城市', style: TextStyle(fontSize: 13, color: th.soft)),
          const SizedBox(height: 8),
          Material(
            color: th.paper2,
            borderRadius: BorderRadius.circular(12),
            child: TextField(
              controller: _city,
              style: TextStyle(fontSize: 15.5, color: th.ink),
              decoration: InputDecoration(
                hintText: '例如：安顺（只存在本机）',
                hintStyle: TextStyle(fontSize: 14, color: th.soft),
                contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                border: InputBorder.none,
              ),
            ),
          ),
          const SizedBox(height: 10),
          Align(
            alignment: Alignment.centerLeft,
            child: OutlinedButton.icon(
              onPressed: _testing ? null : _test,
              icon: const Icon(Icons.wb_sunny_outlined, size: 18),
              label: const Text('测试一下现在能取到什么'),
            ),
          ),
          if (_preview.isNotEmpty) ...[
            const SizedBox(height: 10),
            Text(_preview, style: TextStyle(fontSize: 12.5, color: th.ink, height: 1.5)),
          ],
          const SizedBox(height: 18),
          Text(
            '说明：天气通过公开的 open-meteo 接口按城市名查询，城市只保存在本机设置里，不读取手机定位；聊天时只会把“当前电量/天气”这一小段文字交给模型。最近聊过的话会在 30 分钟内复用，避免频繁联网。',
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