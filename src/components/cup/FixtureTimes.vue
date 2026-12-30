<script setup lang="ts">
import { computed, ref, useId } from 'vue';
import type { CupState, CupTeamMatch } from '../../cup-types';
import { sourceLabel } from '../../lib/format';
import { action, connected } from '../../stores/event';
import { busy, toast } from '../../stores/feedback';
import { owner, teamName, tournament } from '../../stores/round';
import BottomSheet from '../../ui/BottomSheet.vue';
import Card from '../../ui/Card.vue';
import Cell from '../../ui/Cell.vue';
import Dialog from '../../ui/Dialog.vue';
import MiButton from '../../ui/MiButton.vue';
import { compareFixtures, roundName } from './schedule-model';

const props = defineProps<{ cup: CupState }>();
const formId = useId();
const open = ref(false);
const clearing = ref(false);
const fixtures = computed(() => props.cup.teamMatches.filter(m => !['bye', 'skipped', 'complete', 'external'].includes(m.status))
  .sort(compareFixtures));
const changes = ref<Record<string, string>>({});
const baseline = ref<Record<string, string>>({});
const saved = computed(() => Object.fromEntries(fixtures.value.map(m => [m.id, localTime(m.scheduledAt)])));
// Unedited rows follow other referees' changes. Reject an edit to the same row
// or a bulk clear if the operator hasn't seen the latest saved time.
const stale = computed(() => {
  const ids = Object.keys(baseline.value);
  return ids.length !== fixtures.value.length || ids.some(id => !(id in saved.value)
    || ((clearing.value || id in changes.value) && saved.value[id] !== baseline.value[id]));
});
const disabled = computed(() => !connected.value || busy.value || stale.value);
const draftTime = (id: string) => changes.value[id] ?? saved.value[id] ?? '';
const filled = computed(() => fixtures.value.filter(m => !!draftTime(m.id)).length);
const changed = computed(() => Object.keys(changes.value).length);

// datetime-local carries a wall clock, never the browser's UTC offset.
function localTime(at?: number) {
  return at ? new Date(at + 8 * 3600000).toISOString().slice(0, 16) : '';
}
function edit() {
  baseline.value = { ...saved.value };
  changes.value = {};
  open.value = true;
}
function confirmClear() {
  if (disabled.value || !owner.value) return;
  baseline.value = { ...saved.value };
  clearing.value = true;
}
function update(id: string, e: Event) {
  const value = (e.target as HTMLInputElement).value;
  if (!(id in changes.value)) baseline.value[id] = saved.value[id]!;
  if (value === saved.value[id]) delete changes.value[id];
  else changes.value[id] = value;
}
function opponents(m: CupTeamMatch) {
  return m.teams.map((id, side) => id ? teamName(id) : sourceLabel(m.sources[side], props.cup.teamMatches)).join(' 对 ');
}
async function save(clear: boolean) {
  if (disabled.value || !fixtures.value.length || (clear ? !owner.value : !changed.value || filled.value !== fixtures.value.length)) return;
  const time = (teamMatchId: string) => ({ teamMatchId, scheduledAt: Date.parse(draftTime(teamMatchId) + '+08:00') });
  clearing.value = false;
  const ok = !clear && props.cup.fixedTimes && changed.value === 1
    ? await action('cup-adjust-time', time(Object.keys(changes.value)[0]!))
    : await action('cup-set-times', { times: clear ? [] : fixtures.value.map(m => time(m.id)) });
  if (ok) {
    open.value = false;
    toast(clear ? '已清空时间' : '已保存时间', 'success');
  }
}
</script>

<template>
  <Card v-if="fixtures.length">
    <Cell icon="clock" :title="cup.fixedTimes ? '修改比赛时间' : '设置比赛时间'" arrow @click="edit" />
  </Card>
  <BottomSheet v-model:open="open" title="设置比赛时间（北京时间）">
    <MiButton v-if="owner && cup.fixedTimes" small variant="text" :disabled="disabled" @click="confirmClear">清空比赛时间</MiButton>
    <form :id="formId" class="times" @submit.prevent="save(false)">
      <label v-for="item in fixtures" :key="item.id">
        <strong>{{ item.code }} · {{ roundName(item, tournament?.schedule === 'single') }}{{ item.room ? ' · ' + item.room + ' 场' : '' }}</strong>
        <span class="note">{{ opponents(item) }}</span>
        <input :value="draftTime(item.id)" type="datetime-local" step="60" required :disabled="stale || busy" @input="update(item.id, $event)"
          :aria-label="`${item.code} 预计开赛时间（北京时间）`" />
      </label>
    </form>
    <template #actions>
      <MiButton @click="open = false">取消</MiButton>
      <MiButton v-if="stale" variant="tint" @click="edit">赛程已变化，重新载入</MiButton>
      <MiButton v-else type="submit" :form="formId" variant="primary" :disabled="disabled || filled !== fixtures.length || !changed">
        保存时间{{ cup.fixedTimes ? '' : `（${filled}/${fixtures.length}）` }}
      </MiButton>
    </template>
  </BottomSheet>
  <Dialog v-model:open="clearing" :title="stale ? '赛程已变化，请重新核对' : '清空未结束场次的比赛时间？'">
    <template #actions>
      <MiButton @click="clearing = false">取消</MiButton>
      <MiButton variant="danger" :disabled="disabled" @click="save(true)">确认清空</MiButton>
    </template>
  </Dialog>
</template>

<style scoped>
.times, label { display: grid; grid-template-columns: minmax(0, 1fr); gap: 5px; min-width: 0; }
label { padding-block: 8px; font-size: var(--t-body2); }
label + label { border-top: 1px solid var(--field); }
.note { overflow-wrap: anywhere; color: var(--summary); font-size: var(--t-footnote1); line-height: 1.5; }
input { min-width: 0; width: 100%; min-height: 44px; padding: 8px 10px; border: 0; border-radius: var(--r-field);
  font: inherit; font-size: max(16px, var(--t-body2)); color: var(--on-surface); background: var(--field); }
</style>
