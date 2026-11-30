import { createApp } from 'vue';
import App from './App.vue';
import './styles/base.css';
import type { PageName } from './nav/navigator';
import { preloadPages, prefetchPages } from './pages';
import { applyAppearance, loadSeeder, stockMiuix } from './stores/appearance';
import { eventId } from './stores/event';
import { token } from './stores/session';

// Paint the stored theme before the first frame, so a dark or Monet launch never flashes the stock light palette.
// The pages App.vue opens at launch load alongside, so the first frame is the finished screen.
applyAppearance();
// index.html fetches a failed stylesheet again, so a page chunk whose CSS did not arrive still loads its script.
addEventListener('vite:preloadError', event => {
  if (/preload CSS/.test(String((event as Event & { payload?: unknown }).payload))) event.preventDefault();
});
const launch: PageName[] = token.value ? ['home', ...(eventId.value ? ['event' as const] : [])] : ['auth'];
Promise.all([stockMiuix.value ? null : loadSeeder().catch(() => {}), preloadPages(launch).catch(() => {})]).finally(() => {
  applyAppearance();
  createApp(App).mount('#app');
  try { sessionStorage.removeItem('hys-boot-retry'); } catch { /* nothing was stored */ }
  prefetchPages();
});
