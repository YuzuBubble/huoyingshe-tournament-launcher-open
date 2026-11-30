import { computed, reactive, ref, watch } from 'vue';
import { canWriteDeferredClipboard, GameControl, isNative, nativePlatform, type NativeStatus, writeClipboard, writeFreshClipboard } from '../native';
import { store, stored } from '../lib/storage';
import { connected, eventId, refresh, snapshot } from './event';
import { busy, run, toast } from './feedback';
import { bpReady, currentPlayer, owner, paused, remaining, round } from './round';
import { server, token } from './session';

export type Point = 'invite' | 'copy' | 'start';
export const points: { key: Point; label: string }[] = [{ key: 'invite', label: '邀请' }, { key: 'copy', label: '复制' }, { key: 'start', label: '开始' }];

export const settings = reactive({
  gamePackage: stored('hys-game-package'),
  launchUrl: stored('hys-launch-url'),
  launchUrlVerified: stored('hys-launch-verified') === 'true',
  screenWidth: '', screenHeight: '',
  inviteX: '', inviteY: '', copyX: '', copyY: '', startX: '', startY: '',
});
export const nativeStatus = ref<NativeStatus>({});
export const installedGames = ref<{ packageName: string; label: string; matched: boolean }[]>([]);
export const deviceHelp = ref('');
export const diagnostic = ref('');

export const deviceId = stored('hys-device') || Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
store('hys-device', deviceId);

export const controllerRunning = () => !!nativeStatus.value.controller?.running;

export async function updateNativeStatus(syncEvent = true) {
  if (!isNative) return;
  try {
    const previous = nativeStatus.value.controller;
    const next = await GameControl.getStatus();
    nativeStatus.value = next;
    const stateKey = (value: NativeStatus['controller']) => `${value?.running}:${value?.connected}:${value?.connectionState}:${value?.eventId}`;
    if (syncEvent && snapshot.value && (previous?.eventId === snapshot.value.event.id || next.controller?.eventId === snapshot.value.event.id)
      && stateKey(previous) !== stateKey(next.controller)) await refresh();
  } catch { /* Browser builds use the manual workflow. */ }
}

export async function loadNativeConfig() {
  await updateNativeStatus();
  const c = nativeStatus.value.config;
  if (!c) return;
  settings.gamePackage = c.gamePackage || settings.gamePackage;
  settings.launchUrl = c.launchUrl || settings.launchUrl;
  settings.launchUrlVerified = c.launchUrlVerified ?? settings.launchUrlVerified;
  settings.screenWidth = c.screenWidth ? String(c.screenWidth) : '';
  settings.screenHeight = c.screenHeight ? String(c.screenHeight) : '';
  for (const { key } of points) {
    const point = c.coordinates?.[key];
    if (point) {
      settings[`${key}X`] = String(Math.round(point.x * 10000) / 100);
      settings[`${key}Y`] = String(Math.round(point.y * 10000) / 100);
    }
  }
}

/** Forces a fresh snapshot, then copies the raw invitation and tries to open the configured game. */
export function enterGame() {
  if (!isNative) return copyWebInvitation();
  return run(async () => {
    await refresh(true);
    const invite = round.value?.invite;
    if (!connected.value || paused.value || !invite?.raw || remaining.value < 10 || round.value?.startedAt) throw new Error('当前邀请码不可用于入房，请等待新码');
    await writeClipboard(invite.raw);
    if (isNative) {
      try {
        if (nativePlatform === 'android' && !settings.gamePackage) throw new Error('尚未配置游戏包名');
        if (nativePlatform === 'ios' && (!settings.launchUrl || !settings.launchUrlVerified)) throw new Error('尚未验证游戏唤起入口');
        const result = await GameControl.openGame({ packageName: settings.gamePackage, url: settings.launchUrl });
        toast(result?.opened === false || result?.manualRequired ? '邀请码已复制，请手动打开游戏' : '邀请码已复制，正在打开游戏', 'success');
      } catch { toast('邀请码已复制，请手动打开火影忍者手游', 'success'); }
    } else toast('邀请码已复制，请手动打开火影忍者手游', 'success');
  });
}

// Kept in memory only. A copied invitation is not proof that the game opened or the player joined.
export const webInviteState = ref<'idle' | 'prepared' | 'copied' | 'manual'>('idle');
export const webInviteHint = ref('');
let preparedAt = 0;
let preparedContext = '';
let copiedContext = '';
let webOperation = 0;
const webContext = computed(() => JSON.stringify([server.value, token.value, eventId.value, snapshot.value?.event.id,
  round.value?.id, round.value?.invite?.version, round.value?.invite?.raw, round.value?.invite?.expiresAt]));
const webEligible = computed(() => !!token.value && !!eventId.value && eventId.value === snapshot.value?.event.id
  && snapshot.value?.event.status === 'active' && connected.value && currentPlayer.value && bpReady.value && !paused.value
  && !!round.value?.invite?.raw && remaining.value >= 10 && !round.value?.startedAt && !round.value?.endedAt);
export const webInviteCopied = computed(() => webInviteState.value === 'copied' && webEligible.value && copiedContext === webContext.value);

export function resetWebInvitation() {
  webOperation += 1;
  webInviteState.value = 'idle'; webInviteHint.value = '';
  preparedAt = 0; preparedContext = ''; copiedContext = '';
}

watch([webContext, webEligible], resetWebInvitation, { flush: 'sync' });

