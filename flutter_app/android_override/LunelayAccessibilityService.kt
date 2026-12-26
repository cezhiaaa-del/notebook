package com.feather.notebook
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import android.widget.RemoteViews
import java.io.File
import org.json.JSONObject

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Path
import android.os.Bundle
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * 手机操作用的无障碍服务：读屏 / 点击 / 输入。
 * 只在系统设置里手动开启后生效，默认关闭。
 */
class LunelayAccessibilityService : AccessibilityService() {

    companion object {
        @Volatile var instance: LunelayAccessibilityService? = null
    }

    private val pool: ExecutorService = Executors.newSingleThreadExecutor()

    override fun onServiceConnected() {
        instance = this
    }

    override fun onDestroy() {
        instance = null
        super.onDestroy()
    }

    override fun onInterrupt() {}

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {}

    // ── 读屏 ─────────────────────────────────────────────
    fun dumpNow(): Map<String, Any?> {
        val root = rootInActiveWindow
            ?: return mapOf("ok" to false, "reason" to "读不到当前窗口")
        val nodes = ArrayList<Map<String, Any?>>()
        collect(root, nodes, 0)
        val pkg = root.packageName?.toString() ?: ""
        val sensitive = isSensitive(pkg, nodes)
        return mapOf(
            "ok" to true,
            "package" to pkg,
            "sensitive" to sensitive,
            "nodes" to nodes
        )
    }

    private fun collect(n: AccessibilityNodeInfo?, out: MutableList<Map<String, Any?>>, depth: Int) {
        if (n == null || out.size >= 200 || depth > 24) return
        val b = android.graphics.Rect()
        n.getBoundsInScreen(b)
        val text = n.text?.toString() ?: n.contentDescription?.toString() ?: ""
        if (n.isClickable || n.isEditable || text.isNotEmpty()) {
            out.add(
                mapOf(
                    "cls" to (n.className?.toString()?.substringAfterLast('.') ?: ""),
                    "text" to text,
                    "clickable" to n.isClickable,
                    "editable" to n.isEditable,
                    "bounds" to listOf(b.left, b.top, b.right, b.bottom)
                )
            )
        }
        for (i in 0 until n.childCount) {
            collect(n.getChild(i), out, depth + 1)
            if (out.size >= 200) return
        }
    }

    /** 付款 / 转账 / 删除 / 验证码 之类的界面先停下来问 */
    private fun isSensitive(pkg: String, nodes: List<Map<String, Any?>>): Boolean {
        val all = nodes.joinToString(" ") { (it["text"] ?: "").toString() }
        val keys = listOf("付款", "转账", "删除", "验证码", "输入密码", "支付", "确认下单")
        return keys.any { all.contains(it) }
    }

    // ── 点击 ─────────────────────────────────────────────
    fun clickAt(x: Int, y: Int): Boolean {
        return try {
            val path = Path()
            path.moveTo(x.toFloat(), y.toFloat())
            val g = GestureDescription.Builder()
                .addStroke(GestureDescription.StrokeDescription(path, 0, 60))
                .build()
            dispatchGesture(g, null, null)
        } catch (e: Exception) {
            false
        }
    }

    fun clickByText(text: String): Boolean {
        val root = rootInActiveWindow ?: return false
        val list = root.findAccessibilityNodeInfosByText(text) ?: return false
        for (n in list) {
            var cur: AccessibilityNodeInfo? = n
            var guard = 0
            while (cur != null && guard < 6) {
                if (cur.isClickable) {
                    return cur.performAction(AccessibilityNodeInfo.ACTION_CLICK)
                }
                cur = cur.parent
                guard++
            }
        }
        return false
    }

    // ── 输入 ─────────────────────────────────────────────
    fun inputText(text: String): Boolean {
        val root = rootInActiveWindow ?: return false
        val target = findEditable(root) ?: return false
        val args = Bundle()
        args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
        return target.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
    }

    private fun findEditable(n: AccessibilityNodeInfo?): AccessibilityNodeInfo? {
        if (n == null) return null
        if (n.isEditable) return n
        for (i in 0 until n.childCount) {
            val r = findEditable(n.getChild(i))
            if (r != null) return r
        }
        return null
    }
}


