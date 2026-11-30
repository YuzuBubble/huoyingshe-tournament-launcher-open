<script setup lang="ts">
import { computed } from 'vue';
import { error, notice } from '../stores/feedback';
import Icon from './Icon.vue';

// Errors pin to the top as a SukiSU-style error card until dismissed; notices are HyperOS-style toasts above the bar.
const toastIcon = computed(() => notice.value?.tone === 'success' ? 'ready' : notice.value?.tone === 'warning' || notice.value?.tone === 'danger' ? 'alert' : 'info');
</script>

<template>
  <Teleport to="body">
    <Transition name="drop">
      <div v-if="error" class="error-card squircle" role="alert">
        <Icon name="alert" :size="20" />
        <span class="message">{{ error }}</span>
        <button type="button" class="dismiss" aria-label="关闭错误提示" @click="error = ''"><Icon name="close" :size="18" /></button>
      </div>
    </Transition>
    <Transition name="rise">
      <div v-if="notice" class="toast" :class="notice.tone" role="status">
        <Icon :name="toastIcon" :size="18" />
        <span>{{ notice.text }}</span>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.error-card { position: fixed; z-index: 90; top: calc(var(--safe-top) + 8px); left: 12px; right: 12px; margin: 0 auto; max-width: 560px; display: flex; align-items: flex-start; gap: 10px;
  padding: 14px 12px 14px 16px; border-radius: var(--r-card); background: var(--error-container); color: var(--on-error-container); font-size: var(--t-body2); line-height: 1.55;
  box-shadow: 0 10px 30px rgba(0, 0, 0, .12); }
.error-card .message { flex: 1; min-width: 0; overflow-wrap: anywhere; padding-top: 1px; }
.dismiss { display: grid; place-items: center; width: 28px; height: 28px; margin: -3px 0; border-radius: 50%; color: inherit; flex-shrink: 0; }
.toast { position: fixed; z-index: 95; left: 50%; bottom: calc(var(--safe-bottom) + 104px); transform: translateX(-50%); display: flex; align-items: center; gap: 8px;
  max-width: min(88vw, 480px); width: max-content; padding: 12px 18px; border-radius: 24px; font-size: var(--t-body2); line-height: 1.5;
  background: color-mix(in srgb, var(--dialog) 92%, transparent); color: var(--on-surface); box-shadow: 0 8px 28px rgba(0, 0, 0, .14), 0 0 0 .5px color-mix(in srgb, var(--on-surface) 8%, transparent);
  backdrop-filter: blur(16px) saturate(1.4); -webkit-backdrop-filter: blur(16px) saturate(1.4); }
.toast.success > .icon { color: var(--on-success-container); }
.toast.warning > .icon, .toast.danger > .icon { color: var(--error); }
.drop-enter-active, .drop-leave-active { transition: transform .32s var(--ease-out), opacity .2s; }
.drop-enter-from, .drop-leave-to { transform: translateY(-16px); opacity: 0; }
.rise-enter-active, .rise-leave-active { transition: transform .32s var(--ease-out), opacity .2s; }
.rise-enter-from, .rise-leave-to { transform: translate(-50%, 16px); opacity: 0; }
</style>
