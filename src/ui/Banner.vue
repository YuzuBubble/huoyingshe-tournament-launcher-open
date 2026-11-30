<script setup lang="ts">
import { computed } from 'vue';
import Icon from './Icon.vue';
import type { IconName } from './icons';

// SukiSU-Ultra's WarningCard: error F8E2E2/F72727, notice FFF0DB/F5A623 (errorContainer / tertiaryContainer under
// Monet), 16dp padding, 14sp text on a 16dp card.
const props = withDefaults(defineProps<{ tone?: 'error' | 'warning' | 'info' | 'success'; icon?: IconName; title?: string; closable?: boolean; role?: string }>(),
  { tone: 'warning', closable: false });
const emit = defineEmits<{ close: [] }>();
const glyph = computed<IconName>(() => props.icon ?? (props.tone === 'error' ? 'alert' : props.tone === 'success' ? 'ready' : props.tone === 'info' ? 'info' : 'alert'));
</script>

<template>
  <div class="banner squircle" :class="tone" :role="role">
    <Icon :name="glyph" :size="20" />
    <div class="text">
      <strong v-if="title">{{ title }}</strong>
      <span><slot /></span>
    </div>
    <slot name="action" />
    <button v-if="closable" type="button" class="close" aria-label="关闭提示" @click="emit('close')"><Icon name="close" :size="18" /></button>
  </div>
</template>

<style scoped>
.banner { display: flex; align-items: flex-start; gap: 10px; padding: 16px; border-radius: var(--r-card); margin: 0 var(--page-margin) var(--card-gap); font-size: var(--t-body2); line-height: 1.55; }
.banner > .icon { margin-top: 1px; }
.text { flex: 1; min-width: 0; display: grid; gap: 2px; overflow-wrap: anywhere; }
.text strong { font-weight: var(--w-bold); }
.error { background: var(--error-container); color: var(--on-error-container); }
.warning { background: var(--warning-container); color: var(--on-warning-container); }
.success { background: var(--success-container); color: var(--on-success-container); }
.info { background: var(--tint); color: var(--on-tint); }
.close { display: grid; place-items: center; width: 28px; height: 28px; margin: -4px -6px -4px 0; border-radius: 50%; color: inherit; opacity: .8; }
</style>