class LunelayWidgetProvider : AppWidgetProvider() {
    companion object {
        private const val TAG = "LunelayWidget"

        fun buildViews(context: Context): RemoteViews {
            val rv = RemoteViews(context.packageName, R.layout.widget_lunelay)
            var name = "Lunelay"
            var text = "点一下，回到对话"
            var status = "在线"
            var kind = "online"
            var statusTime = 0L
            var focusEndAt = 0L
            try {
                val f = File(context.filesDir, "chat/widget.json")
                if (f.exists()) {
                    val j = JSONObject(f.readText())
                    name = j.optString("name", name)
                    text = j.optString("text", text)
                    status = j.optString("status", status)
                    kind = j.optString("kind", kind)
                    statusTime = j.optLong("statusTime", 0L)
                    focusEndAt = j.optLong("focusEndAt", 0L)
                }
            } catch (e: Exception) {
                Log.w(TAG, "read " + e)
            }
            var showStatus = status
            if (focusEndAt > 0L) {
                val left = focusEndAt - System.currentTimeMillis()
                if (left > 0L) {
                    val sec = ((left + 999L) / 1000L).toInt()
                    showStatus = String.format("一起专注中 · %02d:%02d", sec / 60, sec % 60)
                    kind = "busy"
                } else {
                    showStatus = "在线"
                    kind = "online"
                }
            }
            if (kind == "offline") {
                val cal = java.util.Calendar.getInstance()
                if (statusTime > 0L) cal.timeInMillis = statusTime
                val hh = String.format("%02d:%02d", cal.get(java.util.Calendar.HOUR_OF_DAY), cal.get(java.util.Calendar.MINUTE))
                showStatus = hh + " " + status + "过"
            }
            rv.setTextViewText(R.id.widget_name, name)
            rv.setTextViewText(R.id.widget_status, showStatus)
            rv.setTextViewText(R.id.widget_text, text)
            rv.setTextViewText(R.id.widget_dot, "●")
            val dotColor = when (kind) {
                "online" -> "#4CD964"
                "busy" -> "#FFC53D"
                else -> "#9A9A9A"
            }
            try {
                rv.setTextColor(R.id.widget_dot, android.graphics.Color.parseColor(dotColor))
            } catch (e: Exception) {
            }
            try {
                val af = File(context.filesDir, "chat/widget_avatar.png")
                if (af.exists()) {
                    val bm0 = android.graphics.BitmapFactory.decodeFile(af.absolutePath)
                    if (bm0 != null) {
                        val bm = bm0.copy(android.graphics.Bitmap.Config.ARGB_8888, true)
                        val bw = bm.width
                        val bh = bm.height
                        val pix = IntArray(bw * bh)
                        bm.getPixels(pix, 0, bw, 0, 0, bw, bh)
                        var minX = bw
                        var minY = bh
                        var maxX = -1
                        var maxY = -1
                        for (y in 0 until bh) {
                            val off = y * bw
                            for (x in 0 until bw) {
                                val c = pix[off + x]
                                val r = (c shr 16) and 255
                                val g = (c shr 8) and 255
                                val b = c and 255
                                if (r < 232 || g < 232 || b < 232) {
                                    if (x < minX) minX = x
                                    if (x > maxX) maxX = x
                                    if (y < minY) minY = y
                                    if (y > maxY) maxY = y
                                }
                            }
                        }
                        val size = 128
                        val out = android.graphics.Bitmap.createBitmap(size, size, android.graphics.Bitmap.Config.ARGB_8888)
                        val cv = android.graphics.Canvas(out)
                        val pt = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG)
                        val sh = android.graphics.BitmapShader(bm, android.graphics.Shader.TileMode.CLAMP, android.graphics.Shader.TileMode.CLAMP)
                        val mx = android.graphics.Matrix()
                        if (maxX >= minX) {
                            val cx = (minX + maxX) / 2f
                            val cy = (minY + maxY) / 2f
                            val sside = Math.max(maxX - minX + 1, maxY - minY + 1).toFloat()
                            val sc = size / (sside * 1.05f)
                            mx.setScale(sc, sc)
                            mx.postTranslate(size / 2f - cx * sc, size / 2f - cy * sc)
                        } else {
                            val side = Math.min(bw, bh)
                            val sc = size.toFloat() / side
                            mx.setScale(sc, sc)
                            mx.postTranslate(-(bw - side) * sc / 2f, -(bh - side) * sc / 2f)
                        }
                        sh.setLocalMatrix(mx)
                        pt.shader = sh
                        cv.drawCircle(size / 2f, size / 2f, size / 2f, pt)
                        rv.setImageViewBitmap(R.id.widget_avatar, out)
                    }
                }
            } catch (e: Exception) {
                Log.w(TAG, "avatar " + e)
            }
            try {
                val it = Intent(context, MainActivity::class.java)
                it.flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
                val flags = if (Build.VERSION.SDK_INT >= 23)
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                else PendingIntent.FLAG_UPDATE_CURRENT
                val pi = PendingIntent.getActivity(context, 0, it, flags)
                rv.setOnClickPendingIntent(R.id.widget_root, pi)
            } catch (e: Exception) {
                Log.w(TAG, "click " + e)
            }
            return rv
        }

        fun refreshAll(context: Context) {
            try {
                val mgr = AppWidgetManager.getInstance(context)
                val ids = mgr.getAppWidgetIds(ComponentName(context, LunelayWidgetProvider::class.java))
                if (ids != null && ids.isNotEmpty()) {
                    mgr.updateAppWidget(ids, buildViews(context))
                }
            } catch (e: Exception) {
                Log.w(TAG, "refresh " + e)
            }
        }
    }

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        try {
            appWidgetManager.updateAppWidget(appWidgetIds, buildViews(context))
        } catch (e: Exception) {
            Log.w(TAG, "onUpdate " + e)
        }
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        try {
            refreshAll(context)
        } catch (e: Exception) {
        }
    }
}
