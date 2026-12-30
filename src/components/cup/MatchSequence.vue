<script setup lang="ts">
import { computed, ref } from 'vue';
import type { CupState, CupTeamMatch } from '../../cup-types';
import { sourceLabel } from '../../lib/format';
import { push } from '../../nav/navigator';
import { snapshot } from '../../stores/event';
import { manualEvent, match, paused, playerName, soloEvent, teamName, tournament } from '../../stores/round';
import { user } from '../../stores/session';
import Icon from '../../ui/Icon.vue';
import Tag from '../../ui/Tag.vue';
import { fixtureScores, fixtureState, fixtureTime, liveFixture } from './schedule-fixture';
import { known, roundName, routeLabel, schedule, type Projection } from './schedule-model';

const props = defineProps<{ cup: CupState; scoreable: CupTeamMatch[] }>();
const order = computed(() => schedule(props.cup));
const single = computed(() => tournament.value?.schedule === 'single');
const current = computed(() => order.value.active);
const liveDuel = computed(() => current.value && match.value?.teamMatchId === current.value.item.id ? match.value : null);
const own = computed(() => props.cup.teams.find(team => team.playerIds.includes(user.value?.id ?? ''))?.id);
const search = ref('');
const filter = ref('all');
const query = computed(() => search.value.trim().normalize('NFKC').toLowerCase());
const recording = computed(() => new Set(props.scoreable.map(m => m.id)));
function stageName(item: CupTeamMatch) {
  if (item.scheduledAt && single.value && item.bracket === 'upper') {
    const remaining = Math.ceil(Math.log2(props.cup.teams.length)) - item.stage;
    if (item.stage === 1 && props.cup.teams.length === 2 ** remaining + 1) return '附加赛';
    if (remaining === 2) return '八强赛';
    if (remaining === 1) return '半决赛';
  }
  return roundName(item, single.value);
}
const fields = computed(() => {
  const all = new Map<string, { names: string[]; stage: string; destination: string; scores?: (number | undefined)[] }>();
  for (const row of [...order.value.queue, ...order.value.completed, ...order.value.waiting, ...order.value.others]) {
    const item = row.item;
    const names = row.sides.map(slot => known(slot) ? teamName(known(slot)) : !slot.ids.length ? '轮空' : sourceLabel(slot.source, props.cup.teamMatches));
    all.set(item.id, { names, stage: stageName(item), destination: routeLabel(item, order.value.links),
      scores: fixtureScores(item, soloEvent.value, snapshot.value?.matches ?? []) });
  }
  return all;
});
const data = (row: Projection) => fields.value.get(row.item.id)!;
const activeFilter = computed(() => filter.value !== 'all' || !!query.value);
function matches(row: Projection) {
  if (filter.value === 'scores' && !recording.value.has(row.item.id)) return false;
  if (filter.value === 'mine' && !row.sides.some(slot => known(slot) === own.value)) return false;
  if (!query.value) return true;
  if (/^m\d+$/.test(query.value)) return row.item.code.toLowerCase() === query.value;
  const { stage, names } = data(row);
  const terms = [stage, ...names];
  if (row.item.scheduledAt) terms.push(fixtureTime.format(row.item.scheduledAt));
  if (row.item.room) terms.push(row.item.room + '场', row.item.room + ' 场');
  return terms.some(name => name.normalize('NFKC').toLowerCase().includes(query.value));
}
// Group the projected fixtures only after all winner/loser sources have been resolved.
// The selected room and the order in which scores arrive must not reorder a time slot.
const planned = computed(() => props.cup.fixedTimes || props.cup.plannedRooms
  || props.cup.teamMatches.some(m => m.scheduledAt && (m.status === 'pending' || liveFixture(m))));
