<script setup lang="ts">
import { connected, snapshot } from '../../stores/event';
import { paused } from '../../stores/round';
import Banner from '../../ui/Banner.vue';
</script>

<template>
  <Banner v-if="paused" tone="warning" icon="pause" title="赛事已暂停">{{ snapshot?.event.pauseReason || '停止发码、准备与开赛；裁判仍可录分、清场和登记判罚。' }}</Banner>
  <Banner v-if="!connected" tone="error" icon="offline" aria-live="polite">暂时无法连接服务器。当前操作已停用，恢复连接后会同步最新状态。</Banner>
</template>
