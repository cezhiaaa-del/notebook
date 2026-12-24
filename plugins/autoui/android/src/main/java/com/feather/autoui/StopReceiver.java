package com.feather.autoui;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

/** 通知栏上的「紧急停止」：点了就把服务置为停止状态 */
public class StopReceiver extends BroadcastReceiver {

    public static final String ACTION_STOP = "com.feather.autoui.STOP";
    public static final String CH_ID = "autoui";

    @Override
    public void onReceive(Context ctx, Intent intent) {
        AutoUiService.STOPPED = true;
        AutoUiService svc = AutoUiService.get();
        if (svc != null) svc.log("通知栏：紧急停止");
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(1001);
        } catch (Throwable ignored) {
        }
    }

    /** 建一条常驻通知，带「紧急停止」按钮 */
    public static void show(Context ctx, String title, String text) {
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel ch = new NotificationChannel(CH_ID, "手机操作", NotificationManager.IMPORTANCE_LOW);
                ch.setShowBadge(false);
                nm.createNotificationChannel(ch);
            }
            Intent it = new Intent(ctx, StopReceiver.class);
            it.setAction(ACTION_STOP);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
            PendingIntent pi = PendingIntent.getBroadcast(ctx, 7, it, flags);

            Notification.Builder b;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                b = new Notification.Builder(ctx, CH_ID);
            } else {
                b = new Notification.Builder(ctx);
            }
            b.setContentTitle(title)
                    .setContentText(text)
                    .setSmallIcon(android.R.drawable.ic_menu_compass)
                    .setOngoing(true)
                    .addAction(new Notification.Action.Builder(null, "紧急停止", pi).build());
            nm.notify(1001, b.build());
        } catch (Throwable ignored) {
        }
    }
}