const parallel = computed(() => !planned.value && props.cup.teamMatches.some(m => m.room && liveFixture(m)));
interface Group { key: string; title: string; rows: Projection[]; timed?: boolean }
const groups = computed(() => {
  const { queue, waiting, completed, others } = order.value;
  const slots = new Map<number, Projection[]>();
  if (planned.value) {
    for (const row of [...queue, ...waiting, ...completed, ...others]) {
      const at = row.item.scheduledAt;
      if (!at || !matches(row)) continue;
      if (!slots.has(at)) slots.set(at, []);
      slots.get(at)!.push(row);
    }
  }
  const result: Group[] = [...slots].sort(([a], [b]) => a - b).map(([at, rows]) => ({
    key: String(at), title: fixtureTime.format(at), timed: true,
    rows: rows.sort((a, b) => (a.item.room ?? '').localeCompare(b.item.room ?? '')),
  }));
  const unscheduled = (row: Projection) => (!planned.value || !row.item.scheduledAt) && matches(row);
  if (parallel.value) {
    const rows = queue.filter(row => liveFixture(row.item) && matches(row));
    rows.sort((a, b) => {
      const left = a.item.room ?? 'A', right = b.item.room ?? 'A';
      return left.length - right.length || left.localeCompare(right);
    });
    result.push({ key: 'live', title: paused.value ? '已暂停' : '当前场次', rows, timed: true });
  }
  result.push(
    { key: 'queue', title: manualEvent.value ? '建议对战顺序' : current.value && !parallel.value ? '接下来' : '待赛场次',
      rows: queue.filter(row => (parallel.value ? !liveFixture(row.item) : row !== current.value || activeFilter.value) && unscheduled(row)) },
    { key: 'waiting', title: '外部补赛与关联场次', rows: waiting.filter(unscheduled) },
    { key: 'done', title: '已完成', rows: completed.filter(unscheduled) },
    { key: 'other', title: '轮空与条件场次', rows: others.filter(unscheduled) },
  );
  return result.filter(group => group.rows.length);
});
const next = computed(() => !planned.value && !parallel.value && !manualEvent.value && current.value ? order.value.queue[1] : undefined);
function label(row: Projection) {
  if (row.conditional) return '必要时进行';
  if (row.bye) return '轮空';
  if (row.blocked && row.item.status === 'pending') return '等外部赛果';
  if (row.item.status === 'pending' && row.sides.some(s => !known(s))) return '待定';
  return fixtureState(row.item, manualEvent.value);
}
function scoreLabel(m: CupTeamMatch) {
  if (!recording.value.has(m.id)) return '';
  return m.status === 'external' ? `回填 ${m.code} 外部赛果` : `录入 ${m.code} 比分`;
}
const open = (m: CupTeamMatch) => push('team-match', { id: m.id });
</script>

