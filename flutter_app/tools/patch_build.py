import os, re, sys, shutil
proj = sys.argv[1]
android = os.path.join(proj, 'android')
# Build gradle (Kotlin or Groovy)
cands = [os.path.join(android, 'app', 'build.gradle.kts'), os.path.join(android, 'app', 'build.gradle')]
for p in cands:
    if not os.path.exists(p):
        continue
    s = open(p, encoding='utf-8').read()
    _out = []
    for _ln in s.splitlines():
        _st = _ln.strip()
        if _st.startswith('compileSdk') and '=' in _st and not _st.startswith('compileSdkVersion'):
            _out.append('    compileSdk = 36')
        elif _st.startswith('compileSdkVersion'):
            _out.append('    compileSdkVersion 36')
        else:
            _out.append(_ln)
    s = chr(10).join(_out) + chr(10)
    s = s.replace('applicationId = "com.example.notebook"', 'applicationId = "com.feather.notebook"')
    s = s.replace('applicationId "com.example.notebook"', 'applicationId "com.feather.notebook"')
    s = s.replace('namespace = "com.example.notebook"', 'namespace = "com.feather.notebook"')
    s = s.replace('namespace "com.example.notebook"', 'namespace "com.feather.notebook"')
    if 'pinned-debug.keystore' not in s:
        if p.endswith('.kts'):
            block = '''
    signingConfigs {
        getByName("debug") {
            storeFile = file("pinned-debug.keystore")
            storePassword = "android"
            keyAlias = "androiddebugkey"
            keyPassword = "android"
        }
    }
'''
        else:
            block = '''
    signingConfigs {
        debug {
            storeFile file("pinned-debug.keystore")
            storePassword "android"
            keyAlias "androiddebugkey"
            keyPassword "android"
        }
    }
'''
        m = re.search(r'android\s*\{', s)
        if not m:
            raise SystemExit('android block not found in ' + p)
        s = s[:m.end()] + block + s[m.end():]
    open(p, 'w', encoding='utf-8').write(s)
    print('patched', p)
    break
# Manifest label and internet permission
manifest = os.path.join(android, 'app', 'src', 'main', 'AndroidManifest.xml')
s = open(manifest, encoding='utf-8').read()
s = re.sub(r'android:label="[^"]*"', 'android:label="Lunelay"', s)
perms = [
    'android.permission.INTERNET',
    'android.permission.ACCESS_NETWORK_STATE',
    'android.permission.RECORD_AUDIO',
    'android.permission.MODIFY_AUDIO_SETTINGS',
    'android.permission.VIBRATE',
    'android.permission.WAKE_LOCK',
    'android.permission.POST_NOTIFICATIONS',
    'android.permission.READ_MEDIA_IMAGES',
    'android.permission.READ_MEDIA_AUDIO',
    'android.permission.READ_MEDIA_VISUAL_USER_SELECTED',
    'android.permission.FOREGROUND_SERVICE',
    'android.permission.FOREGROUND_SERVICE_MICROPHONE',
    'android.permission.SYSTEM_ALERT_WINDOW',
    'android.permission.MANAGE_EXTERNAL_STORAGE',
    'android.permission.SCHEDULE_EXACT_ALARM',
    'android.permission.USE_FULL_SCREEN_INTENT',
    'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
    'android.permission.FOREGROUND_SERVICE_DATA_SYNC',
]
for perm in perms:
    if perm not in s:
        s = s.replace('<application', '    <uses-permission android:name="' + perm + '" />\n    <application', 1)
if 'READ_EXTERNAL_STORAGE' not in s:
    s = s.replace('<application', '    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />\n    <application', 1)
if 'WRITE_EXTERNAL_STORAGE' not in s:
    s = s.replace('<application', '    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="28" />\n    <application', 1)
# 分享接收（文本 / 图片）
if 'android.intent.action.SEND' not in s:
    filters = (
        '            <intent-filter>\n'
        '                <action android:name="android.intent.action.SEND" />\n'
        '                <category android:name="android.intent.category.DEFAULT" />\n'
        '                <data android:mimeType="text/plain" />\n'
        '            </intent-filter>\n'
        '            <intent-filter>\n'
        '                <action android:name="android.intent.action.SEND" />\n'
        '                <category android:name="android.intent.category.DEFAULT" />\n'
        '                <data android:mimeType="image/*" />\n'
        '            </intent-filter>\n'
        '            <intent-filter>\n'
        '                <action android:name="android.intent.action.SEND_MULTIPLE" />\n'
        '                <category android:name="android.intent.category.DEFAULT" />\n'
        '                <data android:mimeType="image/*" />\n'
        '            </intent-filter>\n'
    )
    if '</activity>' in s:
        s = s.replace('</activity>', filters + '        </activity>', 1)

