package com.feather.voicestream;

import android.os.Build;
import android.util.Base64;
import android.util.Log;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.zip.GZIPInputStream;
import java.util.zip.GZIPOutputStream;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;
import okio.ByteString;

/**
 * VoiceStream - native WebSocket bridge for Lunelay.
 *
 * 浏览器的 WebSocket 不能自定义 header，火山流式识别握手要带
 * X-Api-Key / X-Api-Resource-Id，所以只能走原生这一层。
 *
 * 现已支持火山「流式语音识别 2.0」（volc.seedasr.sauc.duration）：
 *   asrStart() 开一路会话；asrAudio() 推 16k/16bit/单声道 PCM（base64）；
 *   asrStop() 收尾等最后结果。结果以 asr 事件回 JS：{ text, final }
 */
@CapacitorPlugin(name = "VoiceStream")
public class VoiceStreamPlugin extends Plugin {

    private static final String TAG = "VoiceStream";
    private static final String VERSION = "1.2.0";
    private static final String DEFAULT_URL = "wss://openspeech.bytedance.com/api/v3/sauc/bigmodel";
    private static final String DEFAULT_RID = "volc.seedasr.sauc.duration";

    private OkHttpClient http;

    private WebSocket asrWs;
    private String asrText = "";
    private volatile boolean asrReady = false;
    private final AtomicBoolean asrClosing = new AtomicBoolean(false);

    @Override
    public void load() {
        http = new OkHttpClient.Builder()
                .connectTimeout(15, TimeUnit.SECONDS)
                .readTimeout(0, TimeUnit.MILLISECONDS)
                .writeTimeout(0, TimeUnit.MILLISECONDS)
                .pingInterval(20, TimeUnit.SECONDS)
                .build();
        Log.i(TAG, "LOADED version=" + VERSION + " sdk=" + Build.VERSION.SDK_INT + " model=" + Build.MODEL);
    }

    @PluginMethod
    public void ping(PluginCall call) {
        JSObject r = new JSObject();
        r.put("ok", true);
        r.put("plugin", "VoiceStream");
        r.put("version", VERSION);
        r.put("sdk", Build.VERSION.SDK_INT);
        r.put("okhttp", "4.12.0");
        call.resolve(r);
    }

    /* ==================== 火山流式识别 ==================== */

    @PluginMethod
    public void aecProbe(final PluginCall call) {
        final int ms = call.getInt("ms", 3000);
        new Thread(new Runnable() {
            public void run() {
                org.json.JSONObject r = AecProbe.probe(getContext(), ms);
                try {
                    call.resolve(new JSObject(r.toString()));
                } catch (Throwable t) {
                    call.reject("probe json: " + t);
                }
            }
        }).start();
    }

    @PluginMethod
    public void asrStart(final PluginCall call) {
        if (http == null) { call.reject("plugin not loaded"); return; }
        final String key = call.getString("key", "");
        if (key == null || key.length() < 8) { call.reject("没有 API Key"); return; }
        final String url = call.getString("url", DEFAULT_URL);
        final String rid = call.getString("resource", DEFAULT_RID);
        final int rate = call.getInt("rate", 16000);

        closeAsr();
        asrText = "";
        asrReady = false;
        asrClosing.set(false);

        Request req = new Request.Builder()
                .url(url)
                .addHeader("X-Api-Key", key)
                .addHeader("X-Api-Resource-Id", rid)
                .addHeader("X-Api-Connect-Id", UUID.randomUUID().toString())
                .addHeader("User-Agent", "Lunelay/" + VERSION)
                .build();

        final long t0 = System.currentTimeMillis();
        http.newWebSocket(req, new WebSocketListener() {
            @Override
            public void onOpen(WebSocket ws, Response response) {
                asrWs = ws;
                asrReady = true;
                long ms = System.currentTimeMillis() - t0;
                Log.i(TAG, "asr ws open in " + ms + "ms rid=" + rid);
                try {
                    JSONObject req2 = new JSONObject();
                    JSONObject user = new JSONObject();
                    user.put("uid", "lunelay");
                    req2.put("user", user);
                    JSONObject audio = new JSONObject();
                    audio.put("format", "pcm");
                    audio.put("codec", "raw");
                    audio.put("rate", rate);
                    audio.put("bits", 16);
                    audio.put("channel", 1);
                    req2.put("audio", audio);
                    JSONObject rq = new JSONObject();
                    rq.put("model_name", "bigmodel");
                    rq.put("enable_itn", true);
                    rq.put("enable_punc", true);
                    rq.put("enable_ddc", true);
                    rq.put("show_utterances", true);
                    rq.put("result_type", "full");
                    rq.put("end_window_size", 600);
                    req2.put("request", rq);
                    ws.send(ByteString.of(frame(0x1, 0x0, 0x1, 0x1,
                            gzip(req2.toString().getBytes(StandardCharsets.UTF_8)))));
                } catch (Throwable t) {
                    Log.e(TAG, "handshake build failed " + t);
                }
                JSObject r = new JSObject();
                r.put("ok", true);
                r.put("establishMs", ms);
                call.resolve(r);
            }

            @Override
            public void onMessage(WebSocket ws, ByteString bytes) {
                try {
                    String body = parseFrame(bytes.toByteArray());
                    if (body == null || body.isEmpty()) return;
                    JSONObject o = new JSONObject(body);
                    int code = o.optInt("code", 0);
                    if (code != 0 && code != 20000000) {
                        Log.w(TAG, "asr code=" + code + " msg=" + o.optString("message"));
                        return;
                    }
                    String text = "";
                    boolean definite = false;
                    Object res = o.opt("result");
                    if (res instanceof JSONObject) {
                        JSONObject rj = (JSONObject) res;
                        JSONArray ut = rj.optJSONArray("utterances");
                        if (ut != null && ut.length() > 0) {
                            StringBuilder sb = new StringBuilder();
                            for (int i = 0; i < ut.length(); i++) {
                                JSONObject u = ut.optJSONObject(i);
                                if (u == null) continue;
                                sb.append(u.optString("text", ""));
                                if (u.optBoolean("definite", false)) definite = true;
                            }
                            text = sb.toString();
                        }
                        if (text.isEmpty()) text = rj.optString("text", "");
                    } else if (res instanceof JSONArray) {
                        JSONArray arr = (JSONArray) res;
                        StringBuilder sb = new StringBuilder();
                        for (int i = 0; i < arr.length(); i++) {
                            JSONObject rj = arr.optJSONObject(i);
                            if (rj == null) continue;
                            sb.append(rj.optString("text", ""));
                        }
                        text = sb.toString();
                    }
                    if (text == null) text = "";
                    text = text.trim();
                    if (text.equals(asrText) && !definite) return;
                    asrText = text;
                    emit(text, definite || asrClosing.get());
                } catch (Throwable t) {
                    Log.e(TAG, "parse failed " + t);
                }
            }

            @Override
            public void onFailure(WebSocket ws, Throwable t, Response response) {
                String detail = t == null ? "unknown" : t.getClass().getSimpleName() + ": " + t.getMessage();
                if (response != null) detail += " http=" + response.code();
                Log.e(TAG, "asr ws failure " + detail);
                asrReady = false;
                JSObject o = new JSObject();
                o.put("text", "");
                o.put("final", true);
                o.put("error", detail);
                notifyListeners("asr", o);
            }

            @Override
            public void onClosed(WebSocket ws, int code, String reason) {
                asrReady = false;
                Log.i(TAG, "asr ws closed code=" + code + " reason=" + reason);
            }
        });
    }

