<script setup lang="ts" generic="T extends string | number">
import { computed } from 'vue';

// compose-miuix TabRowWithContour as SukiSU-Ultra's theme mode picker uses it: a 45dp track with 5dp contour padding,
// 8dp inner corners, the selected segment on surfaceContainer sliding over 200ms; 14sp, bold when selected.
const props = defineProps<{ options: { value: T; label: string }[]; label: string }>();
const model = defineModel<T>({ required: true });
const index = computed(() => Math.max(0, props.options.findIndex(option => option.value === model.value)));
function key(event: KeyboardEvent) {
  const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
  if (!step) return;
  event.preventDefault();
  const next = props.options[(index.value + step + props.options.length) % props.options.length]!;
  model.value = next.value;
  (event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role="radio"]')[props.options.indexOf(next)]?.focus();
}
</script>

<template>
  <div class="tabrow squircle" role="radiogroup" :aria-label="label" :style="{ '--count': options.length, '--index': index }" @keydown="key">
    <span class="thumb squircle" aria-hidden="true" />
    <button v-for="option in options" :key="String(option.value)" type="button" role="radio" class="segment" :class="{ on: option.value === model }"
      :aria-checked="option.value === model" :tabindex="option.value === model ? 0 : -1" @click="model = option.value">{{ option.label }}</button>
  </div>
</template>

<style scoped>
.tabrow { position: relative; display: grid; grid-template-columns: repeat(var(--count), 1fr); height: 45px; padding: 5px; gap: 0; border-radius: 13px; background: var(--highest); }
.thumb { position: absolute; top: 5px; bottom: 5px; left: 5px; width: calc((100% - 10px) / var(--count)); border-radius: 8px; background: var(--card);
  transform: translateX(calc(100% * var(--index))); transition: transform .2s linear; box-shadow: 0 1px 2px rgba(0, 0, 0, .06); }
.segment { position: relative; z-index: 1; font-size: var(--t-body2); color: var(--summary); border-radius: 8px; text-align: center; transition: color .2s; }
.segment.on { color: var(--on-surface); font-weight: var(--w-bold); }
[data-ui="material"] .tabrow { height: 40px; padding: 0; border-radius: 20px; background: transparent; box-shadow: inset 0 0 0 1px var(--outline); }
[data-ui="material"] .thumb { top: 0; bottom: 0; left: 0; width: calc(100% / var(--count)); border-radius: 20px; background: var(--tint); box-shadow: none; }
[data-ui="material"] .segment.on { color: var(--on-tint); font-weight: var(--w-medium); }
</style>
