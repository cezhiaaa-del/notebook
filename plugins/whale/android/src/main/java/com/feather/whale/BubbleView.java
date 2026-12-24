package com.feather.whale;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Rect;

/* 说话气泡：九宫格拉伸 + 尾巴 + 文字，最近邻 */
public class BubbleView extends android.view.View {

    private final Bitmap body, tail;
    private final Paint p = new Paint(Paint.FILTER_BITMAP_FLAG);
    private final Paint tp = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Rect s = new Rect(), d = new Rect();
    private final String[] lines;
    private final int W, H, bubbleH, pad, lineH, tailH;

    static final int BASE = 144;
    static final int INSET = 24;
    static final int SCALE = 2;

    public BubbleView(Context c, Bitmap body, Bitmap tail, String text) {
        super(c);
        this.body = body;
        this.tail = tail;
        W = BASE * SCALE;
        pad = 20 * SCALE / 2;
        lineH = 17 * SCALE;
        tp.setTextSize(13 * SCALE);
        tp.setColor(0xFF2B2B2B);
        int maxW = W - pad * 2;
        java.util.ArrayList<String> out = new java.util.ArrayList<>();
        String t = text == null ? "" : text;
        StringBuilder cur = new StringBuilder();
        for (int i = 0; i < t.length(); i++) {
            char ch = t.charAt(i);
            if (ch == '\n') { out.add(cur.toString()); cur.setLength(0); continue; }
            cur.append(ch);
            if (tp.measureText(cur.toString()) > maxW) {
                cur.deleteCharAt(cur.length() - 1);
                out.add(cur.toString());
                cur.setLength(0);
                cur.append(ch);
            }
        }
        if (cur.length() > 0) out.add(cur.toString());
        lines = out.toArray(new String[0]);
        tailH = tail == null ? 0 : (int) (32 * SCALE * 0.55f);
        bubbleH = pad * 2 + Math.max(1, lines.length) * lineH;
        H = bubbleH + tailH;
        setLayerType(LAYER_TYPE_SOFTWARE, null);
    }

    public int width() { return W; }
    public int height() { return H; }

    private void nine(Canvas c, Rect dst) {
        if (body == null) return;
        int in = INSET, bw = body.getWidth(), bh = body.getHeight();
        int sx = dst.left, sy = dst.top, ex = dst.right, ey = dst.bottom;
        float kx = (ex - sx) / (float) (bw - in * 2);
        float ky = (ey - sy) / (float) (bh - in * 2);
        int dx1 = sx + in, dx2 = ex - in, dy1 = sy + in, dy2 = ey - in;
        s.set(0, 0, in, in);            d.set(sx, sy, dx1, dy1);      c.drawBitmap(body, s, d, p);
        s.set(bw - in, 0, bw, in);      d.set(dx2, sy, ex, dy1);      c.drawBitmap(body, s, d, p);
        s.set(0, bh - in, in, bh);      d.set(sx, dy2, dx1, ey);      c.drawBitmap(body, s, d, p);
        s.set(bw - in, bh - in, bw, bh);d.set(dx2, dy2, ex, ey);      c.drawBitmap(body, s, d, p);
        s.set(in, 0, bw - in, in);      d.set(dx1, sy, dx2, dy1);     c.drawBitmap(body, s, d, p);
        s.set(in, bh - in, bw - in, bh);d.set(dx1, dy2, dx2, ey);     c.drawBitmap(body, s, d, p);
        s.set(0, in, in, bh - in);      d.set(sx, dy1, dx1, dy2);     c.drawBitmap(body, s, d, p);
        s.set(bw - in, in, bw, bh - in);d.set(dx2, dy1, ex, dy2);     c.drawBitmap(body, s, d, p);
        s.set(in, in, bw - in, bh - in);d.set(dx1, dy1, dx2, dy2);    c.drawBitmap(body, s, d, p);
    }

    @Override
    protected void onDraw(Canvas c) {
        Rect dst = new Rect(0, 0, W, bubbleH);
        nine(c, dst);
        if (tail != null) {
            int tw = (int) (56 * SCALE * 0.9f), th = (int) (32 * SCALE * 0.55f);
            int l = (W - tw) / 2;
            s.set(0, 0, tail.getWidth(), tail.getHeight());
            d.set(l, bubbleH - th / 3, l + tw, bubbleH - th / 3 + th);
            c.drawBitmap(tail, s, d, p);
        }
        float y = pad + lineH * 0.78f;
        for (String ln : lines) {
            float w = tp.measureText(ln);
            c.drawText(ln, (W - w) / 2f, y, tp);
            y += lineH;
        }
    }
}