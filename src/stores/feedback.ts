import { ref } from 'vue';
import { ApiError } from '../api';

export type Tone = 'default' | 'success' | 'warning' | 'danger';
export const busy = ref(false);
export const error = ref('');
export const notice = ref<{ id: number; text: string; tone: Tone } | null>(null);

let noticeTimer: ReturnType<typeof setTimeout> | undefined;
let noticeId = 0;
export function toast(text: string, tone: Tone = 'default') {
  notice.value = { id: ++noticeId, text, tone };
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { notice.value = null; }, 4500);
}

// The event store owns conflict and session recovery; it registers them here to avoid an import cycle.
let recovery = { conflict: async () => {}, unauthorized: () => {} };
export function setRecovery(handlers: typeof recovery) { recovery = handlers; }

/**
 * Runs one user operation at a time. HTTP 409 re-syncs the snapshot so the user can re-check before
 * trying again (nothing is replayed); 401 ends the session. Resolves true only when the work succeeded.
 */
export async function run(work: () => Promise<void>): Promise<boolean> {
  if (busy.value) return false;
  busy.value = true; error.value = '';
  try { await work(); return true; }
  catch (e) {
    error.value = e instanceof Error ? e.message : '操作失败，请重试';
    if (e instanceof ApiError && e.status === 409) await recovery.conflict();
    if (e instanceof ApiError && e.status === 401) recovery.unauthorized();
    return false;
  } finally { busy.value = false; }
}
