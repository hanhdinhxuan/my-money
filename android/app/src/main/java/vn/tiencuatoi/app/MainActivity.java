package vn.tiencuatoi.app;

import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override protected void load() {
        // Must exist before the bridge loads the first page to be visible to it.
        ((WebView) findViewById(com.getcapacitor.android.R.id.webview)).addJavascriptInterface(new DraftStore(getApplicationContext()), "MoneyDraftStore");
        super.load();
        // Register while onCreate is still running, before STARTED. Keep all
        // Capacitor file-picker and permission handling in the base client.
        bridge.getWebView().setWebChromeClient(new MoneyWebChromeClient(bridge));
    }
}
