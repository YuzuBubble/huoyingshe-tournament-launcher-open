package cn.huoyingshe.tournament;

import org.junit.Test;
import static org.junit.Assert.*;

public class ControllerConnectionTest {
    @Test public void enabledIsNotConnectedBeforeResponse() {
        ControllerConnection c = new ControllerConnection();
        assertFalse(c.connected(100));
        assertEquals("connecting", c.state(100, 65_000));
    }
    @Test public void confirmedWarmupIsOnlineButNotReady() {
        ControllerConnection c = new ControllerConnection(); c.confirmed(100);
        assertTrue(c.connected(200)); assertEquals("warming", c.state(200, 65_000));
    }
    @Test public void warmupAloneCannotMarkUnconfirmedReady() {
        assertEquals("connecting", new ControllerConnection().state(70_000, 65_000));
    }
    @Test public void recentConfirmedConnectionBecomesReadyAfterWarmup() {
        ControllerConnection c = new ControllerConnection(); c.confirmed(60_000);
        assertEquals("ready", c.state(65_000, 65_000));
    }
    @Test public void noResponseForTwentySecondsBecomesDisconnected() {
        ControllerConnection c = new ControllerConnection(); c.confirmed(100);
        assertTrue(c.connected(20_100)); assertFalse(c.connected(20_101));
        assertEquals("disconnected", c.state(20_101, 65_000));
    }
    @Test public void failedRequestIsVisibleAndSuccessfulRetryRecovers() {
        ControllerConnection c = new ControllerConnection(); c.failed();
        assertEquals("disconnected", c.state(100, 65_000));
        c.confirmed(200); assertEquals("warming", c.state(201, 65_000));
        c.failed(); assertFalse(c.connected(202));
        c.confirmed(65_000); assertEquals("ready", c.state(65_001, 65_000));
    }
}
