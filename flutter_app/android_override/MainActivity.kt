package com.feather.notebook

import android.content.Context
import android.graphics.Canvas
import android.view.View
import android.widget.PopupWindow
import android.widget.TextView
import android.content.IntentFilter
import android.content.BroadcastReceiver
import android.content.Intent
import org.json.JSONObject
import android.media.AudioManager
import android.provider.Settings
import android.view.accessibility.AccessibilityManager
import android.media.MediaPlayer
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import java.util.concurrent.Executors
import android.media.ToneGenerator
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.File

class MainActivity : FlutterActivity() {
    companion object {
        @JvmStatic var foreground: Boolean = false
    }
    private val channel = "lunelay/native"
    private var player: MediaPlayer? = null
    private var audioTrack: AudioTrack? = null
    private val audioExec = Executors.newSingleThreadExecutor()
    private var audioGen = 0
    private var shareChannel: MethodChannel? = null
    private var pendingShare: Map<String, Any?>? = null
    private var pendingRingtoneResult: MethodChannel.Result? = null

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        val mc = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, channel)
        shareChannel = mc
        if (pendingShare == null) pendingShare = parseShare(intent)
        mc
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "filesDir" -> result.success(applicationContext.filesDir.absolutePath)
                    "updateWidget" -> {
                        try {
                            LunelayWidgetProvider.refreshAll(applicationContext)
                        } catch (e: Exception) {
                        }
                        result.success(true)
                    }
                    "hasNotifyPermission" -> result.success(hasNotifyPermission())
                    "ensureNotifyPermission" -> {
                        if (hasNotifyPermission()) { result.success(true) }
                        else {
                            try {
                                requestPermissions(arrayOf("android.permission.POST_NOTIFICATIONS"), 9123)
                            } catch (e: Exception) {}
                            result.success(false)
                        }
                    }
                    "cancelNotify" -> {
                        try {
                            val nm = getSystemService(NOTIFICATION_SERVICE) as? android.app.NotificationManager
                            nm?.cancel(9801)
                        } catch (e: Exception) {}
                        result.success(true)
                    }
                    "isForeground" -> result.success(foreground)
                    "openAutoStart" -> {
                        try {
                            val i = Intent()
                            i.setComponent(android.content.ComponentName("com.oplus.battery", "com.oplus.startupapp.view.StartupAppListActivity"))
                            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            startActivity(i)
                            result.success(true)
                        } catch (e: Exception) {
                            try {
                                val j = Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
                                j.data = android.net.Uri.parse("package:" + packageName)
                                j.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                startActivity(j)
                                result.success(true)
                            } catch (e2: Exception) { result.success(false) }
                        }
                    }
                    "hasAllFiles" -> result.success(android.os.Environment.isExternalStorageManager())
                    "openAllFiles" -> {
                        try {
                            val i = Intent(android.provider.Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION)
                            i.data = android.net.Uri.parse("package:" + packageName)
                            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            startActivity(i)
                            result.success(true)
                        } catch (e: Exception) { result.success(false) }
                    }
                    "deviceStatus" -> {
                        try {
                            val bm = getSystemService(BATTERY_SERVICE) as? android.os.BatteryManager
                            val pct = bm?.getIntProperty(android.os.BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: -1
                            val bi = registerReceiver(null, android.content.IntentFilter(Intent.ACTION_BATTERY_CHANGED))
                            val st = bi?.getIntExtra(android.os.BatteryManager.EXTRA_STATUS, -1) ?: -1
                            val chg = st == android.os.BatteryManager.BATTERY_STATUS_CHARGING || st == android.os.BatteryManager.BATTERY_STATUS_FULL
                            result.success(mapOf("battery" to pct, "charging" to chg))
                        } catch (e: Exception) { result.success(null) }
                    }
                    "scheduleProactive" -> {
                        try {
                            val on = call.argument<Boolean>("on") ?: false
                            val times = call.argument<List<String>>("times") ?: emptyList()
                            ProactiveScheduler.schedule(applicationContext, on, times)
                        } catch (e: Exception) {}
                        result.success(true)
                    }
                    "scheduleFocus" -> {
                        try {
                            val at = (call.argument<Number>("at") ?: 0L).toLong()
                            if (at > 0L) scheduleFocusAlarm(applicationContext, at)
                        } catch (e: Exception) {}
                        result.success(true)
                    }
                    "cancelFocus" -> {
                        try { cancelFocusAlarm(applicationContext) } catch (e: Exception) {}
                        result.success(true)
                    }
                    "petSync" -> {
                        try {
                            val on = call.argument<Boolean>("on") ?: false
                            val size = call.argument<Int>("size") ?: 48
                            val focus = call.argument<Boolean>("focus") ?: false
                            val sleep = call.argument<Boolean>("sleep") ?: false
                            PetOverlay.sync(applicationContext, on, size, focus, sleep)
                        } catch (_: Exception) {}
                        result.success(true)
                    }
                    "petHasPermission" -> result.success(PetOverlay.hasPermission(this))
                    "petRequestPermission" -> { try { PetOverlay.requestPermission(this) } catch (_: Exception) {}; result.success(true) }
                    "petFocus" -> { try { PetOverlay.setFocus(call.argument<Boolean>("focus") ?: false) } catch (_: Exception) {}; result.success(true) }
                    "petSleep" -> { try { PetOverlay.setSleep(call.argument<Boolean>("sleep") ?: false) } catch (_: Exception) {}; result.success(true) }
                    "petNewMessage" -> { try { PetOverlay.newMessage() } catch (_: Exception) {}; result.success(true) }
                    "petGetStats" -> { try { result.success(PetOverlay.statsJson()) } catch (_: Exception) { result.success("{}") } }
                    "petClearDot" -> { try { PetOverlay.clearDot() } catch (_: Exception) {}; result.success(true) }
                    "notify" -> {
                        val id = call.argument<Int>("id") ?: 9801
                        val title = call.argument<String>("title") ?: "消息"
                        val body = call.argument<String>("body") ?: ""
                        val avatar = call.argument<String>("avatar") ?: ""
                        notifyMessage(id, title, body, avatar)
                        result.success(true)
                    }
                    "playAudio" -> {
                        val path = call.argument<String>("path")
                        try {
                            player?.stop()
                            player?.release()
                            player = MediaPlayer().apply {
                                setDataSource(path)
                                prepare()
                                start()
                            }
                            result.success(true)
                        } catch (e: Exception) {
                            result.error("PLAY_FAILED", e.message, null)
                        }
                    }
                    "playAudioWait" -> {
                        val path = call.argument<String>("path")
                        try {
                            player?.stop()
                            player?.release()
                            val mp = MediaPlayer()
                            player = mp
                            mp.setDataSource(path)
                            mp.prepare()
                            mp.setOnCompletionListener { done ->
                                try { done.release() } catch (_: Exception) {}
                                if (player === done) player = null
                                result.success(true)
                            }
                            mp.setOnErrorListener { bad, _, _ ->
                                try { bad.release() } catch (_: Exception) {}
                                if (player === bad) player = null
                                result.error("PLAY_FAILED", "播放失败", null)
                                true
                            }
                            mp.start()
                        } catch (e: Exception) {
                            result.error("PLAY_FAILED", e.message, null)
                        }
                    }
                    "playSfx" -> {
                        val kind = call.argument<String>("kind")
                        val vol = call.argument<Int>("vol") ?: 100
                        playSfx(kind ?: "send", vol)
                        result.success(true)
                    }
                    "isAccessibilityEnabled" -> {
                        val am = getSystemService(ACCESSIBILITY_SERVICE) as? AccessibilityManager
                        var on = am?.isEnabled == true
                        if (!on) {
                            try {
                                val v = Settings.Secure.getInt(contentResolver, Settings.Secure.ACCESSIBILITY_ENABLED, 0)
                                on = v == 1
                            } catch (e: Exception) {}
                        }
                        result.success(on)
                    }
                    "openAccessibilitySettings" -> {
                        try {
                            val i = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
                            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            startActivity(i)
                            result.success(true)
                        } catch (e: Exception) { result.success(false) }
                    }
                    "dumpScreen" -> {
                        result.success(dumpScreen())
                    }
                    "clickAt" -> {
                        val x = call.argument<Int>("x") ?: 0
                        val y = call.argument<Int>("y") ?: 0
                        result.success(clickAt(x, y))
                    }
                    "clickText" -> {
                        val t = call.argument<String>("text") ?: ""
                        result.success(clickText(t))
                    }
                    "inputText" -> {
                        val t = call.argument<String>("text") ?: ""
                        result.success(inputText(t))
                    }
                    "a11yLogs" -> result.success(a11yLogList())
                    "clearA11yLogs" -> { a11yLogClear(); result.success(true) }
                    "stopAudio" -> {
                        try {
                            player?.stop()
                            player?.release()
                            player = null
                        } catch (e: Exception) {}
                        result.success(true)
                    }
                    "startAudioStream" -> {
                        val rate = call.argument<Int>("sampleRate") ?: 24000
                        startAudioStream(rate)
                        result.success(true)
                    }
                    "writeAudioStream" -> {
                        val data = call.argument<ByteArray>("data")
                        if (data != null && data.isNotEmpty()) writeAudioStream(data)
                        result.success(true)
                    }
                    "stopAudioStream" -> {
                        stopAudioStream()
                        result.success(true)
                    }
                    "getShared" -> {
                        val out = pendingShare
                        pendingShare = null
                        result.success(out)
                    }
                    "pickRingtone" -> {
                        try {
                            val i = Intent(android.media.RingtoneManager.ACTION_RINGTONE_PICKER)
                                .putExtra(android.media.RingtoneManager.EXTRA_RINGTONE_TYPE, android.media.RingtoneManager.TYPE_ALARM)
                                .putExtra(android.media.RingtoneManager.EXTRA_RINGTONE_SHOW_DEFAULT, true)
                                .putExtra(android.media.RingtoneManager.EXTRA_RINGTONE_SHOW_SILENT, false)
                            pendingRingtoneResult = result
                            startActivityForResult(i, 9321)
                        } catch (e: Exception) { result.error("PICK_RINGTONE_FAILED", e.message, null) }
                    }
                    "scheduleReminder" -> {
                        val id = call.argument<Int>("id") ?: 0
                        val title = call.argument<String>("title") ?: "提醒"
                        val body = call.argument<String>("body") ?: ""
                        val at = call.argument<Long>("at") ?: 0L
                        val repeat = call.argument<String>("repeat") ?: "none"
                        val days = call.argument<String>("days") ?: ""
                        val ringtone = call.argument<String>("ringtone") ?: ""
                        val snooze = call.argument<Int>("snooze") ?: 10
                        try { scheduleReminder(id, title, body, at, repeat, days, ringtone, snooze); result.success(true) }
                        catch (e: Exception) { result.error("REMINDER_FAILED", e.message, null) }
                    }
                    "cancelReminder" -> {
                        val id = call.argument<Int>("id") ?: 0
                        try { cancelReminder(id); result.success(true) }
                        catch (e: Exception) { result.success(false) }
                    }
                    else -> result.notImplemented()
                }
            }
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == 9321) {
            val r = pendingRingtoneResult
            pendingRingtoneResult = null
            if (r == null) return
            if (resultCode != android.app.Activity.RESULT_OK || data == null) { r.success(null); return }
            try {
                @Suppress("DEPRECATION")
                val uri = data.getParcelableExtra<android.net.Uri>(android.media.RingtoneManager.EXTRA_RINGTONE_PICKED_URI)
                if (uri == null) { r.success(mapOf("uri" to "", "name" to "")); return }
                var name = ""
                try { name = android.media.RingtoneManager.getRingtone(this, uri)?.getTitle(this) ?: "" } catch (_: Exception) {}
                r.success(mapOf("uri" to uri.toString(), "name" to name))
            } catch (e: Exception) { r.success(mapOf("uri" to "", "name" to "")) }
        }
    }

    private fun reminderPendingIntent(id: Int, title: String, body: String, repeat: String = "none", days: String = "", ringtone: String = "", snooze: Int = 10): android.app.PendingIntent {
        val i = Intent(this, ReminderReceiver::class.java)
            .putExtra("id", id)
            .putExtra("title", title)
            .putExtra("body", body)
            .putExtra("repeat", repeat)
            .putExtra("days", days)
            .putExtra("ringtone", ringtone)
            .putExtra("snooze", snooze)
        val flags = if (android.os.Build.VERSION.SDK_INT >= 23)
            android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE
        else android.app.PendingIntent.FLAG_UPDATE_CURRENT
        return android.app.PendingIntent.getBroadcast(this, id, i, flags)
    }

    private fun scheduleReminder(id: Int, title: String, body: String, at: Long, repeat: String = "none", days: String = "", ringtone: String = "", snooze: Int = 10) {
        val am = getSystemService(ALARM_SERVICE) as? android.app.AlarmManager ?: return
        val pi = reminderPendingIntent(id, title, body, repeat, days, ringtone, snooze)
        val canExact = android.os.Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()
        if (canExact && android.os.Build.VERSION.SDK_INT >= 23) {
            am.setExactAndAllowWhileIdle(android.app.AlarmManager.RTC_WAKEUP, at, pi)
        } else if (android.os.Build.VERSION.SDK_INT >= 23) {
            am.setAndAllowWhileIdle(android.app.AlarmManager.RTC_WAKEUP, at, pi)
        } else {
            am.set(android.app.AlarmManager.RTC_WAKEUP, at, pi)
        }
    }

    private fun cancelReminder(id: Int) {
        val am = getSystemService(ALARM_SERVICE) as? android.app.AlarmManager ?: return
        val pi = reminderPendingIntent(id, "", "")
        am.cancel(pi)
        pi.cancel()
        val flags = if (android.os.Build.VERSION.SDK_INT >= 23)
            android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE
        else android.app.PendingIntent.FLAG_UPDATE_CURRENT
        val si = Intent(this, ReminderReceiver::class.java)
        val spi = android.app.PendingIntent.getBroadcast(this, id + 600000, si, flags)
        am.cancel(spi)
        spi.cancel()
    }

    private fun startAudioStream(rate: Int) {
        audioGen++
        val gen = audioGen
        audioExec.execute {
            try {
                try { audioTrack?.stop() } catch (_: Exception) {}
                try { audioTrack?.release() } catch (_: Exception) {}
                audioTrack = null
                if (gen != audioGen) return@execute
                val minBuf = AudioTrack.getMinBufferSize(rate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT)
                val bufSize = if (minBuf > 0) Math.max(minBuf * 4, rate) else rate * 2
                val tr = AudioTrack.Builder()
                    .setAudioAttributes(AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build())
                    .setAudioFormat(AudioFormat.Builder()
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setSampleRate(rate)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                        .build())
                    .setBufferSizeInBytes(bufSize)
                    .setTransferMode(AudioTrack.MODE_STREAM)
                    .build()
                if (gen == audioGen) {
                    audioTrack = tr
                    tr.play()
                } else {
                    try { tr.release() } catch (_: Exception) {}
                }
            } catch (_: Exception) {}
        }
    }

    private fun writeAudioStream(data: ByteArray) {
        val gen = audioGen
        audioExec.execute {
            if (gen != audioGen) return@execute
            try {
                val tr = audioTrack ?: return@execute
                tr.write(data, 0, data.size)
            } catch (_: Exception) {}
        }
    }

    private fun stopAudioStream() {
        audioGen++
        audioExec.execute {
            try { audioTrack?.pause() } catch (_: Exception) {}
            try { audioTrack?.flush() } catch (_: Exception) {}
            try { audioTrack?.release() } catch (_: Exception) {}
            audioTrack = null
        }
    }

    private fun hasNotifyPermission(): Boolean {
        if (android.os.Build.VERSION.SDK_INT < 33) return true
        return checkSelfPermission("android.permission.POST_NOTIFICATIONS") == android.content.pm.PackageManager.PERMISSION_GRANTED
    }

    private fun ensureChannel() {
        if (android.os.Build.VERSION.SDK_INT < 26) return
        val nm = getSystemService(NOTIFICATION_SERVICE) as? android.app.NotificationManager ?: return
        if (nm.getNotificationChannel("chat_message") == null) {
            val ch = android.app.NotificationChannel("chat_message", "消息通知", android.app.NotificationManager.IMPORTANCE_HIGH)
            ch.description = "对方发来的消息"
            ch.enableVibration(true)
            ch.setShowBadge(true)
            ch.lockscreenVisibility = android.app.Notification.VISIBILITY_PRIVATE
            nm.createNotificationChannel(ch)
        }
    }

    private fun focusPending(action: String, req: Int): android.app.PendingIntent {
        val i = Intent(this, FocusDoneReceiver::class.java).setAction(action)
        val flags = if (android.os.Build.VERSION.SDK_INT >= 23)
            android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE
        else android.app.PendingIntent.FLAG_UPDATE_CURRENT
        return android.app.PendingIntent.getBroadcast(this, req, i, flags)
    }
    private fun scheduleFocusAlarm(ctx: android.content.Context, at: Long) {
        val am = ctx.getSystemService(ALARM_SERVICE) as? android.app.AlarmManager ?: return
        val pi = android.app.PendingIntent.getBroadcast(ctx, 9901, Intent(ctx, FocusDoneReceiver::class.java).setAction("lunelay.focus.END"),
            if (android.os.Build.VERSION.SDK_INT >= 23) android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE else android.app.PendingIntent.FLAG_UPDATE_CURRENT)
        val tick = android.app.PendingIntent.getBroadcast(ctx, 9902, Intent(ctx, FocusDoneReceiver::class.java).setAction("lunelay.focus.TICK"),
            if (android.os.Build.VERSION.SDK_INT >= 23) android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE else android.app.PendingIntent.FLAG_UPDATE_CURRENT)
        val canExact = android.os.Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()
        try {
            if (canExact && android.os.Build.VERSION.SDK_INT >= 23) am.setExactAndAllowWhileIdle(android.app.AlarmManager.RTC_WAKEUP, at, pi)
            else if (android.os.Build.VERSION.SDK_INT >= 23) am.setAndAllowWhileIdle(android.app.AlarmManager.RTC_WAKEUP, at, pi)
            else am.set(android.app.AlarmManager.RTC_WAKEUP, at, pi)
            am.setInexactRepeating(android.app.AlarmManager.RTC, System.currentTimeMillis() + 30000L, 30000L, tick)
        } catch (_: Exception) {}
    }
    private fun cancelFocusAlarm(ctx: android.content.Context) {
        val am = ctx.getSystemService(ALARM_SERVICE) as? android.app.AlarmManager ?: return
        try {
            val flags = if (android.os.Build.VERSION.SDK_INT >= 23) android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE else android.app.PendingIntent.FLAG_UPDATE_CURRENT
            val pi = android.app.PendingIntent.getBroadcast(ctx, 9901, Intent(ctx, FocusDoneReceiver::class.java).setAction("lunelay.focus.END"), flags)
            val tick = android.app.PendingIntent.getBroadcast(ctx, 9902, Intent(ctx, FocusDoneReceiver::class.java).setAction("lunelay.focus.TICK"), flags)
            am.cancel(pi); am.cancel(tick); pi.cancel(); tick.cancel()
        } catch (_: Exception) {}
    }
    private fun notifyMessage(id: Int, title: String, body: String, avatar: String) {
        try {
            ensureChannel()
            if (!hasNotifyPermission()) return
            val nm = getSystemService(NOTIFICATION_SERVICE) as? android.app.NotificationManager ?: return
            val open = packageManager.getLaunchIntentForPackage(packageName)
            if (open != null) {
                open.flags = android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP or android.content.Intent.FLAG_ACTIVITY_CLEAR_TOP
                open.putExtra("openPage", "chat")
            }
            val pi = android.app.PendingIntent.getActivity(
                this, id, open,
                if (android.os.Build.VERSION.SDK_INT >= 23) android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE
                else android.app.PendingIntent.FLAG_UPDATE_CURRENT
            )
            val b: android.app.Notification.Builder = if (android.os.Build.VERSION.SDK_INT >= 26)
                android.app.Notification.Builder(this, "chat_message")
            else android.app.Notification.Builder(this)
            b.setSmallIcon(android.R.drawable.ic_dialog_email)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(android.app.Notification.BigTextStyle().bigText(body))
                .setAutoCancel(true)
                .setOnlyAlertOnce(false)
                .setPriority(android.app.Notification.PRIORITY_HIGH)
                .setCategory(android.app.Notification.CATEGORY_MESSAGE)
                .setWhen(System.currentTimeMillis())
                .setShowWhen(true)
                .setContentIntent(pi)
            if (avatar.length > 100) {
                try {
                    var b64 = avatar
                    val ci = b64.indexOf(',')
                    if (b64.startsWith("data:") && ci > 0) b64 = b64.substring(ci + 1)
                    val raw = android.util.Base64.decode(b64, android.util.Base64.DEFAULT)
                    val bm = android.graphics.BitmapFactory.decodeByteArray(raw, 0, raw.size)
                    if (bm != null) {
                        val w = bm.width
                        val h = bm.height
                        val sq = android.graphics.Bitmap.createBitmap(bm, (w - Math.min(w, h)) / 2, (h - Math.min(w, h)) / 2, Math.min(w, h), Math.min(w, h))
                        b.setLargeIcon(android.graphics.Bitmap.createScaledBitmap(sq, 128, 128, true))
                    }
                } catch (e: Exception) {}
            }
            nm.notify(id, b.build())
        } catch (e: Exception) {}
    }

    private fun tone(tg: ToneGenerator, type: Int, dur: Int, delay: Long) {
        if (delay <= 0) {
            tg.startTone(type, dur)
        } else {
            android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
                try { tg.startTone(type, dur) } catch (e: Exception) {}
            }, delay)
        }
    }

    private fun playSfx(kind: String, vol: Int) {
        try {
            val g = (vol.coerceIn(0, 100) * 100 / 100) * 0.8f + 1f
            val tg = ToneGenerator(AudioManager.STREAM_MUSIC, g.toInt().coerceIn(1, 100))
            when (kind) {
                "send" -> {
                    tone(tg, ToneGenerator.TONE_PROP_BEEP, 60, 0)
                }
                "recv" -> {
                    tone(tg, ToneGenerator.TONE_PROP_ACK, 120, 0)
                    tone(tg, ToneGenerator.TONE_PROP_ACK, 90, 140)
                }
                "err" -> {
                    tone(tg, ToneGenerator.TONE_PROP_NACK, 140, 0)
                }
                else -> tone(tg, ToneGenerator.TONE_PROP_BEEP, 60, 0)
            }
        } catch (e: Exception) {}
    }

    // ── 无障碍：读屏 / 点击 / 输入（需要系统里开启本机无障碍服务）──
    private val a11yLog = ArrayList<String>()

    private fun a11yLogList(): List<String> = ArrayList(a11yLog)
    private fun a11yLogClear() { a11yLog.clear() }
    private fun a11yLogAdd(s: String) {
        a11yLog.add(s)
        if (a11yLog.size > 200) a11yLog.removeAt(0)
    }

    private fun a11yService(): LunelayAccessibilityService? = LunelayAccessibilityService.instance

    private fun dumpScreen(): Map<String, Any?> {
        val svc = a11yService()
        if (svc == null) {
            return mapOf("ok" to false, "reason" to "无障碍服务没在跑，去系统设置里开启「Lunelay 手机操作」")
        }
        return svc.dumpNow()
    }

    private fun clickAt(x: Int, y: Int): Boolean {
        val svc = a11yService() ?: return false
        val ok = svc.clickAt(x, y)
        a11yLogAdd((if (ok) "点 (" else "点失败 (") + x + "," + y + ")")
        return ok
    }

    private fun clickText(text: String): Boolean {
        val svc = a11yService() ?: return false
        val ok = svc.clickByText(text)
        a11yLogAdd((if (ok) "点文字「" else "没找到「") + text + "」")
        return ok
    }

    private fun inputText(text: String): Boolean {
        val svc = a11yService() ?: return false
        val ok = svc.inputText(text)
        a11yLogAdd((if (ok) "写入「" else "写入失败「") + text + "」")
        return ok
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val d = parseShare(intent)
        if (d != null) {
            pendingShare = d
            try { shareChannel?.invokeMethod("shared", d) } catch (_: Exception) {}
        }
    }

    private fun parseShare(intent: Intent?): Map<String, Any?>? {
        if (intent == null) return null
        val act = intent.action
        if (act != Intent.ACTION_SEND && act != Intent.ACTION_SEND_MULTIPLE) return null
        val text = (intent.getStringExtra(Intent.EXTRA_TEXT) ?: "").trim()
        val uris = ArrayList<android.net.Uri>()
        try {
            if (act == Intent.ACTION_SEND) {
                if (android.os.Build.VERSION.SDK_INT >= 33) {
                    val u = intent.getParcelableExtra(Intent.EXTRA_STREAM, android.net.Uri::class.java)
                    if (u != null) uris.add(u)
                } else {
                    @Suppress("DEPRECATION")
                    val u = intent.getParcelableExtra<android.net.Uri>(Intent.EXTRA_STREAM)
                    if (u != null) uris.add(u)
                }
            } else {
                if (android.os.Build.VERSION.SDK_INT >= 33) {
                    val list = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, android.net.Uri::class.java)
                    if (list != null) uris.addAll(list)
                } else {
                    @Suppress("DEPRECATION")
                    val list = intent.getParcelableArrayListExtra<android.net.Uri>(Intent.EXTRA_STREAM)
                    if (list != null) uris.addAll(list)
                }
            }
        } catch (_: Exception) {}
        val dir = File(cacheDir, "shared")
        dir.mkdirs()
        val paths = ArrayList<String>()
        for ((i, u) in uris.withIndex()) {
            if (paths.size >= 4) break
            try {
                val mime = contentResolver.getType(u) ?: ""
                val ext = when {
                    mime.contains("png") -> "png"
                    mime.contains("webp") -> "webp"
                    mime.contains("gif") -> "gif"
                    else -> "jpg"
                }
                val f = File(dir, "share_${System.currentTimeMillis()}_${i}.$ext")
                contentResolver.openInputStream(u)?.use { inp ->
                    f.outputStream().use { out -> inp.copyTo(out) }
                }
                if (f.exists() && f.length() > 0) paths.add(f.absolutePath)
            } catch (_: Exception) {}
        }
        if (text.isEmpty() && paths.isEmpty()) return null
        return mapOf("text" to text, "images" to paths)
    }

    override fun onResume() {
        super.onResume()
        foreground = true
    }
    override fun onPause() {
        foreground = false
        super.onPause()
    }
    override fun onDestroy() {
        foreground = false
        try {
            player?.stop()
            player?.release()
        } catch (e: Exception) {}
        super.onDestroy()
    }
}

