<script setup lang="ts">
import { onBeforeUnmount, onMounted, watch } from 'vue';
import StackHost from './nav/StackHost.vue';
import { back, configureNavigator, popTo, push, replace, resetTo, stack, startNavigator, top } from './nav/navigator';
import { drawerPages, pages } from './pages';
import { appearance } from './stores/appearance';
import { startClock, stopClock } from './stores/clock';
import { loadNativeConfig, startNativeStatus, stopNativeStatus } from './stores/device';
import { connected, eventId, leaveEvent, restoreSession, resync, stopPolling } from './stores/event';
import { error } from './stores/feedback';
import { token } from './stores/session';
import Feedback from './ui/Feedback.vue';

// Navigation follows the session: no token shows sign-in, a token shows the event list, an open event sits above it.
// Every way out of an event (back, the gesture, 切换赛事) pops its page, and popping it leaves the event.
resetTo(...(token.value ? [{ name: 'home' as const }, ...(eventId.value ? [{ name: 'event' as const }] : [])] : [{ name: 'auth' as const }]));

watch(token, (value, previous) => {
  if (!value) resetTo({ name: 'auth' });
  else if (!previous) resetTo({ name: 'home' }, ...(eventId.value ? [{ name: 'event' as const }] : []));
});
watch(eventId, value => {
  const open = stack.some(entry => entry.name === 'event');
  if (!value && open) { if (top.value?.name === 'event') back(); else popTo('home'); }
  if (value && !open && token.value) {
    if (top.value?.name === 'create-event') replace('event');
    else { popTo('home'); push('event'); }
  }
});
watch(() => stack.some(entry => entry.name === 'event'), open => { if (!open && eventId.value) void leaveEvent(); });

configureNavigator({ predictive: appearance.predictiveBack, onVeto: message => { error.value = message; } });
watch(() => appearance.predictiveBack, predictive => configureNavigator({ predictive }));

async function visibility() {
  if (!document.hidden) await loadNativeConfig();
  await resync(document.hidden);
}
function resumeFromHistory(event: PageTransitionEvent) {
  if (event.persisted) void visibility();
}
function offline() { connected.value = false; void resync(true); }
function pagehide() { connected.value = false; void resync(true); }
onMounted(async () => {
  startNavigator();
  startClock();
  startNativeStatus();
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('pageshow', resumeFromHistory);
  window.addEventListener('pagehide', pagehide);
  window.addEventListener('online', visibility);
  window.addEventListener('offline', offline);
  await loadNativeConfig();
  await restoreSession();
});
onBeforeUnmount(() => {
  stopClock(); stopNativeStatus(); stopPolling();
  document.removeEventListener('visibilitychange', visibility);
  window.removeEventListener('pageshow', resumeFromHistory);
  window.removeEventListener('pagehide', pagehide);
  window.removeEventListener('online', visibility);
  window.removeEventListener('offline', offline);
});
</script>

<template>
  <StackHost :pages="pages" :drawers="drawerPages" />
  <Feedback />
</template>
