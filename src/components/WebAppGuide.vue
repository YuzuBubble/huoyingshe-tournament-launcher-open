<script setup lang="ts">
import { computed, ref } from 'vue';
import { store, stored } from '../lib/storage';
import { isNative } from '../native';
import Banner from '../ui/Banner.vue';

// The settings copy stays available after the welcome hint has been dismissed.
const props = withDefaults(defineProps<{ persistent?: boolean }>(), { persistent: false });
const ua = navigator.userAgent;
const appleMobile = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const embedded = /MicroMessenger|\bQQ\//i.test(ua);
const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const safari = /Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua) && !embedded;
const dismissed = ref(stored('hys-web-app-guide-hidden') === '1');
const visible = computed(() => !isNative && appleMobile && (props.persistent || (!standalone && !dismissed.value)));
const title = computed(() => standalone ? '已从主屏幕打开' : embedded ? '请用 Safari 打开' : '添加到 iPhone 主屏幕');
function dismiss() { dismissed.value = true; store('hys-web-app-guide-hidden', '1'); }
</script>

<template>
  <Banner v-if="visible" class="web-app-guide" tone="info" :title="title" :closable="!persistent" @close="dismiss">
    <span class="instructions">
      <span v-if="embedded">当前是微信或 QQ 内置浏览器。请从右上角菜单选择在浏览器打开，或复制本页地址到 Safari。</span>
      <span v-else-if="!standalone && !safari">请用 Safari 打开本页，再添加到主屏幕。</span>
      <span v-if="!standalone">在 Safari 点「分享」→「添加到主屏幕」→「添加」。若看到「作为网页 App 打开」，请保持开启。</span>
      <span>使用原来的赛事账号登录，支持参赛、BP 和裁判操作。比赛需保持联网；房主自动取码仍在安卓端运行。</span>
      <span v-if="persistent">邀请码到达后复制，再手动打开火影忍者手游。请提前登录游戏，返回后等待赛事重新同步。</span>
    </span>
  </Banner>
</template>

<style scoped>
.instructions { display: grid; gap: 8px; }
</style>