class ReminderReceiver : android.content.BroadcastReceiver() {
    companion object {
        fun nextAt(at: Long, repeat: String, now: Long, days: String = ""): Long {
            if (repeat == "none" || repeat.isEmpty()) return 0L
            val cal = java.util.Calendar.getInstance()
            cal.timeInMillis = at
            var guard = 0
            if (repeat == "interval") {
                val n = (days.trim().toIntOrNull() ?: 1).coerceIn(1, 365)
                while (cal.timeInMillis <= now && guard < 5000) {
                    guard++
                    cal.add(java.util.Calendar.DAY_OF_YEAR, n)
                }
            } else if (repeat == "custom") {
                val ds = days.split(",").mapNotNull { it.trim().toIntOrNull() }.filter { it in 1..7 }.toSet()
                if (ds.isEmpty()) return 0L
                while (cal.timeInMillis <= now && guard < 5000) {
                    guard++
                    cal.add(java.util.Calendar.DAY_OF_YEAR, 1)
                }
                while (guard < 5020) {
                    val dow = ((cal.get(java.util.Calendar.DAY_OF_WEEK) + 5) % 7) + 1
                    if (ds.contains(dow)) break
                    guard++
                    cal.add(java.util.Calendar.DAY_OF_YEAR, 1)
                }
            } else {
                while (cal.timeInMillis <= now && guard < 5000) {
                    guard++
                    when (repeat) {
                        "daily" -> cal.add(java.util.Calendar.DAY_OF_YEAR, 1)
                        "weekly" -> cal.add(java.util.Calendar.WEEK_OF_YEAR, 1)
                        "monthly" -> cal.add(java.util.Calendar.MONTH, 1)
                        else -> return 0L
                    }
                }
            }
            return if (cal.timeInMillis > now) cal.timeInMillis else 0L
        }
        fun scheduleAt(context: android.content.Context, requestCode: Int, id: Int, title: String, body: String, at: Long, repeat: String, days: String = "", ringtone: String = "", snooze: Int = 10) {
            val am = context.getSystemService(android.content.Context.ALARM_SERVICE) as? android.app.AlarmManager ?: return
            val i = Intent(context, ReminderReceiver::class.java)
                .putExtra("id", id).putExtra("title", title).putExtra("body", body).putExtra("repeat", repeat).putExtra("days", days).putExtra("at", at).putExtra("ringtone", ringtone).putExtra("snooze", snooze)
            val flags = if (android.os.Build.VERSION.SDK_INT >= 23)
                android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE
            else android.app.PendingIntent.FLAG_UPDATE_CURRENT
            val pi = android.app.PendingIntent.getBroadcast(context, requestCode, i, flags)
            val canExact = android.os.Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()
            if (canExact && android.os.Build.VERSION.SDK_INT >= 23) {
                am.setExactAndAllowWhileIdle(android.app.AlarmManager.RTC_WAKEUP, at, pi)
            } else if (android.os.Build.VERSION.SDK_INT >= 23) {
                am.setAndAllowWhileIdle(android.app.AlarmManager.RTC_WAKEUP, at, pi)
            } else {
                am.set(android.app.AlarmManager.RTC_WAKEUP, at, pi)
            }
        }
        private fun stopAlarm(context: android.content.Context, id: Int) {
            try { context.stopService(Intent(context, ReminderAlarmService::class.java)) } catch (_: Exception) {}
            try {
                val nm = context.getSystemService(android.content.Context.NOTIFICATION_SERVICE) as? android.app.NotificationManager
                nm?.cancel(20000 + id)
            } catch (_: Exception) {}
        }
        private fun startAlarm(context: android.content.Context, id: Int, title: String, body: String, repeat: String, days: String, ringtone: String, snooze: Int) {
            val i = Intent(context, ReminderAlarmService::class.java)
                .setAction("lunelay.reminder.RING")
                .putExtra("id", id).putExtra("title", title).putExtra("body", body).putExtra("repeat", repeat).putExtra("days", days).putExtra("ringtone", ringtone).putExtra("snooze", snooze)
            try {
                if (android.os.Build.VERSION.SDK_INT >= 26) context.startForegroundService(i) else context.startService(i)
            } catch (_: Exception) {}
        }
    }
    override fun onReceive(context: android.content.Context, intent: Intent) {
        val id = intent.getIntExtra("id", 0)
        val title = intent.getStringExtra("title") ?: "提醒"
        val body = intent.getStringExtra("body") ?: ""
        val repeat = intent.getStringExtra("repeat") ?: "none"
        val days = intent.getStringExtra("days") ?: ""
        val ringtone = intent.getStringExtra("ringtone") ?: ""
        val snoozeMin = intent.getIntExtra("snooze", 10).coerceIn(1, 120)
        val action = intent.action ?: ""
        if (action == "lunelay.reminder.STOP") {
            stopAlarm(context, id)
            return
        }
        if (action == "lunelay.reminder.SNOOZE") {
            scheduleAt(context, id + 600000, id, title, body, System.currentTimeMillis() + snoozeMin * 60000L, "none", "", ringtone, snoozeMin)
            stopAlarm(context, id)
            return
        }
        try {
            val now = System.currentTimeMillis()
            if (repeat != "none") {
                val next = nextAt(intent.getLongExtra("at", now), repeat, now, days)
                if (next > now) scheduleAt(context, id, id, title, body, next, repeat, days, ringtone, snoozeMin)
            }
            startAlarm(context, id, title, body, repeat, days, ringtone, snoozeMin)
        } catch (_: Exception) {}
    }
}

