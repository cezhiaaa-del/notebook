package com.feather.whale;

import android.animation.ObjectAnimator;
import android.animation.ValueAnimator;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.view.animation.LinearInterpolator;
import android.view.animation.OvershootInterpolator;
import android.widget.ImageView;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.util.ArrayList;
import java.util.Random;

/* 悬浮鲸鱼：逐帧动画 + 音效 + 水滴菜单 + 反应动画 + 说话气泡 */
@CapacitorPlugin(name = "Whale")
public class WhalePlugin extends Plugin {

    static final int FRAME_W = 72;
    static final int FRAME_H = 57;
    static final int[] FRAMES = {0, 6, 6, 6, 4, 6};
    static final int[] FPS = {0, 5, 6, 3, 6, 8};

    private WindowManager wm;
    private WhaleView whale;
    private WindowManager.LayoutParams lp;
    private int mult = 4, boxW = 0, boxH = 0;
    private int state = 1;
    private final Handler h = new Handler(Looper.getMainLooper());
    private Sfx sfx;
    private AudioFocusRequest afr;

    /* 配置 */
    private boolean sfxOn = true, bubbleOtherApps = false;
    private float vol = 0.7f;
    private String chime = "bo";
    private int chatty = 1;              /* 0 安静 / 1 普通 / 2 话多 */
    private String mode = "tap";         /* tap 点击说话 / live 连续监听 */

    /* 手势 */
    private float downRawX, downRawY;
    private int startX, startY;
    private boolean moved, longFired;
    private Runnable longPress, singleTap;
    private long lastUp = 0;
    private final ArrayList<Long> taps = new ArrayList<>();

    /* 水滴与气泡 */
    private final ArrayList<View> drops = new ArrayList<>();
    private final ArrayList<WindowManager.LayoutParams> dropLps = new ArrayList<>();
    private Runnable dropHide;
    private boolean dropsOpen = false;
    private boolean mini = false;   /* 通话页已最小化：水滴换一颗「回通话」 */
    private View stopDrop;
    private WindowManager.LayoutParams stopLp;
    private BubbleView bubble;
    private WindowManager.LayoutParams bubbleLp;
    private Runnable bubbleHide;

    /* 台词 */
    private JSONObject lines;
    private String lastLine = "";
    private final Random rnd = new Random();

    static boolean appForeground = true;

    @Override
    public void load() {
        sfx = new Sfx(getContext());
        lines = loadJson("public/whale/lines.json");
        SharedPreferences sp = prefs();
        sfxOn = sp.getBoolean("sfxOn", true);
        vol = sp.getFloat("vol", 0.7f);
        chime = sp.getString("chime", "bo");
        chatty = sp.getInt("chatty", 1);
        bubbleOtherApps = sp.getBoolean("bubbleOtherApps", false);
        mode = sp.getString("mode", "tap");
        if (sfx != null) { sfx.on = sfxOn; sfx.vol = vol; }
    }

    @Override
    protected void handleOnResume() { appForeground = true; }