# 待办提醒 Receiver
if 'ReminderReceiver' not in s:
    rec = '        <receiver android:name="com.feather.notebook.ReminderReceiver" android:exported="false" />\n'
    rec += '        <service android:name="com.feather.notebook.ReminderAlarmService" android:exported="false" android:foregroundServiceType="mediaPlayback" />\n'
    rec += '        <activity android:name="com.feather.notebook.ReminderAlarmActivity" android:exported="false" android:showWhenLocked="true" android:turnScreenOn="true" android:excludeFromRecents="true" android:launchMode="singleTop" android:theme="@android:style/Theme.DeviceDefault.NoActionBar" />\n'
    if '</application>' in s:
        s = s.replace('</application>', rec + '    </application>', 1)

# 后台主动消息 Receiver / Service
if 'ProactiveReceiver' not in s:
    prec = '        <receiver android:name="com.feather.notebook.ProactiveReceiver" android:exported="false" />\n'
    prec += '        <service android:name="com.feather.notebook.ProactiveService" android:exported="false" android:foregroundServiceType="dataSync" />\n'
    if '</application>' in s:
        s = s.replace('</application>', prec + '    </application>', 1)
# 无障碍服务声明（手机操作用）
svc_decl = ""
if 'LunelayAccessibilityService' not in s:
    svc_decl = (
        '        <service\n'
        '            android:name="com.feather.notebook.LunelayAccessibilityService"\n'
        '            android:label="Lunelay 手机操作"\n'
        '            android:exported="false"\n'
        '            android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE">\n'
        '            <intent-filter>\n'
        '                <action android:name="android.accessibilityservice.AccessibilityService" />\n'
        '            </intent-filter>\n'
        '            <meta-data\n'
        '                android:name="android.accessibilityservice"\n'
        '                android:resource="@xml/a11y_config" />\n'
        '        </service>\n'
    )
if svc_decl:
    if '</application>' in s:
        s = s.replace('</application>', svc_decl + '    </application>', 1)
    elif '</manifest>' in s:
        s = s.replace('</manifest>', svc_decl + '</manifest>', 1)
    else:
        s = s + svc_decl

# 通话前台服务 + 悬浮窗权限（旧 app 的 Whale/CallService 用的）
if 'CallService' not in s:
    svc = ('    <service android:name="com.feather.whale.CallService"'
           ' android:exported="false"'
           ' android:foregroundServiceType="microphone" />' + chr(10))
    if '</application>' in s:
        s = s.replace('</application>', svc + '    </application>', 1)


# 替换启动图标为 Lunelay 月牙图标
icons_src = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'android_icons')
res_dir = os.path.join(android, 'app', 'src', 'main', 'res')
if os.path.isdir(icons_src):
    for dn in os.listdir(icons_src):
        sd = os.path.join(icons_src, dn)
        if not os.path.isdir(sd):
            continue
        td = os.path.join(res_dir, dn)
        os.makedirs(td, exist_ok=True)
        for fn in os.listdir(sd):
            if fn.endswith('.png'):
                sp = os.path.join(sd, fn)
                shutil.copy2(sp, os.path.join(td, fn))
                if fn == 'ic_launcher.png':
                    shutil.copy2(sp, os.path.join(td, 'ic_launcher_round.png'))
    # 去掉自适应图标 xml，避免覆盖自定义图标
    for root, dirs, files in os.walk(res_dir):
        if 'anydpi' in os.path.basename(root):
            for fn in files:
                if fn.startswith('ic_launcher') and fn.endswith('.xml'):
                    try:
                        os.remove(os.path.join(root, fn))
                    except Exception:
                        pass
    print('patched launcher icons')

xml_dir = os.path.join(android, 'app', 'src', 'main', 'res', 'xml')
os.makedirs(xml_dir, exist_ok=True)
open(os.path.join(xml_dir, 'a11y_config.xml'), 'w', encoding='utf-8').write(
    '<?xml version="1.0" encoding="utf-8"?>\n'
    '<accessibility-service xmlns:android="http://schemas.android.com/apk/res/android"\n'
    '    android:accessibilityEventTypes="typeAllMask"\n'
    '    android:accessibilityFeedbackType="feedbackGeneric"\n'
    '    android:accessibilityFlags="flagReportViewIds|flagRetrieveInteractiveWindows|flagIncludeNotImportantViews"\n'
    '    android:canRetrieveWindowContent="true"\n'
    '    android:canPerformGestures="true"\n'
    '    android:description="@string/a11y_desc"\n'
    '    android:notificationTimeout="100" />\n')

# 桌面小组件
if 'LunelayWidgetProvider' not in s:
    rec = ('        <receiver android:name="com.feather.notebook.LunelayWidgetProvider"'
           ' android:exported="true" android:label="Lunelay小纸条">\n'
           '            <intent-filter>\n'
           '                <action android:name="android.appwidget.action.APPWIDGET_UPDATE" />\n'
           '            </intent-filter>\n'
           '            <meta-data android:name="android.appwidget.provider" android:resource="@xml/widget_info" />\n'
           '        </receiver>\n')
    if '</application>' in s:
        s = s.replace('</application>', rec + '    </application>', 1)
