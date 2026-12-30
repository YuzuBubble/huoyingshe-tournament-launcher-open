<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue';
import { desktop } from '../../stores/appearance';
import { snapshot } from '../../stores/event';
import { cup, teamName } from '../../stores/round';
import { known, project, routeLabel, routes } from './schedule-model';
import FixtureTile from './FixtureTile.vue';

const entries = computed(() => cup.value && project(cup.value).byId);
const links = computed(() => routes(entries.value ?? new Map()));
function names(id: string) {
  return entries.value?.get(id)?.sides.map(side => known(side) ? teamName(known(side)) : '');
}
const sections = computed(() => {
  const matches = cup.value?.teamMatches ?? [];
  const byStage = (bracket: string) => {
    const stages = [...new Set(matches.filter(item => item.bracket === bracket).map(item => item.stage))].sort((a, b) => a - b);
    return stages.map(stage => ({ stage, matches: matches.filter(item => item.bracket === bracket && item.stage === stage).sort((a, b) => a.index - b.index) }));
  };
  return [
    { key: 'upper', title: snapshot.value?.event.tournament?.schedule === 'single' ? '淘汰轮次' : '胜者组', rounds: byStage('upper') },
    { key: 'lower', title: '败者组', rounds: byStage('lower') },
    { key: 'final', title: '决赛', rounds: [{ stage: 0, matches: matches.filter(item => ['bronze', 'final', 'reset'].includes(item.bracket)) }] },
  ].filter(section => section.rounds.some(round => round.matches.length));
});

const controlId = useId();
const selectedRound = ref('');
watch(() => snapshot.value?.event.id, () => { selectedRound.value = ''; });
const roundKey = (section: string, stage: number) => `${section}:${stage}`;
const roundCount = computed(() => sections.value.reduce((count, section) => count + section.rounds.length, 0));
const visibleSections = computed(() => {
  if (desktop.value || !selectedRound.value) return sections.value;
  return sections.value.map(section => ({ ...section, rounds: section.rounds
    .filter(round => roundKey(section.key, round.stage) === selectedRound.value) }))
    .filter(section => section.rounds.length);
});
</script>

<template>
  <div class="bracket">
    <div v-if="!desktop && roundCount > 1" class="round-picker">
      <label :for="controlId">查看签表轮次</label>
      <select :id="controlId" v-model="selectedRound">
        <option value="">全部轮次</option>
        <template v-for="section in sections" :key="section.key">
          <option v-for="round in section.rounds" :key="roundKey(section.key, round.stage)" :value="roundKey(section.key, round.stage)">
            {{ section.title }}{{ section.key === 'final' ? '' : ` · 第 ${round.stage} 轮` }}
          </option>
        </template>
      </select>
    </div>
    <section v-for="section in visibleSections" :key="section.key" class="section">
      <h3 class="section-title">{{ section.title }}</h3>
      <div class="rounds" :data-no-swipe-back="desktop ? '' : undefined">
        <div v-for="round in section.rounds" :key="round.stage" class="round">
          <h4 v-if="section.key !== 'final'" class="round-label">第 {{ round.stage }} 轮 <span>{{ round.matches.length }} 场</span></h4>
          <FixtureTile v-for="item in round.matches" :key="item.id" :item="item" :show-kind="section.key === 'final'" :destination="routeLabel(item, links)" :names="names(item.id)" />
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.bracket { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; margin-bottom: var(--card-gap); }
.section, .rounds, .round { min-width: 0; }
.round-picker { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; margin: 0 var(--page-margin); }
.round-picker label { color: var(--summary); font-size: var(--t-body2); }
.round-picker select { flex: 1 1 140px; width: 100%; min-width: 0; min-height: 44px; padding: 8px 12px; border: 0;
  border-radius: var(--r-field); background: var(--field); color: var(--on-surface); font-size: max(16px, var(--t-body2)); }
.section-title { font-size: var(--t-body2); font-weight: var(--w-bold); color: var(--section); padding: 8px 28px; }
.rounds { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; padding: 0 var(--page-margin) 4px; }
.round { display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; gap: 10px; }
.round-label { display: flex; justify-content: space-between; align-items: center; margin: 0; font-size: var(--t-footnote1); font-weight: var(--w-medium); color: var(--summary); padding: 0 4px; }
[data-layout="desktop"] .rounds { display: flex; gap: 12px; overflow-x: auto; scroll-snap-type: x proximity; scrollbar-width: thin; overscroll-behavior-x: contain; }
[data-layout="desktop"] .round + .round .round-label::before { content: '→'; margin-right: 6px; color: var(--primary-text); }
[data-layout="desktop"] .round-label span { margin-left: auto; }
[data-layout="desktop"] .round { flex: 1 0 224px; max-width: 340px; scroll-snap-align: start; }
</style>
