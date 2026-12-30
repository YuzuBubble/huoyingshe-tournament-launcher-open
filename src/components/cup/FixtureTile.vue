<script setup lang="ts">
import { computed } from 'vue';
import type { CupTeamMatch } from '../../cup-types';
import { bracketName, sourceLabel } from '../../lib/format';
import { push } from '../../nav/navigator';
import { snapshot } from '../../stores/event';
import { cup, teamName } from '../../stores/round';
import Tag from '../../ui/Tag.vue';
import { fixtureScores, fixtureState, fixtureTime } from './schedule-fixture';

const props = defineProps<{ item: CupTeamMatch; showKind?: boolean; destination?: string; names?: string[] }>();
const config = computed(() => snapshot.value?.event.tournament);
const manual = computed(() => config.value?.matchMode === 'manual');
const tone = computed(() => props.item.status === 'disputed' ? 'error'
  : ['active', 'lineups'].includes(props.item.status) ? 'success'
  : ['awaiting_confirmation', 'external'].includes(props.item.status) ? 'warning' : 'default');
const scores = computed(() => fixtureScores(props.item, config.value?.entrantType === 'solo', snapshot.value?.matches ?? []));
</script>

<template>
  <button type="button" class="match cup-bracket-row squircle pressable" :class="{ current: item.id === cup?.currentTeamMatchId, skipped: item.status === 'skipped' }"
    @click="push('team-match', { id: item.id })">
    <span class="match-head">
      <span class="code mono">{{ item.code }}</span>
      <Tag v-if="item.room" tone="primary">{{ item.room }} 场</Tag>
      <Tag v-if="item.id === cup?.currentTeamMatchId" tone="solid">当前</Tag>
      <span v-if="showKind" class="kind">{{ bracketName(item.bracket) }}</span>
      <Tag :tone="tone">{{ fixtureState(item, manual) }}</Tag>
    </span>
    <span v-if="item.scheduledAt" class="foot">{{ fixtureTime.format(item.scheduledAt) }}</span>
    <span v-for="(id, side) in item.teams" :key="side" class="slot" :class="{ winner: !!id && id === item.winnerId, pending: !id }">
      <span class="slot-name">{{ names?.[side] || (id ? teamName(id) : sourceLabel(item.sources[side], cup?.teamMatches ?? [])) }}</span>
      <b v-if="id && id === item.winnerId">{{ item.status === 'bye' ? '轮空' : '胜' }}</b>
      <span v-if="scores" class="score tabular">{{ scores[side] }}</span>
    </span>
    <span v-if="destination" class="foot direction">{{ destination }}</span>
    <span v-if="item.bracket === 'reset'" class="foot">败者组冠军赢下总决赛首场后进行</span>
    <span v-if="item.status === 'disputed'" class="foot error">赛果冻结：{{ item.dispute }}</span>
  </button>
</template>

<style scoped>
.match { display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; padding: 12px; border-radius: var(--r-card); background: var(--card);
  text-align: left; width: 100%; min-width: 0; scroll-margin-bottom: calc(var(--dock-space) + var(--safe-bottom) + 8px); }
.match.current { box-shadow: inset 0 0 0 2px var(--primary); }
.match.skipped { opacity: .55; }
.match-head { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 8px; margin-bottom: 4px; }
.code { font-size: var(--t-footnote1); font-weight: var(--w-bold); color: var(--summary); }
.kind { font-size: var(--t-footnote1); color: var(--summary); }
.match-head :deep(.tag:last-child) { margin-left: auto; }
.slot { display: flex; align-items: center; gap: 8px; min-height: 34px; padding: 6px 10px; border-radius: 10px; background: var(--field); }
.slot-name { flex: 1; min-width: 0; font-size: var(--t-body2); overflow-wrap: break-word; overflow-wrap: anywhere; }
.slot.pending .slot-name { color: var(--field-label); }
.slot.winner { background: var(--success-container); }
.slot.winner .slot-name { font-weight: var(--w-bold); }
.slot b { font-size: var(--t-footnote2); color: var(--on-success-container); white-space: nowrap; }
.score { min-width: 2ch; font-size: var(--t-body2); font-weight: var(--w-bold); text-align: end; white-space: nowrap; }
.foot { font-size: var(--t-footnote1); color: var(--summary); line-height: 1.5; padding-top: 4px; overflow-wrap: break-word; overflow-wrap: anywhere; }
.direction { color: var(--primary-text); font-weight: var(--w-medium); }
.foot.error { color: var(--error-text); }
</style>
