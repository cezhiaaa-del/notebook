package com.feather.voicestream;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.AudioTrack;
import android.media.MediaRecorder;
import android.media.audiofx.AcousticEchoCanceler;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * 最小验证：外放播一段自己的声音，同时用 VOICE_COMMUNICATION 的麦克风录，
 * 比较「开 AEC」和「关 AEC」两种情况下麦克风收到多少（rms）。
 */
public class AecProbe {

    private static final String TAG = "AecProbe";
    private static final int SR = 16000;

    private static volatile AudioRecord gRec;
    private static volatile AudioTrack gTrk;

    private static byte[] tonePcm(int ms) {
        int n = SR * ms / 1000;
        byte[] out = new byte[n * 2];
        for (int i = 0; i < n; i++) {
            double t = i / (double) SR;
            double env = 0.6 + 0.4 * Math.sin(2 * Math.PI * 3.0 * t);
            double v = Math.sin(2 * Math.PI * 220 * t) * 0.5
                    + Math.sin(2 * Math.PI * 520 * t) * 0.3
                    + Math.sin(2 * Math.PI * 1100 * t) * 0.2;
            short s = (short) (v * env * 14000);
            out[i * 2] = (byte) (s & 0xff);
            out[i * 2 + 1] = (byte) ((s >> 8) & 0xff);
        }
        return out;
    }

    private static double rms(byte[] pcm, int len) {
        long sum = 0;
        int n = len / 2;
        for (int i = 0; i < n; i++) {
            short s = (short) ((pcm[i * 2] & 0xff) | (pcm[i * 2 + 1] << 8));
            sum += (long) s * s;
        }
        if (n == 0) return 0;
        return Math.sqrt(sum / (double) n) / 32768.0;
    }

    private static JSONArray runPassBody(boolean useAec, int ms) throws Exception {
        int bufBytes = AudioRecord.getMinBufferSize(SR, AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT) * 2;
        AudioRecord rec = new AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION,
                SR, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, Math.max(bufBytes, 4096));
        gRec = rec;
        if (rec.getState() != AudioRecord.STATE_INITIALIZED) {
            throw new IllegalStateException("AudioRecord state=" + rec.getState());
        }
        AcousticEchoCanceler aec = null;
        if (useAec && AcousticEchoCanceler.isAvailable()) {
            aec = AcousticEchoCanceler.create(rec.getAudioSessionId());
            if (aec != null) aec.setEnabled(true);
        }

        AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build();
        int trkBuf = AudioTrack.getMinBufferSize(SR, AudioFormat.CHANNEL_OUT_MONO,
                AudioFormat.ENCODING_PCM_16BIT) * 2;
        AudioTrack trk = new AudioTrack.Builder()
                .setAudioAttributes(attrs)
                .setAudioFormat(new AudioFormat.Builder()
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setSampleRate(SR)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                        .build())
                .setBufferSizeInBytes(Math.max(trkBuf, 8192))
                .setTransferMode(AudioTrack.MODE_STREAM)
                .build();
        gTrk = trk;

        byte[] tone = tonePcm(ms);
        rec.startRecording();
        trk.play();

        JSONArray out = new JSONArray();
        int winBytes = SR * 2 / 10;      /* 100ms */
        byte[] rb = new byte[winBytes];
        int toneOff = 0;
        int windows = ms / 100;
        for (int w = 0; w < windows; w++) {
            if (w >= 2 && toneOff < tone.length) {
                int n = Math.min(winBytes, tone.length - toneOff);
                trk.write(tone, toneOff, n);
                toneOff += n;
            }
            int got = 0;
            while (got < winBytes) {
                int r = rec.read(rb, got, winBytes - got);
                if (r <= 0) break;
                got += r;
            }
            if (got <= 0) { out.put(0); continue; }
            out.put(Math.round(rms(rb, got) * 10000) / 10000.0);
        }

        try { trk.stop(); } catch (Throwable ignored) {}
        try { trk.release(); } catch (Throwable ignored) {}
        try { rec.stop(); } catch (Throwable ignored) {}
        try { rec.release(); } catch (Throwable ignored) {}
        if (aec != null) { try { aec.setEnabled(false); aec.release(); } catch (Throwable ignored) {} }
        gRec = null; gTrk = null;
        return out;
    }

    private static JSONArray runPass(final boolean useAec, final int ms, long timeoutMs) throws Exception {
        final Object lock = new Object();
        final JSONArray[] holder = new JSONArray[1];
        final Throwable[] err = new Throwable[1];
        Thread t = new Thread(new Runnable() {
            public void run() {
                try {
                    JSONArray res = runPassBody(useAec, ms);
                    synchronized (lock) { holder[0] = res; }
                } catch (Throwable e) {
                    synchronized (lock) { err[0] = e; }
                }
            }
        });
        t.start();
        t.join(timeoutMs);
        if (t.isAlive()) {
            /* 卡住了：强制释放录音，让 read 返回，别把麦克风占死 */
            try { if (gTrk != null) gTrk.release(); } catch (Throwable ignored) {}
            try { if (gRec != null) { gRec.stop(); gRec.release(); } } catch (Throwable ignored) {}
            gRec = null; gTrk = null;
            throw new IllegalStateException("超时 " + timeoutMs + "ms（可能麦克风被占用）");
        }
        synchronized (lock) {
            if (err[0] != null) throw new Exception(err[0].getClass().getSimpleName() + ": " + err[0].getMessage());
            return holder[0] == null ? new JSONArray() : holder[0];
        }
    }

    public static JSONObject probe(Context ctx, int ms) {
        JSONObject r = new JSONObject();
        AudioManager am = null;
        int oldMode = -1;
        boolean oldSpk = false;
        try {
            am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
            oldMode = am.getMode();
            oldSpk = am.isSpeakerphoneOn();
            am.setMode(AudioManager.MODE_IN_COMMUNICATION);
            am.setSpeakerphoneOn(true);
            r.put("aecAvailable", AcousticEchoCanceler.isAvailable());
            Thread.sleep(300);
            JSONArray off = runPass(false, ms, ms + 4000L);
            Thread.sleep(300);
            JSONArray on = runPass(true, ms, ms + 4000L);
            r.put("off", off);
            r.put("on", on);
            r.put("ms", ms);
            r.put("ok", true);
        } catch (Throwable t) {
            Log.e(TAG, "probe failed", t);
            try { r.put("ok", false); r.put("error", t.getClass().getSimpleName() + ": " + t.getMessage()); } catch (Throwable ignored) {}
        } finally {
            if (am != null) {
                try { am.setMode(oldMode < 0 ? AudioManager.MODE_NORMAL : oldMode); } catch (Throwable ignored) {}
                try { am.setSpeakerphoneOn(oldSpk); } catch (Throwable ignored) {}
            }
        }
        return r;
    }
}