<template>
  <div class="sequence">
    <div class="progress">
      <span>{{ snapshot?.event.status === 'finished' ? '赛事结束' : '赛事进度' }}</span>
      <progress :value="order.completed.length" :max="order.total || 1" aria-label="已完赛比例" />
      <span class="tabular">已完成 <b>{{ order.completed.length }}</b> / {{ order.total }} 场</span>
    </div>
    <button v-if="current && !current.item.scheduledAt && !parallel && !activeFilter" type="button" class="live pressable" @click="open(current.item)">
      <span class="row-meta">
        <Tag tone="solid">{{ paused ? '已暂停' : '当前对阵' }}</Tag>
        <b class="mono">{{ current.item.code }}</b><span>{{ data(current).stage }} · 第 {{ order.number.get(current.item.id) }} 场</span>
        <span class="live-status">{{ label(current) }} <Icon name="forward" :size="14" /></span>
      </span>
      <span class="versus">
        <strong>{{ data(current).names[0] }}</strong>
        <b class="result tabular">{{ data(current).scores?.join(' : ') ?? (liveDuel ? '0 : 0' : 'VS') }}</b>
        <strong>{{ data(current).names[1] }}</strong>
      </span>
      <span v-if="liveDuel && !soloEvent" class="duel">第 {{ liveDuel.duelNumber }} 组　{{ playerName(liveDuel.players[0]) }}　{{ liveDuel.scores.join(' : ') }}　{{ playerName(liveDuel.players[1]) }}</span>
      <span v-if="data(current).destination" class="route">{{ data(current).destination }}</span>
      <span v-if="scoreLabel(current.item)" class="visually-hidden">{{ scoreLabel(current.item) }}</span>
    </button>
    <div class="tools">
      <input v-model="search" type="search" :placeholder="soloEvent ? '搜索场次或选手' : '搜索场次或队名'" aria-label="搜索赛程" maxlength="80" />
      <button v-if="own" type="button" :aria-pressed="filter === 'mine'" @click="filter = filter === 'mine' ? 'all' : 'mine'">我的对阵</button>
      <button v-if="scoreable.length || filter === 'scores'" type="button" :aria-pressed="filter === 'scores'" @click="filter = filter === 'scores' ? 'all' : 'scores'">可录分 {{ scoreable.length }}</button>
    </div>
    <p v-if="manualEvent" class="hint">双方确定后即可并行比赛，实际顺序由裁判安排。</p>
    <div v-if="!groups.length && (activeFilter || !current)" class="empty">暂无匹配的场次</div>
    <details v-for="group in groups" :key="group.key" class="block" :class="{ timed: group.timed }"
      :open="activeFilter || group.timed || group.key === 'queue' || group.key === 'waiting' || (group.key === 'done' && !order.queue.length)">
      <summary>{{ group.title }} <span>{{ group.rows.length }} 场</span></summary>
      <ol>
        <li v-for="row in group.rows" :key="row.item.id" :class="{ next: row === next || row === current }">
          <button class="line pressable" type="button" @click="open(row.item)">
            <span v-if="!group.timed" class="index tabular">{{ order.number.get(row.item.id) ?? '–' }}</span>
            <span class="identity">
              <Tag v-if="row.item.room" :tone="row === current ? 'primary' : 'default'">{{ row.item.room }} 场</Tag>
              <b class="mono">{{ row.item.code }}</b><span>{{ data(row).stage }}</span>
              <span v-if="!group.timed && row.item.scheduledAt">{{ fixtureTime.format(row.item.scheduledAt) }}</span>
            </span>
            <span class="versus">
              <strong :class="{ won: row.item.winnerId && row.item.winnerId === known(row.sides[0]!) }">{{ data(row).names[0] }}</strong>
              <b class="result tabular">{{ data(row).scores?.join(' : ') ?? (row.bye || row.skipped ? '–' : 'VS') }}</b>
              <strong :class="{ won: row.item.winnerId && row.item.winnerId === known(row.sides[1]!) }">{{ data(row).names[1] }}</strong>
            </span>
            <span v-if="group.timed && row === current && liveDuel && !soloEvent" class="duel">
              第 {{ liveDuel.duelNumber }} 组　{{ playerName(liveDuel.players[0]) }}　{{ liveDuel.scores.join(' : ') }}　{{ playerName(liveDuel.players[1]) }}
            </span>
            <span v-if="data(row).destination || (group.timed && row === current)" class="route">
              <b v-if="group.timed && row === current">{{ paused ? '已暂停' : '当前查看' }} </b>{{ data(row).destination }}
            </span>
            <span class="state">
              <Tag :tone="row === next || row === current ? 'solid' : row.blocked ? 'warning' : row.item.status === 'complete' ? 'success' : 'default'">{{ row === next ? '预计下场' : row === current && !group.timed ? '当前对阵' : label(row) }}</Tag>
              <Icon name="forward" :size="15" />
            </span>
            <span v-if="scoreLabel(row.item)" class="visually-hidden">{{ scoreLabel(row.item) }}</span>
          </button>
        </li>
      </ol>
    </details>
  </div>
</template>

