<script setup lang="ts">
import { computed, reactive, watch } from 'vue';
import { push } from '../nav/navigator';
import { action, connected, snapshot } from '../stores/event';
import { busy } from '../stores/feedback';
import { canOfficiate, cup, currentTeamMatch as teamMatch, independentStaff, match as duel, paused, playerName, round, soloEvent, teamName } from '../stores/round';
import Banner from '../ui/Banner.vue';
import Card from '../ui/Card.vue';
import Cell from '../ui/Cell.vue';
import CheckCell from '../ui/CheckCell.vue';
import Dropdown from '../ui/Dropdown.vue';
import EmptyState from '../ui/EmptyState.vue';
import MiButton from '../ui/MiButton.vue';
import Scaffold from '../ui/Scaffold.vue';
import SmallTitle from '../ui/SmallTitle.vue';
import Tag from '../ui/Tag.vue';
import TextField from '../ui/TextField.vue';

const available = computed(() => connected.value && !busy.value && snapshot.value?.event.status === 'active' && canOfficiate.value);
const canForfeitDuel = computed(() => teamMatch.value?.status === 'active' && duel.value?.status === 'active');
const canReplay = computed(() => canForfeitDuel.value && round.value?.endedAt != null && !round.value.resultRecorded);
const canForfeitTeam = computed(() => !!teamMatch.value && ['lineups', 'active'].includes(teamMatch.value.status));
const currentPlayers = computed(() => (duel.value?.players || []).filter((id): id is string => !!id));
const currentTeamIds = computed(() => (teamMatch.value?.teams || []).filter((id): id is string => !!id));
const usedRestarts = computed(() => Object.entries(teamMatch.value?.technicalRestarts || {}).filter(([, count]) => count > 0));
const externalFixtures = computed(() => cup.value?.teamMatches.filter(item => item.status === 'external') ?? []);
const submittedOrders = computed(() => currentTeamIds.value.filter(id => teamMatch.value?.orderSubmitted[id]).length);
const canReopenOrders = computed(() => {
  const fixture = teamMatch.value;
  if (!fixture || soloEvent.value || !submittedOrders.value || fixture.eliminated.some(side => side.length)) return false;
  if (fixture.status === 'lineups') return true;
  return canForfeitDuel.value && round.value?.number === 1 && round.value.startedAt == null
    && duel.value?.scores.every(score => score === 0) && !duel.value.games?.some(game => game.result === 'win');
});
const usesBp = computed(() => !!(snapshot.value?.bpConfig || snapshot.value?.roundPreparation));
const hasBpDraft = computed(() => {
  const current = snapshot.value;
  return !!((current?.bp && current.bp.status !== 'waiting_ready')
    || current?.roundPreparation?.sides.some(side => side.banSubmitted || side.lineupSubmitted));
});
const canResolveBp = computed(() => canForfeitDuel.value && !!round.value
  && (round.value.startedAt === null || round.value.endedAt !== null)
  && (hasBpDraft.value || round.value.startedAt !== null));
const canKeepBp = computed(() => snapshot.value?.bp?.status === 'complete' || snapshot.value?.roundPreparation?.confirmedAt != null);

const replay = reactive({ kind: 'draw' as 'draw' | 'technical' | 'server', playerId: '', reason: '', clear: false });
const orderReset = reactive({ reason: '', clear: false });
const bpRecovery = reactive({ mode: '' as 'keep' | 'redraft' | '' | null, reason: '', clear: false });
const personal = reactive({ loserId: '', reason: '', clear: false, confirmed: false });
const team = reactive({ loserId: '', reason: '', clear: false, confirmed: false });
const validReason = (value: string) => value.trim().length >= 2 && value.length <= 800;
const replayQuotaUsed = computed(() => replay.kind === 'technical' && !!teamMatch.value?.technicalRestarts?.[replay.playerId]);
const replayReady = computed(() => available.value && canReplay.value && validReason(replay.reason) && replay.clear
  && (replay.kind !== 'technical' || currentPlayers.value.includes(replay.playerId)) && !replayQuotaUsed.value);
