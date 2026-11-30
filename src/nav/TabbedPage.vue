<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { appearance, desktop } from '../stores/appearance';
import FloatingDock, { type Destination } from '../ui/FloatingDock.vue';
import NavigationBar from '../ui/NavigationBar.vue';
import SideBar from '../ui/SideBar.vue';

// A root page with destinations. Opening it builds only the pane on screen; the others mount one per idle period
// after that (or at once when chosen), and every pane then stays mounted, so scroll positions and unsent drafts
// survive switching, as the FlClash PR keeps its pages mounted across style changes. Floating or docked bar per the appearance settings;
// a docked bar stands on the side as a rail once the window is 840dp wide, as SukiSU-Ultra switches to NavigationRail.
// The desktop layout always uses the sidebar, headed by `heading` and `caption`, with the `footer` slot at its foot.
const props = defineProps<{ tabs: Destination[]; label: string; heading?: string; caption?: string }>();
const model = defineModel<string>({ required: true });
const index = computed(() => Math.max(0, props.tabs.findIndex(tab => tab.key === model.value)));
watch(() => props.tabs.map(tab => tab.key).join(), () => { if (!props.tabs.some(tab => tab.key === model.value)) model.value = props.tabs[0]?.key ?? ''; }, { immediate: true });
const visited = reactive(new Set<string>());
watch(model, key => { visited.add(key); }, { immediate: true });
let idleHandle = 0;
const idle = (callback: () => void) => typeof requestIdleCallback === 'function' ? requestIdleCallback(callback, { timeout: 3000 }) : window.setTimeout(callback, 600);
const cancelIdle = (handle: number) => typeof cancelIdleCallback === 'function' ? cancelIdleCallback(handle) : clearTimeout(handle);
function mountNext() {
  const next = props.tabs.find(tab => !visited.has(tab.key));
  if (!next) { idleHandle = 0; return; }
  idleHandle = idle(() => { visited.add(next.key); mountNext(); });
}
watch(() => props.tabs.map(tab => tab.key).join(), () => { if (!idleHandle) mountNext(); });

const wide = ref(false);
const media = typeof matchMedia === 'function' ? matchMedia('(min-width: 840px)') : null;
const update = () => { wide.value = !!media?.matches; };
onMounted(() => { update(); media?.addEventListener('change', update); mountNext(); });
onBeforeUnmount(() => { media?.removeEventListener('change', update); cancelIdle(idleHandle); });
const rail = computed(() => appearance.dock === 'docked' && wide.value);
const side = computed(() => desktop.value && props.tabs.length > 1);
const spaces = computed(() => {
  if (side.value) return { '--dock-space': '0px', '--rail-space': 'calc(var(--side-w) + var(--safe-left))' };
  if (props.tabs.length < 2) return { '--dock-space': '0px', '--rail-space': '0px' };
  if (rail.value) return { '--dock-space': '0px', '--rail-space': 'calc(84px + var(--safe-left))' };
  if (appearance.dock === 'docked') return { '--dock-space': appearance.style === 'material' ? '80px' : '65px', '--rail-space': '0px' };
  return { '--dock-space': 'calc(62px + max(21px, var(--safe-bottom)) - var(--safe-bottom) + 8px)', '--rail-space': '0px' };
});
function select(next: number) { const tab = props.tabs[next]; if (tab) model.value = tab.key; }
</script>

<template>
  <div class="tabbed" :style="spaces">
    <div class="panes">
      <div v-for="tab in tabs" :key="tab.key" class="pane" :class="{ active: tab.key === model }" :inert="tab.key !== model || undefined"
        :aria-hidden="tab.key !== model || undefined">
        <slot v-if="visited.has(tab.key)" :name="tab.key" />
      </div>
    </div>
    <SideBar v-if="side" :items="tabs" :selected="index" :label="label" :heading="heading" :caption="caption" @select="select">
      <template v-if="$slots.footer" #footer><slot name="footer" /></template>
    </SideBar>
    <template v-else-if="tabs.length > 1">
      <FloatingDock v-if="appearance.dock === 'floating'" :items="tabs" :selected="index" :label="label" @select="select" />
      <NavigationBar v-else :items="tabs" :selected="index" :label="label" :rail="rail" @select="select" />
    </template>
  </div>
</template>

<style scoped>
.tabbed { position: absolute; inset: 0; }
.panes { position: absolute; inset: 0; left: var(--rail-space); }
.pane { position: absolute; inset: 0; visibility: hidden; }
.pane.active { visibility: visible; animation: pane-in .14s ease-out; }
@keyframes pane-in { from { opacity: .4; } to { opacity: 1; } }
</style>
