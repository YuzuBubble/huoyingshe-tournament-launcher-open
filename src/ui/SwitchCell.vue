<script setup lang="ts">
import { ref } from 'vue';
import Icon from './Icon.vue';
import MiSwitch from './MiSwitch.vue';
import type { IconName } from './icons';

// compose-miuix SwitchPreference: the whole row toggles, the switch only shows the state.
const props = withDefaults(defineProps<{ title: string; summary?: string; icon?: IconName; disabled?: boolean }>(), { disabled: false });
const model = defineModel<boolean>({ required: true });
const pressed = ref(false);
function toggle() { if (!props.disabled) model.value = !model.value; }
</script>

<template>
  <button type="button" role="switch" class="cell row pressable" :class="{ disabled }" :aria-checked="model" :disabled="disabled"
    @click="toggle" @pointerdown="pressed = true" @pointerup="pressed = false" @pointerleave="pressed = false" @pointercancel="pressed = false">
    <span v-if="icon" class="start"><Icon :name="icon" /></span>
    <span class="center">
      <span class="title">{{ title }}</span>
      <span v-if="summary || $slots.summary" class="summary"><slot name="summary">{{ summary }}</slot></span>
    </span>
    <MiSwitch :checked="model" :disabled="disabled" :pressed="pressed" />
  </button>
</template>

<style scoped>
.cell { display: flex; align-items: center; gap: 8px; width: 100%; min-height: var(--row-min); padding: var(--row-pad); text-align: left; position: relative; }
.start { display: grid; place-items: center; margin-right: 6px; }
.center { flex: 1; min-width: 0; display: grid; gap: 2px; }
.title { font-size: var(--t-main); font-weight: var(--w-medium); line-height: 1.35; }
.summary { font-size: var(--t-body2); color: var(--summary); line-height: 1.45; }
.disabled .title, .disabled .summary { color: var(--on-button-disabled); }
[data-ui="material"] .cell .title { font-size: var(--t-body1); font-weight: 400; }
</style>
