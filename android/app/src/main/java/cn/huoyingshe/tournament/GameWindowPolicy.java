package cn.huoyingshe.tournament;

import java.util.List;

/** Chooses a game window from the current focus snapshot, never from visibility alone. */
final class GameWindowPolicy {
    private GameWindowPolicy() {}

    static final class Window {
        final boolean application;
        final boolean focused;
        final String rootPackage;
        final String eventPackage;

        // eventPackage must belong to this exact window ID, as verified by the service.
        Window(boolean application, boolean focused, String rootPackage, String eventPackage) {
            this.application = application;
            this.focused = focused;
            this.rootPackage = rootPackage;
            this.eventPackage = eventPackage;
        }
    }

    static boolean matches(String expectedPackage, List<Window> windows, String activeRootPackage) {
        if (expectedPackage == null || expectedPackage.trim().isEmpty() || windows == null) return false;
        // An active root is a fallback only when no interactive window snapshot is available.
        if (windows.isEmpty()) return expectedPackage.equals(activeRootPackage);

        boolean foundFocused = false;
        for (Window window : windows) {
            if (window == null) return false;
            if (!window.focused) continue;
            foundFocused = true;
            if (!window.application) return false;
            String actual = window.rootPackage;
            if (actual == null || actual.isEmpty()) actual = window.eventPackage;
            if (!expectedPackage.equals(actual)) return false;
        }
        return foundFocused;
    }
}
