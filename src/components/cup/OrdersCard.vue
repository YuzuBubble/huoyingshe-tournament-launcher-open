<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import type { CupTeam, CupTeamMatch } from '../../cup-types';
import { action, connected, snapshot } from '../../stores/event';
import { busy } from '../../stores/feedback';
import { cup, currentTeamMatch, independentStaff, paused, playerName, teamById, teamLineupSize } from '../../stores/round';
import { user } from '../../stores/session';
import Banner from '../../ui/Banner.vue';
import Dropdown from '../../ui/Dropdown.vue';
import MiButton from '../../ui/MiButton.vue';
import Tag from '../../ui/Tag.vue';

// Each captain (or an independent referee) privately locks this match's batting order. The other team sees only
// "submitted" until both are in, when the server reveals both and opens the first individual duel.
const props = withDefaults(defineProps<{ match?: CupTeamMatch; editable?: boolean }>(), { editable: true });
const current = computed(() => props.match ?? currentTeamMatch.value);
const teams = computed(() => (current.value?.teams || []).map(teamById).filter((team): team is CupTeam => !!team));
const canManage = (team: CupTeam) => independentStaff.value || team.captainId === user.value?.id;
const available = computed(() => !busy.value && connected.value);
const localError = ref('');

const orders = reactive<Record<string, string[]>>({});
// Drafts reset only when the team match or the lineup size changes.
watch([() => current.value?.id, () => cup.value?.lineupSize], () => {
  for (const key of Object.keys(orders)) delete orders[key];
  for (const team of teams.value) orders[team.id] = [...(current.value?.orders[team.id] || Array.from({ length: teamLineupSize(team) }, () => ''))];
}, { immediate: true });
function valid(teamId: string) {
  const order = orders[teamId] || [];
  const team = teams.value.find(item => item.id === teamId);
  return !!team && order.length === teamLineupSize(team) && order.every(Boolean) && new Set(order).size === order.length;
}
function submit(team: CupTeam) {
  if (!valid(team.id)) { localError.value = '请为每个出场位置选择不同的本队选手。'; return; }
  localError.value = '';
  void action('cup-submit-order', { teamMatchId: current.value?.id, teamId: team.id, playerIds: [...orders[team.id]!] });
}
function knockedOut(teamId: string, playerId: string) { return current.value?.eliminated[current.value.teams.indexOf(teamId)]?.includes(playerId); }
function playingHere(playerId: string) {
  const duel = snapshot.value?.currentMatch;
  return !!duel && duel.teamMatchId === current.value?.id && duel.players.includes(playerId);
}
function slotOptions(team: CupTeam, index: number) {
  return team.playerIds.map(id => ({ value: id, label: playerName(id), disabled: orders[team.id]?.includes(id) && orders[team.id]?.[index] !== id }));
}
const visible = computed(() => !!current.value && !['complete', 'bye', 'skipped'].includes(current.value.status));
</script>

<template>
  <template v-if="current && (visible || !editable)">
    <Banner v-if="localError" tone="error" role="alert">{{ localError }}</Banner>
    <section v-for="team in teams" :key="team.id" class="order card squircle" :aria-label="`${team.name}出场顺序`">
      <header class="head">
        <h2>{{ team.name }}出场顺序</h2>
        <Tag class="pill" :tone="current.orderSubmitted[team.id] ? 'success' : 'default'">{{ current.orderSubmitted[team.id] ? '已锁定' : '待提交' }}</Tag>
      </header>
      <form v-if="editable && current.status === 'lineups' && !current.orderSubmitted[team.id] && canManage(team)" @submit.prevent="submit(team)">
        <Dropdown v-for="(_, index) in orders[team.id]" :key="index" v-model="orders[team.id]![index]" :title="`第 ${index + 1} 位出场`"
          :options="slotOptions(team, index)" placeholder="选择本队选手" />
        <p class="helper">提交后本场顺序锁定。双方全部提交后同时公开，其他队伍暂时看不到本队顺序。</p>
        <div class="submit"><MiButton type="submit" variant="primary" wide :disabled="!available || paused || !valid(team.id)">锁定并提交{{ team.name }}出场顺序</MiButton></div>
      </form>
      <ol v-else-if="current.orders[team.id]?.length" class="list">
        <li v-for="(id, index) in current.orders[team.id]" :key="id" :class="{ out: knockedOut(team.id, id) }">
          <span class="seat tabular">{{ index + 1 }}</span>
          <span class="who">{{ playerName(id) }}</span>
          <Tag v-if="knockedOut(team.id, id) || !current.external" :tone="knockedOut(team.id, id) ? 'default' : playingHere(id) ? 'success' : 'primary'">
            {{ knockedOut(team.id, id) ? '已出局' : playingHere(id) ? '当前出场' : '待出场' }}
          </Tag>
        </li>
      </ol>
      <p v-else class="helper pad">{{ current.orderSubmitted[team.id]
        ? (current.external ? '转出前已私下提交。' : '已私下提交，等待另一队提交后同时公开。')
        : (current.external ? '转出前未提交。' : '等待队长或裁判提交本场出场顺序。') }}</p>
    </section>
  </template>
</template>

<style scoped>
.card { margin: 0 var(--page-margin) var(--card-gap); border-radius: var(--r-card); background: var(--card); overflow: hidden; }
.head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 16px 16px 8px; }
.head h2 { font-size: var(--t-main); font-weight: var(--w-bold); overflow-wrap: anywhere; }
.helper { font-size: var(--t-footnote1); color: var(--summary); line-height: 1.6; padding: 4px 16px 12px; }
.helper.pad { padding-bottom: 16px; }
.submit { padding: 0 16px 16px; }
.list { list-style: none; padding: 0 0 8px; }
.list li { display: flex; align-items: center; gap: 12px; padding: 10px 16px; min-height: 48px; }
.seat { display: grid; place-items: center; width: 26px; height: 26px; border-radius: 50%; background: var(--field); font-size: var(--t-footnote1); font-weight: var(--w-bold); flex-shrink: 0; }
.who { flex: 1; min-width: 0; font-size: var(--t-body1); overflow-wrap: anywhere; }
.out .who { text-decoration: line-through; color: var(--summary); }
</style>
