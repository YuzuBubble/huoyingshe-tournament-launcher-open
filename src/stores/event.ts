import { ref, shallowRef } from 'vue';
import { ApiError, request } from '../api';
import { GameControl, isNative } from '../native';
import { forget, store, stored } from '../lib/storage';
import type { EventListItem, RefereeRoom, Snapshot, TournamentConfig, UnchangedSnapshot, User } from '../types';
import { serverNow, syncServerTime } from './clock';
import { busy, run, setRecovery, toast } from './feedback';
import { forgetToken, normaliseServer, registrationCodeRequired, rememberServer, rememberToken, server, token, user } from './session';

// Snapshots are replaced whole and never edited in place, so they stay shallow: no deep proxies over every round,
// team and log line, and one change notification per adopted snapshot.
export const events = shallowRef<EventListItem[]>([]);
export const eventsLoaded = ref(false);
export const snapshot = shallowRef<Snapshot | null>(null);
export const eventId = ref(stored('hys-event'));
export const connected = ref(false);
export const pollAfterMs = ref(5000);
// Room A has the original event ID. Other rooms use an uppercase spreadsheet-style suffix.
export const primaryEventId = (id: string) => id.replace(/-[A-Z]+$/, '');

let pollTimer: ReturnType<typeof setTimeout> | undefined;
let refreshTask: Promise<void> | null = null;
let disposed = false;

/** Accepts a full snapshot unless it is older than what is on screen for the same event. */
function adopt(value: Snapshot) {
  if (snapshot.value?.event.id === value.event.id && snapshot.value.version > value.version) return;
  snapshot.value = value;
  syncServerTime(value.serverTime);
  connected.value = true;
  pollAfterMs.value = value.pollAfterMs || 5000;
  schedulePoll();
}

function setEvent(id: string) {
  eventId.value = id;
  if (id) store('hys-event', id); else forget('hys-event');
}

export async function refresh(force = false) {
  if (refreshTask) { await refreshTask; if (!force) return; }
  if (!token.value) return;
  const requestedEvent = eventId.value;
  const requestedToken = token.value;
  refreshTask = (async () => {
    try {
      if (requestedEvent) {
        // `since` asks for a 135-byte summary when nothing changed; a forced refresh always takes the full snapshot.
        // A new release can become eligible at midnight without changing the stored event revision.
        const day = (ms: number) => Math.floor((ms + 8 * 3600_000) / 86_400_000);
        const newDay = snapshot.value?.bpConfig?.canConfigure && day(snapshot.value.serverTime) !== day(serverNow.value);
        const since = !force && !newDay && snapshot.value?.event.id === requestedEvent ? `?since=${snapshot.value.version}` : '';
        const value = await request<Snapshot | UnchangedSnapshot>(server.value, `/events/${requestedEvent}${since}`, requestedToken);
        if (eventId.value !== requestedEvent || token.value !== requestedToken) return;
        if ('unchanged' in value) {
          // Never let the summary overwrite the snapshot; it only refreshes time, device and cadence.
          if (snapshot.value && snapshot.value.version === value.version) {
            snapshot.value = { ...snapshot.value, controller: value.controller };
            syncServerTime(value.serverTime);
            pollAfterMs.value = value.pollAfterMs;
            connected.value = true;
          }
        } else adopt(value);
      } else {
        const value = await request<{ events: EventListItem[] }>(server.value, '/events?combined=1', requestedToken);
        if (!eventId.value && token.value === requestedToken) {
          events.value = value.events; eventsLoaded.value = true; connected.value = true; pollAfterMs.value = 15000;
        }
      }
    } catch (e) {
      if (token.value !== requestedToken || eventId.value !== requestedEvent) return;
      connected.value = false;
      if (e instanceof ApiError && e.status === 401) clearSession();
      else if (e instanceof ApiError && (e.status === 403 || e.status === 404)) { setEvent(''); snapshot.value = null; }
    }
  })();
  try { await refreshTask; } finally { refreshTask = null; }
}

export function schedulePoll(delay = pollAfterMs.value) {
  clearTimeout(pollTimer);
  if (disposed || document.hidden || !token.value) return;
  pollTimer = setTimeout(async () => {
    if (!busy.value) await refresh();
    schedulePoll(connected.value ? pollAfterMs.value : 15000);
  }, Math.max(1000, Math.min(30000, delay)));
}

/** Background stops interface polling; returning to the foreground re-syncs a full snapshot first. */
export async function resync(hidden: boolean) {
  clearTimeout(pollTimer);
  if (hidden || !token.value) return;
  connected.value = false;
  await refresh(true);
  schedulePoll();
}