class ReminderAlarmService : android.app.Service() {
    private var mp: android.media.MediaPlayer? = null
    private var vib: android.os.Vibrator? = null
    private var wake: android.os.PowerManager.WakeLock? = null
    private var ringId = 0
    private var ringtoneUri = ""
    private var snoozeMin = 10
    private val handler = android.os.Handler(android.os.Looper.getMainLooper())
    private val autoStop = Runnable {
        stopSound()
        try { stopForeground(true) } catch (_: Exception) {}
        stopSelf()
    }
    private val channelId = "lunelay_alarm"

    override fun onBind(intent: Intent?): android.os.IBinder? = null

    override fun onCreate() {
        super.onCreate()
        try {
            val nm = getSystemService(NOTIFICATION_SERVICE) as? android.app.NotificationManager
            if (android.os.Build.VERSION.SDK_INT >= 26 && nm != null && nm.getNotificationChannel(channelId) == null) {
                val ch = android.app.NotificationChannel(channelId, "闹钟提醒", android.app.NotificationManager.IMPORTANCE_HIGH)
                ch.description = "到点响铃的待办提醒"
                ch.setSound(null, null)
                ch.enableVibration(false)
                ch.lockscreenVisibility = android.app.Notification.VISIBILITY_PUBLIC
                nm.createNotificationChannel(ch)
            }
        } catch (_: Exception) {}
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action ?: ""
        if (action == "lunelay.reminder.STOP" || action == "lunelay.reminder.SNOOZE") {
            stopSound()
            stopSelf()
            return START_NOT_STICKY
        }
        ringId = intent?.getIntExtra("id", 0) ?: 0
        val title = intent?.getStringExtra("title") ?: "提醒"
        val body = intent?.getStringExtra("body") ?: ""
        val repeat = intent?.getStringExtra("repeat") ?: "none"
        val days = intent?.getStringExtra("days") ?: ""
        ringtoneUri = intent?.getStringExtra("ringtone") ?: ""
        snoozeMin = (intent?.getIntExtra("snooze", 10) ?: 10).coerceIn(1, 120)
        val notif = buildNotification(ringId, title, body, repeat, days)
        try {
            if (android.os.Build.VERSION.SDK_INT >= 29) {
                startForeground(20000 + ringId, notif, android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
            } else {
                startForeground(20000 + ringId, notif)
            }
        } catch (_: Exception) {
            try { startForeground(20000 + ringId, notif) } catch (_: Exception) {}
        }
        startSound()
        startVibrate()
        try {
            val pm = getSystemService(POWER_SERVICE) as? android.os.PowerManager
            wake = pm?.newWakeLock(android.os.PowerManager.PARTIAL_WAKE_LOCK, "lunelay:alarm")
            wake?.acquire(6 * 60 * 1000L)
        } catch (_: Exception) {}
        handler.removeCallbacks(autoStop)
        handler.postDelayed(autoStop, 5 * 60 * 1000L)
        return START_NOT_STICKY
    }

    private fun buildNotification(id: Int, title: String, body: String, repeat: String, days: String): android.app.Notification {
        val flags = if (android.os.Build.VERSION.SDK_INT >= 23)
            android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE
        else android.app.PendingIntent.FLAG_UPDATE_CURRENT
        val full = Intent(this, ReminderAlarmActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            .putExtra("id", id).putExtra("title", title).putExtra("body", body).putExtra("repeat", repeat).putExtra("days", days).putExtra("ringtone", ringtoneUri).putExtra("snooze", snoozeMin)
        val fullPi = android.app.PendingIntent.getActivity(this, 700000 + id, full, flags)
        val stopI = Intent(this, ReminderReceiver::class.java).setAction("lunelay.reminder.STOP").putExtra("id", id)
        val stopPi = android.app.PendingIntent.getBroadcast(this, 710000 + id, stopI, flags)
        val snoozeI = Intent(this, ReminderReceiver::class.java).setAction("lunelay.reminder.SNOOZE")
            .putExtra("id", id).putExtra("title", title).putExtra("body", body).putExtra("repeat", repeat).putExtra("days", days).putExtra("ringtone", ringtoneUri).putExtra("snooze", snoozeMin)
        val snoozePi = android.app.PendingIntent.getBroadcast(this, 720000 + id, snoozeI, flags)
        val b: android.app.Notification.Builder = if (android.os.Build.VERSION.SDK_INT >= 26)
            android.app.Notification.Builder(this, channelId)
        else android.app.Notification.Builder(this)
        b.setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle(title)
            .setContentText(if (body.isEmpty()) "该做这件事了" else body)
            .setStyle(android.app.Notification.BigTextStyle().bigText(if (body.isEmpty()) "该做这件事了" else body))
            .setAutoCancel(false)
            .setOngoing(true)
            .setPriority(android.app.Notification.PRIORITY_MAX)
            .setCategory(android.app.Notification.CATEGORY_ALARM)
            .setVisibility(android.app.Notification.VISIBILITY_PUBLIC)
            .setWhen(System.currentTimeMillis())
            .setShowWhen(true)
            .setContentIntent(fullPi)
            .setFullScreenIntent(fullPi, true)
            .addAction(android.R.drawable.ic_lock_idle_alarm, "稍后 " + snoozeMin + " 分钟", snoozePi)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "停止", stopPi)
        return b.build()
    }

    private fun startSound() {
        stopSound()
        try {
            val uri = if (ringtoneUri.isNotBlank()) android.net.Uri.parse(ringtoneUri) else
                (android.media.RingtoneManager.getDefaultUri(android.media.RingtoneManager.TYPE_ALARM)
                    ?: android.media.RingtoneManager.getDefaultUri(android.media.RingtoneManager.TYPE_NOTIFICATION))
            val p = android.media.MediaPlayer()
            p.setAudioAttributes(android.media.AudioAttributes.Builder()
                .setUsage(android.media.AudioAttributes.USAGE_ALARM)
                .setContentType(android.media.AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build())
            p.setDataSource(this, uri)
            p.isLooping = true
            p.prepare()
            p.start()
            mp = p
        } catch (_: Exception) {}
    }

    private fun startVibrate() {
        try {
            val v = getSystemService(VIBRATOR_SERVICE) as? android.os.Vibrator ?: return
            vib = v
            val pattern = longArrayOf(0, 700, 700)
            if (android.os.Build.VERSION.SDK_INT >= 26) {
                v.vibrate(android.os.VibrationEffect.createWaveform(pattern, 0))
            } else {
                @Suppress("DEPRECATION")
                v.vibrate(pattern, 0)
            }
        } catch (_: Exception) {}
    }

    private fun stopSound() {
        try { mp?.stop() } catch (_: Exception) {}
        try { mp?.release() } catch (_: Exception) {}
        mp = null
        try { vib?.cancel() } catch (_: Exception) {}
        vib = null
        try { if (wake?.isHeld == true) wake?.release() } catch (_: Exception) {}
        wake = null
    }

    override fun onDestroy() {
        handler.removeCallbacks(autoStop)
        stopSound()
        super.onDestroy()
    }
}

class ReminderAlarmActivity : android.app.Activity() {
    private fun dp(v: Int): Int = (v * resources.displayMetrics.density + 0.5f).toInt()
    private var ringId = 0
    private var titleText = "提醒"
    private var bodyText = ""
    private var repeatText = "none"
    private var daysText = ""
    private var ringtoneText = ""
    private var snoozeMin = 10

    override fun onCreate(savedInstanceState: android.os.Bundle?) {
        super.onCreate(savedInstanceState)
        if (android.os.Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or android.view.WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
        }
        window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        showAlarm(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        showAlarm(intent)
    }

    private fun showAlarm(i: Intent) {
        ringId = i.getIntExtra("id", 0)
        titleText = i.getStringExtra("title") ?: "提醒"
        bodyText = i.getStringExtra("body") ?: ""
        repeatText = i.getStringExtra("repeat") ?: "none"
        daysText = i.getStringExtra("days") ?: ""
        ringtoneText = i.getStringExtra("ringtone") ?: ""
        snoozeMin = i.getIntExtra("snooze", 10).coerceIn(1, 120)
        val root = android.widget.LinearLayout(this)
        root.orientation = android.widget.LinearLayout.VERTICAL
        root.gravity = android.view.Gravity.CENTER
        root.setBackgroundColor(android.graphics.Color.parseColor("#101010"))
        root.setPadding(dp(24), dp(32), dp(24), dp(32))

        val time = java.text.SimpleDateFormat("HH:mm", java.util.Locale.getDefault()).format(java.util.Date())
        val tvTime = android.widget.TextView(this)
        tvTime.text = time
        tvTime.setTextColor(android.graphics.Color.WHITE)
        tvTime.textSize = 64f
        tvTime.setTypeface(null, android.graphics.Typeface.BOLD)
        tvTime.gravity = android.view.Gravity.CENTER
        root.addView(tvTime)

        val tvTag = android.widget.TextView(this)
        tvTag.text = "闹钟提醒"
        tvTag.setTextColor(android.graphics.Color.parseColor("#AAAAAA"))
        tvTag.textSize = 16f
        tvTag.gravity = android.view.Gravity.CENTER
        root.addView(tvTag, android.widget.LinearLayout.LayoutParams(-1, -2))

        val tvTitle = android.widget.TextView(this)
        tvTitle.text = titleText
        tvTitle.setTextColor(android.graphics.Color.WHITE)
        tvTitle.textSize = 30f
        tvTitle.setTypeface(null, android.graphics.Typeface.BOLD)
        tvTitle.gravity = android.view.Gravity.CENTER
        root.addView(tvTitle, android.widget.LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(24) })

        if (bodyText.isNotBlank()) {
            val tvBody = android.widget.TextView(this)
            tvBody.text = bodyText
            tvBody.setTextColor(android.graphics.Color.parseColor("#DDDDDD"))
            tvBody.textSize = 18f
            tvBody.gravity = android.view.Gravity.CENTER
            root.addView(tvBody, android.widget.LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(14) })
        }

        val row = android.widget.LinearLayout(this)
        row.orientation = android.widget.LinearLayout.HORIZONTAL
        row.gravity = android.view.Gravity.CENTER
        root.addView(row, android.widget.LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(42) })

        val btnSnooze = android.widget.Button(this)
        btnSnooze.text = "稍后 " + snoozeMin + " 分钟"
        btnSnooze.textSize = 16f
        btnSnooze.setTextColor(android.graphics.Color.WHITE)
        btnSnooze.setBackgroundColor(android.graphics.Color.parseColor("#333333"))
        btnSnooze.setOnClickListener {
            val ri = Intent(this, ReminderReceiver::class.java).setAction("lunelay.reminder.SNOOZE")
                .putExtra("id", ringId).putExtra("title", titleText).putExtra("body", bodyText).putExtra("repeat", repeatText).putExtra("days", daysText).putExtra("ringtone", ringtoneText).putExtra("snooze", snoozeMin)
            sendBroadcast(ri)
            finish()
        }
        row.addView(btnSnooze, android.widget.LinearLayout.LayoutParams(dp(150), dp(54)).apply { rightMargin = dp(14) })

        val btnStop = android.widget.Button(this)
        btnStop.text = "停止"
        btnStop.textSize = 16f
        btnStop.setTextColor(android.graphics.Color.WHITE)
        btnStop.setBackgroundColor(android.graphics.Color.parseColor("#B33A3A"))
        btnStop.setOnClickListener {
            val ri = Intent(this, ReminderReceiver::class.java).setAction("lunelay.reminder.STOP").putExtra("id", ringId)
            sendBroadcast(ri)
            finish()
        }
        row.addView(btnStop, android.widget.LinearLayout.LayoutParams(dp(110), dp(54)))

        setContentView(root)
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        // 闹钟界面不允许按返回键静默关掉，必须选择停止或稍后
    }
}
class ProactiveScheduler {
    companion object {
        private const val BASE_REQ = 7700
        private fun flags(): Int = if (android.os.Build.VERSION.SDK_INT >= 23)
            android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE
        else android.app.PendingIntent.FLAG_UPDATE_CURRENT
        private fun setExact(am: android.app.AlarmManager, at: Long, pi: android.app.PendingIntent) {
            if (android.os.Build.VERSION.SDK_INT >= 21) {
                try {
                    am.setAlarmClock(android.app.AlarmManager.AlarmClockInfo(at, pi), pi)
                    return
                } catch (_: Exception) {}
            }
            val canExact = android.os.Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()
            if (canExact && android.os.Build.VERSION.SDK_INT >= 23) {
                am.setExactAndAllowWhileIdle(android.app.AlarmManager.RTC_WAKEUP, at, pi)
            } else if (android.os.Build.VERSION.SDK_INT >= 23) {
                am.setAndAllowWhileIdle(android.app.AlarmManager.RTC_WAKEUP, at, pi)
            } else {
                am.set(android.app.AlarmManager.RTC_WAKEUP, at, pi)
            }
        }
        fun normalize(raw: String): String? {
            val p = raw.trim().split(":")
            if (p.size != 2) return null
            val h = p[0].trim().toIntOrNull() ?: return null
            val m = p[1].trim().toIntOrNull() ?: return null
            if (h < 0 || h > 23 || m < 0 || m > 59) return null
            return (if (h < 10) "0" + h else "" + h) + ":" + (if (m < 10) "0" + m else "" + m)
        }
        private fun nextTime(slot: String): Long {
            val n = normalize(slot) ?: return 0L
            val p = n.split(":")
            val h = p[0].toIntOrNull() ?: return 0L
            val m = p[1].toIntOrNull() ?: return 0L
            val cal = java.util.Calendar.getInstance()
            cal.set(java.util.Calendar.HOUR_OF_DAY, h)
            cal.set(java.util.Calendar.MINUTE, m)
            cal.set(java.util.Calendar.SECOND, 0)
            cal.set(java.util.Calendar.MILLISECOND, 0)
            if (cal.timeInMillis <= System.currentTimeMillis()) cal.add(java.util.Calendar.DAY_OF_YEAR, 1)
            return cal.timeInMillis
        }
        private fun pending(ctx: android.content.Context, req: Int, slot: String): android.app.PendingIntent {
            val i = Intent(ctx, ProactiveReceiver::class.java)
                .setAction("lunelay.proactive.FIRE")
                .putExtra("slot", slot)
                .putExtra("req", req)
            return android.app.PendingIntent.getBroadcast(ctx, req, i, flags())
        }
        fun cancelAll(ctx: android.content.Context) {
            val am = ctx.getSystemService(android.content.Context.ALARM_SERVICE) as? android.app.AlarmManager ?: return
            for (k in 0 until 32) {
                val pi = pending(ctx, BASE_REQ + k, "")
                am.cancel(pi)
                try { pi.cancel() } catch (_: Exception) {}
            }
        }
        fun schedule(ctx: android.content.Context, on: Boolean, times: List<String>) {
            cancelAll(ctx)
            if (!on) return
            val am = ctx.getSystemService(android.content.Context.ALARM_SERVICE) as? android.app.AlarmManager ?: return
            val seen = HashSet<String>()
            var idx = 0
            for (raw in times) {
                val slot = normalize(raw) ?: continue
                if (!seen.add(slot)) continue
                val at = nextTime(slot)
                if (at <= 0L) continue
                if (idx >= 32) break
                setExact(am, at, pending(ctx, BASE_REQ + idx, slot))
                idx++
            }
        }
        fun scheduleNext(ctx: android.content.Context, slot: String, req: Int) {
            val am = ctx.getSystemService(android.content.Context.ALARM_SERVICE) as? android.app.AlarmManager ?: return
            val at = nextTime(slot)
            if (at > 0L) setExact(am, at, pending(ctx, req, slot))
        }
    }
}
class ProactiveReceiver : android.content.BroadcastReceiver() {
    override fun onReceive(context: android.content.Context, intent: Intent) {
        val slot = intent.getStringExtra("slot") ?: return
        val req = intent.getIntExtra("req", 0)
        android.util.Log.w("Proactive", "receive slot=" + slot + " fg=" + MainActivity.foreground)
        try { ProactiveScheduler.scheduleNext(context, slot, req) } catch (_: Exception) {}
        if (MainActivity.foreground) return
        try {
            val i = Intent(context, ProactiveService::class.java)
                .setAction("lunelay.proactive.RUN")
                .putExtra("slot", slot)
            if (android.os.Build.VERSION.SDK_INT >= 26) context.startForegroundService(i) else context.startService(i)
        } catch (_: Exception) {}
    }
}
class ProactiveService : android.app.Service() {
    @Volatile private var working = false
    override fun onBind(intent: Intent?): android.os.IBinder? = null
    private fun ensureWorkChannel() {
        if (android.os.Build.VERSION.SDK_INT < 26) return
        val nm = getSystemService(NOTIFICATION_SERVICE) as? android.app.NotificationManager ?: return
        if (nm.getNotificationChannel("proactive_work") == null) {
            val ch = android.app.NotificationChannel("proactive_work", "后台主动消息", android.app.NotificationManager.IMPORTANCE_LOW)
            ch.setShowBadge(false)
            nm.createNotificationChannel(ch)
        }
    }
    private fun workNotification(): android.app.Notification {
        ensureWorkChannel()
        val b: android.app.Notification.Builder = if (android.os.Build.VERSION.SDK_INT >= 26)
            android.app.Notification.Builder(this, "proactive_work")
        else android.app.Notification.Builder(this)
        return b.setSmallIcon(android.R.drawable.ic_dialog_email)
            .setContentTitle("正在输入…")
            .setContentText("角色正在想对你说的话")
            .setOngoing(true)
            .build()
    }
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val slot = intent?.getStringExtra("slot") ?: ""
        try {
            if (android.os.Build.VERSION.SDK_INT >= 29) {
                startForeground(8800, workNotification(), android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
            } else {
                startForeground(8800, workNotification())
            }
        } catch (_: Exception) {}
        if (working) { stopSelf(); return android.app.Service.START_NOT_STICKY }
        working = true
        Thread {
            try {
                runWork(slot)
            } catch (_: Exception) {
            } finally {
                working = false
                try { stopForeground(true) } catch (_: Exception) {}
                stopSelf()
            }
        }.start()
        return android.app.Service.START_NOT_STICKY
    }
    private fun plainContent(c: Any?): String {
        return when (c) {
            null -> ""
            is String -> c
            is org.json.JSONArray -> {
                val sb = StringBuilder()
                for (i in 0 until c.length()) {
                    val p = c.opt(i)
                    if (p is org.json.JSONObject) {
                        val ty = p.optString("type", "")
                        if (ty == "text") {
                            val t = p.optString("text", "")
                            if (t.isNotEmpty()) { if (sb.isNotEmpty()) sb.append("\n"); sb.append(t) }
                        } else if (ty == "image_url") {
                            if (sb.isNotEmpty()) sb.append("\n")
                            sb.append("[图片]")
                        }
                    }
                }
                sb.toString()
            }
            else -> c.toString()
        }
    }
    private fun buildSystem(s: org.json.JSONObject, bj: java.util.Calendar): String {
        val me = s.optString("nameMe", "").trim().ifEmpty { "你" }
        val he = s.optString("nameHe", "").trim().ifEmpty { "助手" }
        val en = s.optString("nameEn", "").trim().ifEmpty { "助手" }
        val nick = s.optString("nick", "").trim()
        val wd = arrayOf("一", "二", "三", "四", "五", "六", "日")
        val dow = bj.get(java.util.Calendar.DAY_OF_WEEK)
        val wdName = wd[if (dow == 1) 6 else dow - 2]
        val dateStr = "${bj.get(java.util.Calendar.YEAR)}年${bj.get(java.util.Calendar.MONTH) + 1}月${bj.get(java.util.Calendar.DAY_OF_MONTH)}日"
        val timeStr = String.format(java.util.Locale.US, "%02d:%02d", bj.get(java.util.Calendar.HOUR_OF_DAY), bj.get(java.util.Calendar.MINUTE))
        val out = ArrayList<String>()
        out.add("【固定记忆】以下是永远成立的事：\n- 用户的名字是" + me + (if (nick.isEmpty()) "" else "，昵称是" + nick) + "，她是真人。\n- 我是" + he + "，英文名" + en + "，平时可以自称" + en + "，这是我自己的两个名字。\n- 我和" + me + "是彼此熟悉、亲近的两个人。")
        out.add("【当前时间】现在是北京时间 " + dateStr + " 星期" + wdName + " " + timeStr + "。凡是涉及今天几号、星期几、现在几点、白天黑夜、吃饭睡觉、节日、早晚之类的话题，一律以这个时间为准；不要自己猜、不要编，也不要声称自己没有钟。")
        val persona = s.optString("persona", "").trim()
        if (persona.isNotEmpty()) out.add(persona)
        val personaMe = s.optString("personaMe", "").trim()
        if (personaMe.isNotEmpty()) out.add("【关于我】\n" + personaMe)
        val memArr = s.optJSONArray("memory")
        if (memArr != null) {
            val lines = ArrayList<String>()
            val start = if (memArr.length() > 80) memArr.length() - 80 else 0
            for (i in start until memArr.length()) {
                val o = memArr.optJSONObject(i) ?: continue
                val t = o.optString("text", "").trim()
                if (t.isNotEmpty()) lines.add("· " + t)
            }
            if (lines.isNotEmpty()) out.add("【你本来就记得的事】\n" + lines.joinToString("\n"))
        }
        out.add("【聊天格式】像手机聊天一样回复。每条消息一行，一次发 2 到 6 条，条数随内容变化；每条一两句话，一般不超过 30 个字。")
        out.add("（你叫「" + en + "」，她叫「" + me + "」。以上是你心里本来就在的东西，聊天时让它自然渗在语气和回应里，不要逐条复述，也不要提到「记忆」「设定」这类词。）")
        out.add("【当前时间·最终口径】系统刚从设备读取：现在是北京时间 " + dateStr + " 星期" + wdName + " " + timeStr + "。这是你这一轮真实能看到的时间，不是猜的。凡是写到或问到今天几号、星期几、现在几点，直接按这个回答；不要说“我没有表/没有日历/看不到你手机状态栏”，不要让她报时间给你，不需要调用任何时间工具。若前面任何设定要求先调用 time:get_time，本轮直接跳过，以这里为准。")
        return out.joinToString("\n\n")
    }
    private fun notifyReply(s: org.json.JSONObject, content: String) {
        try {
            if (android.os.Build.VERSION.SDK_INT >= 33 &&
                checkSelfPermission("android.permission.POST_NOTIFICATIONS") != android.content.pm.PackageManager.PERMISSION_GRANTED) return
            val nm = getSystemService(NOTIFICATION_SERVICE) as? android.app.NotificationManager ?: return
            if (android.os.Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel("chat_message") == null) {
                val ch = android.app.NotificationChannel("chat_message", "消息通知", android.app.NotificationManager.IMPORTANCE_HIGH)
                ch.description = "对方发来的消息"
                ch.enableVibration(true)
                ch.setShowBadge(true)
                ch.lockscreenVisibility = android.app.Notification.VISIBILITY_PRIVATE
                nm.createNotificationChannel(ch)
            }
            val en = s.optString("nameEn", "").trim()
            val he = s.optString("nameHe", "").trim()
            val title = if (en.isNotEmpty()) en else if (he.isNotEmpty()) he else "助手"
            val open = packageManager.getLaunchIntentForPackage(packageName)
            if (open != null) {
                open.flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                open.putExtra("openPage", "chat")
            }
            val pi = android.app.PendingIntent.getActivity(
                this, 9801, open,
                if (android.os.Build.VERSION.SDK_INT >= 23) android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE
                else android.app.PendingIntent.FLAG_UPDATE_CURRENT
            )
            val b: android.app.Notification.Builder = if (android.os.Build.VERSION.SDK_INT >= 26)
                android.app.Notification.Builder(this, "chat_message")
            else android.app.Notification.Builder(this)
            b.setSmallIcon(android.R.drawable.ic_dialog_email)
                .setContentTitle(title)
                .setContentText(content)
                .setStyle(android.app.Notification.BigTextStyle().bigText(content))
                .setAutoCancel(true)
                .setPriority(android.app.Notification.PRIORITY_HIGH)
                .setCategory(android.app.Notification.CATEGORY_MESSAGE)
                .setWhen(System.currentTimeMillis())
                .setShowWhen(true)
                .setContentIntent(pi)
            nm.notify(9801, b.build())
        } catch (_: Exception) {}
    }
    private fun runWork(slotRaw: String) {
        android.util.Log.w("Proactive", "runWork start slot=" + slotRaw)
        val dir = File(applicationContext.filesDir, "chat")
        val sf = File(dir, "settings.json")
        if (!sf.exists()) { android.util.Log.w("Proactive", "no settings"); return }
        val s = org.json.JSONObject(sf.readText())
        if (!s.optBoolean("proactiveOn", false)) { android.util.Log.w("Proactive", "off"); return }
        val slot = ProactiveScheduler.normalize(slotRaw) ?: return
        var slotOk = false
        val times = s.optJSONArray("proactiveTimes")
        if (times != null) {
            for (i in 0 until times.length()) {
                if (ProactiveScheduler.normalize(times.optString(i)) == slot) { slotOk = true; break }
            }
        }
        if (!slotOk) { android.util.Log.w("Proactive", "slot not in settings"); return }
        val apiKey = s.optString("apiKey", "").trim()
        if (apiKey.isEmpty()) { android.util.Log.w("Proactive", "no key"); return }
        val tz = java.util.TimeZone.getTimeZone("GMT+8")
        val bj = java.util.Calendar.getInstance(tz)
        val now = System.currentTimeMillis()
        val y = bj.get(java.util.Calendar.YEAR)
        val mo = bj.get(java.util.Calendar.MONTH) + 1
        val dd = bj.get(java.util.Calendar.DAY_OF_MONTH)
        val dateKey = String.format(java.util.Locale.US, "%04d-%02d-%02d %s", y, mo, dd, slot)
        if (s.optString("proactiveLastKey", "") == dateKey) { android.util.Log.w("Proactive", "already sent " + dateKey); return }
        val rf = File(dir, "recent.json")
        val hist = org.json.JSONArray(if (rf.exists()) rf.readText() else "[]")
        var lastT = 0L
        for (i in hist.length() - 1 downTo 0) {
            val m = hist.optJSONObject(i) ?: continue
            if (m.optBoolean("note", false) || m.optBoolean("_live", false)) continue
            lastT = m.optLong("t", 0L)
            break
        }
        android.util.Log.w("Proactive", "lastT diff min=" + ((now - lastT) / 60000L))
        if (lastT > 0L && now - lastT < 3 * 60 * 1000L) {
            android.util.Log.w("Proactive", "skip recent chat")
            s.put("proactiveLastKey", dateKey)
            try { sf.writeText(s.toString()) } catch (_: Exception) {}
            return
        }
        val msgs = org.json.JSONArray()
        msgs.put(org.json.JSONObject().put("role", "system").put("content", buildSystem(s, bj)))
        val start = if (hist.length() > 30) hist.length() - 30 else 0
        for (i in start until hist.length()) {
            val m = hist.optJSONObject(i) ?: continue
            if (m.optBoolean("note", false)) continue
            val role = m.optString("role", "")
            if (role != "user" && role != "assistant") continue
            val text = plainContent(m.opt("content")).trim()
            if (text.isEmpty()) continue
            val clipped = if (text.length > 1200) text.substring(text.length - 1200) else text
            msgs.put(org.json.JSONObject().put("role", role).put("content", clipped))
        }
        val prompt = "（系统提醒：现在是 " + slot + "，她还没有发新消息。请你主动找她说话，像平时聊天一样发 2 到 4 条短句，自然一点；可以接着之前的话题、问她在干嘛、提醒她吃饭或休息，但不要提到系统、定时、主动消息，也不要重复你上一条。）"
        msgs.put(org.json.JSONObject().put("role", "user").put("content", prompt))
        var base = s.optString("baseUrl", "https://api.deepseek.com/v1").trim()
        if (base.isEmpty()) base = "https://api.deepseek.com/v1"
        while (base.endsWith("/")) base = base.dropLast(1)
        val model = s.optString("model", "deepseek-v4-pro").trim().ifEmpty { "deepseek-v4-pro" }
        val body = org.json.JSONObject().put("model", model).put("messages", msgs).put("stream", false)
        val conn = java.net.URL(base + "/chat/completions").openConnection() as java.net.HttpURLConnection
        conn.requestMethod = "POST"
        conn.connectTimeout = 20000
        conn.readTimeout = 90000
        conn.doOutput = true
        conn.setRequestProperty("Content-Type", "application/json")
        conn.setRequestProperty("Authorization", "Bearer " + apiKey)
        try {
            conn.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val resp = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            conn.disconnect()
            android.util.Log.w("Proactive", "http=" + code + " len=" + resp.length)
            if (code !in 200..299) return
            val obj = org.json.JSONObject(resp)
            val content = obj.optJSONArray("choices")?.optJSONObject(0)?.optJSONObject("message")?.optString("content", "")?.trim() ?: ""
            android.util.Log.w("Proactive", "contentLen=" + content.length)
            if (content.isEmpty()) return
            val pf = File(dir, "proactive_pending.json")
            val pend = if (pf.exists()) {
                try { org.json.JSONArray(pf.readText()) } catch (_: Exception) { org.json.JSONArray() }
            } else org.json.JSONArray()
            val msg = org.json.JSONObject()
                .put("role", "assistant")
                .put("content", content)
                .put("t", System.currentTimeMillis())
                .put("proactiveKey", dateKey)
            pend.put(msg)
            pf.writeText(pend.toString())
            s.put("proactiveLastKey", dateKey)
            sf.writeText(s.toString())
            notifyReply(s, content)
        } finally {
            try { conn.disconnect() } catch (_: Exception) {}
        }
    }
}


