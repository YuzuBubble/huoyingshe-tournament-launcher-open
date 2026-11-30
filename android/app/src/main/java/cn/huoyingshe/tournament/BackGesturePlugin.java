package cn.huoyingshe.tournament;

import androidx.activity.BackEventCompat;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Hands Android's back gesture to the web layer while it has a page or sheet to close, and reports the predictive
 * back progress so the page can follow the finger. The web layer disables it at the root, so Android keeps the
 * gesture there and plays its own back-to-home animation; with it disabled nothing here runs.
 */
@CapacitorPlugin(name = "BackGesture")
public class BackGesturePlugin extends Plugin {
    private OnBackPressedCallback callback;

    @Override
    public void load() {
        callback = new OnBackPressedCallback(false) {
            @Override public void handleOnBackStarted(BackEventCompat event) { notifyListeners("backStarted", describe(event)); }
            @Override public void handleOnBackProgressed(BackEventCompat event) { notifyListeners("backProgressed", describe(event)); }
            @Override public void handleOnBackCancelled() { notifyListeners("backCancelled", new JSObject()); }
            @Override public void handleOnBackPressed() { notifyListeners("backInvoked", new JSObject()); }
        };
        getActivity().runOnUiThread(() -> getActivity().getOnBackPressedDispatcher().addCallback(getActivity(), callback));
    }

    @PluginMethod
    public void setEnabled(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        getActivity().runOnUiThread(() -> {
            if (callback != null) callback.setEnabled(enabled);
            call.resolve();
        });
    }

    private static JSObject describe(BackEventCompat event) {
        JSObject data = new JSObject();
        data.put("progress", event.getProgress());
        data.put("swipeEdge", event.getSwipeEdge());
        data.put("touchX", event.getTouchX());
        data.put("touchY", event.getTouchY());
        return data;
    }
}
