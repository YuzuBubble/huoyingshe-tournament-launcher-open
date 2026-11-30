import { computed, ref } from 'vue';

export const now = ref(Date.now());
/** Server time minus device time, from the latest snapshot; countdowns never trust the device clock alone. */
export const serverOffset = ref(0);
export const serverNow = computed(() => now.value + serverOffset.value);

export function syncServerTime(serverTime: number) { serverOffset.value = serverTime - Date.now(); reschedule(); }

// Every countdown shows whole seconds, so the clock ticks once a second, just after each server-second boundary,
// and the digits flip together. It sleeps while the page is hidden and catches up on return.
let timer: ReturnType<typeof setTimeout> | undefined;
let running = false;
function tick() {
  now.value = Date.now();
  reschedule();
}
function reschedule() {
  clearTimeout(timer);
  if (!running || (typeof document !== 'undefined' && document.hidden)) return;
  const phase = (Date.now() + serverOffset.value) % 1000;
  timer = setTimeout(tick, 1000 - phase + 8);
}
function visibility() { if (!document.hidden) tick(); else clearTimeout(timer); }
export function startClock() {
  running = true;
  document.addEventListener('visibilitychange', visibility);
  tick();
}
export function stopClock() { running = false; clearTimeout(timer); document.removeEventListener('visibilitychange', visibility); }
