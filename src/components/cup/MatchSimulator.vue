<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import type { CupState } from '../../cup-types';
import { sourceLabel } from '../../lib/format';
import { forget, store, storedJson } from '../../lib/storage';
import { teamName, soloEvent, tournament } from '../../stores/round';
import { server, user } from '../../stores/session';
import Icon from '../../ui/Icon.vue';
import MiButton from '../../ui/MiButton.vue';
import Tag from '../../ui/Tag.vue';
import { compareFixtures, followTeam, known, project, roundName, type Picks, type Projection } from './schedule-model';

const props = defineProps<{ cup: CupState; eventId: string }>();
// Scope local predictions to one account, server and tournament. No event actions are sent from this view.
const key = `hys-sim-v1:${server.value}:${user.value?.id}:${props.eventId}`;
const saved = storedJson<{ picks: Picks; focus: string }>(key, { picks: {}, focus: '' });
const picks = shallowRef<Picks>(saved.picks || {});
const undoStack = shallowRef<Picks[]>([]);
const model = computed(() => project(props.cup, picks.value));
const teams = computed(() => [...props.cup.teams].sort((a,b) => a.seed - b.seed));
const mine = computed(() => teams.value.find(team => team.playerIds.includes(user.value?.id ?? '')));
const focus = ref(teams.value.find(team => team.id === saved.focus)?.id ?? mine.value?.id
  ?? props.cup.teamMatches.find(item => item.id === props.cup.currentTeamMatchId)?.teams[0] ?? teams.value[0]?.id ?? '');
const route = computed(() => followTeam(model.value, focus.value));
const single = computed(() => tournament.value?.schedule === 'single');
const label = (row: Projection) => roundName(row.item, single.value);
const rows = computed(() => [...model.value.byId.values()].sort((a,b) => compareFixtures(a.item,b.item))
  .filter(row => !row.locked && !row.bye && !row.skipped && !row.conditional));
const groups = computed(() => {
  const groups = new Map<string, Projection[]>();
  for (const row of rows.value) {
    const title = label(row);
    if (!groups.has(title)) groups.set(title, []);
    groups.get(title)!.push(row);
  }
  return [...groups];
});
const count = computed(() => Object.keys(model.value.accepted).length);
const champion = computed(() => {
  const finals = [...model.value.byId.values()].filter(r => ['final','reset'].includes(r.item.bracket) && !r.skipped);
  return finals[finals.length - 1]?.winner;
});
const previous = computed(() => route.value.path.filter(row => row.winner && !row.locked));
const finish = computed(() => {
  const last = route.value.path[route.value.path.length - 1];
  if (!last || !last.winner) return '暂无后续对阵';
  if (last.item.bracket === 'bronze') return last.winner === focus.value ? '季军' : '第四名';
  if (['final','reset'].includes(last.item.bracket)) return last.winner === focus.value ? '冠军' : '亚军';
  return '已淘汰';
});
const branch = computed(() => {
  const current = route.value.current;
  if (!current) return [];
  const final = ['final','reset'].includes(current.item.bracket);
  const bronze = current.item.bracket === 'bronze';
  return [
    { title: '若胜', dest: route.value.win, end: bronze ? '获得季军' : '夺冠' },
    { title: '若负', dest: route.value.loss, end: bronze ? '第四名' : final ? '获得亚军' : '淘汰' },
  ];
});
const root = ref<HTMLElement>();
const sidePanel = ref<HTMLElement>();
function focusCard(id?: string) {
  const el = id ? Array.from(root.value?.querySelectorAll<HTMLElement>('[data-pick]') ?? []).find(e => e.dataset.pick === id) : sidePanel.value;
  el?.focus({ preventScroll: true });
  el?.scrollIntoView({ block: id ? 'center' : 'start', inline: 'nearest' });
}
const step = computed(() => {
  const row = route.value.current;
  return row && resolveSource(row.item.id);
});
function resolveSource(id?: string): Projection | undefined {
  const row = id && model.value.byId.get(id);
  if (!row || row.winner) return;
  if (row.pair) return row;
  for (const side of row.sides) {
    if (known(side)) continue;
    const pending = resolveSource(side.source?.matchId);
    if (pending) return pending;
  }
}
function update(value: Picks) {
  undoStack.value = [...undoStack.value.slice(-29), model.value.accepted];
  picks.value = project(props.cup, value).accepted;
}
function choose(row: Projection, id?: string) {
  if (!id || !row.pair) return;
  const value = { ...model.value.accepted };
  if (row.winner === id) delete value[row.item.id];
  else value[row.item.id] = { pair: row.pair, winner: id };
  update(value);
}
function undo() {
  const last = undoStack.value[undoStack.value.length - 1];
  if (!last) return;
  undoStack.value = undoStack.value.slice(0,-1);
  picks.value = project(props.cup, last).accepted;
}
function fill() { update(project(props.cup, picks.value, Math.random).accepted); }
// Remove stale descendants when official results change or the opponent in a pairing is replaced.
watch([() => model.value.accepted, focus], ([valid, selected]) => {
  if (JSON.stringify(valid) !== JSON.stringify(picks.value)) picks.value = valid;
  if (Object.keys(valid).length || selected !== mine.value?.id) store(key, JSON.stringify({ focus: selected, picks: valid }));
  else forget(key);
}, { immediate: true });
</script>

