<script setup lang="ts">
import { capture } from '../lib/pointer';
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import { Spring, springOf } from '../lib/spring';
import { appearance, dark, glassActive } from '../stores/appearance';
import Icon from './Icon.vue';
import type { IconName } from './icons';
import { lensMaps, rimImage } from './glass/lens-map';

// The FlClash PR's FloatingNavigationBar, with Kyant0/AndroidLiquidGlass's LiquidBottomTabs as its glass material.
// Geometry: a 62dp capsule with 4dp padding, 21dp from the screen edges, ≤72dp per destination below five.
// The lens rests on the selected destination; a press lifts it (glass: to 78/56 of its size) and magnifies what is
// under it, a drag carries it across destinations with a jelly stretch, and release settles it with a bounce.
export interface Destination { key: string; label: string; icon: IconName; badge?: boolean }
const props = defineProps<{ items: Destination[]; selected: number; label: string }>();
const emit = defineEmits<{ select: [index: number] }>();

const BAR = 62; const PAD = 4; const MAX_EXTENT = 72; const FULL = 5;
const PRESS_GROWTH = 1 / 8; const MAX_PRESS_GROWTH = 16; const LENS_GROWTH = 14;
const MAGNIFY = 0.12; const GLASS_MAGNIFY = 0.2; const GLASS_PRESSED = 78 / 56;
const HOVER_MAGNET = 0.2; const HOVER_PARALLAX = 0.5; const HOVER_ALPHA = 0.08; const HOVER_SWELL = 0.4;
const JELLY_SPEED = 8; const JELLY_STRETCH = 0.25; const OVERDRAG = 0.35; const PULL_LIMIT = 7 / 32; const PULL_STRETCH = 0.5;
const FLING_PROJECTION = 0.1; const TOUCH_SLOP = 8;
const track = springOf(120); const liftSpring = springOf(280, 0.2); const settleSpring = springOf(500, 0.32);
const hoverSpring = springOf(260, 0.18); const fadeSpring = springOf(200);

const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
const dock = ref<HTMLElement | null>(null);
const width = ref(0);
const count = computed(() => Math.max(1, props.items.length));
const last = computed(() => Math.max(0, props.items.length - 1));
const selectedIndex = computed(() => Math.min(Math.max(0, props.selected), last.value));

const lens = ref(selectedIndex.value); const lensVelocity = ref(0);
const lift = ref(0); const hover = ref(0); const hoverShow = ref(0); const swell = ref(0); const pull = ref(0);
const lensSpring = new Spring(lens.value, value => { lens.value = value; lensVelocity.value = lensSpring.velocity; }, settleSpring);
const liftS = new Spring(0, value => { lift.value = value; }, liftSpring);
const hoverS = new Spring(0, value => { hover.value = value; }, hoverSpring);
const hoverShowS = new Spring(0, value => { hoverShow.value = value; }, fadeSpring);
const swellS = new Spring(0, value => { swell.value = value; }, liftSpring);
const pullS = new Spring(0, value => { pull.value = value; }, track);
onBeforeUnmount(() => [lensSpring, liftS, hoverS, hoverShowS, swellS, pullS].forEach(spring => spring.stop()));

const glass = computed(() => glassActive.value);
const material = computed(() => appearance.style === 'material');
const innerWidth = computed(() => Math.max(0, width.value - PAD * 2));
const extent = computed(() => innerWidth.value / count.value);
const innerHeight = BAR - PAD * 2;
const maxWidth = computed(() => props.items.length >= FULL ? 440 : props.items.length * MAX_EXTENT + PAD * 2);

// The displacement maps are canvases drawn per size, so while a window is being resized they wait for it to rest.
const mapWidth = ref(0);
let mapTimer: ReturnType<typeof setTimeout> | undefined;
let observer: ResizeObserver | undefined;
onMounted(() => {
  observer = new ResizeObserver(() => {
    width.value = dock.value?.offsetWidth ?? 0;
    clearTimeout(mapTimer);
    if (!mapWidth.value) mapWidth.value = width.value;
    else mapTimer = setTimeout(() => { mapWidth.value = width.value; }, 150);
  });
  if (dock.value) observer.observe(dock.value);
});
onBeforeUnmount(() => { observer?.disconnect(); clearTimeout(mapTimer); });

