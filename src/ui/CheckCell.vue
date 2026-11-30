<script setup lang="ts">
// compose-miuix CheckboxPreference: a 26dp round checkbox at the start, the whole row toggles.
// The input stays a native checkbox, so forms, keyboards and screen readers treat it as one.
withDefaults(defineProps<{ title: string; summary?: string; disabled?: boolean; value?: string }>(), { disabled: false });
const model = defineModel<boolean | string[]>({ required: true });
</script>

<template>
  <label class="cell row pressable" :class="{ disabled }">
    <input v-model="model" class="check" type="checkbox" :value="value" :disabled="disabled" />
    <span class="center">
      <span class="title">{{ title }}</span>
      <span v-if="summary || $slots.summary" class="summary"><slot name="summary">{{ summary }}</slot></span>
    </span>
    <slot name="end" />
  </label>
</template>

<style scoped>
.cell { display: flex; align-items: center; gap: 13px; width: 100%; min-height: var(--row-min); padding: var(--row-pad); cursor: pointer; position: relative; }
.center { flex: 1; min-width: 0; display: grid; gap: 2px; }
.title { font-size: var(--t-main); font-weight: var(--w-medium); line-height: 1.4; overflow-wrap: anywhere; }
.summary { font-size: var(--t-body2); color: var(--summary); line-height: 1.45; overflow-wrap: anywhere; }
.disabled { cursor: default; }
.disabled .title, .disabled .summary { color: var(--on-button-disabled); }
[data-ui="material"] .cell .title { font-size: var(--t-body1); font-weight: 400; }
</style>