const reopenReady = computed(() => available.value && canReopenOrders.value && validReason(orderReset.reason) && orderReset.clear);
const recoveryReady = computed(() => available.value && canResolveBp.value && validReason(bpRecovery.reason) && bpRecovery.clear
  && (bpRecovery.mode === 'redraft' || (bpRecovery.mode === 'keep' && canKeepBp.value)));
const personalReady = computed(() => available.value && canForfeitDuel.value && validReason(personal.reason) && personal.clear && personal.confirmed && currentPlayers.value.includes(personal.loserId));
const teamReady = computed(() => available.value && canForfeitTeam.value && validReason(team.reason) && team.clear && team.confirmed && currentTeamIds.value.includes(team.loserId));

// Any change of event, team match, duel or round wipes every form; a new target wipes its confirmations.
watch(() => [snapshot.value?.event.id, teamMatch.value?.id, duel.value?.id, round.value?.id].join(':'), () => {
  Object.assign(replay, { kind: 'draw', playerId: '', reason: '', clear: false });
  Object.assign(orderReset, { reason: '', clear: false });
  Object.assign(bpRecovery, { mode: '', reason: '', clear: false });
  Object.assign(personal, { loserId: '', reason: '', clear: false, confirmed: false });
  Object.assign(team, { loserId: '', reason: '', clear: false, confirmed: false });
});
watch(() => [replay.kind, replay.playerId], () => { replay.clear = false; });
watch(submittedOrders, () => { orderReset.clear = false; });
watch([() => bpRecovery.mode, () => !!round.value?.resultRecorded, () => round.value?.resultWinnerId], () => { bpRecovery.clear = false; });
watch(() => personal.loserId, () => { personal.clear = false; personal.confirmed = false; });
watch(() => team.loserId, () => { team.clear = false; team.confirmed = false; });

const kinds = [{ value: 'draw' as const, label: '平局／无有效结算' }, { value: 'technical' as const, label: '个人技术故障' }, { value: 'server' as const, label: '服务器或多人同时异常' }];
const bpModes = computed(() => [
  { value: 'redraft' as const, label: '重新 BP', summary: '清除本小局的禁选与阵容，从准备阶段重新开始。' },
  { value: 'keep' as const, label: '沿用原 BP', summary: '保留已经确认的禁选、忍者、秘卷和通灵。', disabled: !canKeepBp.value },
]);
const playerOptions = computed(() => currentPlayers.value.map(id => ({ value: id, label: playerName(id), summary: replay.kind === 'technical' ? `已用 ${teamMatch.value?.technicalRestarts?.[id] || 0} / 1 次技术重开` : undefined })));
const teamOptions = computed(() => currentTeamIds.value.map(id => ({ value: id, label: teamName(id) })));
const opponent = computed(() => playerName(currentPlayers.value.find(id => id !== personal.loserId) || ''));
const opposingTeam = computed(() => teamName(currentTeamIds.value.find(id => id !== team.loserId) || ''));

function submitReplay() {
  if (!replayReady.value) return;
  void action('cup-replay', { kind: replay.kind, ...(replay.kind === 'technical' ? { playerId: replay.playerId } : {}), reason: replay.reason.trim(), clearConfirmed: true });
  replay.clear = false;
}
function reopenOrders() {
  if (!reopenReady.value || !teamMatch.value) return;
  void action('cup-reopen-orders', { teamMatchId: teamMatch.value.id, reason: orderReset.reason.trim(), clearConfirmed: true });
  orderReset.clear = false;
}
function recoverBp() {
  if (!recoveryReady.value || !bpRecovery.mode) return;
  void action('cup-replay', { kind: 'bp', bpMode: bpRecovery.mode, reason: bpRecovery.reason.trim(), clearConfirmed: true });
  bpRecovery.clear = false;
}
function submitPersonal() {
  if (!personalReady.value) return;
  void action('cup-forfeit-duel', { loserId: personal.loserId, reason: personal.reason.trim(), clearConfirmed: true });
  personal.clear = false; personal.confirmed = false;
}
function submitTeam() {
  if (!teamReady.value) return;
  void action('cup-forfeit-team', { loserTeamId: team.loserId, reason: team.reason.trim(), clearConfirmed: true });
  team.clear = false; team.confirmed = false;
}
</script>