/** This function must run directly from the click handler, with no preceding await. */
export function copyWebInvitation() {
  return run(async () => {
    const operation = ++webOperation;
    const context = webContext.value;
    const requireCurrent = () => {
      if (operation !== webOperation || context !== webContext.value || !webEligible.value || document.hidden)
        throw new Error('本局邀请码或连接状态已变化，请等待同步后重新复制');
      return round.value!.invite!.raw!;
    };
    const freshText = async () => { await refresh(true); return requireCurrent(); };
    try {
      if (webInviteState.value === 'prepared' && preparedContext === context && Date.now() - preparedAt < 5000) {
        // Older clipboard implementations need a second explicit click after the server check.
        await writeClipboard(requireCurrent());
      } else if (canWriteDeferredClipboard()) {
        requireCurrent();
        await writeFreshClipboard(freshText);
      } else {
        await freshText();
        preparedContext = context; preparedAt = Date.now();
        const canCopy = typeof navigator.clipboard?.writeText === 'function';
        webInviteState.value = canCopy ? 'prepared' : 'manual';
        webInviteHint.value = canCopy
          ? '已核对当前邀请码，请立即再点一次「确认复制」。'
          : '浏览器不支持自动复制，请长按上方完整邀请码复制，再手动打开游戏。';
        return;
      }
      requireCurrent();
      copiedContext = context; webInviteState.value = 'copied';
      webInviteHint.value = '邀请码已复制，请立即从主屏幕或应用切换器手动打开游戏。';
      toast('邀请码已复制，请立即打开游戏', 'success');
    } catch (error) {
      if (operation === webOperation) {
        copiedContext = ''; webInviteState.value = 'manual';
        webInviteHint.value = '自动复制未完成。可重试，或长按上方完整邀请码复制后手动打开游戏。';
      }
      if (error instanceof DOMException && /NotAllowed|Security/.test(error.name))
        throw new Error('浏览器未允许复制，请重试或长按邀请码手动复制');
      throw error;
    }
  });
}

export function copyText(text: string, label = '已复制') {
  return run(async () => { await writeClipboard(text); toast(label, 'success'); });
}

export function openAccessibility() { return run(async () => { await GameControl.openAccessibilitySettings(); }); }

export function detectGames(includeAll = false) {
  return run(async () => {
    const result = await GameControl.getInstalledGames({ includeAll });
    installedGames.value = result.apps;
    deviceHelp.value = result.apps.length ? '请选择这台手机实际使用的火影忍者手游，然后保存。' : '没有找到匹配的游戏，可展开本机全部应用查找。';
    if (result.apps.length === 1 && !settings.gamePackage) settings.gamePackage = result.apps[0]!.packageName;
  });
}

export function startCalibration() {
  return run(async () => {
    if (!settings.gamePackage.trim()) throw new Error('请先选择游戏并保存');
    await GameControl.startCalibration({ gamePackage: settings.gamePackage.trim(), includeDismiss: true });
    await updateNativeStatus();
  });
}

export function cancelCalibration() { return run(async () => { await GameControl.cancelCalibration(); await loadNativeConfig(); }); }

export function testCapture() {
  return run(async () => {
    diagnostic.value = '';
    const value = await GameControl.captureInvitation();
    diagnostic.value = value.text;
    toast('已从游戏读取邀请码。请检查原文；测试结果不会自动发给选手。');
    await updateNativeStatus();
  });
}

export function testOpenGame() {
  return run(async () => {
    if (!settings.gamePackage.trim()) throw new Error('请先选择本机游戏');
    await GameControl.openGame({ packageName: settings.gamePackage.trim() });
  });
}

export function saveDeviceSettings() {
  return run(async () => {
    store('hys-game-package', settings.gamePackage.trim());
    store('hys-launch-url', settings.launchUrl.trim());
    store('hys-launch-verified', String(settings.launchUrlVerified));
    if (isNative) {
      const coordinates = Object.fromEntries(points.map(({ key }) => [key, { x: Number(settings[`${key}X`]) / 100, y: Number(settings[`${key}Y`]) / 100 }]));
      if (nativePlatform === 'android' && settings.screenWidth) {
        for (const key of ['inviteX', 'inviteY', 'copyX', 'copyY', 'startX', 'startY'] as const) {
          if (!settings[key] || !Number.isFinite(Number(settings[key])) || Number(settings[key]) <= 0 || Number(settings[key]) >= 100) throw new Error('三个按钮的位置都需填写为 0 到 100 之间的百分比');
        }
      }
      await GameControl.configure({
        gamePackage: settings.gamePackage.trim(), launchUrl: settings.launchUrl.trim(), launchUrlVerified: settings.launchUrlVerified,
        ...(owner.value && settings.screenWidth ? { screenWidth: Number(settings.screenWidth), screenHeight: Number(settings.screenHeight), coordinates } : {}),
      });
      await updateNativeStatus();
    }
    toast('本机设置已保存', 'success');
  });
}

export function toggleController() {
  return run(async () => {
    if (controllerRunning()) await GameControl.stopController();
    else {
      if (!snapshot.value) return;
      if (!server.value) throw new Error('请先在连接设置中填写服务器地址');
      await GameControl.startController({ serverUrl: server.value, token: token.value, eventId: snapshot.value.event.id, deviceId });
    }
    await updateNativeStatus(false);
    await refresh();
  });
}

let statusTimer: ReturnType<typeof setInterval> | undefined;
export function startNativeStatus() {
  clearInterval(statusTimer);
  if (isNative) statusTimer = setInterval(() => { if (!document.hidden) void updateNativeStatus(); }, 1500);
}
export function stopNativeStatus() { clearInterval(statusTimer); }