class FocusDoneReceiver : android.content.BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: ""
        if (action == "lunelay.focus.TICK") {
            try { LunelayWidgetProvider.refreshAll(context) } catch (_: Exception) {}
            return
        }
        if (action == "lunelay.focus.END") {
            try {
                val am = context.getSystemService(Context.ALARM_SERVICE) as? android.app.AlarmManager
                val flags = if (android.os.Build.VERSION.SDK_INT >= 23) android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE else android.app.PendingIntent.FLAG_UPDATE_CURRENT
                val tick = android.app.PendingIntent.getBroadcast(context, 9902, Intent(context, FocusDoneReceiver::class.java).setAction("lunelay.focus.TICK"), flags)
                am?.cancel(tick)
            } catch (_: Exception) {}
            try {
                val f = File(context.filesDir, "chat/widget.json")
                if (f.exists()) {
                    val j = JSONObject(f.readText())
                    j.put("focusEndAt", 0)
                    j.put("focusPaused", 0)
                    j.put("status", "在线")
                    j.put("kind", "online")
                    j.put("statusTime", System.currentTimeMillis())
                    f.writeText(j.toString())
                }
            } catch (_: Exception) {}
            try { LunelayWidgetProvider.refreshAll(context) } catch (_: Exception) {}
            if (MainActivity.foreground) return
            try {
                val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? android.app.NotificationManager ?: return
                if (android.os.Build.VERSION.SDK_INT >= 26) {
                    if (nm.getNotificationChannel("focus_done") == null) {
                        val ch = android.app.NotificationChannel("focus_done", "专注提醒", android.app.NotificationManager.IMPORTANCE_HIGH)
                        ch.enableVibration(true); ch.setShowBadge(true)
                        nm.createNotificationChannel(ch)
                    }
                }
                val open = context.packageManager.getLaunchIntentForPackage(context.packageName)
                val pi = if (open != null) android.app.PendingIntent.getActivity(context, 9901, open, if (android.os.Build.VERSION.SDK_INT >= 23) android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE else android.app.PendingIntent.FLAG_UPDATE_CURRENT) else null
                val b: android.app.Notification.Builder = if (android.os.Build.VERSION.SDK_INT >= 26) android.app.Notification.Builder(context, "focus_done") else android.app.Notification.Builder(context)
                b.setSmallIcon(android.R.drawable.ic_dialog_info)
                    .setContentTitle("一起专注")
                    .setContentText("专注时间到啦，辛苦了，回来歇一会儿吧。")
                    .setAutoCancel(true)
                    .setPriority(android.app.Notification.PRIORITY_HIGH)
                if (pi != null) b.setContentIntent(pi)
                nm.notify(9901, b.build())
            } catch (_: Exception) {}
        }
    }
}


