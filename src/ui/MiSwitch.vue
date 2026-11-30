<script setup lang="ts">
import { capture } from '../lib/pointer';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { Spring } from '../lib/spring';
import { appearance } from '../stores/appearance';

// compose-miuix Switch: 49×28 capsule, 20dp thumb travelling 4→25dp, swelling to 1.127 while pressed or dragged.
// Springs (damping ratio, stiffness): offset (0.7, 987), scale (0.6, 987), track colour (0.99, 438.6).
// Material draws M3's 52×32 switch with a 16→24dp thumb that grows to 28dp pressed.
const props = withDefaults(defineProps<{ checked: boolean; disabled?: boolean; pressed?: boolean; standalone?: boolean; label?: string }>(),
  { disabled: false, pressed: false, standalone: false });
const emit = defineEmits<{ 'update:checked': [value: boolean] }>();

const position = ref(props.checked ? 1 : 0);
const tint = ref(props.checked ? 1 : 0);
const scale = ref(1);
const offset = new Spring(position.value, value => { position.value = value; }, { stiffness: 987, dampingRatio: 0.7 });
const color = new Spring(tint.value, value => { tint.value = value; }, { stiffness: 438.6, dampingRatio: 0.99 });
const swell = new Spring(1, value => { scale.value = value; }, { stiffness: 987, dampingRatio: 0.6 });
onBeforeUnmount(() => { offset.stop(); color.stop(); swell.stop(); });

watch(() => props.checked, value => { offset.to(value ? 1 : 0); color.to(value ? 1 : 0); });
const selfPressed = ref(false);
let drag: { x: number; moved: number; id: number } | null = null;
const lifted = computed(() => !props.disabled && (props.pressed || selfPressed.value || !!drag));
watch(lifted, value => swell.to(value ? 1.127 : 1));

const material = computed(() => appearance.style === 'material');
const geometry = computed(() => material.value
  ? { width: 52, height: 32, travel: 20, start: 16 }
  : { width: 49, height: 28, travel: 21, start: 14 });
const thumbSize = computed(() => {
  if (!material.value) return 20 * scale.value;
  return lifted.value ? 28 : 16 + 8 * Math.min(1, Math.max(0, position.value));
});
const thumbStyle = computed(() => {
  const x = geometry.value.start + position.value * geometry.value.travel;
  const size = thumbSize.value;
  return { width: `${size}px`, height: `${size}px`, transform: `translate(${x - size / 2}px, ${geometry.value.height / 2 - size / 2}px)`,
    '--mix': `${Math.round(Math.min(1, Math.max(0, tint.value)) * 100)}%` };
});
const trackStyle = computed(() => ({ width: `${geometry.value.width}px`, height: `${geometry.value.height}px`, '--mix': `${Math.round(Math.min(1, Math.max(0, tint.value)) * 100)}%` }));

function toggle() { if (!props.disabled) emit('update:checked', !props.checked); }
function down(event: PointerEvent) {
  if (!props.standalone || props.disabled || event.button !== 0) return;
  selfPressed.value = true;
  drag = { x: event.clientX, moved: 0, id: event.pointerId };
  capture(event.currentTarget as HTMLElement, event.pointerId);
}
function move(event: PointerEvent) {
  if (!drag || event.pointerId !== drag.id) return;
  const travel = geometry.value.travel;
  drag.moved = Math.min(props.checked ? 0 : travel, Math.max(props.checked ? -travel : 0, event.clientX - drag.x));
  if (Math.abs(drag.moved) > 2) offset.snap((props.checked ? 1 : 0) + drag.moved / travel);
}
// A drag decides on release; a tap, a key press or assistive technology arrives as the click.
let dragged = false;
function up(event: PointerEvent) {
  if (!drag || event.pointerId !== drag.id) return;
  const moved = drag.moved; drag = null; selfPressed.value = false;
  dragged = Math.abs(moved) > 2;
  offset.to(props.checked ? 1 : 0);
  if (dragged && Math.abs(moved) > geometry.value.travel / 2) toggle();
}
function click() {
  if (dragged) { dragged = false; return; }
  toggle();
}
function cancel() { drag = null; selfPressed.value = false; offset.to(props.checked ? 1 : 0); }
</script>

<template>
  <button v-if="standalone" type="button" role="switch" class="switch" :class="{ disabled, material }" :aria-checked="checked" :aria-label="label"
    :disabled="disabled" @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="cancel" @click="click">
    <span class="track" :style="trackStyle"><span class="thumb" :style="thumbStyle" /></span>
  </button>
  <span v-else class="switch" :class="{ disabled, material }" aria-hidden="true">
    <span class="track" :style="trackStyle"><span class="thumb" :style="thumbStyle" /></span>
  </span>
</template>

<style scoped>
.switch { display: inline-flex; flex-shrink: 0; touch-action: pan-y; }
.track { position: relative; display: block; border-radius: 999px; background: color-mix(in srgb, var(--primary) var(--mix), var(--track-off)); overflow: hidden; }
.thumb { position: absolute; left: 0; top: 0; border-radius: 50%; background: color-mix(in srgb, var(--on-primary) var(--mix), var(--thumb-off)); }
.disabled .track { background: color-mix(in srgb, var(--primary-disabled) var(--mix), var(--track-disabled)); }
.disabled .thumb { background: color-mix(in srgb, var(--on-primary-disabled) var(--mix), var(--thumb-off)); opacity: .8; }
.material .track { background: color-mix(in srgb, var(--primary) var(--mix), var(--highest)); box-shadow: inset 0 0 0 2px color-mix(in srgb, transparent var(--mix), var(--outline)); }
.material .thumb { background: color-mix(in srgb, var(--on-primary) var(--mix), var(--outline)); }
.switch:focus-visible { outline: none; }
.switch:focus-visible .track { outline: 2px solid var(--primary); outline-offset: 2px; }
</style>
