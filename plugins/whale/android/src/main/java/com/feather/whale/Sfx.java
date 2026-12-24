package com.feather.whale;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.SoundPool;

import java.util.HashMap;

/* 音效：SoundPool 预加载，低延迟；遵守系统静音；自适应音量 */
public class Sfx {

    private SoundPool pool;
    private final HashMap<String, Integer> ids = new HashMap<>();
    private final Context ctx;
    boolean on = true;
    float vol = 0.7f;

    Sfx(Context c) {
        ctx = c;
        try {
            AudioAttributes at = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build();
            pool = new SoundPool.Builder().setMaxStreams(4).setAudioAttributes(at).build();
        } catch (Throwable e) {
            pool = null;
            return;
        }
        load("tap_bo", "public/whale/sfx/单击_啵.wav");
        load("tap_ding", "public/whale/sfx/单击_叮.wav");
        load("open", "public/whale/sfx/长按_气泡展开.wav");
        load("pick", "public/whale/sfx/选择_滴.wav");
        load("hangup", "public/whale/sfx/挂断.wav");
    }

    private void load(String key, String path) {
        try {
            /* 先拷到缓存目录，再用文件路径加载：assets 里的 wav 可能被压缩，openFd 会失败 */
            String name = path.substring(path.lastIndexOf('/') + 1);
            java.io.File f = new java.io.File(ctx.getCacheDir(), "whale_" + name);
            if (!f.exists() || f.length() == 0) {
                java.io.InputStream is = ctx.getAssets().open(path);
                java.io.FileOutputStream out = new java.io.FileOutputStream(f);
                byte[] buf = new byte[8192];
                int n;
                while ((n = is.read(buf)) > 0) out.write(buf, 0, n);
                out.close();
                is.close();
            }
            int id = pool.load(f.getAbsolutePath(), 1);
            ids.put(key, id);
        } catch (Throwable ignored) {}
    }

    private boolean muted() {
        try {
            AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return false;
            if (am.getRingerMode() != AudioManager.RINGER_MODE_NORMAL) return true;
            return am.getStreamVolume(AudioManager.STREAM_MUSIC) == 0;
        } catch (Throwable e) {
            return false;
        }
    }

    void play(String key) {
        if (!on || pool == null || muted()) return;
        Integer id = ids.get(key);
        if (id == null || id <= 0) return;
        try {
            pool.play(id, vol, vol, 1, 0, 1f);
        } catch (Throwable ignored) {}
    }

    void release() {
        try { if (pool != null) pool.release(); } catch (Throwable ignored) {}
        pool = null;
    }
}