package cn.huoyingshe.tournament;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.graphics.Path;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.DisplayMetrics;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityWindowInfo;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import org.json.JSONObject;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.net.URLEncoder;
import java.net.SocketTimeoutException;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.HashSet;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.ThreadLocalRandom;
import java.util.zip.GZIPInputStream;
import javax.net.ssl.SSLException;

/** Executes finite referee commands while the game stays visible; clipboard access uses a visible focused overlay. */
public class GameControlService extends AccessibilityService {
    private static volatile GameControlService instance;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ScheduledExecutorService network = Executors.newSingleThreadScheduledExecutor();
    private ScheduledFuture<?> pollTask;
    private final Map<String, Long> firstCopies = new HashMap<>();
    private volatile Session session;
    private volatile Operation operation;
    private volatile Acknowledgement acknowledgement;
    private volatile long lastPollAt;
    private volatile String lastError = "";
    private volatile String lastErrorCode = "";
    private volatile String lastAction = "尚未执行控制动作";
    private volatile long nextPollAt;
    private volatile long nextPollAfterMs = 8000;
    private CalibrationOverlay calibration;
    private ClipboardOverlay clipboardOverlay;
    private final Map<Integer, String> windowPackages = new HashMap<>();
    private String lastForegroundPackage = "未知窗口";
    private volatile int generation;

    static GameControlService current() { return instance; }
    @Override protected void onServiceConnected() {
        instance = this;
        if (pollTask == null || pollTask.isCancelled())
            pollTask = network.scheduleWithFixedDelay(this::poll, 0, 1, TimeUnit.SECONDS);
    }
    @Override public void onAccessibilityEvent(AccessibilityEvent event) {
        // SurfaceView games may expose no node tree. Remember only window identity, never game text.
        if (event.getEventType() == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED && event.getWindowId() >= 0) {
            CharSequence name = event.getPackageName();
            if (name != null) windowPackages.put(event.getWindowId(), name.toString());
        } else if (Build.VERSION.SDK_INT >= 28 && event.getEventType() == AccessibilityEvent.TYPE_WINDOWS_CHANGED
            && (event.getWindowChanges() & AccessibilityEvent.WINDOWS_CHANGE_REMOVED) != 0) {
            windowPackages.remove(event.getWindowId());
        }
    }
    @Override public void onInterrupt() {
        // This callback interrupts accessibility feedback (such as speech), not the service connection.
        // We provide no such feedback. Actual unbinding/destruction stops device control below.
    }
    @Override public boolean onUnbind(Intent intent) {
        stopController("无障碍服务已断开，请重新启用控制");
        cancelCalibration("无障碍服务已断开，校准未保存", false);
        instance = null;
        return super.onUnbind(intent);
    }
    @Override public void onDestroy() {
        stopController("无障碍服务已关闭");
        cancelCalibration("无障碍服务已关闭，校准未保存", false);
        instance = null;
        network.shutdown();
        super.onDestroy();
    }
    boolean isRunning() { return session != null; }
    boolean isBusy() { return session != null || operation != null || calibration != null && calibration.isRunning(); }
    JSONObject calibrationStatus() throws Exception {
        return calibration == null ? new JSONObject().put("running", false).put("completed", false) : calibration.status();
    }
    void startCalibration(String gamePackage, boolean includeDismiss) throws Exception {
        if (isBusy()) throw new Exception("请先停止控制或完成当前诊断，再开始校准");
        Intent launch = getPackageManager().getLaunchIntentForPackage(gamePackage);
        if (launch == null || gamePackage.equals(getPackageName())) throw new Exception("请先选择已安装的游戏");
        calibration = new CalibrationOverlay(this, gamePackage, includeDismiss);
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try { startActivity(launch); calibration.show(); }
        catch (Exception error) { calibration.cancel("未能打开游戏，校准未启动", false); throw error; }
    }
    void cancelCalibration(String reason, boolean returnToApp) {
        if (calibration != null) calibration.cancel(reason, returnToApp);
    }

