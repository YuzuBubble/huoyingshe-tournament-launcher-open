<script setup lang="ts">
import { computed } from 'vue';
import { isNative, nativePlatform } from '../../native';
import { controllerRunning, detectGames, deviceHelp, installedGames, saveDeviceSettings, settings, testOpenGame } from '../../stores/device';
import { busy } from '../../stores/feedback';
import Banner from '../../ui/Banner.vue';
import Card from '../../ui/Card.vue';
import Cell from '../../ui/Cell.vue';
import CheckCell from '../../ui/CheckCell.vue';
import Dropdown from '../../ui/Dropdown.vue';
import MiButton from '../../ui/MiButton.vue';
import SmallTitle from '../../ui/SmallTitle.vue';
import TextField from '../../ui/TextField.vue';

// The phone's own game entry: which installed package (Android) or verified launch URL (iOS) "进入游戏" opens.
const android = nativePlatform === 'android';
const ios = nativePlatform === 'ios';
const options = computed(() => installedGames.value.map(app => ({ value: app.packageName, label: app.label, summary: app.packageName })));
</script>

<template>
  <SmallTitle text="本机游戏" />
  <Banner v-if="!isNative" tone="info">浏览器可以管理赛事、复制邀请码；自动打开游戏与房主控制需要安卓 App。</Banner>
  <Card v-if="android">
    <Cell icon="game" title="查找已安装的火影忍者手游" :summary="deviceHelp || '从本机应用中识别游戏'" arrow :disabled="busy" @click="detectGames(false)" />
    <Cell icon="list" title="从本机全部应用中选择" arrow :disabled="busy" @click="detectGames(true)" />
    <Dropdown v-if="options.length" v-model="settings.gamePackage" title="本机游戏" :options="options" placeholder="请选择游戏" />
  </Card>
  <form v-if="isNative" @submit.prevent="saveDeviceSettings">
    <Card pad class="fields">
      <TextField v-if="!ios" v-model="settings.gamePackage" label="游戏包名" autocomplete="off" mono help="从已安装应用中选择，或手动填写已确认的包名" />
      <template v-if="ios">
        <TextField v-model="settings.launchUrl" label="已验证的游戏唤起地址" autocomplete="off" mono help="没有可用地址时保持为空，进入游戏时会提示手动打开" />
        <CheckCell v-model="settings.launchUrlVerified" title="我已在本机验证此地址能够打开游戏" />
      </template>
    </Card>
    <div class="actions">
      <MiButton type="submit" variant="primary" :disabled="busy">保存本机设置</MiButton>
      <MiButton v-if="android" :disabled="busy || !settings.gamePackage || controllerRunning()" icon="open" @click="testOpenGame">试一下：打开游戏</MiButton>
    </div>
  </form>
</template>

<style scoped>
.fields { display: grid; gap: 12px; }
.actions { display: flex; flex-wrap: wrap; gap: 12px; margin: 0 var(--page-margin) var(--card-gap); }
.actions > * { flex: 1 1 160px; }
</style>