<template>
  <Scaffold title="异常处理与判罚" backable :bottom-inset="false">
    <template #subtitle><Tag v-if="teamMatch" tone="primary">{{ teamMatch.code }}</Tag><span>独立裁判操作</span></template>
    <Banner v-if="!independentStaff" tone="warning">本场有你所在的队伍或你不是裁判，请由其他裁判执行判罚。</Banner>
    <Banner v-else-if="!canOfficiate" tone="warning">当前无法执裁此场，请返回裁判工作区核对认领状态。</Banner>
    <Banner v-if="paused" tone="warning" icon="pause">赛事暂停中，仍可登记本页处理。处理后继续保持暂停，恢复赛事后才能准备和开赛。</Banner>
    <Banner v-if="!connected" tone="error">连接已断开，恢复连接并核对当前场次后才能提交。</Banner>
    <p class="lead">先核实游戏状态和证据。需要重开或判负时，请先在游戏内停止比赛并清场。</p>

    <section v-if="teamMatch || externalFixtures.length" class="ruling-section" aria-label="外部场次处理">
      <SmallTitle text="外部场次处理" />
      <Card>
        <Cell v-if="teamMatch" icon="swap" :title="`打开 ${teamMatch.code} 场次详情`"
          summary="在场次详情查看转场、登记外部赛果的选项，填写来源和理由。" arrow multiline @click="push('team-match', { id: teamMatch.id })" />
        <Cell v-for="fixture in externalFixtures" :key="fixture.id" icon="list" :title="`${fixture.code} · 待外部赛果`"
          :summary="`${teamName(fixture.teams[0])} 对 ${teamName(fixture.teams[1])}${fixture.external ? ` · ${fixture.external.source}，${fixture.external.reason}` : ''}`"
          arrow multiline @click="push('team-match', { id: fixture.id })" />
      </Card>
      <p class="lead">处理其他对阵时，请从赛事工作台的「赛程」打开对应场次。</p>
    </section>
    <Card v-else><EmptyState icon="info" title="当前没有需要处理的场次" text="返回赛事工作台查看赛程。" /></Card>

    <section v-if="teamMatch && !soloEvent" class="ruling-section" aria-label="重交出场顺序">
      <SmallTitle text="重交出场顺序" />
      <Card>
        <EmptyState v-if="!canReopenOrders" icon="info" title="当前不能重交出场顺序"
          :text="submittedOrders ? '请在首局尚未开赛、尚无有效赛果时处理。' : '已有一方提交出场顺序后，才可以重新开放提交。'" />
        <form v-else @submit.prevent="reopenOrders">
          <p class="text">重新开放后，两队需要重新提交出场顺序。已经公开的顺序会保留在裁判记录中。</p>
          <div class="pad"><TextField v-model="orderReset.reason" label="重交出场顺序的理由" multiline :rows="3" required minlength="2" maxlength="800" :disabled="busy" /></div>
          <CheckCell v-model="orderReset.clear" title="我已核实游戏内无对战进行，双方选手席已清空。" :disabled="busy" />
          <div class="pad"><MiButton type="submit" wide :disabled="!reopenReady">确认重新开放出场顺序</MiButton></div>
        </form>
      </Card>
    </section>

    <section v-if="teamMatch && usesBp" class="ruling-section" aria-label="BP 事故处理">
      <SmallTitle text="BP 事故处理" />
      <Card>
        <EmptyState v-if="!canResolveBp" icon="info" title="当前不能重置本小局"
          :text="round?.startedAt != null && round.endedAt == null ? '请先确认游戏内的对局结束，再在裁判工作区登记结束。' : '当前小局有 BP 或阵容记录后，可以在这里处理。较早小局的问题可以在尚未结算的场次详情查看外部处理选项。'" />
        <form v-else @submit.prevent="recoverBp">
          <p class="text">仅处理当前小局，此前已结算的比分保留。原 BP 和阵容完整时，可以选择沿用。</p>
          <Banner v-if="round?.resultRecorded" tone="warning">本小局已暂录胜负，重赛会撤回这一局的结果，并调整当前比分。</Banner>
          <Dropdown v-model="bpRecovery.mode" title="BP 处理方式" :options="bpModes" :disabled="busy" />
          <div class="pad"><TextField v-model="bpRecovery.reason" label="BP 事故说明与依据" multiline :rows="3" required minlength="2" maxlength="800" :disabled="busy" help="说明出现的问题，并记录截图或录像位置" /></div>
          <CheckCell v-model="bpRecovery.clear" title="我已核实游戏内无对战进行，双方选手席已清空。" :disabled="busy" />
          <div class="pad"><MiButton type="submit" wide :disabled="!recoveryReady">确认本小局 BP 事故重赛</MiButton></div>
        </form>
      </Card>
    </section>

    <section v-if="teamMatch" class="ruling-section" aria-label="本单局不计分重开">
      <SmallTitle text="本单局不计分重开" />
      <Card>
        <p class="text">平局或无有效结算才使用；已产生有效胜负时应正常记分。重开保留之前比分，沿用本局禁选、忍者、秘卷、通灵及顺序。同一个人对决连续两次平局或无有效结算会自动暂停，交由主裁排查。当前连续次数：{{ duel?.invalidStreak || 0 }}。</p>
        <p class="text">{{ usedRestarts.length ? `本场队际已使用技术重开：${usedRestarts.map(([id, count]) => `${playerName(id)} ${count} / 1 次`).join('，')}` : '本场队际尚无人使用个人技术重开；每人最多一次。' }}</p>
        <EmptyState v-if="!canReplay" icon="info" title="现在不能重开" text="请先在裁判工作区确认本局结束，且不要为无效单局录入胜者；已有有效赛果的单局不能直接作废重开。" />
        <form v-else @submit.prevent="submitReplay">
          <Dropdown v-model="replay.kind" title="重开原因类型" :options="kinds" :disabled="busy" />
          <Dropdown v-if="replay.kind === 'technical'" v-model="replay.playerId" title="发生故障的选手" :options="playerOptions" placeholder="请选择当前故障选手" :disabled="busy" />
          <p v-if="replay.kind === 'technical'" class="text">须确认异常及时报告、没有有效结算、证据足以证明故障，且对手未形成可核实的必胜局面。</p>
          <Banner v-if="replayQuotaUsed" tone="error">该选手本场队际的个人技术重开次数已用完，请按规程核实并处理单局结果。</Banner>
          <div class="pad"><TextField v-model="replay.reason" label="重开依据与证据索引" multiline :rows="3" required minlength="2" maxlength="800" :disabled="busy" help="记录无效结算或故障事实，以及截图、录像位置" /></div>
          <CheckCell v-model="replay.clear" title="我已核实本局停止，双方选手席已清空，可以沿用原阵容重开。" :disabled="busy" />
          <div class="pad"><MiButton type="submit" wide :disabled="!replayReady">确认本单局不计分并重开</MiButton></div>
        </form>
      </Card>
    </section>

    <section v-if="teamMatch" class="ruling-section" aria-label="判当前个人对决负">
      <SmallTitle text="判当前个人对决负" />
      <Card>
        <p class="text">适用于个人对决弃权或经核实须判整场个人对决负的情况。已有小局比分保留；所选选手在本场队际出局，胜者继续迎战下一人。</p>
        <EmptyState v-if="!canForfeitDuel" icon="info" title="当前没有进行中的个人对决" />
        <form v-else @submit.prevent="submitPersonal">
          <Dropdown v-model="personal.loserId" title="被判负的选手" :options="playerOptions" placeholder="请选择被判负的选手" :disabled="busy" />
          <div class="pad"><TextField v-model="personal.reason" label="个人对决判负依据" multiline :rows="3" required minlength="2" maxlength="800" :disabled="busy" help="记录催告、弃权或违规事实、适用规则及证据位置" /></div>
          <CheckCell v-model="personal.clear" title="我已核实游戏停止，双方选手席已清空。" :disabled="busy" />
          <div v-if="personal.loserId" class="judgment">
            <p>即将判 <strong>{{ playerName(personal.loserId) }}</strong> 本次个人对决负，判 <strong>{{ opponent }}</strong> 胜。</p>
            <CheckCell v-model="personal.confirmed" title="我确认判负对象和依据正确，提交本次个人对决判罚。" :disabled="busy" />
          </div>
          <div class="pad"><MiButton type="submit" variant="danger" wide :disabled="!personalReady">确认判所选选手本次个人对决负</MiButton></div>
        </form>
      </Card>
    </section>

    <section v-if="teamMatch && !soloEvent" class="ruling-section" aria-label="判当前队际比赛负">
      <SmallTitle text="判当前队际比赛负" />
      <Card>
        <p class="text">适用于本场队际弃权。已有个人对决记录保留，判罚提交后仍须双方队长确认或由独立裁判写明代确认依据，才能推进赛程。</p>
        <EmptyState v-if="!canForfeitTeam" icon="info" title="本场已进入赛果确认阶段" text="有争议请使用队际赛果复核。" />
        <form v-else @submit.prevent="submitTeam">
          <Dropdown v-model="team.loserId" title="被判负的队伍" :options="teamOptions" placeholder="请选择被判负的队伍" :disabled="busy" />
          <div class="pad"><TextField v-model="team.reason" label="队际判负依据" multiline :rows="3" required minlength="2" maxlength="800" :disabled="busy" help="记录无法凑齐合法出场选手、整队弃权或核实后的违规事实" /></div>
          <CheckCell v-model="team.clear" title="我已核实游戏停止，双方选手席已清空。" :disabled="busy" />
          <div v-if="team.loserId" class="judgment">
            <p>即将判 <strong>{{ teamName(team.loserId) }}</strong> 本场队际负，判 <strong>{{ opposingTeam }}</strong> 胜。</p>
            <CheckCell v-model="team.confirmed" title="我确认这次判罚适用于整场队际比赛，并已核对被判负队伍。" :disabled="busy" />
          </div>
          <div class="pad"><MiButton type="submit" variant="danger" wide :disabled="!teamReady">确认判所选队伍本场队际负</MiButton></div>
        </form>
      </Card>
    </section>
  </Scaffold>
</template>

<style scoped>
.lead { font-size: var(--t-body2); color: var(--summary); line-height: 1.6; padding: 4px 28px 8px; }
.text { font-size: var(--t-body2); color: var(--secondary-text); line-height: 1.65; padding: 14px 16px 0; overflow-wrap: anywhere; }
.pad { padding: 12px 16px; }
.judgment { margin: 0 16px; padding: 12px 0 0 12px; border-left: 3px solid var(--error); }
.judgment p { font-size: var(--t-body2); color: var(--error-text); line-height: 1.6; }
.judgment :deep(.cell) { padding-left: 0; }
:deep(.card .banner) { margin: 12px 16px 0; }
form { padding-top: 6px; }
</style>