    JSONObject status() throws Exception {
        Session current = session;
        Operation currentOperation = operation;
        Acknowledgement pending = acknowledgement;
        long remaining = current == null ? 0 : Math.max(0, current.warmupDeadline - SystemClock.elapsedRealtime());
        return new JSONObject().put("running", current != null)
            .put("connected", current != null && current.connection.connected(SystemClock.elapsedRealtime()))
            .put("connectionState", current == null ? "stopped" : current.connection.state(SystemClock.elapsedRealtime(), current.warmupDeadline))
            .put("warmupUntil", current == null ? 0 : System.currentTimeMillis() + remaining)
            .put("warmupRemainingSeconds", (remaining + 999) / 1000)
            .put("lastPollAt", lastPollAt).put("lastError", lastError)
            .put("lastErrorCode", lastErrorCode).put("lastAction", lastAction).put("nextPollAfterMs", nextPollAfterMs)
            .put("currentCommandId", currentOperation != null ? currentOperation.id : pending == null ? JSONObject.NULL : pending.commandId)
            .put("stage", currentOperation == null ? "idle" : currentOperation.stage)
            .put("eventId", current == null ? JSONObject.NULL : current.eventId);
    }

    void startController(JSONObject options) throws Exception {
        if (isBusy()) throw new Exception("控制、诊断或校准正在进行，请先停止");
        if (Build.VERSION.SDK_INT < 24) throw new Exception("控制功能需要 Android 7 或更新版本");
        ControlConfig.validate(this, ControlConfig.load(this));
        String base = options.optString("serverUrl", "").replaceAll("/+$", "");
        URI uri = new URI(base);
        boolean debug = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        if (uri.getHost() == null || uri.getUserInfo() != null || uri.getQuery() != null || uri.getFragment() != null ||
            !("https".equals(uri.getScheme()) || debug && "http".equals(uri.getScheme())))
            throw new Exception("服务地址须使用 HTTPS；内部调试版可连接 HTTP 局域网服务");
        String token = options.optString("token", "");
        String eventId = options.optString("eventId", "");
        String deviceId = options.optString("deviceId", "");
        if (token.isEmpty() || token.contains("\n") || token.contains("\r") || eventId.isEmpty() || deviceId.isEmpty())
            throw new Exception("缺少当前赛事的设备令牌、赛事编号或设备编号");
        generation++;
        firstCopies.clear();
        acknowledgement = null;
        lastError = "";
        lastErrorCode = "";
        lastAction = "正在连接服务器，连接确认后显示在线；65 秒内不会复制邀请码";
        lastPollAt = 0;
        nextPollAt = 0;
        session = new Session(base, token, eventId, deviceId, generation);
        network.execute(this::poll);
    }

    void stopController(String reason) {
        Session previous = session;
        Operation interrupted = operation;
        session = null;
        generation++;
        acknowledgement = null;
        main.removeCallbacksAndMessages(null);
        if (clipboardOverlay != null) clipboardOverlay.close();
        operation = null;
        lastError = reason;
        lastErrorCode = "STOPPED";
        lastAction = "本机控制已停止";
        if (interrupted != null) {
            interrupted.finished = true;
            if (interrupted.diagnostic != null) interrupted.diagnostic.reject(reason);
        }
        if (previous != null && !network.isShutdown()) network.execute(() -> {
            if (interrupted != null && interrupted.diagnostic == null) {
                try { request(previous, "ack", new JSONObject().put("deviceId", previous.deviceId).put("compact", true)
                    .put("commandId", interrupted.id).put("success", false).put("error", reason)); }
                catch (Exception ignored) { /* The release still cancels the command when reachable. */ }
            }
            try { request(previous, "release", new JSONObject().put("deviceId", previous.deviceId).put("compact", true)); }
            catch (Exception ignored) { /* Offline stop is immediate locally; server lease expires independently. */ }
        });
    }

