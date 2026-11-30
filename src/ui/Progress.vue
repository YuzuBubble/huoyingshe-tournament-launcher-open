<script setup lang="ts">
// compose-miuix ProgressIndicator: a 6dp capsule on secondaryContainer with a primary fill; without a value it loops
// three segments every 1250ms. `ring` draws the 30dp circular one with a 4dp stroke from −90°.
withDefaults(defineProps<{ value?: number | null; ring?: boolean; label?: string }>(), { value: null, ring: false });
</script>

<template>
  <svg v-if="ring" class="ring" :class="{ spin: value === null }" width="30" height="30" viewBox="0 0 30 30" role="progressbar" :aria-label="label"
    :aria-valuenow="value === null ? undefined : Math.round(value * 100)" aria-valuemin="0" aria-valuemax="100">
    <circle cx="15" cy="15" r="13" class="track" />
    <circle cx="15" cy="15" r="13" class="fill" :style="{ strokeDashoffset: value === null ? 60 : 81.7 * (1 - value) }" />
  </svg>
  <div v-else class="bar" role="progressbar" :aria-label="label" :aria-valuenow="value === null ? undefined : Math.round(value * 100)" aria-valuemin="0" aria-valuemax="100">
    <span v-if="value !== null" class="fill" :style="{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }" />
    <span v-else class="loop" />
  </div>
</template>

<style scoped>
.bar { position: relative; height: 6px; border-radius: 3px; background: var(--field); overflow: hidden; }
.bar .fill { position: absolute; inset: 0 auto 0 0; border-radius: 3px; background: var(--primary); transition: width .3s var(--ease-out); }
.loop { position: absolute; top: 0; bottom: 0; width: 34%; border-radius: 3px; background: var(--primary); animation: loop 1.25s cubic-bezier(.4, 0, .2, 1) infinite; }
@keyframes loop { from { left: -34%; } to { left: 100%; } }
.ring { transform: rotate(-90deg); }
.ring circle { fill: none; stroke-width: 4; stroke-linecap: round; }
.ring .track { stroke: var(--field); }
.ring .fill { stroke: var(--primary); stroke-dasharray: 81.7; transition: stroke-dashoffset .3s var(--ease-out); }
.spin { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(270deg); } }
</style>
