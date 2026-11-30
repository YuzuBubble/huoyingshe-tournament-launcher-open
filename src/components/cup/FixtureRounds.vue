<script setup lang="ts">
import { computed, ref, useId } from 'vue';
import { cup } from '../../stores/round';
import FixtureTile from './FixtureTile.vue';
import { readyFixture } from './schedule-fixture';

const chosenStage = ref<number>();
const stageId = useId();
const matches = computed(() => cup.value?.teamMatches ?? []);
const stages = computed(() => [...new Set(matches.value.map(item => item.stage))].sort((a, b) => a - b));
const stage = computed(() => {
  if (chosenStage.value !== undefined && stages.value.includes(chosenStage.value)) return chosenStage.value;
  const current = matches.value.find(item => item.id === cup.value?.currentTeamMatchId);
  return current?.stage ?? matches.value.find(readyFixture)?.stage ?? stages.value[0];
});
const visible = computed(() => matches.value.filter(item => item.stage === stage.value).sort((a, b) => a.index - b.index));
function choose(event: Event) { chosenStage.value = Number((event.target as HTMLSelectElement).value); }
</script>

<template>
  <div class="fixture-rounds">
    <div v-if="stages.length > 1" class="stage-filter">
      <label :for="stageId">查看轮次</label>
      <select :id="stageId" :value="stage" @change="choose">
        <option v-for="item in stages" :key="item" :value="item">第 {{ item }} 轮</option>
      </select>
    </div>
    <div class="fixture-grid">
      <FixtureTile v-for="item in visible" :key="item.id" :item="item" />
    </div>
  </div>
</template>

<style scoped>
.fixture-rounds { display: grid; gap: 10px; padding: 0 var(--page-margin) var(--card-gap); }
.stage-filter { display: flex; align-items: center; gap: 12px; color: var(--summary); font-size: var(--t-body2); }
select { min-height: 42px; max-width: 100%; padding: 8px 12px; border: 0; border-radius: var(--r-field); background: var(--field); color: var(--on-surface); font-size: max(16px, var(--t-body2)); }
.fixture-grid { display: grid; gap: 10px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 230px), 1fr)); }
</style>
