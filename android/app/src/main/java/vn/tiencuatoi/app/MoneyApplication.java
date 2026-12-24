package vn.tiencuatoi.app;

import android.app.Application;
import android.app.LocaleManager;
import android.os.Build;
import android.os.LocaleList;
import androidx.appcompat.app.AppCompatDelegate;
import androidx.core.os.LocaleListCompat;

/** This product has one supported language. Keep native WebView controls in it
 * even when the device's system language is English. Never change system locale. */
public final class MoneyApplication extends Application {
    @Override public void onCreate() {
        super.onCreate();
        if(Build.VERSION.SDK_INT>=33) {
            LocaleManager manager=getSystemService(LocaleManager.class);
            LocaleList locale=LocaleList.forLanguageTags("vi-VN");
            if(!manager.getApplicationLocales().equals(locale))manager.setApplicationLocales(locale);
        } else {
            // Fixed app locale is supplied before Activity creation on API24–32.
            AppCompatDelegate.setApplicationLocales(LocaleListCompat.forLanguageTags("vi-VN"));
        }
    }
}
