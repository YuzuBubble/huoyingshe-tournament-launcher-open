<script setup lang="ts">
// SukiSU-Ultra's SpecSheet row: ≥48dp, 12dp vertical padding, a 14sp medium label and a right-aligned 13sp value in
// onSurfaceVariantSummary, hairlines between rows.
defineProps<{ label: string; value?: string | number; mono?: boolean; tone?: 'default' | 'success' | 'warning' | 'error' | 'primary' }>();
</script>

<template>
  <div class="info">
    <span class="label">{{ label }}</span>
    <span class="value" :class="[tone, { mono }]"><slot>{{ value }}</slot></span>
  </div>
</template>

<style scoped>
.info { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 48px; padding: 12px 16px; position: relative; }
.info + .info::before { content: ""; position: absolute; top: 0; left: 16px; right: 16px; border-top: var(--divider-w) solid var(--divider); }
.label { font-size: var(--t-body2); font-weight: var(--w-medium); color: var(--on-surface); flex-shrink: 0; max-width: 50%; }
.value { font-size: var(--t-footnote1); color: var(--summary); text-align: right; overflow-wrap: anywhere; min-width: 0; }
.mono { font-family: var(--mono); }
.success { color: var(--on-success-container); font-weight: var(--w-medium); }
.warning { color: var(--on-warning-container); font-weight: var(--w-medium); }
.error { color: var(--error-text); font-weight: var(--w-medium); }
.primary { color: var(--primary-text); font-weight: var(--w-medium); }
</style>
