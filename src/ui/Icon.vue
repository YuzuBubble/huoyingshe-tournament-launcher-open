<script setup lang="ts">
import { computed } from 'vue';
import { icons, type IconName } from './icons';

const props = withDefaults(defineProps<{ name: IconName; size?: number; stroke?: number }>(), { size: 24, stroke: 1.8 });
const markup = computed(() => icons[props.name]);
</script>

<template>
  <!-- eslint-disable-next-line vue/no-v-html -- static icon markup from icons.ts -->
  <svg class="icon" v-html="markup" :width="size" :height="size" viewBox="0 0 24 24" fill="none" stroke="currentColor" :stroke-width="stroke"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false" />
</template>

<style scoped>
.icon { flex-shrink: 0; display: block; }
</style>
