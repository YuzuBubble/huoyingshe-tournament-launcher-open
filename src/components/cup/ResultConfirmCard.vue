<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { CupTeam } from '../../cup-types';
import { action, connected } from '../../stores/event';
import { busy } from '../../stores/feedback';
import { currentTeamMatch, currentTeams, independentStaff, paused, staff, teamName } from '../../stores/round';
import { user } from '../../stores/session';
import Banner from '../../ui/Banner.vue';
import Card from '../../ui/Card.vue';
import Dropdown from '../../ui/Dropdown.vue';
import MiButton from '../../ui/MiButton.vue';
import SmallTitle from '../../ui/SmallTitle.vue';
import Tag from '../../ui/Tag.vue';
import TextField from '../../ui/TextField.vue';

// Check first, then advance: the bracket moves only once both captains confirm (or an independent referee confirms
// with a written basis). A dispute freezes the match until a referee records a review and sends it back to both.
const current = computed(() => currentTeamMatch.value);
const enabled = computed(() => ['awaiting_confirmation', 'disputed'].includes(current.value?.status || ''));
const available = computed(() => !busy.value && connected.value);
const canManage = (team: CupTeam) => independentStaff.value || team.captainId === user.value?.id;
const canConfirm = (team: CupTeam) => team.captainId === user.value?.id || independentStaff.value;
const proxy = (team: CupTeam) => team.captainId !== user.value?.id;
const reason = ref(''); const resolutionWinner = ref(''); const resolutionReason = ref('');
watch(() => current.value?.id, () => { reason.value = ''; resolutionReason.value = ''; resolutionWinner.value = ''; });
const resolutionOptions = computed(() => [{ value: '', label: `维持原判：${teamName(current.value?.winnerId)}` }, ...currentTeams.value.map(team => ({ value: team.id, label: team.name }))]);
function confirm(team: CupTeam) {
  void action('cup-confirm-result', { teamMatchId: current.value?.id, teamId: team.id, ...(proxy(team) ? { reason: reason.value.trim() } : {}) });
}
function dispute(team: CupTeam) { void action('cup-dispute-result', { teamMatchId: current.value?.id, teamId: team.id, reason: reason.value.trim() }); }
function resolve() {
  void action('cup-resolve-dispute', { teamMatchId: current.value?.id, reason: resolutionReason.value.trim(), ...(resolutionWinner.value ? { winnerTeamId: resolutionWinner.value } : {}) });
}
</script>

<template>
  <template v-if="current && enabled">
    <SmallTitle text="先复核，再晋级" />
    <Card class="result">
      <h2 class="title">队际赛果：{{ teamName(current.winnerId) }}胜</h2>
      <p class="note">双方队长确认后才更新双败签表。有异议时冻结本场，由裁判记录复核结论。</p>
      <Banner v-if="current.dispute" tone="error" title="异议">{{ current.dispute }}</Banner>
      <Banner v-if="current.resolution" tone="info" title="裁判复核">{{ current.resolution }}</Banner>
      <div v-if="currentTeams.some(canManage)" class="pad">
        <TextField v-model="reason" multiline :rows="2" maxlength="800" :label="staff ? '代确认依据或异议说明' : '异议说明（确认无误时无需填写）'"
          help="填写核验记录、争议事实或证据位置" />
      </div>
      <div class="sides">
        <div v-for="team in currentTeams" :key="team.id" class="side">
          <div class="side-head"><strong>{{ team.name }}</strong><Tag :tone="current.confirmations.includes(team.id) ? 'success' : 'default'">{{ current.confirmations.includes(team.id) ? '已确认' : '待确认' }}</Tag></div>
          <template v-if="canManage(team)">
            <MiButton v-if="canConfirm(team)" variant="primary" :disabled="!available || paused || current.status !== 'awaiting_confirmation' || current.confirmations.includes(team.id) || (proxy(team) && reason.trim().length < 2)"
              @click="confirm(team)">{{ proxy(team) ? '代确认赛果' : '确认本队赛果无误' }}</MiButton>
            <MiButton variant="danger" :disabled="!available || current.status !== 'awaiting_confirmation' || reason.trim().length < 2" @click="dispute(team)">提出异议，冻结晋级</MiButton>
          </template>
        </div>
      </div>
      <p v-if="staff && !independentStaff" class="note">本场有你所在的队伍，请由其他裁判执行代确认和复核。</p>
    </Card>
    <form v-if="independentStaff && current.status === 'disputed'" @submit.prevent="resolve">
      <SmallTitle text="裁判复核" />
      <Card>
        <div class="pad"><TextField v-model="resolutionReason" multiline :rows="3" label="处理结论及依据" required minlength="2" maxlength="800" help="记录复核结论和证据位置，随后重新交双方确认" /></div>
        <Dropdown v-model="resolutionWinner" title="复核后的队际胜者" :options="resolutionOptions" />
        <div class="pad"><MiButton type="submit" variant="primary" wide :disabled="!available || resolutionReason.trim().length < 2">保存裁决，重新交双方确认</MiButton></div>
      </Card>
    </form>
  </template>
</template>

<style scoped>
.result { padding-bottom: 8px; }
.title { font-size: var(--t-title4); font-weight: var(--w-bold); padding: 16px 16px 4px; }
.note { font-size: var(--t-footnote1); color: var(--summary); line-height: 1.6; padding: 4px 16px 12px; }
.result :deep(.banner) { margin: 0 16px 12px; }
.pad { padding: 0 16px 12px; }
.sides { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; padding: 0 16px 8px; }
.side { display: grid; gap: 10px; padding: 12px; border-radius: 12px; background: var(--field); min-width: 0; }
.side-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.side-head strong { font-size: var(--t-main); overflow-wrap: anywhere; }
</style>
