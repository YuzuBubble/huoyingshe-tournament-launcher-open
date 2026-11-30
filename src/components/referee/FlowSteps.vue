<script setup lang="ts">
import { computed } from 'vue';
import { snapshot } from '../../stores/event';
import { bothReady, round } from '../../stores/round';
import Icon from '../../ui/Icon.vue';

// Where this round stands, in the order the referee works it. Each step reads the server's state; none is inferred.
const steps = computed(() => {
  const value = round.value;
  const prep = snapshot.value?.roundPreparation;
  const list = [{ key: 'ready', label: '双方准备', done: bothReady.value }];
  if (snapshot.value?.cupRules) list.push({ key: 'prep', label: snapshot.value?.bpConfig ? '选手 BP' : '禁选与阵容', done: snapshot.value?.bpConfig ? snapshot.value.bp?.status === 'complete' : !!prep?.confirmedAt });
  list.push(
    { key: 'invite', label: '取码入房', done: !!value?.invite || !!value?.seatedConfirmed },
    { key: 'seated', label: '确认入席', done: !!value?.seatedConfirmed },
    { key: 'start', label: '开赛', done: !!value?.startedAt },
    { key: 'end', label: '比赛结束', done: !!value?.endedAt },
    { key: 'settle', label: '录分与清场', done: !!value?.resultRecorded && !!value?.clearConfirmed },
  );
  const current = list.findIndex(step => !step.done);
  return list.map((step, index) => ({ ...step, current: index === current }));
});
</script>

<template>
  <ol class="steps" aria-label="本局流程">
    <li v-for="(step, index) in steps" :key="step.key" class="step" :class="{ done: step.done, current: step.current }" :aria-current="step.current ? 'step' : undefined">
      <span class="dot"><Icon v-if="step.done" name="check" :size="14" :stroke="2.6" /><template v-else>{{ index + 1 }}</template></span>
      <span class="label">{{ step.label }}</span>
    </li>
  </ol>
</template>

<style scoped>
.steps { list-style: none; display: flex; gap: 0; overflow-x: auto; padding: 14px 4px 12px; scrollbar-width: none; }
.steps::-webkit-scrollbar { display: none; }
.step { flex: 1 0 auto; min-width: 46px; display: grid; justify-items: center; gap: 6px; position: relative; text-align: center; }
.step + .step::before { content: ""; position: absolute; top: 12px; right: calc(50% + 16px); width: calc(100% - 32px); height: 2px; border-radius: 1px; background: var(--field); }
.step.done + .step::before { background: var(--primary); }
.dot { display: grid; place-items: center; width: 26px; height: 26px; border-radius: 50%; background: var(--field); color: var(--field-label); font-size: var(--t-footnote1); font-weight: var(--w-bold); }
.done .dot { background: var(--primary); color: var(--on-primary); }
.current .dot { background: var(--tint); color: var(--on-tint); box-shadow: 0 0 0 2px var(--primary); }
.label { font-size: var(--t-footnote2); color: var(--summary); white-space: nowrap; }
.current .label { color: var(--on-surface); font-weight: var(--w-bold); }
</style>
