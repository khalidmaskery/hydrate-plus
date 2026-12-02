package com.hydrateplus.app;

import android.content.Intent;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(HydrateBridgePlugin.class);
        registerPlugin(HealthBridgePlugin.class);
        super.onCreate(savedInstanceState);
    }

    /** Keep the newest intent so a widget tap can tell the app which tab to open. */
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
    }
}
