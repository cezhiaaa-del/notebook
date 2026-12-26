import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import 'chat_store.dart';
import 'memory_repo.dart';
import 'chat_api.dart';
import 'theme.dart';
import 'tts.dart';
import 'sfx.dart';
import 'call_store.dart';
import 'a11y.dart';
import 'backup.dart';
import 'vision.dart';
import 'asr.dart';
import 'memory3d_page.dart';
import 'reminders.dart';
import 'proactive_page.dart';
import 'pet.dart';
import 'focus_mode.dart';
import 'sleep_mode.dart';
import 'env_page.dart';
import 'package:record/record.dart';

class SettingsPage extends StatelessWidget {
  final ChatStore store;
  final VoidCallback onOpenOldPages;

  const SettingsPage({super.key, required this.store, required this.onOpenOldPages});

  @override
  Widget build(BuildContext context) {
    final s = store.settings;
    final th = AppTheme.of((s['theme'] ?? 'day').toString());
    final items = <_CatItem>[
      _CatItem('人物', '名字、昵称、我的人设、角色设定', Icons.person_outline_rounded, () {
        _open(context, _PersonSettings(store: store));
      }),
      _CatItem('模型与接口', '接口地址、模型、API Key、思考模式', Icons.memory_rounded, () {
        _open(context, _ModelSettings(store: store));
      }),
      _CatItem('外观主题', '九套主题色、底纹波点', Icons.palette_outlined, () {
        _open(context, _ThemeSettings(store: store));
      }),
      _CatItem('对话与显示', '一句一气泡、思考链', Icons.chat_bubble_outline_rounded, () {
        _open(context, _DisplaySettings(store: store));
      }),
      _CatItem('语音', '豆包 TTS、试听、自动朗读', Icons.record_voice_over_outlined, () {
        _open(context, _TtsSettings(store: store));
      }),
      _CatItem('识图', '视觉模型、看图写描述、提字', Icons.visibility_outlined, () {
        _open(context, _VisionSettings(store: store));
      }),
      _CatItem('语音识别', '录音转文字、服务商、语言', Icons.mic_none_rounded, () {
        _open(context, _AsrSettings(store: store));
      }),
      _CatItem('听语气（原声音频识别）', '把原始录音发给模型，转写并分析语气', Icons.graphic_eq_rounded, () {
        _open(context, _ToneSettings(store: store));
      }),
      _CatItem('音效', '消息收发提示音、音量', Icons.volume_up_outlined, () {
        _open(context, _SfxSettings(store: store));
      }),
      _CatItem('手机操作', '无障碍读屏、点击、输入', Icons.touch_app_outlined, () {
        _open(context, _A11ySettings(store: store));
      }),
      _CatItem('通话', '通话提示词、时长上限、通话记录', Icons.phone_in_talk_outlined, () {
        _open(context, _CallSettings(store: store));
      }),
      _CatItem('备份与数据', '导出备份、从备份恢复、导出聊天记录', Icons.inventory_2_outlined, () {
        _open(context, _BackupSettings(store: store));
      }),
      _CatItem('待办与提醒', '记事、到点响铃通知', Icons.notifications_active_outlined, () {
        _open(context, RemindersPage(store: store));
      }),
      _CatItem('主动消息', '到点让角色自己来找你', Icons.waving_hand_outlined, () {
        _open(context, ProactivePage(store: store));
      }),
      _CatItem('桌面小宠物', '小鲸鱼悬浮窗、大小、开关', Icons.pets_outlined, () {
        _open(context, DesktopPetSettingsPage(store: store));
      }),
      _CatItem('睡前模式', '到点调暗、白噪音/睡眠歌单、晚安', Icons.nightlight_round, () {
        _open(context, SleepSettingsPage(store: store));
      }),
      _CatItem('环境感知', '天气、电量，让角色知道现实状态', Icons.wb_sunny_outlined, () {
        _open(context, EnvPage(store: store));
      }),
      _CatItem('记忆库（3D）', '每条记忆一颗星，排成一颗心', Icons.favorite_border_rounded, () {
        _open(context, Memory3dPage(store: store));
      }),
      _CatItem('记忆', '自动记住新事情、记忆库入口', Icons.auto_awesome_outlined, () {
        _open(context, _MemorySettings(store: store));
      }),
      _CatItem('其他', '旧页面、清除数据说明', Icons.more_horiz_rounded, () {
        _open(context, _OtherSettings(store: store, onOpenOldPages: onOpenOldPages));
      }),
    ];
    return Scaffold(
      backgroundColor: th.bg,
      appBar: AppBar(
        backgroundColor: th.bg,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        title: Text('设置', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w600, color: th.ink)),
      ),
      body: ListView.separated(
        padding: const EdgeInsets.fromLTRB(14, 6, 14, 24),
        itemCount: items.length,
        separatorBuilder: (_, __) => const SizedBox(height: 10),
        itemBuilder: (context, i) {
          final it = items[i];
          return Material(
            color: th.paper2,
            borderRadius: BorderRadius.circular(14),
            child: ListTile(
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
              leading: Icon(it.icon, color: th.soft),
              title: Text(it.title, style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w600, color: th.ink)),
              subtitle: Text(it.sub, style: TextStyle(fontSize: 12.5, color: th.soft)),
              trailing: Icon(Icons.chevron_right_rounded, color: th.soft),
              onTap: it.onTap,
            ),
          );
        },
      ),
    );
  }

  Future<void> _open(BuildContext context, Widget page) async {
    await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => page));
  }
}

class _CatItem {
  final String title;
  final String sub;
  final IconData icon;
  final VoidCallback onTap;
  _CatItem(this.title, this.sub, this.icon, this.onTap);
}

class _SubScaffold extends StatelessWidget {
  final String title;
  final List<Widget> children;
  final Future<void> Function()? onSave;
  final AppTheme theme;
  const _SubScaffold({required this.title, required this.children, this.onSave, this.theme = AppTheme.kDefault});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: theme.bg,
      appBar: AppBar(
        backgroundColor: theme.bg,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        title: Text(title, style: TextStyle(fontSize: 17, fontWeight: FontWeight.w600, color: theme.ink)),
      ),
      body: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 28), children: children),
      bottomNavigationBar: onSave == null
          ? null
          : SafeArea(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
                child: FilledButton(
                  style: FilledButton.styleFrom(
                    backgroundColor: theme.accent,
                    foregroundColor: theme.userTextColor,
                    minimumSize: const Size.fromHeight(46),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                  ),
                  onPressed: () async {
                    await onSave!();
                    if (context.mounted) Navigator.of(context).pop();
                  },
                  child: const Text('保存'),
                ),
              ),
            ),
    );
  }
}

class _Field extends StatelessWidget {
  final String label;
  final Widget child;
  final String? hint;
  final AppTheme? theme;
  const _Field({required this.label, required this.child, this.hint, this.theme});

  @override
  Widget build(BuildContext context) {
    final th = theme ?? AppTheme.kDefault;
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: TextStyle(fontSize: 13, color: th.soft, fontWeight: FontWeight.w600)),
          if (hint != null) Padding(padding: const EdgeInsets.only(top: 2, bottom: 4), child: Text(hint!, style: TextStyle(fontSize: 11.5, color: th.soft.withValues(alpha: 0.85)))),
          const SizedBox(height: 5),
          child,
        ],
      ),
    );
  }
}

InputDecoration _deco({AppTheme? theme}) {
  final th = theme ?? AppTheme.kDefault;
  return InputDecoration(
    isDense: true,
    filled: true,
    fillColor: th.paper2,
    contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
    border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide(color: th.line)),
    enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide(color: th.line)),
    focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide(color: th.accent)),
  );
}

class _PersonSettings extends StatefulWidget {
  final ChatStore store;
  const _PersonSettings({required this.store});
  @override
  State<_PersonSettings> createState() => _PersonSettingsState();
}

class _PersonSettingsState extends State<_PersonSettings> {
  AppTheme get _th => AppTheme.of((widget.store.settings['theme'] ?? 'day').toString());
  final _c = <String, TextEditingController>{};

  @override
  void initState() {
    super.initState();
    final s = widget.store.settings;
    for (final k in ['nameMe', 'nick', 'nameHe', 'nameEn', 'persona', 'personaMe']) {
      _c[k] = TextEditingController(text: (s[k] ?? '').toString());
    }
  }

  @override
  void dispose() {
    for (final c in _c.values) c.dispose();
    super.dispose();
  }

  Future<void> _pick(String key) async {
    try {
      final x = await ImagePicker().pickImage(source: ImageSource.gallery, maxWidth: 512, imageQuality: 85);
      if (x == null) return;
      final bytes = await x.readAsBytes();
      final mime = x.mimeType ?? 'image/jpeg';
      widget.store.settings[key] = 'data:$mime;base64,${base64Encode(bytes)}';
      await widget.store.saveSettings();
      if (mounted) setState(() {});
    } catch (_) {}
  }

  Widget _avatarBox(String label, String url, VoidCallback onTap) {
    final th = _th;
    Widget? img;
    if (url.startsWith('data:')) {
      try {
        final i = url.indexOf(',');
        img = Image.memory(base64Decode(url.substring(i + 1)), width: 62, height: 62, fit: BoxFit.cover);
      } catch (_) {}
    } else if (url.startsWith('http')) {
      img = Image.network(url, width: 62, height: 62, fit: BoxFit.cover);
    }
    return GestureDetector(
      onTap: onTap,
      child: Column(
        children: [
          Container(
            width: 62,
            height: 62,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: _th.paper2,
              border: Border.all(color: _th.accent, width: 1.5),
            ),
            child: ClipOval(
              child: img ?? Icon(Icons.person, color: _th.soft.withValues(alpha: 0.8), size: 26),
            ),
          ),
          const SizedBox(height: 4),
          Text(label, style: TextStyle(fontSize: 11.5, color: _th.soft)),
        ],
      ),
    );
  }

  Future<void> _save() async {
    final s = widget.store.settings;
    for (final e in _c.entries) {
      s[e.key] = e.value.text.trim();
    }
    await widget.store.saveSettings();
  }

  @override
  Widget build(BuildContext context) {
    return _SubScaffold(
      theme: AppTheme.of((widget.store.settings['theme'] ?? 'day').toString()),
      title: '人物',
      onSave: _save,
      children: [
        Row(
          children: [
            _avatarBox('我', widget.store.avatarMe(), () => _pick('avatarMe')),
            const SizedBox(width: 18),
            _avatarBox('他', widget.store.avatarHe(), () => _pick('avatarHe')),
          ],
        ),
        const SizedBox(height: 12),
        _Field(label: '用户名字', child: TextField(controller: _c['nameMe'], decoration: _deco(theme: _th), onChanged: (_) {})),
        _Field(label: '用户昵称', child: TextField(controller: _c['nick'], decoration: _deco(theme: _th))),
        _Field(label: '角色中文名', hint: '备注用，显示时优先用下面的英文名', child: TextField(controller: _c['nameHe'], decoration: _deco(theme: _th))),
        _Field(label: '角色英文名（昵称）', hint: '聊天框和标题栏显示这个名字，默认 助手', child: TextField(controller: _c['nameEn'], decoration: _deco(theme: _th))),
        _Field(label: '我的人设', hint: '他是怎么认识你的：名字、性格、习惯、口味……', child: TextField(controller: _c['personaMe'], decoration: _deco(theme: _th), maxLines: 5, minLines: 3)),
        _Field(label: '角色设定', hint: '作为系统提示词，粘贴到这里', child: TextField(controller: _c['persona'], decoration: _deco(theme: _th), maxLines: 12, minLines: 8)),
      ],
    );
  }
}

class _ModelSettings extends StatefulWidget {
  final ChatStore store;
  const _ModelSettings({required this.store});
  @override
  State<_ModelSettings> createState() => _ModelSettingsState();
}

class _ModelSettingsState extends State<_ModelSettings> {
  AppTheme get _th => AppTheme.of((widget.store.settings['theme'] ?? 'day').toString());
  late TextEditingController _base, _model, _key, _webKey;
  bool _showKey = false;
  bool _webSearch = true;
  bool _showWebKey = false;
  bool _thinkChat = true;
  bool _showTokenUsage = true;
  bool _showRequestDebug = true;
  String _effort = 'high';

