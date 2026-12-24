package vn.tiencuatoi.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.webkit.JavascriptInterface;

/**
 * Commits the unsaved-form draft before the JavaScript call returns, so closing or killing the
 * app right after a keystroke cannot drop it. Shares the file and key used by the Preferences
 * plugin, which still reads the draft and remains the fallback. Write-only and limited to one key.
 */
final class DraftStore {
    private final SharedPreferences preferences;

    DraftStore(Context context) {
        preferences = context.getSharedPreferences("CapacitorStorage", Context.MODE_PRIVATE);
    }

    @JavascriptInterface public boolean save(String value) {
        return value != null && preferences.edit().putString("money-draft-state-v1", value).commit();
    }
}