export function stopPolling() { disposed = true; clearTimeout(pollTimer); }

export async function readServerHealth(base = server.value) {
  const health = await request<{ registrationCodeRequired?: boolean }>(base, '/health');
  registrationCodeRequired.value = !!health.registrationCodeRequired;
  return health;
}

export async function restoreSession() {
  await readServerHealth().catch(() => {});
  if (token.value) await run(async () => { user.value = (await request<{ user: User }>(server.value, '/auth/me', token.value)).user; await refresh(); });
  schedulePoll();
}

export interface Credentials { username: string; password: string; displayName?: string; registrationCode?: string }
export function authenticate(register: boolean, form: Credentials) {
  return run(async () => {
    if (isNative && !server.value) throw new Error('请先填写举办方提供的服务器地址');
    const body = register ? form : { username: form.username, password: form.password };
    const result = await request<{ token: string; user: User }>(server.value, register ? '/auth/register' : '/auth/login', '', body);
    rememberToken(result.token); user.value = result.user;
    await refresh();
    schedulePoll();
  });
}

export function clearSession() {
  forgetToken(); snapshot.value = null; setEvent(''); connected.value = false;
  events.value = []; eventsLoaded.value = false;
  clearTimeout(pollTimer);
  if (isNative) void GameControl.stopController().catch(() => {});
}

export function logout() {
  return run(async () => { await request(server.value, '/auth/logout', token.value, {}).catch(() => {}); clearSession(); });
}

export function openEvent(id: string) {
  return run(async () => { const value = await request<Snapshot>(server.value, `/events/${id}`, token.value); setEvent(id); adopt(value); });
}

// Claim and enter in one operation. Releasing a different room never moves the current desk.
export function refereeRoom(room: RefereeRoom, operation: 'claim' | 'release' | 'enter') {
  return run(async () => {
    const from = eventId.value;
    const auth = token.value;
    const current = snapshot.value?.refereeRooms?.find(item => item.eventId === room.eventId);
    if (!current || current.teamMatchId !== room.teamMatchId || current.claimId !== room.claimId) {
      throw new Error('场次或执裁人已变化，请重新核对');
    }
    const path = `/events/${room.eventId}`;
    const result = operation === 'enter'
      ? await request<Snapshot>(server.value, path, auth)
      : await request<Snapshot>(server.value, path + '/referee-room', auth, {
        operation, teamMatchId: room.teamMatchId, claimId: room.claimId,
      });
    if (auth !== token.value || from !== eventId.value) return;
    if (operation === 'enter' && !result.refereeRooms?.some(item => item.teamMatchId === room.teamMatchId && item.eventId === room.eventId)) {
      await refresh(true);
      throw new Error('场次已经变更，请重新选择');
    }
    if (operation === 'release' && from !== room.eventId) await refresh(true);
    else {
      setEvent(room.eventId);
      adopt(result);
    }
    if (operation !== 'enter') toast(`${room.room} 场 ${room.code} ${operation === 'claim' ? '已认领' : '已释放'}`, 'success');
  });
}

/** Leaves the event view for the list. Callers check that the host controller is stopped first. */
export async function leaveEvent() {
  setEvent(''); snapshot.value = null; await refresh();
}

type CreateEventForm = { name: string; countdownSeconds: number; tournament: TournamentConfig };

export function createEvent(form: CreateEventForm) {
  return run(async () => {
    const value = await request<Snapshot>(server.value, '/events', token.value, { ...form, format: 'tournament' });
    adopt(value); setEvent(value.event.id);
  });
}

export function joinEvent(code: string) {
  return run(async () => { const value = await request<Snapshot>(server.value, '/events/join', token.value, { code: code.trim() }); adopt(value); setEvent(value.event.id); });
}

/** Sends one event action with the latest version and round, then adopts the snapshot the server returns. */
export async function act(type: string, payload: Record<string, unknown> = {}) {
  if (!snapshot.value) return;
  const current = snapshot.value;
  adopt(await request<Snapshot>(server.value, `/events/${current.event.id}/actions`, token.value, { type, version: current.version, roundId: current.round?.id, ...payload }));
}

export function action(type: string, payload: Record<string, unknown> = {}) { return run(() => act(type, payload)); }

export function saveServer(input: string) {
  return run(async () => {
    const value = normaliseServer(input);
    const health = await request<{ registrationCodeRequired?: boolean }>(value, '/health');
    if (server.value !== value) { clearSession(); rememberServer(value); }
    registrationCodeRequired.value = !!health.registrationCodeRequired;
    toast('服务器连接正常', 'success');
  });
}

setRecovery({ conflict: () => refresh(), unauthorized: clearSession });
