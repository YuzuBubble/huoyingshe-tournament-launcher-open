<script setup lang="ts">
import EmptyState from './EmptyState.vue';
import MiButton from './MiButton.vue';

// Shown in place of a page whose chunk did not arrive. Browsers keep a failed module import failed for the life of
// the document, so the way back is a reload; the stack and session come back from storage.
const reload = () => location.reload();
</script>

<template>
  <main class="page-error">
    <EmptyState icon="info" title="页面没有载入完整" text="网络连接中断了。重新载入后会回到当前账号和赛事。">
      <MiButton variant="primary" icon="refresh" @click="reload">重新载入</MiButton>
    </EmptyState>
  </main>
</template>

<style scoped>
.page-error { position: absolute; inset: 0; display: grid; place-content: center; background: var(--surface); padding: var(--safe-top) 16px var(--safe-bottom); }
</style>
