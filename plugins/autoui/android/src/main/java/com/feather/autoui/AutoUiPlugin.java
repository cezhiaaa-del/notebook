package com.feather.autoui;

import android.content.Context;
import android.content.Intent;
import android.provider.Settings;
import android.text.TextUtils;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

@CapacitorPlugin(name = "AutoUi")
public class AutoUiPlugin extends Plugin {

    private AutoUiService svc() {
        return AutoUiService.get();
    }

    private static JSObject from(String json) {
        try {
            JSONObject o = new JSONObject(json);
            JSObject r = new JSObject();
            java.util.Iterator<String> it = o.keys();
            while (it.hasNext()) {
                String k = it.next();
                r.put(k, o.get(k));
            }
            return r;
        } catch (Throwable e) {
            JSObject r = new JSObject();
            r.put("ok", false);
            r.put("reason", "解析失败：" + e.getMessage());
            return r;
        }
    }

    private static JSObject fail(String why) {
        JSObject o = new JSObject();
        o.put("ok", false);
        o.put("reason", why);
        return o;
    }

    @PluginMethod
    public void isEnabled(PluginCall call) {
        JSObject o = new JSObject();
        String flat = "";
        try {
            flat = Settings.Secure.getString(getContext().getContentResolver(), Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);
        } catch (Throwable ignored) {
        }
        boolean inList = flat != null && flat.contains(getContext().getPackageName() + "/" + AutoUiService.class.getName())
                || (flat != null && flat.contains(getContext().getPackageName() + "/.autoui.AutoUiService"));
        o.put("enabled", inList && AutoUiService.ready());
        o.put("listed", inList);
        o.put("ready", AutoUiService.ready());
        call.resolve(o);
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        try {
            Intent i = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve(new JSObject().put("ok", true));
        } catch (Throwable e) {
            call.resolve(fail("打不开无障碍设置：" + e.getMessage()));
        }
    }

    @PluginMethod
    public void dump(PluginCall call) {
        AutoUiService s = svc();
        if (s == null) { call.resolve(fail("无障碍服务还没开启")); return; }
        call.resolve(from(s.dump()));
    }

    @PluginMethod
    public void click(PluginCall call) {
        AutoUiService s = svc();
        if (s == null) { call.resolve(fail("无障碍服务还没开启")); return; }
        Integer x = call.getInt("x"), y = call.getInt("y");
        if (x == null || y == null) { call.resolve(fail("缺少坐标")); return; }
        call.resolve(from(s.clickAt(x, y)));
    }

    @PluginMethod
    public void clickText(PluginCall call) {
        AutoUiService s = svc();
        if (s == null) { call.resolve(fail("无障碍服务还没开启")); return; }
        String t = call.getString("text");
        if (TextUtils.isEmpty(t)) { call.resolve(fail("缺少文字")); return; }
        call.resolve(from(s.clickText(t)));
    }

    @PluginMethod
    public void input(PluginCall call) {
        AutoUiService s = svc();
        if (s == null) { call.resolve(fail("无障碍服务还没开启")); return; }
        String t = call.getString("text");
        if (t == null) { call.resolve(fail("缺少文字")); return; }
        call.resolve(from(s.inputText(t)));
    }

    @PluginMethod
    public void swipe(PluginCall call) {
        AutoUiService s = svc();
        if (s == null) { call.resolve(fail("无障碍服务还没开启")); return; }
        Integer x1 = call.getInt("x1"), y1 = call.getInt("y1"), x2 = call.getInt("x2"), y2 = call.getInt("y2");
        Integer ms = call.getInt("ms");
        if (x1 == null || y1 == null || x2 == null || y2 == null) { call.resolve(fail("缺少坐标")); return; }
        call.resolve(from(s.swipe(x1, y1, x2, y2, ms == null ? 260 : ms)));
    }

    @PluginMethod
    public void back(PluginCall call) {
        AutoUiService s = svc();
        if (s == null) { call.resolve(fail("无障碍服务还没开启")); return; }
        call.resolve(from(s.global(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_BACK)));
    }

