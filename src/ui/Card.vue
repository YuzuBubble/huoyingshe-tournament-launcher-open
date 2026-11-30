<script setup lang="ts">
// compose-miuix Card: a 16dp squircle on surfaceContainer, no inside margin, 12dp page margin and gap.
withDefaults(defineProps<{ tone?: 'default' | 'tint' | 'error' | 'warning' | 'success'; pad?: boolean; tag?: string }>(), { tone: 'default', pad: false, tag: 'section' });
</script>

<template>
  <component :is="tag" class="card squircle" :class="[`tone-${tone}`, { pad }]"><slot /></component>
</template>

<style scoped>
.card { position: relative; background: var(--card); color: var(--on-surface); border-radius: var(--r-card); margin: 0 var(--page-margin) var(--card-gap); overflow: hidden; }
.pad { padding: 16px; }
.tone-tint { background: var(--tint); color: var(--on-tint); }
.tone-error { background: var(--error-container); color: var(--on-error-container); }
.tone-warning { background: var(--warning-container); color: var(--on-warning-container); }
.tone-success { background: var(--success-container); }
</style>
