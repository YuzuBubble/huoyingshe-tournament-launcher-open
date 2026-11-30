<script setup lang="ts">
import { computed } from 'vue';
import { push } from '../../nav/navigator';
import { nativePlatform } from '../../native';
import { cancelCalibration, controllerRunning, deviceId, diagnostic, nativeStatus, openAccessibility, settings, startCalibration, testCapture, toggleController } from '../../stores/device';
import { connected, snapshot } from '../../stores/event';
import { controllerLabel, controllerOnline, controllerTone } from '../../stores/controller';
import { busy } from '../../stores/feedback';
import Banner from '../../ui/Banner.vue';
import Card from '../../ui/Card.vue';
import Cell from '../../ui/Cell.vue';
import InfoRow from '../../ui/InfoRow.vue';
import MiSwitch from '../../ui/MiSwitch.vue';
import SmallTitle from '../../ui/SmallTitle.vue';
import Tag from '../../ui/Tag.vue';

// This phone as the dummy host: accessibility service, on-screen calibration, a one-off capture test, and the
// controller itself. Once on, it waits 65 s for any old code to lapse and then only carries out the referee's
// explicit capture and start commands; readiness and expiry never trigger a capture.
const android = nativePlatform === 'android';
const running = computed(() => controllerRunning());
const warmup = computed(() => nativeStatus.value.controller?.warmupRemainingSeconds ?? 0);
const calibrating = computed(() => !!nativeStatus.value.calibration?.running);
const localState = computed(() => {
  const state = nativeStatus.value.controller;
  if (!state?.running) return 'stopped';
  if (state.connectionState) return state.connectionState;
  // Older native bridges have no connected flag: a local switch alone is never proof of a lease.
  const confirmed = state.connected ?? (controllerOnline.value && snapshot.value?.controller.deviceId === deviceId);
  return confirmed ? (warmup.value > 0 ? 'warming' : 'ready') : state.lastError ? 'disconnected' : 'connecting';
});
const localLabel = computed(() => ({
  stopped: '未启用', connecting: '正在连接服务器', warming: `已连接 · 等待旧码 ${warmup.value} 秒`,
  ready: '已连接 · 已就绪', disconnected: '连接失败，请检查下方原因',
})[localState.value]);
const localTone = computed(() => localState.value === 'ready' ? 'success' : localState.value === 'stopped' ? 'default' : 'warning');
</script>

<template>
  <SmallTitle text="房主控制"><template #end><Tag :tone="localTone">{{ localLabel }}</Tag></template></SmallTitle>
  <template v-if="android">
    <Card>
      <InfoRow label="无障碍服务" :value="nativeStatus.serviceConnected ? '已连接' : '未连接'" :tone="nativeStatus.serviceConnected ? 'success' : 'warning'" />
      <InfoRow label="按钮校准" :value="nativeStatus.configured ? '已设置' : '未完成'" :tone="nativeStatus.configured ? 'success' : 'warning'" />
      <InfoRow label="本机连接" :value="localLabel" :tone="localTone" />
      <InfoRow label="服务器设备" :value="controllerLabel" :tone="controllerTone" />
      <InfoRow label="房主执行状态" :value="nativeStatus.controller?.lastAction || '尚未执行控制动作'" />
    </Card>
    <Banner v-if="nativeStatus.controller?.lastError" tone="error" role="alert">{{ nativeStatus.controller.lastError }}</Banner>
    <Card>
      <button type="button" role="switch" class="host-switch pressable" :aria-checked="running" :disabled="busy || (!connected && !running)" @click="toggleController">
        <span class="text"><strong>本机房主控制</strong><span>{{ running ? '连接状态以上方服务器确认为准，只执行裁判指令' : '开启后立即连接服务器，再等待 65 秒让旧码失效' }}</span></span>
        <MiSwitch :checked="running" :disabled="busy || (!connected && !running)" />
      </button>
      <Cell icon="accessibility" title="打开无障碍设置" summary="在系统设置中启用本 App 的无障碍服务" arrow :disabled="busy" @click="openAccessibility" />
    </Card>
    <SmallTitle text="在游戏画面上记录按钮" />
    <Card>
      <Cell icon="target" title="开始画面标点" :summary="nativeStatus.calibration?.message || '按悬浮提示记录邀请、复制、开始和可选的关闭位置；标点时触点不会点击游戏'" arrow
        :disabled="busy || !settings.gamePackage || !nativeStatus.serviceConnected || running || calibrating" @click="startCalibration" />
      <Cell v-if="calibrating" icon="close" title="取消本次标点" :disabled="busy" @click="cancelCalibration" />
      <Cell icon="bolt" title="测试一次取码" summary="只检查取码操作，结果不会发给选手" arrow
        :disabled="busy || !nativeStatus.configured || !nativeStatus.serviceConnected || running || calibrating" @click="testCapture" />
      <Cell icon="edit" title="高级：手动调整按钮坐标" summary="以横屏实际画面尺寸和按钮中心百分比为准" arrow @click="push('device-coordinates')" />
    </Card>
    <template v-if="diagnostic">
      <SmallTitle text="测试取码结果" />
      <Card pad><p class="helper">游戏刚返回的原文如下。首次生成时间未知，此处只检查取码操作，不会发给选手。</p><div class="raw mono">{{ diagnostic }}</div></Card>
    </template>
  </template>
  <Banner v-else tone="info">电脑房主可运行模拟器 ADB 控制台；安卓手机仍可使用原无障碍控制。两种方式请选择一种启用，裁判负责锁定名单及下达取码、开赛指令。</Banner>
  <Card v-if="!android" pad>
    <p class="helper">在运行模拟器的电脑启动 <span class="mono">npm run host:web</span>，然后打开本地控制台登录、选择赛事并校准按钮。</p>
    <a href="http://127.0.0.1:8878/" target="_blank" rel="noopener">打开本机模拟器控制台（仅电脑）</a>
  </Card>
  <p class="note">完成初始化后让游戏全屏保持房间界面。取码时会短暂显示提示条并自动收起，不会跳回启动器，无需手动挂小窗。不要锁屏或将游戏切到后台；取码、换码和开赛由裁判下达。</p>
</template>

<style scoped>
.host-switch { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 72px; padding: 16px; text-align: left; position: relative; }
.text { flex: 1; min-width: 0; display: grid; gap: 2px; }
.text strong { font-size: var(--t-main); font-weight: var(--w-medium); }
.text span { font-size: var(--t-body2); color: var(--summary); line-height: 1.45; }
.helper { font-size: var(--t-footnote1); color: var(--summary); line-height: 1.6; margin-bottom: 10px; }
.raw { font-size: var(--t-footnote1); line-height: 1.7; padding: 12px; border-radius: 12px; background: var(--field); overflow-wrap: anywhere; user-select: all; }
.note { font-size: var(--t-footnote1); color: var(--summary); line-height: 1.6; padding: 0 28px 12px; }
</style>
