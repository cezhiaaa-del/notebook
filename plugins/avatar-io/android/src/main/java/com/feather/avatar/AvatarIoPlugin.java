package com.feather.avatar;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.ImageDecoder;
import android.graphics.Matrix;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.util.Size;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.Date;
import java.util.Locale;

@CapacitorPlugin(name = "AvatarIo")
public class AvatarIoPlugin extends Plugin {

    private static final String TAG = "AvatarIo";
    private static final int TARGET = 512;
    private static final int TARGET_PHOTO = 1080;
    private static final int THUMB = 128;
    private static final String LOG_PUBLIC = "/storage/emulated/0/Download/avatar.log";

    private String lastLogPath = LOG_PUBLIC;

    /* ---------------- 日志 ---------------- */
    private String ts() {
        return new SimpleDateFormat("MM-dd HH:mm:ss.SSS", Locale.US).format(new Date());
    }

    private void log(String step, String msg) {
        String line = ts() + " [" + step + "] " + msg + "\n";
        boolean ok = false;
        try {
            File f = new File(LOG_PUBLIC);
            File parent = f.getParentFile();
            if (parent != null && !parent.exists()) parent.mkdirs();
            FileOutputStream fos = new FileOutputStream(f, true);
            fos.write(line.getBytes("UTF-8"));
            fos.flush();
            fos.close();
            lastLogPath = LOG_PUBLIC;
            ok = true;
        } catch (Throwable t) {
            lastLogPath = "write failed: " + t.getClass().getSimpleName();
        }
        if (!ok) {
            try {
                File dir = getContext().getExternalFilesDir(null);
                if (dir == null) dir = getContext().getFilesDir();
                if (dir != null && !dir.exists()) dir.mkdirs();
                File f2 = new File(dir, "avatar.log");
                FileOutputStream fos2 = new FileOutputStream(f2, true);
                fos2.write(line.getBytes("UTF-8"));
                fos2.flush();
                fos2.close();
                lastLogPath = f2.getAbsolutePath();
            } catch (Throwable t2) {
                lastLogPath = "no writable log path";
            }
        }
    }

    private PluginCall fail(PluginCall call, String step, String msg, Throwable t) {
        String detail = msg;
        if (t != null) {
            detail += " | " + t.getClass().getSimpleName() + ": " + (t.getMessage() == null ? "(no message)" : t.getMessage());
        }
        log(step, "FAIL " + detail);
        call.reject("STEP=" + step + " | " + detail + " | LOG=" + lastLogPath);
        return call;
    }