<style scoped>
.sequence { margin: 0 var(--page-margin) var(--card-gap); }
.progress, .tools, .row-meta, .identity, .state, .live-status { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.progress { font-size: var(--t-footnote1); color: var(--summary); padding: 4px 4px 12px; gap: 12px; }
.progress b { color: var(--on-surface); }
progress { appearance: none; min-width: 24px; flex: 1; height: 6px; border: 0; background: var(--highest); border-radius: 5px; overflow: hidden; accent-color: var(--primary); }
progress::-webkit-progress-bar { background: var(--highest); }
progress::-webkit-progress-value { background: var(--primary); border-radius: 5px; }
.live { width: 100%; display: grid; gap: 10px; padding: 14px 16px; border-radius: var(--r-card); margin-bottom: 12px; background: var(--card); box-shadow: inset 0 0 0 1.5px var(--primary); }
.row-meta, .identity { font-size: var(--t-footnote1); color: var(--summary); }
.mono { color: var(--on-surface); font-size: var(--t-body1); }
.live-status, .state { margin-left: auto; gap: 4px; color: var(--summary); }
.versus { display: grid; grid-template-columns: minmax(0,1fr) auto minmax(0,1fr); gap: 10px; align-items: center; text-align: left; }
.versus strong { font-size: var(--t-body2); line-height: 1.45; overflow-wrap: anywhere; }
.versus strong:first-child { text-align: right; }
.won { color: var(--on-success-container); }
.result { font-size: var(--t-footnote1); white-space: nowrap; color: var(--summary); }
.live .versus { margin-top: 4px; }
.live .versus strong { font-size: var(--t-main); }
.live .result { font-size: var(--t-title2); color: var(--primary-text); }
.duel, .route { text-align: center; overflow-wrap: anywhere; font-size: var(--t-footnote1); color: var(--summary); }
.live .route { color: var(--primary-text); }
.tools { font-size: var(--t-body2); margin-bottom: 8px; }
.tools input, .tools button { min-height: 42px; border-radius: var(--r-field); border: 0; background: var(--card); padding: 8px 12px; }
.tools input { min-width: 112px; width: 100%; flex: 1 1 125px; font-size: max(16px,var(--t-body2)); }
.tools button[aria-pressed="true"] { background: var(--tint); color: var(--on-tint); }
.hint, .empty { font-size: var(--t-footnote1); color: var(--summary); margin: 8px 4px; }
.block summary { cursor: pointer; padding: 12px 4px; color: var(--section); font-size: var(--t-body2); font-weight: var(--w-bold); }
summary span { margin-left: 5px; color: var(--summary); font-weight: 400; }
ol { list-style: none; background: var(--card); border-radius: var(--r-card); }
li + li { border-top: 1px solid var(--field); }
.line { width: 100%; display: grid; align-items: center; grid-template-columns: 28px minmax(0,1fr) auto; gap: 8px; padding: 12px 10px; }
.index { grid-area: 1/1/4; border-radius: 50%; width: 28px; height: 28px; display: grid; place-items: center; background: var(--field); color: var(--summary); font-size: var(--t-footnote1); font-weight: var(--w-bold); }
.line .versus { grid-area: 2/2/3/4; }
.line .route { grid-area: 3/2/4/4; font-size: var(--t-footnote2); }
.state { grid-area: 1/3; }
.next .index { background: var(--primary-fill); color: var(--on-primary); }
.next .mono { color: var(--primary-text); }
@container scaffold (max-width: 360px) {
  .live { padding: 12px; }
  .line .versus { grid-column: 1/-1; grid-template-columns: 1fr; gap: 2px; margin-left: 36px; }
  .line .versus strong:first-child { text-align: left; }
  .line .result { font-size: var(--t-footnote2); }
  .line .route { text-align: left; }
  .index { grid-area: 1/1; }
}
@container scaffold (min-width: 760px) {
  .live { padding: 18px 24px; column-gap: 20px; grid-template-columns: minmax(0,1fr) auto; }
  .row-meta, .live .versus { grid-column: 1/-1; }
  .duel { grid-column: 1/-1; }
  .live .route { grid-column: 1/-1; }
  .live .versus strong { font-size: var(--t-title3); }
  .live .result { font-size: 28px; margin: 0 16px; }
  .tools input { max-width: 400px; }
  .line { grid-template-columns: 32px 128px minmax(0,1fr) 146px 102px; gap: 12px; padding: 14px 18px; }
  .line .versus, .index { grid-area: auto; }
  .line .route { grid-area: 1/4; }
  .state { grid-area: 1/5; }
  .identity { display: grid; gap: 1px; }
  .versus strong { font-size: var(--t-body1); }
}
.timed summary { color: var(--on-surface); font-size: var(--t-body1); font-variant-numeric: tabular-nums; }
.timed summary span { font-size: var(--t-footnote1); }
.timed ol { display: grid; gap: 8px; background: transparent; }
.timed li { min-width: 0; border: 0; }
.timed .line {
  height: 100%; padding: 12px; border-radius: var(--r-card); background: var(--card);
  grid-template-columns: minmax(0,1fr) auto; gap: 9px 6px; align-content: center;
}
.timed .next .line { box-shadow: inset 0 0 0 1.5px var(--primary); }
.timed .identity { display: flex; gap: 6px; }
.timed .state { grid-area: 1/2; }
.timed .versus { grid-area: 2/1/3/-1; margin: 0; gap: 6px; grid-template-columns: minmax(0,1fr) auto minmax(0,1fr); }
.timed .versus strong:first-child { text-align: right; }
.timed .duel, .timed .route { grid-area: auto/1/auto/-1; text-align: center; }
.timed .route b { color: var(--primary-text); margin-right: 10px; }
@container scaffold (min-width: 760px) {
  .timed ol { grid-template-columns: repeat(2,minmax(0,1fr)); gap: 12px; }
  .timed .line { padding: 14px 16px; }
}
</style>
