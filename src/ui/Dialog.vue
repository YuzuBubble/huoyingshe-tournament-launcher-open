<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import { back } from '../nav/navigator';
import { appearance, desktop } from '../stores/appearance';
import { focusFirst, useOverlay } from './overlay';

// compose-miuix OverlayDialog: on phones it rises from the bottom 12dp clear of the edges with a 32dp squircle,
// spring(0.88, 450); on large screens it scales 0.8 → 1 in the centre, folmeSpring(0.9, 0.3). Title 18sp medium and
// summary 16sp, both centred; 24dp inside margin; buttons in a row with a 20dp gap, the confirm one primary.
const props = withDefaults(defineProps<{ title: string; summary?: string; dismissible?: boolean }>(), { dismissible: true });
const open = defineModel<boolean>('open', { required: true });
const id = useId();
const panel = ref<HTMLElement | null>(null);
const wide = ref(false);
const media = typeof matchMedia === 'function' ? matchMedia('(min-width: 840px) and (min-height: 480px)') : null;
const updateWide = () => { wide.value = !!media?.matches; };
onMounted(() => { updateWide(); media?.addEventListener('change', updateWide); });
onBeforeUnmount(() => media?.removeEventListener('change', updateWide));

const { presence, gesture, mounted } = useOverlay(open, {
  enter: { stiffness: 450, dampingRatio: 0.88 }, exit: { stiffness: 584, dampingRatio: 1 },
});
watch(mounted, async value => { if (value) { await nextTick(); focusFirst(panel.value); } });

const centered = computed(() => wide.value || desktop.value || appearance.style === 'material');
const panelStyle = computed(() => {
  const p = presence.value; const g = gesture.value;
  if (centered.value) return { opacity: String(Math.min(1, p * 1.4)), transform: `scale(${(0.8 + 0.2 * p) * (1 - 0.08 * g)})` };
  return { transform: `translateY(${(1 - p) * 110}%) translateY(${g * 32}px) scale(${1 - 0.06 * g})` };
});
function dismiss() { if (props.dismissible) back(); }
</script>

<template>
  <Teleport to="body">
    <div v-if="mounted" class="dialog-layer" :class="{ wide: centered }" @keydown.esc.stop="dismiss">
      <div class="scrim" :style="{ opacity: Math.min(1, presence) * (1 - gesture * 0.5) }" @click="dismiss" />
      <section ref="panel" class="dialog squircle" role="dialog" aria-modal="true" :aria-labelledby="`${id}-title`" tabindex="-1" :style="panelStyle">
        <h2 :id="`${id}-title`" class="title">{{ title }}</h2>
        <p v-if="summary" class="summary">{{ summary }}</p>
        <div v-if="$slots.default" class="body"><slot /></div>
        <div v-if="$slots.actions" class="actions"><slot name="actions" /></div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.dialog-layer { position: fixed; inset: 0; z-index: 60; display: flex; align-items: flex-end; justify-content: center; padding: 12px; padding-bottom: calc(12px + var(--safe-bottom)); }
.dialog-layer.wide { align-items: center; }
.scrim { position: absolute; inset: 0; background: var(--dim); }
.dialog { position: relative; width: 100%; max-width: 420px; max-height: calc(100% - 24px); overflow: auto; background: var(--dialog); color: var(--on-surface);
  border-radius: var(--r-dialog); padding: 24px; outline: none; will-change: transform; overscroll-behavior: contain; }
.title { font-size: var(--t-title4); font-weight: var(--w-medium); text-align: center; margin-bottom: 12px; overflow-wrap: anywhere; }
.summary { font-size: var(--t-body1); color: var(--secondary-text); text-align: center; margin-bottom: 12px; line-height: 1.55; overflow-wrap: anywhere; }
.body { display: grid; gap: 12px; margin-bottom: 12px; }
.actions { display: flex; gap: 20px; padding-top: 12px; }
.actions > :deep(*) { flex: 1; }
[data-ui="material"] .title { text-align: left; font-size: var(--t-title2); font-weight: 400; }
[data-ui="material"] .summary { text-align: left; font-size: var(--t-body2); color: var(--summary); }
[data-ui="material"] .actions { justify-content: flex-end; gap: 8px; }
[data-ui="material"] .actions > :deep(*) { flex: 0 0 auto; }
</style>