  @override
  void initState() {
    super.initState();
    final s = widget.store.settings;
    _base = TextEditingController(text: (s['baseUrl'] ?? 'https://api.deepseek.com/v1').toString());
    final rawModel = (s['model'] ?? 'deepseek-v4-pro').toString();
    final fixedModel = (rawModel == 'deepseek-v4.1-flash' || rawModel == 'deepseek-v4-flash' || rawModel == 'deepseek-v4-flash-vision-exp') ? 'deepseek-flash' : (rawModel == 'deepseek-v4.1-pro' ? 'deepseek-v4-pro' : rawModel);
    if (fixedModel != rawModel) s['model'] = fixedModel;
    _model = TextEditingController(text: fixedModel);
    _key = TextEditingController(text: (s['apiKey'] ?? '').toString());
    _webKey = TextEditingController(text: (s['webSearchKey'] ?? '').toString());
    _webSearch = s['webSearch'] != false;
    _thinkChat = s['thinkChat'] != false;
    _showTokenUsage = s['showTokenUsage'] != false;
    _showRequestDebug = s['showRequestDebug'] != false;
    _effort = (s['thinkEffort'] ?? 'high').toString();
  }

  @override
  void dispose() {
    _base.dispose();
    _model.dispose();
    _key.dispose();
    _webKey.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final s = widget.store.settings;
    s['baseUrl'] = _base.text.trim();
    var mm = _model.text.trim();
    if (mm == 'deepseek-v4.1-flash' || mm == 'deepseek-v4-flash' || mm == 'deepseek-v4-flash-vision-exp') mm = 'deepseek-flash';
    if (mm == 'deepseek-v4.1-pro') mm = 'deepseek-v4-pro';
    s['model'] = mm.isEmpty ? 'deepseek-v4-pro' : mm;
    s['apiKey'] = _key.text.trim();
    s['webSearch'] = _webSearch;
    s['webSearchKey'] = _webKey.text.trim();
    s['thinkChat'] = _thinkChat;
    s['showTokenUsage'] = _showTokenUsage;
    s['showRequestDebug'] = _showRequestDebug;
    s['thinkEffort'] = _effort;
    await widget.store.saveSettings();
  }

  @override
  Widget build(BuildContext context) {
    return _SubScaffold(
      theme: AppTheme.of((widget.store.settings['theme'] ?? 'day').toString()),
      title: '模型与接口',
      onSave: _save,
      children: [
        _Field(label: '接口地址（OpenAI 兼容）', child: TextField(controller: _base, decoration: _deco(theme: _th), keyboardType: TextInputType.url)),
        _Field(
          label: '模型（可点右侧箭头选择，也可手动输入）',
          child: TextField(
            controller: _model,
            decoration: _deco(theme: _th).copyWith(
              suffixIcon: PopupMenuButton<String>(
                icon: const Icon(Icons.expand_more, size: 22),
                tooltip: '选择模型',
                onSelected: (v) {
                  setState(() => _model.text = v);
                },
                itemBuilder: (_) => const [
                  PopupMenuItem<String>(
                    value: 'deepseek-flash',
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text('deepseek-flash'),
                        Text('DeepSeek V4.1 Flash · 快、便宜，支持图片', style: TextStyle(fontSize: 11, color: Colors.grey)),
                      ],
                    ),
                  ),
                  PopupMenuItem<String>(
                    value: 'deepseek-v4-pro',
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text('deepseek-v4-pro'),
                        Text('DeepSeek V4 Pro · 更强，不支持图片', style: TextStyle(fontSize: 11, color: Colors.grey)),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
        _Field(
          label: 'API Key',
          hint: '只保存在这台手机的应用目录里',
          child: TextField(
            controller: _key,
            decoration: _deco(theme: _th).copyWith(
              suffixIcon: IconButton(
                icon: Icon(_showKey ? Icons.visibility_off_outlined : Icons.visibility_outlined, size: 20),
                onPressed: () => setState(() => _showKey = !_showKey),
              ),
            ),
            obscureText: !_showKey,
            autocorrect: false,
            enableSuggestions: false,
          ),
        ),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: const Text('联网', style: TextStyle(fontSize: 14)),
          subtitle: const Text('需要查最新消息或看网页时由 助手 自己决定；语音通话不联网', style: TextStyle(fontSize: 12)),
          value: _webSearch,
          activeColor: _th.accent,
          onChanged: (v) => setState(() => _webSearch = v),
        ),
        _Field(
          label: '搜索 API Key（Tavily）',
          hint: '只保存在本机，不写进备份；读网页不需要它',
          child: TextField(
            controller: _webKey,
            decoration: _deco(theme: _th).copyWith(
              suffixIcon: IconButton(
                icon: Icon(_showWebKey ? Icons.visibility_off_outlined : Icons.visibility_outlined, size: 20),
                onPressed: () => setState(() => _showWebKey = !_showWebKey),
              ),
            ),
            obscureText: !_showWebKey,
            autocorrect: false,
            enableSuggestions: false,
          ),
        ),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: const Text('聊天用思考', style: TextStyle(fontSize: 14)),
          subtitle: const Text('每次多花一点 token', style: TextStyle(fontSize: 12)),
          value: _thinkChat,
          activeColor: _th.accent,
          onChanged: (v) => setState(() => _thinkChat = v),
        ),
        _Field(
          label: '思考强度',
          child: DropdownButtonFormField<String>(
            value: _effort,
            decoration: _deco(theme: _th),
            items: const [
              DropdownMenuItem(value: 'low', child: Text('low · 想得少')),
              DropdownMenuItem(value: 'high', child: Text('high · 默认')),
              DropdownMenuItem(value: 'max', child: Text('max · 想得久')),
            ],
            onChanged: (v) => setState(() => _effort = v ?? 'high'),
          ),
        ),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: const Text('显示 Token 用量', style: TextStyle(fontSize: 14)),
          subtitle: const Text('每条回复下方显示输入 / 输出 / 合计 token', style: TextStyle(fontSize: 12)),
          value: _showTokenUsage,
          activeColor: _th.accent,
          onChanged: (v) => setState(() => _showTokenUsage = v),
        ),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: const Text('显示模型请求调试', style: TextStyle(fontSize: 14)),
          subtitle: const Text('每条回复下方显示“查看模型请求 · 记忆X条 · 原文Y条”入口；关闭只是隐藏，不影响记忆召回', style: TextStyle(fontSize: 12)),
          value: _showRequestDebug,
          activeColor: _th.accent,
          onChanged: (v) => setState(() => _showRequestDebug = v),
        ),
      ],
    );
  }
}

class _DisplaySettings extends StatefulWidget {
  final ChatStore store;
  const _DisplaySettings({required this.store});
  @override
  State<_DisplaySettings> createState() => _DisplaySettingsState();
}

class _DisplaySettingsState extends State<_DisplaySettings> {
  AppTheme get _th => AppTheme.of((widget.store.settings['theme'] ?? 'day').toString());

  bool _split = true;
  bool _thinkShow = true;
  bool _thinkChat = false;
  bool _thinkOpen = false;
  bool _notifyOn = true;
  bool _notifyPreview = true;
  bool _shareAuto = true;
  String _motion = 'on';
  String _font = 'sys';
  String _fs = 'm';

  @override
  void initState() {
    super.initState();
    final s = widget.store.settings;
    _split = s['bubbleSplit'] != false;
    _thinkShow = s['thinkShow'] != false;
    _thinkChat = s['thinkChat'] == true;
    _thinkOpen = s['thinkOpen'] == true;
    _notifyOn = s['notifyOn'] != false;
    _notifyPreview = s['notifyPreview'] != false;
    _shareAuto = s['shareAuto'] != false;
    _motion = (s['motion'] ?? 'on').toString();
    _font = (s['font'] ?? 'sys').toString();
    _fs = (s['fs'] ?? 'm').toString();
  }

  Future<void> _save() async {
    final s = widget.store.settings;
    s['bubbleSplit'] = _split;
    s['thinkShow'] = _thinkShow;
    s['thinkChat'] = _thinkChat;
    s['thinkOpen'] = _thinkOpen;
    s['notifyOn'] = _notifyOn;
    s['notifyPreview'] = _notifyPreview;
    s['shareAuto'] = _shareAuto;
    s['motion'] = _motion;
    s['font'] = _font;
    s['fs'] = _fs;
    await widget.store.saveSettings();
  }

  Widget _seg(List<String> labels, List<String> values, String cur, void Function(String) onPick) {
    return Wrap(
      spacing: 8,
      children: [
        for (var i = 0; i < values.length; i++)
          GestureDetector(
            onTap: () => onPick(values[i]),
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
              decoration: BoxDecoration(
                color: cur == values[i] ? _th.accent : _th.paper2,
                borderRadius: BorderRadius.circular(9),
                border: Border.all(color: _th.line),
              ),
              child: Text(labels[i], style: TextStyle(fontSize: 13, color: cur == values[i] ? _th.userTextColor : _th.soft)),
            ),
          ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    return _SubScaffold(
      theme: AppTheme.of((widget.store.settings['theme'] ?? 'day').toString()),
      title: '对话与显示',
      onSave: _save,
      children: [
        _Field(label: '字号', child: _seg(['小', '中', '大'], ['s', 'm', 'l'], _fs, (v) => setState(() => _fs = v))),
        _Field(label: '字体', child: _seg(['系统', '衬线', '圆体'], ['sys', 'serif', 'round'], _font, (v) => setState(() => _font = v))),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: const Text('一句一气泡', style: TextStyle(fontSize: 14)),
          subtitle: const Text('长回复拆成多个小气泡，最多 6 个', style: TextStyle(fontSize: 12)),
          value: _split,
          activeColor: _th.accent,
          onChanged: (v) => setState(() => _split = v),
        ),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: const Text('显示思考链', style: TextStyle(fontSize: 14)),
          subtitle: const Text('回复上方那条小胶囊', style: TextStyle(fontSize: 12)),
          value: _thinkShow,
          activeColor: _th.accent,
          onChanged: (v) => setState(() => _thinkShow = v),
        ),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: const Text('默认展开思考链', style: TextStyle(fontSize: 14)),
          subtitle: const Text('不勾就是收起', style: TextStyle(fontSize: 12)),
          value: _thinkOpen,
          activeColor: _th.accent,
          onChanged: (v) => setState(() => _thinkOpen = v),
        ),
        _Field(label: '动效', child: _seg(['开', '减弱', '关'], ['on', 'less', 'off'], _motion, (v) => setState(() => _motion = v))),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: Text('消息通知', style: TextStyle(fontSize: 14, color: _th.ink)),
          subtitle: Text('后台收到回复弹横幅', style: TextStyle(fontSize: 12, color: _th.soft)),
          value: _notifyOn,
          activeColor: _th.accent,
          onChanged: (v) => setState(() => _notifyOn = v),
        ),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: Text('分享后自动发送', style: TextStyle(fontSize: 14, color: _th.ink)),
          subtitle: Text('从别的 App 分享进来时直接发出，不用再点发送', style: TextStyle(fontSize: 12, color: _th.soft)),
          value: _shareAuto,
          activeColor: _th.accent,
          onChanged: (v) => setState(() => _shareAuto = v),
        ),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: Text('通知预览', style: TextStyle(fontSize: 14, color: _th.ink)),
          subtitle: Text('关了只显示“发来一条消息”', style: TextStyle(fontSize: 12, color: _th.soft)),
          value: _notifyPreview,
          activeColor: _th.accent,
          onChanged: (v) => setState(() => _notifyPreview = v),
        ),
      ],
    );
  }
}

class _MemorySettings extends StatefulWidget {
  final ChatStore store;
  const _MemorySettings({required this.store});
  @override
  State<_MemorySettings> createState() => _MemorySettingsState();
}

