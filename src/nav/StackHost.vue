<script setup lang="ts">
import { capture } from '../lib/pointer';
import { computed, onBeforeUnmount, onMounted, type Component } from 'vue';
import { appearance, desktop, isAndroid } from '../stores/appearance';
import { back, gestureCancel, gestureCommit, gestureProgress, gestureStart, motion, overlays, stack, type PageName } from './navigator';

// miuix-nav's MiuixDefault transition: the entering page slides in full width from the trailing edge; the covered
// page parallaxes a quarter width toward the leading edge with a 10% alpha falloff under a scrim of up to 50%.
// The same mapping follows the finger, so a back gesture and a settle look alike.
// On the desktop layout the pages in `drawers` open as a drawer from the trailing edge instead: the page beneath stays
// in place under a 32% scrim that closes the drawer when clicked, as does Esc.
const props = defineProps<{ pages: Record<PageName, Component>; drawers: ReadonlySet<PageName> }>();

const top = computed(() => stack.length - 1);
const drawer = (index: number) => index > 0 && desktop.value && props.drawers.has(stack[index]!.name);
/** The full page shown under any drawers on top of it. */
const base = computed(() => { let index = top.value; while (index > 0 && drawer(index)) index -= 1; return index; });
const moving = computed(() => motion.mode !== 'idle');

function layerStyle(index: number) {
  if (index === top.value) {
    if (!moving.value || motion.offset <= 0) return {};
    if (drawer(index)) return { transform: `translate3d(${motion.offset * 100}%, 0, 0)` };
    const direction = motion.mode === 'drag' && motion.edge === 1 ? -1 : 1;
    return { transform: `translate3d(${Math.round(direction * motion.offset * innerWidth)}px, 0, 0)`, borderRadius: '20px', boxShadow: '0 0 32px rgba(0,0,0,.18)' };
  }
  if (index === top.value - 1 && moving.value && !drawer(top.value)) {
    const cover = 1 - motion.offset;
    return { transform: `translate3d(${-cover * 25}%, 0, 0)`, opacity: String(1 - 0.1 * cover) };
  }
  return {};
}
const visible = (index: number) => index === top.value || index === base.value || (index === top.value - 1 && moving.value);
const scrim = computed(() => {
  if (drawer(top.value)) return 0.32 * (1 - (moving.value ? motion.offset : 0));
  return moving.value ? 0.5 * (1 - motion.offset) : 0;
});

function keydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && !event.defaultPrevented && !overlays.length && drawer(top.value)) { event.preventDefault(); back(); }
}
onMounted(() => addEventListener('keydown', keydown));
onBeforeUnmount(() => removeEventListener('keydown', keydown));

// The FlClash drag-back route: a touch anywhere on a page above the root may drag it toward the reading end to pop.
// Horizontal scrollers, sliders and text fields keep their own drags. Android's system back edge is left alone.
let drag: { id: number; x: number; y: number; started: boolean; width: number; samples: { x: number; t: number }[] } | null = null;
function down(event: PointerEvent) {
  if (event.pointerType !== 'touch' || !appearance.swipeBack || stack.length <= 1 || overlays.length || motion.mode !== 'idle') return;
  const target = event.target as HTMLElement;
  if (target.closest('input, textarea, select, [data-no-swipe-back], .dock, .sheet, .dialog')) return;
  if (isAndroid && (event.clientX < 24 || event.clientX > innerWidth - 24)) return;
  const width = drawer(top.value) ? (document.querySelector<HTMLElement>('.layer.drawer.current')?.offsetWidth || innerWidth) : innerWidth;
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY, started: false, width, samples: [{ x: event.clientX, t: event.timeStamp }] };
}
function move(event: PointerEvent) {
  if (!drag || event.pointerId !== drag.id) return;
  const dx = event.clientX - drag.x; const dy = event.clientY - drag.y;
  if (!drag.started) {
    if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { drag = null; return; }
    if (dx < 12 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    if (!gestureStart(0)) { drag = null; return; }
    drag.started = true; drag.x = event.clientX;
    capture(event.currentTarget as HTMLElement, event.pointerId);
  }
  drag.samples.push({ x: event.clientX, t: event.timeStamp }); if (drag.samples.length > 6) drag.samples.shift();
  gestureProgress(Math.max(0, event.clientX - drag.x) / drag.width);
}
function up(event: PointerEvent, cancelled = false) {
  if (!drag || event.pointerId !== drag.id) return;
  const current = drag; drag = null;
  if (!current.started) return;
  const first = current.samples[0]!; const last = current.samples[current.samples.length - 1]!;
  const velocity = (last.x - first.x) / Math.max(1, last.t - first.t) * 1000 / current.width; // widths per second
  const progress = motion.offset;
  const pop = !cancelled && (Math.abs(velocity) >= 1 ? velocity > 0 : progress >= 0.5);
  if (pop) gestureCommit(velocity); else gestureCancel(velocity);
}
</script>

<template>
  <div class="stack" @pointerdown="down" @pointermove="move" @pointerup="up($event)" @pointercancel="up($event, true)">
    <template v-for="(entry, index) in stack" :key="entry.id">
      <div v-if="index === top && index > 0 && scrim > 0" class="scrim" :class="{ closer: drawer(index) }" :style="{ opacity: scrim }" aria-hidden="true"
        @click="drawer(index) && back()" />
      <div class="layer" :class="{ hidden: !visible(index), moving: index === top && moving, drawer: drawer(index), current: index === top }" :style="layerStyle(index)"
        :inert="index !== top || undefined" :aria-hidden="index !== top || undefined">
        <component :is="props.pages[entry.name]" :entry="entry" />
      </div>
    </template>
  </div>
</template>

<style scoped>
.stack { position: absolute; inset: 0; overflow: hidden; background: var(--surface); touch-action: pan-y; }
.layer { position: absolute; inset: 0; background: var(--surface); overflow: hidden; contain: layout paint; }
.layer.hidden { visibility: hidden; }
.layer.moving { will-change: transform; }
.layer.drawer { left: auto; width: var(--drawer-w); border-radius: var(--r-sheet) 0 0 var(--r-sheet); box-shadow: -8px 0 40px rgba(0, 0, 0, .16); }
.scrim { position: absolute; inset: 0; background: #000; pointer-events: none; }
.scrim.closer { pointer-events: auto; cursor: default; }
</style>