object PetOverlay {
    private var app: Context? = null
    private var wm: android.view.WindowManager? = null
    private var view: PetView? = null
    private var lp: android.view.WindowManager.LayoutParams? = null
    private var screenOn = true
    private var receiverRegistered = false
    private var sizeDp = 72
    private var focus = false
    private var sleep = false
    private val h = android.os.Handler(android.os.Looper.getMainLooper())
    private var tickRunnable: Runnable? = null
    private var screenReceiver: BroadcastReceiver? = null
    private var bubbleView: TextView? = null
    private var bubbleLp: android.view.WindowManager.LayoutParams? = null
    private var bubbleHide: Runnable? = null
    private var snackPopup: PopupWindow? = null
    private var snackView: View? = null
    private var snackLp: android.view.WindowManager.LayoutParams? = null
    private var snackHide: Runnable? = null
    private var lastInteract = System.currentTimeMillis()
    private var lastPeekAt = 0L
    private var peekBusy = false
    private val pokeTimes = ArrayList<Long>()
    private val lineIdx = HashMap<String, Int>()

    fun init(ctx: Context) {
        if (app != null) return
        app = ctx.applicationContext
        wm = app?.getSystemService(Context.WINDOW_SERVICE) as? android.view.WindowManager
        val rec = object : BroadcastReceiver() {
            override fun onReceive(c: Context, i: Intent) {
                when (i.action) {
                    Intent.ACTION_SCREEN_OFF -> { screenOn = false; stopTick(); view?.screenOn = false; view?.invalidate(); dismissSnack(); hideBubble(); peekBusy = false }
                    Intent.ACTION_SCREEN_ON -> { screenOn = true; view?.screenOn = true; startTick() }
                    Intent.ACTION_USER_PRESENT -> { screenOn = true; view?.screenOn = true; startTick() }
                }
            }
        }
        screenReceiver = rec
        try {
            val f = IntentFilter().apply {
                addAction(Intent.ACTION_SCREEN_OFF)
                addAction(Intent.ACTION_SCREEN_ON)
                addAction(Intent.ACTION_USER_PRESENT)
            }
            app?.registerReceiver(rec, f)
            receiverRegistered = true
        } catch (_: Exception) {}
        screenOn = try {
            val pm = app?.getSystemService(Context.POWER_SERVICE) as? android.os.PowerManager
            pm?.isInteractive ?: true
        } catch (_: Exception) { true }
    }