class _MemorySettingsState extends State<_MemorySettings> {
  AppTheme get _th => AppTheme.of((widget.store.settings['theme'] ?? 'day').toString());
  bool _busyMem = false;
  bool _auto = true;
  bool _autoConfirm = false;
  String _query = '';
  final _addCtrl = TextEditingController();
  final _searchCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    _auto = widget.store.settings['memoryAuto'] != false;
    _autoConfirm = widget.store.settings['memoryAutoConfirm'] == true;
    widget.store.loadPending().then((_) {
      if (mounted) setState(() {});
    });
  }

  @override
  void dispose() {
    _addCtrl.dispose();
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    widget.store.settings['memoryAuto'] = _auto;
    widget.store.settings['memoryAutoConfirm'] = _autoConfirm;
    await widget.store.saveSettings();
  }

  Future<void> _add() async {
    final t = _addCtrl.text.trim();
    if (t.isEmpty) return;
    final now = DateTime.now().millisecondsSinceEpoch;
    widget.store.memories.add({
      'id': 'mn${now.toRadixString(36)}',
      'title': t,
      'body': '',
      'owner': 'user',
      'score': 3,
      'hits': 0,
      'created': now,
      'source': 'manual',
      'pinned': false,
      'evidence': '',
      'kind': 'fact',
      'tags': <String>[],
      'links': <String>[],
    });
    await widget.store.saveMemories();
    _addCtrl.clear();
    setState(() {});
  }

  Future<void> _del(int i) async {
    widget.store.memories.removeAt(i);
    await widget.store.saveMemories();
    setState(() {});
  }

  Future<void> _togglePin(int i) async {
    final m = widget.store.memories[i];
    m['pinned'] = m['pinned'] != true;
    await widget.store.saveMemories();
    setState(() {});
  }

  Future<void> _acceptPending(int i) async {
    final it = widget.store.pendingMem[i];
    final now = DateTime.now().millisecondsSinceEpoch;
    final merged = MemoryRepo.mergeInto(widget.store.memories, it, sameDayOnly: true);
    if (merged == null) {
      widget.store.memories.add({
        'id': 'mn${now.toRadixString(36)}',
        'title': (it['title'] ?? '').toString(),
        'body': (it['body'] ?? '').toString(),
        'owner': (it['owner'] ?? 'user').toString(),
        'score': it['score'] ?? 3,
        'hits': 0,
        'created': now,
        'source': (it['source'] ?? 'chat').toString(),
        'pinned': false,
        'evidence': (it['evidence'] ?? '').toString(),
        'kind': (it['kind'] ?? 'fact').toString(),
        'tags': it['tags'] ?? <String>[],
        'date': (it['date'] ?? '').toString(),
      });
    }
    widget.store.pendingMem.removeAt(i);
    await widget.store.saveMemories();
    await widget.store.savePending();
    setState(() {});
  }

  Future<void> _dropPending(int i) async {
    widget.store.pendingMem.removeAt(i);
    await widget.store.savePending();
    setState(() {});
  }

  /// 立即整理：对齐旧页面手动「整理」（读最近几轮 → 模型提取 → 进待确认）
  Future<void> _runTidy() async {
    if (_busyMem) return;
    setState(() => _busyMem = true);
    String msg = '';
    try {
      final hist = widget.store.history.where((m) => m['note'] != true && m['_live'] != true).toList();
      final tail = hist.length > 16 ? hist.sublist(hist.length - 16) : hist;
      final rounds = (tail.length / 2).floor();
      if (rounds < 2) {
        msg = '这段只有 $rounds 轮，至少要有 2 轮';
      } else {
        final added = await ChatApi.extractMemories(
          settings: widget.store.settings,
          history: tail,
          existing: widget.store.memories,
        );
        var addedN = 0;
        for (final it in added) {
          final title = (it['title'] ?? '').toString().trim();
          final body = (it['body'] ?? '').toString().trim();
          if (title.isEmpty && body.isEmpty) continue;
          final owner = (it['owner'] ?? 'user').toString();
          final now = DateTime.now().millisecondsSinceEpoch;
          widget.store.pendingMem.add(<String, dynamic>{
            'id': 'mn${now.toRadixString(36)}${addedN}',
            'title': title,
            'body': body,
            'owner': owner,
            'score': (it['score'] as num? ?? 3).toInt(),
            'hits': 0,
            'created': now,
            'source': 'chat',
            'pinned': false,
            'evidence': (it['evidence'] ?? '').toString(),
            'kind': (it['kind'] ?? 'fact').toString(),
            'tags': it['tags'] ?? <String>[],
            'mood': (it['mood'] ?? '').toString(),
            'date': (it['date'] ?? '').toString(),
            'links': it['links'] ?? <String>[],
          });
          addedN++;
        }
        await widget.store.savePending();
        msg = addedN > 0 ? '生成 $addedN 条，进待确认' : '没有新内容可整理';
      }
    } catch (e) {
      msg = '整理失败：$e';
    }
    if (!mounted) return;
    setState(() => _busyMem = false);
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
  }

  /// 清理：去掉空标题、重复标题、重复正文
  Future<void> _tidy() async {
    final seen = <String>{};
    final out = <Map<String, dynamic>>[];
    for (final m in widget.store.memories) {
      final t = (m['title'] ?? '').toString().trim();
      final b = (m['body'] ?? '').toString().trim();
      if (t.isEmpty && b.isEmpty) continue;
      final key = '${t.toLowerCase()}||${b.toLowerCase()}';
      if (seen.contains(key)) continue;
      seen.add(key);
      out.add(m);
    }
    final removed = widget.store.memories.length - out.length;
    widget.store.memories = out;
    await widget.store.saveMemories();
    setState(() {});
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('已清理 $removed 条重复/空记忆')));
    }
  }

  @override
  Widget build(BuildContext context) {
    final q = _query.trim().toLowerCase();
    final all = widget.store.memories;
    final pinned = all.where((m) => m['pinned'] == true).length;
    final pend = widget.store.pendingMem;
    return _SubScaffold(
      theme: _th,
      title: '记忆',
      onSave: _save,
      children: [
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(color: _th.paper2, borderRadius: BorderRadius.circular(12)),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text('记忆库现有 ${all.length} 条', style: TextStyle(fontSize: 14, color: _th.ink)),
              Text('置顶 $pinned 条 · 待确认 ${pend.length} 条', style: TextStyle(fontSize: 12.5, color: _th.soft)),
            ],
          ),
        ),
        const SizedBox(height: 10),
        SizedBox(
          width: double.infinity,
          child: OutlinedButton(
            onPressed: () => Navigator.of(context).push(
              MaterialPageRoute<void>(builder: (_) => Memory3dPage(store: widget.store)),
            ),
            child: Text('打开记忆库（3D）', style: TextStyle(fontSize: 13, color: _th.accent)),
          ),
        ),
        const SizedBox(height: 6),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: Text('自动记住新事情', style: TextStyle(fontSize: 14, color: _th.ink)),
          subtitle: Text('回复后自动整理最近几轮对话（最多 6 条，需原话验证）· 模型在记忆库里选', style: TextStyle(fontSize: 12, color: _th.soft)),
          value: _auto,
          activeColor: _th.accent,
          onChanged: (v) => setState(() => _auto = v),
        ),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: Text('自动确认', style: TextStyle(fontSize: 14, color: _th.ink)),
          subtitle: Text('不开就进待确认', style: TextStyle(fontSize: 12, color: _th.soft)),
          value: _autoConfirm,
          activeColor: _th.accent,
          onChanged: (v) => setState(() => _autoConfirm = v),
        ),
        const SizedBox(height: 6),
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _addCtrl,
                decoration: _deco(theme: _th).copyWith(hintText: '记一句…（如：她讨厌黄豆表情包）'),
                onSubmitted: (_) => _add(),
              ),
            ),
            const SizedBox(width: 8),
            FilledButton(
              onPressed: _add,
              style: FilledButton.styleFrom(backgroundColor: _th.accent, minimumSize: const Size(48, 46)),
              child: const Icon(Icons.add, color: Colors.white),
            ),
          ],
        ),
        const SizedBox(height: 8),
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _searchCtrl,
                decoration: _deco(theme: _th).copyWith(hintText: '搜索记忆…'),
                onChanged: (v) => setState(() => _query = v),
              ),
            ),
            const SizedBox(width: 8),
            TextButton(
              onPressed: _tidy,
              child: const Text('清理重复', style: TextStyle(fontSize: 13)),
            ),
            const SizedBox(width: 4),
            TextButton(
              onPressed: _busyMem ? null : _runTidy,
              child: Text(_busyMem ? '整理中…' : '立即整理', style: const TextStyle(fontSize: 13)),
            ),
          ],
        ),
        if (pend.isNotEmpty) ...[
          const SizedBox(height: 12),
          Text('待确认（${pend.length}）', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: _th.ink)),
          const SizedBox(height: 6),
          for (var i = 0; i < pend.length; i++)
            Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              decoration: BoxDecoration(color: _th.paper2, borderRadius: BorderRadius.circular(10), border: Border.all(color: _th.line)),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text((pend[i]['title'] ?? '').toString(), style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: _th.ink)),
                  if ((pend[i]['body'] ?? '').toString().trim().isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 2),
                      child: Text((pend[i]['body'] ?? '').toString(), style: TextStyle(fontSize: 12.5, height: 1.6, color: _th.soft)),
                    ),
                  const SizedBox(height: 6),
                  Row(
                    children: [
                      TextButton(onPressed: () => _acceptPending(i), child: const Text('收下', style: TextStyle(fontSize: 12.5))),
                      TextButton(onPressed: () => _dropPending(i), child: const Text('忽略', style: TextStyle(fontSize: 12.5))),
                    ],
                  ),
                ],
              ),
            ),
        ],
        const SizedBox(height: 10),
        if (all.where((m) => q.isEmpty || '${m['title'] ?? ''} ${m['body'] ?? ''}'.toLowerCase().contains(q)).isEmpty)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 18),
            child: Center(child: Text(q.isEmpty ? '还没有记下什么。' : '没有匹配的记忆。', style: TextStyle(fontSize: 13, color: _th.soft))),
          ),
        for (var i = 0; i < all.length; i++)
          if (q.isEmpty || '${all[i]['title'] ?? ''} ${all[i]['body'] ?? ''}'.toLowerCase().contains(q))
            Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              decoration: BoxDecoration(color: _th.paper2, borderRadius: BorderRadius.circular(10), border: Border.all(color: _th.line)),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        if ((all[i]['title'] ?? '').toString().trim().isNotEmpty)
                          Text((all[i]['title'] ?? '').toString(), style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: _th.ink)),
                        if ((all[i]['body'] ?? '').toString().trim().isNotEmpty)
                          Padding(
                            padding: const EdgeInsets.only(top: 2),
                            child: Text((all[i]['body'] ?? '').toString(), style: TextStyle(fontSize: 12.5, height: 1.6, color: _th.soft)),
                          ),
                      ],
                    ),
                  ),
                  GestureDetector(
                    onTap: () => _togglePin(i),
                    child: Padding(
                      padding: const EdgeInsets.all(6),
                      child: Icon(all[i]['pinned'] == true ? Icons.push_pin : Icons.push_pin_outlined, size: 16, color: all[i]['pinned'] == true ? _th.accent : _th.soft),
                    ),
                  ),
                  GestureDetector(
                    onTap: () => _del(i),
                    child: Padding(
                      padding: const EdgeInsets.all(6),
                      child: Icon(Icons.close, size: 16, color: _th.soft),
                    ),
                  ),
                ],
              ),
            ),
      ],
    );
  }
}

class _OtherSettings extends StatefulWidget {
  final ChatStore store;
  final VoidCallback onOpenOldPages;
  const _OtherSettings({required this.store, required this.onOpenOldPages});

  @override
  State<_OtherSettings> createState() => _OtherSettingsState();
}

class _OtherSettingsState extends State<_OtherSettings> {
  AppTheme get _th => AppTheme.of((widget.store.settings['theme'] ?? 'day').toString());
  bool _whaleOn = false;

  @override
  void initState() {
    super.initState();
    _whaleOn = widget.store.settings['whale'] is Map && (widget.store.settings['whale'] as Map)['visible'] == true;
  }

  Future<void> _toggleWhale(bool v) async {
    final c = Map<String, dynamic>.from(widget.store.settings['whale'] ?? {});
    c['visible'] = v;
    widget.store.settings['whale'] = c;
    await widget.store.saveSettings();
    setState(() => _whaleOn = v);
  }

  @override
  Widget build(BuildContext context) {
    final store = widget.store;
    final onOpenOldPages = widget.onOpenOldPages;
    return _SubScaffold(
      theme: AppTheme.of((store.settings['theme'] ?? 'day').toString()),
      title: '其他',
      children: [
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: const Text('悬浮鲸鱼', style: TextStyle(fontSize: 14)),
          subtitle: const Text('聊天页右下角出现一只小鲸鱼，可拖动、贴边', style: TextStyle(fontSize: 12)),
          value: _whaleOn,
          activeColor: _th.accent,
          onChanged: _toggleWhale,
        ),
        Material(
          color: _th.paper2,
          borderRadius: BorderRadius.circular(12),
          child: ListTile(
            leading: Icon(Icons.layers_outlined, color: _th.soft),
            title: const Text('打开旧页面', style: TextStyle(fontSize: 14.5)),
            subtitle: const Text('钱包、音乐、魚信、表情包、语音和完整记忆库等旧功能暂时都在这里', style: TextStyle(fontSize: 12)),
            trailing: const Icon(Icons.chevron_right_rounded),
            onTap: () {
              Navigator.of(context).pop();
              onOpenOldPages();
            },
          ),
        ),
        const SizedBox(height: 16),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 4),
          child: Text('版本 · Lunelay Flutter 原生聊天 v43', style: TextStyle(fontSize: 12.5, color: _th.soft.withValues(alpha: 0.85))),
        ),
      ],
    );
  }
}


