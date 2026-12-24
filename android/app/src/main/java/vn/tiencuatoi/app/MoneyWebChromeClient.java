package vn.tiencuatoi.app;

import android.webkit.JsResult;
import android.webkit.WebView;
import androidx.appcompat.app.AlertDialog;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebChromeClient;

/** Native presentation only: confirm's synchronous true/false contract is unchanged. */
final class MoneyWebChromeClient extends BridgeWebChromeClient {
    MoneyWebChromeClient(Bridge bridge) { super(bridge); }

    @Override public boolean onJsConfirm(WebView view,String url,String message,JsResult result) {
        if(view.getContext() instanceof android.app.Activity
            && ((android.app.Activity)view.getContext()).isFinishing()) {
            result.cancel();return true;
        }
        new AlertDialog.Builder(view.getContext(),R.style.MoneyDialogTheme)
            .setMessage(message)
            .setPositiveButton(R.string.dialog_confirm,(dialog,which)->result.confirm())
            .setNegativeButton(R.string.dialog_cancel,(dialog,which)->result.cancel())
            .setOnCancelListener(dialog->result.cancel())
            .show();
        return true;
    }

    @Override public boolean onJsAlert(WebView view,String url,String message,JsResult result) {
        new AlertDialog.Builder(view.getContext(),R.style.MoneyDialogTheme)
            .setMessage(message)
            .setPositiveButton(R.string.dialog_understood,(dialog,which)->result.confirm())
            .setOnCancelListener(dialog->result.cancel())
            .show();
        return true;
    }
}