// ---- geometry, as _lensRect ----
function lensRect(position: number, velocity: number, itemExtent: number, height: number, lifted: number) {
  const stretch = Math.min(1, Math.abs(velocity) / JELLY_SPEED) * JELLY_STRETCH;
  const growth = glass.value ? [itemExtent * (GLASS_PRESSED - 1) * lifted, height * (GLASS_PRESSED - 1) * lifted] : [LENS_GROWTH * 2 * lifted, LENS_GROWTH * 2 * lifted];
  const w = (itemExtent + growth[0]!) * (1 + stretch);
  const h = (height + growth[1]!) * (1 - stretch / 2);
  return { x: (position + 0.5) * itemExtent - w / 2, y: (height - h) / 2, w, h };
}
const rubberBand = (overshoot: number, limit: number) => limit * (1 - 1 / (Math.abs(overshoot) * 0.55 / limit + 1)) * Math.sign(overshoot);

// ---- pointer handling, as _FloatingNavigationBarState ----
let pointer: number | null = null;
let pressedIndex: number | null = null;
let pressX = 0; let dragging = false;
let samples: { x: number; t: number }[] = [];
let cursor: number | null = null;
const hoverAt = ref<number | null>(null);

function local(event: PointerEvent) { const rect = dock.value!.getBoundingClientRect(); return (event.clientX - rect.left) / (rect.width / Math.max(1, width.value)); }
function positionAt(x: number) {
  const position = (x - PAD) / Math.max(1, extent.value) - 0.5;
  if (position < 0) return rubberBand(position, OVERDRAG);
  if (position > last.value) return last.value + rubberBand(position - last.value, OVERDRAG);
  return position;
}
const indexAt = (position: number) => Math.min(last.value, Math.max(0, Math.round(position)));
const leanAt = (position: number) => { const index = indexAt(position); return index + (position - index) * HOVER_MAGNET; };
const lensRest = () => {
  const at = hoverAt.value;
  return at === null || indexAt(at) !== selectedIndex.value ? selectedIndex.value : leanAt(at);
};

watch(selectedIndex, () => { if (pressedIndex === null && lensSpring.target !== lensRest()) lensSpring.to(lensRest(), undefined, settleSpring); });
watch(glass, () => { lensSpring.snap(selectedIndex.value); });

function down(event: PointerEvent) {
  if (pointer !== null || event.button !== 0 || !props.items.length) return;
  pointer = event.pointerId;
  capture(dock.value, event.pointerId);
  const x = local(event);
  samples = [{ x, t: event.timeStamp }];
  hoverShowS.to(0, undefined, fadeSpring); hoverAt.value = null;
  swellS.to(1, undefined, liftSpring);
  const index = indexAt(positionAt(x));
  pressedIndex = index; pressX = x; dragging = false;
  liftS.to(1, undefined, liftSpring);
  lensSpring.to(index, undefined, settleSpring);
}
function move(event: PointerEvent) {
  const x = local(event);
  if (event.pointerId !== pointer) {
    if (event.pointerType === 'mouse' && pointer === null) { cursor = x; showHover(); settleSwell(); }
    return;
  }
  samples.push({ x, t: event.timeStamp }); if (samples.length > 6) samples.shift();
  if (pressedIndex === null) return;
  if (!dragging) { if (Math.abs(x - pressX) < TOUCH_SLOP) return; dragging = true; }
  const overshoot = x - Math.min(width.value, Math.max(0, x));
  pullS.to(rubberBand(overshoot, Math.min(width.value, BAR) * PULL_LIMIT), undefined, track);
  const position = positionAt(x);
  lensSpring.to(position, undefined, track);
  const index = indexAt(position);
  if (index !== pressedIndex) pressedIndex = index;
}
function end(event: PointerEvent, commit: boolean) {
  if (event.pointerId !== pointer) return;
  pointer = null;
  if (commit && dragging && pressedIndex !== null && samples.length > 1) {
    const first = samples[0]!; const latest = samples[samples.length - 1]!;
    const velocity = (latest.x - first.x) / Math.max(1, latest.t - first.t) * 1000;
    const lead = velocity / Math.max(1, extent.value) * FLING_PROJECTION;
    pressedIndex = Math.min(last.value, Math.max(0, Math.min(pressedIndex + 1, Math.max(pressedIndex - 1, Math.round(lensSpring.target + lead)))));
  }
  const index = pressedIndex; pressedIndex = null; dragging = false;
  liftS.to(0, undefined, settleSpring);
  pullS.to(0, undefined, settleSpring);
  if (index !== null) {
    if (!commit) lensSpring.to(selectedIndex.value, undefined, settleSpring);
    else { lensSpring.to(index, undefined, settleSpring); if (index !== props.selected) emit('select', index); }
  }
  settleSwell();
}
function leave() { cursor = null; hoverShowS.to(0, undefined, fadeSpring); hoverAt.value = null; leanLens(); settleSwell(); }
function showHover() {
  if (cursor === null || pointer !== null) return;
  const position = positionAt(cursor);
  const target = leanAt(position);
  hoverAt.value = position;
  if (hoverShowS.target === 0 && hoverShow.value === 0) hoverS.snap(target); else hoverS.to(target, undefined, hoverSpring);
  hoverShowS.to(1, undefined, fadeSpring);
  leanLens();
}
function leanLens() {
  if (pressedIndex !== null || indexAt(lensSpring.target) !== selectedIndex.value) return;
  const rest = lensRest();
  if (lensSpring.target !== rest) lensSpring.to(rest, undefined, hoverSpring);
}
function settleSwell() { const target = cursor === null ? 0 : HOVER_SWELL; if (pointer === null && swellS.target !== target) swellS.to(target, undefined, settleSpring); }
// Keyboard and assistive technology activate through click, which a pointer press has already handled.
function activate(event: MouseEvent, index: number) { if (event.detail === 0 && index !== props.selected) emit('select', index); }

