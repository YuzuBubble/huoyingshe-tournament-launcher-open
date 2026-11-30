<script setup lang="ts" generic="T extends string | number">
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import { back } from '../nav/navigator';
import Icon from './Icon.vue';
import { useOverlay } from './overlay';

// compose-miuix OverlayDropdownPreference: the row shows its value in 14sp onSurfaceVariantActions beside a 10×16dp
// up/down arrow. Its ListPopup is a 16dp surfaceContainer card that scales out of the row's end from 0.15 with
// spring(0.82, 362.5); items ≥56dp tall and ≥200dp wide, 16sp medium, the selected one primary with a check.
export interface Option<V> { value: V; label: string; summary?: string; disabled?: boolean }
const props = withDefaults(defineProps<{ title: string; summary?: string; options: Option<T>[]; placeholder?: string; disabled?: boolean }>(),
  { placeholder: '请选择', disabled: false });
const model = defineModel<T | '' | null>({ required: true });
const id = useId();
const open = ref(false);
const trigger = ref<HTMLElement | null>(null);
const list = ref<HTMLElement | null>(null);
const place = ref({ top: 0, left: 0, maxHeight: 400, originY: 'top' as 'top' | 'bottom', width: 240 });
const selected = computed(() => props.options.find(option => option.value === model.value));
const { presence, mounted } = useOverlay(open, { enter: { stiffness: 362.5, dampingRatio: 0.82 }, exit: { stiffness: 900, dampingRatio: 1 } });

function measure() {
  const rect = trigger.value?.getBoundingClientRect();
  if (!rect) return;
  const width = Math.min(Math.max(220, Math.min(320, rect.width * 0.7)), innerWidth - 24);
  const below = innerHeight - rect.bottom - 12;
  const above = rect.top - 12;
  const downward = below >= Math.min(320, above) ;
  place.value = {
    width, left: Math.max(12, Math.min(rect.right - width - 12, innerWidth - width - 12)),
    top: downward ? rect.bottom - 8 : rect.top + 8, maxHeight: Math.max(160, (downward ? below : above) - 8),
    originY: downward ? 'top' : 'bottom',
  };
}
async function show() {
  if (props.disabled || !props.options.length) return;
  measure(); open.value = true;
  await nextTick();
  const items = list.value?.querySelectorAll<HTMLElement>('[role="option"]');
  const index = Math.max(0, props.options.findIndex(option => option.value === model.value));
  items?.[index]?.focus({ preventScroll: false });
}
function choose(option: Option<T>) {
  if (option.disabled) return;
  model.value = option.value;
  back();
}
function keyNav(event: KeyboardEvent) {
  const items = Array.from(list.value?.querySelectorAll<HTMLElement>('[role="option"]:not([aria-disabled="true"])') ?? []);
  const index = items.indexOf(document.activeElement as HTMLElement);
  if (event.key === 'ArrowDown') { event.preventDefault(); items[(index + 1) % items.length]?.focus(); }
  else if (event.key === 'ArrowUp') { event.preventDefault(); items[(index - 1 + items.length) % items.length]?.focus(); }
  else if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); back(); }
}
const onResize = () => { if (open.value) back(); };
watch(open, value => { if (value) addEventListener('resize', onResize); else { removeEventListener('resize', onResize); trigger.value?.focus({ preventScroll: true }); } });
onBeforeUnmount(() => removeEventListener('resize', onResize));
const popupStyle = computed(() => ({
  top: place.value.originY === 'top' ? `${place.value.top}px` : undefined,
  bottom: place.value.originY === 'bottom' ? `${innerHeight - place.value.top}px` : undefined,
  left: `${place.value.left}px`, width: `${place.value.width}px`, maxHeight: `${place.value.maxHeight}px`,
  opacity: String(Math.min(1, presence.value * 1.6)),
  transform: `scale(${0.15 + 0.85 * presence.value})`,
  transformOrigin: `right ${place.value.originY}`,
}));
</script>

<template>
  <button ref="trigger" type="button" class="cell row pressable" :class="{ disabled }" :disabled="disabled" aria-haspopup="listbox" :aria-expanded="open"
    :aria-controls="open ? `${id}-list` : undefined" @click="show">
    <span class="center">
      <span class="title">{{ title }}</span>
      <span v-if="summary" class="summary">{{ summary }}</span>
    </span>
    <span class="end">
      <span class="value" :class="{ placeholder: !selected }">{{ selected?.label ?? placeholder }}</span>
      <svg width="10" height="16" viewBox="0 0 10 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 6l3-3 3 3M2 10l3 3 3-3" /></svg>
    </span>
  </button>
  <Teleport to="body">
    <div v-if="mounted" class="popup-layer" @pointerdown.self="back()">
      <ul :id="`${id}-list`" ref="list" class="popup squircle" role="listbox" :aria-label="title" :style="popupStyle" @keydown="keyNav">
        <li v-for="option in options" :key="String(option.value)" class="option pressable" role="option" tabindex="-1"
          :aria-selected="option.value === model" :aria-disabled="option.disabled || undefined" :class="{ chosen: option.value === model, off: option.disabled }"
          @click="choose(option)" @keydown.enter.prevent="choose(option)" @keydown.space.prevent="choose(option)">
          <span class="option-text"><span class="option-label">{{ option.label }}</span><span v-if="option.summary" class="option-summary">{{ option.summary }}</span></span>
          <Icon v-if="option.value === model" name="check" :size="20" :stroke="2.2" />
        </li>
      </ul>
    </div>
  </Teleport>
</template>

<style scoped>
.cell { display: flex; align-items: center; gap: 8px; width: 100%; min-height: var(--row-min); padding: var(--row-pad); text-align: left; position: relative; }
.center { flex: 1; min-width: 0; display: grid; gap: 2px; }
.title { font-size: var(--t-main); font-weight: var(--w-medium); line-height: 1.35; overflow-wrap: anywhere; }
.summary { font-size: var(--t-body2); color: var(--summary); line-height: 1.45; }
.end { display: flex; align-items: center; gap: 8px; max-width: 60%; color: var(--actions); }
.value { font-size: var(--t-body2); text-align: right; overflow-wrap: anywhere; color: var(--summary); }
.disabled .title { color: var(--on-button-disabled); }
.popup-layer { position: fixed; inset: 0; z-index: 70; }
.popup { position: fixed; list-style: none; margin: 0; padding: 8px 0; overflow: auto; background: var(--card); border-radius: var(--r-popup);
  box-shadow: 0 8px 32px rgba(0, 0, 0, .16), 0 1px 3px rgba(0, 0, 0, .06); overscroll-behavior: contain; will-change: transform; }
.option { display: flex; align-items: center; gap: 12px; min-height: 56px; padding: 12px 20px; cursor: pointer; outline: none; }
.option:focus-visible::after { opacity: .08; }
.option-text { flex: 1; min-width: 0; display: grid; gap: 2px; }
.option-label { font-size: var(--t-body1); font-weight: var(--w-medium); overflow-wrap: anywhere; }
.option-summary { font-size: var(--t-footnote1); color: var(--summary); overflow-wrap: anywhere; }
.chosen { color: var(--primary-text); }
.off { opacity: .45; cursor: default; }
[data-ui="material"] .cell .title { font-size: var(--t-body1); font-weight: 400; }
[data-ui="material"] .option-label { font-weight: 400; }
</style>
