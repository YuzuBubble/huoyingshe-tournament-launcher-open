package cn.huoyingshe.tournament;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ResolveInfo;
import android.os.Build;
import android.provider.Settings;
import android.util.DisplayMetrics;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONObject;
import org.json.JSONArray;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

@CapacitorPlugin(name = "GameControl")
public class GameControlPlugin extends Plugin {
    static boolean isForeground(Activity activity) {
        return activity != null && !activity.isFinishing() && activity.hasWindowFocus();
    }
    private boolean requireForeground(PluginCall call) {
        if (!isForeground(getActivity())) { call.reject("请返回启动器前台后重试"); return false; }
        return true;
    }
    @PluginMethod public void getStatus(PluginCall call) {
        try {
            String enabled = Settings.Secure.getString(getContext().getContentResolver(), Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);
            String component = new ComponentName(getContext(), GameControlService.class).flattenToString();
            boolean accessibilityEnabled = false;
            if (enabled != null) for (String item : enabled.split(":")) if (item.equalsIgnoreCase(component)) accessibilityEnabled = true;
            DisplayMetrics metrics = ControlConfig.display(getContext());
            JSObject result = new JSObject();
            result.put("platform", "android");
            result.put("accessibilityEnabled", accessibilityEnabled);
            result.put("serviceConnected", GameControlService.current() != null);
            result.put("configured", ControlConfig.configured(getContext()));
            result.put("config", ControlConfig.load(getContext()));
            result.put("display", new JSONObject().put("width", metrics.widthPixels).put("height", metrics.heightPixels));
            GameControlService service = GameControlService.current();
            result.put("controller", service == null ? new JSONObject().put("running", false) : service.status());
            result.put("calibration", service == null ? new JSONObject().put("running", false) : service.calibrationStatus());
            call.resolve(result);
        } catch (Exception error) { call.reject(error.getMessage()); }
    }
    @PluginMethod public void getInstalledGames(PluginCall call) {
        if (!requireForeground(call)) return;
        try {
            Intent query = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
            List<ResolveInfo> installed = getContext().getPackageManager().queryIntentActivities(query, 0);
            List<JSONObject> apps = new ArrayList<>();
            Set<String> seen = new HashSet<>();
            boolean includeAll = call.getBoolean("includeAll", false);
            for (ResolveInfo entry : installed) {
                if (entry.activityInfo == null || !entry.activityInfo.enabled) continue;
                String packageName = entry.activityInfo.packageName;
                if (packageName.equals(getContext().getPackageName()) || !seen.add(packageName)) continue;
                String label = entry.loadLabel(getContext().getPackageManager()).toString();
                boolean matched = label.contains("火影") || label.toLowerCase(Locale.ROOT).contains("naruto");
                if (!includeAll && !matched) continue;
                apps.add(new JSONObject().put("packageName", packageName).put("label", label).put("matched", matched));
            }
            Collections.sort(apps, (left, right) -> left.optString("label").compareTo(right.optString("label")));
            boolean matched = false;
            for (JSONObject app : apps) if (app.optBoolean("matched")) matched = true;
            call.resolve(new JSObject().put("apps", new JSONArray(apps)).put("matched", matched));
        } catch (Exception error) { call.reject("无法读取本机可启动应用列表，请重新打开设置页"); }
    }
    @PluginMethod public void startCalibration(PluginCall call) {
        if (!requireForeground(call)) return;
        GameControlService service = GameControlService.current();
        if (service == null) { call.reject("请先开启本应用的无障碍服务"); return; }
        getActivity().runOnUiThread(() -> {
            try {
                service.startCalibration(call.getString("gamePackage", ""), call.getBoolean("includeDismiss", true));
                call.resolve(new JSObject(service.calibrationStatus().toString()));
            } catch (Exception error) { call.reject(error.getMessage()); }
        });
    }
    @PluginMethod public void cancelCalibration(PluginCall call) {
        GameControlService service = GameControlService.current();
        getActivity().runOnUiThread(() -> {
            if (service != null) service.cancelCalibration("校准已取消，保留原配置", true);
            call.resolve();
        });
    }
    @PluginMethod public void configure(PluginCall call) {
        if (!requireForeground(call)) return;
        try {
            if (GameControlService.current() != null && GameControlService.current().isBusy()) throw new Exception("请先停止控制或校准，再修改配置");
            ControlConfig.save(getContext(), new JSONObject(call.getData().toString()));
            call.resolve();
        } catch (Exception error) { call.reject(error.getMessage()); }
    }
    @PluginMethod public void setClipboard(PluginCall call) {
        if (!requireForeground(call)) return;
        String text = call.getString("text", "");
        if (text.isEmpty() || text.length() > 8192) { call.reject("邀请码为空或过长"); return; }
        ((ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("赛事邀请", text));
        call.resolve();
    }
    @PluginMethod public void readClipboard(PluginCall call) {
        if (!requireForeground(call)) return;
        ClipboardManager clipboard = (ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
        ClipData clip = clipboard.getPrimaryClip();
        String text = clip == null || clip.getItemCount() == 0 ? "" : clip.getItemAt(0).coerceToText(getContext()).toString();
        call.resolve(new JSObject().put("text", text));
    }
    @PluginMethod public void openGame(PluginCall call) {
        if (!requireForeground(call)) return;
        try {
            String packageName = call.getString("packageName", ControlConfig.load(getContext()).optString("gamePackage", ""));
            if (!packageName.matches("[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z0-9_]+)+") || packageName.equals(getContext().getPackageName())) throw new Exception("请配置有效的游戏包名");
            Intent intent = getContext().getPackageManager().getLaunchIntentForPackage(packageName);
            if (intent == null) throw new Exception("没有找到该游戏，请检查包名或手动打开游戏");
            getActivity().startActivity(intent);
            call.resolve(new JSObject().put("opened", true));
        } catch (Exception error) { call.reject(error.getMessage()); }
    }
    @PluginMethod public void openAccessibilitySettings(PluginCall call) {
        if (!requireForeground(call)) return;
        getActivity().startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS));
        call.resolve();
    }
    @PluginMethod public void startController(PluginCall call) {
        if (!requireForeground(call)) return;
        GameControlService service = GameControlService.current();
        if (service == null || Build.VERSION.SDK_INT < 24) { call.reject("请先启用无障碍服务；控制功能需要 Android 7 或更新版本"); return; }
        try { service.startController(new JSONObject(call.getData().toString())); call.resolve(new JSObject(service.status().toString())); }
        catch (Exception error) { call.reject(error.getMessage()); }
    }
    @PluginMethod public void stopController(PluginCall call) {
        GameControlService service = GameControlService.current();
        getActivity().runOnUiThread(() -> {
            if (service != null) service.stopController("用户已停止控制");
            call.resolve();
        });
    }
    @PluginMethod public void cancel(PluginCall call) { stopController(call); }
    @PluginMethod public void captureInvitation(PluginCall call) {
        if (!requireForeground(call)) return;
        GameControlService service = GameControlService.current();
        if (service == null) { call.reject("请先启用无障碍服务"); return; }
        getActivity().runOnUiThread(() -> service.diagnosticCapture(call));
    }
    @PluginMethod public void startMatch(PluginCall call) {
        call.reject("开赛只能由已启用的控制端领取本赛事裁判授权命令后执行");
    }
}