// ---- styles ----
const dockStyle = computed(() => {
  const longest = Math.max(width.value, BAR);
  const grow = 1 + swell.value * Math.min(PRESS_GROWTH * 2, MAX_PRESS_GROWTH / longest);
  const sx = grow * (1 + Math.abs(pull.value) / Math.max(1, width.value) * PULL_STRETCH);
  return { maxWidth: `${maxWidth.value}px`, transform: `translateX(${pull.value}px) scale(${sx}, ${grow})` };
});
const restLensStyle = computed(() => {
  const rect = lensRect(lens.value, lensVelocity.value, extent.value, innerHeight, lift.value);
  const l = Math.min(1, Math.max(0, lift.value));
  let color: string;
  if (glass.value) color = `color-mix(in srgb, ${dark.value ? '#ffffff' : '#000000'} ${10 * (1 - l)}%, transparent)`;
  else if (material.value) color = `color-mix(in srgb, var(--on-tint) ${8 * l}%, var(--tint))`;
  else color = 'color-mix(in srgb, var(--primary) 15%, transparent)';
  return { left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.w}px`, height: `${rect.h}px`, background: color };
});
function itemLayers(index: number) {
  const emphasis = Math.min(1, Math.max(0, 1 - Math.abs(lens.value - index)));
  const scale = 1 + (glass.value ? GLASS_MAGNIFY : MAGNIFY) * emphasis * lift.value;
  const offset = hoverAt.value === null ? 0 : hoverAt.value - index;
  const parallax = Math.abs(offset) > 0.5 ? 0 : offset * HOVER_MAGNET * HOVER_PARALLAX * extent.value * hoverShow.value;
  const motion = { transform: `translateX(${parallax}px) scale(${scale})` };
  const rect = lensRect(lens.value - index, lensVelocity.value, extent.value, innerHeight, lift.value);
  const overlaps = rect.x < extent.value && rect.x + rect.w > 0;
  const clip = `inset(${rect.y}px ${extent.value - rect.x - rect.w}px ${innerHeight - rect.y - rect.h}px ${rect.x}px round ${rect.h / 2}px)`;
  return { motion, tint: overlaps ? { clipPath: clip } : { display: 'none' } };
}
const hoverStyle = computed(() => ({ left: `${hover.value * extent.value}px`, width: `${extent.value}px`, opacity: String(HOVER_ALPHA * Math.min(1, Math.max(0, hoverShow.value))) }));
const glowStyle = computed(() => {
  const p = Math.min(1, Math.max(0, lift.value));
  const x = (lens.value + 0.5) * extent.value + PAD;
  const stops = [0, 0.5, 0.625, 0.75, 0.875, 1].map(stop => {
    const t = Math.min(1, Math.max(0, (1 - stop) * 2)); const falloff = t * t * (3 - 2 * t);
    return `rgba(255,255,255,${(0.15 * p * falloff).toFixed(4)}) ${stop * 100}%`;
  });
  return { background: `radial-gradient(circle ${BAR * 1.5}px at ${x}px 50%, ${stops.join(', ')}), rgba(255,255,255,${(0.08 * p).toFixed(4)})` };
});

// Liquid glass maps: the bar's lens (24/24 dp) is fixed per size; the lifted lens is drawn at its fully lifted
// size and scaled, so its refraction (10/14 dp, dispersed) only fades in with the lift.
const barMap = computed(() => glass.value && mapWidth.value ? lensMaps({ width: mapWidth.value, height: BAR, radius: BAR / 2, refractionHeight: 24, refractionAmount: 24 }) : null);
const barRim = computed(() => glass.value && mapWidth.value ? rimImage(mapWidth.value, BAR, BAR / 2) : '');
const lensBase = computed(() => ({ w: Math.max(1, (mapWidth.value - PAD * 2) / count.value * GLASS_PRESSED), h: innerHeight * GLASS_PRESSED }));
const lensMap = computed(() => glass.value && mapWidth.value ? lensMaps({ width: lensBase.value.w, height: lensBase.value.h, radius: lensBase.value.h / 2, refractionHeight: 10, refractionAmount: 14, dispersion: true }) : null);
const lensRim = computed(() => glass.value && mapWidth.value ? rimImage(lensBase.value.w, lensBase.value.h, lensBase.value.h / 2) : '');
const lensGlassStyle = computed(() => {
  const p = Math.min(1, Math.max(0, lift.value));
  const rect = lensRect(lens.value, lensVelocity.value, extent.value, innerHeight, lift.value);
  return {
    left: `${rect.x + PAD}px`, top: `${rect.y + PAD}px`, width: `${lensBase.value.w}px`, height: `${lensBase.value.h}px`,
    transform: `scale(${rect.w / lensBase.value.w}, ${rect.h / lensBase.value.h})`,
    background: `rgba(0,0,0,${(0.03 * p).toFixed(4)})`,
    boxShadow: `0 4px 28px rgba(0,0,0,${(0.1 * p).toFixed(3)}), inset 0 ${8 * p}px ${9 * p}px -${4 * p}px rgba(0,0,0,${(0.15 * p).toFixed(3)})`,
    '--rim': `url(${lensRim.value})`, '--rim-alpha': String(p),
  };
});
const lensScale = computed(() => (lensMap.value?.scale ?? 0) * Math.min(1, Math.max(0, lift.value)));
</script>

<template>
  <nav class="dock-wrap" :aria-label="label">
    <div ref="dock" class="dock" :class="{ glass, material }" :style="dockStyle" @pointerdown="down" @pointermove="move" @pointerup="end($event, true)"
      @pointercancel="end($event, false)" @pointerleave="leave">
      <svg v-if="glass" class="filters" width="0" height="0" aria-hidden="true" focusable="false">
        <filter v-if="barMap" :id="`${uid}-bar`" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
          <feColorMatrix type="saturate" values="1.5" result="vibrant" />
          <feGaussianBlur in="vibrant" stdDeviation="5.1" edgeMode="duplicate" result="blurred" />
          <feImage :href="barMap.green" x="0" y="0" :width="width" :height="BAR" preserveAspectRatio="none" result="map" />
          <feDisplacementMap in="blurred" in2="map" :scale="barMap.scale" xChannelSelector="R" yChannelSelector="G" />
        </filter>
        <filter v-if="lensMap" :id="`${uid}-lens`" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
          <feImage :href="lensMap.red" x="0" y="0" :width="lensBase.w" :height="lensBase.h" preserveAspectRatio="none" result="mapRed" />
          <feImage :href="lensMap.green" x="0" y="0" :width="lensBase.w" :height="lensBase.h" preserveAspectRatio="none" result="mapGreen" />
          <feImage :href="lensMap.blue" x="0" y="0" :width="lensBase.w" :height="lensBase.h" preserveAspectRatio="none" result="mapBlue" />
          <feDisplacementMap in="SourceGraphic" in2="mapRed" :scale="lensScale" xChannelSelector="R" yChannelSelector="G" result="red" />
          <feColorMatrix in="red" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="r" />
          <feDisplacementMap in="SourceGraphic" in2="mapGreen" :scale="lensScale" xChannelSelector="R" yChannelSelector="G" result="green" />
          <feColorMatrix in="green" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="g" />
          <feDisplacementMap in="SourceGraphic" in2="mapBlue" :scale="lensScale" xChannelSelector="R" yChannelSelector="G" result="blue" />
          <feColorMatrix in="blue" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="b" />
          <feComposite in="r" in2="g" operator="arithmetic" k2="1" k3="1" result="rg" />
          <feComposite in="rg" in2="b" operator="arithmetic" k2="1" k3="1" />
        </filter>
      </svg>
      <div class="bar" :style="glass && barMap ? { backdropFilter: `url(#${uid}-bar)` } : undefined" />
      <div v-if="glass && lift > 0.001" class="glow" :style="glowStyle" />
      <div class="inner">
        <span class="lens" :style="restLensStyle" />
        <span v-if="hoverShow > 0.001" class="hover" :style="hoverStyle" />
        <button v-for="(item, index) in items" :key="item.key" type="button" class="item" :aria-current="index === selected ? 'page' : undefined"
          @click="activate($event, index)">
          <span class="layer" :style="itemLayers(index).motion"><Icon :name="item.icon" :size="24" /><span class="text">{{ item.label }}</span></span>
          <span class="layer tinted" :style="itemLayers(index).tint" aria-hidden="true">
            <span class="layer" :style="itemLayers(index).motion"><Icon :name="item.icon" :size="24" /><span class="text">{{ item.label }}</span></span>
          </span>
          <span v-if="item.badge" class="badge" aria-hidden="true" />
        </button>
      </div>
      <div v-if="glass" class="rim" :style="{ backgroundImage: `url(${barRim})` }" />
      <div v-if="glass && lift > 0.001 && lensMap" class="lens-glass" :style="[lensGlassStyle, { backdropFilter: `url(#${uid}-lens)` }]"><span class="rim" /></div>
    </div>
  </nav>
</template>

<style scoped>
.dock-wrap { position: absolute; left: 0; right: 0; bottom: 0; z-index: 20; display: flex; justify-content: center; pointer-events: none;
  padding: 8px calc(21px + var(--safe-right)) max(21px, var(--safe-bottom)) calc(21px + var(--safe-left)); }
.dock { position: relative; width: 100%; height: 62px; border-radius: 31px; pointer-events: auto; touch-action: none; user-select: none; -webkit-user-select: none; transform-origin: center; }
.filters { position: absolute; width: 0; height: 0; overflow: hidden; }
.bar { position: absolute; inset: 0; border-radius: inherit; background: var(--card);
  box-shadow: 0 8px 24px color-mix(in srgb, #000 8%, transparent), 0 1px 3px color-mix(in srgb, #000 4%, transparent); }
[data-theme="dark"] .bar { box-shadow: 0 8px 24px rgba(0, 0, 0, .24), 0 1px 3px rgba(0, 0, 0, .12); }
.glass .bar { background: color-mix(in srgb, var(--card) 40%, transparent); box-shadow: 0 4px 28px rgba(0, 0, 0, .1); }
/* Kyant draws the glow and rim with Plus blending; any mix-blend-mode here would isolate the dock and starve the
   bar's backdrop-filter of its backdrop, so they composite normally at the same alpha. */
.glow { position: absolute; inset: 0; border-radius: inherit; pointer-events: none; }
.inner { position: absolute; inset: 4px; display: flex; }
.lens, .hover { position: absolute; border-radius: 999px; pointer-events: none; }
.hover { top: 0; bottom: 0; background: var(--on-surface); }
.item { position: relative; flex: 1; min-width: 0; height: 100%; border-radius: 999px; color: var(--on-surface); outline: none; }
.material .item { color: var(--summary); }
.item:focus-visible { box-shadow: inset 0 0 0 2px var(--primary); }
.layer { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; transform-origin: center; }
.tinted { color: var(--primary-text); }
.tinted > .layer { position: absolute; }
.text { font-size: 11px; font-weight: var(--w-medium); line-height: 1.2; white-space: nowrap; max-width: 100%; overflow: hidden; text-overflow: ellipsis; padding: 0 2px; }
.badge { position: absolute; top: 9px; left: calc(50% + 9px); width: 8px; height: 8px; border-radius: 50%; background: var(--error); box-shadow: 0 0 0 2px var(--card); }
.rim { position: absolute; inset: 0; border-radius: inherit; background-size: 100% 100%; pointer-events: none; }
.lens-glass { position: absolute; border-radius: 999px; transform-origin: 0 0; pointer-events: none; }
.lens-glass .rim { background-image: var(--rim); opacity: var(--rim-alpha); }
</style>
