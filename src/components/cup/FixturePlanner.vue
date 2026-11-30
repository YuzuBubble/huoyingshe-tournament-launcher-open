<script setup lang="ts">
import { computed, ref, useId } from 'vue';
import { action, snapshot } from '../../stores/event';
import { active, cup } from '../../stores/round';
import Card from '../../ui/Card.vue';
import Dialog from '../../ui/Dialog.vue';
import MiButton from '../../ui/MiButton.vue';
import SmallTitle from '../../ui/SmallTitle.vue';
import TextField from '../../ui/TextField.vue';

const first = ref('');
const second = ref('');
const stage = ref<string | number | null>(1);
const finishOpen = ref(false);
const firstId = useId();
const secondId = useId();
const entrants = computed(() => [...(cup.value?.teams ?? [])].sort((a, b) => a.seed - b.seed));
const entrantLabel = computed(() => snapshot.value?.event.tournament?.entrantType === 'solo' ? '选手' : '队伍');
const validStage = computed(() => /^[1-9]\d{0,2}$/.test(String(stage.value ?? '')));
const canAdd = computed(() => active.value && first.value && second.value && first.value !== second.value
  && entrants.value.some(team => team.id === first.value) && entrants.value.some(team => team.id === second.value) && validStage.value);
const canFinish = computed(() => active.value && !!cup.value?.teamMatches.length && cup.value.teamMatches.every(item => item.status === 'complete'));

async function addFixture() {
  if (!canAdd.value) return;
  if (await action('cup-add-fixture', { teamIds: [first.value, second.value], stage: Number(stage.value) })) {
    first.value = '';
    second.value = '';
  }
}

async function finish() {
  if (canFinish.value && await action('cup-finish-custom')) finishOpen.value = false;
}
</script>

<template>
  <SmallTitle text="编排对阵" />
  <Card pad>
    <form class="planner" @submit.prevent="addFixture">
      <div class="entrants">
        <div class="entrant-field">
          <label :for="firstId">{{ entrantLabel }} A</label>
          <select :id="firstId" v-model="first" required :disabled="!active">
            <option disabled value="">选择参赛方</option>
            <option v-for="team in entrants" :key="team.id" :value="team.id" :disabled="team.id === second">{{ team.name }}</option>
          </select>
        </div>
        <div class="entrant-field">
          <label :for="secondId">{{ entrantLabel }} B</label>
          <select :id="secondId" v-model="second" required :disabled="!active">
            <option disabled value="">选择参赛方</option>
            <option v-for="team in entrants" :key="team.id" :value="team.id" :disabled="team.id === first">{{ team.name }}</option>
          </select>
        </div>
      </div>
      <TextField v-model="stage" label="轮次" type="number" inputmode="numeric" min="1" max="999" step="1" required :disabled="!active" />
      <MiButton type="submit" variant="primary" wide :disabled="!canAdd">添加对阵</MiButton>
      <MiButton v-if="canFinish" wide @click="finishOpen = true">结束自定义赛程</MiButton>
    </form>
  </Card>
  <Dialog v-model:open="finishOpen" title="结束自定义赛程" summary="确认后将结算赛事，停止添加和录入对阵。">
    <template #actions>
      <MiButton @click="finishOpen = false">返回</MiButton>
      <MiButton variant="primary" :disabled="!canFinish" @click="finish">确认结束</MiButton>
    </template>
  </Dialog>
</template>

<style scoped>
.planner { display: grid; gap: 12px; }
.entrants { display: grid; gap: 10px; grid-template-columns: repeat(2, minmax(0, 1fr)); }
.entrant-field { display: grid; gap: 6px; min-width: 0; color: var(--summary); font-size: var(--t-body2); }
.entrants select { min-height: 48px; width: 100%; padding: 0 10px; border: 0; border-radius: var(--r-field); background: var(--field); color: var(--on-surface); font-size: max(16px, var(--t-body2)); }
</style>
