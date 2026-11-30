<script setup lang="ts">
import { computed } from 'vue';

// compose-miuix Slider: a 28dp capsule, primary fill over sliderBackground, a thumb of 0.72× the half height in
// onPrimary riding inside the fill. A native range input keeps keyboard and screen-reader support.
const props = withDefaults(defineProps<{ min: number; max: number; step?: number; label: string; keyPoints?: number[] }>(), { step: 0.01 });
const model = defineModel<number>({ required: true });
const percent = computed(() => ((model.value - props.min) / (props.max - props.min)) * 100);
</script>

<template>
  <div class="slider" :style="{ '--pct': `${percent}%` }">
    <input v-model.number="model" type="range" :min="min" :max="max" :step="step" :aria-label="label" />
    <span v-for="point in keyPoints" :key="point" class="key" :style="{ left: `calc(14px + (100% - 28px) * ${(point - min) / (max - min)})` }" aria-hidden="true" />
  </div>
</template>

<style scoped>
.slider { position: relative; height: 28px; }
input { appearance: none; -webkit-appearance: none; width: 100%; height: 28px; margin: 0; border-radius: 14px; cursor: pointer;
  background: linear-gradient(to right, var(--primary) 0, var(--primary) calc(14px + (100% - 28px) * var(--pct) / 100%), color-mix(in srgb, var(--on-surface) 7%, transparent) 0); }
input::-webkit-slider-thumb { -webkit-appearance: none; width: 20px; height: 20px; border-radius: 50%; background: var(--on-primary); box-shadow: 0 1px 3px rgba(0, 0, 0, .2); transition: transform .15s; margin-left: 0; }
input:active::-webkit-slider-thumb { transform: scale(1.127); }
input::-moz-range-thumb { width: 20px; height: 20px; border: 0; border-radius: 50%; background: var(--on-primary); }
input::-webkit-slider-runnable-track { height: 28px; display: flex; align-items: center; padding: 0 4px; }
.key { position: absolute; top: 50%; width: 4px; height: 4px; margin: -2px 0 0 -2px; border-radius: 50%; background: color-mix(in srgb, var(--on-surface) 25%, transparent); pointer-events: none; }
</style>
