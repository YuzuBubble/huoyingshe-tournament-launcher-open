import { computed, reactive, shallowReactive, watch } from 'vue';
import { BackGesture, hasBackGesture, type BackGestureEvent } from '../native';
import { Spring, reducedMotion } from '../lib/spring';

export type PageName = 'auth' | 'home' | 'event' | 'connection' | 'appearance' | 'create-event' | 'team-editor'
  | 'rulings' | 'audit' | 'team-match' | 'device-coordinates';
export interface PageEntry { id: number; name: PageName; params: Record<string, string> }

/** A sheet or dialog above every page; back closes the topmost one first. */
export interface Overlay {
  id: number;
  close: () => void;
  /** Follows a predictive back gesture, 0 at rest to 1 committed. */
  progress?: (value: number) => void;
  cancel?: () => void;
}

/** Vetoes popping a page and says why, e.g. leaving an event while this phone is the host controller. */
export type PopGuard = () => string | null;

let seq = 0;
export const stack = shallowReactive<PageEntry[]>([]);
export const overlays = shallowReactive<Overlay[]>([]);
const guards = new Map<number, PopGuard>();

/**
 * How far the top page is displaced, 0 in place to 1 off screen. A push runs it 1 → 0, a pop or committed
 * back gesture runs it to 1. `edge` is the side a back gesture started from, which the page follows.
 */
export const motion = reactive({ mode: 'idle' as 'idle' | 'push' | 'pop' | 'drag', offset: 0, edge: 0, fade: 0 });

const settings: { predictive: boolean; onVeto: (message: string) => void } = { predictive: true, onVeto: () => {} };
export function configureNavigator(options: Partial<typeof settings>) { Object.assign(settings, options); }

// One spring drives every page transition so a gesture hands its velocity straight to the settle: miuix-nav's
// critically damped stiffness 146 with a 0.0025 visibility threshold, about 500 ms.
let finish: (() => void) | null = null;
const pageSpring = new Spring(0, value => {
  motion.offset = value;
  if (pageSpring.value === pageSpring.target && pageSpring.velocity === 0 && finish) { const done = finish; finish = null; done(); }
}, { stiffness: 146, dampingRatio: 1, precision: 0.0025 });

function settle(target: number, done: () => void, velocity?: number) {
  finish?.();
  finish = done;
  if (reducedMotion()) { pageSpring.snap(target); return; }
  pageSpring.to(target, velocity);
}

export const top = computed(() => stack[stack.length - 1]);
export const canPop = computed(() => overlays.length > 0 || (stack.length > 1 && !vetoMessage()));

function vetoMessage() {
  const page = stack[stack.length - 1];
  return page ? guards.get(page.id)?.() ?? null : null;
}

export function guardPage(id: number, guard: PopGuard) {
  guards.set(id, guard);
  return () => guards.delete(id);
}

// ---- history: every page or overlay above the root owns one browser history entry ----
let depth = 0;
let ignorePops = 0;
const historyAvailable = typeof history !== 'undefined' && typeof history.pushState === 'function';

function historyPush() {
  if (!historyAvailable) return;
  depth += 1;
  history.pushState({ hys: depth }, '');
}
function historyDrop(count: number) {
  if (!historyAvailable || count <= 0 || depth <= 0) return;
  const steps = Math.min(count, depth);
  depth -= steps; ignorePops += 1;
  history.go(-steps);
}

function onPopState(event: PopStateEvent) {
  const target = typeof event.state?.hys === 'number' ? event.state.hys : 0;
  if (ignorePops > 0) { ignorePops -= 1; depth = target; return; }
  if (target > depth) { ignorePops += 1; history.go(depth - target); return; } // Forward cannot redo a closed page.
  let steps = depth - target;
  depth = target;
  while (steps-- > 0) {
    if (!back({ fromHistory: true })) { historyPush(); break; }
  }
}

// ---- pages ----
export function resetTo(...entries: { name: PageName; params?: Record<string, string> }[]) {
  const layers = stack.length - 1 + overlays.length;
  overlays.splice(0).forEach(overlay => overlay.close());
  pageSpring.snap(0); finish = null;
  stack.splice(0, stack.length, ...entries.map(entry => ({ id: ++seq, name: entry.name, params: entry.params ?? {} })));
  motion.mode = 'idle'; motion.fade += 1;
  historyDrop(layers);
  depth = 0;
  for (let i = 1; i < stack.length; i += 1) historyPush();
}

export function push(name: PageName, params: Record<string, string> = {}) {
  const entry = { id: ++seq, name, params };
  stack.push(entry);
  historyPush();
  motion.mode = 'push'; motion.edge = 0;
  pageSpring.snap(1);
  settle(0, () => { motion.mode = 'idle'; });
  return entry.id;
}

