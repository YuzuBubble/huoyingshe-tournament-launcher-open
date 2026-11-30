<script setup lang="ts">
import Icon from './Icon.vue';
import type { Destination } from './FloatingDock.vue';

// compose-miuix NavigationBar: monochrome destinations under a 0.75dp hairline, 64dp tall, a 26dp icon 8dp from the
// top and a 12sp label, bold and full strength when selected, 40% otherwise (50% / 60% while pressed). With bar blur it
// lies over the page behind 25dp of blur and an 87% surface tint. `rail` stands it on the start edge for wide screens.
defineProps<{ items: Destination[]; selected: number; label: string; rail?: boolean }>();
const emit = defineEmits<{ select: [index: number] }>();
</script>

<template>
  <nav class="navbar" :class="{ rail }" :aria-label="label">
    <button v-for="(item, index) in items" :key="item.key" type="button" class="item" :class="{ on: index === selected }"
      :aria-current="index === selected ? 'page' : undefined" @click="emit('select', index)">
      <span class="indicator"><Icon :name="item.icon" :size="26" :stroke="index === selected ? 2.1 : 1.8" /><span v-if="item.badge" class="badge" /></span>
      <span class="text">{{ item.label }}</span>
    </button>
  </nav>
</template>

<style scoped>
.navbar { position: absolute; left: 0; right: 0; bottom: 0; z-index: 20; display: flex; background: var(--surface); border-top: .75px solid var(--divider);
  padding: 0 var(--safe-right) var(--safe-bottom) var(--safe-left); }
[data-blur="true"] .navbar { background: color-mix(in srgb, var(--surface) 87%, transparent); backdrop-filter: blur(11.25px); -webkit-backdrop-filter: blur(11.25px); }
.item { flex: 1; min-width: 0; height: 64px; display: flex; flex-direction: column; align-items: center; justify-content: flex-start; gap: 0; padding: 8px 2px 8px;
  color: var(--on-surface); opacity: .4; transition: opacity .15s; }
.item.on { opacity: 1; }
.item:active { opacity: .6; }
.item.on:active { opacity: .5; }
.indicator { position: relative; display: grid; place-items: center; }
.text { font-size: 12px; line-height: 1.5; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
.on .text { font-weight: var(--w-bold); }
.badge { position: absolute; top: -1px; right: -4px; width: 8px; height: 8px; border-radius: 50%; background: var(--error); }
.rail { top: 0; right: auto; bottom: 0; width: calc(84px + var(--safe-left)); flex-direction: column; justify-content: center; gap: 8px; border-top: 0;
  border-right: .75px solid var(--divider); padding: var(--safe-top) 0 var(--safe-bottom) var(--safe-left); }
.rail .item { flex: 0 0 auto; height: 68px; width: 84px; justify-content: center; gap: 4px; }
[data-ui="material"] .navbar { background: var(--card); border-top: 0; }
[data-ui="material"] .rail { background: var(--surface); border-right: 0; }
[data-ui="material"] .item { opacity: 1; color: var(--summary); height: 80px; padding: 12px 2px 16px; gap: 4px; }
[data-ui="material"] .rail .item { height: 72px; }
[data-ui="material"] .indicator { width: 64px; height: 32px; border-radius: 16px; transition: background-color .2s; }
[data-ui="material"] .indicator :deep(svg) { width: 24px; height: 24px; }
[data-ui="material"] .item.on { color: var(--on-surface); }
[data-ui="material"] .item.on .indicator { background: var(--tint); color: var(--on-tint); }
[data-ui="material"] .text { font-weight: var(--w-medium); }
</style>
