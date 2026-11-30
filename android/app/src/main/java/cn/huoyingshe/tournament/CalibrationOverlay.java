package cn.huoyingshe.tournament;

import android.graphics.Color;
import android.content.Context;
import android.graphics.PixelFormat;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.appcompat.widget.AppCompatTextView;
import org.json.JSONObject;

/** A user-controlled picker: captured touches are consumed, never replayed into the game. */
final class CalibrationOverlay {
    private final GameControlService service;
    private final WindowManager windows;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final String gamePackage;
    private final String[] steps;
    private final JSONObject coordinates = new JSONObject();
    private LinearLayout panel;
    private View picker;
    private WindowManager.LayoutParams panelLayout;
    private boolean running = true;
    private boolean capturing;
    private boolean completed;
    private JSONObject candidate;
    private int step;
    private int screenWidth;
    private int screenHeight;
    private String message = "请先进入游戏房间，再按面板提示记录位置";

    CalibrationOverlay(GameControlService service, String gamePackage, boolean includeDismiss) {
        this.service = service;
        this.gamePackage = gamePackage;
        this.steps = includeDismiss ? new String[]{"invite", "copy", "start", "dismiss"} : new String[]{"invite", "copy", "start"};
        this.windows = (WindowManager) service.getSystemService(GameControlService.WINDOW_SERVICE);
    }
    boolean isRunning() { return running; }
    JSONObject status() throws Exception {
        return new JSONObject().put("running", running).put("completed", completed)
            .put("step", step < steps.length ? steps[step] : "complete")
            .put("stepIndex", Math.min(step + 1, steps.length)).put("totalSteps", steps.length)
            .put("capturing", capturing).put("awaitingConfirmation", candidate != null)
            .put("message", message).put("screenWidth", screenWidth).put("screenHeight", screenHeight);
    }
    void show() { showPanel(); }
    void cancel(String reason, boolean returnToApp) {
        if (!running) return;
        running = false;
        capturing = false;
        candidate = null;
        message = reason;
        main.removeCallbacksAndMessages(null);
        removePicker();
        removePanel();
        if (returnToApp) service.returnToHost();
    }
    private String label() {
        switch (steps[step]) {
            case "invite": return "邀请按钮";
            case "copy": return "复制邀请按钮";
            case "start": return "开始切磋按钮";
            default: return "关闭邀请弹层按钮（可选）";
        }
    }
    private String instruction() {
        switch (steps[step]) {
            case "invite": return "先手动返回游戏房间，让邀请按钮可见。";
            case "copy": return "先在游戏中手动打开邀请面板，让复制按钮可见。";
            case "start": return "先手动关闭邀请面板，显示开始切磋按钮。记录位置不会点击开始。";
            default: return "如复制后邀请面板仍在，可手动打开它并记录关闭按钮；自动关闭则跳过。";
        }
    }
    private int dp(int value) { return Math.round(value * service.getResources().getDisplayMetrics().density); }
    private Button button(String text, Runnable action) {
        Button button = new Button(service);
        button.setText(text);
        button.setTextSize(13);
        button.setMinHeight(dp(36));
        button.setMinimumHeight(dp(36));
        button.setOnClickListener(view -> action.run());
        return button;
    }
    private void showPanel() {
        if (!running) return;
        removePanel();
        panel = new LinearLayout(service);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(dp(10), dp(8), dp(10), dp(8));
        panel.setBackgroundColor(Color.rgb(16, 27, 46));
        TextView heading = new TouchableTextView(service);
        heading.setText("火影社校准 " + (step + 1) + "/" + steps.length + " · 拖动此处移动");
        heading.setTextColor(Color.rgb(245, 189, 99));
        heading.setTextSize(13);
        heading.setPadding(0, dp(3), 0, dp(7));
        panel.addView(heading);
        TextView guidance = new TextView(service);
        guidance.setText(candidate == null ? label() + "\n" + instruction() + "\n" + message
            : "已记录「" + label() + "」位置。此次触摸没有传给游戏。确认正确后继续。");
        guidance.setTextColor(Color.WHITE);
        guidance.setTextSize(12);
        panel.addView(guidance);
        if (candidate == null) panel.addView(button("记录位置（不点击游戏）", this::beginCapture));
        else {
            panel.addView(button("确认此位置", this::confirm));
            panel.addView(button("重新记录", () -> { candidate = null; message = "请调整游戏界面后重新记录"; showPanel(); }));
        }
        if (steps[step].equals("dismiss")) panel.addView(button("跳过关闭按钮", () -> { candidate = null; finish(); }));
        panel.addView(button("取消并返回启动器", () -> cancel("校准已取消，保留原配置", true)));
        if (panelLayout == null) {
            panelLayout = new WindowManager.LayoutParams(dp(250), WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
                PixelFormat.TRANSLUCENT);
            panelLayout.gravity = Gravity.TOP | Gravity.START;
            panelLayout.x = dp(12); panelLayout.y = dp(36);
        }
        heading.setOnTouchListener(new View.OnTouchListener() {
            float initialX, initialY;
            int panelX, panelY;
            @Override public boolean onTouch(View view, MotionEvent event) {
                if (event.getActionMasked() == MotionEvent.ACTION_DOWN) {
                    initialX = event.getRawX(); initialY = event.getRawY(); panelX = panelLayout.x; panelY = panelLayout.y;
                } else if (event.getActionMasked() == MotionEvent.ACTION_MOVE && panel != null) {
                    DisplayMetrics display = ControlConfig.display(service);
                    panelLayout.x = Math.max(0, Math.min(display.widthPixels - dp(90), panelX + Math.round(event.getRawX() - initialX)));
                    panelLayout.y = Math.max(0, Math.min(display.heightPixels - dp(45), panelY + Math.round(event.getRawY() - initialY)));
                    windows.updateViewLayout(panel, panelLayout);
                } else if (event.getActionMasked() == MotionEvent.ACTION_UP) view.performClick();
                return true;
            }
        });
        try { windows.addView(panel, panelLayout); }
        catch (Exception error) { cancel("无法显示校准面板，请重新启用无障碍服务", true); }
    }
    private void beginCapture() {
        if (!running || !service.packageForeground(gamePackage)) {
            message = "当前前台不是所选游戏，请先切回游戏"; showPanel(); return;
        }
        DisplayMetrics display = ControlConfig.display(service);
        if (display.widthPixels <= display.heightPixels) {
            message = "请先让游戏进入横屏，再记录位置"; showPanel(); return;
        }
        if (screenWidth != 0 && (screenWidth != display.widthPixels || screenHeight != display.heightPixels)) {
            message = "屏幕尺寸已变化，请取消后重新开始校准"; showPanel(); return;
        }
        screenWidth = display.widthPixels; screenHeight = display.heightPixels;
        removePanel();
        capturing = true;
        message = "轻点游戏中的「" + label() + "」位置；仅记录，游戏不会收到点击。30 秒后自动取消本次记录。";
        TextView capture = new TouchableTextView(service);
        capture.setText(message);
        capture.setTextColor(Color.WHITE);
        capture.setTextSize(15);
        capture.setGravity(Gravity.TOP | Gravity.CENTER_HORIZONTAL);
        capture.setPadding(dp(45), dp(14), dp(45), 0);
        capture.setBackgroundColor(Color.argb(36, 16, 27, 46));
        picker = capture;
        WindowManager.LayoutParams layout = new WindowManager.LayoutParams(WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT);
        layout.gravity = Gravity.TOP | Gravity.START;
        if (Build.VERSION.SDK_INT >= 28) layout.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        capture.setOnTouchListener((view, event) -> {
            if (event.getActionMasked() == MotionEvent.ACTION_UP) {
                // Do not use dispatchGesture here: this pointer must never reach the game.
                DisplayMetrics current = ControlConfig.display(service);
                if (service.packageForeground(gamePackage) && screenWidth == current.widthPixels && screenHeight == current.heightPixels) {
                    double x = event.getRawX() / screenWidth, y = event.getRawY() / screenHeight;
                    try {
                        if (x <= 0 || x >= 1 || y <= 0 || y >= 1) throw new Exception();
                        candidate = new JSONObject().put("x", x).put("y", y);
                        message = "位置已记录，请确认";
                    } catch (Exception error) { message = "位置无效，请重新记录"; }
                } else message = "游戏或屏幕尺寸发生变化，本次未保存";
                capturing = false;
                removePicker();
                showPanel();
                view.performClick();
            }
            return true;
        });
        try { windows.addView(capture, layout); }
        catch (Exception error) { capturing = false; removePicker(); message = "无法显示位置记录层，请重试"; showPanel(); }
        main.postDelayed(() -> {
            if (capturing && picker == capture) {
                capturing = false; removePicker(); message = "记录已超时，可重新点记录位置"; showPanel();
            }
        }, 30000);
    }
    private void confirm() {
        if (!running || candidate == null) return;
        try { coordinates.put(steps[step], candidate); }
        catch (Exception error) { cancel("无法保存位置，请重新校准", true); return; }
        candidate = null;
        step++;
        if (step >= steps.length) finish();
        else { message = "请先手动调整游戏界面，再记录下一处"; showPanel(); }
    }
    private void finish() {
        try {
            JSONObject config = new JSONObject().put("gamePackage", gamePackage).put("screenWidth", screenWidth)
                .put("screenHeight", screenHeight).put("coordinates", coordinates);
            ControlConfig.save(service, config, true);
            completed = true;
            step = steps.length;
            cancel("校准已保存。先运行单次取码诊断，再开启赛事控制。", true);
        } catch (Exception error) { cancel("校准未保存：" + error.getMessage(), true); }
    }
    private void removePanel() {
        if (panel != null) { try { windows.removeView(panel); } catch (Exception ignored) {} panel = null; }
    }
    private void removePicker() {
        if (picker != null) { try { windows.removeView(picker); } catch (Exception ignored) {} picker = null; }
    }
    private static final class TouchableTextView extends AppCompatTextView {
        TouchableTextView(Context context) { super(context); }
        @Override public boolean performClick() { return super.performClick(); }
    }
}
