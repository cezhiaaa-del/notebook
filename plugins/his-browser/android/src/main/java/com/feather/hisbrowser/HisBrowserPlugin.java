package com.feather.hisbrowser;

import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewTreeObserver;
import android.net.http.SslError;
import android.webkit.CookieManager;
import android.webkit.SslErrorHandler;
import android.webkit.WebResourceError;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.appcompat.app.AppCompatActivity;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "HisBrowser")
public class HisBrowserPlugin extends Plugin {

    private FrameLayout overlay;
    private WebView web;
    private String curUrl = "";
    private String lastErr = "";
    private String lastEnv = "";
    private boolean isDesktop = false;
    private String lastTitle = "";
    private int lastProgress = 0;
    private android.widget.ImageView cursorView;
    private android.widget.ImageView outfitView;
    private int cursorSz = 0;
    private String curFrame = "idle";
    private boolean cursorSeeded = false;
    private String curOutfit = "";

    private static final String DESKTOP_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

    private int dp(int v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v,
                getActivity().getResources().getDisplayMetrics());
    }

    private int col(String s, int def) {
        if (s == null || s.length() == 0) return def;
        try {
            return Color.parseColor(s.startsWith("#") ? s : "#" + s);
        } catch (Exception e) {
            return def;
        }
    }

    private void removeOverlay() {
        if (overlay != null && overlay.getParent() != null) {
            ((ViewGroup) overlay.getParent()).removeView(overlay);
        }
        if (web != null) {
            try {
                web.stopLoading();
                web.destroy();
            } catch (Exception ignored) {
            }
        }
        overlay = null;
        web = null;
        cursorView = null;
        outfitView = null;
        cursorSeeded = false;
        cursorSz = 0;
        curFrame = "idle";
        curOutfit = "";
        miniBubble = null;
        miniPanel = null;
        miniList = null;
        miniScroll = null;
    }

    @PluginMethod
    public void open(PluginCall call) {
        final String url = call.getString("url", "https://www.douyin.com/");
        final String html = call.getString("html", null);
        final String title = call.getString("title", "");
        final int bg = col(call.getString("bg"), 0xFFFAF7F2);
        final int fg = col(call.getString("fg"), 0xFF3A342D);
        final int line = col(call.getString("line"), 0xFFD9CDB8);
        final boolean desktop = Boolean.TRUE.equals(call.getBoolean("desktop", false));
        final int initScale = call.getInt("scale", 0) == null ? 0 : call.getInt("scale", 0);
        curUrl = url;

        final AppCompatActivity act = (AppCompatActivity) getActivity();
        act.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                removeOverlay();

                FrameLayout root = new FrameLayout(act);
                root.setBackgroundColor(bg);
                LinearLayout box = new LinearLayout(act);
                box.setOrientation(LinearLayout.VERTICAL);
                box.setBackgroundColor(bg);
                root.addView(box, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

                LinearLayout bar = new LinearLayout(act);
                bar.setOrientation(LinearLayout.HORIZONTAL);
                bar.setGravity(Gravity.CENTER_VERTICAL);
                bar.setBackgroundColor(bg);
                bar.setPadding(dp(10), 0, dp(6), 0);

                TextView close = new TextView(act);
                close.setText("\u00d7");
                close.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22);
                close.setTextColor(fg);
                close.setPadding(dp(8), dp(4), dp(8), dp(4));
                close.setOnClickListener(new View.OnClickListener() {
                    @Override
                    public void onClick(View v) {
                        closeInternal();
                    }
                });
                bar.addView(close, new LinearLayout.LayoutParams(dp(40), dp(40)));

                TextView t = new TextView(act);
                t.setText(title);
                t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
                t.setTextColor(fg);
                t.setSingleLine(true);
                LinearLayout.LayoutParams tp = new LinearLayout.LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
                t.setPadding(dp(4), 0, dp(4), 0);
                bar.addView(t, tp);

                TextView chatBtn = new TextView(act);
                chatBtn.setText("聊天");
                chatBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
                chatBtn.setTextColor(fg);
                chatBtn.setPadding(dp(10), dp(6), dp(10), dp(6));
                GradientDrawable gd2 = new GradientDrawable();
                gd2.setColor(Color.TRANSPARENT);
                gd2.setStroke(dp(1), line);
                gd2.setCornerRadius(dp(20));
                chatBtn.setBackground(gd2);
                chatBtn.setOnClickListener(new View.OnClickListener() {
                    @Override
                    public void onClick(View v) {
                        try {
                            if (overlay == null) { toastInBar("窗口还没好"); return; }
                            if (miniPanel == null) buildMini();
                            miniChatShow(true);
                        } catch (Throwable e) {
                            toastInBar("小窗打不开：" + e);
                        }
                    }
                });
                LinearLayout.LayoutParams cbp = new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
                cbp.rightMargin = dp(6);
                bar.addView(chatBtn, cbp);

                TextView done = new TextView(act);
                done.setText("完成");
                done.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
                done.setTextColor(fg);
                done.setPadding(dp(10), dp(6), dp(10), dp(6));
                GradientDrawable gd = new GradientDrawable();
                gd.setColor(Color.TRANSPARENT);
                gd.setStroke(dp(1), line);
                gd.setCornerRadius(dp(20));
                done.setBackground(gd);
                done.setOnClickListener(new View.OnClickListener() {
                    @Override
                    public void onClick(View v) {
                        finishAndNotify();
                    }
                });
                LinearLayout.LayoutParams dp2 = new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
                dp2.rightMargin = dp(4);
                bar.addView(done, dp2);

                LinearLayout.LayoutParams barLp = new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, dp(48));
                box.addView(bar, barLp);

                View divider = new View(act);
                divider.setBackgroundColor(line);
                box.addView(divider, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 1));

                WebView w = new WebView(act);
                WebSettings st = w.getSettings();
                st.setJavaScriptEnabled(true);
                st.setDomStorageEnabled(true);
                st.setDatabaseEnabled(true);
                st.setLoadWithOverviewMode(true);
                st.setUseWideViewPort(true);
                st.setSupportMultipleWindows(false);
                st.setJavaScriptCanOpenWindowsAutomatically(true);
                st.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
                st.setMediaPlaybackRequiresUserGesture(true);
                if (Build.VERSION.SDK_INT >= 21) {
                    CookieManager.getInstance().setAcceptThirdPartyCookies(w, true);
                }
                CookieManager.getInstance().setAcceptCookie(true);
                st.setBuiltInZoomControls(true);
                st.setDisplayZoomControls(false);
                st.setMediaPlaybackRequiresUserGesture(false);
                try { android.webkit.CookieManager.getInstance().setAcceptThirdPartyCookies(w, true); } catch (Throwable ignored) {}
                boolean wantDesktop = desktop;
                if (!wantDesktop && url != null) {
                    String lu = url.toLowerCase();
                    if (lu.contains("douyin.com") || lu.contains("weibo.com") || lu.contains("zhihu.com")) {
                        wantDesktop = true;
                    }
                }
                isDesktop = wantDesktop;
                if (wantDesktop) {
                    st.setUserAgentString(DESKTOP_UA);
                    st.setUseWideViewPort(true);
                    st.setLoadWithOverviewMode(true);
                    st.setSupportZoom(true);
                } else {
                    String ua = st.getUserAgentString();
                    if (ua != null) {
                        ua = ua.replace("; wv", "").replace(" Version/4.0", "");
                        st.setUserAgentString(ua);
                    }
                }
                lastErr = "";
                lastTitle = "";
                lastProgress = 0;
                w.setWebViewClient(new WebViewClient() {
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                        return false;
                    }

                    @Override
                    public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                        handler.proceed();
                    }

                    @Override
                    public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                        try {
                            lastErr = error.getErrorCode() + ":" + error.getDescription();
                        } catch (Exception e) {
                            lastErr = "err";
                        }
                    }

                    @Override
                    public void onPageFinished(WebView view, String u) {
                        try {
                            lastTitle = view.getTitle();
                        } catch (Exception ignored) {
                        }
                        if (isDesktop) {
                            view.postDelayed(new Runnable() {
                                public void run() {
                                    probeEnv(view);
                                }
                            }, 3500);
                        }
                    }
                });
                w.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onConsoleMessage(android.webkit.ConsoleMessage cm) {
                android.util.Log.i("ASHVOICE", "JS:" + cm.message() + " @" + cm.lineNumber());
                return false;
            }
                    @Override
                    public void onProgressChanged(WebView view, int p) {
                        lastProgress = p;
                        if (p == 100) {
                            try {
                                lastTitle = view.getTitle();
                            } catch (Exception ignored) {
                            }
                        }
                    }
                });
                if (html != null) { w.getSettings().setJavaScriptEnabled(true); w.getSettings().setDomStorageEnabled(true); w.loadDataWithBaseURL(null, html, "text/html", "utf-8", null); } else { w.loadUrl(url); }
                box.addView(w, new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

                web = w;
                w.setOnTouchListener(new View.OnTouchListener() {
                    @Override public boolean onTouch(View v, android.view.MotionEvent e) {
                        try {
                            if (selfSwiping) return false;
                            int a = e.getActionMasked();
                            if (a == android.view.MotionEvent.ACTION_DOWN) {
                                userTouching = true;
                                lastTouchAt = System.currentTimeMillis();
                            } else if (a == android.view.MotionEvent.ACTION_MOVE) {
                                lastTouchAt = System.currentTimeMillis();
                            } else if (a == android.view.MotionEvent.ACTION_UP || a == android.view.MotionEvent.ACTION_CANCEL) {
                                userTouching = false;
                                lastTouchAt = System.currentTimeMillis();
                            }
                        } catch (Throwable ignored) {}
                        return false;
                    }
                });

                int top = 0;
                try {
                    int id = act.getResources().getIdentifier("status_bar_height", "dimen", "android");
                    if (id > 0) top = act.getResources().getDimensionPixelSize(id);
                } catch (Exception ignored) {
                }
                box.setPadding(0, top, 0, 0);

                ViewGroup decor = (ViewGroup) act.getWindow().getDecorView();
                ViewGroup content = decor.findViewById(android.R.id.content);
                content.addView(root, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                /* ---- 小鲸鱼光标层：叠在最上层，不接收触摸 ---- */
                android.widget.ImageView iv = new android.widget.ImageView(act);
                iv.setClickable(false);
                iv.setFocusable(false);
                iv.setScaleType(android.widget.ImageView.ScaleType.FIT_CENTER);
                int sz = dp(46);
                cursorSz = sz;
                FrameLayout.LayoutParams clp = new FrameLayout.LayoutParams(sz, sz);
                clp.leftMargin = dp(18);
                clp.topMargin = dp(130);
                iv.setLayoutParams(clp);
                iv.setAlpha(0f);
                try {
                    iv.setImageResource(act.getResources().getIdentifier("whale0", "drawable", act.getPackageName()));
                } catch (Throwable ignored) {
                }
                root.addView(iv, clp);
                cursorView = iv;
                curFrame = "idle";
                curOutfit = "";

                /* 换装层：与鲸鱼同位置同尺寸，像素对齐叠加 */
                android.widget.ImageView ov = new android.widget.ImageView(act);
                ov.setClickable(false);
                ov.setFocusable(false);
                ov.setScaleType(android.widget.ImageView.ScaleType.FIT_CENTER);
                FrameLayout.LayoutParams olp = new FrameLayout.LayoutParams(sz, sz);
                olp.leftMargin = dp(18);
                olp.topMargin = dp(130);
                ov.setLayoutParams(olp);
                ov.setAlpha(0f);
                root.addView(ov, olp);
                outfitView = ov;

                overlay = root;
                call.resolve();
            }
        });
    }

    private void closeInternal() {
        getActivity().runOnUiThread(new Runnable() {
            @Override
            public void run() {
                removeOverlay();
            }
        });
        JSObject r = new JSObject();
        r.put("closed", true);
        String ck = "";
        try {
            CookieManager cm = CookieManager.getInstance();
            ck = cm.getCookie("https://music.163.com/") == null ? "" : cm.getCookie("https://music.163.com/");
            String ck2 = cm.getCookie("https://www.bilibili.com/");
            if (ck2 != null && !ck2.isEmpty()) ck = ck.isEmpty() ? ck2 : (ck + "; " + ck2);
            String ck3 = cm.getCookie("https://www.douyin.com/");
            if (ck3 != null && !ck3.isEmpty()) ck = ck.isEmpty() ? ck3 : (ck + "; " + ck3);
        } catch (Throwable ignored) {}
        r.put("cookie", ck);
        notifyListeners("closed", r);
    }

    private void finishAndNotify() {
        callClosedWithCookie();
        getActivity().runOnUiThread(new Runnable() {
            @Override
            public void run() {
                removeOverlay();
            }
        });
    }

    private void callClosedWithCookie() {
        String c = "";
        try {
            c = CookieManager.getInstance().getCookie(curUrl);
        } catch (Exception ignored) {
        }
        JSObject r = new JSObject();
        r.put("closed", true);
        r.put("cookie", c == null ? "" : c);
        notifyListeners("closed", r);
    }

    @PluginMethod
    public void close(PluginCall call) {
        closeInternal();
        call.resolve();
    }

    @PluginMethod
    public void cursorShow(PluginCall call) {
        final PluginCall c = call;
        final boolean show = !Boolean.FALSE.equals(call.getBoolean("show", true));
        final String color = call.getString("color", "#3E86C9");
        getActivity().runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (cursorView == null) { c.resolve(); return; }
                if (!cursorSeeded && web != null) {
                    cursorSeeded = true;
                    int w = web.getWidth(), h = web.getHeight();
                    if (w > 0 && h > 0) {
                        cursorView.setX(w / 2f - cursorSz / 2f);
                        cursorView.setY(h * 0.62f - cursorSz / 2f);
                        if (outfitView != null) {
                            outfitView.setX(w / 2f - cursorSz / 2f);
                            outfitView.setY(h * 0.62f - cursorSz / 2f);
                        }
                    }
                }
                /* 真图自带颜色，不再染色（染色会把整只鲸鱼糊成一团蓝） */
                try {
                    if ("tint".equals(call.getString("mode", ""))) {
                        cursorView.setColorFilter(Color.parseColor(color.startsWith("#") ? color : "#" + color));
                    } else {
                        cursorView.clearColorFilter();
                    }
                } catch (Throwable ignored) {
                }
                cursorView.animate().alpha(show ? 1f : 0f).setDuration(200).start();
                if (outfitView != null) {
                    boolean oShow = show && curOutfit != null && curOutfit.length() > 0;
                    outfitView.animate().alpha(oShow ? 1f : 0f).setDuration(200).start();
                }
                c.resolve();
            }
        });
    }

    @PluginMethod
    public void cursorFrame(PluginCall call) {
        final PluginCall c = call;
        final String name = call.getString("name", "idle");
        getActivity().runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (cursorView == null) { c.resolve(); return; }
                android.widget.ImageView v = cursorView;
                v.animate().cancel();
                curFrame = name == null ? "idle" : name;
                String frameName = "whale0";
                if ("move".equals(curFrame)) frameName = "whale3";
                else if ("tap".equals(curFrame)) frameName = "whale2";
                else if ("think".equals(curFrame)) frameName = "whale1";
                try {
                    int fid = getContext().getResources().getIdentifier(frameName, "drawable", getContext().getPackageName());
                    if (fid != 0) v.setImageResource(fid);
                } catch (Throwable ignored) {
                }
                if ("tap".equals(curFrame)) {
                    v.animate().scaleX(0.82f).scaleY(0.82f).setDuration(90).withEndAction(new Runnable() {
                        @Override
                        public void run() {
                            if (cursorView != null) cursorView.animate().scaleX(1f).scaleY(1f).setDuration(150).start();
                        }
                    }).start();
                }
                c.resolve();
            }
        });
    }

    @PluginMethod
    public void cursorMove(PluginCall call) {
        final PluginCall c = call;
        final double cx = call.getDouble("x", 0d);
        final double cy = call.getDouble("y", 0d);
        Integer msObj = call.getInt("ms", 800);
        final long dur = msObj == null ? 800L : msObj.longValue();
        getActivity().runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (cursorView == null) { c.resolve(); return; }
                int sz = cursorSz > 0 ? cursorSz : dp(46);
                float tx = (float) (cx - sz / 2.0);
                float ty = (float) (cy - sz / 2.0);
                cursorView.animate().x(tx).y(ty).setDuration(dur).start();
                if (outfitView != null) outfitView.animate().x(tx).y(ty).setDuration(dur).start();
                c.resolve();
            }
        });
    }

    @PluginMethod
    public void cursorOutfit(PluginCall call) {
        final PluginCall c = call;
        final String name = call.getString("name", "");
        final boolean show = !Boolean.FALSE.equals(call.getBoolean("show", true));
        getActivity().runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (outfitView == null) { c.resolve(); return; }
                curOutfit = name == null ? "" : name.trim();
                if (curOutfit.length() == 0) { outfitView.setAlpha(0f); c.resolve(); return; }
                int id = 0;
                try {
                    id = getContext().getResources().getIdentifier("outfit_" + curOutfit, "drawable", getContext().getPackageName());
                } catch (Throwable ignored) {
                }
                if (id == 0) { outfitView.setAlpha(0f); c.resolve(); return; }
                outfitView.setImageResource(id);
                outfitView.animate().alpha(show ? 1f : 0f).setDuration(180).start();
                c.resolve();
            }
        });
    }

    /** fx/fy 为 0~1 的视口比例，原生负责换算成屏幕位置，避开 JS 侧的 dpr / 偏移混淆 */
    @PluginMethod
    public void cursorAt(PluginCall call) {
        final PluginCall c = call;
        final double fx = call.getDouble("fx", 0.5);
        final double fy = call.getDouble("fy", 0.5);
        final int dur = call.getInt("ms", 600);
        final boolean tap = Boolean.TRUE.equals(call.getBoolean("tap", false));
        getActivity().runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (cursorView == null || web == null) { c.resolve(); return; }
                try {
                    int[] wl = new int[2];
                    web.getLocationOnScreen(wl);
                    int[] pl = new int[2];
                    android.view.View par = (android.view.View) cursorView.getParent();
                    if (par != null) par.getLocationOnScreen(pl);
                    int w = web.getWidth(), h = web.getHeight();
                    if (w <= 0 || h <= 0) { c.resolve(); return; }
                    double sx = fx * w, sy = fy * h;
                    if (sx < 0) sx = 0;
                    if (sy < 0) sy = 0;
                    if (sx > w) sx = w;
                    if (sy > h) sy = h;
                    float tx = (float) (wl[0] - pl[0] + sx) - cursorSz / 2f;
                    float ty = (float) (wl[1] - pl[1] + sy) - cursorSz / 2f;
                    cursorView.animate().x(tx).y(ty).setDuration(dur).start();
                    if (outfitView != null) outfitView.animate().x(tx).y(ty).setDuration(dur).start();
                    if (tap) {
                        cursorView.postDelayed(new Runnable() {
                            @Override
                            public void run() {
                                android.widget.ImageView v = cursorView;
                                if (v == null) return;
                                setFrameInternal("tap");
                                v.animate().scaleX(0.82f).scaleY(0.82f).setDuration(90).withEndAction(new Runnable() {
                                    @Override
                                    public void run() {
                                        if (cursorView != null) cursorView.animate().scaleX(1f).scaleY(1f).setDuration(150).start();
                                    }
                                }).start();
                            }
                        }, dur);
                    }
                    JSObject r = new JSObject();
                    r.put("x", (int) (wl[0] - pl[0] + sx));
                    r.put("y", (int) (wl[1] - pl[1] + sy));
                    r.put("w", w);
                    r.put("h", h);
                    c.resolve(r);
                } catch (Throwable e) {
                    c.resolve();
                }
            }
        });
    }

    private void setFrameInternal(String name) {
        if (cursorView == null) return;
        curFrame = name == null ? "idle" : name;
        String frameName = "whale0";
        if ("move".equals(curFrame)) frameName = "whale3";
        else if ("tap".equals(curFrame)) frameName = "whale2";
        else if ("think".equals(curFrame)) frameName = "whale1";
        try {
            int fid = getContext().getResources().getIdentifier(frameName, "drawable", getContext().getPackageName());
            if (fid != 0) cursorView.setImageResource(fid);
        } catch (Throwable ignored) {
        }
    }

    /* ================= 一起看：原生小聊天窗 ================= */
    private FrameLayout miniBubble;
    private LinearLayout miniPanel, miniList;
    private android.widget.ScrollView miniScroll;
    private android.widget.EditText miniInput;
    private org.json.JSONArray miniMsgs = new org.json.JSONArray();
    private org.json.JSONObject miniSet = null;
    private String miniVideo = "";
    private volatile boolean miniBusy = false;
    private String miniScreen = "";
    private long miniScreenAt = 0;
    private boolean kbWatched = false;
    private volatile long lastTouchAt = 0;
    private volatile boolean userTouching = false;
    private volatile boolean selfSwiping = false;
    private int lastKb = 0;

    private interface ShotCb { void done(android.graphics.Bitmap bm); }

    private void toastInBar(final String msg) {
        try {
            getActivity().runOnUiThread(new Runnable() {
                @Override public void run() {
                    android.widget.Toast.makeText(getContext(), msg, android.widget.Toast.LENGTH_LONG).show();
                }
            });
        } catch (Throwable ignored) {}
    }

    /* ============ 手势翻页（合成触摸事件）============ */
    @PluginMethod
    public void swipe(PluginCall call) {
        final PluginCall c = call;
        final String dir = call.getString("dir", "up");
        final int ms = call.getInt("ms", 220) == null ? 220 : call.getInt("ms", 220);
        getActivity().runOnUiThread(new Runnable() {
            @Override public void run() {
                try {
                    if (web == null) { c.resolve(); return; }
                    web.requestFocus();
                    if (miniInput != null) miniInput.clearFocus();
                    final int w = web.getWidth(), h = web.getHeight();
                    if (w <= 0 || h <= 0) { c.resolve(); return; }
                    final float x = w / 2f;
                    boolean down = "down".equalsIgnoreCase(dir);
                    final float y0 = down ? h * 0.25f : h * 0.75f;
                    final float y1 = down ? h * 0.75f : h * 0.25f;
                    final int total = ms <= 0 ? 220 : ms;
                    final int steps = 8;
                    final long downT = android.os.SystemClock.uptimeMillis();
                    selfSwiping = true;
                    sendTouch(android.view.MotionEvent.ACTION_DOWN, downT, downT, x, y0);
                    for (int i = 1; i <= steps; i++) {
                        final int ii = i;
                        web.postDelayed(new Runnable() {
                            @Override public void run() {
                                long t = downT + (long) ((double) total * ii / steps);
                                float yy = y0 + (y1 - y0) * ii / (float) steps;
                                sendTouch(android.view.MotionEvent.ACTION_MOVE, downT, t, x, yy);
                                if (ii == steps) {
                                    sendTouch(android.view.MotionEvent.ACTION_UP, downT, t + 8, x, y1);
                                    selfSwiping = false;
                                }
                            }
                        }, (long) ((double) total * ii / steps));
                    }
                    web.postDelayed(new Runnable() {
                        @Override public void run() {
                            selfSwiping = false;
                            JSObject r = new JSObject();
                            r.put("ok", true);
                            r.put("dir", dir);
                            c.resolve(r);
                        }
                    }, total + 140);
                } catch (Throwable e) {
                    selfSwiping = false;
                    JSObject r = new JSObject();
                    r.put("ok", false);
                    c.resolve(r);
                }
            }
        });
    }

    private void sendTouch(int action, long downT, long eventT, float x, float y) {
        if (web == null) return;
        android.view.MotionEvent ev = null;
        try {
            ev = android.view.MotionEvent.obtain(downT, eventT, action, x, y, 0);
            ev.setSource(android.view.InputDevice.SOURCE_TOUCHSCREEN);
            web.dispatchTouchEvent(ev);
        } catch (Throwable ignored) {
        } finally {
            if (ev != null) ev.recycle();
        }
    }

    @PluginMethod
    public void userBusy(PluginCall call) {
        JSObject r = new JSObject();
        long since = System.currentTimeMillis() - lastTouchAt;
        boolean busy = userTouching || (lastTouchAt > 0 && since < 5000);
        r.put("busy", busy);
        r.put("ms", busy ? (int) Math.max(0, 5000 - since) : 0);
        r.put("touching", userTouching);
        call.resolve(r);
    }

    /* ============ 真实键盘事件（isTrusted=true）============ */
    @PluginMethod
    public void key(PluginCall call) {
        final PluginCall c = call;
        final String k = call.getString("k", "");
        final int times = call.getInt("times", 1) == null ? 1 : call.getInt("times", 1);
        getActivity().runOnUiThread(new Runnable() {
            @Override public void run() {
                try {
                    if (web == null) { c.resolve(); return; }
                    web.setFocusable(true);
                    web.setFocusableInTouchMode(true);
                    web.requestFocus();
                    boolean ok = sendKey(k, times);
                    JSObject r = new JSObject();
                    r.put("ok", ok);
                    c.resolve(r);
                } catch (Throwable e) {
                    JSObject r = new JSObject();
                    r.put("ok", false);
                    c.resolve(r);
                }
            }
        });
    }

    private boolean sendKey(String k, int times) {
        if (web == null || k == null) return false;
        String s = k.trim().toUpperCase();
        int code = android.view.KeyEvent.KEYCODE_UNKNOWN;
        int meta = 0;
        if ("UP".equals(s) || "ARROWUP".equals(s)) code = android.view.KeyEvent.KEYCODE_DPAD_UP;
        else if ("DOWN".equals(s) || "ARROWDOWN".equals(s)) code = android.view.KeyEvent.KEYCODE_DPAD_DOWN;
        else if ("LEFT".equals(s)) code = android.view.KeyEvent.KEYCODE_DPAD_LEFT;
        else if ("RIGHT".equals(s)) code = android.view.KeyEvent.KEYCODE_DPAD_RIGHT;
        else if ("SPACE".equals(s)) code = android.view.KeyEvent.KEYCODE_SPACE;
        else if ("ENTER".equals(s)) code = android.view.KeyEvent.KEYCODE_ENTER;
        else if ("ESC".equals(s)) code = android.view.KeyEvent.KEYCODE_ESCAPE;
        else if ("SHIFT+=".equals(s)) { code = android.view.KeyEvent.KEYCODE_EQUALS; meta = android.view.KeyEvent.META_SHIFT_ON; }
        else if ("SHIFT+-".equals(s)) { code = android.view.KeyEvent.KEYCODE_MINUS; meta = android.view.KeyEvent.META_SHIFT_ON; }
        else if (s.length() == 1) code = android.view.KeyEvent.keyCodeFromString("KEYCODE_" + s);
        if (code == android.view.KeyEvent.KEYCODE_UNKNOWN || code == 0) return false;
        int n = times <= 0 ? 1 : Math.min(times, 20);
        for (int i = 0; i < n; i++) {
            long t = android.os.SystemClock.uptimeMillis();
            web.dispatchKeyEvent(new android.view.KeyEvent(t, t, android.view.KeyEvent.ACTION_DOWN, code, 0, meta));
            web.dispatchKeyEvent(new android.view.KeyEvent(t, t, android.view.KeyEvent.ACTION_UP, code, 0, meta));
        }
        return true;
    }

    @PluginMethod
    public void miniChat(PluginCall call) {
        final PluginCall c = call;
        final boolean show = !Boolean.FALSE.equals(call.getBoolean("show", true));
        getActivity().runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (overlay == null) { toastInBar("窗口还没好"); c.resolve(); return; }
                if (miniPanel == null) {
                    try {
                        buildMini();
                    } catch (Throwable e) {
                        toastInBar("小窗建失败：" + e);
                        c.resolve();
                        return;
                    }
                }
                miniChatShow(show);
                c.resolve();
            }
        });
    }

    private void miniChatShow(boolean show) {
        if (miniPanel == null) return;
        miniPanel.setVisibility(show ? View.VISIBLE : View.GONE);
        if (miniBubble != null) miniBubble.setVisibility(show ? View.GONE : View.VISIBLE);
    }

    private java.io.File dataFile(String name) {
        return new java.io.File(getContext().getFilesDir(), name);
    }

    private String readText(java.io.File f) {
        try {
            if (!f.exists()) return null;
            java.io.FileInputStream in = new java.io.FileInputStream(f);
            java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
            byte[] b = new byte[4096];
            int n;
            while ((n = in.read(b)) > 0) bo.write(b, 0, n);
            in.close();
            return new String(bo.toByteArray(), "UTF-8");
        } catch (Throwable e) { return null; }
    }

    private void writeText(java.io.File f, String v) {
        try {
            if (f.getParentFile() != null) f.getParentFile().mkdirs();
            java.io.FileOutputStream o = new java.io.FileOutputStream(f);
            o.write(v.getBytes("UTF-8"));
            o.close();
        } catch (Throwable ignored) {}
    }

    private void buildMini() {
        final AppCompatActivity act = (AppCompatActivity) getActivity();

        FrameLayout bub = new FrameLayout(act);
        GradientDrawable bd = new GradientDrawable();
        bd.setShape(GradientDrawable.OVAL);
        bd.setColor(0xFFEDF4FC);
        bub.setBackground(bd);
        bub.setElevation(dp(8));
        android.widget.ImageView bi = new android.widget.ImageView(act);
        try {
            int id = getContext().getResources().getIdentifier("whale0", "drawable", getContext().getPackageName());
            if (id != 0) bi.setImageResource(id);
        } catch (Throwable ignored) {}
        bi.setScaleType(android.widget.ImageView.ScaleType.FIT_CENTER);
        bi.setPadding(dp(7), dp(7), dp(7), dp(7));
        bub.addView(bi, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        FrameLayout.LayoutParams blp = new FrameLayout.LayoutParams(dp(54), dp(54));
        blp.gravity = Gravity.BOTTOM | Gravity.END;
        blp.rightMargin = dp(14);
        blp.bottomMargin = dp(112);
        bub.setLayoutParams(blp);
        makeDraggable(bub, bub, null);
        overlay.addView(bub);
        miniBubble = bub;

        LinearLayout p = new LinearLayout(act);
        p.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable pg = new GradientDrawable();
        pg.setCornerRadius(dp(18));
        pg.setColor(0xFFFDFBF7);
        p.setBackground(pg);
        p.setElevation(dp(12));
        int scrW = act.getResources().getDisplayMetrics().widthPixels;
        int pw = Math.min(dp(300), Math.round(scrW * 0.76f));
        FrameLayout.LayoutParams plp = new FrameLayout.LayoutParams(pw, dp(232));
        plp.gravity = Gravity.BOTTOM | Gravity.END;
        plp.leftMargin = dp(8);
        plp.rightMargin = dp(12);
        plp.bottomMargin = dp(96);
        p.setLayoutParams(plp);

        LinearLayout head = new LinearLayout(act);
        head.setOrientation(LinearLayout.HORIZONTAL);
        head.setGravity(Gravity.CENTER_VERTICAL);
        head.setPadding(dp(14), dp(8), dp(8), dp(2));
        TextView ht = new TextView(act);
        ht.setText("一起看");
        ht.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        ht.setTextColor(0xFF9A8D7E);
        head.addView(ht, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        TextView eye = new TextView(act);
        eye.setText("看一眼");
        eye.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        eye.setTextColor(0xFF3E86C9);
        eye.setPadding(dp(8), dp(2), dp(8), dp(6));
        eye.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { miniLook(); }
        });
        head.addView(eye);
        makeDraggable(head, p, null);
        TextView hx = new TextView(act);
        hx.setText("－");
        hx.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        hx.setTextColor(0xFF9A8D7E);
        hx.setPadding(dp(12), dp(2), dp(12), dp(6));
        hx.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { miniChatShow(false); }
        });
        head.addView(hx);
        p.addView(head);

        android.widget.ScrollView sc = new android.widget.ScrollView(act);
        LinearLayout list = new LinearLayout(act);
        list.setOrientation(LinearLayout.VERTICAL);
        list.setPadding(dp(12), dp(2), dp(12), dp(8));
        sc.addView(list);
        p.addView(sc, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        LinearLayout row = new LinearLayout(act);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(dp(10), dp(2), dp(10), dp(8));
        final android.widget.EditText et = new android.widget.EditText(act);
        et.setHint("说点什么…");
        et.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        et.setBackgroundColor(Color.TRANSPARENT);
        et.setTextColor(0xFF3A342D);
        et.setHintTextColor(0xFFB7AB9C);
        et.setMaxLines(4);
        row.addView(et, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        TextView go = new TextView(act);
        go.setText("发送");
        go.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        go.setTextColor(0xFF3E86C9);
        go.setPadding(dp(12), dp(8), dp(6), dp(8));
        go.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                String t = et.getText().toString().trim();
                if (t.length() == 0) return;
                et.setText("");
                miniSend(t);
            }
        });
        row.addView(go);
        p.addView(row);

        overlay.addView(p);
        miniPanel = p;
        miniList = list;
        miniScroll = sc;
        miniInput = et;
        loadMini();
        attachKeyboardWatcher();
    }

    private void loadMini() {
        try {
            String sp = readText(dataFile("chat/settings.json"));
            if (sp != null) miniSet = new org.json.JSONObject(sp);
        } catch (Throwable ignored) {}
        try {
            String djp = readText(dataFile("chat/dy.json"));
            if (djp != null) {
                org.json.JSONObject o = new org.json.JSONObject(djp);
                org.json.JSONObject cur = o.optJSONObject("cur");
                if (cur != null) {
                    miniVideo = cur.optString("title", "");
                    String sub = cur.optString("sub", "");
                    if (sub.length() > 0) miniVideo = miniVideo + "（" + sub + "）";
                }
            }
        } catch (Throwable ignored) {}
        try {
            String mp = readText(dataFile("chat/mini.json"));
            if (mp != null) miniMsgs = new org.json.JSONArray(mp);
        } catch (Throwable ignored) {}
        if (miniList != null) miniList.removeAllViews();
        for (int i = 0; i < miniMsgs.length(); i++) {
            org.json.JSONObject o = miniMsgs.optJSONObject(i);
            if (o == null) continue;
            addBubble(o.optString("content", ""), "user".equals(o.optString("role", "")));
        }
        if (miniMsgs.length() == 0) {
            addBubble(miniVideo.length() > 0 ? ("看这个？《" + miniVideo + "》") : "一起看点东西？", false);
        }
    }

    private void addBubble(String text, boolean me) {
        if (miniList == null) return;
        TextView tv = new TextView(getActivity());
        tv.setText(text);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        tv.setTextColor(0xFF3A342D);
        tv.setLineSpacing(dp(1), 1f);
        GradientDrawable g = new GradientDrawable();
        g.setCornerRadius(dp(14));
        g.setColor(me ? 0xFFE7F1FB : 0xFFF3F0EB);
        tv.setBackground(g);
        tv.setPadding(dp(8), dp(5), dp(8), dp(5));
        LinearLayout wrap = new LinearLayout(getActivity());
        wrap.setOrientation(LinearLayout.HORIZONTAL);
        wrap.setGravity(me ? Gravity.END : Gravity.START);
        LinearLayout.LayoutParams wlp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        wlp.topMargin = dp(4);
        wrap.setLayoutParams(wlp);
        LinearLayout.LayoutParams tlp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        if (me) tlp.leftMargin = dp(40); else tlp.rightMargin = dp(40);
        wrap.addView(tv, tlp);
        miniList.addView(wrap);
        if (miniScroll != null) {
            miniScroll.post(new Runnable() {
                @Override public void run() { if (miniScroll != null) miniScroll.fullScroll(View.FOCUS_DOWN); }
            });
        }
    }

    private void saveMini() {
        try {
            org.json.JSONArray keep = new org.json.JSONArray();
            int from = Math.max(0, miniMsgs.length() - 200);
            for (int i = from; i < miniMsgs.length(); i++) keep.put(miniMsgs.get(i));
            miniMsgs = keep;
            writeText(dataFile("chat/mini.json"), keep.toString());
        } catch (Throwable ignored) {}
    }

    private void miniSend(final String text) {
        try {
            org.json.JSONObject m = new org.json.JSONObject();
            m.put("role", "user");
            m.put("content", text);
            m.put("t", System.currentTimeMillis());
            miniMsgs.put(m);
        } catch (Throwable ignored) {}
        addBubble(text, true);
        saveMini();
        if (miniBusy) return;
        miniBusy = true;
        new Thread(new Runnable() {
            @Override public void run() {
                String out;
                try {
                    if (System.currentTimeMillis() - miniScreenAt > 15000) {
                        String sc = grabAndSee();
                        if (sc != null && sc.length() > 0 && !sc.startsWith("!E:")) {
                            miniScreen = sc;
                            miniScreenAt = System.currentTimeMillis();
                        }
                    }
                    out = askMiniAI();
                } catch (Throwable e) { out = "出错了：" + e.getMessage(); }
                final String reply = out == null ? "" : out;
                if (getActivity() == null) return;
                getActivity().runOnUiThread(new Runnable() {
                    @Override public void run() {
                        miniBusy = false;
                        if (reply.length() == 0) return;
                        try {
                            org.json.JSONObject m = new org.json.JSONObject();
                            m.put("role", "assistant");
                            m.put("content", reply);
                            m.put("t", System.currentTimeMillis());
                            miniMsgs.put(m);
                        } catch (Throwable ignored) {}
                        addBubble(reply, false);
                        saveMini();
                    }
                });
            }
        }).start();
    }

    /* 软键盘弹起时把聊天窗抬起来，不然输入框被遮住 */
    private void attachKeyboardWatcher() {
        if (kbWatched) return;
        kbWatched = true;
        final AppCompatActivity act = (AppCompatActivity) getActivity();
        if (act == null) return;
        final View decor = act.getWindow().getDecorView();
        decor.getViewTreeObserver().addOnGlobalLayoutListener(new ViewTreeObserver.OnGlobalLayoutListener() {
            @Override public void onGlobalLayout() {
                try {
                    android.graphics.Rect r = new android.graphics.Rect();
                    decor.getWindowVisibleDisplayFrame(r);
                    int kb = decor.getHeight() - r.bottom;
                    if (kb < 0) kb = 0;
                    if (kb == lastKb) return;
                    lastKb = kb;
                    if (miniPanel != null) {
                        float lift = kb > dp(80) ? -(kb - dp(8)) : 0f;
                        miniPanel.animate().translationY(lift).setDuration(130).start();
                    }
                } catch (Throwable ignored) {}
            }
        });
    }

    private void makeDraggable(final View handle, final View target, final Runnable tapAction) {
        handle.setOnTouchListener(new View.OnTouchListener() {
            float dx = 0, dy = 0;
            boolean moved = false;
            @Override public boolean onTouch(View view, android.view.MotionEvent e) {
                switch (e.getActionMasked()) {
                    case android.view.MotionEvent.ACTION_DOWN:
                        dx = target.getX() - e.getRawX();
                        dy = target.getY() - e.getRawY();
                        moved = false;
                        return true;
                    case android.view.MotionEvent.ACTION_MOVE:
                        float nx = e.getRawX() + dx, ny = e.getRawY() + dy;
                        View par = (View) target.getParent();
                        float maxX = (par == null ? 1080 : par.getWidth()) - target.getWidth();
                        float maxY = (par == null ? 1920 : par.getHeight()) - target.getHeight();
                        if (nx < 0) nx = 0;
                        if (ny < 0) ny = 0;
                        if (maxX > 0 && nx > maxX) nx = maxX;
                        if (maxY > 0 && ny > maxY) ny = maxY;
                        if (Math.abs(nx - target.getX()) > dp(3) || Math.abs(ny - target.getY()) > dp(3)) moved = true;
                        target.setX(nx);
                        target.setY(ny);
                        return true;
                    case android.view.MotionEvent.ACTION_UP:
                    case android.view.MotionEvent.ACTION_CANCEL:
                        if (!moved && tapAction != null) tapAction.run();
                        return true;
                }
                return false;
            }
        });
    }

    private void miniLook() {
        new Thread(new Runnable() {
            @Override public void run() {
                final String sc = grabAndSee();
                if (getActivity() == null) return;
                getActivity().runOnUiThread(new Runnable() {
                    @Override public void run() {
                        if (sc == null) {
                            addBubble("（我看不见…截图没拿到）", false);
                            return;
                        }
                        if (sc.startsWith("!E:")) {
                            addBubble("（没看成：" + sc.substring(3) + "）", false);
                            return;
                        }
                        miniScreen = sc;
                        miniScreenAt = System.currentTimeMillis();
                        addBubble("（我瞄了一眼：" + sc + "）", false);
                        try {
                            org.json.JSONObject m = new org.json.JSONObject();
                            m.put("role", "assistant");
                            m.put("content", "（我瞄了一眼：" + sc + "）");
                            m.put("t", System.currentTimeMillis());
                            miniMsgs.put(m);
                        } catch (Throwable ignored) {}
                        saveMini();
                    }
                });
            }
        }).start();
    }

    private String grabAndSee() {
        try {
            final java.util.concurrent.CountDownLatch latch = new java.util.concurrent.CountDownLatch(1);
            final android.graphics.Bitmap[] holder = new android.graphics.Bitmap[1];
            if (getActivity() == null) return null;
            getActivity().runOnUiThread(new Runnable() {
                @Override public void run() {
                    captureShot(new ShotCb() {
                        @Override public void done(android.graphics.Bitmap bm) {
                            holder[0] = bm;
                            latch.countDown();
                        }
                    });
                }
            });
            latch.await(8, java.util.concurrent.TimeUnit.SECONDS);
            android.graphics.Bitmap bm = holder[0];
            if (bm == null) return "!E:截图失败（PixelCopy 没拿到画面）";
            return seeBitmap(bm);
        } catch (Throwable e) { return "!E:" + e.getClass().getSimpleName(); }
    }

    private android.view.SurfaceView findSurfaceView(View v) {
        if (v instanceof android.view.SurfaceView) return (android.view.SurfaceView) v;
        if (v instanceof ViewGroup) {
            ViewGroup g = (ViewGroup) v;
            for (int i = 0; i < g.getChildCount(); i++) {
                android.view.SurfaceView f = findSurfaceView(g.getChildAt(i));
                if (f != null) return f;
            }
        }
        return null;
    }

    /* 窗口截图 + 把视频那一层（SurfaceView）单独截下来叠回去，否则截出来视频区域是黑的 */
    private void captureShot(final ShotCb cb) {
        final AppCompatActivity act = (AppCompatActivity) getActivity();
        if (act == null) { cb.done(null); return; }
        try {
            if (Build.VERSION.SDK_INT < 26) { cb.done(null); return; }
            final android.view.View decor = act.getWindow().getDecorView();
            int w = decor.getWidth(), h = decor.getHeight();
            if (w <= 0 || h <= 0) { cb.done(null); return; }
            final android.graphics.Bitmap bm = android.graphics.Bitmap.createBitmap(
                    w, h, android.graphics.Bitmap.Config.ARGB_8888);
            final android.view.SurfaceView sv = findSurfaceView(overlay == null ? decor : overlay);
            final boolean pShown = miniPanel != null && miniPanel.getVisibility() == View.VISIBLE;
            final boolean bShown = miniBubble != null && miniBubble.getVisibility() == View.VISIBLE;
            if (pShown) miniPanel.setVisibility(View.INVISIBLE);
            if (bShown) miniBubble.setVisibility(View.INVISIBLE);
            final android.os.Handler hd = new android.os.Handler(android.os.Looper.getMainLooper());
            hd.postDelayed(new Runnable() {
                @Override public void run() {
                    try {
                        android.view.PixelCopy.request(act.getWindow(), bm, new android.view.PixelCopy.OnPixelCopyFinishedListener() {
                            @Override public void onPixelCopyFinished(int r1) {
                                if (r1 != android.view.PixelCopy.SUCCESS) {
                                    if (pShown) miniPanel.setVisibility(View.VISIBLE);
                                    if (bShown) miniBubble.setVisibility(View.VISIBLE);
                                    cb.done(null);
                                    return;
                                }
                                if (sv == null || sv.getWidth() <= 0 || sv.getHeight() <= 0) {
                                    if (pShown) miniPanel.setVisibility(View.VISIBLE);
                                    if (bShown) miniBubble.setVisibility(View.VISIBLE);
                                    cb.done(bm);
                                    return;
                                }
                                final android.graphics.Bitmap sbm = android.graphics.Bitmap.createBitmap(
                                        sv.getWidth(), sv.getHeight(), android.graphics.Bitmap.Config.ARGB_8888);
                                try {
                                    android.view.PixelCopy.request(sv, sbm, new android.view.PixelCopy.OnPixelCopyFinishedListener() {
                                        @Override public void onPixelCopyFinished(int r2) {
                                            if (r2 == android.view.PixelCopy.SUCCESS) {
                                                try {
                                                    int[] loc = new int[2];
                                                    sv.getLocationInWindow(loc);
                                                    android.graphics.Canvas cv = new android.graphics.Canvas(bm);
                                                    cv.drawBitmap(sbm, loc[0], loc[1], null);
                                                } catch (Throwable ignored) {}
                                            }
                                            if (pShown) miniPanel.setVisibility(View.VISIBLE);
                                            if (bShown) miniBubble.setVisibility(View.VISIBLE);
                                            cb.done(bm);
                                        }
                                    }, hd);
                                } catch (Throwable e) {
                                    if (pShown) miniPanel.setVisibility(View.VISIBLE);
                                    if (bShown) miniBubble.setVisibility(View.VISIBLE);
                                    cb.done(bm);
                                }
                            }
                        }, hd);
                    } catch (Throwable e) {
                        if (pShown) miniPanel.setVisibility(View.VISIBLE);
                        if (bShown) miniBubble.setVisibility(View.VISIBLE);
                        cb.done(null);
                    }
                }
            }, 80);
        } catch (Throwable e) { cb.done(null); }
    }

    private int brightnessOf(android.graphics.Bitmap bm) {
        try {
            long sum = 0;
            int cnt = 0;
            int stepX = Math.max(1, bm.getWidth() / 40), stepY = Math.max(1, bm.getHeight() / 40);
            for (int y = 0; y < bm.getHeight(); y += stepY) {
                for (int x = 0; x < bm.getWidth(); x += stepX) {
                    int c = bm.getPixel(x, y);
                    sum += ((c >> 16) & 0xFF) * 30 + ((c >> 8) & 0xFF) * 59 + (c & 0xFF) * 11;
                    cnt++;
                }
            }
            return cnt == 0 ? 0 : (int) (sum / cnt / 100);
        } catch (Throwable e) { return 255; }
    }

    private String seeBitmap(android.graphics.Bitmap src) {
        try {
            String cfgTxt = readText(dataFile("vision/config.json"));
            if (cfgTxt == null) return "!E:没找到识图配置（设置→识图里保存一次）";
            org.json.JSONObject cfg = new org.json.JSONObject(cfgTxt);
            if (!cfg.optBoolean("on", false)) return "!E:识图开关是关着的";
            String key = cfg.optString("key", "");
            if (key.length() == 0) return "!E:识图 API Key 是空的";
            int br = brightnessOf(src);
            if (br < 6) return "!E:截到的画面几乎全黑（亮度 " + br + "），视频那一层没拿到";
            String base = cfg.optString("url", "https://open.bigmodel.cn/api/paas/v4").replaceAll("/+$", "");
            String model = cfg.optString("model", "glm-4v-flash");

            android.graphics.Bitmap bm = src;
            int mx = Math.max(bm.getWidth(), bm.getHeight());
            if (mx > 1080) {
                double k = 1080.0 / mx;
                bm = android.graphics.Bitmap.createScaledBitmap(bm, (int) (bm.getWidth() * k), (int) (bm.getHeight() * k), true);
            }
            java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
            bm.compress(android.graphics.Bitmap.CompressFormat.JPEG, 72, bo);
            String b64 = android.util.Base64.encodeToString(bo.toByteArray(), android.util.Base64.NO_WRAP);

            org.json.JSONObject img = new org.json.JSONObject();
            img.put("url", "data:image/jpeg;base64," + b64);
            org.json.JSONObject p1 = new org.json.JSONObject();
            p1.put("type", "image_url");
            p1.put("image_url", img);
            org.json.JSONObject p2 = new org.json.JSONObject();
            p2.put("type", "text");
            p2.put("text", "这是手机屏幕截图，是一个短视频播放页面。用自然的中文说清楚画面里是谁、在干什么、什么内容，如果有字幕或文字就原样写出来。不要用「这是一张图片」开头，120 字以内。");
            org.json.JSONArray content = new org.json.JSONArray();
            content.put(p1);
            content.put(p2);
            org.json.JSONObject u = new org.json.JSONObject();
            u.put("role", "user");
            u.put("content", content);
            org.json.JSONArray msgs = new org.json.JSONArray();
            msgs.put(u);
            org.json.JSONObject body = new org.json.JSONObject();
            body.put("model", model);
            body.put("messages", msgs);

            java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(base + "/chat/completions").openConnection();
            c.setRequestMethod("POST");
            c.setConnectTimeout(20000);
            c.setReadTimeout(90000);
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            c.setRequestProperty("Authorization", "Bearer " + key);
            java.io.OutputStream os = c.getOutputStream();
            os.write(body.toString().getBytes("UTF-8"));
            os.close();
            int code = c.getResponseCode();
            java.io.InputStream is = code >= 400 ? c.getErrorStream() : c.getInputStream();
            java.io.ByteArrayOutputStream rb = new java.io.ByteArrayOutputStream();
            byte[] b = new byte[4096];
            int n;
            while ((n = is.read(b)) > 0) rb.write(b, 0, n);
            is.close();
            String txt = new String(rb.toByteArray(), "UTF-8");
            if (code >= 400) return "!E:识图接口 HTTP " + code + " " + txt.replaceAll("\s+", " ").substring(0, Math.min(110, txt.length()));
            org.json.JSONObject j = new org.json.JSONObject(txt);
            org.json.JSONArray ch = j.optJSONArray("choices");
            if (ch == null || ch.length() == 0) return null;
            Object cc = ch.optJSONObject(0).optJSONObject("message").opt("content");
            String out;
            if (cc instanceof org.json.JSONArray) {
                StringBuilder sb = new StringBuilder();
                org.json.JSONArray arr = (org.json.JSONArray) cc;
                for (int i = 0; i < arr.length(); i++) {
                    org.json.JSONObject o = arr.optJSONObject(i);
                    if (o != null) sb.append(o.optString("text", ""));
                }
                out = sb.toString();
            } else out = String.valueOf(cc == null ? "" : cc);
            out = out.trim();
            return out.length() == 0 ? "!E:识图返回是空的" : out;
        } catch (Throwable e) {
            return "!E:" + e.getClass().getSimpleName() + " " + String.valueOf(e.getMessage());
        }
    }

    private String askMiniAI() throws Exception {
        String base = "https://api.deepseek.com/v1", model = "deepseek-chat", key = "";
        String persona = "", personaMe = "", nh = "对方", nm = "我";
        if (miniSet != null) {
            base = miniSet.optString("baseUrl", base);
            model = miniSet.optString("model", model);
            key = miniSet.optString("apiKey", "");
            persona = miniSet.optString("persona", "");
            personaMe = miniSet.optString("personaMe", "");
            nh = miniSet.optString("nameHe", nh);
            nm = miniSet.optString("nameMe", nm);
        }
        StringBuilder sys = new StringBuilder();
        if (persona.length() > 0) sys.append(persona).append("\n\n");
        if (personaMe.length() > 0) sys.append("【关于她】\n").append(personaMe).append("\n\n");
        sys.append("【现在的场景】你正和她一起刷短视频，视频就开在屏幕上。");
        if (miniVideo.length() > 0) sys.append("当前这条：《").append(miniVideo).append("》。");
        sys.append("你只看得到标题、作者、点赞、简介这些文字，看不到画面本身，所以不要说\"我看到画面里…\"，只能说\"看标题/简介…\"。");
        if (miniScreen != null && miniScreen.length() > 0) {
            sys.append("\n【你刚看了一眼屏幕，看到的是】").append(miniScreen);
            sys.append("（这段是认图看到的，可以顺着说画面，但不要说「我看到图片里」这种话。）");
        }
        sys.append("\n回复短一点，一到两句，口语，像两个人挨着看视频时随口说的话。不要列表，不要提自己是 AI。");
        sys.append("\n你叫「").append(nh).append("」，她叫「").append(nm).append("」。");

        org.json.JSONArray msgs = new org.json.JSONArray();
        org.json.JSONObject s0 = new org.json.JSONObject();
        s0.put("role", "system");
        s0.put("content", sys.toString());
        msgs.put(s0);
        int from = Math.max(0, miniMsgs.length() - 16);
        for (int i = from; i < miniMsgs.length(); i++) {
            org.json.JSONObject o = miniMsgs.optJSONObject(i);
            if (o == null) continue;
            org.json.JSONObject q = new org.json.JSONObject();
            q.put("role", o.optString("role", "user"));
            q.put("content", o.optString("content", ""));
            msgs.put(q);
        }
        org.json.JSONObject body = new org.json.JSONObject();
        body.put("model", model);
        body.put("messages", msgs);
        String url = base.replaceAll("/+$", "") + "/chat/completions";
        java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(url).openConnection();
        c.setRequestMethod("POST");
        c.setConnectTimeout(20000);
        c.setReadTimeout(90000);
        c.setDoOutput(true);
        c.setRequestProperty("Content-Type", "application/json");
        c.setRequestProperty("Authorization", "Bearer " + key);
        java.io.OutputStream os = c.getOutputStream();
        os.write(body.toString().getBytes("UTF-8"));
        os.close();
        int code = c.getResponseCode();
        java.io.InputStream is = code >= 400 ? c.getErrorStream() : c.getInputStream();
        java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
        byte[] b = new byte[4096];
        int n;
        while ((n = is.read(b)) > 0) bo.write(b, 0, n);
        is.close();
        String txt = new String(bo.toByteArray(), "UTF-8");
        if (code >= 400) return "连不上，HTTP " + code;
        org.json.JSONObject j = new org.json.JSONObject(txt);
        org.json.JSONArray ch = j.optJSONArray("choices");
        if (ch == null || ch.length() == 0) return "返回里没有内容";
        return ch.optJSONObject(0).optJSONObject("message").optString("content", "").trim();
    }

    @PluginMethod
    public void cursorHide(PluginCall call) {
        final PluginCall c = call;
        getActivity().runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (cursorView == null) { c.resolve(); return; }
                cursorView.animate().alpha(0f).setDuration(150).start();
                if (outfitView != null) outfitView.animate().alpha(0f).setDuration(150).start();
                c.resolve();
            }
        });
    }

    /* WebView 在屏幕上的位置与尺寸（像素），用于把页面坐标换算成屏幕坐标 */
    @PluginMethod
    public void geom(PluginCall call) {
        JSObject r = new JSObject();
        try {
            if (web != null) {
                int[] loc = new int[2];
                web.getLocationOnScreen(loc);
                r.put("left", loc[0]);
                r.put("top", loc[1]);
                r.put("width", web.getWidth());
                r.put("height", web.getHeight());
            }
        } catch (Throwable ignored) {
        }
        call.resolve(r);
    }

    @PluginMethod
    public void read(PluginCall call) {
        final PluginCall c = call;
        final String customJs = call.getString("js", "");
        if (web == null) {
            JSObject r = new JSObject();
            r.put("text", "");
            c.resolve(r);
            return;
        }
        getActivity().runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    String script = customJs;
                    if (script == null || script.length() == 0) {
                        script = "(function(){try{return (document.body?document.body.innerText:'').slice(0,6000)}catch(e){return ''}})()";
                    }
                    web.evaluateJavascript(script, value -> {
                                String s = value == null ? "" : value;
                                if (s.startsWith("\"") && s.endsWith("\"") && s.length() >= 2) {
                                    try {
                                        s = new org.json.JSONArray("[" + s + "]").getString(0);
                                    } catch (Exception ignored) {
                                    }
                                }
                                JSObject r = new JSObject();
                                r.put("text", s);
                                r.put("url", web == null ? "" : web.getUrl());
                                c.resolve(r);
                            });
                } catch (Exception e) {
                    JSObject r = new JSObject();
                    r.put("text", "");
                    c.resolve(r);
                }
            }
        });
    }

    private void probeEnv(WebView w) {
        try {
            String js = "(function(){try{var b=document.body?document.body.innerText.replace(/\\s+/g,' ').slice(0,90):'';"
                    + "return JSON.stringify({u:location.href,t:document.title,w:window.innerWidth,h:window.innerHeight,"
                    + "dpr:window.devicePixelRatio,ua:navigator.userAgent,mtp:(navigator.maxTouchPoints||0),"
                    + "ts:('ontouchstart' in window),pl:navigator.platform,txt:b});}catch(e){return 'ERR:'+e;}})()";
            w.evaluateJavascript(js, new android.webkit.ValueCallback<String>() {
                public void onReceiveValue(String v) {
                    lastEnv = v == null ? "" : v;
                }
            });
        } catch (Throwable ignored) {
        }
    }

    @PluginMethod
    public void probe(PluginCall call) {
        JSObject r = new JSObject();
        r.put("env", lastEnv == null ? "" : lastEnv);
        call.resolve(r);
    }

    @PluginMethod
    public void diag(PluginCall call) {
        JSObject r = new JSObject();
        r.put("url", web == null ? "" : web.getUrl());
        r.put("title", lastTitle == null ? "" : lastTitle);
        r.put("err", lastErr == null ? "" : lastErr);
        r.put("env", lastEnv == null ? "" : lastEnv);
        r.put("progress", lastProgress);
        r.put("ua", web == null ? "" : web.getSettings().getUserAgentString());
        call.resolve(r);
    }

    @PluginMethod
    public void cookie(PluginCall call) {
        String url = call.getString("url", curUrl);
        String c = "";
        try {
            c = CookieManager.getInstance().getCookie(url);
        } catch (Exception ignored) {
        }
        JSObject r = new JSObject();
        r.put("cookie", c == null ? "" : c);
        call.resolve(r);
    }

    private android.media.MediaPlayer ttsPlayer;
    private void stopAudioInternal() {
        if (ttsPlayer != null) {
            try { ttsPlayer.stop(); } catch (Exception ignored) {}
            try { ttsPlayer.release(); } catch (Exception ignored) {}
            ttsPlayer = null;
        }
    }
    @PluginMethod
    public void stopAudio(final PluginCall call) {
        getActivity().runOnUiThread(new Runnable() {
            public void run() {
                stopAudioInternal();
                JSObject r = new JSObject();
                r.put("ok", true);
                call.resolve(r);
            }
        });
    }
    @PluginMethod
    public void playAudio(final PluginCall call) {
        final String b64 = call.getString("b64", "");
        final String tag = call.getString("name", "tts");
        if (b64 == null || b64.isEmpty()) {
            JSObject r = new JSObject(); r.put("ok", false); r.put("err", "没有音频数据");
            call.resolve(r);
            return;
        }
        new Thread(new Runnable() {
            public void run() {
                String path;
                try {
                    byte[] data = android.util.Base64.decode(b64, android.util.Base64.DEFAULT);
                    java.io.File dir = new java.io.File(getContext().getCacheDir(), "tts");
                    if (!dir.exists()) dir.mkdirs();
                    java.io.File f = new java.io.File(dir, tag + ".mp3");
                    java.io.FileOutputStream fo = new java.io.FileOutputStream(f);
                    fo.write(data);
                    fo.close();
                    path = f.getAbsolutePath();
                } catch (Exception e) {
                    JSObject r = new JSObject(); r.put("ok", false); r.put("err", "写文件失败 " + e);
                    call.resolve(r);
                    return;
                }
                final String p2 = path;
                getActivity().runOnUiThread(new Runnable() {
                    public void run() {
                        try {
                            stopAudioInternal();
                            try {
                                android.media.AudioManager am1 = am();
                                am1.setMode(android.media.AudioManager.MODE_NORMAL);
                                am1.setSpeakerphoneOn(true);
                            } catch (Exception ignored) {}
                            final boolean[] once = new boolean[]{false};
                            android.media.MediaPlayer mp = new android.media.MediaPlayer();
                            ttsPlayer = mp;
                            android.media.AudioAttributes attrs = new android.media.AudioAttributes.Builder()
                                .setUsage(android.media.AudioAttributes.USAGE_MEDIA)
                                .setContentType(android.media.AudioAttributes.CONTENT_TYPE_SPEECH).build();
                            mp.setAudioAttributes(attrs);
                            mp.setOnCompletionListener(new android.media.MediaPlayer.OnCompletionListener() {
                                public void onCompletion(android.media.MediaPlayer m) {
                                    if (once[0]) return;
                                    once[0] = true;
                                    JSObject r = new JSObject(); r.put("ok", true); r.put("end", "completed");
                                    call.resolve(r);
                                }
                            });
                            mp.setOnErrorListener(new android.media.MediaPlayer.OnErrorListener() {
                                public boolean onError(android.media.MediaPlayer m, int w, int e) {
                                    if (once[0]) return true;
                                    once[0] = true;
                                    JSObject r = new JSObject(); r.put("ok", false); r.put("err", "MediaPlayer " + w + "/" + e);
                                    call.resolve(r);
                                    return true;
                                }
                            });
                            mp.setDataSource(p2);
                            mp.prepare();
                            mp.start();
                        } catch (Exception e) {
                            JSObject r = new JSObject(); r.put("ok", false); r.put("err", "播放异常 " + e);
                            call.resolve(r);
                        }
                    }
                });
            }
        }).start();
    }

    private final java.util.ArrayList<String> LOGS = new java.util.ArrayList<String>();
    private android.net.Uri LOG_URI = null;
    private void writeLogs() {
        try {
            android.content.ContentResolver cr = getContext().getContentResolver();
            android.net.Uri col = android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI;
            if (LOG_URI == null) {
                android.database.Cursor c = cr.query(col, new String[]{android.provider.MediaStore.MediaColumns._ID},
                    android.provider.MediaStore.MediaColumns.DISPLAY_NAME + "=?", new String[]{"ash_voice.log"}, null);
                if (c != null && c.moveToFirst()) {
                    LOG_URI = android.content.ContentUris.withAppendedId(col, c.getLong(0));
                }
                if (c != null) c.close();
                if (LOG_URI == null) {
                    android.content.ContentValues cv = new android.content.ContentValues();
                    cv.put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, "ash_voice.log");
                    cv.put(android.provider.MediaStore.MediaColumns.MIME_TYPE, "text/plain");
                    cv.put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH, android.os.Environment.DIRECTORY_DOWNLOADS);
                    LOG_URI = cr.insert(col, cv);
                }
            }
            if (LOG_URI == null) return;
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < LOGS.size(); i++) sb.append(LOGS.get(i)).append("\n");
            java.io.OutputStream os = cr.openOutputStream(LOG_URI, "rwt");
            if (os == null) return;
            os.write(sb.toString().getBytes("UTF-8"));
            os.flush();
            os.close();
        } catch (Exception e) {
            try {
                java.io.File d = getContext().getExternalFilesDir(null);
                java.io.FileWriter w = new java.io.FileWriter(new java.io.File(d, "ash_voice.log"), true);
                w.write("LOGWRITE_ERR " + e + "\n");
                w.close();
            } catch (Exception ignored) {}
        }
    }
    @PluginMethod
    public void logTo(final PluginCall call) {
        final String line = call.getString("line", "");
        android.util.Log.i("ASHVOICE", line == null ? "null" : line);
        LOGS.add(new java.text.SimpleDateFormat("HH:mm:ss.SSS").format(new java.util.Date()) + " " + line);
        while (LOGS.size() > 3000) LOGS.remove(0);
        new Thread(new Runnable() {
            public void run() { writeLogs(); }
        }).start();
        JSObject r = new JSObject();
        r.put("ok", true);
        r.put("n", LOGS.size());
        call.resolve(r);
    }
    private android.media.AudioManager am() {
        return (android.media.AudioManager) getContext().getSystemService(android.content.Context.AUDIO_SERVICE);
    }
    @PluginMethod
    public void setAudioMode(final PluginCall call) {
        final String mode = call.getString("mode", "normal");
        getActivity().runOnUiThread(new Runnable() {
            public void run() {
                String msg = "";
                try {
                    android.media.AudioManager a = am();
                    if ("normal".equals(mode)) {
                        a.setMode(android.media.AudioManager.MODE_NORMAL);
                        a.setSpeakerphoneOn(true);
                        msg = "MODE_NORMAL + speakerphone";
                    } else {
                        a.setMode(android.media.AudioManager.MODE_IN_COMMUNICATION);
                        msg = "MODE_IN_COMMUNICATION";
                    }
                } catch (Exception e) {
                    msg = "ERR " + e;
                }
                JSObject r = new JSObject();
                r.put("ok", true);
                r.put("msg", msg);
                call.resolve(r);
            }
        });
    }
}
