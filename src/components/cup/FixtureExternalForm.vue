<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { CupTeamMatch } from '../../cup-types';
import { action, connected, snapshot } from '../../stores/event';
import { busy } from '../../stores/feedback';
import { cup, paused } from '../../stores/round';
import Card from '../../ui/Card.vue';
import CheckCell from '../../ui/CheckCell.vue';
import Dialog from '../../ui/Dialog.vue';
import MiButton from '../../ui/MiButton.vue';
import TextField from '../../ui/TextField.vue';

const props = defineProps<{ fixture: CupTeamMatch; blockedReason?: string }>();
const open = ref(false);
const source = ref<string | number | null>('');
const reason = ref<string | number | null>('');
const cleared = ref(false);
const targetSource = computed(() => String(source.value ?? '').trim());
const moveReason = computed(() => String(reason.value ?? '').trim());
const available = computed(() => connected.value && !busy.value && !props.blockedReason);
const canSubmit = computed(() => available.value && targetSource.value.length >= 2 && targetSource.value.length <= 160
  && moveReason.value.length >= 2 && moveReason.value.length <= 800 && cleared.value);
const targetIdentity = computed(() => {
  const round = props.fixture.id === cup.value?.currentTeamMatchId ? snapshot.value?.round : null;
  return [snapshot.value?.event.id, props.fixture.id, ...props.fixture.teams, props.fixture.status, round?.id, round?.status].join(':');
});

watch(targetIdentity, () => { cleared.value = false; });
watch(open, value => { if (!value) cleared.value = false; });

async function move() {
  if (!canSubmit.value) return;
  if (await action('cup-move-external', { teamMatchId: props.fixture.id, expectedTeamIds: props.fixture.teams,
    source: targetSource.value, reason: moveReason.value, clearConfirmed: true })) {
    open.value = false;
  }
}
</script>

<template>
  <Card pad class="move-entry">
    <MiButton wide :disabled="!available" @click="open = true">转外部补赛</MiButton>
    <p v-if="blockedReason" class="helper">{{ blockedReason }}</p>
  </Card>
  <Dialog v-model:open="open" :title="`${fixture.code} 转外部补赛`" :dismissible="!busy"
    summary="场次会留在原签表。该场停止使用启动器的房间流程，补赛结束后由裁判回填比分。">
    <form class="move-form" @submit.prevent="move">
      <TextField v-model="source" label="外部场次来源" help="填写外部赛事名称与场次编号。" required minlength="2" maxlength="160" :disabled="!available" />
      <TextField v-model="reason" label="转出原因" multiline :rows="2" required minlength="2" maxlength="800" :disabled="!available" />
      <CheckCell v-model="cleared" title="已确认原对战尚未开始，或已结束并清场" :disabled="!available" />
      <p v-if="paused" class="helper">赛事仍会保持暂停，恢复后才能回填赛果。</p>
      <div class="buttons">
        <MiButton :disabled="busy" @click="open = false">取消</MiButton>
        <MiButton type="submit" variant="primary" :disabled="!canSubmit">确认转出</MiButton>
      </div>
    </form>
  </Dialog>
</template>

<style scoped>
.move-form, .move-entry { display: grid; gap: 10px; }
.buttons { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.helper { color: var(--summary); font-size: var(--t-footnote1); line-height: 1.5; }
</style>
