package cn.huoyingshe.tournament;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.DisplayMetrics;
import android.view.WindowManager;
import org.json.JSONObject;

final class ControlConfig {
    private ControlConfig() {}
    static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences("game-control", Context.MODE_PRIVATE);
    }
    static JSONObject load(Context context) {
        try { return new JSONObject(preferences(context).getString("configuration", "{}")); }
        catch (Exception ignored) { return new JSONObject(); }
    }
    static void save(Context context, JSONObject config) throws Exception {
        save(context, config, false);
    }
    static void save(Context context, JSONObject config, boolean replaceCoordinates) throws Exception {
        JSONObject merged = load(context);
        if (config.has("gamePackage") && !config.optString("gamePackage").equals(merged.optString("gamePackage"))) {
            merged.remove("coordinates"); merged.remove("screenWidth"); merged.remove("screenHeight");
        }
        java.util.Iterator<String> keys = config.keys();
        while (keys.hasNext()) {
            String key = keys.next();
            if (key.equals("coordinates") && !replaceCoordinates) {
                JSONObject previous = merged.optJSONObject("coordinates");
                if (previous == null) previous = new JSONObject();
                JSONObject updates = config.getJSONObject("coordinates");
                java.util.Iterator<String> coordinateKeys = updates.keys();
                while (coordinateKeys.hasNext()) {
                    String coordinate = coordinateKeys.next();
                    if (updates.isNull(coordinate)) previous.remove(coordinate);
                    else previous.put(coordinate, updates.get(coordinate));
                }
                merged.put(key, previous);
            } else merged.put(key, config.get(key));
        }
        validatePackage(context, merged);
        if (config.has("coordinates") || config.has("screenWidth") || config.has("screenHeight")) validate(context, merged);
        preferences(context).edit().putString("configuration", merged.toString()).apply();
    }
    private static void validatePackage(Context context, JSONObject config) throws Exception {
        String gamePackage = config.optString("gamePackage", "");
        if (!gamePackage.matches("[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z0-9_]+)+") || gamePackage.equals(context.getPackageName()))
            throw new Exception("请填写实际游戏包名，不能填写启动器自身包名");
    }
    static void validate(Context context, JSONObject config) throws Exception {
        validatePackage(context, config);
        if (config.optInt("screenWidth") < 100 || config.optInt("screenHeight") < 100)
            throw new Exception("请填写游戏画面的实际像素宽高");
        JSONObject coordinates = config.optJSONObject("coordinates");
        for (String name : new String[]{"invite", "copy", "start", "dismiss"}) {
            if (name.equals("dismiss") && (coordinates == null || !coordinates.has(name))) continue;
            JSONObject point = coordinates == null ? null : coordinates.optJSONObject(name);
            double x = point == null ? Double.NaN : point.optDouble("x", Double.NaN);
            double y = point == null ? Double.NaN : point.optDouble("y", Double.NaN);
            if (Double.isNaN(x) || Double.isInfinite(x) || Double.isNaN(y) || Double.isInfinite(y) || x <= 0 || x >= 1 || y <= 0 || y >= 1)
                throw new Exception("请校准 " + name + " 按钮，坐标须大于 0 且小于 1");
        }
        for (String name : new String[]{"inviteDelayMs", "copyDelayMs", "dismissDelayMs"}) {
            int delay = config.optInt(name, 700);
            if (delay < 200 || delay > 3000) throw new Exception("按钮等待时间须为 200 至 3000 毫秒");
        }
    }
    static boolean configured(Context context) {
        try { validate(context, load(context)); return true; } catch (Exception ignored) { return false; }
    }
    @SuppressWarnings("deprecation")
    static DisplayMetrics display(Context context) {
        DisplayMetrics metrics = new DisplayMetrics();
        ((WindowManager) context.getSystemService(Context.WINDOW_SERVICE)).getDefaultDisplay().getRealMetrics(metrics);
        return metrics;
    }
}