class _ThemeSettings extends StatefulWidget {
  final ChatStore store;
  const _ThemeSettings({required this.store});
  @override
  State<_ThemeSettings> createState() => _ThemeSettingsState();
}

class _ThemeSettingsState extends State<_ThemeSettings> {
  AppTheme get _th => AppTheme.of((widget.store.settings['theme'] ?? 'day').toString());

  late String _theme;
  late bool _dots;

  @override
  void initState() {
    super.initState();
    _theme = (widget.store.settings['theme'] ?? 'day').toString();
    _dots = widget.store.settings['dots'] == true;
  }

  Future<void> _save() async {
    widget.store.settings['theme'] = _theme;
    widget.store.settings['dots'] = _dots;
    await widget.store.saveSettings();
  }

  @override
  Widget build(BuildContext context) {
    return _SubScaffold(
      theme: AppTheme.of(_theme),
      title: '外观主题',
      onSave: _save,
      children: [
        _Field(
          label: '主题',
          hint: '就像旧页面里那样，每套都有自己的配色和气泡样子',
          child: Wrap(
            spacing: 10,
            runSpacing: 10,
            children: AppTheme.all.map((t) {
              final on = t.id == _theme;
              return GestureDetector(
                onTap: () => setState(() => _theme = t.id),
                child: Container(
                  width: 100,
                  height: 46,
                  decoration: BoxDecoration(
                    gradient: LinearGradient(colors: [t.swatchLight, t.swatchLight, t.swatchDark], stops: const [0, 0.55, 1]),
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: on ? AppTheme.of(_theme).accent : AppTheme.of(_theme).line, width: on ? 2.5 : 1),
                  ),
                  alignment: Alignment.bottomCenter,
                  padding: const EdgeInsets.only(bottom: 5),
                  child: Text(t.name, style: TextStyle(fontSize: 11.5, color: t.dark ? Colors.white : const Color(0xFF2A2A2A), fontWeight: FontWeight.w600, shadows: const [Shadow(color: Color(0x88000000), blurRadius: 3)])),
                ),
              );
            }).toList(),
          ),
        ),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: Text('底纹（苹果波点）', style: TextStyle(fontSize: 14, color: _th.ink)),
          subtitle: Text('聊天背景铺一层小圆点', style: TextStyle(fontSize: 12, color: _th.soft)),
          value: _dots,
          activeColor: _th.accent,
          onChanged: (v) => setState(() => _dots = v),
        ),
      ],
    );
  }
}


class _TtsSettings extends StatefulWidget {
  final ChatStore store;
  const _TtsSettings({required this.store});
  @override
  State<_TtsSettings> createState() => _TtsSettingsState();
}

class _TtsSettingsState extends State<_TtsSettings> {
  AppTheme get _th => AppTheme.of((widget.store.settings['theme'] ?? 'day').toString());
  late TextEditingController _appid, _token, _voice, _sample, _cluster;
  bool _auto = false;
  bool _showToken = false;
  String _msg = '';
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    final d = TtsService.doubaoOf(widget.store.settings);
    _appid = TextEditingController(text: (d['appid'] ?? '').toString());
    _token = TextEditingController(text: (d['token'] ?? '').toString());
    _voice = TextEditingController(text: (d['voice'] ?? TtsService.defaultVoice).toString());
    _cluster = TextEditingController(text: (d['cluster'] ?? 'volcano_tts').toString());
    _sample = TextEditingController(text: (TtsService.cfgOf(widget.store.settings)['sample'] ?? '').toString());
    _auto = TtsService.cfgOf(widget.store.settings)['auto'] == true;
  }

  @override
  void dispose() {
    _appid.dispose(); _token.dispose(); _voice.dispose(); _cluster.dispose(); _sample.dispose();
    super.dispose();
  }

  void _apply() {
    final s = widget.store.settings;
    s['tts'] = {
      'provider': 'doubao',
      'auto': _auto,
      'sample': _sample.text.trim(),
      'doubao': {
        'appid': _appid.text.trim(),
        'token': _token.text.trim(),
        'voice': _voice.text.trim().isEmpty ? TtsService.defaultVoice : _voice.text.trim(),
        'cluster': _cluster.text.trim().isEmpty ? 'volcano_tts' : _cluster.text.trim(),
      },
    };
  }

  Future<void> _save() async {
    _apply();
    await widget.store.saveSettings();
  }

  Future<void> _try() async {
    _apply();
    setState(() { _busy = true; _msg = '正在合成…'; });
    try {
      final text = _sample.text.trim().isEmpty ? TtsService.defaultSample : _sample.text.trim();
      final tmp = '${widget.store.root!.path}/tts_try';
      final path = await TtsService.synthesizeToFile(text, widget.store.settings, tmp);
      await TtsService.playFile(path);
      setState(() { _msg = '正在播放：${path.split('/').last}'; _busy = false; });
    } catch (e) {
      setState(() { _msg = '失败：$e'; _busy = false; });
    }
  }

  @override
  Widget build(BuildContext context) {
    return _SubScaffold(
      theme: AppTheme.of((widget.store.settings['theme'] ?? 'day').toString()),
      title: '语音',
      onSave: _save,
      children: [
        _Field(label: '服务商', child: Text('豆包（火山引擎）', style: TextStyle(fontSize: 14, color: _th.ink))),
        _Field(label: 'AppID', child: TextField(controller: _appid, decoration: _deco(theme: _th))),
        _Field(
          label: 'Token',
          hint: '鉴权用，只在本地保存',
          child: TextField(
            controller: _token,
            obscureText: !_showToken,
            autocorrect: false,
            enableSuggestions: false,
            decoration: _deco(theme: _th).copyWith(
              suffixIcon: IconButton(
                icon: Icon(_showToken ? Icons.visibility_off_outlined : Icons.visibility_outlined, size: 20),
                onPressed: () => setState(() => _showToken = !_showToken),
              ),
            ),
          ),
        ),
        _Field(label: '音色 ID（voice_type）', hint: '例如 zh_female_shuangkuaisisi_moon_bigtts', child: TextField(controller: _voice, decoration: _deco(theme: _th))),
        _Field(label: 'Cluster', hint: '默认 volcano_tts', child: TextField(controller: _cluster, decoration: _deco(theme: _th))),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: const Text('AI 回复自动朗读', style: TextStyle(fontSize: 14)),
          subtitle: const Text('每句回复后自动读一遍（豆包音色）', style: TextStyle(fontSize: 12)),
          value: _auto,
          activeColor: _th.accent,
          onChanged: (v) => setState(() => _auto = v),
        ),
        _Field(label: '试听文字', hint: '试听时朗读的文字，留空用默认句子', child: TextField(controller: _sample, decoration: _deco(theme: _th))),
        Row(
          children: [
            FilledButton(
              onPressed: _busy ? null : _try,
              style: FilledButton.styleFrom(backgroundColor: _th.accent, foregroundColor: Colors.white),
              child: Text(_busy ? '合成中…' : '试听（合成）'),
            ),
            const SizedBox(width: 10),
            Expanded(child: Text(_msg, style: TextStyle(fontSize: 12, color: _th.soft))),
          ],
        ),
      ],
    );
  }
}


class _SfxSettings extends StatefulWidget {
  final ChatStore store;
  const _SfxSettings({required this.store});
  @override
  State<_SfxSettings> createState() => _SfxSettingsState();
}

class _SfxSettingsState extends State<_SfxSettings> {
  AppTheme get _th => AppTheme.of((widget.store.settings['theme'] ?? 'day').toString());
  bool _on = true;
  double _vol = 100;

  @override
  void initState() {
    super.initState();
    final c = Sfx.cfgOf(widget.store.settings);
    _on = c['on'] != false;
    _vol = (Sfx.volOf(widget.store.settings)).toDouble();
  }

  Future<void> _save() async {
    widget.store.settings['sfx'] = {'on': _on, 'vol': _vol.round()};
    await widget.store.saveSettings();
  }

  Future<void> _try() async {
    await _save();
    await Sfx.send(widget.store.settings);
    await Future<void>.delayed(const Duration(milliseconds: 260));
    await Sfx.recv(widget.store.settings);
  }

  @override
  Widget build(BuildContext context) {
    return _SubScaffold(
      theme: _th,
      title: '音效',
      onSave: _save,
      children: [
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: const Text('消息音效', style: TextStyle(fontSize: 14)),
          subtitle: const Text('发送「啵」、收到两声小铃、出错低音', style: TextStyle(fontSize: 12)),
          value: _on,
          activeColor: _th.accent,
          onChanged: (v) => setState(() => _on = v),
        ),
        const SizedBox(height: 6),
        Row(
          children: [
            Text('音量', style: TextStyle(fontSize: 13, color: _th.soft)),
            Expanded(
              child: Slider(
                value: _vol,
                min: 0,
                max: 100,
                divisions: 20,
                activeColor: _th.accent,
                label: '${_vol.round()}',
                onChanged: (v) => setState(() => _vol = v),
              ),
            ),
            Text('${_vol.round()}', style: TextStyle(fontSize: 13, color: _th.ink)),
          ],
        ),
        const SizedBox(height: 8),
        OutlinedButton.icon(
          onPressed: _try,
          icon: const Icon(Icons.volume_up_outlined, size: 18),
          label: const Text('试听'),
          style: OutlinedButton.styleFrom(
            foregroundColor: _th.accent,
            minimumSize: const Size.fromHeight(46),
          ),
        ),
      ],
    );
  }
}


class _CallSettings extends StatefulWidget {
  final ChatStore store;
  const _CallSettings({required this.store});
  @override
  State<_CallSettings> createState() => _CallSettingsState();
}

class _CallSettingsState extends State<_CallSettings> {
  AppTheme get _th => AppTheme.of((widget.store.settings['theme'] ?? 'day').toString());
  late TextEditingController _prompt, _intro, _voiceCtrl, _videoCtrl;
  late TextEditingController _rtAppId, _rtKey, _rtVoice, _rtModel, _rtResource, _rtAppKey;
  bool _summary = true;
  bool _debug = false;
  String _snap = 'sentence';
  String _callMode = 'live';
  int _voiceLimit = 30, _videoLimit = 20;
  List<Map<String, dynamic>> _logs = <Map<String, dynamic>>[];
  bool _logsLoaded = false;

  @override
  void initState() {
    super.initState();
    final st = widget.store.settings;
    _prompt = TextEditingController(text: (st['callPrompt'] ?? '').toString());
    _intro = TextEditingController(text: (st['callIntro'] ?? '').toString());
    _voiceCtrl = TextEditingController(text: '30');
    _videoCtrl = TextEditingController(text: '20');
    final rt = (st['callRealtime'] is Map) ? Map<String, dynamic>.from(st['callRealtime'] as Map) : <String, dynamic>{};
    final d = TtsService.doubaoOf(st);
    _rtAppId = TextEditingController(text: (rt['appid'] ?? d['appid'] ?? '').toString());
    _rtKey = TextEditingController(text: (rt['token'] ?? d['token'] ?? '').toString());
    var savedVoice = (rt['speaker'] ?? '').toString().trim();
    if (savedVoice.isEmpty || savedVoice == 'zh_female_vv_jupiter_bigtts') {
      savedVoice = (d['voice'] ?? '').toString().trim();
    }
    if (savedVoice.isEmpty) savedVoice = 'zh_female_vv_jupiter_bigtts';
    _rtVoice = TextEditingController(text: savedVoice);
    var savedModel = (rt['model'] ?? '1.3.0.0').toString();
    if (savedModel == '1.2.1.1' || savedModel == '2.2.0.0') savedModel = '1.3.0.0';
    _rtModel = TextEditingController(text: savedModel);
    _rtResource = TextEditingController(text: (rt['resource'] ?? 'volc.speech.dialog').toString());
    _rtAppKey = TextEditingController(text: (rt['appKey'] ?? 'PlgvMymc7f3tQnJ6').toString());
    _summary = st['callSummary'] != false;
    _debug = st['callDebug'] == true;
    _loadCfg();
    _loadLogs();
  }

