package com.hydrateplus.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.os.Bundle;
import android.widget.RemoteViews;

import org.json.JSONException;
import org.json.JSONObject;

import java.text.NumberFormat;
import java.util.Locale;

/**
 * The health widgets: all three scores, one chosen score, last night's sleep, and daily stats.
 *
 * Health Connect can only be read while the app is open, so the app computes the scores and
 * pushes a small snapshot here (see HydrateBridgePlugin.setHealth). Each widget is drawn as one
 * bitmap in the app's dark style, with transparent tap areas laid over it.
 */
final class HealthWidgets {
    private static final String PREFS = "health_widget";
    private static final String K_SNAP = "snap";
    static final String EXTRA_TAB = "hp_tab";

    static final int BG_TOP = 0xFF18233F;
    static final int BG_BOTTOM = 0xFF0C1324;
    static final int TEXT = 0xFFECF0F8;
    static final int MUTED = 0xFF8E9AB4;
    static final int TRACK = 0x1FFFFFFF;
    static final int READY = 0xFF8FD9C9;
    static final int SLEEP = 0xFFA9B8FF;
    static final int ACT = 0xFFFFC08A;
    static final int HEART = 0xFFFF9C9C;
    static final int WATER = 0xFF6FD0FF;

    private HealthWidgets() {}

