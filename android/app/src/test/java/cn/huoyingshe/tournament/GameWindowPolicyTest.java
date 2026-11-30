package cn.huoyingshe.tournament;

import org.junit.Test;
import java.util.Arrays;
import java.util.Collections;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

public class GameWindowPolicyTest {
    private static final String GAME = "cn.test.game";
    private static final String HOST = "cn.huoyingshe.tournament";
    private static final String SYSTEM = "com.android.systemui";

    @Test public void surfaceViewWithoutRootUsesItsWindowEventIdentity() {
        assertTrue(GameWindowPolicy.matches(GAME, Collections.singletonList(
            new GameWindowPolicy.Window(true, true, null, GAME)), null));
        assertTrue(GameWindowPolicy.matches(GAME, Collections.singletonList(
            new GameWindowPolicy.Window(true, true, "", GAME)), null));
    }

    @Test public void anotherApplicationWithFocusBlocksTheVisibleGame() {
        assertFalse(GameWindowPolicy.matches(GAME, Arrays.asList(
            new GameWindowPolicy.Window(true, false, GAME, GAME),
            new GameWindowPolicy.Window(true, true, HOST, HOST)), GAME));
    }

    @Test public void focusedSystemDialogCannotFallBackToTheGameRoot() {
        assertFalse(GameWindowPolicy.matches(GAME, Arrays.asList(
            new GameWindowPolicy.Window(true, false, GAME, GAME),
            new GameWindowPolicy.Window(false, true, SYSTEM, SYSTEM)), GAME));
    }

    @Test public void ourFocusedClipboardOverlayBlocksGameTaps() {
        assertFalse(GameWindowPolicy.matches(GAME, Arrays.asList(
            new GameWindowPolicy.Window(true, false, GAME, GAME),
            new GameWindowPolicy.Window(false, true, HOST, HOST)), GAME));
    }

    @Test public void nonApplicationWindowCannotPassWithAGamePackage() {
        assertFalse(GameWindowPolicy.matches(GAME, Collections.singletonList(
            new GameWindowPolicy.Window(false, true, GAME, GAME)), GAME));
    }

    @Test public void snapshotWithoutFocusDoesNotUseAnOldActiveRoot() {
        assertFalse(GameWindowPolicy.matches(GAME, Collections.singletonList(
            new GameWindowPolicy.Window(true, false, GAME, GAME)), GAME));
    }

    @Test public void conflictingFocusedWindowsAreRejectedInEitherOrder() {
        GameWindowPolicy.Window game = new GameWindowPolicy.Window(true, true, GAME, GAME);
        GameWindowPolicy.Window other = new GameWindowPolicy.Window(true, true, HOST, HOST);
        assertFalse(GameWindowPolicy.matches(GAME, Arrays.asList(game, other), GAME));
        assertFalse(GameWindowPolicy.matches(GAME, Arrays.asList(other, game), GAME));
    }

    @Test public void unknownFocusedWindowCannotUseTheActiveRootFallback() {
        assertFalse(GameWindowPolicy.matches(GAME, Collections.singletonList(
            new GameWindowPolicy.Window(true, true, null, null)), GAME));
    }

    @Test public void activeRootFallbackRequiresAnEmptyWindowSnapshot() {
        assertTrue(GameWindowPolicy.matches(GAME, Collections.emptyList(), GAME));
        assertFalse(GameWindowPolicy.matches(GAME, Collections.emptyList(), HOST));
        assertFalse(GameWindowPolicy.matches(GAME, Collections.emptyList(), null));
        assertFalse(GameWindowPolicy.matches(GAME, null, GAME));
    }

    @Test public void currentRootTakesPriorityOverAnOlderWindowEvent() {
        assertTrue(GameWindowPolicy.matches(GAME, Collections.singletonList(
            new GameWindowPolicy.Window(true, true, GAME, HOST)), null));
        assertFalse(GameWindowPolicy.matches(GAME, Collections.singletonList(
            new GameWindowPolicy.Window(true, true, HOST, GAME)), GAME));
    }

    @Test public void unfocusedOverlaysDoNotOverrideTheFocusedGame() {
        assertTrue(GameWindowPolicy.matches(GAME, Arrays.asList(
            new GameWindowPolicy.Window(false, false, HOST, HOST),
            new GameWindowPolicy.Window(true, true, GAME, GAME)), null));
    }

    @Test public void missingExpectedPackageNeverAllowsTaps() {
        assertFalse(GameWindowPolicy.matches(null, Collections.emptyList(), null));
        assertFalse(GameWindowPolicy.matches("", Collections.emptyList(), ""));
        assertFalse(GameWindowPolicy.matches(" ", Collections.emptyList(), " "));
    }
}
