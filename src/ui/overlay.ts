import { nextTick, onBeforeUnmount, ref, watch, type Ref } from 'vue';
import { Spring, type SpringOptions } from '../lib/spring';
import { openOverlay, overlayClosed } from '../nav/navigator';

/**
 * Shared presence logic for sheets, dialogs and popups: registers the overlay as a back layer while open,
 * animates `presence` 0 → 1 → 0 with the given springs, and follows predictive back through `gesture`.
 */
export function useOverlay(open: Ref<boolean>, options: { enter: SpringOptions; exit: SpringOptions; onClosed?: () => void }) {
  const presence = ref(0);
  const gesture = ref(0);
  const mounted = ref(open.value);
  let id: number | null = null;
  let restoreFocus: HTMLElement | null = null;
  const enter = new Spring(0, value => { presence.value = value; settle(); }, options.enter);
  const exit = new Spring(0, value => { presence.value = value; settle(); }, options.exit);
  const back = new Spring(0, value => { gesture.value = value; }, { stiffness: 380, dampingRatio: 1 });

  function settle() {
    if (!open.value && presence.value <= 0.001) { mounted.value = false; gesture.value = 0; options.onClosed?.(); }
  }

  watch(open, async value => {
    if (value) {
      restoreFocus = document.activeElement as HTMLElement | null;
      mounted.value = true; gesture.value = 0;
      id = openOverlay({
        close: () => { id = null; open.value = false; },
        progress: p => back.snap(p),
        cancel: () => back.to(0),
      });
      exit.stop(); enter.snap(presence.value); enter.to(1);
      await nextTick();
    } else {
      if (id !== null) { const closing = id; id = null; overlayClosed(closing); }
      enter.stop(); exit.snap(presence.value); exit.to(0);
      restoreFocus?.focus?.({ preventScroll: true }); restoreFocus = null;
    }
  }, { immediate: true });

  onBeforeUnmount(() => {
    enter.stop(); exit.stop(); back.stop();
    if (id !== null) { overlayClosed(id); id = null; }
  });

  return { presence, gesture, mounted };
}

/** Focuses the first focusable element inside `root`, else the root itself. */
export function focusFirst(root: HTMLElement | null) {
  if (!root) return;
  const target = root.querySelector<HTMLElement>('input:not([disabled]), textarea:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])');
  (target ?? root).focus({ preventScroll: true });
}