    @Override
    protected void handleOnPause() { appForeground = false; }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences("whale", Context.MODE_PRIVATE);
    }

    private int dp(float v) {
        return (int) (v * getContext().getResources().getDisplayMetrics().density);
    }

    private int pickMult() {
        float d = getContext().getResources().getDisplayMetrics().density;
        int want = (int) (104 * d);
        return Math.max(2, Math.round(want / (float) FRAME_W));
    }

    private boolean can() {
        if (Build.VERSION.SDK_INT < 23) return true;
        return Settings.canDrawOverlays(getContext());
    }

    private Bitmap bmp(String path) {
        try {
            InputStream is = getContext().getAssets().open(path);
            BitmapFactory.Options o = new BitmapFactory.Options();
            o.inScaled = false;
            o.inPreferredConfig = Bitmap.Config.ARGB_8888;
            Bitmap b = BitmapFactory.decodeStream(is, null, o);
            is.close();
            return b;
        } catch (Throwable e) {
            return null;
        }
    }

    private JSONObject loadJson(String path) {
        try {
            InputStream is = getContext().getAssets().open(path);
            BufferedReader r = new BufferedReader(new InputStreamReader(is, "UTF-8"));
            StringBuilder sb = new StringBuilder();
            String l;
            while ((l = r.readLine()) != null) sb.append(l);
            r.close();
            return new JSONObject(sb.toString());
        } catch (Throwable e) {
            return null;
        }
    }

    /* ---------- 台词 ---------- */
    private String pick(String scene) {
        if (lines == null || scene == null) return "";
        try {
            JSONArray a = lines.optJSONArray(scene);
            if (a == null || a.length() == 0) return "";
            String s = a.getString(rnd.nextInt(a.length()));
            if (a.length() > 1 && s.equals(lastLine)) {
                s = a.getString((rnd.nextInt(a.length()) + 1) % a.length());
            }
            lastLine = s;
            return s;
        } catch (Throwable e) {
            return "";
        }
    }

    private boolean allowScene(String scene) {
        if (chatty == 0) return "error".equals(scene) || "acting_done".equals(scene) || "acting_stopped".equals(scene);
        if (chatty == 1) return !"idle".equals(scene);
        return true;
    }

    private void sayScene(String scene, String variant) {
        if ("idle".equals(scene) && !allowScene(scene)) return;
        if (!allowScene(scene)) return;
        String text = pick(scene);
        if (text == null || text.length() == 0) return;
        showBubble(text, variant == null ? "白" : variant);
    }

    /* ---------- 气泡 ---------- */
    private void showBubble(final String text, final String variant) {
        if (!appForeground && !bubbleOtherApps) return;
        if (whale == null) return;
        h.post(() -> {
            try {
                killBubble();
                String v = variant == null ? "白" : variant;
                Bitmap body = bmp("public/whale/bubble_" + v + ".png");
                Bitmap tail = bmp("public/whale/tail_" + v + ".png");
                if (body == null) return;
                bubble = new BubbleView(getContext(), body, tail, text);
                int bw = bubble.width(), bh = bubble.height();
                bubbleLp = new WindowManager.LayoutParams(bw, bh,
                        Build.VERSION.SDK_INT >= 26 ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY : WindowManager.LayoutParams.TYPE_PHONE,
                        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
                                | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                        PixelFormat.TRANSLUCENT);
                bubbleLp.gravity = Gravity.TOP | Gravity.START;
                DisplayMetrics m = getContext().getResources().getDisplayMetrics();
                int cx = lp.x + boxW / 2;
                int x = cx - bw / 2;
                int y = lp.y - bh + dp(8);
                bubbleLp.x = Math.max(0, Math.min(m.widthPixels - bw, x));
                bubbleLp.y = Math.max(0, y);
                wm.addView(bubble, bubbleLp);
                bubble.setScaleX(0.8f); bubble.setScaleY(0.8f); bubble.setAlpha(0f);
                bubble.animate().scaleX(1f).scaleY(1f).alpha(1f).setDuration(120)
                        .setInterpolator(new OvershootInterpolator(2f)).start();
                bubbleHide = () -> {
                    if (bubble == null) return;
                    bubble.animate().alpha(0f).setDuration(200).withEndAction(this::killBubble).start();
                };
                h.postDelayed(bubbleHide, 2500);
            } catch (Throwable ignored) {}
        });
    }

    private void killBubble() {
        try {
            if (bubbleHide != null) h.removeCallbacks(bubbleHide);
            if (bubble != null && wm != null) wm.removeView(bubble);
        } catch (Throwable ignored) {}
        bubble = null;
    }

    /* ---------- 水滴菜单（全屏透明层，绕鲸鱼中心排弧） ---------- */
    private DropLayer dropLayer;
    private boolean debugCircle = false;
    private int dropK = 2;
    private JSObject lastDebug;

    class DropLayer extends android.widget.FrameLayout {
        float cx, cy, R;
        float[] pts = new float[0];
        DropLayer(Context c) { super(c); }
        @Override
        protected void onDraw(Canvas c) {
            super.onDraw(c);
            if (!debugCircle) return;
            Paint p = new Paint();
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(dp(1));
            p.setColor(0xFF2C8CFF);
            p.setPathEffect(new android.graphics.DashPathEffect(new float[]{dp(4), dp(4)}, 0));
            c.drawCircle(cx, cy, R, p);
            p.setPathEffect(null);
            p.setStyle(Paint.Style.FILL);
            p.setColor(0x882C8CFF);
            c.drawCircle(cx, cy, dp(3), p);
            p.setColor(0xCC2C8CFF);
            for (int i = 0; i + 1 < pts.length; i += 2) c.drawCircle(pts[i], pts[i + 1], dp(3), p);
        }
    }

    @PluginMethod
    public void setMini(PluginCall call) {
        Boolean on = call.getBoolean("on", false);
        mini = Boolean.TRUE.equals(on);
        call.resolve();
    }

    private Bitmap dropIcon(String key) {
        String f = "hangup";
        if ("mode".equals(key)) f = "live".equals(mode) ? "mode_live" : "mode_tap";
        else if ("stop".equals(key)) f = "stop";
        else if ("back".equals(key)) f = "back";
        return bmp("public/whale/drop/" + f + ".png");
    }

    private View makeDrop(String key, int size) {
        ImageView iv = new ImageView(getContext());
        Bitmap b = dropIcon(key);
        if (b != null) iv.setImageBitmap(Bitmap.createScaledBitmap(b, size, (int) (size * 46 / 38f), false));
        iv.setScaleType(ImageView.ScaleType.FIT_XY);
        return iv;
    }

    private boolean hit(int l, int t, int w, int h, int wl, int wt, int ww, int wh, int pad) {
        return l < wl + ww + pad && l + w > wl - pad && t < wt + wh + pad && t + h > wt - pad;
    }

    private void openDrops() {
        if (dropsOpen || whale == null || lp == null) return;
        dropsOpen = true;
        if (sfx != null) sfx.play("open");
        DisplayMetrics m = getContext().getResources().getDisplayMetrics();
        int SW = m.widthPixels, SH = m.heightPixels;

        dropK = Math.max(2, Math.round(dp(48) / 38f));
        final int dw = 38 * dropK, dh = 46 * dropK;

        dropLayer = new DropLayer(getContext());
        dropLayer.setWillNotDraw(false);
        WindowManager.LayoutParams llp = new WindowManager.LayoutParams(SW, SH,
                Build.VERSION.SDK_INT >= 26 ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY : WindowManager.LayoutParams.TYPE_PHONE,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                        | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                PixelFormat.TRANSLUCENT);
        llp.gravity = Gravity.TOP | Gravity.START;
        llp.x = 0; llp.y = 0;

        /* 鲸鱼中心（屏幕坐标），全部用像素，不许 dp 和 px 混用 */
        final int wl = lp.x, wt = lp.y;
        final float cx = wl + boxW / 2f, cy = wt + boxH / 2f;
        final int whaleW = FRAME_W * mult;

        final int saL = dp(8), saT = dp(28), saR = SW - dp(8), saB = SH - dp(48);
        final float D = dw;
        final double delta = Math.toRadians(55);

        /* 主方向：从 C 指向屏幕中心 */
        final double th0Base = Math.atan2((SH / 2f) - cy, (SW / 2f) - cx);

        int[] xs = new int[3], ys = new int[3];
        boolean ok = false;
        float usedR = 0;
        double usedTheta = th0Base;

        for (int shrink = 0; shrink < 2 && !ok; shrink++) {
            float R = (shrink == 0)
                    ? Math.max(dp(72), whaleW / 2f + D / 2f + dp(16))
                    : dp(60);
            /* 只允许整体旋转，不单独挪某颗、不改 R 和夹角 */
            for (int step = 0; step <= 12 && !ok; step++) {
                double th = th0Base + Math.toRadians(15.0 * step);
                boolean inside = true;
                for (int i = 0; i < 3; i++) {
                    double a = th + (i - 1) * delta;
                    xs[i] = (int) Math.round(cx + Math.cos(a) * R) - dw / 2;
                    ys[i] = (int) Math.round(cy + Math.sin(a) * R) - dh / 2;
                    if (xs[i] < saL || ys[i] < saT || xs[i] + dw > saR || ys[i] + dh > saB) inside = false;
                }
                if (inside) { ok = true; usedR = R; usedTheta = th; }
                if (!ok) {
                    th = th0Base - Math.toRadians(15.0 * step);
                    inside = true;
                    for (int i = 0; i < 3; i++) {
                        double a = th + (i - 1) * delta;
                        xs[i] = (int) Math.round(cx + Math.cos(a) * R) - dw / 2;
                        ys[i] = (int) Math.round(cy + Math.sin(a) * R) - dh / 2;
                        if (xs[i] < saL || ys[i] < saT || xs[i] + dw > saR || ys[i] + dh > saB) inside = false;
                    }
                    if (inside) { ok = true; usedR = R; usedTheta = th; }
                }
            }
        }
        if (!ok) {                       /* 兜底：主方向，R 用最小值（不再拉直线） */
            usedR = Math.max(dp(60), whaleW / 2f + D / 2f + dp(16));
            usedTheta = th0Base;
            for (int i = 0; i < 3; i++) {
                double a = usedTheta + (i - 1) * delta;
                xs[i] = (int) Math.round(cx + Math.cos(a) * usedR) - dw / 2;
                ys[i] = (int) Math.round(cy + Math.sin(a) * usedR) - dh / 2;
            }
        }

        if (dropLayer != null) {
            dropLayer.cx = cx; dropLayer.cy = cy; dropLayer.R = usedR;
            dropLayer.pts = new float[]{
                    xs[0] + dw / 2f, ys[0] + dh / 2f,
                    xs[1] + dw / 2f, ys[1] + dh / 2f,
                    xs[2] + dw / 2f, ys[2] + dh / 2f};
        }

        /* 调试数值，给设置页看 */
        lastDebug = new JSObject();
        lastDebug.put("density", (double) getContext().getResources().getDisplayMetrics().density);
        lastDebug.put("cx", cx);
        lastDebug.put("cy", cy);
        lastDebug.put("R", usedR);
        lastDebug.put("D", D);
        lastDebug.put("theta0", Math.toDegrees(usedTheta));
        lastDebug.put("ok", ok);
        try {
            JSONArray arr = new JSONArray();
            for (int i = 0; i < 3; i++) {
                JSONObject o = new JSONObject();
                float px = xs[i] + dw / 2f, py = ys[i] + dh / 2f;
                o.put("x", (double) px);
                o.put("y", (double) py);
                o.put("dist", Math.sqrt((px - cx) * (px - cx) + (py - cy) * (py - cy)));
                arr.put(o);
            }
            lastDebug.put("points", arr);
        } catch (Throwable ignored) {}

        final String[] k3 = mini ? new String[]{"hangup", "mode", "back"} : new String[]{"hangup", "mode", "stop"};
        for (int i = 0; i < 3; i++) {
            final String key = k3[i];
            final int L = xs[i], T = ys[i];
            View v = makeDrop(key, dw);
            boolean disabled = "stop".equals(key) && state != 5;
            android.widget.FrameLayout.LayoutParams fp =
                    new android.widget.FrameLayout.LayoutParams(dw, dh);
            fp.leftMargin = L;
            fp.topMargin = T;
            v.setLayoutParams(fp);
            v.setAlpha(disabled ? 0.3f : 1f);
            v.setOnClickListener(x1 -> {
                if (!dropsOpen) return;
                if ("stop".equals(key) && state != 5) return;
                closeDrops();
                if (sfx != null) sfx.play("hangup".equals(key) ? "hangup" : "pick");
                JSObject o = new JSObject();
                o.put("type", "drop");
                o.put("key", key);
                notifyListeners("whaleAction", o);
                if ("hangup".equals(key)) sayScene("hangup", "黄");
                else if ("mode".equals(key)) sayScene("mode_click", "白");
                else if ("back".equals(key)) { /* 回通话：交给 JS 处理，不喊台词 */ }
                else sayScene("acting_stopped", "黄");
            });
            dropLayer.addView(v);
            v.setScaleX(0.1f); v.setScaleY(0.1f);
            v.setTranslationX(cx - (L + dw / 2f));
            v.setTranslationY(cy - (T + dh / 2f));
            int delay = i * 50;
            v.animate().translationX(0).translationY(0).scaleX(1.15f).scaleY(1.15f)
                    .setStartDelay(delay).setDuration(150)
                    .setInterpolator(new LinearInterpolator())
                    .withEndAction(() -> v.animate().scaleX(1f).scaleY(1f).setDuration(60).start())
                    .start();
        }

        /* 点空白收起 */
        dropLayer.setClickable(true);
        dropLayer.setOnClickListener(v -> closeDrops());

        try {
            wm.addView(dropLayer, llp);
        } catch (Throwable ignored) {}

        dropHide = this::closeDrops;
        h.postDelayed(dropHide, 3000);
    }

    private void closeDrops() {
        if (dropHide != null) h.removeCallbacks(dropHide);
        try {
            if (dropLayer != null) wm.removeView(dropLayer);
        } catch (Throwable ignored) {}
        dropLayer = null;
        dropsOpen = false;
    }

    private void showStopDrop(boolean on) {
        if (on) {
            if (stopDrop != null || whale == null || lp == null) return;
            int k = Math.max(2, Math.round(dp(48) / 38f));
            int dw = 38 * k, dh = 46 * k;
            DisplayMetrics m = getContext().getResources().getDisplayMetrics();
            boolean right = (lp.x + boxW / 2) > m.widthPixels / 2;
            stopDrop = makeDrop("stop", dw);
            stopLp = new WindowManager.LayoutParams(dw, dh,
                    Build.VERSION.SDK_INT >= 26 ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY : WindowManager.LayoutParams.TYPE_PHONE,
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                    PixelFormat.TRANSLUCENT);
            stopLp.gravity = Gravity.TOP | Gravity.START;
            int x = right ? lp.x - dw - dp(4) : lp.x + boxW + dp(4);
            stopLp.x = Math.max(dp(8), Math.min(m.widthPixels - dw - dp(8), x));
            stopLp.y = Math.max(dp(28), Math.min(m.heightPixels - dh - dp(48), lp.y + boxH / 2 - dh / 2));
            stopDrop.setOnClickListener(x1 -> {
                if (sfx != null) sfx.play("pick");
                JSObject o = new JSObject();
                o.put("type", "drop");
                o.put("key", "stop");
                notifyListeners("whaleAction", o);
                sayScene("acting_stopped", "黄");
                showStopDrop(false);
            });
            try {
                wm.addView(stopDrop, stopLp);
                stopDrop.setScaleX(0.2f); stopDrop.setScaleY(0.2f); stopDrop.setAlpha(0f);
                stopDrop.animate().scaleX(1f).scaleY(1f).alpha(1f).setDuration(200)
                        .setInterpolator(new OvershootInterpolator(1.4f)).start();
            } catch (Throwable ignored) {}
        } else {
            try {
                if (stopDrop != null) wm.removeView(stopDrop);
            } catch (Throwable ignored) {}
            stopDrop = null;
        }
    }

    @PluginMethod
    public void debugInfo(PluginCall call) {
        call.resolve(lastDebug == null ? new JSObject() : lastDebug);
    }

    @PluginMethod
    public void debugCircle(PluginCall call) {
        Boolean on = call.getBoolean("on");
        debugCircle = on != null && on;
        call.resolve(new JSObject().put("ok", true).put("debug", debugCircle));
    }

    /* ---------- 鲸鱼视图 ---------- */
    class WhaleView extends View {
        private final Bitmap[] strips = new Bitmap[6];
        private Bitmap[] react;
        private int reactN = 0, reactFps = 8, reactIdx = 0;
        private boolean reacting = false;
        private final Paint p = new Paint();
        private final Rect src = new Rect(), dst = new Rect();
        private int idx = 0, cur = 1, pending = 0;
        private boolean stop = false;
        private ObjectAnimator bob;
        private float splash = -1f;

        WhaleView(Context c) {
            super(c);
            p.setFilterBitmap(false);
            p.setAntiAlias(false);
            p.setDither(false);
            for (int i = 1; i <= 5; i++) strips[i] = bmp("public/whale/strip" + i + ".png");
            setLayerType(LAYER_TYPE_SOFTWARE, null);
        }

        void release() {
            stop = true;
            h.removeCallbacks(tick);
            if (bob != null) { bob.cancel(); bob = null; }
        }

        void setState(int s, boolean immediate) {
            if (s < 1 || s > 5) return;
            if (reacting) { pending = s; return; }
            if (immediate) { cur = s; pending = 0; idx = 0; bobFor(s); bounce(); invalidate(); }
            else pending = s;
        }

        void playReaction(String name) {
            Bitmap sheet = bmp("public/whale/" + ("shy".equals(name) ? "shy" : "spin") + ".png");
            if (sheet == null) return;
            react = new Bitmap[]{sheet};
            reactN = "shy".equals(name) ? 6 : 9;
            reactFps = "shy".equals(name) ? 8 : 12;
            reactIdx = 0;
            reacting = true;
            if (bob != null) { bob.cancel(); bob = null; }
            setTranslationY(0);
            invalidate();
        }

        private void bobFor(int s) {
            if (bob != null) { bob.cancel(); bob = null; }
            setTranslationY(0);
            if (s == 1) {
                bob = ObjectAnimator.ofFloat(this, "translationY", 0f, -dp(3));
                bob.setDuration(1000);
                bob.setRepeatMode(ValueAnimator.REVERSE);
                bob.setRepeatCount(ValueAnimator.INFINITE);
                bob.setInterpolator(new LinearInterpolator());
                bob.start();
            }
        }

        private final Runnable tick = new Runnable() {
            public void run() {
                if (stop) return;
                int fps;
                if (reacting) {
                    reactIdx++;
                    if (reactIdx >= reactN) {
                        reacting = false;
                        reactIdx = 0;
                        if (pending != 0) { cur = pending; pending = 0; idx = 0; bobFor(cur); }
                        else bobFor(cur);
                        bounce();
                    }
                    fps = reactFps;
                } else {
                    idx++;
                    if (idx >= FRAMES[cur]) {
                        idx = 0;
                        if (pending != 0) { cur = pending; pending = 0; bounce(); bobFor(cur); }
                    }
                    fps = FPS[cur];
                }
                if (splash >= 0) {
                    splash += 0.07f;
                    if (splash > 1f) splash = -1f;
                }
                invalidate();
                h.postDelayed(this, Math.max(40, 1000 / Math.max(1, fps)));
            }
        };

        void start() {
            stop = false;
            h.removeCallbacks(tick);
            h.postDelayed(tick, 200);
        }

        void bounce() {
            animate().cancel();
            setScaleX(1f); setScaleY(1f);
            animate().scaleX(1.12f).scaleY(1.12f).setDuration(70).withEndAction(() ->
                    animate().scaleX(1f).scaleY(1f).setDuration(80).start()).start();
        }

        void splashNow() { splash = 0f; invalidate(); }

        @Override
        protected void onDraw(Canvas c) {
            int bw = FRAME_W * mult, bh = FRAME_H * mult;
            int l = (getWidth() - bw) / 2, t = (getHeight() - bh) / 2;
            dst.set(l, t, l + bw, t + bh);
            Bitmap sheet = reacting && react != null ? react[0] : strips[cur];
            if (sheet != null) {
                int fw = FRAME_W, fi = reacting ? reactIdx : idx;
                src.set(fi * fw, 0, (fi + 1) * fw, FRAME_H);
                c.drawBitmap(sheet, src, dst, p);
            }
            if (splash >= 0) {                       /* 小水花 / 涟漪 */
                int cx = getWidth() / 2, cy = t + bh - dp(4);
                Paint rp = new Paint();
                rp.setStyle(Paint.Style.STROKE);
                rp.setStrokeWidth(dp(2));
                rp.setColor(0xFF8AC8FF);
                int alpha = (int) (200 * (1f - splash));
                rp.setAlpha(Math.max(0, alpha));
                c.drawCircle(cx, cy, dp(8) + splash * dp(22), rp);
                rp.setAlpha(Math.max(0, alpha / 2));
                c.drawCircle(cx, cy, dp(4) + splash * dp(14), rp);
            }
        }
    }

    /* ---------- 插件方法 ---------- */
    @PluginMethod
    public void isPermitted(PluginCall call) {
        JSObject r = new JSObject();
        r.put("permitted", can());
        r.put("shown", whale != null);
        r.put("state", state);
        r.put("mult", mult);
        r.put("mode", mode);
        call.resolve(r);
    }

    @PluginMethod
    public void requestPermission(PluginCall call) {
        try {
            Intent i = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getContext().getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve(new JSObject().put("ok", true));
        } catch (Throwable e) {
            call.reject("打不开权限页：" + e.getMessage());
        }
    }

    @PluginMethod
    public void setConfig(PluginCall call) {
        Boolean on = call.getBoolean("sfxOn");
        Double v = call.getDouble("vol");
        String ch = call.getString("chime");
        Integer ct = call.getInt("chatty");
        Boolean bo = call.getBoolean("bubbleOtherApps");
        if (on != null) sfxOn = on;
        if (v != null) vol = (float) Math.max(0, Math.min(1, v));
        if (ch != null) chime = ch;
        if (ct != null) chatty = Math.max(0, Math.min(2, ct));
        if (bo != null) bubbleOtherApps = bo;
        if (sfx != null) { sfx.on = sfxOn; sfx.vol = vol; }
        prefs().edit().putBoolean("sfxOn", sfxOn).putFloat("vol", vol).putString("chime", chime)
                .putInt("chatty", chatty).putBoolean("bubbleOtherApps", bubbleOtherApps).apply();
        JSObject r = new JSObject();
        r.put("ok", true);
        r.put("sfxOn", sfxOn);
        r.put("vol", vol);
        r.put("chime", chime);
        r.put("chatty", chatty);
        r.put("bubbleOtherApps", bubbleOtherApps);
        call.resolve(r);
    }

    @PluginMethod
    public void getConfig(PluginCall call) {
        JSObject r = new JSObject();
        r.put("sfxOn", sfxOn);
        r.put("vol", vol);
        r.put("chime", chime);
        r.put("chatty", chatty);
        r.put("bubbleOtherApps", bubbleOtherApps);
        r.put("mode", mode);
        call.resolve(r);
    }

    @PluginMethod
    public void mode(PluginCall call) {
        String m = call.getString("mode");
        if (m != null && (m.equals("tap") || m.equals("live"))) {
            mode = m;
            prefs().edit().putString("mode", mode).apply();
        }
        call.resolve(new JSObject().put("ok", true).put("mode", mode));
    }

    @PluginMethod
    public void say(PluginCall call) {
        String scene = call.getString("scene");
        String v = call.getString("variant");
        sayScene(scene == null ? "tap" : scene, v);
        call.resolve(new JSObject().put("ok", true));
    }

    @PluginMethod
    public void bubble(PluginCall call) {
        String t = call.getString("text");
        String v = call.getString("variant");
        showBubble(t == null ? "" : t, v == null ? "白" : v);
        call.resolve(new JSObject().put("ok", true));
    }

    @PluginMethod
    public void react(PluginCall call) {
        String k = call.getString("kind");
        h.post(() -> { if (whale != null) whale.playReaction(k == null ? "shy" : k); });
        call.resolve(new JSObject().put("ok", true));
    }

    @PluginMethod
    public void bringApp(PluginCall call) {
        try {
            Intent i = getContext().getPackageManager().getLaunchIntentForPackage(getContext().getPackageName());
            if (i != null) {
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
                getContext().startActivity(i);
            }
            call.resolve(new JSObject().put("ok", true));
        } catch (Throwable e) {
            call.resolve(new JSObject().put("ok", false));
        }
    }

    @PluginMethod
    public void show(PluginCall call) {
        if (!can()) { call.reject("还没有「显示在其他应用上层」权限"); return; }
        Integer st = call.getInt("state");
        if (st != null && st >= 1 && st <= 5) state = st;
        h.post(() -> {
            try {
                if (whale == null) {
                    mult = pickMult();
                    int bw = FRAME_W * mult, bh = FRAME_H * mult;
                    boxW = (int) (bw * 1.24f);
                    boxH = (int) (bh * 1.24f);
                    wm = (WindowManager) getContext().getSystemService(Context.WINDOW_SERVICE);
                    whale = new WhaleView(getContext());
                    int type = Build.VERSION.SDK_INT >= 26 ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY : WindowManager.LayoutParams.TYPE_PHONE;
                    lp = new WindowManager.LayoutParams(boxW, boxH, type,
                            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                            PixelFormat.TRANSLUCENT);
                    lp.gravity = Gravity.TOP | Gravity.START;
                    DisplayMetrics m = getContext().getResources().getDisplayMetrics();
                    SharedPreferences sp = prefs();
                    lp.x = sp.getInt("x", m.widthPixels - boxW);
                    lp.y = sp.getInt("y", (int) (m.heightPixels * 0.55f));
                    whale.setOnTouchListener(gestures());
                    whale.setState(state, true);
                    wm.addView(whale, lp);
                    whale.start();
                } else {
                    whale.setState(state, true);
                }
                JSObject r = new JSObject();
                r.put("ok", true);
                r.put("mult", mult);
                r.put("width", FRAME_W * mult);
                r.put("height", FRAME_H * mult);
                call.resolve(r);
            } catch (Throwable e) {
                call.reject("悬浮窗没起来：" + e.getMessage());
            }
        });
    }

    private android.view.View.OnTouchListener gestures() {
        return (v, e) -> {
            switch (e.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    downRawX = e.getRawX(); downRawY = e.getRawY();
                    startX = lp.x; startY = lp.y;
                    moved = false; longFired = false;
                    longPress = () -> {
                        longFired = true;
                        try { whale.animate().cancel(); whale.setScaleX(0.94f); whale.setScaleY(0.94f); } catch (Throwable ignored) {}
                        openDrops();
                    };
                    h.postDelayed(longPress, 500);
                    return true;
                case MotionEvent.ACTION_MOVE: {
                    int dx = (int) (e.getRawX() - downRawX), dy = (int) (e.getRawY() - downRawY);
                    if (Math.abs(dx) > dp(6) || Math.abs(dy) > dp(6)) {
                        moved = true;
                        if (longPress != null) h.removeCallbacks(longPress);
                        whale.setScaleX(1.08f); whale.setScaleY(0.93f);
                    }
                    if (moved) {
                        lp.x = startX + dx; lp.y = startY + dy;
                        try { wm.updateViewLayout(whale, lp); } catch (Throwable ignored) {}
                    }
                    return true;
                }
                case MotionEvent.ACTION_UP:
                case MotionEvent.ACTION_CANCEL: {
                    if (longPress != null) h.removeCallbacks(longPress);
                    whale.setScaleX(1f); whale.setScaleY(1f);
                    if (moved) {
                        snap();
                        return true;
                    }
                    if (longFired) return true;
                    long now = System.currentTimeMillis();
                    if (now - lastUp < 280) {          /* 双击 */
                        lastUp = 0;
                        if (singleTap != null) h.removeCallbacks(singleTap);
                        JSObject o = new JSObject();
                        o.put("type", "double");
                        notifyListeners("whaleAction", o);
                        bringAppInternal();
                        return true;
                    }
                    lastUp = now;
                    singleTap = this::onSingleTap;
                    h.postDelayed(singleTap, 260);
                    return true;
                }
            }
            return false;
        };
    }

    private void bringAppInternal() {
        try {
            Intent i = getContext().getPackageManager().getLaunchIntentForPackage(getContext().getPackageName());
            if (i != null) {
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
                getContext().startActivity(i);
            }
        } catch (Throwable ignored) {}
    }

    private void onSingleTap() {
        if (whale == null) return;
        if (sfx != null) sfx.play("ding".equals(chime) ? "tap_ding" : "tap_bo");
        whale.bounce();
        whale.splashNow();
        long now = System.currentTimeMillis();
        taps.add(now);
        while (!taps.isEmpty() && now - taps.get(0) > 1500) taps.remove(0);
        if (taps.size() >= 5) {
            taps.clear();
            whale.playReaction("spin");
            if (sfx != null) sfx.play("tap_ding");
            sayScene("tap_many", "黄");
        } else {
            int n = prefs().getInt("tapCount", 0) + 1;
            prefs().edit().putInt("tapCount", n).apply();
            if (n % 8 == 0) { whale.playReaction("shy"); sayScene("shy", "粉"); }
            else sayScene("tap", "白");
        }
        JSObject o = new JSObject();
        o.put("type", "tap");
        notifyListeners("whaleAction", o);
    }

    private void snap() {
        if (wm == null || lp == null || whale == null) return;
        DisplayMetrics m = getContext().getResources().getDisplayMetrics();
        lp.x = (lp.x + boxW / 2 < m.widthPixels / 2) ? 0 : (m.widthPixels - boxW);
        try { wm.updateViewLayout(whale, lp); } catch (Throwable ignored) {}
        prefs().edit().putInt("x", lp.x).putInt("y", lp.y).apply();
    }

    @PluginMethod
    public void hide(PluginCall call) {
        h.post(() -> {
            try {
                closeDrops();
                showStopDrop(false);
                killBubble();
                if (whale != null) {
                    whale.release();
                    if (wm != null) wm.removeView(whale);
                }
            } catch (Throwable ignored) {}
            whale = null;
            call.resolve(new JSObject().put("ok", true));
        });
    }

    @PluginMethod
    public void setState(PluginCall call) {
        Integer st = call.getInt("state");
        Boolean now = call.getBoolean("immediate");
        if (st != null && st >= 1 && st <= 5) state = st;
        boolean immediate = now != null && now;
        h.post(() -> {
            if (whale != null) whale.setState(state, immediate);
            showStopDrop(state == 5);
            if (state == 5 && immediate) sayScene("acting_start", "黄");
        });
        call.resolve(new JSObject().put("ok", true).put("state", state));
    }

    @PluginMethod
    public void stopDrop(PluginCall call) {
        Boolean on = call.getBoolean("on");
        h.post(() -> showStopDrop(on != null && on));
        call.resolve(new JSObject().put("ok", true));
    }

    /* ---------- 通话前台服务 + 音频聚焦 ---------- */
    @PluginMethod
    public void callStart(PluginCall call) {
        CallService.start(getContext());
        call.resolve(new JSObject().put("ok", true));
    }

    @PluginMethod
    public void callStop(PluginCall call) {
        CallService.stop(getContext());
        call.resolve(new JSObject().put("ok", true));
    }

    @PluginMethod
    public void duck(PluginCall call) {
        Boolean on = call.getBoolean("on");
        boolean want = on != null && on;
        try {
            AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
            if (am != null) {
                if (want) {
                    if (Build.VERSION.SDK_INT >= 26) {
                        if (afr == null) afr = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK).build();
                        am.requestAudioFocus(afr);
                    } else {
                        am.requestAudioFocus(null, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK);
                    }
                } else {
                    if (Build.VERSION.SDK_INT >= 26) { if (afr != null) am.abandonAudioFocusRequest(afr); }
                    else am.abandonAudioFocus(null);
                }
            }
        } catch (Throwable ignored) {}
        call.resolve(new JSObject().put("ok", true).put("ducked", want));
    }
}