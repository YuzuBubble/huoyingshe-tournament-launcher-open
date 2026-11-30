package cn.huoyingshe.tournament;

/** Local status reflects a confirmed server response, never just an enabled switch. */
final class ControllerConnection {
    private volatile long confirmedAt = -1;
    private volatile boolean failed;

    void confirmed(long now) { confirmedAt = now; failed = false; }
    void failed() { failed = true; }
    boolean hasConfirmed() { return confirmedAt >= 0; }
    boolean connected(long now) { return hasConfirmed() && !failed && now - confirmedAt <= 20_000; }
    String state(long now, long warmupUntil) {
        if (!connected(now)) return failed || hasConfirmed() ? "disconnected" : "connecting";
        return now < warmupUntil ? "warming" : "ready";
    }
}