    @PluginMethod
    public void asrAudio(PluginCall call) {
        if (asrWs == null || !asrReady) { call.resolve(); return; }
        String b64 = call.getString("b64", "");
        if (b64 == null || b64.isEmpty()) { call.resolve(); return; }
        try {
            byte[] pcm = Base64.decode(b64, Base64.NO_WRAP);
            asrWs.send(ByteString.of(frame(0x2, 0x0, 0x0, 0x0, pcm)));
        } catch (Throwable t) {
            Log.e(TAG, "audio send failed " + t);
        }
        call.resolve();
    }

    @PluginMethod
    public void asrStop(PluginCall call) {
        if (asrWs != null) {
            try {
                asrWs.send(ByteString.of(frame(0x2, 0x2, 0x0, 0x0, new byte[0])));
            } catch (Throwable t) {
                Log.e(TAG, "stop send failed " + t);
            }
        }
        asrClosing.set(true);
        JSObject r = new JSObject();
        r.put("ok", true);
        r.put("text", asrText);
        call.resolve(r);
    }

    @PluginMethod
    public void asrClose(PluginCall call) {
        closeAsr();
        call.resolve();
    }

    private void closeAsr() {
        try {
            if (asrWs != null) asrWs.close(1000, "bye");
        } catch (Throwable ignored) {}
        asrWs = null;
        asrReady = false;
    }

    private void emit(String text, boolean fin) {
        JSObject o = new JSObject();
        o.put("text", text == null ? "" : text);
        o.put("final", fin);
        notifyListeners("asr", o);
    }

    /* ---------- 火山二进制协议 ---------- */
    private byte[] frame(int type, int flags, int seri, int comp, byte[] payload) {
        int n = payload == null ? 0 : payload.length;
        ByteBuffer bb = ByteBuffer.allocate(8 + n);
        bb.put((byte) 0x11);
        bb.put((byte) ((type << 4) | (flags & 0x0f)));
        bb.put((byte) ((seri << 4) | (comp & 0x0f)));
        bb.put((byte) 0x00);
        bb.putInt(n);
        if (n > 0) bb.put(payload);
        return bb.array();
    }

    private String parseFrame(byte[] res) {
        if (res == null || res.length < 4) return null;
        int headerSize = (res[0] & 0x0f) * 4;
        int msgType = (res[1] >> 4) & 0x0f;
        int comp = res[2] & 0x0f;
        int off = headerSize;
        if (msgType == 0x9) off += 4;   /* 带 sequence 的响应 */
        if (res.length < off + 4) return null;
        int size = ByteBuffer.wrap(res, off, 4).getInt();
        off += 4;
        if (size <= 0 || res.length < off + size) return null;
        byte[] body = new byte[size];
        System.arraycopy(res, off, body, 0, size);
        if (comp == 1) body = gunzip(body);
        return body == null ? null : new String(body, StandardCharsets.UTF_8);
    }

    private byte[] gzip(byte[] in) {
        try {
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            GZIPOutputStream gz = new GZIPOutputStream(bo);
            gz.write(in);
            gz.close();
            return bo.toByteArray();
        } catch (Throwable t) {
            return in;
        }
    }

    private byte[] gunzip(byte[] in) {
        try {
            GZIPInputStream gi = new GZIPInputStream(new ByteArrayInputStream(in));
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int r;
            while ((r = gi.read(buf)) > 0) bo.write(buf, 0, r);
            gi.close();
            return bo.toByteArray();
        } catch (Throwable t) {
            Log.e(TAG, "gunzip failed " + t);
            return null;
        }
    }
}