    @PluginMethod
    public void home(PluginCall call) {
        AutoUiService s = svc();
        if (s == null) { call.resolve(fail("无障碍服务还没开启")); return; }
        call.resolve(from(s.global(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_HOME)));
    }

    @PluginMethod
    public void launch(PluginCall call) {
        String pkg = call.getString("package");
        if (TextUtils.isEmpty(pkg)) { call.resolve(fail("缺少包名")); return; }
        Context c = getContext();
        Intent i = c.getPackageManager().getLaunchIntentForPackage(pkg);
        if (i == null) { call.resolve(fail("没有找到这个应用：" + pkg)); return; }
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            c.startActivity(i);
            AutoUiService s = svc();
            if (s != null) s.log("启动应用 " + pkg);
            call.resolve(new JSObject().put("ok", true));
        } catch (Throwable e) {
            call.resolve(fail("启动失败：" + e.getMessage()));
        }
    }

    @PluginMethod
    public void setWhitelist(PluginCall call) {
        String raw = call.getString("list");
        AutoUiService s = svc();
        if (s == null) {
            getContext().getSharedPreferences(AutoUiService.PREFS, Context.MODE_PRIVATE)
                    .edit().putString("whitelist", raw == null ? "" : raw).apply();
            call.resolve(new JSObject().put("ok", true));
            return;
        }
        getContext().getSharedPreferences(AutoUiService.PREFS, Context.MODE_PRIVATE)
                .edit().putString("whitelist", raw == null ? "" : raw).apply();
        s.log("白名单已更新");
        call.resolve(new JSObject().put("ok", true));
    }

    @PluginMethod
    public void getWhitelist(PluginCall call) {
        String raw = getContext().getSharedPreferences(AutoUiService.PREFS, Context.MODE_PRIVATE).getString("whitelist", "");
        JSObject o = new JSObject();
        o.put("list", raw);
        call.resolve(o);
    }

    @PluginMethod
    public void getLogs(PluginCall call) {
        String raw = getContext().getSharedPreferences(AutoUiService.PREFS, Context.MODE_PRIVATE).getString("logs", "");
        JSObject o = new JSObject();
        o.put("list", raw);
        call.resolve(o);
    }

    @PluginMethod
    public void clearLogs(PluginCall call) {
        getContext().getSharedPreferences(AutoUiService.PREFS, Context.MODE_PRIVATE).edit().remove("logs").apply();
        call.resolve(new JSObject().put("ok", true));
    }

    @PluginMethod
    public void allowRisky(PluginCall call) {
        AutoUiService s = svc();
        if (s == null) { call.resolve(fail("无障碍服务还没开启")); return; }
        Integer sec = call.getInt("seconds");
        s.allowRisky(sec == null ? 60 : sec);
        call.resolve(new JSObject().put("ok", true));
    }

    @PluginMethod
    public void isStopped(PluginCall call) {
        call.resolve(new JSObject().put("stopped", AutoUiService.STOPPED));
    }

    @PluginMethod
    public void resume(PluginCall call) {
        AutoUiService.STOPPED = false;
        AutoUiService s = svc();
        if (s != null) s.log("用户点了继续");
        call.resolve(new JSObject().put("ok", true));
    }

    @PluginMethod
    public void riskyNow(PluginCall call) {
        AutoUiService s = svc();
        if (s == null) { call.resolve(fail("无障碍服务还没开启")); return; }
        call.resolve(new JSObject().put("risky", s.riskyNow()));
    }

    @PluginMethod
    public void note(PluginCall call) {
        AutoUiService s = svc();
        String t = call.getString("text");
        if (s != null) s.note(t == null ? "" : t);
        call.resolve(new JSObject().put("ok", true));
    }

    @PluginMethod
    public void stop(PluginCall call) {
        AutoUiService.STOPPED = true;
        AutoUiService s = svc();
        if (s != null) s.log("用户点了紧急停止");
        call.resolve(new JSObject().put("ok", true));
    }
}