<template>
  <div ref="root" class="sim">
    <aside ref="sidePanel" tabindex="-1" class="panel">
      <header><h2>我的晋级路线</h2><Tag tone="primary">个人模拟</Tag></header>
      <p class="muted">点选每场胜者，查看可能的对手。选择仅保存在本机，正式赛果优先。</p>
      <label class="focus">
        <span>{{ soloEvent ? '关注选手' : '关注队伍' }}</span>
        <select v-model="focus">
          <option v-for="team in teams" :key="team.id" :value="team.id">{{ team.name }}{{ team.id === mine?.id ? '（我方）' : '' }}</option>
        </select>
      </label>
      <div aria-live="polite" class="path">
        <div v-if="previous.length" class="history">
          <button v-for="row in previous" :key="row.item.id" type="button" @click="focusCard(row.item.id)">
            {{ row.item.code }} {{ row.winner === focus ? '胜' : '负' }} · {{ route.opponent(row).map(teamName).join('、') }}
          </button>
        </div>
        <template v-if="route.current">
          <div class="rival">
            <small>{{ route.current.item.code }} · {{ label(route.current) }}</small>
            <strong>{{ route.opponent(route.current).length === 1 ? '对阵' : '可能遇到' }} {{ route.opponent(route.current).map(teamName).join('、') }}</strong>
          </div>
          <div v-for="option in branch" :key="option.title" class="branch">
            <span>{{ option.title }}</span>
            <div v-if="option.dest">
              <b>{{ option.dest.match.code }} · {{ roundName(option.dest.match, single) }}</b>
              <p>{{ option.dest.rivals.length === 1 ? '对阵' : '可能遇到' }} {{ option.dest.rivals.map(teamName).join('、') }}</p>
            </div>
            <b v-else>{{ option.end }}</b>
          </div>
          <div v-if="step" class="step">
            <button type="button" class="jump" @click="focusCard(step.item.id)">
              {{ step === route.current ? '选择' : '先决定' }} {{ step.item.code }} 胜者 <Icon name="target" :size="15" />
            </button>
            <div class="quick">
              <button v-for="side in step.sides" :key="known(side)" type="button" class="pressable"
                :aria-label="`模拟 ${step.item.code} ${teamName(known(side))} 获胜`" @click="choose(step, known(side))">
                {{ teamName(known(side)) }}
              </button>
            </div>
          </div>
        </template>
        <strong v-else class="finish">{{ teamName(focus) }} · {{ finish }}</strong>
        <div v-if="champion" class="champion"><Icon name="trophy" :size="20" />{{ cup.championTeamId ? '正式冠军' : '模拟冠军' }} · {{ teamName(champion) }}</div>
      </div>
    </aside>
    <section class="board">
      <div class="actions">
        <button type="button" class="return-path" @click="focusCard()">↑ 路线</button>
        <span class="tabular"><b>{{ count }}</b> / {{ rows.length }} 场</span>
        <button type="button" :disabled="count === rows.length" @click="fill">随机补齐</button>
        <button type="button" :disabled="!undoStack.length" @click="undo">撤销</button>
        <button type="button" :disabled="!count" @click="update({})">重置</button>
      </div>
      <p v-if="!rows.length" class="muted">全部对阵已有正式赛果。</p>
      <section v-for="[title, items] in groups" :key="title" class="stage">
        <h3>{{ title }} <small>{{ items.filter(row => row.winner).length }} / {{ items.length }}</small></h3>
        <div class="cards">
          <article v-for="row in items" :key="row.item.id" :data-pick="row.item.id" tabindex="-1" :class="{ tracked: row === route.current }">
            <header>
              <b class="mono">{{ row.item.code }}</b>
              <Tag v-if="row === route.current" tone="primary">关注场次</Tag>
              <small>{{ row.winner ? '已模拟' : row.pair ? '选胜者' : '等前置结果' }}</small>
            </header>
            <button v-for="(side, i) in row.sides" :key="i" type="button" class="choice pressable"
              :class="{ chosen: known(side) === row.winner, mine: known(side) === focus }"
              :disabled="!row.pair && (!!known(side) || !side.source?.matchId)" :aria-pressed="row.pair ? known(side) === row.winner : undefined"
              @click="row.pair ? choose(row, known(side)) : focusCard(resolveSource(side.source?.matchId)?.item.id)">
              <span>{{ known(side) ? teamName(known(side)) : sourceLabel(side.source, cup.teamMatches) }}</span>
              <Icon v-if="known(side) === row.winner" name="check" :size="18" />
              <Icon v-else-if="!known(side)" name="link" :size="16" />
            </button>
          </article>
        </div>
      </section>
      <p v-if="!single" class="muted">败者组冠军赢下总决赛首场后，才会出现重置决赛。</p>
      <MiButton v-if="rows.length" variant="text" wide icon="target" @click="focusCard()">返回晋级路线</MiButton>
    </section>
  </div>