    fun hasPermission(ctx: Context): Boolean {
        return try { android.provider.Settings.canDrawOverlays(ctx) } catch (_: Exception) { false }
    }

    fun requestPermission(ctx: Context) {
        try {
            val i = Intent(android.provider.Settings.ACTION_MANAGE_OVERLAY_PERMISSION, android.net.Uri.parse("package:${ctx.packageName}"))
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            ctx.startActivity(i)
        } catch (_: Exception) {}
    }

    fun sync(ctx: Context, on: Boolean, size: Int, focusOn: Boolean, sleepOn: Boolean) {
        init(ctx)
        focus = focusOn
        sleep = sleepOn
        sizeDp = size.coerceIn(40, 120)
        view?.apply { focus = focusOn; sleep = sleepOn; if (sleepOn && sleepSince == 0L) sleepSince = System.currentTimeMillis(); if (!sleepOn) sleepSince = 0L }
        try {
            val pm = app?.getSystemService(Context.POWER_SERVICE) as? android.os.PowerManager
            val inter = pm?.isInteractive ?: true
            if (inter && !screenOn) screenOn = true
            view?.screenOn = screenOn
        } catch (_: Exception) {}
        if (!on) {
            hide()
            return
        }
        if (!hasPermission(ctx)) return
        if (view == null) show(ctx) else updateSize()
        if (view != null && screenOn) startTick()
    }

    fun setFocus(v: Boolean) { focus = v; view?.focus = v; view?.invalidate() }
    fun setSleep(v: Boolean) { sleep = v; view?.sleep = v; view?.sleepSince = if (v) System.currentTimeMillis() else 0L; view?.invalidate(); if (view != null) startTick() }
    fun newMessage() { view?.let { it.dot = true; it.invalidate() } }
    fun clearDot() { view?.let { it.dot = false; it.invalidate() } }

    private fun spanActive(): Boolean = view != null && screenOn

    private fun dp(v: Int): Int {
        val a = app ?: return v
        return (v * a.resources.displayMetrics.density).toInt()
    }

    private fun screenSize(): Pair<Int, Int> {
        val a = app ?: return 1080 to 1920
        val dm = a.resources.displayMetrics
        return dm.widthPixels to dm.heightPixels
    }

    private fun show(ctx: Context) {
        val wmm = wm ?: return
        val sp = app!!.getSharedPreferences("desktop_pet", Context.MODE_PRIVATE)
        val w = dp(sizeDp + 20)
        val hgt = dp(sizeDp + 26)
        val (sw, sh) = screenSize()
        var x = sp.getInt("x", -1)
        var y = sp.getInt("y", -1)
        if (x < 0) x = sw - w
        if (y < 0) y = (sh * 0.55f).toInt()
        // 静止时靠屏幕边
        x = if (x + w / 2 < sw / 2) 0 else (sw - w).coerceAtLeast(0)
        y = y.coerceIn(dp(24), (sh - hgt - dp(24)).coerceAtLeast(dp(24)))
        val type = if (android.os.Build.VERSION.SDK_INT >= 26)
            android.view.WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        else
            android.view.WindowManager.LayoutParams.TYPE_PHONE
        val params = android.view.WindowManager.LayoutParams(
            w, hgt, type,
            android.view.WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                android.view.WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            android.graphics.PixelFormat.TRANSLUCENT
        )
        params.gravity = android.view.Gravity.TOP or android.view.Gravity.START
        params.x = x
        params.y = y
        val v = PetView(ctx, this)
        v.focus = focus
        v.sleep = sleep
        v.screenOn = screenOn
        view = v
        lp = params
        try { wmm.addView(v, params) } catch (_: Exception) { view = null; lp = null; return }
        lastInteract = System.currentTimeMillis()
        startTick()
    }

    private fun updateSize() {
        val v = view ?: return
        val wmm = wm ?: return
        val params = lp ?: return
        val (sw, sh) = screenSize()
        val w = dp(sizeDp + 20)
        val hgt = dp(sizeDp + 26)
        params.width = w
        params.height = hgt
        params.x = params.x.coerceIn(0, (sw - w).coerceAtLeast(0))
        params.y = params.y.coerceIn(dp(24), (sh - hgt - dp(24)).coerceAtLeast(dp(24)))
        try { wmm.updateViewLayout(v, params) } catch (_: Exception) {}
        v.invalidate()
    }

    fun hide() {
        stopTick()
        dismissSnack()
        hideBubble()
        val v = view
        val wmm = wm
        if (v != null && wmm != null) {
            try { wmm.removeView(v) } catch (_: Exception) {}
        }
        view = null
        lp = null
    }

    private fun startTick() {
        stopTick()
        if (view == null || !screenOn) return
        val delay = when { sleep -> 420L; focus -> 260L; else -> 70L }
        val r = object : Runnable {
            override fun run() {
                val v = view ?: return
                if (!screenOn) return
                v.tick()
                onTick()
                h.postDelayed(this, if (sleep) 420L else if (focus) 260L else 70L)
            }
        }
        tickRunnable = r
        h.postDelayed(r, delay)
    }

    private fun stopTick() {
        tickRunnable?.let { h.removeCallbacks(it) }
        tickRunnable = null
    }

    fun moveBy(dx: Float, dy: Float) {
        val params = lp ?: return
        val wmm = wm ?: return
        val v = view ?: return
        val (sw, sh) = screenSize()
        params.x = (params.x + dx.toInt()).coerceIn(0, (sw - params.width).coerceAtLeast(0))
        params.y = (params.y + dy.toInt()).coerceIn(dp(24), (sh - params.height - dp(24)).coerceAtLeast(dp(24)))
        try { wmm.updateViewLayout(v, params) } catch (_: Exception) {}
    }

    fun snapToEdge() {
        val params = lp ?: return
        val wmm = wm ?: return
        val v = view ?: return
        val (sw, _) = screenSize()
        val target = if (params.x + params.width / 2 < sw / 2) 0 else sw - params.width
        val start = params.x
        val anim = android.animation.ValueAnimator.ofInt(start, target)
        anim.duration = 220
        anim.addUpdateListener {
            params.x = (it.animatedValue as Int)
            try { wmm.updateViewLayout(v, params) } catch (_: Exception) {}
        }
        anim.start()
        try {
            app?.getSharedPreferences("desktop_pet", Context.MODE_PRIVATE)?.edit()?.putInt("x", target)?.putInt("y", params.y)?.apply()
        } catch (_: Exception) {}
    }

    fun savePos() {
        val params = lp ?: return
        try {
            app?.getSharedPreferences("desktop_pet", Context.MODE_PRIVATE)?.edit()?.putInt("x", params.x)?.putInt("y", params.y)?.apply()
        } catch (_: Exception) {}
    }

    private val SNACKS = arrayOf("小鱼干", "草莓", "热可可")
    private val LINES = mapOf(
        "pat" to arrayOf("嗯，摸了就乖一会儿。", "手别停。就这一下？", "……行，准你摸。", "摸够了记得松手。"),
        "angry" to arrayOf("再戳一下试试。", "手欠是不是？", "戳够了没有。", "我记性没那么差，别装了。"),
        "feed_小鱼干" to arrayOf("还算你有点良心。", "这个可以。下次多拿一条。", "咸淡刚好。勉强算你细心。"),
        "feed_草莓" to arrayOf("酸。……不过还行。", "草莓留下，人也可以留。", "挑得不错。就这一颗？"),
        "feed_热可可" to arrayOf("温度刚好。", "喝完这个就别闹了。", "甜了一点。……再喝一口。"),
        "flop" to arrayOf("放我下来。", "别拽尾巴，扑腾起来了。", "松手，我自己会走。"),
        "dizzy" to arrayOf("别甩了，头晕。", "……停了停了，眼前在转。", "再甩就把你叼走。"),
        "peek" to arrayOf("我就躲边上，看你一眼。", "没走远，在边上看着你。", "……别装作没发现。"),
        "clingy" to arrayOf("你多久没理我了。", "过来。就一下。", "再不理我，我自己挪过去。", "……哼。")
    )

    private fun say(kind: String) {
        val arr = LINES[kind] ?: return
        val i = (lineIdx[kind] ?: 0) % arr.size
        lineIdx[kind] = i + 1
        showBubble(arr[i])
    }

    private fun showBubble(text: String) {
        val a = app ?: return
        try {
            if (bubbleView == null) {
                val tv = TextView(a)
                tv.setTextColor(android.graphics.Color.parseColor("#3A3A3C"))
                tv.textSize = 13f
                tv.setPadding(dp(11), dp(7), dp(11), dp(7))
                tv.gravity = android.view.Gravity.CENTER
                tv.maxWidth = dp(200)
                tv.elevation = dp(4).toFloat()
                val bg = android.graphics.drawable.GradientDrawable()
                bg.setColor(0xF4FFFDF7.toInt())
                bg.cornerRadius = dp(13).toFloat()
                bg.setStroke(dp(1), 0x33888888)
                tv.background = bg
                val p = android.view.WindowManager.LayoutParams(
                    android.view.WindowManager.LayoutParams.WRAP_CONTENT,
                    android.view.WindowManager.LayoutParams.WRAP_CONTENT,
                    if (android.os.Build.VERSION.SDK_INT >= 26) android.view.WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY else android.view.WindowManager.LayoutParams.TYPE_PHONE,
                    android.view.WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or android.view.WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or android.view.WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                    android.graphics.PixelFormat.TRANSLUCENT
                )
                p.gravity = android.view.Gravity.TOP or android.view.Gravity.START
                wm?.addView(tv, p)
                bubbleView = tv
                bubbleLp = p
            }
            val tv = bubbleView ?: return
            tv.text = if (text.length > 12) text.substring(0, 12) else text
            val pl = lp
            val (sw, _) = screenSize()
            bubbleLp?.let { p ->
                val cx = ((pl?.x ?: 0) + (pl?.width ?: 0) / 2)
                p.x = (cx - dp(72)).coerceIn(dp(4), (sw - dp(144)).coerceAtLeast(dp(4)))
                p.y = ((pl?.y ?: dp(100)) - dp(46)).coerceAtLeast(dp(28))
                try { wm?.updateViewLayout(tv, p) } catch (_: Exception) {}
            }
            tv.visibility = View.VISIBLE
            bubbleHide?.let { h.removeCallbacks(it) }
            val r = Runnable { hideBubble() }
            bubbleHide = r
            h.postDelayed(r, 2000L)
        } catch (_: Exception) {}
    }

    private fun hideBubble() {
        bubbleHide?.let { h.removeCallbacks(it) }
        bubbleHide = null
        val tv = bubbleView
        if (tv != null) {
            try { wm?.removeView(tv) } catch (_: Exception) {}
        }
        bubbleView = null
        bubbleLp = null
    }

    private fun dismissSnack() {
        snackHide?.let { h.removeCallbacks(it) }
        snackHide = null
        try { snackPopup?.dismiss() } catch (_: Exception) {}
        snackPopup = null
        val v = snackView
        if (v != null) {
            try { wm?.removeView(v) } catch (_: Exception) {}
        }
        snackView = null
        snackLp = null
    }

    private fun openChat() {
        try {
            val i = Intent(app, MainActivity::class.java)
            i.flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            i.putExtra("openPage", "chat")
            app?.startActivity(i)
        } catch (_: Exception) {}
    }

    fun onLongPress() {
        view?.let { it.dot = false; it.invalidate() }
        showSnackPopup()
    }

