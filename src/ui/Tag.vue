<script setup lang="ts">
// SukiSU-Ultra's status tag: a 6dp chip with heavy small text, here sized up for Chinese.
withDefaults(defineProps<{ tone?: 'default' | 'primary' | 'success' | 'warning' | 'error' | 'solid' }>(), { tone: 'default' });
</script>

<template>
  <span class="tag" :class="tone"><slot /></span>
</template>

<style scoped>
.tag { display: inline-flex; align-items: center; gap: 4px; padding: 3px 7px; border-radius: var(--r-tag); font-size: var(--t-footnote2); font-weight: var(--w-bold); line-height: 1.3;
  background: color-mix(in srgb, var(--on-surface) 7%, transparent); color: var(--secondary-text); white-space: nowrap; }
.primary { background: var(--tint); color: var(--on-tint); }
.success { background: var(--success-container); color: var(--on-success-container); }
.warning { background: var(--warning-container); color: var(--on-warning-container); }
.error { background: color-mix(in srgb, var(--error) 14%, transparent); color: var(--error-text); }
.solid { background: var(--primary-fill); color: var(--on-primary); }
</style>
