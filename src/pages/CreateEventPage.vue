<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { scheduleNames } from '../lib/format';
import { tournamentTemplates } from '../lib/tournament-templates';
import { createEvent } from '../stores/event';
import { busy } from '../stores/feedback';
import type { TournamentConfig } from '../types';
import Card from '../ui/Card.vue';
import Dropdown from '../ui/Dropdown.vue';
import MiButton from '../ui/MiButton.vue';
import Scaffold from '../ui/Scaffold.vue';
import SmallTitle from '../ui/SmallTitle.vue';
import SwitchCell from '../ui/SwitchCell.vue';
import TextField from '../ui/TextField.vue';

const initialTemplate = tournamentTemplates[0];
type TemplateId = typeof tournamentTemplates[number]['value'];
const selectedTemplate = ref<TemplateId | '' | null>(initialTemplate.value);
const templateOptions = tournamentTemplates.map(({ value, label, summary }) => ({ value, label, summary }));
const form = reactive({ name: '', countdownSeconds: 5 });
const config = reactive<TournamentConfig>({ ...initialTemplate.rules, matchMode: 'naruto', bpEnabled: true });
watch(selectedTemplate, value => {
  const template = tournamentTemplates.find(item => item.value === value);
  if (template) Object.assign(config, template.rules);
});

const manual = computed(() => config.matchMode === 'manual');
const knockout = computed(() => config.schedule === 'single' || config.schedule === 'double');
const entrantOptions: { value: TournamentConfig['entrantType']; label: string }[] = [{ value: 'solo', label: '个人' }, { value: 'team', label: '团队' }];
const matchOptions: { value: TournamentConfig['matchMode']; label: string }[] = [{ value: 'naruto', label: '火影房间' }, { value: 'manual', label: '线下独立录分' }];
const schedules: { value: TournamentConfig['schedule']; label: string; summary?: string }[] = [
  { value: 'single', label: scheduleNames.single }, { value: 'double', label: scheduleNames.double },
  { value: 'round_robin', label: scheduleNames.round_robin }, { value: 'custom', label: scheduleNames.custom, summary: '由裁判逐轮安排对阵' },
];
const scheduleOptions = computed(() => manual.value ? schedules : schedules.filter(option => option.value !== 'custom'));
const bestOfOptions = [1, 3, 5, 7, 9].map(value => ({ value, label: `BO${value}` }));
watch(() => config.matchMode, mode => {
  if (mode === 'naruto' && config.schedule === 'custom') config.schedule = 'single';
});
function updateEntrantType(value: TournamentConfig['entrantType'] | '' | null) {
  if (!value || value === config.entrantType) return;
  config.entrantType = value;
  config.rosterSize = value === 'solo' ? 1 : 4;
  config.lineupSize = config.rosterSize;
}
const validSize = computed(() => config.entrantType === 'solo' || Number.isInteger(Number(config.rosterSize))
  && Number(config.rosterSize) >= 1 && Number(config.rosterSize) <= 8
  && (manual.value || Number.isInteger(Number(config.lineupSize)) && Number(config.lineupSize) >= 1 && Number(config.lineupSize) <= Number(config.rosterSize)));
const canSubmit = computed(() => form.name.trim() && validSize.value);
function submit() {
  if (!canSubmit.value || busy.value) return;
  const name = form.name.trim();
  const rosterSize = config.entrantType === 'solo' ? 1 : Number(config.rosterSize);
  void createEvent({ name, countdownSeconds: manual.value ? 0 : Number(form.countdownSeconds), tournament: {
    ...config,
    rosterSize,
    lineupSize: config.entrantType === 'solo' || manual.value ? rosterSize : Number(config.lineupSize),
    bpEnabled: !manual.value && config.bpEnabled,
    finalBestOf: knockout.value ? config.finalBestOf : config.regularBestOf,
    thirdPlace: config.schedule === 'single' && config.thirdPlace,
  } });
}
</script>

<template>
  <Scaffold title="创建赛事" backable :bottom-inset="false">
    <form @submit.prevent="submit">
      <Card><Dropdown v-model="selectedTemplate" title="赛事模板" :options="templateOptions" /></Card>
      <Card pad class="fields">
        <TextField v-model="form.name" label="赛事名称" required maxlength="80" />
        <TextField v-if="!manual" v-model.number="form.countdownSeconds" label="开赛倒计时（秒）" type="number" min="0" max="15" required inputmode="numeric"
          help="裁判授权开赛后，房主手机等待这么久再点击开始，0–15 秒" />
      </Card>
      <SmallTitle text="赛制与执行方式" />
      <Card>
        <Dropdown :model-value="config.entrantType" title="参赛单位" :options="entrantOptions" @update:model-value="updateEntrantType" />
        <Dropdown v-model="config.matchMode" title="执行方式" :options="matchOptions" />
        <Dropdown v-model="config.schedule" title="赛程" :options="scheduleOptions" />
        <SwitchCell v-if="config.schedule === 'single'" v-model="config.thirdPlace" title="安排季军赛" summary="由两场半决赛的负者争夺" />
      </Card>
      <template v-if="config.entrantType === 'team'">
        <SmallTitle text="队伍人数" />
        <Card pad class="fields">
          <TextField v-model="config.rosterSize" label="每队登记人数" type="number" min="1" max="8" required inputmode="numeric" />
          <TextField v-if="!manual" v-model="config.lineupSize" label="每场出场人数" type="number" min="1" :max="Number(config.rosterSize) || 8" required inputmode="numeric" />
        </Card>
      </template>
      <SmallTitle text="火影对局" />
      <Card>
        <Dropdown v-model="config.regularBestOf" :title="knockout ? '普通场个人对决' : '个人对决'" :options="bestOfOptions" />
        <Dropdown v-if="knockout" v-model="config.finalBestOf" title="决赛个人对决" :options="bestOfOptions" />
        <SwitchCell v-if="!manual" v-model="config.bpEnabled" title="启用忍者 BP" summary="由选手完成禁选及秘卷、通灵配置" />
      </Card>
      <p class="note">{{ manual ? '裁判可直接登记线下参赛者，在赛程中按场录入比分。' : '选手使用加入码报名。裁判核对名单和规则后封盘，房主设备负责取码与执行开赛。' }}</p>
      <div class="actions"><MiButton type="submit" variant="primary" wide :disabled="busy || !canSubmit" :loading="busy">创建赛事房间</MiButton></div>
    </form>
  </Scaffold>
</template>

<style scoped>
.fields { display: grid; gap: 12px; }
.note { font-size: var(--t-footnote1); color: var(--summary); line-height: 1.6; padding: 0 28px 16px; }
.actions { margin: 0 var(--page-margin) var(--card-gap); }
</style>
