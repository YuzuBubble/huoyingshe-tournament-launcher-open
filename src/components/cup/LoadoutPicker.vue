<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import Icon from '../../ui/Icon.vue';
import TextField from '../../ui/TextField.vue';
import NinjaPortrait from './NinjaPortrait.vue';

interface Entry { id: string; name: string }
type Kind = 'scroll' | 'summon';
interface Slot { kind: Kind; index: number }

const props = defineProps<{ scrolls: Entry[]; summons: Entry[]; ninjaNames?: string[]; disabled?: boolean }>();
const scrollIds = defineModel<string[]>('scrollIds', { required: true });
const summonIds = defineModel<string[]>('summonIds', { required: true });
/**
 * `target` names the slot the next tap fills, so the parent's sticky bar can say so while the slots are scrolled away;
 * `filled` reports a keyboard tap that left no slot empty, so the parent can move focus on to its lock button.
 */
const emit = defineEmits<{ target: [label: string]; filled: [] }>();

const KINDS: Kind[] = ['scroll', 'summon'];
const SLOTS = [0, 1, 2];
const LABEL: Record<Kind, string> = { scroll: '秘卷', summon: '通灵' };
// Scrolls sort by jutsu family (the part before「·」), so one element's entries sit together and can be filtered.
const FAMILIES = ['火遁', '水遁', '风遁', '雷遁', '土遁', '冰遁', '木遁', '幻术', '忍体术', '通灵'];
const OTHER = '其他';
const familyOf = (name: string) => { const prefix = name.split('·')[0]!; return name.includes('·') && FAMILIES.includes(prefix) ? prefix : OTHER; };
const familyRank = (name: string) => { const index = FAMILIES.indexOf(familyOf(name)); return index < 0 ? FAMILIES.length : index; };
/** The placeholder shows the distinctive part, e.g. 岩落 for 土遁·岩落, when there is no official icon. */
const shortName = (name: string) => name.includes('·') ? name.slice(name.indexOf('·') + 1) : name;
const normalize = (value: string) => value.normalize('NFKC').replace(/[\s·・\[\]【】「」]/g, '').toLowerCase();

const root = ref<HTMLElement | null>(null);
const ids = (kind: Kind) => kind === 'scroll' ? scrollIds.value : summonIds.value;
const catalog = (kind: Kind) => kind === 'scroll' ? props.scrolls : props.summons;
const entryAt = (kind: Kind, index: number) => { const id = ids(kind)[index]; return id ? catalog(kind).find(entry => entry.id === id) : undefined; };
const count = (kind: Kind) => ids(kind).filter(Boolean).length;
const order: Slot[] = KINDS.flatMap(kind => SLOTS.map(index => ({ kind, index })));
/**
 * The first empty slot after `from` in reading order (秘卷 1–3, then 通灵 1–3), wrapping round; null when all are
 * filled. A parent's v-model only reaches `ids()` after it re-renders, so a caller that has just written passes the
 * new list in `written`.
 */
function nextEmpty(from?: Slot, written?: { kind: Kind; ids: string[] }) {
  const read = (kind: Kind) => written?.kind === kind ? written.ids : ids(kind);
  const start = from ? order.findIndex(slot => slot.kind === from.kind && slot.index === from.index) : -1;
  for (let step = 1; step <= order.length; step += 1) {
    const slot = order[(start + step + order.length) % order.length]!;
    if (!read(slot.kind)[slot.index]) return slot;
  }
  return null;
}

const active = ref<Slot>(nextEmpty() ?? { kind: 'scroll', index: 0 });
const query = ref('');
const family = ref('');
const isActive = (kind: Kind, index: number) => active.value.kind === kind && active.value.index === index;
const target = computed(() => {
  const { kind, index } = active.value;
  const ninja = kind === 'scroll' ? props.ninjaNames?.[index] : '';
  return `第 ${index + 1} 位${LABEL[kind]}${ninja ? ` · ${ninja}` : ''}`;
});
watch(target, label => emit('target', label), { immediate: true });
const families = computed(() => [...FAMILIES, OTHER].filter(name => props.scrolls.some(entry => familyOf(entry.name) === name)));
const sortedScrolls = computed(() => [...props.scrolls].sort((a, b) => familyRank(a.name) - familyRank(b.name)));
const palette = computed(() => {
  const kind = active.value.kind;
  const text = normalize(query.value);
  return (kind === 'scroll' ? sortedScrolls.value : props.summons).filter(entry =>
    (kind !== 'scroll' || !family.value || familyOf(entry.name) === family.value) && (!text || normalize(entry.name).includes(text)));
});
const slotOf = (id: string) => ids(active.value.kind).indexOf(id);

