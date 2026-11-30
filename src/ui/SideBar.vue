<script setup lang="ts">
import Icon from './Icon.vue';
import type { Destination } from './FloatingDock.vue';

// The desktop layout's destinations: a sidebar in the Miuix card language, the same items the phone's dock and bar
// carry. Rows are 48 tall with a 14 squircle; the selected one sits on the tint with onTint text, as the floating
// dock's lens does. A window under 1100 wide narrows it to an 84 rail with labels under the icons. Material draws
// M3's navigation drawer pill instead.
defineProps<{ items: Destination[]; selected: number; label: string; heading?: string; caption?: string }>();
const emit = defineEmits<{ select: [index: number] }>();
</script>

<template>
  <nav class="sidebar" :aria-label="label">
    <div class="brand">
      <span class="mark" aria-hidden="true">火</span>
      <div class="brand-text">
        <strong>{{ heading || '火影社赛事' }}</strong>
        <small v-if="caption">{{ caption }}</small>
      </div>
    </div>
    <div class="items">
      <button v-for="(item, index) in items" :key="item.key" type="button" class="item squircle pressable" :class="{ on: index === selected }"
        :aria-current="index === selected ? 'page' : undefined" @click="emit('select', index)">
        <span class="glyph"><Icon :name="item.icon" :size="22" :stroke="index === selected ? 2.1 : 1.8" /><span v-if="item.badge" class="badge" /></span>
        <span class="text">{{ item.label }}</span>
      </button>
    </div>
    <div v-if="$slots.footer" class="footer"><slot name="footer" /></div>
  </nav>
</template>

<style scoped>
.sidebar { position: absolute; top: 0; bottom: 0; left: 0; z-index: 20; width: calc(var(--side-w) + var(--safe-left)); display: flex; flex-direction: column;
  padding: calc(var(--safe-top) + 12px) 12px calc(var(--safe-bottom) + 12px) calc(12px + var(--safe-left)); background: var(--surface);
  border-right: var(--divider-w) solid var(--divider); }
.brand { display: flex; align-items: center; gap: 12px; min-height: var(--appbar-h); padding: 0 6px 12px; }
.mark { display: grid; place-items: center; width: 36px; height: 36px; border-radius: 11px; background: #F5BD63; color: #1B2436; font-weight: 900; font-size: 19px; flex-shrink: 0; }
.brand-text { min-width: 0; display: grid; gap: 1px; }
.brand-text strong { font-size: var(--t-body1); font-weight: var(--w-bold); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.brand-text small { font-size: var(--t-footnote1); color: var(--summary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.items { display: grid; gap: 4px; align-content: start; flex: 1; overflow-y: auto; margin: 0 -4px; padding: 0 4px; }
.item { display: flex; align-items: center; gap: 14px; height: 48px; padding: 0 14px; border-radius: 14px; color: var(--secondary-text); text-align: left; transition: background-color .2s, color .2s; }
.item.on { background: var(--tint); color: var(--on-tint); }
.glyph { position: relative; display: grid; place-items: center; }
.text { font-size: var(--t-body1); font-weight: var(--w-medium); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.on .text { font-weight: var(--w-bold); }
.badge { position: absolute; top: -2px; right: -4px; width: 8px; height: 8px; border-radius: 50%; background: var(--error); }
.footer { display: grid; gap: 4px; padding-top: 12px; }
@media (max-width: 1099px) {
  .sidebar { padding-left: calc(8px + var(--safe-left)); padding-right: 8px; }
  .brand { justify-content: center; padding: 0 0 12px; }
  .brand-text { display: none; }
  .item { flex-direction: column; justify-content: center; gap: 2px; height: 64px; padding: 0 4px; }
  .text { font-size: 12px; max-width: 100%; }
  /* The rail keeps footer buttons' names for assistive technology while showing only their icons. */
  .footer :deep(.label) { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
}
[data-ui="material"] .sidebar { border-right: 0; background: var(--card); }
[data-ui="material"] .item { border-radius: 28px; height: 56px; padding: 0 16px; color: var(--summary); }
[data-ui="material"] .item.on { background: var(--tint); color: var(--on-tint); }
[data-ui="material"] .text { font-size: var(--t-body2); }
</style>