    /* ---------------- 选图 ---------------- */
    @PluginMethod
    public void pick(PluginCall call) {
        log("pick", "open system photo picker");
        Intent i;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            i = new Intent("android.provider.action.PICK_IMAGES");
            i.setType("image/*");
        } else {
            i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType("image/*");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        }
        try {
            startActivityForResult(call, i, "pickResult");
        } catch (Throwable t) {
            fail(call, "pick", "cannot open picker", t);
        }
    }

    @ActivityCallback
    private void pickResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result == null) { fail(call, "pick", "no result", null); return; }
        if (result.getResultCode() != Activity.RESULT_OK) {
            log("pick", "cancelled resultCode=" + result.getResultCode());
            call.reject("cancelled");
            return;
        }
        Intent data = result.getData();
        if (data == null || data.getData() == null) { fail(call, "pick", "empty intent data", null); return; }
        final Uri uri = data.getData();
        final String name = queryName(uri);
        log("pick", "uri=" + uri + " name=" + name);
        final PluginCall c0 = call;
        new Thread(new Runnable() {
            public void run() {
                try {
                    Bitmap bm = decode(uri, TARGET);
                    if (bm == null) throw new IllegalStateException("decode returned null");
                    bm = rotate(bm, readOrientation(uri));
                    Bitmap small = scaleTo(bm, TARGET);
                    log("scale", small.getWidth() + "x" + small.getHeight());
                    File out = saveJpg(small, null);
                    log("save", out.getAbsolutePath() + " " + out.length() + "B");
                    String b64 = readBase64(out);
                    log("read", "base64 chars=" + b64.length());
                    JSObject r = new JSObject();
                    r.put("file", out.getName());
                    r.put("dataUrl", "data:image/jpeg;base64," + b64);
                    r.put("w", small.getWidth());
                    r.put("h", small.getHeight());
                    r.put("bytes", out.length());
                    r.put("log", lastLogPath);
                    c0.resolve(r);
                } catch (Throwable t) {
                    fail(c0, "decode", "failed on " + name, t);
                }
            }
        }).start();
    }

    /* ---------------- 聊天图片：原生大图解码/压缩 ---------------- */
    @PluginMethod
    public void pickPhoto(PluginCall call) {
        log("pickPhoto", "open system photo picker");
        Intent i;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            i = new Intent("android.provider.action.PICK_IMAGES");
            i.setType("image/*");
        } else {
            i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType("image/*");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        }
        try { startActivityForResult(call, i, "photoResult"); }
        catch (Throwable t) { fail(call, "pickPhoto", "cannot open picker", t); }
    }

    @ActivityCallback
    private void photoResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result == null) { fail(call, "pickPhoto", "no result", null); return; }
        if (result.getResultCode() != Activity.RESULT_OK) { call.reject("cancelled"); return; }
        Intent data = result.getData();
        if (data == null || data.getData() == null) { fail(call, "pickPhoto", "empty intent data", null); return; }
        final Uri uri = data.getData();
        final String name = queryName(uri);
        final PluginCall c0 = call;
        new Thread(new Runnable() {
            public void run() {
                try {
                    Bitmap bm = decode(uri, TARGET_PHOTO);
                    if (bm == null) throw new IllegalStateException("decode returned null");
                    bm = rotate(bm, readOrientation(uri));
                    Bitmap out = scaleTo(bm, TARGET_PHOTO);
                    ByteArrayOutputStream bos = new ByteArrayOutputStream();
                    boolean ok = out.compress(Bitmap.CompressFormat.JPEG, 72, bos);
                    if (!ok) throw new IllegalStateException("compress returned false");
                    byte[] bytes = bos.toByteArray();
                    int ow = out.getWidth(), oh = out.getHeight();
                    log("photo", name + " -> " + ow + "x" + oh + " " + bytes.length + "B");
                    if (out != bm) out.recycle();
                    bm.recycle();
                    JSObject r = new JSObject();
                    r.put("dataUrl", "data:image/jpeg;base64," + Base64.encodeToString(bytes, Base64.NO_WRAP));
                    r.put("w", ow);
                    r.put("h", oh);
                    r.put("bytes", bytes.length);
                    r.put("name", name);
                    c0.resolve(r);
                } catch (Throwable t) {
                    fail(c0, "pickPhoto", "failed on " + name, t);
                }
            }
        }).start();
    }

    /* ---------------- 解码 ---------------- */
    private String queryName(Uri uri) {
        String n = "(unknown)";
        try (android.database.Cursor c = getContext().getContentResolver().query(uri, null, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                int idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) n = c.getString(idx);
            }
        } catch (Throwable t) {
            log("pick", "queryName failed: " + t);
        }
        return n;
    }

    private Bitmap decode(Uri uri, int target) throws Exception {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= 28) {
            try {
                final int[] hdr = new int[2];
                ImageDecoder.Source src = ImageDecoder.createSource(ctx.getContentResolver(), uri);
                Bitmap bm = ImageDecoder.decodeBitmap(src, new ImageDecoder.OnHeaderDecodedListener() {
                    public void onHeaderDecoded(ImageDecoder dec, ImageDecoder.ImageInfo info, ImageDecoder.Source s) {
                        Size sz = info.getSize();
                        hdr[0] = sz.getWidth();
                        hdr[1] = sz.getHeight();
                        int mx = Math.max(sz.getWidth(), sz.getHeight());
                        int sample = 1;
                        while (mx / sample > target * 2) sample *= 2;
                        dec.setTargetSampleSize(sample);
                    }
                });
                log("decode", "ImageDecoder ok header=" + hdr[0] + "x" + hdr[1]);
                if (bm != null) return bm;
                log("decode", "ImageDecoder returned null, fallback");
            } catch (Throwable t) {
                log("decode", "ImageDecoder failed: " + t.getClass().getSimpleName() + ": " + t.getMessage());
            }
        }
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        try (InputStream is = ctx.getContentResolver().openInputStream(uri)) {
            BitmapFactory.decodeStream(is, null, o);
        }
        log("decode", "bounds " + o.outWidth + "x" + o.outHeight + " mime=" + o.outMimeType);
        if (o.outWidth <= 0 || o.outHeight <= 0) {
            throw new Exception("BitmapFactory cannot read bounds (unsupported or corrupt file)");
        }
        int sample = 1;
        int mx = Math.max(o.outWidth, o.outHeight);
        while (mx / sample > target * 2) sample *= 2;
        BitmapFactory.Options o2 = new BitmapFactory.Options();
        o2.inSampleSize = sample;
        o2.inPreferredConfig = Bitmap.Config.ARGB_8888;
        Bitmap bm2;
        try (InputStream is = ctx.getContentResolver().openInputStream(uri)) {
            bm2 = BitmapFactory.decodeStream(is, null, o2);
        }
        if (bm2 == null) throw new Exception("BitmapFactory.decodeStream returned null (sample=" + sample + ")");
        log("decode", "BitmapFactory ok " + bm2.getWidth() + "x" + bm2.getHeight() + " sample=" + sample);
        return bm2;
    }

    private int readOrientation(Uri uri) {
        try (InputStream is = getContext().getContentResolver().openInputStream(uri)) {
            if (is == null) return 0;
            ExifInterface ex = new ExifInterface(is);
            int o = ex.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
            log("exif", "orientation=" + o);
            if (o == ExifInterface.ORIENTATION_ROTATE_90) return 90;
            if (o == ExifInterface.ORIENTATION_ROTATE_180) return 180;
            if (o == ExifInterface.ORIENTATION_ROTATE_270) return 270;
            return 0;
        } catch (Throwable t) {
            log("exif", "read failed: " + t.getClass().getSimpleName());
            return 0;
        }
    }

    private Bitmap rotate(Bitmap bm, int deg) {
        if (deg == 0) return bm;
        try {
            Matrix m = new Matrix();
            m.postRotate(deg);
            Bitmap out = Bitmap.createBitmap(bm, 0, 0, bm.getWidth(), bm.getHeight(), m, true);
            log("rotate", "rotated " + deg + "deg");
            return out == null ? bm : out;
        } catch (Throwable t) {
            log("rotate", "failed: " + t.getClass().getSimpleName());
            return bm;
        }
    }

    private Bitmap scaleTo(Bitmap bm, int target) {
        int w = bm.getWidth(), h = bm.getHeight();
        int mx = Math.max(w, h);
        if (mx <= target) return bm;
        float sc = (float) target / (float) mx;
        int nw = Math.max(1, Math.round(w * sc));
        int nh = Math.max(1, Math.round(h * sc));
        Bitmap out = Bitmap.createScaledBitmap(bm, nw, nh, true);
        log("scale", "resized " + w + "x" + h + " -> " + nw + "x" + nh);
        return out == null ? bm : out;
    }

    /* ---------------- 文件 ---------------- */
    private File avDir() {
        File dir = new File(getContext().getFilesDir(), "avatars");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    private File saveJpg(Bitmap bm, String name) throws Exception {
        File dir = avDir();
        if (name == null) name = System.currentTimeMillis() + ".jpg";
        File out = new File(dir, name);
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        boolean ok = bm.compress(Bitmap.CompressFormat.JPEG, 90, bos);
        if (!ok) throw new Exception("Bitmap.compress returned false");
        byte[] bytes = bos.toByteArray();
        FileOutputStream fos = new FileOutputStream(out);
        fos.write(bytes);
        fos.flush();
        fos.close();
        log("save", name + " " + bytes.length + "B ok=" + ok);
        return out;
    }

    private String readBase64(File f) throws Exception {
        java.io.FileInputStream fis = new java.io.FileInputStream(f);
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = fis.read(buf)) > 0) bos.write(buf, 0, n);
        fis.close();
        return Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP);
    }

    /* ---------------- 头像库 ---------------- */
    @PluginMethod
    public void list(PluginCall call) {
        JSArray arr = new JSArray();
        try {
            File dir = avDir();
            File[] fs = dir.listFiles();
            log("list", "dir=" + dir.getAbsolutePath() + " files=" + (fs == null ? 0 : fs.length));
            if (fs != null) {
                ArrayList<File> files = new ArrayList<File>();
                for (int i = 0; i < fs.length; i++) {
                    if (fs[i].isFile() && fs[i].getName().toLowerCase(Locale.US).endsWith(".jpg")) files.add(fs[i]);
                }
                java.util.Collections.sort(files, new Comparator<File>() {
                    public int compare(File a, File b) { return b.getName().compareTo(a.getName()); }
                });
                for (int i = 0; i < files.size(); i++) {
                    File f = files.get(i);
                    try {
                        BitmapFactory.Options o = new BitmapFactory.Options();
                        o.inJustDecodeBounds = true;
                        BitmapFactory.decodeFile(f.getAbsolutePath(), o);
                        int samp = 1;
                        int mx = Math.max(o.outWidth, o.outHeight);
                        while (mx / samp > THUMB * 2) samp *= 2;
                        BitmapFactory.Options o2 = new BitmapFactory.Options();
                        o2.inSampleSize = samp;
                        Bitmap bm = BitmapFactory.decodeFile(f.getAbsolutePath(), o2);
                        if (bm == null) continue;
                        bm = scaleTo(bm, THUMB);
                        ByteArrayOutputStream bos = new ByteArrayOutputStream();
                        bm.compress(Bitmap.CompressFormat.JPEG, 80, bos);
                        String b64 = Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP);
                        JSObject it = new JSObject();
                        it.put("file", f.getName());
                        it.put("bytes", f.length());
                        it.put("ts", f.lastModified());
                        it.put("dataUrl", "data:image/jpeg;base64," + b64);
                        arr.put(it);
                    } catch (Throwable t) {
                        log("list", "skip " + f.getName() + ": " + t.getClass().getSimpleName());
                    }
                }
            }
            JSObject r = new JSObject();
            r.put("items", arr);
            r.put("log", lastLogPath);
            call.resolve(r);
        } catch (Throwable t) {
            fail(call, "list", "cannot list avatars", t);
        }
    }

    @PluginMethod
    public void read(PluginCall call) {
        String name = call.getString("file");
        if (name == null || name.length() == 0) { fail(call, "read", "missing file", null); return; }
        try {
            File f = new File(avDir(), name);
            if (!f.exists()) throw new Exception("not found: " + f.getAbsolutePath());
            String b64 = readBase64(f);
            log("read", name + " -> " + b64.length() + " chars");
            JSObject r = new JSObject();
            r.put("file", name);
            r.put("dataUrl", "data:image/jpeg;base64," + b64);
            r.put("bytes", f.length());
            r.put("log", lastLogPath);
            call.resolve(r);
        } catch (Throwable t) {
            fail(call, "read", "cannot read avatar", t);
        }
    }

    @PluginMethod
    public void remove(PluginCall call) {
        String name = call.getString("file");
        if (name == null || name.length() == 0) { fail(call, "remove", "missing file", null); return; }
        try {
            File f = new File(avDir(), name);
            boolean ok = f.exists() && f.delete();
            log("remove", name + " ok=" + ok);
            JSObject r = new JSObject();
            r.put("ok", ok);
            r.put("log", lastLogPath);
            call.resolve(r);
        } catch (Throwable t) {
            fail(call, "remove", "cannot delete", t);
        }
    }

    @PluginMethod
    public void logPath(PluginCall call) {
        JSObject r = new JSObject();
        r.put("path", lastLogPath);
        r.put("public", lastLogPath.equals(LOG_PUBLIC));
        call.resolve(r);
    }

    @PluginMethod
    public void ping(PluginCall call) {
        log("ping", "plugin alive, sdk=" + Build.VERSION.SDK_INT);
        JSObject r = new JSObject();
        r.put("ok", true);
        r.put("log", lastLogPath);
        r.put("dir", avDir().getAbsolutePath());
        call.resolve(r);
    }
}