function write(kind: Kind, next: string[]) { if (kind === 'scroll') scrollIds.value = next; else summonIds.value = next; }
function activate(kind: Kind, index: number) {
  // Each catalogue has its own search; switching between them starts from the full list.
  if (kind !== active.value.kind) { query.value = ''; family.value = ''; }
  active.value = { kind, index };
}
function clear(kind: Kind, index: number) {
  const next = [...ids(kind)]; next[index] = ''; write(kind, next);
  activate(kind, index);
}
/** The × button disappears with the item, so focus moves to its slot instead of falling back to the page. */
async function clearSlot(kind: Kind, index: number) {
  clear(kind, index);
  await nextTick();
  root.value?.querySelector<HTMLElement>(`[data-slot="${kind}-${index}"]`)?.focus({ preventScroll: true });
}
/**
 * Fills the active slot, then moves on to the next empty one. Tapping an item that is already chosen takes it out
 * again and makes its slot the active one, so entries never repeat and a double tap undoes itself.
 */
async function pick(id: string, event?: MouseEvent) {
  const { kind, index } = active.value;
  const at = ids(kind).indexOf(id);
  if (at >= 0) { clear(kind, at); return; }
  const next = [...ids(kind)]; next[index] = id;
  write(kind, next);
  query.value = '';
  const following = nextEmpty({ kind, index }, { kind, ids: next });
  if (!following) { if (event?.detail === 0) emit('filled'); return; }
  activate(following.kind, following.index);
  // A keyboard tap that turns the palette over to the other catalogue lands on its first icon, not on the page.
  if (following.kind !== kind && event?.detail === 0) { await nextTick(); root.value?.querySelector<HTMLElement>('.tile')?.focus(); }
}
function slotLabel(kind: Kind, index: number) {
  const ninja = kind === 'scroll' ? props.ninjaNames?.[index] : '';
  return `第 ${index + 1} 位${LABEL[kind]}${ninja ? `（${ninja}）` : ''}：${entryAt(kind, index)?.name ?? '未选择'}`;
}
</script>

<template>
  <div ref="root" class="picker">
    <div v-for="kind in KINDS" :key="kind" class="slot-row" role="group" :aria-label="`${LABEL[kind]}槽位`">
      <div class="row-head">
        <span class="row-title">{{ LABEL[kind] }}</span>
        <span class="row-count tabular" :class="{ done: count(kind) === 3 }">{{ count(kind) }}/3</span>
        <span class="row-hint">{{ kind === 'scroll' ? '对应忍者出场顺序' : '按使用顺序' }}</span>
      </div>
      <div class="slots">
        <div v-for="index in SLOTS" :key="index" class="slot" :class="{ active: isActive(kind, index), filled: !!entryAt(kind, index) }">
          <button type="button" class="slot-button pressable" :data-slot="`${kind}-${index}`" :aria-pressed="isActive(kind, index)" :aria-label="slotLabel(kind, index)" :disabled="disabled" @click="activate(kind, index)">
            <span class="slot-icon">
              <NinjaPortrait v-if="entryAt(kind, index)" :asset-id="entryAt(kind, index)!.id" :name="shortName(entryAt(kind, index)!.name)" />
              <Icon v-else name="plus" :size="20" />
            </span>
            <strong class="slot-name">{{ entryAt(kind, index)?.name ?? '待选择' }}</strong>
            <small class="slot-caption">{{ index + 1 }}<template v-if="kind === 'scroll' && ninjaNames?.[index]"> · {{ ninjaNames[index] }}</template></small>
          </button>
          <button v-if="entryAt(kind, index) && !disabled" type="button" class="slot-clear" :aria-label="`清除第 ${index + 1} 位${LABEL[kind]}`" @click="clearSlot(kind, index)"><Icon name="close" :size="14" :stroke="2.2" /></button>
        </div>
      </div>
    </div>

    <div class="palette" role="group" :aria-label="`${LABEL[active.kind]}目录`">
      <p class="palette-head" aria-live="polite">正在选择 <strong>{{ target }}</strong></p>
      <TextField v-model="query" :label="`搜索${LABEL[active.kind]}`" type="search" maxlength="40" :disabled="disabled" />
      <div v-if="active.kind === 'scroll' && families.length > 1" class="chips" role="group" aria-label="按秘卷类型筛选" data-no-swipe-back>
        <button v-for="name in ['', ...families]" :key="name" type="button" class="chip pressable" :class="{ on: family === name }" :aria-pressed="family === name" :disabled="disabled" @click="family = name">{{ name || '全部' }}</button>
      </div>
      <div class="tiles">
        <button v-for="entry in palette" :key="entry.id" type="button" class="tile pressable" :class="{ chosen: slotOf(entry.id) >= 0 }"
          :aria-pressed="slotOf(entry.id) >= 0" :aria-label="`${LABEL[active.kind]} ${entry.name}`" :title="entry.name" :disabled="disabled" @click="pick(entry.id, $event)">
          <span class="tile-icon"><NinjaPortrait :asset-id="entry.id" :name="shortName(entry.name)" /><span v-if="slotOf(entry.id) >= 0" class="tile-badge tabular" aria-hidden="true">{{ slotOf(entry.id) + 1 }}</span></span>
          <span class="tile-name">{{ entry.name }}</span>
        </button>
      </div>
      <p v-if="!palette.length" class="empty">没有匹配的{{ LABEL[active.kind] }}，请换个关键词{{ family ? '或切换类型' : '' }}。</p>
    </div>
  </div>
