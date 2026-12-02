package com.hydrateplus.app;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Lets you choose which score a single-score widget shows. */
public class ScoreWidgetConfigure extends Activity {
    private int widgetId = AppWidgetManager.INVALID_APPWIDGET_ID;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setResult(RESULT_CANCELED);
        Bundle extras = getIntent() == null ? null : getIntent().getExtras();
        if (extras != null) widgetId = extras.getInt(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID) {
            finish();
            return;
        }
        float d = getResources().getDisplayMetrics().density;
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(Math.round(22 * d), Math.round(22 * d), Math.round(22 * d), Math.round(16 * d));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(0xFF121A2C);
        bg.setCornerRadius(22 * d);
        root.setBackground(bg);

        TextView title = new TextView(this);
        title.setText("Which score should this widget show?");
        title.setTextColor(HealthWidgets.TEXT);
        title.setTextSize(18);
        title.setPadding(0, 0, 0, Math.round(14 * d));
        root.addView(title);

        String[][] opts = {{"ready", "Readiness"}, {"sleep", "Sleep"}, {"act", "Activity"}};
        int[] colors = {HealthWidgets.READY, HealthWidgets.SLEEP, HealthWidgets.ACT};
        String current = HealthWidgets.scoreFor(this, widgetId);
        for (int i = 0; i < opts.length; i++) {
            final String key = opts[i][0];
            Button b = new Button(this);
            b.setText(opts[i][1] + (key.equals(current) ? "  ✓" : ""));
            b.setAllCaps(false);
            b.setTextSize(16);
            b.setTextColor(Color.parseColor("#0A0F1C"));
            b.setGravity(Gravity.CENTER);
            GradientDrawable shape = new GradientDrawable();
            shape.setColor(colors[i]);
            shape.setCornerRadius(16 * d);
            b.setBackground(shape);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, Math.round(52 * d));
            lp.bottomMargin = Math.round(10 * d);
            b.setLayoutParams(lp);
            b.setOnClickListener(v -> choose(key));
            root.addView(b);
        }
        setContentView(root);
    }

    private void choose(String key) {
        HealthWidgets.setScoreFor(this, widgetId, key);
        AppWidgetManager m = AppWidgetManager.getInstance(this);
        m.updateAppWidget(widgetId, HealthWidgets.single(this, m, widgetId));
        Intent result = new Intent();
        result.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId);
        setResult(RESULT_OK, result);
        finish();
    }
}
