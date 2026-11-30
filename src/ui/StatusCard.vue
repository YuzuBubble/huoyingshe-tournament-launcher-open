<script setup lang="ts">
import Icon from './Icon.vue';
import type { IconName } from './icons';

// SukiSU-Ultra's home status card: ≥188dp, 22dp padding, tags across the top, a 36sp bold headline over a 14sp
// summary, and a 150dp glyph bleeding off the bottom end, offset (27, 31)dp. `art` swaps the glyph for a portrait.
withDefaults(defineProps<{ tone?: 'success' | 'warning' | 'error' | 'neutral' | 'tint'; headline: string; summary?: string; icon?: IconName; art?: string; compact?: boolean }>(),
  { tone: 'neutral', compact: false });
</script>

<template>
  <section class="status squircle" :class="[tone, { compact, hasArt: !!art }]">
    <img v-if="art" class="art" :src="art" alt="" aria-hidden="true" decoding="async" />
    <Icon v-else-if="icon" class="glyph" :name="icon" :size="150" :stroke="1.4" />
    <div v-if="$slots.tags" class="tags"><slot name="tags" /></div>
    <div class="foot">
      <h2 class="headline">{{ headline }}</h2>
      <p v-if="summary || $slots.summary" class="summary"><slot name="summary">{{ summary }}</slot></p>
      <div v-if="$slots.default" class="extra"><slot /></div>
    </div>
  </section>
</template>

<style scoped>
.status { position: relative; overflow: hidden; display: flex; flex-direction: column; justify-content: space-between; gap: 16px; min-height: 188px; padding: 22px;
  border-radius: var(--r-card); margin: 0 var(--page-margin) var(--card-gap); background: var(--card); color: var(--on-surface); }
.compact { min-height: 0; }
.glyph { position: absolute; right: -27px; bottom: -31px; color: var(--summary); opacity: .35; pointer-events: none; }
.art { position: absolute; right: -18px; bottom: 0; height: 118%; max-height: 260px; width: auto; max-width: 55%; object-fit: contain; object-position: bottom right; pointer-events: none;
  -webkit-mask: linear-gradient(to left, #000 60%, transparent); mask: linear-gradient(to left, #000 60%, transparent); }
[data-art="false"] .art { display: none; }
.tags { position: relative; display: flex; flex-wrap: wrap; gap: 6px; }
.foot { position: relative; display: grid; gap: 6px; max-width: 100%; }
.hasArt .foot { max-width: 68%; }
[data-art="false"] .hasArt .foot { max-width: 100%; }
.headline { font-size: 36px; font-weight: var(--w-bold); line-height: 1.15; overflow-wrap: anywhere; }
.compact .headline { font-size: 28px; }
.summary { font-size: var(--t-body2); color: var(--summary); line-height: 1.5; overflow-wrap: anywhere; }
.extra { display: grid; gap: 10px; margin-top: 8px; }
.success { background: var(--success-container); }
.success .glyph { color: var(--on-success-container); opacity: 1; }
.warning { background: var(--warning-container); }
.warning .glyph { color: var(--on-warning-container); opacity: .9; }
.error { background: var(--error-container); }
.error .glyph { color: var(--on-error-container); opacity: .9; }
.tint { background: var(--tint); }
.tint .glyph { color: var(--on-tint); opacity: .6; }
</style>