  Future<void> _loadCfg() async {
    final root = widget.store.root?.path;
    if (root == null) return;
    final c = await CallStore.loadCfg(root);
    if (!mounted) return;
    setState(() {
      _voiceLimit = (c['voiceLimit'] is num) ? (c['voiceLimit'] as num).toInt() : 30;
      _videoLimit = (c['videoLimit'] is num) ? (c['videoLimit'] as num).toInt() : 20;
      _voiceCtrl.text = _voiceLimit.toString();
      _videoCtrl.text = _videoLimit.toString();
      _snap = (c['snapMode'] ?? 'sentence').toString();
      _callMode = (c['callMode'] ?? 'live').toString();
    });
  }

  Future<void> _loadLogs() async {
    final root = widget.store.root?.path;
    if (root == null) return;
    final logs = await CallStore.loadLogs(root);
    if (!mounted) return;
    setState(() {
      _logs = logs;
      _logsLoaded = true;
    });
  }

  @override
  void dispose() {
    _prompt.dispose();
    _intro.dispose();
    _voiceCtrl.dispose();
    _videoCtrl.dispose();
    _rtAppId.dispose();
    _rtKey.dispose();
    _rtVoice.dispose();
    _rtModel.dispose();
    _rtResource.dispose();
    _rtAppKey.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final st = widget.store.settings;
    st['callPrompt'] = _prompt.text.trim();
    st['callIntro'] = _intro.text.trim();
    st['callSummary'] = _summary;
    st['callDebug'] = _debug;
    st['callRealtime'] = {
      'appid': _rtAppId.text.trim(),
      'token': _rtKey.text.trim(),
      'speaker': _rtVoice.text.trim(),
      'model': _rtModel.text.trim(),
      'resource': _rtResource.text.trim(),
      'appKey': _rtAppKey.text.trim(),
    };
    await widget.store.saveSettings();
    final root = widget.store.root?.path;
    if (root != null) {
      await CallStore.saveCfg(root, {
        'voiceLimit': _voiceLimit,
        'videoLimit': _videoLimit,
        'snapMode': _snap,
        'callMode': _callMode,
      });
    }
  }

  Future<void> _openLog(Map<String, dynamic> lg) async {
    final st = widget.store.settings;
    final title = (lg['kind'] == 'video' ? '视频通话 ' : '语音通话 ') + CallStore.fmtDur((lg['dur'] as num?) ?? 0);
    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(title, style: const TextStyle(fontSize: 16)),
        content: SizedBox(
          width: double.maxFinite,
          child: ListView(
            shrinkWrap: true,
            children: [
              for (final x in ((lg['lines'] as List?) ?? const []))
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: RichText(
                    text: TextSpan(
                      style: TextStyle(fontSize: 13.5, height: 1.6, color: _th.ink),
                      children: [
                        TextSpan(
                          text: (x is Map && x['who'] == 'me')
                              ? '${st['nick'] ?? st['nameMe'] ?? '我'}：'
                              : '${st['nameHe'] ?? '对方'}：',
                          style: TextStyle(color: _th.soft),
                        ),
                        TextSpan(text: x is Map ? (x['text'] ?? '').toString().replaceAll('[语音]', '') : ''),
                      ],
                    ),
                  ),
                ),
              if (((lg['lines'] as List?) ?? const []).isEmpty)
                Text('这次通话没有文字记录。', style: TextStyle(fontSize: 13, color: _th.soft)),
            ],
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.of(ctx).pop(), child: const Text('关闭')),
        ],
      ),
    );
  }

  Future<void> _clearLogs() async {
    final root = widget.store.root?.path;
    if (root == null) return;
    await CallStore.clearLogs(root);
    setState(() => _logs = <Map<String, dynamic>>[]);
  }

  @override
  Widget build(BuildContext context) {
    return _SubScaffold(
      theme: _th,
      title: '通话',
      onSave: _save,
      children: [
        _Field(label: '通话提示词', hint: '可用 {{用户}} 与 {{角色}} 代表双方', child: TextField(controller: _prompt, maxLines: 3, decoration: _deco(theme: _th))),
        _Field(label: '通话开场白', hint: '留空则不播放', child: TextField(controller: _intro, maxLines: 2, decoration: _deco(theme: _th))),
        _Field(
          label: '说话方式',
          hint: '连续对话：麦克风常开，停顿自动断句并发送，AI 说完继续听；点按说话：每次点麦克风开始/结束',
          child: _CallSeg(['连续对话', '点按说话', '豆包实时'], ['live', 'tap', 'realtime'], _callMode, (v) => setState(() => _callMode = v), theme: _th),
        ),
        if (_callMode == 'realtime') ...[
          _Field(label: '实时语音 · API Key', hint: '控制台 > API Key 管理 获取；不是旧版 Access Token', child: TextField(controller: _rtKey, decoration: _deco(theme: _th))),
          _Field(label: '实时语音 · 音色 ID', hint: '默认跟随豆包 TTS 音色；也可填 ICL_uranus_zh_male_cixingnansang_tob', child: TextField(controller: _rtVoice, decoration: _deco(theme: _th))),
          _Field(label: '实时语音 · 模型版本', hint: '默认 1.3.0.0', child: TextField(controller: _rtModel, decoration: _deco(theme: _th))),
          Text('豆包 Seed-Realtime 1.0：麦克风 PCM 直接上行，服务端返回的音频流边收边播；不经过本地 ASR 和 TTS。', style: TextStyle(fontSize: 12, color: _th.soft)),
        ],
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: const Text('结束后摘要', style: TextStyle(fontSize: 14)),
          subtitle: const Text('把通话内容摘要记进记忆（不显示在聊天里）', style: TextStyle(fontSize: 12)),
          value: _summary,
          activeColor: _th.accent,
          onChanged: (v) => setState(() => _summary = v),
        ),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: const Text('调试信息', style: TextStyle(fontSize: 14)),
          subtitle: const Text('在通话界面显示播放诊断', style: TextStyle(fontSize: 12)),
          value: _debug,
          activeColor: _th.accent,
          onChanged: (v) => setState(() => _debug = v),
        ),
        _Field(
          label: '语音单次上限（分钟）',
          child: TextField(
            keyboardType: TextInputType.number,
            controller: _voiceCtrl,
            decoration: _deco(theme: _th),
            onChanged: (v) {
              final n = int.tryParse(v.trim());
              if (n != null && n > 0) _voiceLimit = n;
            },
          ),
        ),
        _Field(
          label: '视频单次上限（分钟）',
          child: TextField(
            keyboardType: TextInputType.number,
            controller: _videoCtrl,
            decoration: _deco(theme: _th),
            onChanged: (v) {
              final n = int.tryParse(v.trim());
              if (n != null && n > 0) _videoLimit = n;
            },
          ),
        ),
        _Field(
          label: '画面识别',
          child: _CallSeg(['每次说完截一帧', '每 10 秒一帧', '关闭'], ['sentence', '10s', 'off'], _snap, (v) => setState(() => _snap = v), theme: _th),
        ),
        const SizedBox(height: 14),
        Row(
          children: [
            Text('通话记录（${_logs.length}）', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: _th.ink)),
            const Spacer(),
            if (_logs.isNotEmpty)
              TextButton(onPressed: _clearLogs, child: const Text('清空', style: TextStyle(fontSize: 12.5))),
          ],
        ),
        if (!_logsLoaded)
          Padding(padding: const EdgeInsets.symmetric(vertical: 12), child: Text('读取中…', style: TextStyle(fontSize: 12.5, color: _th.soft))),
        if (_logsLoaded && _logs.isEmpty)
          Padding(padding: const EdgeInsets.symmetric(vertical: 12), child: Text('还没有通话记录。', style: TextStyle(fontSize: 12.5, color: _th.soft))),
        for (final lg in _logs)
          Container(
            margin: const EdgeInsets.only(bottom: 6),
            decoration: BoxDecoration(color: _th.paper2, borderRadius: BorderRadius.circular(10), border: Border.all(color: _th.line)),
            child: ListTile(
              dense: true,
              leading: Icon(lg['kind'] == 'video' ? Icons.videocam_outlined : Icons.call_outlined, size: 20, color: _th.soft),
              title: Text(
                '${lg['kind'] == 'video' ? '视频通话' : '语音通话'} ${CallStore.fmtDur((lg['dur'] as num?) ?? 0)}',
                style: TextStyle(fontSize: 13.5, color: _th.ink),
              ),
              subtitle: Text(
                '${(lg['lines'] as List?)?.length ?? 0} 条记录',
                style: TextStyle(fontSize: 12, color: _th.soft),
              ),
              trailing: Icon(Icons.chevron_right_rounded, color: _th.soft),
              onTap: () => _openLog(lg),
            ),
          ),
      ],
    );
  }
}

class _CallSeg extends StatelessWidget {
  final AppTheme theme;
  final List<String> labels;
  final List<String> values;
  final String cur;
  final ValueChanged<String> onPick;
  const _CallSeg(this.labels, this.values, this.cur, this.onPick, {this.theme = AppTheme.kDefault});

  @override
  Widget build(BuildContext context) {
    final th = theme;
    return Wrap(
      spacing: 8,
      runSpacing: 8,
      children: [
        for (var i = 0; i < values.length; i++)
          GestureDetector(
            onTap: () => onPick(values[i]),
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
              decoration: BoxDecoration(
                color: cur == values[i] ? th.accent : th.paper2,
                borderRadius: BorderRadius.circular(9),
                border: Border.all(color: th.line),
              ),
              child: Text(labels[i], style: TextStyle(fontSize: 12.5, color: cur == values[i] ? th.userTextColor : th.soft)),
            ),
          ),
      ],
    );
  }
}


class _A11ySettings extends StatefulWidget {
  final ChatStore store;
  const _A11ySettings({required this.store});
  @override
  State<_A11ySettings> createState() => _A11ySettingsState();
}