</template>

<style scoped>
.sim { margin: 0 var(--page-margin) var(--card-gap); display: grid; grid-template-columns: minmax(0,1fr); gap: 12px; align-items: start; }
.panel, article { background: var(--card); border-radius: var(--r-card); padding: 14px; min-width: 0; }
.panel, .path { display: grid; gap: 12px; }
.panel { scroll-margin-top: 80px; }
header, .focus, .champion, .actions, .history { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
h2 { font-size: var(--t-main); font-weight: var(--w-bold); }
header .tag, header small { margin-left: auto; }
.muted, small, .focus span { font-size: var(--t-footnote1); color: var(--summary); line-height: 1.5; }
.focus select { font-size: max(16px,var(--t-body2)); border: 0; border-radius: 10px; padding: 9px; background: var(--field); min-height: 44px; min-width: 0; flex: 1 1 120px; width: 100%; text-overflow: ellipsis; }
.history button { padding: 7px 10px; font-size: var(--t-footnote1); color: var(--primary-text); background: var(--field); border-radius: 8px; overflow-wrap: anywhere; }
.path { overflow-wrap: anywhere; grid-template-columns: minmax(0,1fr); font-size: var(--t-body2); }
.rival { display: grid; gap: 4px; border-radius: 12px; padding: 12px; color: var(--on-tint); background: var(--tint); }
.rival small { color: inherit; }
.rival strong, .finish { font-size: var(--t-body1); }
.branch { display: grid; grid-template-columns: auto minmax(0,1fr); gap: 12px; align-items: baseline; }
.branch > span { color: var(--primary-text); font-weight: var(--w-bold); }
.branch p { margin-top: 3px; color: var(--summary); line-height: 1.55; }
.champion { border-top: 1px solid var(--field); padding-top: 12px; color: var(--primary-text); font-weight: var(--w-bold); }
.step { border-top: 1px solid var(--field); padding-top: 6px; }
.jump { min-height: 36px; display: flex; align-items: center; justify-content: space-between; width: 100%; font-weight: var(--w-bold); color: var(--primary-text); }
.quick { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 8px; }
.quick button { color: var(--on-tint); background: var(--tint); border-radius: 12px; min-height: 44px; text-align: center; padding: 8px; overflow-wrap: anywhere; }
.actions { position: sticky; z-index: 2; top: calc(var(--appbar-h) + var(--safe-top) + 66px); box-shadow: 0 1px 6px #00000008; padding: 2px 8px; background: var(--card); border-radius: var(--r-card); font-size: var(--t-body2); gap: 2px; }
.actions span { margin-right: auto; padding: 0 4px; }
.actions button { color: var(--primary-text); min-height: 44px; padding: 4px 8px; }
.actions button:disabled { color: var(--summary); opacity: .65; }
h3 { padding: 16px 5px 8px; font-size: var(--t-body2); color: var(--section); font-weight: var(--w-bold); }
h3 small { margin-left: 8px; font-weight: 400; }
.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%,186px),1fr)); gap: 10px; }
article { display: grid; grid-template-columns: minmax(0,1fr); gap: 5px; padding: 12px; scroll-margin-block: 100px; }
article:focus, .panel:focus { outline: 2px solid var(--primary); outline-offset: 2px; }
article.tracked { box-shadow: inset 0 0 0 1.5px var(--primary); }
article header { font-size: var(--t-body2); margin-bottom: 4px; }
.choice { display: flex; align-items: center; gap: 6px; padding: 8px 10px; width: 100%; min-height: 44px; border-radius: 10px; font-size: var(--t-body2); background: var(--field); }
.choice span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.choice.mine { font-weight: var(--w-bold); color: var(--primary-text); }
.choice:disabled { color: var(--summary); }
.choice.chosen { color: var(--on-primary); background: var(--primary-fill); font-weight: var(--w-bold); }
.board { min-width: 0; }
@container scaffold (max-width: 365px) {
  .actions button { font-size: var(--t-footnote1); padding: 4px 5px; }
  .actions { padding: 2px 5px; }
}
.board > .muted { margin: 12px 4px; }
@container scaffold (min-width: 840px) {
  .return-path { display: none; }
  .sim { grid-template-columns: minmax(268px,30%) minmax(0,1fr); gap: 18px; }
  .panel { position: sticky; top: calc(var(--safe-top) + var(--appbar-h) + 72px); max-height: calc(100dvh - var(--safe-top) - var(--appbar-h) - 100px); overflow: auto; }
  .actions { padding: 4px 14px; gap: 10px; }
}
</style>
