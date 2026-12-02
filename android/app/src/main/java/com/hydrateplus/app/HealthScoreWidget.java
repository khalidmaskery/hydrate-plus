package com.hydrateplus.app;

import android.appwidget.AppWidgetManager;
import android.content.Context;

/** 2x2 widget showing one score; which one is chosen when the widget is added. */
public class HealthScoreWidget extends BaseWidget {
    @Override
    public void onDeleted(Context context, int[] appWidgetIds) {
        HealthWidgets.forget(context, appWidgetIds);
        super.onDeleted(context, appWidgetIds);
    }
}
