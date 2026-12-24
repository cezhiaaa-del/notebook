package com.feather.notifyio;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Build;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "NotifyIo")
public class NotifyIoPlugin extends Plugin {
    static final String CH = "chat_message";
    static final int REQ = 9123;

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (nm.getNotificationChannel(CH) == null) {
            NotificationChannel ch = new NotificationChannel(CH, "消息通知", NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("对方发来的消息");
            ch.enableVibration(true);
            ch.setShowBadge(true);
            ch.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
            nm.createNotificationChannel(ch);
        }
    }

    private boolean granted() {
        if (Build.VERSION.SDK_INT < 33) return true;
        return getContext().checkSelfPermission("android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED;
    }

    @PluginMethod
    public void checkPermission(PluginCall call) {
        JSObject r = new JSObject();
        r.put("granted", granted());
        call.resolve(r);
    }

    @PluginMethod
    public void requestPermission(PluginCall call) {
        JSObject r = new JSObject();
        if (granted()) { r.put("granted", true); call.resolve(r); return; }
        Activity a = getActivity();
        if (a != null) {
            try { a.requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, REQ); } catch (Throwable ignored) {}
        }
        r.put("granted", false);
        r.put("asked", true);
        call.resolve(r);
    }

    @PluginMethod
    public void notify(PluginCall call) {
        try {
            ensureChannel();
            int id = call.getInt("id", 9801);
            String title = call.getString("title", "消息");
            String body = call.getString("body", "");
            String avatar = call.getString("avatar", "");
            if (!granted()) { call.resolve(); return; }
            Context ctx = getContext();
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) { call.resolve(); return; }
            Notification.Builder b;
            if (Build.VERSION.SDK_INT >= 26) b = new Notification.Builder(ctx, CH);
            else b = new Notification.Builder(ctx);
            Intent open = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
            if (open != null) {
                open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                open.putExtra("openPage", "chat");
            }
            PendingIntent pi = PendingIntent.getActivity(ctx, id, open,
                    Build.VERSION.SDK_INT >= 23 ? (PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE) : PendingIntent.FLAG_UPDATE_CURRENT);
            b.setSmallIcon(android.R.drawable.ic_dialog_email)
                    .setContentTitle(title == null ? "消息" : title)
                    .setContentText(body == null ? "" : body)
                    .setStyle(new Notification.BigTextStyle().bigText(body == null ? "" : body))
                    .setAutoCancel(true)
                    .setOnlyAlertOnce(false)
                    .setPriority(Notification.PRIORITY_HIGH)
                    .setCategory(Notification.CATEGORY_MESSAGE)
                    .setWhen(System.currentTimeMillis())
                    .setShowWhen(true)
                    .setContentIntent(pi);
            if (avatar != null && avatar.length() > 100) {
                try {
                    String b64 = avatar;
                    int ci = b64.indexOf(',');
                    if (b64.startsWith("data:") && ci > 0) b64 = b64.substring(ci + 1);
                    byte[] raw = Base64.decode(b64, Base64.DEFAULT);
                    Bitmap bm = BitmapFactory.decodeByteArray(raw, 0, raw.length);
                    if (bm != null) {
                        int w = bm.getWidth(), h = bm.getHeight();
                        int s = Math.min(w, h);
                        Bitmap sq = Bitmap.createBitmap(bm, (w - s) / 2, (h - s) / 2, s, s);
                        Bitmap big = Bitmap.createScaledBitmap(sq, 128, 128, true);
                        b.setLargeIcon(big);
                    }
                } catch (Throwable ignored) {}
            }
            nm.notify(id, b.build());
        } catch (Throwable ignored) {}
        call.resolve();
    }

    @PluginMethod
    public void getLaunchAction(PluginCall call) {
        JSObject r = new JSObject();
        r.put("page", "");
        try {
            Activity a = getActivity();
            if (a != null) {
                Intent it = a.getIntent();
                if (it != null) {
                    String p = it.getStringExtra("openPage");
                    if (p != null && p.length() > 0) {
                        r.put("page", p);
                        it.removeExtra("openPage");
                    }
                }
            }
        } catch (Throwable ignored) {}
        call.resolve(r);
    }
}