    private static SharedPreferences sp(Context c) {
        return c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static void setSnapshot(Context c, String json) {
        sp(c).edit().putString(K_SNAP, json == null ? "" : json).commit();
    }

    static JSONObject snap(Context c) {
        String raw = sp(c).getString(K_SNAP, "");
        if (raw == null || raw.isEmpty()) return new JSONObject();
        try {
            return new JSONObject(raw);
        } catch (JSONException e) {
            return new JSONObject();
        }
    }

    static String scoreFor(Context c, int id) {
        return sp(c).getString("score_" + id, "ready");
    }

    static void setScoreFor(Context c, int id, String which) {
        sp(c).edit().putString("score_" + id, which).commit();
    }

    static void forget(Context c, int[] ids) {
        SharedPreferences.Editor e = sp(c).edit();
        for (int id : ids) e.remove("score_" + id);
        e.apply();
    }

    /* ------------------------------------------------------------------ helpers */

    private static boolean fresh(JSONObject s) {
        return HydrateStore.dayKey(System.currentTimeMillis()).equals(s.optString("date", ""));
    }

    private static int colorOf(String which) {
        switch (which) {
            case "sleep": return SLEEP;
            case "act": return ACT;
            default: return READY;
        }
    }

    static String nameOf(String which) {
        switch (which) {
            case "sleep": return "Sleep";
            case "act": return "Activity";
            default: return "Readiness";
        }
    }

    private static int bandColor(int score) {
        if (score < 0) return MUTED;
        if (score >= 85) return READY;
        if (score >= 70) return 0xFFA9C1FF;
        if (score >= 60) return 0xFFF2C26B;
        return 0xFFFF8E7A;
    }

    private static String hm(int min) {
        if (min <= 0) return "–";
        return (min / 60) + "h " + String.format(Locale.US, "%02d", min % 60) + "m";
    }

    private static String num(long v) {
        return NumberFormat.getIntegerInstance(Locale.US).format(v);
    }

    static PendingIntent openTab(Context c, String tab) {
        Intent i = c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
        if (i == null) i = new Intent();
        i.putExtra(EXTRA_TAB, tab);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(c, ("tab_" + tab).hashCode(), i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent addWater(Context c, int id) {
        Intent i = new Intent(c, HealthStatsWidget.class).setAction(WidgetRenderer.ACTION_ADD);
        return PendingIntent.getBroadcast(c, 7000 + id, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Widget size in pixels, capped so the bitmap stays well inside RemoteViews limits. */
    private static int[] sizePx(Context c, AppWidgetManager m, int id, int defW, int defH) {
        float d = c.getResources().getDisplayMetrics().density;
        Bundle o = m.getAppWidgetOptions(id);
        int wDp = o == null ? 0 : o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0);
        int hDp = o == null ? 0 : o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
        if (wDp <= 0) wDp = defW;
        if (hDp <= 0) hDp = defH;
        float w = wDp * d, h = hDp * d;
        float scale = Math.min(1f, Math.min(840f / w, 840f / h));
        return new int[]{Math.max(48, Math.round(w * scale)), Math.max(48, Math.round(h * scale))};
    }

    private static Paint text(int color, float size, boolean light, boolean bold) {
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(color);
        p.setTextSize(size);
        p.setTypeface(Typeface.create(light ? "sans-serif-light" : bold ? "sans-serif-medium" : "sans-serif", Typeface.NORMAL));
        return p;
    }

    /** Dark rounded card with a soft glow at the top. */
    private static Canvas base(Bitmap bmp, float radius) {
        int w = bmp.getWidth(), h = bmp.getHeight();
        Canvas cv = new Canvas(bmp);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setShader(new LinearGradient(0, 0, 0, h, BG_TOP, BG_BOTTOM, Shader.TileMode.CLAMP));
        RectF r = new RectF(0, 0, w, h);
        cv.drawRoundRect(r, radius, radius, p);
        Paint glow = new Paint(Paint.ANTI_ALIAS_FLAG);
        glow.setShader(new RadialGradient(w * 0.5f, -h * 0.1f, Math.max(w, h) * 0.7f, 0x332E4A8A, 0x002E4A8A, Shader.TileMode.CLAMP));
        cv.drawRoundRect(r, radius, radius, glow);
        Paint edge = new Paint(Paint.ANTI_ALIAS_FLAG);
        edge.setStyle(Paint.Style.STROKE);
        edge.setStrokeWidth(Math.max(1f, w / 400f));
        edge.setColor(0x14FFFFFF);
        cv.drawRoundRect(new RectF(0.5f, 0.5f, w - 0.5f, h - 0.5f), radius, radius, edge);
        return cv;
    }

    private static void ring(Canvas cv, float cx, float cy, float r, float stroke, int score, int color, boolean dim) {
        Paint t = new Paint(Paint.ANTI_ALIAS_FLAG);
        t.setStyle(Paint.Style.STROKE);
        t.setStrokeWidth(stroke);
        t.setColor(TRACK);
        cv.drawCircle(cx, cy, r, t);
        if (score >= 0) {
            Paint a = new Paint(Paint.ANTI_ALIAS_FLAG);
            a.setStyle(Paint.Style.STROKE);
            a.setStrokeWidth(stroke);
            a.setStrokeCap(Paint.Cap.ROUND);
            a.setColor(dim ? (color & 0x00FFFFFF) | 0x66000000 : color);
            cv.drawArc(new RectF(cx - r, cy - r, cx + r, cy + r), -90f, Math.max(1f, 3.6f * Math.min(100, score)), false, a);
        }
        Paint n = text(dim ? MUTED : TEXT, r * 0.78f, true, false);
        n.setTextAlign(Paint.Align.CENTER);
        String s = score >= 0 ? String.valueOf(score) : "–";
        cv.drawText(s, cx, cy - (n.descent() + n.ascent()) / 2f, n);
    }

    private static int score(JSONObject s, String which) {
        JSONObject o = s.optJSONObject(which);
        return o == null ? -1 : o.optInt("s", -1);
    }

    private static String band(JSONObject s, String which) {
        JSONObject o = s.optJSONObject(which);
        return o == null ? "No data" : o.optString("l", "No data");
    }

    private static String footer(JSONObject s) {
        if (!s.has("date")) return "Open Health+ to connect your Fit3";
        if (!fresh(s)) return "Open Health+ to update";
        return null;
    }

    private static void center(Canvas cv, String s, float x, float y, Paint p) {
        p.setTextAlign(Paint.Align.CENTER);
        cv.drawText(s, x, y, p);
    }

    /* --------------------------------------------------------------- the widgets */

    static RemoteViews scores(Context c, AppWidgetManager m, int id) {
        JSONObject s = snap(c);
        boolean dim = !fresh(s);
        int[] px = sizePx(c, m, id, 260, 120);
        int w = px[0], h = px[1];
        Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas cv = base(bmp, Math.min(w, h) * 0.16f);
        String foot = footer(s);
        float bottom = foot == null ? h : h - h * 0.14f;
        String[] ids = {"ready", "sleep", "act"};
        float col = w / 3f;
        float labelH = Math.min(bottom * 0.30f, col * 0.36f);
        float d = Math.min(col * 0.74f, (bottom - labelH) * 0.82f);
        float r = d / 2f, stroke = Math.max(3f, d * 0.08f);
        float cy = (bottom - labelH) / 2f + bottom * 0.04f;
        StringBuilder desc = new StringBuilder();
        for (int i = 0; i < 3; i++) {
            float cx = col * i + col / 2f;
            int sc = score(s, ids[i]);
            ring(cv, cx, cy, r - stroke / 2f, stroke, sc, colorOf(ids[i]), dim);
            Paint ln = text(TEXT, Math.max(9f, labelH * 0.40f), false, true);
            center(cv, nameOf(ids[i]), cx, cy + r + labelH * 0.48f, ln);
            Paint bn = text(dim ? MUTED : bandColor(sc), Math.max(8f, labelH * 0.34f), false, false);
            center(cv, band(s, ids[i]), cx, cy + r + labelH * 0.90f, bn);
            desc.append(nameOf(ids[i])).append(' ').append(sc >= 0 ? sc : "no data").append(". ");
        }
        if (foot != null) center(cv, foot, w / 2f, h - h * 0.05f, text(MUTED, Math.max(8f, h * 0.075f), false, false));
        RemoteViews rv = new RemoteViews(c.getPackageName(), R.layout.widget_canvas);
        rv.setImageViewBitmap(R.id.img, bmp);
        rv.setContentDescription(R.id.img, desc.toString().trim());
        rv.setOnClickPendingIntent(R.id.img, openTab(c, "home"));
        return rv;
    }

    static RemoteViews single(Context c, AppWidgetManager m, int id) {
        JSONObject s = snap(c);
        String which = scoreFor(c, id);
        boolean dim = !fresh(s);
        int[] px = sizePx(c, m, id, 110, 110);
        int w = px[0], h = px[1];
        Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas cv = base(bmp, Math.min(w, h) * 0.2f);
        int sc = score(s, which);
        float labelH = h * 0.30f;
        float d = Math.min(w * 0.70f, (h - labelH) * 0.86f);
        float stroke = Math.max(3f, d * 0.085f);
        float cy = (h - labelH) / 2f + h * 0.05f;
        ring(cv, w / 2f, cy, d / 2f - stroke / 2f, stroke, sc, colorOf(which), dim);
        center(cv, nameOf(which), w / 2f, cy + d / 2f + labelH * 0.42f, text(TEXT, Math.max(9f, labelH * 0.34f), false, true));
        String sub = dim ? (s.has("date") ? "Open to update" : "Not connected") : band(s, which);
        center(cv, sub, w / 2f, cy + d / 2f + labelH * 0.80f, text(dim ? MUTED : bandColor(sc), Math.max(8f, labelH * 0.28f), false, false));
        RemoteViews rv = new RemoteViews(c.getPackageName(), R.layout.widget_canvas);
        rv.setImageViewBitmap(R.id.img, bmp);
        rv.setContentDescription(R.id.img, nameOf(which) + " " + (sc >= 0 ? sc : "no data"));
        rv.setOnClickPendingIntent(R.id.img, openTab(c, which));
        return rv;
    }

    static RemoteViews sleep(Context c, AppWidgetManager m, int id) {
        JSONObject s = snap(c);
        boolean dim = !fresh(s);
        JSONObject sl = s.optJSONObject("sleep");
        int sc = score(s, "sleep");
        int[] px = sizePx(c, m, id, 250, 90);
        int w = px[0], h = px[1];
        Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas cv = base(bmp, Math.min(w, h) * 0.2f);
        int min = sl == null ? 0 : sl.optInt("min", 0);
        String when = sl != null && sl.has("from") ? sl.optString("from") + " to " + sl.optString("to") : "No sleep recorded";
        String bed = s.has("bedFrom") ? "Bedtime tonight " + s.optString("bedFrom") + " to " + s.optString("bedTo") : "";
        boolean wide = w > h * 1.6f;
        if (wide) {
            float d = h * 0.70f, stroke = Math.max(3f, d * 0.085f), pad = h * 0.15f;
            ring(cv, pad + d / 2f, h / 2f, d / 2f - stroke / 2f, stroke, sc, SLEEP, dim);
            float x = pad * 2f + d;
            Paint big = text(dim ? MUTED : TEXT, h * 0.26f, true, false);
            Paint lab = text(MUTED, h * 0.12f, false, false);
            Paint small = text(TEXT, h * 0.12f, false, false);
            cv.drawText("Last night", x, h * 0.25f, lab);
            cv.drawText(hm(min), x, h * 0.52f, big);
            cv.drawText(dim ? "Open Health+ to update" : when, x, h * 0.70f, small);
            if (!bed.isEmpty()) cv.drawText(bed, x, h * 0.86f, text(SLEEP, h * 0.115f, false, true));
        } else {
            float d = Math.min(w * 0.52f, h * 0.46f), stroke = Math.max(3f, d * 0.085f);
            float cy = h * 0.08f + d / 2f;
            ring(cv, w / 2f, cy, d / 2f - stroke / 2f, stroke, sc, SLEEP, dim);
            center(cv, hm(min), w / 2f, cy + d / 2f + h * 0.15f, text(dim ? MUTED : TEXT, h * 0.13f, true, false));
            center(cv, dim ? "Open to update" : when, w / 2f, cy + d / 2f + h * 0.25f, text(MUTED, h * 0.075f, false, false));
            if (!bed.isEmpty()) center(cv, "Bed " + s.optString("bedFrom") + "–" + s.optString("bedTo"), w / 2f, cy + d / 2f + h * 0.36f, text(SLEEP, h * 0.078f, false, true));
        }
        RemoteViews rv = new RemoteViews(c.getPackageName(), R.layout.widget_canvas);
        rv.setImageViewBitmap(R.id.img, bmp);
        rv.setContentDescription(R.id.img, "Sleep score " + (sc >= 0 ? sc : "no data") + ". Slept " + hm(min) + ". " + bed);
        rv.setOnClickPendingIntent(R.id.img, openTab(c, "sleep"));
        return rv;
    }

    static RemoteViews stats(Context c, AppWidgetManager m, int id) {
        JSONObject s = snap(c);
        boolean ok = fresh(s);
        int[] px = sizePx(c, m, id, 250, 120);
        int w = px[0], h = px[1];
        Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas cv = base(bmp, Math.min(w, h) * 0.14f);
        int water = HydrateStore.total(c), wGoal = HydrateStore.goal(c);
        long steps = ok ? s.optLong("steps", -1) : -1;
        int stepGoal = s.optInt("stepGoal", 8000);
        int rhr = ok ? s.optInt("restHr", -1) : -1;
        double o2 = ok ? s.optDouble("spo2", -1) : -1;
        String[] labels = {"Steps", "Resting HR", "Blood oxygen", "Water"};
        String[] values = {
                steps >= 0 ? num(steps) : "–",
                rhr > 0 ? rhr + " bpm" : "–",
                o2 > 0 ? Math.round(o2) + "%" : "–",
                WidgetRenderer.fmtL(water)
        };
        int[] colors = {ACT, HEART, HEART, WATER};
        float[] bars = {steps >= 0 ? Math.min(1f, steps / (float) Math.max(1, stepGoal)) : -1f, -1f, -1f, Math.min(1f, water / (float) Math.max(1, wGoal))};
        float pad = Math.min(w, h) * 0.07f, gap = pad * 0.6f;
        float cw = (w - pad * 2 - gap) / 2f, ch = (h - pad * 2 - gap) / 2f;
        for (int i = 0; i < 4; i++) {
            float x = pad + (i % 2) * (cw + gap), y = pad + (i / 2) * (ch + gap);
            Paint tile = new Paint(Paint.ANTI_ALIAS_FLAG);
            tile.setColor(0x0FFFFFFF);
            cv.drawRoundRect(new RectF(x, y, x + cw, y + ch), ch * 0.22f, ch * 0.22f, tile);
            Paint dot = new Paint(Paint.ANTI_ALIAS_FLAG);
            dot.setColor(colors[i]);
            float ip = ch * 0.16f;
            cv.drawCircle(x + ip + ch * 0.05f, y + ip + ch * 0.07f, ch * 0.05f, dot);
            cv.drawText(labels[i], x + ip + ch * 0.16f, y + ip + ch * 0.12f, text(MUTED, ch * 0.17f, false, false));
            cv.drawText(values[i], x + ip, y + ch * 0.68f, text(TEXT, ch * 0.30f, true, false));
            if (bars[i] >= 0) {
                float by = y + ch - ip * 0.95f, bw = cw - ip * 2, bh = Math.max(2f, ch * 0.06f);
                Paint tr = new Paint(Paint.ANTI_ALIAS_FLAG);
                tr.setColor(TRACK);
                cv.drawRoundRect(new RectF(x + ip, by, x + ip + bw, by + bh), bh, bh, tr);
                Paint fl = new Paint(Paint.ANTI_ALIAS_FLAG);
                fl.setColor(colors[i]);
                cv.drawRoundRect(new RectF(x + ip, by, x + ip + Math.max(bh, bw * bars[i]), by + bh), bh, bh, fl);
            }
            if (i == 3) {
                Paint plus = text(WATER, ch * 0.22f, false, true);
                plus.setTextAlign(Paint.Align.RIGHT);
                cv.drawText("+" + HydrateStore.addMl(c), x + cw - ip, y + ch * 0.68f, plus);
            }
        }
        RemoteViews rv = new RemoteViews(c.getPackageName(), R.layout.widget_stats);
        rv.setImageViewBitmap(R.id.img, bmp);
        rv.setContentDescription(R.id.img, "Steps " + values[0] + ", resting heart rate " + values[1] + ", blood oxygen " + values[2] + ", water " + values[3]);
        rv.setOnClickPendingIntent(R.id.cell1, openTab(c, "act"));
        rv.setOnClickPendingIntent(R.id.cell2, openTab(c, "ready"));
        rv.setOnClickPendingIntent(R.id.cell3, openTab(c, "ready"));
        rv.setOnClickPendingIntent(R.id.cell4, addWater(c, id));
        return rv;
    }

    static void refreshAll(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        for (int id : m.getAppWidgetIds(new ComponentName(c, HealthScoresWidget.class))) m.updateAppWidget(id, scores(c, m, id));
        for (int id : m.getAppWidgetIds(new ComponentName(c, HealthScoreWidget.class))) m.updateAppWidget(id, single(c, m, id));
        for (int id : m.getAppWidgetIds(new ComponentName(c, HealthSleepWidget.class))) m.updateAppWidget(id, sleep(c, m, id));
        for (int id : m.getAppWidgetIds(new ComponentName(c, HealthStatsWidget.class))) m.updateAppWidget(id, stats(c, m, id));
    }
}
