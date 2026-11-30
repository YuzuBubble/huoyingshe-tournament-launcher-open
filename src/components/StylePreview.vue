<script setup lang="ts">
import { computed } from 'vue';
import type { DockStyle, InterfaceStyle, Palette } from '../stores/appearance';

// A pictogram of the app in a given style and palette, as the PR's theme page previews each choice: the page, a large
// title, cards (Miuix) or divided rows (Material), a switch, and the floating, glass or docked bar.
const props = defineProps<{ uiStyle: InterfaceStyle; palette: Palette; dock: DockStyle; glass?: boolean; large?: boolean }>();
const vars = computed(() => Object.fromEntries(Object.entries(props.palette).map(([role, value]) => ['--p-' + role.replace(/[A-Z]/g, c => '-' + c.toLowerCase()), value])));
</script>

<template>
  <div class="preview" :class="[uiStyle, dock, { glass, large }]" :style="vars" aria-hidden="true">
    <div class="bar"><i class="title" /></div>
    <div class="group">
      <div class="row"><i class="line w60" /><i class="switch on" /></div>
      <div class="row"><i class="line w40" /><i class="switch" /></div>
    </div>
    <i class="caption" />
    <div class="group">
      <div class="row"><i class="line w70" /><i class="chev" /></div>
      <div class="row"><i class="line w50" /><i class="chev" /></div>
    </div>
    <div class="nav"><i class="dot on" /><i class="dot" /><i class="dot" /></div>
  </div>
</template>

<style scoped>
.preview { position: relative; width: 100%; aspect-ratio: 9 / 15; border-radius: 14px; overflow: hidden; background: var(--p-surface); padding: 10px 7px; display: flex; flex-direction: column; gap: 6px; }
.large { border-radius: 22px; padding: 18px 12px; gap: 10px; box-shadow: 0 0 0 1px color-mix(in srgb, var(--p-on-surface) 8%, transparent); }
.bar { height: 22%; display: flex; align-items: flex-end; padding: 0 4px 4px; }
.title { display: block; width: 55%; height: 9px; border-radius: 5px; background: var(--p-on-surface); opacity: .85; }
.large .title { height: 14px; }
.material .title { width: 45%; }
.group { background: var(--p-card); border-radius: 7px; overflow: hidden; }
.large .group { border-radius: 12px; }
.row { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 7px 7px; }
.large .row { padding: 11px 10px; }
.material .row + .row { box-shadow: inset 0 1px 0 var(--p-divider); }
.material .group { border-radius: 4px; }
.line { display: block; height: 5px; border-radius: 3px; background: var(--p-on-surface); opacity: .55; }
.large .line { height: 7px; }
.w40 { width: 40%; } .w50 { width: 50%; } .w60 { width: 60%; } .w70 { width: 70%; }
.switch { display: block; width: 16px; height: 9px; border-radius: 9px; background: var(--p-track-off); position: relative; flex-shrink: 0; }
.switch::after { content: ""; position: absolute; top: 1.5px; left: 1.5px; width: 6px; height: 6px; border-radius: 50%; background: var(--p-thumb-off); }
.switch.on { background: var(--p-primary); }
.switch.on::after { left: auto; right: 1.5px; background: var(--p-on-primary); }
.large .switch { width: 26px; height: 15px; }
.large .switch::after { width: 11px; height: 11px; top: 2px; left: 2px; }
.large .switch.on::after { left: auto; right: 2px; }
.chev { display: block; width: 4px; height: 7px; border-right: 1.5px solid var(--p-actions); border-top: 1.5px solid var(--p-actions); transform: rotate(45deg) scale(.8); flex-shrink: 0; }
.caption { display: block; width: 30%; height: 5px; border-radius: 3px; background: var(--p-section); margin: 2px 6px 0; opacity: .9; }
.nav { margin-top: auto; display: flex; justify-content: space-around; align-items: center; height: 18%; max-height: 34px; }
.floating .nav { margin: auto 6px 4px; border-radius: 999px; background: var(--p-card); box-shadow: 0 3px 10px rgba(0, 0, 0, .1); }
.floating.glass .nav { background: color-mix(in srgb, var(--p-card) 45%, transparent); box-shadow: 0 3px 10px rgba(0, 0, 0, .1), inset 0 0 0 .5px rgba(255, 255, 255, .6); }
.docked .nav { margin: auto -7px -10px; padding-bottom: 4px; background: var(--p-surface); box-shadow: inset 0 .5px 0 var(--p-divider); }
.large.docked .nav { margin: auto -12px -18px; }
.material.docked .nav { background: var(--p-card); box-shadow: none; }
.dot { display: block; width: 9px; height: 9px; border-radius: 3px; background: var(--p-on-surface); opacity: .35; }
.large .dot { width: 14px; height: 14px; border-radius: 5px; }
.dot.on { opacity: 1; }
.miuix.floating .dot.on { background: var(--p-primary); }
.material .dot.on { background: var(--p-on-tint); box-shadow: 0 0 0 4px var(--p-tint); }
</style>
