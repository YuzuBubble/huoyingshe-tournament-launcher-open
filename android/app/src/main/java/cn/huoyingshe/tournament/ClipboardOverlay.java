package cn.huoyingshe.tournament;

import android.accessibilityservice.AccessibilityService;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

/** A visible, short-lived focused window. Clipboard access never starts an Activity. */
final class ClipboardOverlay {
    interface Callback {
        void success(String text);
        void failure(String message);
    }

    private static final long TIMEOUT_MS = 3000;
    private static final long FOCUS_SETTLE_MS = 120;
    private final AccessibilityService service;
    private final WindowManager windows;
    private final ClipboardManager clipboard;
    private final Handler main = new Handler(Looper.getMainLooper());
    private LinearLayout panel;
    private Callback callback;
    private long generation;

    ClipboardOverlay(AccessibilityService service) {
        this.service = service;
        windows = (WindowManager) service.getSystemService(Context.WINDOW_SERVICE);
        clipboard = (ClipboardManager) service.getSystemService(Context.CLIPBOARD_SERVICE);
    }

    // The controller invokes all methods, and receives callbacks, on the main thread.
    void prepare(String marker, Callback callback) {
        requireMainThread();
        if (marker == null || marker.isEmpty()) {
            callback.failure("本次取码标记为空，未读取剪贴板");
            return;
        }
        show(marker, callback);
    }

    void read(Callback callback) {
        requireMainThread();
        show(null, callback);
    }

    boolean isShowing() { return panel != null; }

    /** Cancels pending work and removes the window synchronously; does not invoke a callback. */
    void close() {
        requireMainThread();
        generation++;
        main.removeCallbacksAndMessages(null);
        callback = null;
        LinearLayout previous = panel;
        panel = null;
        if (previous != null) {
            try { windows.removeViewImmediate(previous); }
            catch (IllegalArgumentException ignored) { /* The system has already removed this window. */ }
        }
    }

    private void show(String marker, Callback nextCallback) {
        if (panel != null) {
            nextCallback.failure("正在处理另一次剪贴板操作，请等待完成");
            return;
        }
        callback = nextCallback;
        final long current = ++generation;
        LinearLayout view = new LinearLayout(service);
        panel = view;
        view.setOrientation(LinearLayout.HORIZONTAL);
        view.setGravity(Gravity.CENTER_VERTICAL);
        view.setMinimumHeight(dp(56));
        view.setPadding(dp(14), dp(8), dp(8), dp(8));
        view.setFocusableInTouchMode(true);
        GradientDrawable background = new GradientDrawable();
        background.setColor(Color.rgb(24, 34, 49));
        background.setCornerRadius(dp(12));
        view.setBackground(background);
        view.setElevation(dp(8));

        TextView message = new TextView(service);
        message.setText(marker == null ? "正在读取本次邀请码\n完成后自动关闭" : "准备本次取码\n完成后自动关闭");
        message.setTextColor(Color.WHITE);
        message.setTextSize(13);
        message.setPadding(0, 0, dp(8), 0);
        view.addView(message, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1));
        Button cancel = new Button(service);
        cancel.setText("取消");
        cancel.setTextSize(12);
        cancel.setMinWidth(0);
        cancel.setMinimumWidth(0);
        cancel.setOnClickListener(ignored -> fail(current, "已取消本次取码"));
        view.addView(cancel, new LinearLayout.LayoutParams(dp(64), dp(44)));
        view.setOnKeyListener((ignored, keyCode, event) -> {
            if (keyCode != KeyEvent.KEYCODE_BACK) return false;
            if (event.getAction() == KeyEvent.ACTION_UP) fail(current, "已取消本次取码");
            return true;
        });

        WindowManager.LayoutParams layout = new WindowManager.LayoutParams(dp(280),
            WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL | WindowManager.LayoutParams.FLAG_ALT_FOCUSABLE_IM,
            PixelFormat.TRANSLUCENT);
        layout.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
        layout.y = dp(32);
        layout.softInputMode = WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN
            | WindowManager.LayoutParams.SOFT_INPUT_ADJUST_NOTHING;
        layout.setTitle("火影社本次取码");
        try {
            windows.addView(view, layout);
            view.requestFocus();
            main.postDelayed(() -> fail(current, "取码提示条未能获得焦点，已停止取码；请检查无障碍权限及系统弹窗"), TIMEOUT_MS);
            waitForFocus(current, marker, 0);
        } catch (Exception error) {
            fail(current, "无法显示取码提示条，已停止取码；请重新启用无障碍服务");
        }
    }

    private void waitForFocus(long current, String marker, long focusedSince) {
        if (!active(current)) return;
        if (!panel.hasWindowFocus()) {
            main.postDelayed(() -> waitForFocus(current, marker, 0), 60);
            return;
        }
        long now = SystemClock.elapsedRealtime();
        long firstFocus = focusedSince == 0 ? now : focusedSince;
        if (now - firstFocus < FOCUS_SETTLE_MS) {
            main.postDelayed(() -> waitForFocus(current, marker, firstFocus), 60);
            return;
        }
        // A focused overlay belongs to this UID. No clipboard read is attempted without its focus.
        try {
            if (clipboard == null) throw new IllegalStateException("Clipboard unavailable");
            if (marker != null) clipboard.setPrimaryClip(ClipData.newPlainText("本次取码标记", marker));
            ClipData clip = clipboard.getPrimaryClip();
            CharSequence text = clip == null || clip.getItemCount() == 0 ? null : clip.getItemAt(0).getText();
            if (text == null) {
                fail(current, "系统未提供剪贴板文本，已停止取码；请检查剪贴板权限或改用裁判手动交接");
            } else if (text.length() > 8192) {
                fail(current, "剪贴板文本过长，未读取为邀请码");
            } else if (marker != null && !marker.contentEquals(text)) {
                fail(current, "本次取码标记写入未确认，已停止取码");
            } else {
                succeed(current, text.toString());
            }
        } catch (Exception error) {
            fail(current, "系统拒绝本次剪贴板读写，已停止取码；请检查剪贴板权限或改用裁判手动交接");
        }
    }

    private boolean active(long current) { return current == generation && panel != null && callback != null; }

    private void succeed(long current, String text) {
        if (!active(current)) return;
        Callback completed = callback;
        close();
        completed.success(text);
    }

    private void fail(long current, String message) {
        if (!active(current)) return;
        Callback completed = callback;
        close();
        completed.failure(message);
    }

    private int dp(int value) { return Math.round(value * service.getResources().getDisplayMetrics().density); }

    private void requireMainThread() {
        if (Looper.myLooper() != Looper.getMainLooper()) throw new IllegalStateException("ClipboardOverlay requires the main thread");
    }
}
