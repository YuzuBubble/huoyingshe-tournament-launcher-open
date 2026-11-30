<script setup lang="ts">
import { points, saveDeviceSettings, settings } from '../stores/device';
import { busy } from '../stores/feedback';
import Banner from '../ui/Banner.vue';
import Card from '../ui/Card.vue';
import MiButton from '../ui/MiButton.vue';
import Scaffold from '../ui/Scaffold.vue';
import SmallTitle from '../ui/SmallTitle.vue';
import TextField from '../ui/TextField.vue';

// Manual override of the on-screen calibration: the landscape game size in pixels and each button's centre as a
// percentage. The native side re-checks package, size, round and command expiry before every tap.
</script>

<template>
  <Scaffold title="按钮坐标" backable :bottom-inset="false">
    <Banner tone="info">通常使用「开始画面标点」。手动修改时，以横屏实际画面尺寸和按钮中心百分比为准；三个按钮都需填写 0 到 100 之间的数。</Banner>
    <form @submit.prevent="saveDeviceSettings">
      <SmallTitle text="画面尺寸" />
      <Card pad class="two">
        <TextField v-model="settings.screenWidth" label="画面宽（像素）" type="number" min="1" inputmode="numeric" />
        <TextField v-model="settings.screenHeight" label="画面高（像素）" type="number" min="1" inputmode="numeric" />
      </Card>
      <template v-for="point in points" :key="point.key">
        <SmallTitle :text="`${point.label}按钮`" />
        <Card pad class="two">
          <TextField v-model="settings[`${point.key}X`]" :label="`${point.label} · 距左侧 %`" type="number" min="0.01" max="99.99" step="0.01" inputmode="decimal" />
          <TextField v-model="settings[`${point.key}Y`]" :label="`${point.label} · 距顶部 %`" type="number" min="0.01" max="99.99" step="0.01" inputmode="decimal" />
        </Card>
      </template>
      <div class="actions"><MiButton type="submit" variant="primary" wide :disabled="busy">保存本机设置</MiButton></div>
    </form>
  </Scaffold>
</template>

<style scoped>
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.actions { margin: 0 var(--page-margin) var(--card-gap); }
</style>
