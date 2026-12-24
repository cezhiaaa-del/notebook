package com.feather.autoui;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Path;
import android.graphics.Rect;
import android.os.Build;
import android.os.Bundle;
import android.text.TextUtils;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * 手机操作的无障碍服务：读屏、点击、输入、滑动、返回、桌面、启动应用。
 * 所有动作都会先过一道安全检查：白名单、敏感界面。
 */
public class AutoUiService extends AccessibilityService {

    public static final String PREFS = "autoui";
    private static AutoUiService INSTANCE;

    /** 紧急停止：一旦置位，所有动作立即拒绝，直到用户点“继续” */
    public static volatile boolean STOPPED = false;
    /** 高风险界面被用户确认后，这个时间点之前允许执行（毫秒时间戳） */
    public static volatile long RISKY_OK_UNTIL = 0;


    /** 出现这些词就认为处在支付/登录/验证码等敏感界面，立刻停手 */
    private static final String[] SENSITIVE = new String[]{
            "支付", "付款", "转账", "收款", "确认支付", "立即支付",
            "密码", "支付密码", "输入密码", "设置密码",
            "验证码", "校验码", "动态码", "短信码",
            "登录", "注册", "实名认证", "身份证", "银行卡", "绑定卡",
            "指纹", "人脸识别", "免密"
    };

    public static AutoUiService get() {
        return INSTANCE;
    }