_w = os.path.join(android, 'app', 'src', 'main', 'res')
os.makedirs(os.path.join(_w, 'layout'), exist_ok=True)
os.makedirs(os.path.join(_w, 'xml'), exist_ok=True)
os.makedirs(os.path.join(_w, 'drawable'), exist_ok=True)
open(os.path.join(_w, 'layout', 'widget_lunelay.xml'), 'w', encoding='utf-8').write(
    '<?xml version="1.0" encoding="utf-8"?>\n'
    '<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"\n'
    '    android:id="@+id/widget_root"\n'
    '    android:layout_width="match_parent"\n'
    '    android:layout_height="match_parent"\n'
    '    android:orientation="vertical"\n'
    '    android:background="@drawable/widget_bg"\n'
    '    android:gravity="center_vertical"\n'
    '    android:paddingLeft="18dp"\n'
    '    android:paddingRight="18dp"\n'
    '    android:paddingTop="14dp"\n'
    '    android:paddingBottom="14dp">\n'
    '    <LinearLayout\n'
    '        android:layout_width="match_parent"\n'
    '        android:layout_height="wrap_content"\n'
    '        android:orientation="horizontal"\n'
    '        android:gravity="center_vertical">\n'
    '        <ImageView android:id="@+id/widget_avatar"\n'
    '            android:layout_width="26dp"\n'
    '            android:layout_height="26dp"\n'
    '            android:scaleType="centerCrop"\n'
    '            android:contentDescription="头像" />\n'
    '        <TextView android:id="@+id/widget_name"\n'
    '            android:layout_width="0dp"\n'
    '            android:layout_height="wrap_content"\n'
    '            android:layout_weight="1"\n'
    '            android:layout_marginStart="8dp"\n'
    '            android:text="Lunelay"\n'
    '            android:textSize="12sp"\n'
    '            android:textColor="#C7C7C7"\n'
    '            android:singleLine="true"\n'
    '            android:ellipsize="end" />\n'
    '        <TextView android:id="@+id/widget_time"\n'
    '            android:layout_width="wrap_content"\n'
    '            android:layout_height="wrap_content"\n'
    '            android:layout_marginStart="8dp"\n'
    '            android:textSize="12sp"\n'
    '            android:textColor="#C7C7C7" />\n'
    '    </LinearLayout>\n'
    '    <TextView android:id="@+id/widget_text"\n'
    '        android:layout_width="match_parent"\n'
    '        android:layout_height="wrap_content"\n'
    '        android:layout_marginTop="8dp"\n'
    '        android:text="点一下，回到对话"\n'
    '        android:textSize="15sp"\n'
    '        android:textColor="#FFFFFFFF"\n'
    '        android:lineSpacingExtra="2dp"\n'
    '        android:maxLines="3"\n'
    '        android:ellipsize="end" />\n'
    '</LinearLayout>\n')
open(os.path.join(_w, 'drawable', 'widget_bg.xml'), 'w', encoding='utf-8').write(
    '<?xml version="1.0" encoding="utf-8"?>\n'
    '<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">\n'
    '    <solid android:color="#99161616" />\n'
    '    <corners android:radius="24dp" />\n'
    '    <stroke android:width="1dp" android:color="#26FFFFFF" />\n'
    '</shape>\n')
open(os.path.join(_w, 'xml', 'widget_info.xml'), 'w', encoding='utf-8').write(
    '<?xml version="1.0" encoding="utf-8"?>\n'
    '<appwidget-provider xmlns:android="http://schemas.android.com/apk/res/android"\n'
    '    android:minWidth="250dp"\n'
    '    android:minHeight="200dp"\n'
    '    android:targetCellWidth="4"\n'
    '    android:targetCellHeight="2"\n'
    '    android:updatePeriodMillis="1800000"\n'
    '    android:initialLayout="@layout/widget_lunelay"\n'
    '    android:previewLayout="@layout/widget_lunelay"\n'
    '    android:resizeMode="horizontal|vertical"\n'
    '    android:widgetCategory="home_screen"\n'
    '    android:description="@string/widget_desc" />\n')
print('patched widget res')

open(manifest, 'w', encoding='utf-8').write(s)
print('patched manifest')

# strings.xml app name if present
sp = os.path.join(android, 'app', 'src', 'main', 'res', 'values', 'strings.xml')
os.makedirs(os.path.dirname(sp), exist_ok=True)
if not os.path.exists(sp):
    open(sp, 'w', encoding='utf-8').write('<?xml version="1.0" encoding="utf-8"?>\n<resources></resources>\n')
if os.path.exists(sp):
    t = open(sp, encoding='utf-8').read()
    if True:
        t = t.replace('</resources>', '    <string name="a11y_desc">允许 Lunelay 读取屏幕内容并代你点击、输入，用于「手机操作」。可在系统设置里随时关闭。</string>\n</resources>')
    open(sp, 'w', encoding='utf-8').write(t)
if os.path.exists(sp):
    t = open(sp, encoding='utf-8').read()
    if 'widget_desc' not in t:
        t = t.replace('</resources>', '    <string name="widget_desc">桌面上显示角色名和最后一条消息</string>\n</resources>')
        open(sp, 'w', encoding='utf-8').write(t)

