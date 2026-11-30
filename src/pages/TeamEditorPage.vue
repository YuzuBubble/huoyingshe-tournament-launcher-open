<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { back, type PageEntry } from '../nav/navigator';
import { action, connected, snapshot } from '../stores/event';
import { busy } from '../stores/feedback';
import { cup, playerName } from '../stores/round';
import Banner from '../ui/Banner.vue';
import Card from '../ui/Card.vue';
import CheckCell from '../ui/CheckCell.vue';
import Dropdown from '../ui/Dropdown.vue';
import EmptyState from '../ui/EmptyState.vue';
import MiButton from '../ui/MiButton.vue';
import Scaffold from '../ui/Scaffold.vue';
import SmallTitle from '../ui/SmallTitle.vue';
import TextField from '../ui/TextField.vue';

// The referee records one offline-drafted team. A team may be saved short of the registered size and completed
// before the lock; players cannot sit in two teams, and the draw seed must be unique.
const props = defineProps<{ entry: PageEntry }>();
const teams = computed(() => [...(cup.value?.teams || [])].sort((a, b) => a.seed - b.seed));
const existing = computed(() => teams.value.find(team => team.id === props.entry.params.teamId));
const draft = reactive({ name: '', captainId: '', playerIds: [] as string[], seed: 1 as number | string });
const localError = ref('');
function load() {
  const team = existing.value;
  Object.assign(draft, team ? { name: team.name, captainId: team.captainId, playerIds: [...team.playerIds], seed: team.seed }
    : { name: '', captainId: '', playerIds: [], seed: Array.from({ length: 16 }, (_, index) => index + 1).find(seed => !teams.value.some(item => item.seed === seed)) || 16 });
}
load();
// If another referee removes the team meanwhile, the page has nothing to edit.
watch(() => !!props.entry.params.teamId && !existing.value, gone => { if (gone) back(); });
watch(() => draft.playerIds.slice(), ids => { if (!ids.includes(draft.captainId)) draft.captainId = ''; });

const candidates = computed(() => snapshot.value?.players.filter(player => !teams.value.some(team => team.id !== existing.value?.id && team.playerIds.includes(player.id))) ?? []);
const captainOptions = computed(() => draft.playerIds.map(id => ({ value: id, label: playerName(id) })));
const available = computed(() => !busy.value && connected.value);
const expectedSize = computed(() => cup.value?.preset === 'muye-53' ? 5 : cup.value?.rosterSize || 8);
const drawSeeds = computed(() => !snapshot.value?.event.tournament || ['single', 'double'].includes(snapshot.value.event.tournament.schedule));
async function save() {
  if (!draft.playerIds.includes(draft.captainId)) { localError.value = '请先从已选队员中指定队长。'; return; }
  if (draft.playerIds.length > expectedSize.value) { localError.value = `当前队伍登记 ${expectedSize.value} 人，请减少所选队员。`; return; }
  localError.value = '';
  const ok = await action('cup-save-team', { ...(existing.value ? { teamId: existing.value.id } : {}), name: draft.name.trim(), captainId: draft.captainId, playerIds: [...draft.playerIds], seed: Number(draft.seed) });
  if (ok) back();
}
</script>

<template>
  <Scaffold :title="existing ? '编辑队伍' : '新增队伍'" backable :bottom-inset="false">
    <form @submit.prevent="save">
      <Banner v-if="localError" tone="error" role="alert">{{ localError }}</Banner>
      <Card pad class="fields">
        <TextField v-model="draft.name" label="队伍名称" required maxlength="40" />
        <TextField v-model="draft.seed" :label="drawSeeds ? '公开抽签顺序' : '登记顺序'" type="number" min="1" max="16" required inputmode="numeric"
          :help="drawSeeds ? '签位按这里的顺序生成，每队不同' : '每支队伍使用不同的顺序号'" />
      </Card>
      <SmallTitle :text="`选择队员（已选 ${draft.playerIds.length} / ${expectedSize} 人）`" />
      <Card>
        <CheckCell v-for="player in candidates" :key="player.id" v-model="draft.playerIds" :value="player.id" :title="player.name" :disabled="!available" />
        <EmptyState v-if="!candidates.length" icon="team" title="当前没有可分配的选手"
          :text="snapshot?.event.tournament?.matchMode === 'manual' ? '请返回队伍与规则，先登记选手。' : '请让选手使用加入码报名。'" />
      </Card>
      <SmallTitle text="队长" />
      <Card><Dropdown v-model="draft.captainId" title="指定队长" :options="captainOptions" placeholder="从已选队员中选择" :disabled="!draft.playerIds.length" /></Card>
      <p class="note">可先保存人数不足的队伍，封盘前补齐。<template v-if="cup?.preset === 'muye-53'">木叶杯预设含 12 支 4 人队和 1 支 5 人队，签位按实际抽签填写。</template></p>
      <div class="actions">
        <MiButton type="submit" variant="primary" wide :disabled="!available || !draft.name.trim() || !draft.captainId || !draft.playerIds.length">{{ existing ? '保存队伍修改' : '保存新队伍' }}</MiButton>
      </div>
    </form>
  </Scaffold>
</template>

<style scoped>
.fields { display: grid; gap: 12px; }
.note { font-size: var(--t-footnote1); color: var(--summary); line-height: 1.6; padding: 0 28px 12px; }
.actions { margin: 0 var(--page-margin) var(--card-gap); }
</style>
