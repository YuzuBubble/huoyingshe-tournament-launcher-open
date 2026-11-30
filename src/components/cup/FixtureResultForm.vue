<script setup lang="ts">
import { computed, ref } from 'vue';
import type { CupTeamMatch } from '../../cup-types';
import { action } from '../../stores/event';
import { active, teamName } from '../../stores/round';
import Card from '../../ui/Card.vue';
import MiButton from '../../ui/MiButton.vue';
import SmallTitle from '../../ui/SmallTitle.vue';
import TextField from '../../ui/TextField.vue';

const props = defineProps<{ fixture: CupTeamMatch; allowDraw: boolean }>();
const left = ref<string | number | null>('');
const right = ref<string | number | null>('');
const reason = ref<string | number | null>('');
const external = computed(() => props.fixture.status === 'external');
const note = computed(() => String(reason.value ?? '').trim());
const scores = computed<[number, number] | null>(() => {
  const a = String(left.value ?? '').trim();
  const b = String(right.value ?? '').trim();
  return /^\d{1,4}$/.test(a) && /^\d{1,4}$/.test(b) ? [Number(a), Number(b)] : null;
});
const invalidTie = computed(() => !props.allowDraw && scores.value && scores.value[0] === scores.value[1]);
const invalidNote = computed(() => note.value.length === 1 || note.value.length > 800);
const canSubmit = computed(() => active.value && !!scores.value && !invalidTie.value && !invalidNote.value
  && (!external.value || note.value.length >= 2));

async function submit() {
  if (!canSubmit.value || !scores.value) return;
  await action('cup-record-result', { teamMatchId: props.fixture.id, expectedTeamIds: props.fixture.teams, scores: scores.value, ...(note.value ? { reason: note.value } : {}) });
}
</script>

<template>
  <SmallTitle :text="external ? '回填外部赛果' : '裁判录分'" />
  <Card pad>
    <form class="result-form" @submit.prevent="submit">
      <div class="score-fields">
        <TextField v-model="left" :label="`${teamName(fixture.teams[0])} 比分`" inputmode="numeric" maxlength="4" required :disabled="!active" />
        <TextField v-model="right" :label="`${teamName(fixture.teams[1])} 比分`" inputmode="numeric" maxlength="4" required :disabled="!active" />
      </div>
      <p v-if="invalidTie" class="error" role="alert">本场需分出胜负，请填写不同比分。</p>
      <TextField v-model="reason" :label="external ? '外部赛果依据' : '说明（选填）'" :required="external" maxlength="800"
        :help="external ? '填写赛果记录、对战截图位置或裁决说明。' : undefined"
        :error="invalidNote ? '请填写 2–800 个字符。' : undefined" :disabled="!active" />
      <p class="helper">比分为 0–9999 的整数。确认后即结算本场赛果。</p>
      <MiButton type="submit" variant="primary" wide :disabled="!canSubmit">{{ external ? '确认回填赛果' : '确认录入比分' }}</MiButton>
    </form>
  </Card>
</template>

<style scoped>
.result-form, .score-fields { display: grid; gap: 10px; }
.score-fields { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.helper, .error { font-size: var(--t-footnote1); line-height: 1.5; }
.helper { color: var(--summary); }
.error { color: var(--error-text); }
</style>
