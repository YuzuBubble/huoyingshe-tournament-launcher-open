<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, provide, ref } from 'vue';
import { Spring } from '../lib/spring';
import { back } from '../nav/navigator';
import { desktop } from '../stores/appearance';
import { busy } from '../stores/feedback';
import { asideKey } from './desk';
import Icon from './Icon.vue';

// compose-miuix TopAppBar as the FlClash PR's LargeTitleHeader ports it: a 52dp row, a 32sp regular large title 26dp
// in from the edges below it, rising 1:1 with the scroll and gone by a third of the way, where the 20sp medium small
// title springs in (show 438.6, hide 1754.6, both critically damped) from 20px below. With bar blur the bar is 25dp of
// blur under the surface at 87%; otherwise solid surface. Material swaps in M3's large top app bar metrics.
// On the desktop layout the column widens to 880 (1180 for `wide` pages and pages with DeskSide blocks), and once
// the page is 900 wide the DeskSide blocks stand in a 380 side column beside the main one.
const props = withDefaults(defineProps<{ title: string; subtitle?: string; backable?: boolean; bottomInset?: boolean; wide?: boolean }>(),
  { backable: false, bottomInset: true, wide: false });
const scroller = ref<HTMLElement | null>(null);
const large = ref<HTMLElement | null>(null);
const extent = ref(40);
const scrollTop = ref(0);
const smallShown = ref(0);
const aside = ref<HTMLElement | null>(null);
const sides = ref(0);
provide(asideKey, { target: aside, register: () => { sides.value += 1; return () => { sides.value -= 1; }; } });
const split = computed(() => desktop.value && sides.value > 0);
const show = new Spring(0, value => { smallShown.value = value; }, { stiffness: 438.6, dampingRatio: 1 });
const hide = new Spring(0, value => { smallShown.value = value; }, { stiffness: 1754.6, dampingRatio: 1 });
let showing = false;

const collapse = computed(() => Math.min(1, Math.max(0, scrollTop.value / Math.max(1, extent.value))));
function onScroll() {
  scrollTop.value = scroller.value?.scrollTop ?? 0;
  const shows = collapse.value * 3 >= 1;
  if (shows !== showing) {
    showing = shows;
    if (shows) { hide.stop(); show.snap(smallShown.value); show.to(1); } else { show.stop(); hide.snap(smallShown.value); hide.to(0); }
  }
}
// Like the Miuix bar, a scroll that stops mid-collapse settles to whichever end is nearer.
function onScrollEnd() {
  const c = collapse.value;
  if (c > 0 && c < 1 && scroller.value) scroller.value.scrollTo({ top: c < 0.5 ? 0 : extent.value, behavior: 'smooth' });
}
let observer: ResizeObserver | undefined;
onMounted(() => {
  observer = new ResizeObserver(() => { extent.value = large.value?.offsetHeight || 40; });
  if (large.value) observer.observe(large.value);
  scroller.value?.addEventListener('scrollend', onScrollEnd);
  // A fresh scroller starts at the top, so nothing is read here: reading scrollTop would force a layout per page.
});
onBeforeUnmount(() => { observer?.disconnect(); scroller.value?.removeEventListener('scrollend', onScrollEnd); show.stop(); hide.stop(); });

const rise = computed(() => extent.value * collapse.value);
const headerStyle = computed(() => ({ '--rise': `${rise.value}px`, '--extent': `${extent.value}px` }));
const largeStyle = computed(() => ({ transform: `translateY(${-rise.value}px)`, opacity: String(1 - Math.min(1, collapse.value * 3)) }));
const smallStyle = computed(() => ({ opacity: String(smallShown.value), transform: `translateY(${(1 - smallShown.value) * 20 / (globalThis.devicePixelRatio || 1)}px)` }));
const scrolled = computed(() => scrollTop.value > 0.5);
defineExpose({ scroller, scrollToTop: () => scroller.value?.scrollTo({ top: 0, behavior: 'smooth' }) });
</script>

