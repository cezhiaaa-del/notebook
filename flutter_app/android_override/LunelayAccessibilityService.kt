package com.feather.notebook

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