    private void poll() {
        Session active = session;
        if (active == null || active.generation != generation) return;
        try {
            long now = SystemClock.elapsedRealtime();
            boolean warming = now < active.warmupDeadline;
            // A heartbeat acquires/renews the lease without consuming any game command.
            // Warmup and long-running UI operations must not look like a disconnected phone.
            if ((warming || operation != null || acknowledgement != null || !active.connection.hasConfirmed())
                && now >= active.nextHeartbeatAt) {
                long seconds = Math.max(0, (active.warmupDeadline - now + 999) / 1000);
                JSONObject heartbeat = request(active, "heartbeat", new JSONObject().put("deviceId", active.deviceId)
                    .put("warmupRemainingSeconds", seconds));
                if (session != active) return;
                JSONObject controller = heartbeat.optJSONObject("controller");
                if (!heartbeat.optBoolean("ok") || controller == null || !controller.optBoolean("online")
                    || !active.deviceId.equals(controller.optString("deviceId")))
                    throw new Exception("服务器未确认本机房主连接，请检查服务版本");
                confirmedContact(active);
                if (warming) lastAction = "已连接服务器，等待旧邀请码失效（" + seconds + " 秒），暂不领取指令";
            }
            if (warming) return;
            Acknowledgement pending = acknowledgement;
            if (pending != null) {
                if (pending.generation != active.generation) return;
                try {
                    if (pending.body.has("inviteText")) {
                        int age = pending.initialAge + (int) ((SystemClock.elapsedRealtime() - pending.createdAt + 999) / 1000);
                        pending.body.put("ageSeconds", age);
                        if (age >= 55) {
                            pending.body.put("success", false).put("error", "邀请码剩余时间不足，未分发");
                            pending.body.remove("inviteText");
                        }
                    }
                    if (SystemClock.elapsedRealtime() >= pending.deadline && pending.body.optBoolean("success")) {
                        pending.body.put("success", false).put("error", "命令已过期，操作结果未及时确认");
                        pending.body.remove("inviteText");
                    }
                    request(active, "ack", pending.body);
                    confirmedContact(active);
                    if (session == active) { acknowledgement = null; nextPollAt = 0; nextPollAfterMs = 1000; }
                } catch (Exception error) {
                    if (session != active) return;
                    active.connection.failed();
                    recordError(error);
                    if (session == active && ++pending.attempts >= 3) {
                        main.post(() -> { if (session == active) {
                            stopController("结果回传失败，控制已停止；不会重复执行点击。" + readableError(error));
                            recordError(error);
                        } });
                    }
                }
                return;
            }
            if (operation != null) return;
            if (SystemClock.elapsedRealtime() < nextPollAt) return;
            long requestStarted = SystemClock.elapsedRealtime();
            JSONObject response = request(active, "poll", new JSONObject().put("deviceId", active.deviceId).put("compact", true));
            if (session != active) return;
            confirmedContact(active);
            if (!lastErrorCode.isEmpty() && !lastErrorCode.equals("ACTION_FAILED")) { lastError = ""; lastErrorCode = ""; }
            long suggested = Math.max(1000, Math.min(8000, response.optLong("pollAfterMs", 8000)));
            nextPollAfterMs = suggested + (suggested >= 2000 ? ThreadLocalRandom.current().nextInt(251) : 0);
            nextPollAt = SystemClock.elapsedRealtime() + nextPollAfterMs;
            JSONObject command = response.optJSONObject("command");
            if (command == null) { lastAction = "已连接赛事，等待裁判和选手准备"; return; }
            String id = command.optString("id", "");
            String type = command.optString("type", "");
            long serverTime = response.optLong("serverTime", 0);
            long expiresAt = command.optLong("expiresAt", 0);
            if (id.isEmpty() || serverTime <= 0) throw new Exception("后端命令格式不正确");
            long deadline = requestStarted + Math.max(0, expiresAt - serverTime);
            Operation next = new Operation(id, type, deadline, active.generation, null);
            operation = next;
            main.post(() -> begin(next));
        } catch (Exception error) {
            if (session == active) {
                active.connection.failed();
                recordError(error);
                nextPollAfterMs = 8000 + ThreadLocalRandom.current().nextInt(251);
                nextPollAt = SystemClock.elapsedRealtime() + nextPollAfterMs;
                active.nextHeartbeatAt = nextPollAt;
                if (error instanceof ControlHttpException && ((ControlHttpException) error).terminal)
                    main.post(() -> { if (session == active) { stopController(readableError(error)); recordError(error); } });
            }
        }
    }

