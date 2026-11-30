import { defineAsyncComponent, type Component } from 'vue';
import type { PageName } from '../nav/navigator';
import PageLoadError from '../ui/PageLoadError.vue';

// Every page is its own chunk. The pages on the launch stack load before the first mount (main.ts), the rest are
// fetched once the browser is idle, so a push never waits on the network and sign-in never parses the referee desk.
const loaders: Record<PageName, () => Promise<{ default: Component }>> = {
  auth: () => import('./AuthPage.vue'),
  home: () => import('./HomePage.vue'),
  event: () => import('./EventPage.vue'),
  connection: () => import('./ConnectionPage.vue'),
  appearance: () => import('./AppearancePage.vue'),
  'create-event': () => import('./CreateEventPage.vue'),
  'team-editor': () => import('./TeamEditorPage.vue'),
  rulings: () => import('./RulingsPage.vue'),
  audit: () => import('./AuditPage.vue'),
  'team-match': () => import('./TeamMatchPage.vue'),
  'device-coordinates': () => import('./DeviceCoordinatesPage.vue'),
};

/** Secondary pages the desktop layout opens as a drawer over the page beneath, rather than a full screen. */
export const drawerPages: ReadonlySet<PageName> = new Set<PageName>(['connection', 'appearance', 'create-event', 'team-editor', 'rulings', 'audit', 'team-match', 'device-coordinates']);

// A chunk that fails to arrive (a dropped connection) is asked for once more, then the page offers a reload.
export const pages = Object.fromEntries(Object.entries(loaders).map(([name, loader]) => [name, defineAsyncComponent({
  loader,
  errorComponent: PageLoadError,
  onError: (_error, retry, fail, attempts) => { if (attempts <= 1) setTimeout(retry, 600); else fail(); },
})])) as Record<PageName, Component>;

export function preloadPages(names: PageName[]) {
  return Promise.all(names.map(name => loaders[name]()));
}

/** Fetches the remaining page chunks one at a time while the main thread is idle. */
export function prefetchPages() {
  const queue = Object.values(loaders);
  const idle = (callback: () => void) => typeof requestIdleCallback === 'function' ? requestIdleCallback(callback, { timeout: 4000 }) : setTimeout(callback, 1200);
  const next = () => { const load = queue.shift(); if (load) void load().catch(() => {}).finally(() => idle(next)); };
  idle(next);
}