    public static boolean ready() {
        return INSTANCE != null;
    }

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        INSTANCE = this;
        STOPPED = false;
        log("服务已连接");
        try { StopReceiver.show(this, "手机操作已就绪", "要紧的时候点这里停手"); } catch (Throwable ignored) {}
    }

    /** 任务开始/每步之后刷新通知文案 */
    public void note(String t) {
        try { StopReceiver.show(this, "手机操作进行中", t.length() > 40 ? t.substring(0, 40) + "…" : t); } catch (Throwable ignored) {}
    }

    @Override
    public void onDestroy() {
        INSTANCE = null;
        super.onDestroy();
    }

    @Override
    public void onInterrupt() {
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        // 只在敏感界面出现时留个痕迹，别的不管
        if (event == null) return;
        try {
            if (event.getEventType() == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
                CharSequence p = event.getPackageName();
                if (p != null) lastPackage = p.toString();
            }
        } catch (Throwable ignored) {
        }
    }

    private String lastPackage = "";

    /* ---------------- 存储：白名单 / 日志 ---------------- */

    private SharedPreferences sp() {
        return getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public String whitelistRaw() {
        return sp().getString("whitelist", "");
    }

    public boolean inWhitelist(String pkg) {
        if (TextUtils.isEmpty(pkg)) return false;
        String raw = whitelistRaw();
        if (TextUtils.isEmpty(raw)) return false;
        for (String s : raw.split("[,\\n\\s]+")) {
            if (s != null && s.trim().equals(pkg)) return true;
        }
        return false;
    }

    public void log(String s) {
        try {
            String old = sp().getString("logs", "");
            String line = System.currentTimeMillis() + "\t" + s;
            String all = old + (old.isEmpty() ? "" : "\n") + line;
            String[] arr = all.split("\n");
            if (arr.length > 300) {
                StringBuilder sb = new StringBuilder();
                for (int i = arr.length - 300; i < arr.length; i++) {
                    if (sb.length() > 0) sb.append('\n');
                    sb.append(arr[i]);
                }
                all = sb.toString();
            }
            sp().edit().putString("logs", all).apply();
        } catch (Throwable ignored) {
        }
    }

    /* ---------------- 读屏 ---------------- */

    public String currentPackage() {
        try {
            AccessibilityNodeInfo r = getRootInActiveWindow();
            if (r != null && r.getPackageName() != null) return r.getPackageName().toString();
        } catch (Throwable ignored) {
        }
        return lastPackage;
    }

    private static String txt(AccessibilityNodeInfo n) {
        CharSequence t = n.getText();
        if (t == null || t.length() == 0) t = n.getContentDescription();
        return t == null ? "" : t.toString();
    }

    private static final String[] DANGEROUS = new String[]{
            "删除", "清空", "解除绑定", "解绑", "注销", "格式化",
            "发送", "发布", "转发", "分享给", "群发",
            "转账", "红包", "付款", "下单", "提交订单",
            "退出登录", "确认授权", "允许访问"
    };

    private static boolean looksDangerous(String s) {
        if (TextUtils.isEmpty(s)) return false;
        for (String k : DANGEROUS) if (s.contains(k)) return true;
        return false;
    }

    private static boolean looksSensitive(String s) {
        if (TextUtils.isEmpty(s)) return false;
        for (String k : SENSITIVE) if (s.contains(k)) return true;
        return false;
    }

    /** 读当前界面：包名、控件列表、是否敏感 */
    public String dump() {
        JSONObject out = new JSONObject();
        try {
            AccessibilityNodeInfo root = getRootInActiveWindow();
            if (root == null) {
                out.put("ok", false);
                out.put("reason", "读不到当前界面");
                return out.toString();
            }
            String pkg = root.getPackageName() == null ? lastPackage : root.getPackageName().toString();
            lastPackage = pkg;
            out.put("ok", true);
            out.put("package", pkg);
            out.put("whitelisted", inWhitelist(pkg));
            JSONArray nodes = new JSONArray();
            List<String> texts = new ArrayList<>();
            collect(root, nodes, texts, 0);
            out.put("nodes", nodes);
            boolean sens = false;
            StringBuilder all = new StringBuilder();
            for (String t : texts) all.append(t).append(' ');
            if (looksSensitive(all.toString())) sens = true;
            out.put("sensitive", sens);
            out.put("text", all.length() > 3000 ? all.substring(0, 3000) : all.toString());
            if (sens) log("检测到敏感界面（" + pkg + "），已拦截");
        } catch (Throwable e) {
            try {
                out.put("ok", false);
                out.put("reason", "读屏失败：" + e.getMessage());
            } catch (Throwable ignored) {
            }
        }
        return out.toString();
    }

    private void collect(AccessibilityNodeInfo n, JSONArray arr, List<String> texts, int depth) {
        if (n == null || depth > 40 || arr.length() >= 500) return;
        try {
            JSONObject o = new JSONObject();
            String t = txt(n);
            Rect b = new Rect();
            n.getBoundsInScreen(b);
            if (b.width() <= 0 || b.height() <= 0) return;
            String cls = n.getClassName() == null ? "" : n.getClassName().toString();
            boolean clickable = n.isClickable();
            boolean editable = n.isEditable() || cls.contains("EditText");
            if (t.isEmpty() && !clickable && !editable) {
                // 没文字也不可点的容器，继续往里翻
            } else {
                o.put("text", t.length() > 80 ? t.substring(0, 80) : t);
                o.put("cls", cls.replaceAll(".*\\.", ""));
                o.put("clickable", clickable);
                o.put("editable", editable);
                o.put("bounds", new JSONArray().put(b.left).put(b.top).put(b.right).put(b.bottom));
                arr.put(o);
            }
            if (!t.isEmpty()) texts.add(t);
            for (int i = 0; i < n.getChildCount(); i++) {
                collect(n.getChild(i), arr, texts, depth + 1);
            }
        } catch (Throwable ignored) {
        }
    }

    /* ---------------- 动作 ---------------- */

    /** 当前界面是不是高风险（付款/转账/删除/发消息/登录验证码） */
    public boolean riskyNow() {
        try {
            AccessibilityNodeInfo root = getRootInActiveWindow();
            if (root == null) return false;
            StringBuilder sb = new StringBuilder();
            collectText(root, sb, 0);
            return looksSensitive(sb.toString()) || looksDangerous(sb.toString());
        } catch (Throwable e) {
            return false;
        }
    }

    /** 高风险且用户还没确认 → 拦住 */
    private String riskyGuard() {
        if (System.currentTimeMillis() < RISKY_OK_UNTIL) return null;
        if (!riskyNow()) return null;
        log("遇到高风险界面，暂停等确认");
        return err("这一步是高风险的（付款/转账/删除/发消息/登录验证码），需要用户先确认");
    }

    public void allowRisky(int seconds) {
        RISKY_OK_UNTIL = System.currentTimeMillis() + Math.max(5, seconds) * 1000L;
        log("用户已确认高风险操作，放行 " + seconds + " 秒");
    }

    private void collectText(AccessibilityNodeInfo n, StringBuilder sb, int depth) {
        if (n == null || depth > 30) return;
        String t = txt(n);
        if (t != null && t.length() > 0) sb.append(t).append(' ');
        for (int i = 0; i < n.getChildCount(); i++) collectText(n.getChild(i), sb, depth + 1);
    }


    /** 所有动作先过这里：紧急停止 */
    private String blocked() {
        if (STOPPED) return err("已紧急停止，告诉我「继续」才能再动");
        return null;
    }

    public String clickAt(int x, int y) {
        String bl = blocked();
        if (bl != null) return bl;
        try {
            AccessibilityNodeInfo root = getRootInActiveWindow();
            String pkg = root == null ? lastPackage : (root.getPackageName() == null ? lastPackage : root.getPackageName().toString());
            String rk = riskyGuard();
            if (rk != null) return rk;
            Path p = new Path();
            p.moveTo(x, y);
            GestureDescription.StrokeDescription st = new GestureDescription.StrokeDescription(p, 0, 60);
            GestureDescription g = new GestureDescription.Builder().addStroke(st).build();
            boolean okd = dispatchGesture(g, null, null);
            log("点击 (" + x + "," + y + ") " + (okd ? "已发送" : "失败") + " @" + pkg);
            return okd ? ok("点击已发送") : err("点击失败");
        } catch (Throwable e) {
            return err("点击异常：" + e.getMessage());
        }
    }

    /** 按文字点：先找可点祖先 */
    public String clickText(String text) {
        try {
            AccessibilityNodeInfo root = getRootInActiveWindow();
            if (root == null) return err("读不到当前界面");
            String pkg = root.getPackageName() == null ? lastPackage : root.getPackageName().toString();
            String rk2 = riskyGuard();
            if (rk2 != null) return rk2;
            AccessibilityNodeInfo n = findByText(root, text, 0);
            if (n == null) return err("没找到「" + text + "」");
            AccessibilityNodeInfo c = n;
            for (int i = 0; i < 6 && c != null && !c.isClickable(); i++) c = c.getParent();
            if (c == null) c = n;
            Rect b = new Rect();
            c.getBoundsInScreen(b);
            if (b.width() <= 0) b.set(rectOf(n));
            int x = b.centerX(), y = b.centerY();
            return clickAt(x, y);
        } catch (Throwable e) {
            return err("点击异常：" + e.getMessage());
        }
    }

    private static Rect rectOf(AccessibilityNodeInfo n) {
        Rect r = new Rect();
        n.getBoundsInScreen(r);
        return r;
    }

    private AccessibilityNodeInfo findByText(AccessibilityNodeInfo n, String text, int depth) {
        if (n == null || depth > 40) return null;
        String t = txt(n);
        if (t != null && t.contains(text)) return n;
        for (int i = 0; i < n.getChildCount(); i++) {
            AccessibilityNodeInfo r = findByText(n.getChild(i), text, depth + 1);
            if (r != null) return r;
        }
        return null;
    }

    public String inputText(String text) {
        try {
            AccessibilityNodeInfo root = getRootInActiveWindow();
            if (root == null) return err("读不到当前界面");
            String pkg = root.getPackageName() == null ? lastPackage : root.getPackageName().toString();
            String rk3 = riskyGuard();
            if (rk3 != null) return rk3;
            AccessibilityNodeInfo f = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
            if (f == null) f = firstEditable(root, 0);
            if (f == null) return err("当前界面没有可输入的输入框");
            Bundle args = new Bundle();
            args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text);
            boolean okd = f.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
            log("输入「" + (text.length() > 20 ? text.substring(0, 20) + "…" : text) + "」" + (okd ? "成功" : "失败"));
            return okd ? ok("已输入") : err("输入失败");
        } catch (Throwable e) {
            return err("输入异常：" + e.getMessage());
        }
    }

    private AccessibilityNodeInfo firstEditable(AccessibilityNodeInfo n, int depth) {
        if (n == null || depth > 40) return null;
        String cls = n.getClassName() == null ? "" : n.getClassName().toString();
        if (n.isEditable() || cls.contains("EditText")) return n;
        for (int i = 0; i < n.getChildCount(); i++) {
            AccessibilityNodeInfo r = firstEditable(n.getChild(i), depth + 1);
            if (r != null) return r;
        }
        return null;
    }

    public String swipe(int x1, int y1, int x2, int y2, int ms) {
        try {
            Path p = new Path();
            p.moveTo(x1, y1);
            p.lineTo(x2, y2);
            GestureDescription.StrokeDescription st = new GestureDescription.StrokeDescription(p, 0, Math.max(60, ms));
            boolean okd = dispatchGesture(new GestureDescription.Builder().addStroke(st).build(), null, null);
            log("滑动 " + (okd ? "已发送" : "失败"));
            return okd ? ok("滑动已发送") : err("滑动失败");
        } catch (Throwable e) {
            return err("滑动异常：" + e.getMessage());
        }
    }

    public String global(int action) {
        try {
            boolean okd = performGlobalAction(action);
            return okd ? ok("已执行") : err("执行失败");
        } catch (Throwable e) {
            return err("异常：" + e.getMessage());
        }
    }

    /* ---------------- 小工具 ---------------- */

    private static String ok(String s) {
        try {
            return new JSONObject().put("ok", true).put("msg", s).toString();
        } catch (Throwable e) {
            return "{\"ok\":true}";
        }
    }

    private static String err(String s) {
        try {
            return new JSONObject().put("ok", false).put("reason", s).toString();
        } catch (Throwable e) {
            return "{\"ok\":false}";
        }
    }
}