    private void confirmedContact(Session active) {
        if (session != active) return;
        long now = SystemClock.elapsedRealtime();
        active.connection.confirmed(now);
        active.nextHeartbeatAt = now + 5000;
        lastPollAt = System.currentTimeMillis();
        if (!lastErrorCode.equals("ACTION_FAILED")) { lastError = ""; lastErrorCode = ""; }
    }

    private JSONObject request(Session active, String action, JSONObject body) throws Exception {
        URL url = new URL(active.base + "/api/events/" + URLEncoder.encode(active.eventId, "UTF-8") + "/controller/" + action);
        HttpURLConnection connection = (HttpURLConnection) url.openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setRequestMethod("POST");
            connection.setConnectTimeout(5000);
            connection.setReadTimeout(5000);
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            connection.setRequestProperty("Authorization", "Bearer " + active.token);
            connection.setRequestProperty("Accept-Encoding", "gzip");
            byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
            connection.setFixedLengthStreamingMode(bytes.length);
            try (OutputStream output = connection.getOutputStream()) { output.write(bytes); }
            int code = connection.getResponseCode();
            if (code == 404 && "heartbeat".equals(action)) throw new Exception("服务器未提供房主心跳接口，请更新赛事服务后重试");
            if (code < 200 || code >= 300) throw new ControlHttpException(code);
            StringBuilder text = new StringBuilder();
            InputStream input = connection.getInputStream();
            if ("gzip".equalsIgnoreCase(connection.getContentEncoding())) input = new GZIPInputStream(input);
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(input, StandardCharsets.UTF_8))) {
                char[] buffer = new char[4096];
                int size;
                while ((size = reader.read(buffer)) != -1) {
                    text.append(buffer, 0, size);
                    if (text.length() > 1048576) throw new Exception("赛事服务响应过大");
                }
            }
            return new JSONObject(text.toString());
        } finally { connection.disconnect(); }
    }

    void diagnosticCapture(PluginCall call) {
        if (isBusy()) { call.reject("请先停止后台控制或校准，再运行本机诊断"); return; }
        try {
            ControlConfig.validate(this, ControlConfig.load(this));
            Operation next = new Operation("diagnostic-" + System.currentTimeMillis(), "capture_invite", SystemClock.elapsedRealtime() + 25000, generation, call);
            operation = next;
            begin(next);
        } catch (Exception error) { call.reject(error.getMessage()); }
    }

    private boolean valid(Operation current) {
        return operation == current && !current.finished && current.generation == generation && SystemClock.elapsedRealtime() < current.deadline;
    }
    private void begin(Operation current) {
        if (!valid(current)) { finish(current, false, "命令已取消或过期", null, 0); return; }
        try {
            ControlConfig.validate(this, ControlConfig.load(this));
            if (wasAttempted(current.id)) throw new Exception("该命令已经执行过，不会重复点击");
            lastError = "";
            lastErrorCode = "";
            main.postDelayed(() -> {
                if (operation == current && !current.finished) finish(current, false, "操作超时，请在裁判端检查后重试", null, 0);
            }, Math.max(1, current.deadline - SystemClock.elapsedRealtime()));
            if ("capture_invite".equals(current.type)) {
                current.stage = "waiting_game";
                lastAction = "等待游戏房间就绪，取码不会切回启动器";
                // A local, user-initiated diagnostic may open the game once. Remote commands never open an Activity.
                if (current.diagnostic != null) launchGame();
                awaitGame(current, () -> prepareClipboard(current), 5000);
            } else if ("start_match".equals(current.type)) {
                if (current.diagnostic != null || session == null) throw new Exception("没有裁判授权的开赛命令");
                current.stage = "start_match";
                lastAction = "已收到裁判开赛授权，正在复核并点击";
                tap(current, "start", () -> finish(current, true, null, null, 0));
            } else throw new Exception("不支持的控制命令");
        } catch (Exception error) { finish(current, false, error.getMessage(), null, 0); }
    }

    private void prepareClipboard(Operation current) {
        if (!valid(current)) return;
        current.stage = "prepare_clipboard";
        lastAction = "正在通过短暂提示条准备本次取码";
        if (clipboardOverlay == null) clipboardOverlay = new ClipboardOverlay(this);
        clipboardOverlay.prepare("火影社取码:" + current.id, new ClipboardOverlay.Callback() {
            @Override public void success(String ignored) {
                if (!valid(current)) return;
                awaitGame(current, () -> captureInGame(current), 3000);
            }
            @Override public void failure(String message) { finish(current, false, message, null, 0); }
        });
    }
    private void readInvitation(Operation current) {
        if (!valid(current)) return;
        current.stage = "read_clipboard";
        lastAction = "正在通过短暂提示条读取本次邀请码";
        clipboardOverlay.read(new ClipboardOverlay.Callback() {
            @Override public void success(String text) {
                if (!valid(current)) return;
                try {
                    if (text.length() > 8192 || !text.contains("火影忍者") || !text.contains("【") || !text.contains("】") || !text.contains("切磋"))
                        throw new Exception("未读取到本次火影邀请码，请检查复制坐标和游戏界面");
                    String hash = hash(text);
                    Long first = firstCopies.get(hash);
                    if (first == null) { first = current.copyStarted; firstCopies.put(hash, first); }
                    current.inviteFirstObserved = first;
                    int age = (int) Math.max(0, (SystemClock.elapsedRealtime() - first + 999) / 1000);
                    if (age >= 55) throw new Exception("复制到的邀请码已接近或超过有效期，请等待换码后重新请求");
                    current.stage = "restoring_game_focus";
                    lastAction = "邀请码已读取，等待游戏恢复操作焦点";
                    awaitGame(current, () -> {
                        int finalAge = (int) Math.max(0, (SystemClock.elapsedRealtime() - current.inviteFirstObserved + 999) / 1000);
                        if (finalAge >= 55) finish(current, false, "邀请码剩余时间不足，请由裁判重新请求", null, 0);
                        else finish(current, true, null, text, finalAge);
                    }, 3000);
                } catch (Exception error) { finish(current, false, error.getMessage(), null, 0); }
            }
            @Override public void failure(String message) { finish(current, false, message, null, 0); }
        });
    }
    private void awaitGame(Operation current, Runnable ready, long timeoutMs) {
        waitForGameFocus(current, ready, Math.min(current.deadline, SystemClock.elapsedRealtime() + timeoutMs), 0);
    }
    private void waitForGameFocus(Operation current, Runnable ready, long until, int consecutive) {
        if (!valid(current)) return;
        int stable = gameForeground() ? consecutive + 1 : 0;
        if (stable >= 2) { ready.run(); return; }
        if (SystemClock.elapsedRealtime() >= until) {
            finish(current, false, "游戏未获得操作焦点（" + lastForegroundPackage + "），请保持游戏房间全屏并关闭遮挡弹窗；本次未继续点击", null, 0);
            return;
        }
        main.postDelayed(() -> waitForGameFocus(current, ready, until, stable), 150);
    }
    private void captureInGame(Operation current) {
        if (!valid(current)) return;
        current.stage = "invite";
        lastAction = "正在点击已校准的邀请按钮";
        tap(current, "invite", () -> main.postDelayed(() -> {
            current.stage = "copy";
            lastAction = "正在点击已校准的复制按钮";
            current.copyStarted = SystemClock.elapsedRealtime();
            tap(current, "copy", () -> main.postDelayed(() -> {
                if (!valid(current)) return;
                JSONObject coordinates = ControlConfig.load(this).optJSONObject("coordinates");
                if (coordinates != null && coordinates.has("dismiss")) {
                    current.stage = "dismiss";
                    lastAction = "正在点击用户校准的关闭邀请弹层按钮";
                    tap(current, "dismiss", () -> main.postDelayed(() -> readInvitation(current),
                        ControlConfig.load(this).optInt("dismissDelayMs", 700)));
                } else readInvitation(current);
            }, ControlConfig.load(this).optInt("copyDelayMs", 700)));
        }, ControlConfig.load(this).optInt("inviteDelayMs", 700)));
    }
    @SuppressWarnings("deprecation")
    private boolean gameForeground() {
        return packageForeground(ControlConfig.load(this).optString("gamePackage", ""));
    }
    @SuppressWarnings("deprecation")
    boolean packageForeground(String expectedPackage) {
        KeyguardManager keyguard = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
        if (keyguard != null && keyguard.isKeyguardLocked()) { lastForegroundPackage = "锁屏"; return false; }
        if (clipboardOverlay != null && clipboardOverlay.isShowing()) { lastForegroundPackage = "取码提示条"; return false; }
        List<AccessibilityWindowInfo> windows = getWindows();
        List<GameWindowPolicy.Window> observed = new ArrayList<>();
        Set<Integer> visibleIds = new HashSet<>();
        lastForegroundPackage = "未知窗口";
        for (AccessibilityWindowInfo window : windows) {
            visibleIds.add(window.getId());
            AccessibilityNodeInfo application = window.getRoot();
            try {
                CharSequence actual = application == null ? null : application.getPackageName();
                String rootPackage = actual == null ? null : actual.toString();
                String eventPackage = windowPackages.get(window.getId());
                observed.add(new GameWindowPolicy.Window(window.getType() == AccessibilityWindowInfo.TYPE_APPLICATION,
                    window.isFocused(), rootPackage, eventPackage));
                if (window.isFocused()) lastForegroundPackage = rootPackage != null ? rootPackage : eventPackage != null ? eventPackage : "无法识别的焦点窗口";
            } finally {
                if (application != null) application.recycle();
                window.recycle();
            }
        }
        if (!windows.isEmpty()) windowPackages.keySet().retainAll(visibleIds);
        String activePackage = null;
        if (windows.isEmpty()) {
            AccessibilityNodeInfo root = getRootInActiveWindow();
            if (root != null) try {
                CharSequence actual = root.getPackageName();
                activePackage = actual == null ? null : actual.toString();
                if (activePackage != null) lastForegroundPackage = activePackage;
            } finally { root.recycle(); }
        }
        return GameWindowPolicy.matches(expectedPackage, observed, activePackage);
    }
    private void tap(Operation current, String name, Runnable completed) {
        if (!valid(current)) return;
        awaitGame(current, () -> authorizeTap(current, name, completed), 2500);
    }
    private void authorizeTap(Operation current, String name, Runnable completed) {
        if (!valid(current)) return;
        if (current.diagnostic != null) { dispatchCheckedTap(current, name, completed); return; }
        Session active = session;
        if (active == null || active.generation != current.generation) return;
        network.execute(() -> {
            try {
                JSONObject check = request(active, "check", new JSONObject().put("deviceId", active.deviceId).put("commandId", current.id));
                if (check.optBoolean("allowed", false)) confirmedContact(active);
                main.post(() -> {
                    if (!valid(current)) return;
                    if (!check.optBoolean("allowed", false)) {
                        finish(current, false, check.optString("reason", "裁判已撤销或赛事状态已变化"), null, 0);
                        return;
                    }
                    dispatchCheckedTap(current, name, completed);
                });
            } catch (Exception error) {
                recordError(error);
                main.post(() -> finish(current, false, "点击前未能确认裁判授权，已停止本次操作。" + readableError(error), null, 0));
            }
        });
    }
    private void dispatchCheckedTap(Operation current, String name, Runnable completed) {
        if (!valid(current)) return;
        try {
            if (Build.VERSION.SDK_INT < 24) throw new Exception("系统不支持无障碍手势");
            if (!gameForeground()) throw new Exception("点击前游戏焦点发生变化（" + lastForegroundPackage + "），本次已停止，请关闭遮挡弹窗后由裁判重试");
            JSONObject config = ControlConfig.load(this);
            DisplayMetrics screen = ControlConfig.display(this);
            if (screen.widthPixels != config.optInt("screenWidth") || screen.heightPixels != config.optInt("screenHeight"))
                throw new Exception("当前游戏画面尺寸与校准不符，已停止点击");
            JSONObject point = config.getJSONObject("coordinates").getJSONObject(name);
            Path path = new Path();
            path.moveTo((float) (point.getDouble("x") * screen.widthPixels), (float) (point.getDouble("y") * screen.heightPixels));
            // Persist before the irreversible start tap. A crash never causes that command to tap twice.
            if ("start".equals(name)) rememberAttempt(current.id);
            boolean dispatched = dispatchGesture(new GestureDescription.Builder()
                .addStroke(new GestureDescription.StrokeDescription(path, 0, 80)).build(), new GestureResultCallback() {
                @Override public void onCompleted(GestureDescription gestureDescription) { if (valid(current)) completed.run(); }
                @Override public void onCancelled(GestureDescription gestureDescription) { finish(current, false, "点击被系统取消", null, 0); }
            }, main);
            if (!dispatched) throw new Exception("系统未接受点击手势，请检查无障碍服务");
        } catch (Exception error) { finish(current, false, error.getMessage(), null, 0); }
    }
    private void launchGame() throws Exception {
        Intent intent = getPackageManager().getLaunchIntentForPackage(ControlConfig.load(this).optString("gamePackage", ""));
        if (intent == null) throw new Exception("未找到已配置的游戏，请检查包名");
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        startActivity(intent);
    }
    void returnToHost() {
        Intent intent = new Intent(this, MainActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        startActivity(intent);
    }
    private void finish(Operation current, boolean success, String error, String text, int age) {
        if (operation != current || current.finished) return;
        current.finished = true;
        if (clipboardOverlay != null) clipboardOverlay.close();
        operation = null;
        lastError = success ? "" : error == null ? "操作未完成" : error;
        if (success) lastErrorCode = "";
        else if (lastErrorCode.isEmpty()) lastErrorCode = "ACTION_FAILED";
        lastAction = success ? (current.type.equals("capture_invite") ? "本次邀请码读取成功" : "本次开赛手势已完成，实际比赛由裁判确认") : "本次动作停止：" + lastError;
        if (current.diagnostic != null) {
            if (success) current.diagnostic.resolve(new JSObject().put("text", text).put("copiedAt", System.currentTimeMillis())
                .put("ageSeconds", age).put("freshnessVerified", false));
            else current.diagnostic.reject(lastError);
            return;
        }
        Session active = session;
        if (active == null || current.generation != active.generation) return;
        try {
            if (SystemClock.elapsedRealtime() >= current.deadline) { success = false; error = "命令已过期"; }
            JSONObject body = new JSONObject().put("deviceId", active.deviceId).put("commandId", current.id).put("success", success).put("compact", true);
            if (success && text != null) body.put("inviteText", text).put("ageSeconds", age);
            if (!success) body.put("error", error == null ? "操作未完成" : error);
            acknowledgement = new Acknowledgement(current, body);
            network.execute(this::poll);
        } catch (Exception ignored) { lastError = "无法生成操作回执，请停止控制并检查赛事状态"; }
    }
    private void recordError(Exception error) {
        lastError = readableError(error);
        if (error instanceof ControlHttpException) lastErrorCode = "HTTP_" + ((ControlHttpException) error).status;
        else if (error instanceof SocketTimeoutException) lastErrorCode = "TIMEOUT";
        else if (error instanceof UnknownHostException) lastErrorCode = "DNS";
        else if (error instanceof SSLException) lastErrorCode = "TLS";
        else lastErrorCode = "NETWORK";
    }
    private String readableError(Exception error) {
        if (error instanceof SocketTimeoutException) return "连接或响应超时，请检查手机网络和服务器是否在线";
        if (error instanceof UnknownHostException) return "无法解析服务器地址，请检查网络和服务地址";
        if (error instanceof SSLException) return "服务器 TLS 证书验证失败，请检查证书、域名和手机时间；不会跳过验证";
        return error.getMessage() == null ? "无法连接赛事服务，请检查网络" : error.getMessage();
    }
    private static final class ControlHttpException extends Exception {
        final int status;
        final boolean terminal;
        ControlHttpException(int status) {
            super(message(status)); this.status = status;
            terminal = status == 401 || status == 403 || status == 409;
        }
        private static String message(int status) {
            switch (status) {
                case 401: return "登录已失效（401），请返回启动器重新登录后启用控制";
                case 403: return "当前账号没有此赛事的房主控制权限（403）";
                case 404: return "服务器未找到赛事或控制接口（404），请检查服务地址";
                case 409: return "设备租约或赛事状态冲突（409），请检查是否已有另一台设备控制此赛事";
                case 429: return "请求过于频繁（429），请稍后重新启用控制";
                case 502: case 503: case 504: return "赛事服务暂时不可用（" + status + "），请稍后重试";
                default: return "赛事服务请求失败（HTTP " + status + "）";
            }
        }
    }
    private boolean wasAttempted(String id) { return ControlConfig.preferences(this).getStringSet("attempted-starts", new HashSet<>()).contains(id); }
    private void rememberAttempt(String id) throws Exception {
        Set<String> history = new HashSet<>(ControlConfig.preferences(this).getStringSet("attempted-starts", new HashSet<>()));
        if (history.contains(id)) throw new Exception("此开赛命令已尝试执行");
        if (history.size() >= 1000) throw new Exception("本机开赛记录已满，请联系管理员处理");
        history.add(id);
        if (!ControlConfig.preferences(this).edit().putStringSet("attempted-starts", history).commit())
            throw new Exception("无法保存开赛记录，已停止点击");
    }
    private String hash(String text) throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8));
        StringBuilder result = new StringBuilder();
        for (byte value : digest) result.append(String.format("%02x", value & 255));
        return result.toString();
    }
    private static final class Session {
        final String base, token, eventId, deviceId;
        final int generation;
        final long warmupDeadline = SystemClock.elapsedRealtime() + 65000;
        final ControllerConnection connection = new ControllerConnection();
        volatile long nextHeartbeatAt;
        Session(String base, String token, String eventId, String deviceId, int generation) {
            this.base = base; this.token = token; this.eventId = eventId; this.deviceId = deviceId; this.generation = generation;
        }
    }
    private static final class Operation {
        final String id, type;
        final long deadline;
        final int generation;
        final PluginCall diagnostic;
        volatile String stage = "queued";
        volatile boolean finished;
        long copyStarted;
        long inviteFirstObserved;
        Operation(String id, String type, long deadline, int generation, PluginCall diagnostic) {
            this.id = id; this.type = type; this.deadline = deadline; this.generation = generation; this.diagnostic = diagnostic;
        }
    }
    private static final class Acknowledgement {
        final String commandId;
        final JSONObject body;
        final long deadline;
        final int generation;
        final long createdAt = SystemClock.elapsedRealtime();
        final int initialAge;
        int attempts;
        Acknowledgement(Operation operation, JSONObject body) {
            this.commandId = operation.id; this.body = body; this.deadline = operation.deadline; this.generation = operation.generation;
            this.initialAge = body.optInt("ageSeconds", 0);
        }
    }
}
