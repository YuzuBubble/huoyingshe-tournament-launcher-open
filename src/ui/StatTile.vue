<script setup lang="ts">
// SukiSU-Ultra's stats row tile: 88dp tall, 14dp padding, a 26sp bold count over a 14sp summary label.
defineProps<{ value: string | number; label: string; tone?: 'default' | 'primary' | 'error' | 'success' }>();
</script>

<template>
  <div class="tile squircle" :class="tone">
    <strong class="value tabular">{{ value }}</strong>
    <span class="label">{{ label }}</span>
  </div>
</template>

<style scoped>
.tile { display: flex; flex-direction: column; justify-content: space-between; min-height: 88px; padding: 14px; border-radius: var(--r-card); background: var(--card); min-width: 0; }
.value { font-size: 26px; font-weight: var(--w-bold); line-height: 1.15; overflow-wrap: anywhere; }
.label { font-size: var(--t-body2); color: var(--summary); overflow-wrap: anywhere; }
.primary .value { color: var(--primary-text); }
.error .value { color: var(--error-text); }
.success .value { color: var(--on-success-container); }
</style>