class _A11ySettingsState extends State<_A11ySettings> {
  AppTheme get _th => AppTheme.of((widget.store.settings['theme'] ?? 'day').toString());
  bool _auto = true;
  bool _chatMode = true;
  int _maxSteps = 40;
  bool _enabled = false;
  bool _checking = true;
  String _out = '还没有结果。';
  List<String> _logs = <String>[];
  final _goalCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    final c = A11y.cfgOf(widget.store.settings);
    _auto = c['auto'] != false;
    _chatMode = c['chatMode'] != false;
    _maxSteps = c['maxSteps'] as int;
    _refreshEnabled();
    _loadLogs();
  }

  Future<void> _refreshEnabled() async {
    final e = await A11y.isEnabled();
    if (!mounted) return;
    setState(() {
      _enabled = e;
      _checking = false;
    });
  }

  Future<void> _loadLogs() async {
    final l = await A11y.logs();
    if (mounted) setState(() => _logs = l);
  }

  @override
  void dispose() {
    _goalCtrl.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    A11y.save(widget.store.settings, {
      'auto': _auto,
      'chatMode': _chatMode,
      'maxSteps': _maxSteps,
      'whitelist': '',
    });
    await widget.store.saveSettings();
  }

  Future<void> _dump() async {
    setState(() => _out = '读取中…');
    final r = await A11y.dump();
    if (!mounted) return;
    if (r['ok'] != true) {
      setState(() => _out = '失败：${r['reason'] ?? '未知'}');
      return;
    }
    final nodes = (r['nodes'] as List?) ?? const [];
    final lines = <String>['包名 ${r['package']}', '敏感界面：${r['sensitive'] == true ? '是' : '否'}', ''];
    for (var i = 0; i < nodes.length && i < 40; i++) {
      final n = nodes[i];
      if (n is! Map) continue;
      lines.add('${i + 1}. ${n['cls'] ?? ''}'
          '${n['clickable'] == true ? ' [可点]' : ''}'
          '${n['editable'] == true ? ' [可输入]' : ''}'
          ' ${n['text'] ?? '(无文字)'} @${(n['bounds'] as List?)?.join(',') ?? ''}');
    }
    setState(() => _out = lines.join('\n'));
  }

  @override
  Widget build(BuildContext context) {
    return _SubScaffold(
      theme: _th,
      title: '手机操作',
      onSave: _save,
      children: [
        Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(color: _th.paper2, borderRadius: BorderRadius.circular(10)),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                _checking ? '检查中…' : (_enabled ? '无障碍服务已开启' : '无障碍服务未开启'),
                style: TextStyle(fontSize: 13.5, color: _enabled ? _th.accent : _th.soft, fontWeight: FontWeight.w600),
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  OutlinedButton(onPressed: A11y.openSettings, child: const Text('去系统无障碍里开启', style: TextStyle(fontSize: 13))),
                  const SizedBox(width: 8),
                  TextButton(onPressed: _refreshEnabled, child: const Text('重新检查', style: TextStyle(fontSize: 13))),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 8),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: const Text('自动执行', style: TextStyle(fontSize: 14)),
          subtitle: const Text('不再逐步确认，直接一步步做', style: TextStyle(fontSize: 12)),
          value: _auto,
          activeColor: _th.accent,
          onChanged: (v) => setState(() => _auto = v),
        ),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: const Text('聊天里直接指挥', style: TextStyle(fontSize: 14)),
          subtitle: const Text('在对话里说「帮我点开设置」就能动手机', style: TextStyle(fontSize: 12)),
          value: _chatMode,
          activeColor: _th.accent,
          onChanged: (v) => setState(() => _chatMode = v),
        ),
        _Field(
          label: '单次任务最多几步',
          child: Row(
            children: [
              Expanded(
                child: Slider(
                  value: _maxSteps.toDouble(),
                  min: 1,
                  max: 60,
                  divisions: 59,
                  activeColor: _th.accent,
                  label: '$_maxSteps',
                  onChanged: (v) => setState(() => _maxSteps = v.round()),
                ),
              ),
              Text('$_maxSteps', style: TextStyle(fontSize: 13, color: _th.ink)),
            ],
          ),
        ),
        _Field(
          label: '让他做一件事',
          hint: '注意：目前只做设置与状态读取，自动跑任务还没接入',
          child: TextField(
            controller: _goalCtrl,
            decoration: _deco(theme: _th).copyWith(hintText: '例如：打开设置，看看电池还剩多少，然后返回'),
          ),
        ),
        const SizedBox(height: 4),
        Text('手动试一下', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: _th.ink)),
        const SizedBox(height: 6),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            OutlinedButton(onPressed: _dump, child: const Text('读当前界面', style: TextStyle(fontSize: 13))),
            OutlinedButton(
              onPressed: () async {
                final r = await A11y.dump();
                final nodes = (r['nodes'] as List?) ?? const [];
                for (final n in nodes) {
                  if (n is Map && n['clickable'] == true) {
                    final b = (n['bounds'] as List?) ?? const [];
                    if (b.length == 4) {
                      final ok = await A11y.clickAt(((b[0] + b[2]) ~/ 2), ((b[1] + b[3]) ~/ 2));
                      if (mounted) setState(() => _out = ok ? '点了第一个可点项' : '点击失败');
                      return;
                    }
                  }
                }
                if (mounted) setState(() => _out = '没找到可点项');
              },
              child: const Text('点第一个可点项', style: TextStyle(fontSize: 13)),
            ),
            OutlinedButton(
              onPressed: () async {
                final ok = await A11y.inputText('你好');
                if (mounted) setState(() => _out = ok ? '写入成功' : '写入失败');
              },
              child: const Text('往输入框写一句', style: TextStyle(fontSize: 13)),
            ),
          ],
        ),
        const SizedBox(height: 8),
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(color: _th.paper2, borderRadius: BorderRadius.circular(10)),
          child: Text(_out, style: TextStyle(fontSize: 12, height: 1.5, color: _th.ink, fontFamily: 'monospace')),
        ),
        const SizedBox(height: 14),
        Row(
          children: [
            Text('操作日志', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: _th.ink)),
            const Spacer(),
            TextButton(onPressed: _loadLogs, child: const Text('刷新', style: TextStyle(fontSize: 12.5))),
            TextButton(
              onPressed: () async {
                await A11y.clearLogs();
                _loadLogs();
              },
              child: const Text('清空', style: TextStyle(fontSize: 12.5)),
            ),
          ],
        ),
        if (_logs.isEmpty)
          Text('—', style: TextStyle(fontSize: 12, color: _th.soft))
        else
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(color: _th.paper2, borderRadius: BorderRadius.circular(10)),
            child: Text(_logs.join('\n'), style: TextStyle(fontSize: 12, height: 1.5, color: _th.ink, fontFamily: 'monospace')),
          ),
      ],
    );
  }
}


class _BackupSettings extends StatefulWidget {
  final ChatStore store;
  const _BackupSettings({required this.store});
  @override
  State<_BackupSettings> createState() => _BackupSettingsState();
}

class _BackupSettingsState extends State<_BackupSettings> {
  AppTheme get _th => AppTheme.of((widget.store.settings['theme'] ?? 'day').toString());
  String _msg = '备份里不含 API Key，也不含背景图。';
  bool _busy = false;

  @override
  void dispose() {
    super.dispose();
  }

  String _fmtMs(int ms) {
    if (ms <= 0) return '还没有备份';
    final d = DateTime.fromMillisecondsSinceEpoch(ms);
    String p(int n) => n.toString().padLeft(2, '0');
    return '${d.year}-${p(d.month)}-${p(d.day)} ${p(d.hour)}:${p(d.minute)}';
  }

  Future<bool> _needPerm() async {
    if (await Backup.hasAllFiles()) return true;
    await Backup.openAllFiles();
    if (mounted) {
      setState(() => _msg = '请先在系统页面允许 Lunelay「所有文件访问权限」，然后回来再点一次。');
    }
    return false;
  }