/** Removes every page above `name` (or above the root) without animating, e.g. before opening an event. */
export function popTo(name?: PageName) {
  const index = name ? stack.findIndex(entry => entry.name === name) : 0;
  if (index < 0 || index >= stack.length - 1) return;
  const removed = stack.splice(index + 1);
  removed.forEach(entry => guards.delete(entry.id));
  historyDrop(removed.length);
}

/** Replaces the top page with `name`: the new page slides in over the old one, which then leaves the stack. */
export function replace(name: PageName, params: Record<string, string> = {}) {
  const old = stack[stack.length - 1];
  if (!old || stack.length === 1) { push(name, params); return; }
  stack.push({ id: ++seq, name, params });
  motion.mode = 'push'; motion.edge = 0;
  pageSpring.snap(1);
  settle(0, () => {
    motion.mode = 'idle';
    const index = stack.findIndex(entry => entry.id === old.id);
    if (index >= 0) stack.splice(index, 1);
    guards.delete(old.id);
  });
}

function popPage(velocity?: number) {
  const page = stack[stack.length - 1];
  if (!page || stack.length <= 1) return false;
  const veto = vetoMessage();
  if (veto) { settings.onVeto(veto); return false; }
  if (motion.mode !== 'drag') { motion.mode = 'pop'; motion.edge = 0; pageSpring.snap(motion.offset); }
  else motion.mode = 'pop';
  settle(1, () => {
    const index = stack.findIndex(entry => entry.id === page.id);
    if (index > 0) stack.splice(index, 1);
    guards.delete(page.id);
    motion.mode = 'idle'; pageSpring.snap(0);
  }, velocity);
  return true;
}

// ---- overlays ----
export function openOverlay(overlay: Omit<Overlay, 'id'>) {
  const entry: Overlay = { ...overlay, id: ++seq };
  overlays.push(entry);
  historyPush();
  return entry.id;
}

/** Called by an overlay that closed itself (after an action, a scrim tap) to drop its history entry. */
export function overlayClosed(id: number) {
  const index = overlays.findIndex(overlay => overlay.id === id);
  if (index < 0) return;
  overlays.splice(index, 1);
  historyDrop(1);
}

/**
 * Closes the topmost overlay, else pops the top page. Returns false when nothing could go back, so a
 * caller (history, Android) knows the root keeps the gesture.
 */
export function back(options: { fromHistory?: boolean; velocity?: number } = {}) {
  const overlay = overlays[overlays.length - 1];
  if (overlay) {
    overlays.pop();
    if (!options.fromHistory) historyDrop(1);
    overlay.close();
    return true;
  }
  const popped = popPage(options.velocity);
  if (popped && !options.fromHistory) historyDrop(1);
  return popped;
}

// ---- back gestures: Android predictive back, or a finger dragging the page on touch screens ----
let gesture: { overlay: Overlay | null } | null = null;

export function gestureStart(edge: number) {
  if (!settings.predictive) return false;
  const overlay = overlays[overlays.length - 1] ?? null;
  if (!overlay && (stack.length <= 1 || vetoMessage())) return false;
  gesture = { overlay };
  if (!overlay) { finish?.(); finish = null; pageSpring.stop(); motion.mode = 'drag'; motion.edge = edge; motion.offset = 0; }
  else overlay.progress?.(0);
  return true;
}

export function gestureProgress(progress: number) {
  if (!gesture) return;
  const value = Math.min(1, Math.max(0, progress));
  if (gesture.overlay) gesture.overlay.progress?.(value);
  else { pageSpring.snap(value); motion.mode = 'drag'; }
}

export function gestureCancel(velocity?: number) {
  const current = gesture; gesture = null;
  if (!current) return;
  if (current.overlay) { current.overlay.cancel?.(); return; }
  settle(0, () => { motion.mode = 'idle'; }, velocity);
}

export function gestureCommit(velocity?: number) {
  const current = gesture; gesture = null;
  if (!current) { back(); return; }
  if (current.overlay) { back(); return; }
  back({ velocity });
}

export function startNavigator() {
  if (historyAvailable) {
    history.replaceState({ hys: 0 }, '');
    addEventListener('popstate', onPopState);
  }
  if (!hasBackGesture) return;
  // Android only hands back to the web layer while something can be popped; otherwise the system
  // keeps the gesture and plays its back-to-home animation.
  watch(canPop, enabled => { void BackGesture.setEnabled({ enabled }).catch(() => {}); }, { immediate: true });
  void BackGesture.addListener('backStarted', (event: BackGestureEvent) => { gestureStart(event.swipeEdge); });
  void BackGesture.addListener('backProgressed', (event: BackGestureEvent) => { gestureProgress(event.progress); });
  void BackGesture.addListener('backCancelled', () => { gestureCancel(); });
  void BackGesture.addListener('backInvoked', () => { gestureCommit(); });
}