</template>

<style scoped>
.picker { display: grid; gap: 14px; min-width: 0; }
.slot-row { display: grid; gap: 8px; min-width: 0; }
.row-head { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.row-title { font-size: var(--t-body1); font-weight: var(--w-bold); }
.row-count { font-size: var(--t-footnote1); color: var(--summary); }
.row-count.done { color: var(--primary-text); font-weight: var(--w-bold); }
.row-hint { margin-left: auto; font-size: var(--t-footnote2); color: var(--summary); text-align: right; overflow-wrap: anywhere; }
.slots { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.slot { position: relative; min-width: 0; }
.slot-button { width: 100%; height: 100%; min-height: 108px; display: grid; justify-items: center; align-content: start; gap: 5px; padding: 10px 6px 8px; text-align: center;
  border-radius: 12px; background: var(--field); color: var(--on-surface); box-shadow: inset 0 0 0 1px var(--divider); }
.slot.filled .slot-button { box-shadow: none; }
.slot.active .slot-button { background: var(--tint); box-shadow: inset 0 0 0 2px var(--primary); }
.slot-icon { display: grid; place-items: center; width: 40px; height: 40px; border-radius: 10px; color: var(--primary-text); background: var(--card); }
.slot.filled .slot-icon { background: none; }
.slot-name, .tile-name { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; }
.slot-name { font-size: 12px; line-height: 1.35; font-weight: var(--w-medium); }
.slot:not(.filled) .slot-name { color: var(--field-label); font-weight: 400; }
/* Secondary text on the field colour uses --field-label, which keeps 4.5:1 there (and on the tint) in both themes. */
.slot-caption { max-width: 100%; font-size: 10px; line-height: 1.4; color: var(--field-label); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.slot-clear { position: absolute; top: 3px; right: 3px; display: grid; place-items: center; width: 24px; height: 24px; border-radius: 50%; color: var(--summary);
  background: color-mix(in srgb, var(--on-surface) 9%, var(--card)); }
.palette { display: grid; gap: 10px; min-width: 0; padding-top: 12px; border-top: 1px solid var(--field); }
.palette-head { font-size: var(--t-body2); line-height: 1.5; color: var(--summary); overflow-wrap: anywhere; }
.palette-head strong { color: var(--on-surface); font-weight: var(--w-bold); }
/* The row scrolls sideways and clips what lies outside its padding; 4px leaves room for the standard outer focus ring. */
.chips { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; padding: 4px; margin: -4px; }
.chips::-webkit-scrollbar { display: none; }
.chip { flex: 0 0 auto; min-height: 34px; padding: 6px 13px; border-radius: 17px; background: var(--field); color: var(--field-label); font-size: var(--t-footnote1); white-space: nowrap; }
.chip.on { background: var(--tint); color: var(--on-tint); font-weight: var(--w-bold); box-shadow: inset 0 0 0 1.5px var(--primary); }
.tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(62px, 1fr)); gap: 8px 6px; }
/* Keyboard focus scrolls a tile clear of the sticky action bar and the bottom navigation. */
.tile { min-width: 0; display: grid; justify-items: center; align-content: start; gap: 4px; padding: 6px 2px 7px; border-radius: 12px; text-align: center; color: var(--on-surface);
  scroll-margin-bottom: calc(var(--dock-space) + var(--safe-bottom) + 96px); }
.tile.chosen { background: var(--tint); box-shadow: inset 0 0 0 2px var(--primary); }
.tile:disabled { opacity: .55; }
.tile-icon { position: relative; width: 44px; }
.tile-badge { position: absolute; top: -5px; right: -7px; z-index: 2; display: grid; place-items: center; min-width: 19px; height: 19px; padding: 0 4px; border-radius: 10px;
  background: var(--primary-fill); color: var(--on-primary); font-size: 11px; font-weight: var(--w-bold); box-shadow: 0 0 0 2px var(--card); }
.tile-name { font-size: 11px; line-height: 1.3; }
.picker :deep(.portrait > span) { font-size: 13px; letter-spacing: 0; }
.empty { font-size: var(--t-footnote1); color: var(--summary); text-align: center; padding: 12px 0; }
@media (min-width: 600px) { .tiles { grid-template-columns: repeat(auto-fill, minmax(72px, 1fr)); } .tile-icon { width: 48px; } .tile-name { font-size: 12px; } }
</style>
