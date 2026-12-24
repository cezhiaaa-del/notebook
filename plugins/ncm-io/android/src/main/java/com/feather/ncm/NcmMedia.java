package com.feather.ncm;

import android.content.ComponentName;
import android.content.Context;
import android.graphics.Bitmap;
import android.media.MediaMetadata;
import android.media.session.MediaController;
import android.media.session.MediaSessionManager;
import android.media.session.PlaybackState;
import android.provider.Settings;
import android.util.Base64;

import com.getcapacitor.JSObject;

import java.io.ByteArrayOutputStream;
import java.util.List;

public class NcmMedia {

    public static boolean permitted(Context ctx) {
        try {
            String flat = Settings.Secure.getString(ctx.getContentResolver(), "enabled_notification_listeners");
            if (flat == null) return false;
            return flat.contains(ctx.getPackageName());
        } catch (Exception e) {
            return false;
        }
    }

    public static MediaController pick(Context ctx) {
        try {
            MediaSessionManager msm = (MediaSessionManager) ctx.getSystemService(Context.MEDIA_SESSION_SERVICE);
            if (msm == null) return null;
            ComponentName cn = new ComponentName(ctx, NcmNls.class);
            List<MediaController> list = msm.getActiveSessions(cn);
            if (list == null || list.isEmpty()) return null;
            MediaController best = null;
            for (int i = 0; i < list.size(); i++) {
                MediaController c = list.get(i);
                MediaMetadata md = c.getMetadata();
                if (md == null) continue;
                String t = md.getString(MediaMetadata.METADATA_KEY_TITLE);
                if (t == null || t.length() == 0) continue;
                PlaybackState ps = c.getPlaybackState();
                boolean playing = ps != null && ps.getState() == PlaybackState.STATE_PLAYING;
                if (playing) return c;
                if (best == null) best = c;
            }
            return best;
        } catch (Exception e) {
            return null;
        }
    }

    private static String b64(Bitmap bm) {
        if (bm == null) return "";
        try {
            int w = bm.getWidth(), h = bm.getHeight();
            int max = 320;
            if (w > max || h > max) {
                float sc = Math.min((float) max / w, (float) max / h);
                bm = Bitmap.createScaledBitmap(bm, Math.max(1, (int) (w * sc)), Math.max(1, (int) (h * sc)), true);
            }
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            bm.compress(Bitmap.CompressFormat.JPEG, 82, bo);
            return "data:image/jpeg;base64," + Base64.encodeToString(bo.toByteArray(), Base64.NO_WRAP);
        } catch (Exception e) {
            return "";
        }
    }

    public static JSObject now(Context ctx) {
        JSObject r = new JSObject();
        r.put("permitted", permitted(ctx));
        MediaController c = pick(ctx);
        if (c == null) {
            r.put("found", false);
            return r;
        }
        r.put("found", true);
        try {
            r.put("pkg", c.getPackageName());
        } catch (Exception e) {
            r.put("pkg", "");
        }
        MediaMetadata md = c.getMetadata();
        PlaybackState ps = c.getPlaybackState();
        String title = "", artist = "", album = "";
        long dur = 0;
        String art = "";
        if (md != null) {
            title = nz(md.getString(MediaMetadata.METADATA_KEY_TITLE));
            artist = nz(md.getString(MediaMetadata.METADATA_KEY_ARTIST));
            if (artist.length() == 0) artist = nz(md.getString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST));
            album = nz(md.getString(MediaMetadata.METADATA_KEY_ALBUM));
            dur = md.getLong(MediaMetadata.METADATA_KEY_DURATION);
            art = b64(md.getBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART));
            if (art.length() == 0) art = b64(md.getBitmap(MediaMetadata.METADATA_KEY_ART));
        }
        long pos = 0;
        boolean playing = false;
        float speed = 1f;
        if (ps != null) {
            pos = ps.getPosition();
            playing = ps.getState() == PlaybackState.STATE_PLAYING;
            speed = ps.getPlaybackSpeed();
        }
        r.put("title", title);
        r.put("artist", artist);
        r.put("album", album);
        r.put("duration", dur);
        r.put("position", pos);
        r.put("playing", playing);
        r.put("speed", speed);
        r.put("art", art);
        r.put("canNext", (ps != null && (ps.getActions() & PlaybackState.ACTION_SKIP_TO_NEXT) != 0));
        r.put("canPrev", (ps != null && (ps.getActions() & PlaybackState.ACTION_SKIP_TO_PREVIOUS) != 0));
        return r;
    }

    private static String nz(String v) {
        return v == null ? "" : v;
    }

    public static boolean ctrl(Context ctx, String action, long ms) {
        MediaController c = pick(ctx);
        if (c == null) return false;
        try {
            MediaController.TransportControls t = c.getTransportControls();
            if ("play".equals(action)) t.play();
            else if ("pause".equals(action)) t.pause();
            else if ("next".equals(action)) t.skipToNext();
            else if ("prev".equals(action)) t.skipToPrevious();
            else if ("seek".equals(action)) t.seekTo(ms);
            else if ("toggle".equals(action)) {
                PlaybackState ps = c.getPlaybackState();
                if (ps != null && ps.getState() == PlaybackState.STATE_PLAYING) t.pause();
                else t.play();
            } else return false;
            return true;
        } catch (Exception e) {
            return false;
        }
    }
}