<template>
  <main class="scaffold" :class="{ desk: desktop, roomy: desktop && (split || props.wide) }" :style="headerStyle">
    <header class="appbar" :class="{ scrolled }">
      <div class="appbar-bg" />
      <div class="appbar-row">
        <button v-if="backable" type="button" class="icon-button pressable" aria-label="返回" @click="back()"><Icon name="back" /></button>
        <div class="small-title" :style="smallStyle" aria-hidden="true">{{ title }}</div>
        <div class="actions"><slot name="actions" /></div>
      </div>
      <div ref="large" class="large" :style="largeStyle">
        <h1 class="large-title">{{ title }}</h1>
        <div v-if="subtitle || $slots.subtitle" class="subtitle"><slot name="subtitle">{{ subtitle }}</slot></div>
      </div>
      <div v-if="busy" class="busy" aria-hidden="true"><span /></div>
    </header>
    <div ref="scroller" class="scroll" @scroll.passive="onScroll">
      <div class="spacer" aria-hidden="true" />
      <div class="content" :class="{ split }">
        <div class="main"><slot /></div>
        <div v-show="split" ref="aside" class="aside" />
      </div>
      <div v-if="bottomInset" class="foot" aria-hidden="true" />
    </div>
  </main>
</template>

<style scoped>
.scaffold { position: absolute; inset: 0; display: block; background: var(--surface); --bar: var(--appbar-h); --top: var(--safe-top);
  /* How far the content column sits in from each side; zero on phones. */
  --content-max: 760px; --column: max(0px, calc((100% - var(--content-max)) / 2)); }
.scaffold.desk { --content-max: 880px; }
.scaffold.roomy { --content-max: 1180px; }
.appbar { position: absolute; z-index: 5; top: 0; left: 0; right: 0; height: calc(var(--top) + var(--bar) + var(--extent) - var(--rise) + 4px); pointer-events: none; }
.appbar-bg { position: absolute; inset: 0; background: var(--surface); }
[data-blur="true"] .appbar.scrolled .appbar-bg { background: color-mix(in srgb, var(--surface) 87%, transparent); backdrop-filter: blur(11.25px); -webkit-backdrop-filter: blur(11.25px); }
.appbar-row { position: absolute; top: var(--top); left: 0; right: 0; height: var(--bar); display: flex; align-items: center; padding: 0 8px; pointer-events: auto;
  padding-left: calc(8px + var(--safe-left) + var(--column)); padding-right: calc(8px + var(--safe-right) + var(--column)); }
.icon-button { display: grid; place-items: center; width: 40px; height: 40px; border-radius: 40px; color: var(--on-surface); flex-shrink: 0; }
.small-title { position: absolute; left: 56px; right: 56px; text-align: center; font-size: var(--t-title3); font-weight: var(--w-medium); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: none; }
.actions { margin-left: auto; display: flex; align-items: center; gap: 4px; }
.large { position: absolute; top: calc(var(--top) + var(--bar)); left: calc(26px + var(--safe-left) + var(--column)); right: calc(26px + var(--safe-right) + var(--column)); padding-bottom: 4px; will-change: transform; }
.large-title { font-size: var(--t-title1); font-weight: 400; line-height: 1.25; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.subtitle { font-size: var(--t-body2); color: var(--summary); line-height: 1.45; padding-top: 2px; display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; }
.appbar { overflow: hidden; }
.busy { position: absolute; left: 0; right: 0; bottom: 0; height: 2px; overflow: hidden; }
.busy span { position: absolute; top: 0; bottom: 0; width: 30%; background: var(--primary); animation: busy 1.1s cubic-bezier(.4, 0, .2, 1) infinite; }
@keyframes busy { from { left: -30%; } to { left: 100%; } }
.scroll { position: absolute; inset: 0; container: scaffold / inline-size; overflow-y: auto; overflow-x: hidden; overscroll-behavior-y: contain; -webkit-overflow-scrolling: touch; scroll-padding-top: calc(var(--top) + var(--bar)); }
.spacer { height: calc(var(--top) + var(--bar) + var(--extent) + 4px); }
.content { max-width: var(--content-max); margin: 0 auto; padding: 0 var(--safe-right) 0 var(--safe-left); }
.aside { display: flex; flex-direction: column; }
@container scaffold (min-width: 900px) {
  .content.split { display: grid; grid-template-columns: minmax(0, 1fr) 380px; align-items: start; }
}
.foot { height: calc(var(--dock-space) + var(--safe-bottom) + 12px); }
[data-ui="material"] .small-title { text-align: left; left: 56px; font-size: 22px; font-weight: 400; }
[data-ui="material"] .large { left: calc(16px + var(--safe-left) + var(--column)); }
[data-ui="material"] .large-title { font-size: 28px; }
[data-ui="material"] .appbar.scrolled .appbar-bg { background: var(--card); }
[data-ui="material"][data-blur="true"] .appbar.scrolled .appbar-bg { background: color-mix(in srgb, var(--card) 87%, transparent); }
</style>