    private fun roundIcon(a: Context, icon: String, color: Int, onTap: () -> Unit): TextView {
        return TextView(a).apply {
            text = icon
            textSize = 19f
            gravity = android.view.Gravity.CENTER
            val d = dp(40)
            layoutParams = android.widget.LinearLayout.LayoutParams(d, d).apply { setMargins(dp(4), 0, dp(4), 0) }
            val bg = android.graphics.drawable.GradientDrawable()
            bg.shape = android.graphics.drawable.GradientDrawable.OVAL
            bg.setColor(color)
            bg.setStroke(dp(1), 0x33888888)
            background = bg
            elevation = dp(3).toFloat()
            setOnClickListener { onTap() }
        }
    }

    private fun showSnackPopup() {
        val a = app ?: return
        val p = lp ?: return
        val wmm = wm ?: return
        dismissSnack()
        try {
            val row = android.widget.LinearLayout(a)
            row.orientation = android.widget.LinearLayout.HORIZONTAL
            row.gravity = android.view.Gravity.CENTER_VERTICAL
            row.setPadding(dp(5), dp(5), dp(5), dp(5))
            val bg = android.graphics.drawable.GradientDrawable()
            bg.setColor(0xE6FFFDF8.toInt())
            bg.cornerRadius = dp(26).toFloat()
            row.background = bg
            row.elevation = dp(6).toFloat()
            row.addView(roundIcon(a, "🐟", 0xFFFFE7C2.toInt()) { dismissSnack(); onFeed("小鱼干") })
            row.addView(roundIcon(a, "🍓", 0xFFFFD6DE.toInt()) { dismissSnack(); onFeed("草莓") })
            row.addView(roundIcon(a, "☕", 0xFFE9DCCF.toInt()) { dismissSnack(); onFeed("热可可") })
            val (sw, sh) = screenSize()
            val popW = dp(154)
            val popH = dp(50)
            val params = android.view.WindowManager.LayoutParams(
                android.view.WindowManager.LayoutParams.WRAP_CONTENT,
                android.view.WindowManager.LayoutParams.WRAP_CONTENT,
                if (android.os.Build.VERSION.SDK_INT >= 26) android.view.WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY else android.view.WindowManager.LayoutParams.TYPE_PHONE,
                android.view.WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or android.view.WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                android.graphics.PixelFormat.TRANSLUCENT
            )
            params.gravity = android.view.Gravity.TOP or android.view.Gravity.START
            val cxPet = p.x + p.width / 2
            params.x = (cxPet - popW / 2).coerceIn(dp(4), (sw - popW - dp(4)).coerceAtLeast(dp(4)))
            val above = p.y - popH + dp(8)
            params.y = (if (above >= dp(28)) above else p.y + p.height - dp(8)).coerceIn(dp(28), (sh - popH - dp(24)).coerceAtLeast(dp(28)))
            wmm.addView(row, params)
            snackView = row
            snackLp = params
            val r = Runnable { dismissSnack() }
            snackHide = r
            h.postDelayed(r, 3000L)
        } catch (_: Exception) {}
    }

    fun onDoubleTap() {
        lastInteract = System.currentTimeMillis()
        dismissSnack()
        hideBubble()
        openChat()
    }

    fun onQuickTap() {
        val v = view ?: return
        val now = System.currentTimeMillis()
        lastInteract = now
        v.dot = false
        bump("touch")
        pokeTimes.add(now)
        while (pokeTimes.isNotEmpty() && now - pokeTimes[0] > 6000L) pokeTimes.removeAt(0)
        if (pokeTimes.size >= 4) {
            pokeTimes.clear()
            bump("poke")
            v.react("angry", 1300L)
            v.spawnHearts(2, 2)
            say("angry")
        } else {
            v.react("pat", 1000L)
            v.spawnHearts(2, 0)
            if (Math.random() < 0.35) say("pat")
        }
        v.invalidate()
    }

    fun onDragStart() {
        lastInteract = System.currentTimeMillis()
        peekBusy = false
        hideBubble()
        dismissSnack()
    }

    fun onDragEnd(dist: Float, dur: Long) {
        val v = view ?: return
        lastInteract = System.currentTimeMillis()
        bump("drag")
        val dizzy = dist > dp(110) || dur > 1900L
        if (dizzy) {
            bump("dizzy")
            v.react("dizzy", 1300L)
            v.spawnHearts(1, 1)
            if (Math.random() < 0.55) say("dizzy")
        } else {
            v.react("flop", 900L)
            v.spawnBubbles(2)
            if (Math.random() < 0.4) say("flop")
        }
        snapToEdge()
        peekBusy = false
    }

    fun onFeed(name: String) {
        val v = view ?: return
        lastInteract = System.currentTimeMillis()
        bump("feed")
        v.react("feed", 1000L)
        v.spawnHearts(2, 1)
        if (Math.random() < 0.75) say("feed_" + name)
    }

    private fun maybePeek(afterDrag: Boolean = false) {
        val v = view ?: return
        val p = lp ?: return
        val now = System.currentTimeMillis()
        if (v.focus || v.sleep || peekBusy || snackView != null) return
        if (!afterDrag && now - lastPeekAt < 45000L) return
        if (!afterDrag && now - lastInteract < 12000L) return
        val (sw, _) = screenSize()
        val atEdge = p.x <= dp(4) || p.x >= sw - p.width - dp(4)
        if (!atEdge) return
        startPeek()
    }

    private fun startPeek() {
        val p = lp ?: return
        val v = view ?: return
        val wmm = wm ?: return
        val (sw, _) = screenSize()
        if (peekBusy || v.focus || v.sleep) return
        peekBusy = true
        lastPeekAt = System.currentTimeMillis()
        bump("peek")
        if (Math.random() < 0.5) say("peek")
        v.react("peek", 1600L)
        val left = p.x + p.width / 2 < sw / 2
        val home = if (left) 0 else sw - p.width
        val hideX = if (left) -(p.width * 32 / 100) else sw - p.width + (p.width * 32 / 100)
        val anim = android.animation.ValueAnimator.ofInt(home, hideX)
        anim.duration = 300
        anim.addUpdateListener {
            p.x = (it.animatedValue as Int)
            try { wmm.updateViewLayout(v, p) } catch (_: Exception) {}
        }
        anim.start()
        h.postDelayed({
            val back = android.animation.ValueAnimator.ofInt(p.x, home)
            back.duration = 380
            back.addUpdateListener {
                p.x = (it.animatedValue as Int)
                try { wmm.updateViewLayout(v, p) } catch (_: Exception) {}
            }
            back.start()
            h.postDelayed({ peekBusy = false; savePos() }, 420L)
        }, 1600L)
    }

    private fun clingy() {
        val v = view ?: return
        if (v.focus || v.sleep || snackView != null || peekBusy) return
        lastInteract = System.currentTimeMillis()
        bump("miss")
        v.react("clingy", 1300L)
        v.spawnHearts(3, 0)
        if (Math.random() < 0.8) say("clingy")
    }

    fun onTick() {
        val v = view ?: return
        if (focus || sleep || !screenOn || snackView != null) return
        val now = System.currentTimeMillis()
        if (!peekBusy && now - lastInteract > 35000L) {
            lastInteract = now
            clingy()
        } else if (!peekBusy && now - lastPeekAt > 90000L && now - lastInteract > 22000L && Math.random() < 0.35) {
            maybePeek(false)
        }
    }

    private fun today(): String {
        return java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US).format(java.util.Date())
    }

    private fun bump(key: String) {
        try {
            val sp = app?.getSharedPreferences("pet_stats", Context.MODE_PRIVATE) ?: return
            val d = today()
            val jo = if (sp.getString("date", "") == d) org.json.JSONObject(sp.getString("json", "{}")) else org.json.JSONObject()
            jo.put(key, jo.optInt(key, 0) + 1)
            sp.edit().putString("date", d).putString("json", jo.toString()).apply()
        } catch (_: Exception) {}
    }

    fun statsJson(): String {
        try {
            val sp = app?.getSharedPreferences("pet_stats", Context.MODE_PRIVATE)
            val d = today()
            val jo = if (sp != null && sp.getString("date", "") == d) org.json.JSONObject(sp.getString("json", "{}")) else org.json.JSONObject()
            jo.put("date", d)
            return jo.toString()
        } catch (_: Exception) { return "{}" }
    }
}