  Future<void> _backupNow() async {
    final root = widget.store.root;
    if (root == null) return;
    if (!await _needPerm()) return;
    setState(() {
      _busy = true;
      _msg = '正在备份…';
    });
    try {
      final r = await Backup.exportPublic(root);
      widget.store.settings['lastBackupAt'] = DateTime.now().millisecondsSinceEpoch;
      widget.store.settings['lastBackupPath'] = r.path;
      await widget.store.saveSettings();
      if (!mounted) return;
      setState(() => _msg = '已备份 ${r.count} 个文件：\n${r.path}');
    } catch (e) {
      if (mounted) setState(() => _msg = '备份失败：$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _restoreFlow() async {
    final root = widget.store.root;
    if (root == null) return;
    if (!await _needPerm()) return;
    final files = await Backup.listPublic();
    if (!mounted) return;
    if (files.isEmpty) {
      setState(() => _msg = 'Download/AshBackup 里还没有备份文件。');
      return;
    }
    final picked = await showDialog<File>(
      context: context,
      builder: (c) => SimpleDialog(
        title: const Text('选择要恢复的备份'),
        children: files
            .map((f) => SimpleDialogOption(
                  onPressed: () => Navigator.pop(c, f),
                  child: Text(f.path.split('/').last),
                ))
            .toList(),
      ),
    );
    if (picked == null || !mounted) return;
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('确认从备份恢复？'),
        content: Text('会用 ${picked.path.split('/').last} 覆盖现在的聊天记录、记忆库（含每日小结）、表情包和设置（API Key 保留）。\n\n恢复前会先自动备份一次当前数据。'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('取消')),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('确认恢复')),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    setState(() {
      _busy = true;
      _msg = '正在备份当前数据…';
    });
    try {
      final safety = await Backup.exportPublic(root);
      final text = await picked.readAsString();
      final parsed = Backup.parse(text);
      final n = await Backup.restore(root, parsed);
      await widget.store.load();
      if (!mounted) return;
      setState(() => _msg = '已先把当前数据备份到 ${safety.path}，再从 ${picked.path.split('/').last} 恢复 $n 个文件。');
    } catch (e) {
      if (mounted) setState(() => _msg = '恢复失败：$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _exportAll() async {
    final root = widget.store.root;
    if (root == null) return;
    setState(() {
      _busy = true;
      _msg = '正在导出…';
    });
    try {
      final r = await Backup.exportAll(root);
      if (!mounted) return;
      setState(() => _msg = '已导出 ${r.count} 个文件：\n${r.path}');
    } catch (e) {
      if (mounted) setState(() => _msg = '导出失败：$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _exportChat() async {
    final root = widget.store.root;
    if (root == null) return;
    setState(() {
      _busy = true;
      _msg = '正在导出聊天记录…';
    });
    try {
      final r = await Backup.exportChatText(root, widget.store.history);
      if (!mounted) return;
      setState(() => _msg = '已导出 ${r.count} 条：\n${r.path}');
    } catch (e) {
      if (mounted) setState(() => _msg = '导出失败：$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return _SubScaffold(
      theme: _th,
      title: '备份与数据',
      children: [
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(color: _th.paper2, borderRadius: BorderRadius.circular(12)),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('自动备份（每天一次 → Download/AshBackup，保留最近 7 份）', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: _th.ink)),
              const SizedBox(height: 6),
              Text('上次备份：${_fmtMs(((widget.store.settings['lastBackupAt'] is num) ? widget.store.settings['lastBackupAt'] as num : 0).toInt())}', style: TextStyle(fontSize: 12.5, color: _th.soft)),
              const SizedBox(height: 4),
              Text('包含：聊天记录、记忆库（含每日小结）、设置、表情包；不含 API Key。', style: TextStyle(fontSize: 12, color: _th.soft)),
              const SizedBox(height: 10),
              Row(
                children: [
                  FilledButton(
                    onPressed: _busy ? null : _backupNow,
                    child: const Text('立即备份', style: TextStyle(fontSize: 13)),
                  ),
                  const SizedBox(width: 10),
                  OutlinedButton(
                    onPressed: _busy ? null : _restoreFlow,
                    child: const Text('从备份恢复', style: TextStyle(fontSize: 13)),
                  ),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        Row(
          children: [
            FilledButton(
              onPressed: _busy ? null : _exportAll,
              child: const Text('导出备份', style: TextStyle(fontSize: 13)),
            ),
            const SizedBox(width: 10),
            OutlinedButton(
              onPressed: _busy ? null : _exportChat,
              child: const Text('导出聊天记录', style: TextStyle(fontSize: 13)),
            ),
          ],
        ),
        const SizedBox(height: 14),
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(color: _th.paper2, borderRadius: BorderRadius.circular(10)),
          child: SelectableText(_msg, style: TextStyle(fontSize: 12, height: 1.6, color: _th.ink)),
        ),
        const SizedBox(height: 14),
        Text(
          '备份目录：chat / notebook / wallet / call / memory 里的 json 文件。',
          style: TextStyle(fontSize: 12, color: _th.soft, height: 1.6),
        ),
      ],
    );
  }
}


class _VisionSettings extends StatefulWidget {
  final ChatStore store;
  const _VisionSettings({required this.store});
  @override
  State<_VisionSettings> createState() => _VisionSettingsState();
}

class _VisionSettingsState extends State<_VisionSettings> {
  AppTheme get _th => AppTheme.of((widget.store.settings['theme'] ?? 'day').toString());
  bool _on = false;
  String _url = '';
  String _key = '';
  String _model = '';
  String _mode = 'desc';
  bool _busy = false;
  String _msg = '';
  bool _loaded = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final root = widget.store.root;
    if (root == null) return;
    final c = await VisionStore.load(root);
    if (!mounted) return;
    setState(() {
      _on = c['on'] == true;
      _url = (c['url'] ?? '').toString();
      _key = (c['key'] ?? '').toString();
      _model = (c['model'] ?? 'glm-4v-flash').toString();
      _mode = (c['mode'] ?? 'desc').toString();
      _loaded = true;
    });
  }

  Future<void> _save() async {
    final root = widget.store.root;
    if (root == null) return;
    final c = await VisionStore.load(root);
    c['on'] = _on;
    c['url'] = _url.trim();
    c['key'] = _key.trim();
    c['model'] = _model.trim().isEmpty ? 'glm-4v-flash' : _model.trim();
    c['mode'] = _mode;
    await VisionStore.save(root, c);
  }

  Future<void> _test() async {
    final root = widget.store.root;
    if (root == null) return;
    setState(() {
      _busy = true;
      _msg = '正在向视觉模型要一句话…';
    });
    try {
      await _save();
      final c = await VisionStore.load(root);
      if ((c['url'] ?? '').toString().trim().isEmpty) throw Exception('先填接口地址');
      if ((c['key'] ?? '').toString().trim().isEmpty) throw Exception('先填 API Key');
      final r = await VisionStore.ask(c, _sampleImageDataUrl,
          prompt: '用一句不超过 20 字的中文描述这张图。');
      if (mounted) setState(() => _msg = '识图通了：$r');
    } catch (e) {
      if (mounted) setState(() => _msg = '测试失败：$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return _SubScaffold(
      title: '识图',
      theme: _th,
      onSave: _save,
      children: [
        _Field(
          label: '启用识图',
          hint: '开启后，发图会先让视觉模型写描述，再交给聊天模型',
          child: Row(
            children: [
              Switch(value: _on, activeColor: _th.accent, onChanged: (v) => setState(() => _on = v)),
            ],
          ),
        ),
        _Field(
          label: '接口地址',
          hint: '需要兼容 OpenAI 的 /chat/completions',
          child: TextField(
            controller: TextEditingController(text: _url),
            onChanged: (v) => _url = v,
            decoration: _deco(theme: _th).copyWith(hintText: 'https://open.bigmodel.cn/api/paas/v4'),
          ),
        ),
        _Field(
          label: 'API Key',
          child: TextField(
            controller: TextEditingController(text: _key),
            obscureText: true,
            onChanged: (v) => _key = v,
            decoration: _deco(theme: _th).copyWith(hintText: '视觉模型的 Key'),
          ),
        ),
        _Field(
          label: '模型',
          child: TextField(
            controller: TextEditingController(text: _model),
            onChanged: (v) => _model = v,
            decoration: _deco(theme: _th).copyWith(hintText: 'glm-4v-flash'),
          ),
        ),
        _Field(
          label: '模式',
          child: Row(
            children: [
              for (final m in ['desc', 'text'])
                Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: GestureDetector(
                    onTap: () => setState(() => _mode = m),
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 7),
                      decoration: BoxDecoration(
                        color: _mode == m ? _th.accent : _th.paper,
                        borderRadius: BorderRadius.circular(9),
                        border: Border.all(color: _th.line),
                      ),
                      child: Text(m == 'desc' ? '写描述' : '只提文字',
                          style: TextStyle(fontSize: 12.5, color: _mode == m ? Colors.white : _th.soft)),
                    ),
                  ),
                ),
            ],
          ),
        ),
        Row(
          children: [
            OutlinedButton(
              onPressed: _busy ? null : _test,
              child: const Text('用样图试一下', style: TextStyle(fontSize: 13)),
            ),
          ],
        ),
        if (_msg.isNotEmpty)
          Container(
            margin: const EdgeInsets.only(top: 10),
            width: double.infinity,
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(color: _th.paper2, borderRadius: BorderRadius.circular(10)),
            child: SelectableText(_msg, style: TextStyle(fontSize: 12, height: 1.6, color: _th.ink)),
          ),
        if (!_loaded)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Text('正在读配置…', style: TextStyle(fontSize: 12, color: _th.soft)),
          ),
      ],
    );
  }
}

const String _sampleImageDataUrl =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAIGNIUk0AAHomAACAhAAA+gAAAIDoAAB1MAAA6mAAADqYAAAXcJy6UTwAAAAfSURBVFjD7dahDQAgDADRK0j/3n0GgQAQmEhG3d2SJ4dMD2mG+feAAAAAElFTkSuQmCC';

class _AsrSettings extends StatefulWidget {
  final ChatStore store;
  const _AsrSettings({required this.store});
  @override
  State<_AsrSettings> createState() => _AsrSettingsState();
}

class _AsrSettingsState extends State<_AsrSettings> {
  AppTheme get _th => AppTheme.of((widget.store.settings['theme'] ?? 'day').toString());
  Map<String, dynamic> _cfg = AsrStore.defaultCfg();
  String _provider = 'whisper';
  bool _loaded = false;
  String _msg = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final root = widget.store.root;
    if (root == null) return;
    final c = await AsrStore.load(root);
    if (!mounted) return;
    setState(() {
      _cfg = c;
      _provider = (c['provider'] ?? 'whisper').toString();
      if (!AsrStore.providers.containsKey(_provider)) _provider = 'volcano_bm';
      _loaded = true;
    });
  }

  Future<void> _save() async {
    final root = widget.store.root;
    if (root == null) return;
    _cfg['provider'] = _provider;
    await AsrStore.save(root, _cfg);
  }

  TextEditingController _ctl(String section, String key, [String def = '']) {
    final sec = _cfg[section];
    final v = (sec is Map && sec[key] != null) ? sec[key].toString() : def;
    return TextEditingController(text: v);
  }

  void _set(String section, String key, String val) {
    final sec = _cfg[section];
    if (sec is Map) {
      sec[key] = val;
    } else {
      _cfg[section] = <String, dynamic>{key: val};
    }
  }

  @override
  Widget build(BuildContext context) {
    final sec = _cfg[_provider];
    final m = (sec is Map) ? Map<String, dynamic>.from(sec) : <String, dynamic>{};
    final fields = <Widget>[];
    if (_provider == 'whisper') {
      fields.addAll([
        _Field(
          label: '接口地址',
          hint: '支持任何 OpenAI 兼容接口',
          child: TextField(
            controller: _ctl('whisper', 'url', 'https://api.openai.com/v1/audio/transcriptions'),
            onChanged: (v) => _set('whisper', 'url', v),
            decoration: _deco(theme: _th).copyWith(hintText: 'https://.../v1/audio/transcriptions'),
          ),
        ),
        _Field(
          label: 'API Key',
          child: TextField(
            controller: _ctl('whisper', 'key'),
            obscureText: true,
            onChanged: (v) => _set('whisper', 'key', v),
            decoration: _deco(theme: _th),
          ),
        ),
        _Field(
          label: '模型',
          child: TextField(
            controller: _ctl('whisper', 'model', 'whisper-1'),
            onChanged: (v) => _set('whisper', 'model', v),
            decoration: _deco(theme: _th).copyWith(hintText: 'whisper-1'),
          ),
        ),
        _Field(
          label: '语言（可空）',
          child: TextField(
            controller: _ctl('whisper', 'lang'),
            onChanged: (v) => _set('whisper', 'lang', v),
            decoration: _deco(theme: _th).copyWith(hintText: 'zh'),
          ),
        ),
      ]);
    } else if (_provider == 'volcano_bm') {
      fields.addAll([
        _Field(
          label: 'API Key',
          hint: '火山控制台 API Key',
          child: TextField(
            controller: _ctl('volcano_bm', 'apiKey'),
            obscureText: true,
            onChanged: (v) => _set('volcano_bm', 'apiKey', v),
            decoration: _deco(theme: _th),
          ),
        ),
        _Field(
          label: 'Resource ID',
          child: TextField(
            controller: _ctl('volcano_bm', 'resource', 'volc.seedasr.auc'),
            onChanged: (v) => _set('volcano_bm', 'resource', v),
            decoration: _deco(theme: _th).copyWith(hintText: 'volc.seedasr.auc'),
          ),
        ),
      ]);
    } else {
      fields.addAll([
        _Field(
          label: 'AppID',
          hint: '火山控制台 AppID',
          child: TextField(
            controller: _ctl('volcano', 'appid'),
            onChanged: (v) => _set('volcano', 'appid', v),
            decoration: _deco(theme: _th),
          ),
        ),
        _Field(
          label: 'Access Token',
          child: TextField(
            controller: _ctl('volcano', 'token'),
            obscureText: true,
            onChanged: (v) => _set('volcano', 'token', v),
            decoration: _deco(theme: _th),
          ),
        ),
        _Field(
          label: 'Resource ID',
          child: TextField(
            controller: _ctl('volcano', 'resource', 'volc.bigasr.auc_turbo'),
            onChanged: (v) => _set('volcano', 'resource', v),
            decoration: _deco(theme: _th).copyWith(hintText: 'volc.bigasr.auc_turbo'),
          ),
        ),
      ]);
    }

    return _SubScaffold(
      title: '语音识别',
      theme: _th,
      onSave: _save,
      children: [
        _Field(
          label: '服务商',
          child: Column(
            children: [
              for (final e in AsrStore.providers.entries)
                Padding(
                  padding: const EdgeInsets.only(bottom: 6),
                  child: GestureDetector(
                    onTap: () {
                      setState(() => _provider = e.key);
                      _save();
                    },
                    child: Container(
                      width: double.infinity,
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                      decoration: BoxDecoration(
                        color: _provider == e.key ? _th.paper2 : _th.paper,
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: _provider == e.key ? _th.accent : _th.line),
                      ),
                      child: Text(e.value,
                          style: TextStyle(fontSize: 13, color: _provider == e.key ? _th.ink : _th.soft)),
                    ),
                  ),
                ),
            ],
          ),
        ),
        ...fields,
        Text(
          '转写结果只发给聊天模型。',
          style: TextStyle(fontSize: 12, color: _th.soft, height: 1.6),
        ),
        const SizedBox(height: 10),
        Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(color: _th.paper2, borderRadius: BorderRadius.circular(10), border: Border.all(color: _th.line)),
          child: Text(
            '火山有两条路：'
            '\n'
            '· 极速版（AppID + Token）：接口一次同步返回，Resource ID 用 volc.bigasr.auc_turbo。'
            '\n'
            '· 大模型识别（API Key）：submit + query 两段式，Resource ID 用 volc.seedasr.auc。'
            '\n'
            '报 45000030 = 这个 AppID/Key 没有开通对应服务，或 Resource ID 填错了。',
            style: TextStyle(fontSize: 12, color: _th.soft, height: 1.6),
          ),
        ),
        if (_msg.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Text(_msg, style: TextStyle(fontSize: 12, color: _th.ink)),
          ),
        if (!_loaded)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Text('正在读配置…', style: TextStyle(fontSize: 12, color: _th.soft)),
          ),
      ],
    );
  }
}


class _ToneSettings extends StatefulWidget {
  final ChatStore store;
  const _ToneSettings({required this.store});
  @override
  State<_ToneSettings> createState() => _ToneSettingsState();
}

class _ToneSettingsState extends State<_ToneSettings> {
  AppTheme get _th => AppTheme.of((widget.store.settings['theme'] ?? 'day').toString());
  final AudioRecorder _recorder = AudioRecorder();
  final _url = TextEditingController(text: 'https://dashscope.aliyuncs.com/compatible-mode/v1');
  final _key = TextEditingController();
  final _model = TextEditingController(text: 'qwen3.8-omni-flash');
  int _secs = 8;
  bool _busy = false;
  bool _loaded = false;
  String _status = '还没测';
  final List<Map<String, String>> _rows = <Map<String, String>>[];

