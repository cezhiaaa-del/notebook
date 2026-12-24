package com.feather.ncm;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;

@CapacitorPlugin(name = "NcmIo")
public class NcmIoPlugin extends Plugin {

    private static final String UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
    private static final String DEF_COOKIE = "os=ios; appver=8.10.90; osver=17.0; deviceId=ncm-io";

    @PluginMethod
    public void ping(PluginCall call) {
        JSObject r = new JSObject();
        r.put("ok", true);
        call.resolve(r);
    }

    private String fetch(String u, boolean follow, String cookie) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(u).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(25000);
        c.setInstanceFollowRedirects(follow);
        c.setRequestProperty("User-Agent", UA);
        c.setRequestProperty("Referer", "https://music.163.com/");
        c.setRequestProperty("Accept", "*/*");
        c.setRequestProperty("Cookie", (cookie == null || cookie.length() == 0) ? DEF_COOKIE : cookie);
        int code = c.getResponseCode();
        if (code >= 300 && code < 400) {
            String loc = c.getHeaderField("Location");
            c.disconnect();
            return "LOC:" + (loc == null ? "" : loc);
        }
        InputStream in;
        try {
            in = c.getInputStream();
        } catch (Exception e1) {
            in = c.getErrorStream();
        }
        if (in == null) {
            c.disconnect();
            return "";
        }
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
        in.close();
        c.disconnect();
        return bo.toString("UTF-8");
    }

    private void run(final PluginCall call, final String url, final boolean wantLoc) {
        final String ck = call.getString("cookie");
        new Thread(new Runnable() {
            @Override
            public void run() {
                JSObject r = new JSObject();
                try {
                    String body = fetch(url, !wantLoc, ck);
                    if (body.startsWith("LOC:")) {
                        r.put("url", body.substring(4));
                    } else if (wantLoc) {
                        r.put("url", "");
                    } else {
                        r.put("json", body);
                    }
                    call.resolve(r);
                } catch (Exception e) {
                    String m = e.getMessage();
                    call.reject("网络请求失败：" + e.getClass().getSimpleName() + (m == null ? "" : " " + m));
                }
            }
        }).start();
    }

    @PluginMethod
    public void search(PluginCall call) {
        String kw = call.getString("keywords");
        if (kw == null) kw = "";
        String u;
        try {
            u = "https://music.163.com/api/search/get/web?s=" + URLEncoder.encode(kw, "UTF-8") + "&type=1&limit=30&offset=0";
        } catch (Exception e) {
            call.reject("关键词编码失败");
            return;
        }
        run(call, u, false);
    }

    @PluginMethod
    public void lyric(PluginCall call) {
        String id = call.getString("id");
        if (id == null || id.length() == 0) {
            call.reject("缺少歌曲 id");
            return;
        }
        run(call, "https://music.163.com/api/song/lyric?id=" + id + "&lv=1&kv=1&tv=-1", false);
    }

    @PluginMethod
    public void playUrl(PluginCall call) {
        String id = call.getString("id");
        if (id == null || id.length() == 0) {
            call.reject("缺少歌曲 id");
            return;
        }
        run(call, "https://music.163.com/song/media/outer/url?id=" + id + ".mp3", true);
    }

    @PluginMethod
    public void mediaNow(PluginCall call) {
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    call.resolve(NcmMedia.now(getContext()));
                } catch (Exception e) {
                    call.reject("读取播放状态失败：" + e.getClass().getSimpleName());
                }
            }
        }).start();
    }

    @PluginMethod
    public void mediaCtrl(PluginCall call) {
        String a = call.getString("action");
        Long ms = call.getLong("ms");
        JSObject r = new JSObject();
        boolean ok = NcmMedia.ctrl(getContext(), a == null ? "toggle" : a, ms == null ? 0L : ms.longValue());
        r.put("ok", ok);
        call.resolve(r);
    }

    @PluginMethod
    public void openNotifSettings(PluginCall call) {
        JSObject r = new JSObject();
        try {
            android.content.Intent i = new android.content.Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS");
            i.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            r.put("ok", true);
        } catch (Exception e) {
            try {
                android.content.Intent i2 = new android.content.Intent(android.provider.Settings.ACTION_SETTINGS);
                i2.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(i2);
                r.put("ok", true);
            } catch (Exception e2) {
                r.put("ok", false);
            }
        }
        call.resolve(r);
    }

    @PluginMethod
    public void openNetease(PluginCall call) {
        JSObject r = new JSObject();
        String[] cands = new String[] { "com.netease.cloudmusic", "com.netease.cloudmusic.lite", "com.netease.cloudmusic.huawei", "com.netease.cloudmusic.vivo", "com.netease.cloudmusic.oppo", "com.netease.cloudmusic.mi" };
        for (int i = 0; i < cands.length; i++) {
            try {
                android.content.Intent it = getContext().getPackageManager().getLaunchIntentForPackage(cands[i]);
                if (it != null) {
                    it.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
                    getContext().startActivity(it);
                    r.put("ok", true);
                    r.put("pkg", cands[i]);
                    call.resolve(r);
                    return;
                }
            } catch (Exception e) {
            }
        }
        try {
            java.util.List<android.content.pm.ApplicationInfo> apps = getContext().getPackageManager().getInstalledApplications(0);
            for (int i = 0; i < apps.size(); i++) {
                String p = apps.get(i).packageName;
                if (p == null) continue;
                String lp = p.toLowerCase();
                if (lp.contains("cloudmusic") || lp.contains("netease.music")) {
                    android.content.Intent it2 = getContext().getPackageManager().getLaunchIntentForPackage(p);
                    if (it2 != null) {
                        it2.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
                        getContext().startActivity(it2);
                        r.put("ok", true);
                        r.put("pkg", p);
                        call.resolve(r);
                        return;
                    }
                }
            }
        } catch (Exception e) {
        }
        r.put("ok", false);
        r.put("error", "没找到网易云音乐，请手动在桌面打开它");
        call.resolve(r);
    }

    @PluginMethod
    public void lrclib(PluginCall call) {
        String t = call.getString("title");
        String a = call.getString("artist");
        String u;
        try {
            u = "https://lrclib.net/api/get?track_name=" + URLEncoder.encode(t == null ? "" : t, "UTF-8")
                    + "&artist_name=" + URLEncoder.encode(a == null ? "" : a, "UTF-8");
        } catch (Exception e) {
            call.reject("参数编码失败");
            return;
        }
        new Thread(new Runnable() {
            @Override
            public void run() {
                JSObject r = new JSObject();
                try {
                    HttpURLConnection c = (HttpURLConnection) new URL(u).openConnection();
                    c.setConnectTimeout(12000);
                    c.setReadTimeout(15000);
                    c.setRequestProperty("User-Agent", "Lunelay/1.0 (local music player)");
                    c.setRequestProperty("Accept", "application/json");
                    int code = c.getResponseCode();
                    if (code != 200) {
                        c.disconnect();
                        r.put("ok", false);
                        r.put("status", code);
                        call.resolve(r);
                        return;
                    }
                    InputStream in = c.getInputStream();
                    ByteArrayOutputStream bo = new ByteArrayOutputStream();
                    byte[] buf = new byte[8192];
                    int n;
                    while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
                    in.close();
                    c.disconnect();
                    r.put("ok", true);
                    r.put("json", bo.toString("UTF-8"));
                    call.resolve(r);
                } catch (Exception e) {
                    r.put("ok", false);
                    r.put("error", String.valueOf(e.getMessage()));
                    call.resolve(r);
                }
            }
        }).start();
    }
}
