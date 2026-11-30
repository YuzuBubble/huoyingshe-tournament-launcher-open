<script setup lang="ts">
import { computed, useAttrs } from 'vue';
import Icon from './Icon.vue';
import type { IconName } from './icons';

// compose-miuix BasicComponent / ArrowPreference: ≥56dp, 16dp padding, 17sp medium title over a 14sp summary,
// end slot at most 60% wide, a 10×16dp chevron in onSurfaceVariantActions.
defineOptions({ inheritAttrs: false });
withDefaults(defineProps<{
  title?: string; summary?: string; value?: string; icon?: IconName; arrow?: boolean;
  danger?: boolean; disabled?: boolean; selected?: boolean; multiline?: boolean;
}>(), { arrow: false, danger: false, disabled: false, selected: false, multiline: false });
const attrs = useAttrs();
const clickable = computed(() => typeof attrs.onClick === 'function');
</script>

<template>
  <component :is="clickable ? 'button' : 'div'" v-bind="attrs" :type="clickable ? 'button' : undefined" :disabled="clickable && disabled ? true : undefined"
    class="cell row" :class="{ pressable: clickable, danger, disabled, selected }">
    <span v-if="icon || $slots.start" class="start"><slot name="start"><Icon :name="icon!" :size="24" /></slot></span>
    <span class="center">
      <span v-if="title || $slots.title" class="title" :class="{ wrap: multiline }"><slot name="title">{{ title }}</slot></span>
      <span v-if="summary || $slots.summary" class="summary"><slot name="summary">{{ summary }}</slot></span>
      <slot name="below" />
    </span>
    <span v-if="value || $slots.end || arrow" class="end">
      <span v-if="value" class="value">{{ value }}</span>
      <slot name="end" />
      <svg v-if="arrow" class="chevron" width="10" height="16" viewBox="0 0 10 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 2l5.5 6-5.5 6" /></svg>
    </span>
  </component>
</template>

<style scoped>
.cell { display: flex; align-items: center; gap: 8px; width: 100%; min-height: var(--row-min); padding: var(--row-pad); text-align: left; color: var(--on-surface); background: transparent; position: relative; }
.start { display: grid; place-items: center; margin-right: 6px; color: var(--on-surface); }
.center { flex: 1; min-width: 0; display: grid; gap: 2px; }
.title { font-size: var(--t-main); font-weight: var(--w-medium); line-height: 1.35; overflow-wrap: anywhere; }
.summary { font-size: var(--t-body2); color: var(--summary); line-height: 1.45; overflow-wrap: anywhere; }
.end { display: flex; align-items: center; gap: 8px; max-width: 60%; flex-shrink: 0; color: var(--actions); }
.value { font-size: var(--t-body2); text-align: right; overflow-wrap: anywhere; color: var(--summary); }
.chevron { flex-shrink: 0; }
.danger .title { color: var(--error-text); }
.disabled .title, .disabled .summary { color: var(--on-button-disabled); }
.selected { background: color-mix(in srgb, var(--primary) 12%, transparent); }
[data-ui="material"] .cell { padding: 14px 16px; }
[data-ui="material"] .cell .title { font-size: var(--t-body1); font-weight: 400; }
</style>