class PetView(ctx: Context, private val ctl: PetOverlay) : View(ctx) {
    var focus = false
    var sleep = false
    var screenOn = true
    var dot = false
    private val strips = ArrayList<android.graphics.Bitmap?>()
    private var hd: android.graphics.Bitmap? = null
    private val frameCounts = intArrayOf(6, 6, 6, 4, 6)
    private val fpsList = intArrayOf(5, 6, 3, 6, 8)
    private val bubbles = ArrayList<FloatArray>() // x,y,r,startMs
    private val hearts = ArrayList<FloatArray>() // x,y,size,startMs,type
    private var reactKind = ""
    var sleepSince = 0L
    private var lastTapAt = 0L
    private var tapRunnable: Runnable? = null
    private var reactUntil = 0L
    private var draggingNow = false
    private var downTime = 0L
    private var dragDist = 0f
    private val hnd = android.os.Handler(android.os.Looper.getMainLooper())
    private val paint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG)
    private val textPaint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
        color = android.graphics.Color.parseColor("#7788A8")
        textAlign = android.graphics.Paint.Align.CENTER
        isFakeBoldText = true
    }
    private var actionType = 0 // 0 idle, 1 doze, 2 stretch
    private var actionUntil = 0L
    private var nextActionAt = System.currentTimeMillis() + 5000L
    private var nextBubbleAt = System.currentTimeMillis() + 2500L
    var tapBurstUntil = 0L
    private var downX = 0f
    private var downY = 0f
    private var lastX = 0f
    private var lastY = 0f
    private var dragging = false
    private var longFired = false
    private var longRunnable: Runnable? = null

    init {
        try {
            val op = android.graphics.BitmapFactory.Options()
            op.inScaled = false
            op.inDensity = 0
            op.inTargetDensity = 0
            ctx.assets.open("flutter_assets/assets/www/whale/whale_hd.png").use { ins ->
                hd = android.graphics.BitmapFactory.decodeStream(ins, null, op)
            }
            hd?.setDensity(android.graphics.Bitmap.DENSITY_NONE)
        } catch (_: Exception) {}
        paint.isFilterBitmap = true
        paint.isAntiAlias = true
        paint.isDither = true
        try {
            val am = ctx.assets
            for (i in 1..5) {
                try {
                    am.open("flutter_assets/assets/www/whale/strip$i.png").use { ins ->
                        strips.add(android.graphics.BitmapFactory.decodeStream(ins))
                    }
                } catch (_: Exception) { strips.add(null) }
            }
        } catch (_: Exception) {}
    }

    private fun dp(v: Float): Float = v * resources.displayMetrics.density

    fun react(kind: String, ms: Long) {
        reactKind = kind
        reactUntil = System.currentTimeMillis() + ms
        bubbles.clear()
        hearts.clear()
        actionType = 0
        invalidate()
    }

    fun spawnHearts(n: Int, type: Int) {
        val now = System.currentTimeMillis().toFloat()
        val w = width.toFloat()
        val hh = height.toFloat()
        if (w <= 0f || hh <= 0f) return
        for (i in 0 until n) {
            hearts.add(floatArrayOf(
                w * 0.5f + ((Math.random() - 0.5) * w * 0.56).toFloat(),
                hh * 0.30f + ((Math.random() - 0.5) * hh * 0.16).toFloat(),
                dp((3.2f + Math.random() * 3.2).toFloat()),
                now - i * 90f,
                type.toFloat()
            ))
        }
        invalidate()
    }

    private fun heartPath(sx: Float, sy: Float, r: Float): android.graphics.Path {
        val p = android.graphics.Path()
        p.moveTo(sx, sy + r * 0.62f)
        p.cubicTo(sx - r * 1.25f, sy - r * 0.18f, sx - r * 0.62f, sy - r * 1.10f, sx, sy - r * 0.40f)
        p.cubicTo(sx + r * 0.62f, sy - r * 1.10f, sx + r * 1.25f, sy - r * 0.18f, sx, sy + r * 0.62f)
        p.close()
        return p
    }

    fun tick() {
        val now = System.currentTimeMillis()
        if (!sleep && !focus && reactKind.isEmpty() && now >= nextActionAt) {
            val pick = (Math.random() * 3).toInt()
            actionType = pick + 1
            actionUntil = now + when (actionType) { 1 -> 1800L; 2 -> 1300L; else -> 1000L }
            if (actionType == 3) spawnBubbles(3)
            nextActionAt = now + 8000L + (Math.random() * 7000).toLong()
        }
        if (!sleep && !focus && actionType == 0 && reactKind.isEmpty() && hearts.isEmpty() && now >= nextBubbleAt) {
            spawnBubbles(1)
            nextBubbleAt = now + 3200L + (Math.random() * 3200).toLong()
        }
        if (sleep && now >= nextBubbleAt) {
            nextBubbleAt = now + 2600L + (Math.random() * 1600).toLong()
        }
        if (actionType != 0 && now >= actionUntil) actionType = 0
        val it = bubbles.iterator()
        while (it.hasNext()) {
            val b = it.next()
            if (now - b[3].toLong() > 1000L) it.remove()
        }
        val hit = hearts.iterator()
        while (hit.hasNext()) {
            val hh = hit.next()
            if (now - hh[3].toLong() > 1000L) hit.remove()
        }
        if (reactKind.isNotEmpty() && now >= reactUntil) reactKind = ""
        invalidate()
    }

    fun spawnBubbles(n: Int) {
        val now = System.currentTimeMillis().toFloat()
        val w = width.toFloat()
        val hgt = height.toFloat()
        if (w <= 0f || hgt <= 0f) return
        val cx = w * 0.50f
        val cy = hgt * 0.20f
        for (i in 0 until n) {
            bubbles.add(floatArrayOf(
                cx + ((Math.random() - 0.5) * 44f * resources.displayMetrics.density).toFloat(),
                cy + ((Math.random() - 0.5) * 12f * resources.displayMetrics.density).toFloat(),
                dp((2.4f + Math.random() * 2.6).toFloat()),
                now - i * 70f
            ))
        }
        invalidate()
    }

    private fun sparkle(canvas: Canvas, sx: Float, sy: Float, rad: Float, alpha: Int, r: Int, g: Int, b: Int) {
        paint.style = android.graphics.Paint.Style.FILL
        paint.color = android.graphics.Color.argb(alpha, r, g, b)
        val path = android.graphics.Path()
        path.moveTo(sx, sy - rad)
        path.quadTo(sx + rad * 0.18f, sy - rad * 0.18f, sx + rad, sy)
        path.quadTo(sx + rad * 0.18f, sy + rad * 0.18f, sx, sy + rad)
        path.quadTo(sx - rad * 0.18f, sy + rad * 0.18f, sx - rad, sy)
        path.quadTo(sx - rad * 0.18f, sy - rad * 0.18f, sx, sy - rad)
        path.close()
        canvas.drawPath(path, paint)
        paint.style = android.graphics.Paint.Style.FILL
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        if (!screenOn) return
        val now = System.currentTimeMillis()
        val up = android.os.SystemClock.uptimeMillis()
        val w = width.toFloat()
        val hgt = height.toFloat()
        val doze = actionType == 1 && !focus && !sleep
        val side = Math.min(w - dp(2f), (hgt - dp(2f)) * 1024f / 744f)
        val cx = w / 2f
        val cy = hgt / 2f
        var bob = 0f
        if (!sleep) bob = Math.sin(up / 900.0).toFloat() * (if (focus) dp(1.0f) else dp(2.2f))
        var rot = 0f
        if (!focus && !sleep) rot = Math.sin(up / 1300.0).toFloat() * 1.6f
        if (doze) rot += Math.sin(up / 260.0).toFloat() * 2.6f
        var sx = 1f
        var sy = 1f
        if (sleep) { sx = 0.96f; sy = 0.96f; rot = 1.8f }
        else if (doze) { sx = 0.975f; sy = 0.975f }
        if (actionType == 2 && !focus && !sleep) {
            val p = ((now - (actionUntil - 1300L)) / 1300f).coerceIn(0f, 1f)
            val sc = Math.sin(p * Math.PI).toFloat()
            sx = 1f + sc * 0.07f
            sy = 1f / sx
        }
        val reactActive = reactKind.isNotEmpty() && reactUntil > now
        if (reactActive) {
            val rt = (reactUntil - now).toFloat()
            when (reactKind) {
                "pat" -> {
                    val p = (1f - rt / 1300f).coerceIn(0f, 1f)
                    sy *= 1f + 0.07f * Math.sin(p * Math.PI * 3f).toFloat()
                    sx *= 1f - 0.035f * Math.sin(p * Math.PI * 3f).toFloat()
                    rot += Math.sin(p * Math.PI * 4f).toFloat() * 2f
                }
                "angry" -> {
                    rot += Math.sin(up / 45.0).toFloat() * 6f
                    sx *= 1.045f; sy *= 1.045f
                    bob -= dp(1.5f)
                }
                "feed" -> {
                    val ch = Math.sin(up / 90.0).toFloat()
                    sy *= 1f + 0.055f * ch
                    sx *= 1f - 0.03f * Math.abs(ch)
                    rot += Math.sin(up / 150.0).toFloat() * 2f
                }
                "flop", "flopDrag" -> {
                    rot += Math.sin(up / 65.0).toFloat() * 8.5f
                    val f = Math.abs(Math.sin(up / 95.0)).toFloat()
                    sy *= 1f + 0.055f * f
                    sx *= 1f - 0.03f * f
                }
                "dizzy" -> {
                    val p = (rt / 2600f).coerceIn(0f, 1f)
                    rot += Math.sin(up / 140.0).toFloat() * 24f * p
                    sx *= 0.95f; sy *= 0.95f
                }
                "peek" -> {
                    sx *= 0.92f; sy *= 0.92f
                    rot += Math.sin(up / 420.0).toFloat() * 2f
                }
                "clingy" -> {
                    val p = (1f - rt / 2600f).coerceIn(0f, 1f)
                    val b = Math.abs(Math.sin(p * Math.PI * 4f)).toFloat()
                    sy *= 1f + 0.085f * b
                    sx *= 1f - 0.04f * b
                    bob -= dp(3.2f) * b
                    rot += Math.sin(p * Math.PI * 4f).toFloat() * 2.4f
                }
            }
        }
        if (draggingNow) {
            rot += Math.sin(up / 65.0).toFloat() * 8.5f
            val f = Math.abs(Math.sin(up / 95.0)).toFloat()
            sy *= 1f + 0.055f * f
            sx *= 1f - 0.03f * f
        }
        if (sleep) canvas.saveLayerAlpha(0f, 0f, w, hgt, 235) else canvas.save()
        canvas.translate(cx, cy + bob)
        canvas.rotate(rot)
        canvas.scale(sx, sy)
        val bmp = hd
        var drew = false
        if (bmp != null) {
            val half = side / 2f
            val dst = android.graphics.RectF(-half, -half, half, half)
            canvas.drawBitmap(bmp, null, dst, paint)
            drew = true
        }
        if (!drew) {
            val half = side * 0.34f
            paint.style = android.graphics.Paint.Style.FILL
            paint.color = android.graphics.Color.parseColor("#5578F0")
            canvas.drawOval(android.graphics.RectF(-half, -half * 0.75f, half, half * 0.75f), paint)
            paint.color = android.graphics.Color.WHITE
            canvas.drawOval(android.graphics.RectF(-half * 0.55f, -half * 0.32f, half * 0.1f, half * 0.42f), paint)
        }
        canvas.restore()
        // 爱心贴纸：一次最多一种特效，数量少，1 秒消失
        for (hh in hearts) {
            val age = (now - hh[3].toLong()) / 1000f
            if (age < 0f || age > 1f) continue
            val alpha = ((1f - age) * 235).toInt().coerceIn(0, 255)
            val hx = hh[0] + Math.sin((age * 4f + hh[1] / 14f).toDouble()).toFloat() * dp(1.8f)
            val hy = hh[1] - age * dp(12f)
            val rad = hh[2] * (1f - age * 0.12f)
            val tp = hh[4].toInt()
            paint.style = android.graphics.Paint.Style.FILL
            paint.color = when (tp) {
                1 -> android.graphics.Color.argb(alpha, 255, 205, 92)
                2 -> android.graphics.Color.argb(alpha, 255, 90, 100)
                else -> android.graphics.Color.argb(alpha, 255, 120, 155)
            }
            canvas.drawPath(heartPath(hx, hy, rad), paint)
        }
        // 睡觉：只出一次 Zzz，1 秒淡出（没有常驻闪光）
        if (sleep) {
            val el = (now - sleepSince) / 1000f
            if (el >= 0f && el < 1f) {
                val al = ((1f - el) * 235).toInt().coerceIn(0, 255)
                textPaint.color = android.graphics.Color.argb(al, 120, 136, 168)
                textPaint.textSize = dp(12f)
                canvas.drawText("Zzz", w * 0.80f, hgt * 0.30f - el * dp(10f), textPaint)
            }
        }
        // 打瞌睡：只出一个小 z，1 秒淡出
        if (doze) {
            val el = (now - (actionUntil - 1800L)) / 1000f
            if (el >= 0f && el < 1f) {
                val al = ((1f - el) * 220).toInt().coerceIn(0, 255)
                textPaint.color = android.graphics.Color.argb(al, 130, 146, 178)
                textPaint.textSize = dp(11f)
                canvas.drawText("z", w * 0.82f, hgt * 0.30f - el * dp(9f), textPaint)
            }
        }
        // 伸懒腰：两侧弧线，1 秒淡出
        if (actionType == 2 && !focus && !sleep) {
            val el = (now - (actionUntil - 1300L)) / 1000f
            if (el >= 0f && el < 1f) {
                val al = ((1f - el) * 170).toInt().coerceIn(0, 255)
                paint.style = android.graphics.Paint.Style.STROKE
                paint.strokeWidth = dp(1.6f)
                paint.strokeCap = android.graphics.Paint.Cap.ROUND
                paint.color = android.graphics.Color.argb(al, 120, 180, 235)
                val rr = side * 0.43f
                canvas.drawArc(android.graphics.RectF(cx - rr, cy - rr, cx + rr, cy + rr), 150f, 45f, false, paint)
                canvas.drawArc(android.graphics.RectF(cx - rr, cy - rr, cx + rr, cy + rr), -15f, 45f, false, paint)
                paint.style = android.graphics.Paint.Style.FILL
            }
        }
        // 泡泡：3 个以内，1 秒消失
        for (b in bubbles) {
            val age = (now - b[3].toLong()) / 1000f
            if (age < 0f || age > 1f) continue
            val alpha = ((1f - age) * 200).toInt().coerceIn(0, 255)
            val bx = b[0] + Math.sin(((age * 5f + b[1]) / 12f).toDouble()).toFloat() * dp(1.8f)
            val by = b[1] - age * dp(10f)
            paint.style = android.graphics.Paint.Style.STROKE
            paint.strokeWidth = dp(1.4f)
            paint.color = android.graphics.Color.argb(alpha, 115, 180, 235)
            canvas.drawCircle(bx, by, b[2], paint)
            paint.style = android.graphics.Paint.Style.FILL
            paint.color = android.graphics.Color.argb((alpha * 0.85f).toInt(), 235, 248, 255)
            canvas.drawCircle(bx - b[2] * 0.34f, by - b[2] * 0.34f, b[2] * 0.28f, paint)
        }
        if (dot) {
            paint.style = android.graphics.Paint.Style.FILL
            paint.color = android.graphics.Color.parseColor("#FF4D4F")
            canvas.drawCircle(w - dp(9f), dp(9f), dp(3.8f), paint)
        }
    }

    override fun onTouchEvent(e: android.view.MotionEvent): Boolean {
        when (e.actionMasked) {
            android.view.MotionEvent.ACTION_DOWN -> {
                downX = e.rawX; downY = e.rawY; lastX = downX; lastY = downY
                downTime = System.currentTimeMillis()
                dragDist = 0f
                dragging = false; draggingNow = false; longFired = false
                val r = Runnable {
                    if (!dragging && !longFired) {
                        longFired = true
                        performHapticFeedback(android.view.HapticFeedbackConstants.LONG_PRESS)
                        ctl.onLongPress()
                    }
                }
                longRunnable = r
                hnd.postDelayed(r, 520L)
                return true
            }
            android.view.MotionEvent.ACTION_MOVE -> {
                val dx = e.rawX - lastX
                val dy = e.rawY - lastY
                if (!dragging && Math.hypot((e.rawX - downX).toDouble(), (e.rawY - downY).toDouble()) > dp(6f)) {
                    dragging = true
                    draggingNow = true
                    tapRunnable?.let { hnd.removeCallbacks(it) }
                    tapRunnable = null
                    ctl.onDragStart()
                    longRunnable?.let { hnd.removeCallbacks(it) }
                }
                if (dragging) {
                    dragDist += Math.hypot(dx.toDouble(), dy.toDouble()).toFloat()
                    ctl.moveBy(dx, dy)
                }
                lastX = e.rawX; lastY = e.rawY
                return true
            }
            android.view.MotionEvent.ACTION_UP, android.view.MotionEvent.ACTION_CANCEL -> {
                longRunnable?.let { hnd.removeCallbacks(it) }
                if (dragging) {
                    draggingNow = false
                    ctl.onDragEnd(dragDist, System.currentTimeMillis() - downTime)
                    hnd.postDelayed({ ctl.savePos() }, 260L)
                } else if (!longFired) {
                    val nowUp = System.currentTimeMillis()
                    if (nowUp - lastTapAt <= 330L) {
                        tapRunnable?.let { hnd.removeCallbacks(it) }
                        tapRunnable = null
                        lastTapAt = 0L
                        ctl.onDoubleTap()
                    } else {
                        lastTapAt = nowUp
                        val r = Runnable {
                            tapRunnable = null
                            lastTapAt = 0L
                            ctl.onQuickTap()
                        }
                        tapRunnable = r
                        hnd.postDelayed(r, 280L)
                    }
                }
                dragging = false
                draggingNow = false
                return true
            }
        }
        return super.onTouchEvent(e)
    }
}
