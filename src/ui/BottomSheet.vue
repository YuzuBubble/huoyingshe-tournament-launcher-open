<script setup lang="ts">
import { capture } from '../lib/pointer';
import { computed, nextTick, ref, useId, watch } from 'vue';
import { Spring } from '../lib/spring';
import { back } from '../nav/navigator';
import { desktop } from '../stores/appearance';
import { focusFirst, useOverlay } from './overlay';

// compose-miuix OverlayBottomSheet: 28dp top corners, at most 640dp wide, 24dp side margin; a 45×4dp handle in a
// 24dp strip that widens to 55dp while held; an 18sp medium centred title. Shows and hides with folmeSpring(0.9, 0.38),
// dismisses past 150dp or 800dp/s of drag, otherwise snaps back with folmeSpring(0.85, 0.4). The desktop layout shows
// the same sheet as a centred 560 panel with all four corners rounded, scaling in like compose-miuix's wide dialog.
const props = withDefaults(defineProps<{ title: string; dismissible?: boolean }>(), { dismissible: true });
const open = defineModel<boolean>('open', { required: true });
const id = useId();
const panel = ref<HTMLElement | null>(null);
const folme = (response: number, ratio: number) => ({ stiffness: (2 * Math.PI / response) ** 2, dampingRatio: ratio });
const { presence, gesture, mounted } = useOverlay(open, { enter: folme(0.38, 0.9), exit: folme(0.38, 0.9) });
watch(mounted, async value => { if (value) { await nextTick(); focusFirst(panel.value); } });

const dragY = ref(0);
const holding = ref(false);
const snapBack = new Spring(0, value => { dragY.value = value; }, folme(0.4, 0.85));
let drag: { y: number; id: number; last: number; time: number; velocity: number } | null = null;
function down(event: PointerEvent) {
  if (!props.dismissible || event.button !== 0 || desktop.value) return;
  holding.value = true; snapBack.stop();
  drag = { y: event.clientY - dragY.value, id: event.pointerId, last: event.clientY, time: event.timeStamp, velocity: 0 };
  capture(event.currentTarget as HTMLElement, event.pointerId);
}
function move(event: PointerEvent) {
  if (!drag || event.pointerId !== drag.id) return;
  const dt = Math.max(1, event.timeStamp - drag.time);
  drag.velocity = (event.clientY - drag.last) / dt * 1000; drag.last = event.clientY; drag.time = event.timeStamp;
  const offset = event.clientY - drag.y;
  // Upward pulls give a little, as compose-miuix rubber-bands its sheet.
  dragY.value = offset >= 0 ? offset : -Math.sqrt(-offset) * 2;
}
function up(event: PointerEvent) {
  if (!drag || event.pointerId !== drag.id) return;
  const velocity = drag.velocity; drag = null; holding.value = false;
  if (dragY.value > 150 || velocity > 800) { back(); return; }
  snapBack.snap(dragY.value); snapBack.to(0, velocity);
}
watch(open, value => { if (value) dragY.value = 0; });

const panelStyle = computed(() => {
  if (desktop.value) return { opacity: String(Math.min(1, presence.value * 1.4)), transform: `scale(${(0.9 + 0.1 * presence.value) * (1 - 0.06 * gesture.value)})` };
  const height = panel.value?.offsetHeight || 600;
  const travel = (1 - presence.value) * (height + 24) + dragY.value + gesture.value * Math.min(height, 360) * 0.5;
  return { transform: `translateY(${travel}px)` };
});
const scrimOpacity = computed(() => {
  const height = panel.value?.offsetHeight || 600;
  return Math.max(0, Math.min(1, presence.value) - Math.max(0, dragY.value) / height - gesture.value * 0.4);
});
function dismiss() { if (props.dismissible) back(); }
</script>

<template>
  <Teleport to="body">
    <div v-if="mounted" class="sheet-layer" :class="{ centered: desktop }" @keydown.esc.stop="dismiss">
      <div class="scrim" :style="{ opacity: scrimOpacity }" @click="dismiss" />
      <section ref="panel" class="sheet" role="dialog" aria-modal="true" :aria-labelledby="`${id}-title`" tabindex="-1" :style="panelStyle">
        <div class="grab" @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up">
          <span class="handle" :class="{ holding }" />
          <h2 :id="`${id}-title`" class="title">{{ title }}</h2>
        </div>
        <div class="body"><slot /></div>
        <div v-if="$slots.actions" class="actions"><slot name="actions" /></div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.sheet-layer { position: fixed; inset: 0; z-index: 55; display: flex; align-items: flex-end; justify-content: center; }
.scrim { position: absolute; inset: 0; background: var(--dim); }
.sheet { position: relative; width: 100%; max-width: 640px; max-height: calc(100% - 48px - var(--safe-top)); display: flex; flex-direction: column;
  background: var(--dialog); color: var(--on-surface); border-radius: var(--r-sheet) var(--r-sheet) 0 0; outline: none; will-change: transform;
  padding-bottom: calc(var(--safe-bottom) + 16px); }
.grab { padding: 0 24px; touch-action: none; cursor: grab; flex-shrink: 0; }
.handle { display: block; width: 45px; height: 4px; border-radius: 2px; margin: 10px auto; background: color-mix(in srgb, var(--summary) 20%, transparent); transition: width .1s, transform .1s, background-color .1s; }
.handle.holding { width: 55px; transform: scaleY(1.15); background: color-mix(in srgb, var(--summary) 35%, transparent); }
.title { font-size: var(--t-title4); font-weight: var(--w-medium); text-align: center; padding: 6px 0 12px; overflow-wrap: anywhere; }
.body { overflow: auto; padding: 0 24px; display: grid; gap: 12px; overscroll-behavior: contain; }
.actions { display: flex; gap: 20px; padding: 16px 24px 0; flex-shrink: 0; }
.actions > :deep(*) { flex: 1; }
.centered { align-items: center; padding: 24px; }
.centered .sheet { max-width: 560px; max-height: calc(100% - 48px); border-radius: var(--r-dialog); padding-bottom: 24px; }
.centered .grab { cursor: default; touch-action: auto; }
.centered .handle { visibility: hidden; height: 8px; margin: 6px auto; }
</style>
