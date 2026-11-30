import { computed } from 'vue';
import { connected, snapshot } from './event';
import { serverNow } from './clock';

/** A local timer may expire a stale connection, but only a server response can mark it ready. */
export const controllerOnline = computed(() => {
  const state = snapshot.value?.controller;
  return !!(connected.value && state?.online && state.lastSeen != null && serverNow.value - state.lastSeen <= 20_000);
});
export const controllerReady = computed(() => controllerOnline.value && snapshot.value?.controller.ready !== false);
export const controllerWarmup = computed(() => {
  const state = snapshot.value?.controller;
  if (!controllerOnline.value || !state || controllerReady.value) return 0;
  return state.warmupUntil
    ? Math.max(0, Math.ceil((state.warmupUntil - serverNow.value) / 1000))
    : state.warmupRemainingSeconds ?? 0;
});
export const controllerLabel = computed(() => {
  if (!connected.value) return '服务器未连接，房主状态待确认';
  if (!controllerOnline.value) return '未连接，需先启用房主控制';
  if (controllerReady.value) return '已连接 · 已就绪';
  return controllerWarmup.value > 0 ? `已连接 · 等待旧码 ${controllerWarmup.value} 秒` : '已连接 · 等待房主就绪';
});
export const controllerTone = computed(() => controllerReady.value ? 'success' : 'warning');