  static const String _prompt = '你是语音分析助手，只负责听，不回复，不回答说话人的问题。\n请输出 JSON：\n{"text":"逐字转写，保持原话，不润色，不纠错",\n "tone":"用不超过 30 个字描述语气：情绪、语速、音量、停顿",\n "sounds":"听到的非语言声音，比如笑声、叹气、哽咽、清嗓子、背景声；没有就写空字符串"}\n规则：只描述听得到的内容，不推断说话人的身体状况、年龄、身份或私人信息。听不清就如实写听不清。\n只输出 JSON，不要其他文字。';

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _recorder.dispose();
    _url.dispose();
    _key.dispose();
    _model.dispose();
    super.dispose();
  }

  File? get _cfgFile {
    final root = widget.store.root;
    if (root == null) return null;
    return File('${root.path}/tone.json');
  }

  Future<void> _load() async {
    try {
      final f = _cfgFile;
      if (f != null && await f.exists()) {
        final o = jsonDecode(await f.readAsString());
        if (o is Map) {
          if ((o['url'] ?? '').toString().isNotEmpty) _url.text = o['url'].toString();
          _key.text = (o['key'] ?? '').toString();
          if ((o['model'] ?? '').toString().isNotEmpty) _model.text = o['model'].toString();
          final s = int.tryParse((o['secs'] ?? '8').toString());
          if (s != null) _secs = s;
        }
      }
    } catch (_) {}
    if (mounted) setState(() => _loaded = true);
  }

  Future<void> _save() async {
    try {
      final f = _cfgFile;
      if (f == null) return;
      await f.writeAsString(jsonEncode(<String, dynamic>{
        'url': _url.text.trim().isEmpty ? 'https://dashscope.aliyuncs.com/compatible-mode/v1' : _url.text.trim(),
        'key': _key.text.trim(),
        'model': _model.text.trim().isEmpty ? 'qwen3.8-omni-flash' : _model.text.trim(),
        'secs': _secs,
        'thinking': false,
      }), flush: true);
    } catch (_) {}
  }

  String _mask(String k) {
    if (k.isEmpty) return '（未填）';
    if (k.length <= 12) return '${k.substring(0, 2)}****';
    return '${k.substring(0, 6)}…${k.substring(k.length - 4)}';
  }

  void _add(String label, String text) {
    _rows.add(<String, String>{'label': label, 'text': text});
  }

  Future<void> _test() async {
    if (_busy) return;
    await _save();
    final key = _key.text.trim();
    if (key.isEmpty) {
      setState(() {
        _status = '出错';
        _rows
          ..clear()
          ..add(<String, String>{'label': '报错', 'text': '还没填 API Key'});
      });
      return;
    }
    final root = widget.store.root;
    if (root == null) return;
    setState(() {
      _busy = true;
      _status = '录音中… ${_secs}s';
      _rows.clear();
    });
    final sw = Stopwatch()..start();
    String? path;
    try {
      final dir = Directory('${root.path}/voice/tone');
      await dir.create(recursive: true);
      path = '${dir.path}/tone-${DateTime.now().millisecondsSinceEpoch}.wav';
      await _recorder.start(const RecordConfig(
        encoder: AudioEncoder.wav,
        bitRate: 256000,
        sampleRate: 16000,
        numChannels: 1,
      ), path: path);
      var left = _secs;
      final timer = Timer.periodic(const Duration(seconds: 1), (_) {
        left--;
        if (mounted) setState(() => _status = '录音中… ${left < 0 ? 0 : left}s');
      });
      await Future<void>.delayed(Duration(seconds: _secs));
      timer.cancel();
      final recMs = sw.elapsedMilliseconds;
      String? stopped;
      try {
        stopped = await _recorder.stop();
      } catch (_) {}
      path = stopped ?? path;
      if (path == null) throw Exception('录音失败');
      final file = File(path);
      if (!await file.exists()) throw Exception('录音是空的（麦克风被占用或权限被拒）');
      final bytes = await file.readAsBytes();
      if (bytes.isEmpty) throw Exception('录音是空的（麦克风被占用或权限被拒）');
      if (bytes.length > 10 * 1024 * 1024) throw Exception('音频超过 10MB，缩短一点');
      if (mounted) setState(() => _status = '请求中…');
      final dataUrl = 'data:audio/wav;base64,${base64Encode(bytes)}';
      final base = _url.text.trim().isEmpty ? 'https://dashscope.aliyuncs.com/compatible-mode/v1' : _url.text.trim();
      final endpoint = '${base.replaceAll(RegExp(r'/+$'), '')}/chat/completions';
      final model = _model.text.trim().isEmpty ? 'qwen3.8-omni-flash' : _model.text.trim();
      final body = <String, dynamic>{
        'model': model,
        'messages': [
          {
            'role': 'user',
            'content': [
              {'type': 'text', 'text': _prompt},
              {'type': 'input_audio', 'input_audio': {'data': dataUrl, 'format': 'wav'}},
            ],
          }
        ],
        'stream': false,
        'enable_thinking': false,
      };
      final netWatch = Stopwatch()..start();
      final client = HttpClient();
      client.connectionTimeout = const Duration(seconds: 30);
      final req = await client.postUrl(Uri.parse(endpoint));
      req.headers.contentType = ContentType.json;
      req.headers.set('Authorization', 'Bearer $key');
      req.write(jsonEncode(body));
      final resp = await req.close().timeout(const Duration(seconds: 120));
      final text = await utf8.decoder.bind(resp).join();
      client.close();
      final netMs = netWatch.elapsedMilliseconds;
      final totalMs = sw.elapsedMilliseconds;
      dynamic j;
      try {
        j = jsonDecode(text);
      } catch (_) {}
      setState(() {
        _status = resp.statusCode == 200 ? '成功 · ${(netMs / 1000).toStringAsFixed(1)}s' : '失败 ${resp.statusCode}';
        if (resp.statusCode == 200 && j is Map && j['choices'] is List && (j['choices'] as List).isNotEmpty) {
          final msg = ((j['choices'] as List).first as Map)['message'];
          final raw = ((msg is Map ? msg['content'] : '') ?? '').toString().trim();
          final clean = raw.replaceFirst(RegExp(r'^```(json)?', caseSensitive: false), '').replaceFirst(RegExp(r'```$'), '').trim();
          dynamic o;
          try {
            o = jsonDecode(clean);
          } catch (_) {}
          _add('耗时', '录音 ${(recMs / 1000).toStringAsFixed(1)}s · 请求 ${(netMs / 1000).toStringAsFixed(1)}s · 合计 ${(totalMs / 1000).toStringAsFixed(1)}s');
          if (o is Map) {
            _add('转写 text', (o['text'] ?? '（空）').toString().isEmpty ? '（空）' : o['text'].toString());
            _add('语气 tone', (o['tone'] ?? '（空）').toString().isEmpty ? '（空）' : o['tone'].toString());
            final sd = o['sounds'];
            _add('声音 sounds', sd == '' ? '（空字符串）' : (sd == null ? '（空）' : sd.toString()));
          } else {
            _add('警告', '返回的不是纯 JSON，下面给原文');
          }
          if (j['usage'] != null) _add('用量', jsonEncode(j['usage']));
          _add('原始返回', raw);
        } else {
          _add('耗时', '录音 ${(recMs / 1000).toStringAsFixed(1)}s · 请求 ${(netMs / 1000).toStringAsFixed(1)}s');
          _add('报错 HTTP ${resp.statusCode}', text.length > 1200 ? '${text.substring(0, 1200)}…' : text);
        }
        _add('配置', '模型 $model · Key ${_mask(key)}');
      });
    } catch (e) {
      if (mounted) {
        setState(() {
          _status = '出错';
          _rows
            ..clear()
            ..add(<String, String>{'label': '报错', 'text': e.toString().replaceFirst('Exception: ', '')});
        });
      }
    } finally {
      try {
        if (await _recorder.isRecording()) await _recorder.stop();
      } catch (_) {}
      if (path != null) {
        try {
          await File(path).delete();
        } catch (_) {}
      }
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final th = _th;
    return _SubScaffold(
      title: '听语气（原声音频识别）',
      theme: th,
      onSave: _save,
      children: [
        Text('把原始录音直接发给多模态模型，返回逐字转写、语气描述和非语言声音；只做测试台，不接聊天和通话。',
            style: TextStyle(fontSize: 12, color: th.soft, height: 1.6)),
        const SizedBox(height: 10),
        _Field(
          label: '接口地址',
          hint: 'OpenAI 兼容接口',
          child: TextField(
            controller: _url,
            onChanged: (_) => _save(),
            decoration: _deco(theme: th).copyWith(hintText: 'https://dashscope.aliyuncs.com/compatible-mode/v1'),
          ),
        ),
        _Field(
          label: 'API Key',
          hint: '只存在本机 tone.json',
          child: TextField(
            controller: _key,
            obscureText: true,
            onChanged: (_) => _save(),
            decoration: _deco(theme: th).copyWith(hintText: 'sk-...'),
          ),
        ),
        _Field(
          label: '模型名',
          child: TextField(
            controller: _model,
            onChanged: (_) => _save(),
            decoration: _deco(theme: th).copyWith(hintText: 'qwen3.8-omni-flash'),
          ),
        ),
        _Field(
          label: '录音长度',
          child: Row(
            children: [
              for (final n in [5, 8, 10])
                Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ChoiceChip(
                    label: Text('$n 秒'),
                    selected: _secs == n,
                    onSelected: (_) {
                      setState(() => _secs = n);
                      _save();
                    },
                  ),
                ),
            ],
          ),
        ),
        Text('时长/大小上限：60 秒 / 10MB，建议 10～20 秒。', style: TextStyle(fontSize: 12, color: th.soft)),
        const SizedBox(height: 12),
        Row(
          children: [
            Expanded(
              child: FilledButton.icon(
                onPressed: _busy ? null : _test,
                icon: Icon(_busy ? Icons.hourglass_top_rounded : Icons.mic_rounded, size: 18),
                label: Text(_busy ? '正在测…' : '测试：录一段，发给模型'),
              ),
            ),
            const SizedBox(width: 10),
            Text(_status, style: TextStyle(fontSize: 12, color: th.soft)),
          ],
        ),
        if (_rows.isNotEmpty) ...[
          const SizedBox(height: 14),
          for (final r in _rows)
            Container(
              width: double.infinity,
              margin: const EdgeInsets.only(bottom: 10),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(color: th.paper2, borderRadius: BorderRadius.circular(10), border: Border.all(color: th.line)),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(r['label'] ?? '', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: th.ink)),
                  const SizedBox(height: 6),
                  SelectableText(r['text'] ?? '', style: TextStyle(fontSize: 12.5, color: th.ink, height: 1.55)),
                ],
              ),
            ),
        ],
        if (!_loaded)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Text('正在读配置…', style: TextStyle(fontSize: 12, color: th.soft)),
          ),
      ],
    );
  }
}


class DesktopPetSettingsPage extends StatefulWidget {
  final ChatStore store;
  const DesktopPetSettingsPage({super.key, required this.store});
  @override
  State<DesktopPetSettingsPage> createState() => _DesktopPetSettingsPageState();
}

class _DesktopPetSettingsPageState extends State<DesktopPetSettingsPage> with WidgetsBindingObserver {
  late Map<String, dynamic> _cfg;
  bool _pendingPerm = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _cfg = DesktopPet.cfgOf(widget.store.settings);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState st) {
    if (st == AppLifecycleState.resumed && _pendingPerm) {
      _pendingPerm = false;
      unawaited(_finishEnableAfterPermission());
    }
  }

  Future<void> _finishEnableAfterPermission() async {
    final ok = await DesktopPet.hasPermission();
    if (!mounted) return;
    if (ok) {
      setState(() => _cfg['on'] = true);
      await _save();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('悬浮窗权限已开启，小鲸鱼出来啦')));
      }
    } else {
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('还没给悬浮窗权限，小鲸鱼暂时不能显示')));
    }
  }

  Future<void> _save() async {
    widget.store.settings['desktopPet'] = _cfg;
    await widget.store.saveSettings();
    await DesktopPet.sync(widget.store.settings,
        focus: FocusMode.isActive(widget.store.settings), sleep: SleepMode.active);
  }

  Future<void> _toggle(bool v) async {
    if (!v) {
      setState(() => _cfg['on'] = false);
      await _save();
      return;
    }
    final has = await DesktopPet.hasPermission();
    if (!mounted) return;
    if (!has) {
      final go = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('需要悬浮窗权限'),
          content: const Text('桌面小宠物要显示在其他应用上方，所以需要「显示在其他应用上层 / 悬浮窗」权限。\n\n不会读取屏幕内容，只显示一只小鲸鱼。点“去授权”后，请在系统设置里打开 Lunelay 的开关。'),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('先不用')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('去授权')),
          ],
        ),
      );
      if (go == true) {
        _pendingPerm = true;
        await DesktopPet.requestPermission();
      }
      return;
    }
    setState(() => _cfg['on'] = true);
    await _save();
  }

  @override
  Widget build(BuildContext context) {
    final on = _cfg['on'] == true;
    final size = int.tryParse((_cfg['size'] ?? 72).toString()) ?? 72;
    return Scaffold(
      appBar: AppBar(title: const Text('桌面小宠物')),
      body: ListView(
        padding: const EdgeInsets.all(14),
        children: [
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            title: const Text('显示桌面小宠物'),
            subtitle: const Text('小鲸鱼悬浮在其他应用上，可拖动、点一下冒泡泡、长按回到聊天'),
            value: on,
            onChanged: _toggle,
          ),
          const Divider(),
          ListTile(
            contentPadding: EdgeInsets.zero,
            title: const Text('大小'),
            subtitle: Slider(
              min: 40,
              max: 120,
              divisions: 80,
              value: size.toDouble().clamp(40, 120),
              label: '${size}dp',
              onChanged: (v) async {
                setState(() => _cfg['size'] = v.round());
                await _save();
              },
            ),
            trailing: Text('${size}dp'),
          ),
          const Padding(
            padding: EdgeInsets.symmetric(horizontal: 4),
            child: Text('默认 72dp，比之前大一圈但不挡图标；动画做过省电处理，锁屏会停掉，不会调用模型。\n专注时安静陪着，睡前模式时睡觉，有新消息时头顶会冒红点。', style: TextStyle(fontSize: 12.5, color: Colors.grey, height: 1.6)),
          ),
        ],
      ),
    );
  }
}
