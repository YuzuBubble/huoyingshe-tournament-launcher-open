<script setup lang="ts">
import { computed } from 'vue';
import OrdersCard from '../../components/cup/OrdersCard.vue';
import ResultConfirmCard from '../../components/cup/ResultConfirmCard.vue';
import RoundPrepCard from '../../components/cup/RoundPrepCard.vue';
import TeamMatchCard from '../../components/cup/TeamMatchCard.vue';
import EventBanners from '../../components/event/EventBanners.vue';
import InviteCard from '../../components/event/InviteCard.vue';
import SpectatorCard from '../../components/event/SpectatorCard.vue';
import LobbyView from '../../components/event/LobbyView.vue';
import VersusCard from '../../components/event/VersusCard.vue';
import { push } from '../../nav/navigator';
import { action, snapshot } from '../../stores/event';
import { controllerLabel, controllerTone } from '../../stores/controller';
import { active, bpReady, currentPlayer, finished, independentStaff, isCup, lobby, manualEvent, match, playerName, ready, round, roundLabel, soloEvent, staff } from '../../stores/round';
import { user } from '../../stores/session';
import Card from '../../ui/Card.vue';
import Cell from '../../ui/Cell.vue';
import DeskSide from '../../ui/DeskSide.vue';
import InfoRow from '../../ui/InfoRow.vue';
import MiButton from '../../ui/MiButton.vue';
import Scaffold from '../../ui/Scaffold.vue';
import SmallTitle from '../../ui/SmallTitle.vue';
import StatusCard from '../../ui/StatusCard.vue';
import Tag from '../../ui/Tag.vue';

const emit = defineEmits<{ navigate: [tab: string] }>();
// After BP, the short-lived entry code takes priority over the completed draft results.
const inviteFirst = computed(() => currentPlayer.value && bpReady.value && !!round.value?.invite?.raw && !round.value?.startedAt);
const showRefereeForms = computed(() => staff.value && !lobby.value);
const waitingExternal = computed(() => !snapshot.value?.cup?.currentTeamMatchId
  && !!snapshot.value?.cup?.teamMatches.some(item => item.status === 'external'));
const myExternalFixture = computed(() => {
  const cup = snapshot.value?.cup;
  const id = user.value?.id;
  if (!cup || !id) return;
  const team = cup.teams.find(team => team.playerIds.includes(id));
  return team && cup.teamMatches.find(item => item.status === 'external' && item.teams.includes(team.id));
});
</script>

<template>
  <Scaffold :title="currentPlayer ? '我的对局' : '对局'">
    <template #subtitle><span class="event-name">{{ snapshot?.event.name ?? '正在载入赛事…' }}</span><Tag v-if="snapshot" :tone="snapshot.event.paused ? 'warning' : 'primary'">{{ roundLabel }}</Tag></template>
    <template v-if="snapshot">
      <EventBanners />
      <LobbyView v-if="lobby" @navigate="emit('navigate', $event)" />
      <template v-else-if="manualEvent">
        <TeamMatchCard />
        <StatusCard v-if="!snapshot.cup?.championTeamId" icon="bracket" :headline="finished ? '赛事已结束' : '赛程已开放'" :summary="staff && !finished ? '可以录入任一已确定双方的场次。' : '查看对阵、比分与排名。'">
          <MiButton variant="primary" @click="emit('navigate', 'schedule')">{{ staff && !finished ? '前往赛程录分' : '查看赛程' }}</MiButton>
        </StatusCard>
        <Card v-else><Cell icon="list" title="查看完整赛程" arrow @click="emit('navigate', 'schedule')" /></Card>
      </template>
      <template v-else>
        <StatusCard v-if="!isCup && finished && snapshot.event.championId" tone="success" icon="trophy" :headline="playerName(snapshot.event.championId)" summary="本次赛事冠军">
          <template #tags><Tag tone="success">冠军</Tag></template>
        </StatusCard>
        <StatusCard v-if="myExternalFixture" icon="bracket" :headline="`${myExternalFixture.code} 已转外部补赛`" :summary="myExternalFixture.external?.source">
          <MiButton @click="push('team-match', { id: myExternalFixture.id })">查看补赛场次</MiButton>
        </StatusCard>
        <InviteCard v-if="inviteFirst" />
        <VersusCard v-if="match && round" />
        <StatusCard v-else-if="waitingExternal && !myExternalFixture" icon="bracket" headline="等待外部赛果" summary="裁判登记外部比赛结果后，签表会继续推进。">
          <MiButton @click="emit('navigate', 'schedule')">查看赛程</MiButton>
        </StatusCard>
        <StatusCard v-else-if="!myExternalFixture && !(isCup && snapshot.cup?.championTeamId)" :icon="finished ? 'trophy' : 'bracket'" :headline="finished ? '本次赛事已结束' : '正在安排对阵'"
          summary="在「赛程」查看全部对阵与结果。" />

        <div v-if="currentPlayer && round" class="actions">
          <MiButton variant="primary" wide :icon="ready ? 'check' : 'ready'" :disabled="!active || ready || !!round.startedAt" @click="action('ready')">{{ ready ? (snapshot.bpConfig && snapshot.bp?.status !== 'complete' ? '已准备，进入 BP' : '已准备，等待裁判取码') : '我已准备' }}</MiButton>
          <p class="hint">{{ ready ? (snapshot.bpConfig && snapshot.bp?.status !== 'complete' ? '双方准备后开始轮流禁选，请留意当前行动方。' : '邀请码到达时会提醒你。') : '先完成游戏登录，再回来准备。' }}</p>
        </div>
        <RoundPrepCard v-if="snapshot.cupRules && round && (snapshot.bpConfig || !snapshot.roundPreparation?.canReferee)" />
        <InviteCard v-if="round && (currentPlayer || staff) && !inviteFirst" />
        <SpectatorCard v-if="round" />

        <DeskSide v-if="round" :order="1">
        <SmallTitle class="desk-only" text="本局状态" />
        <Card>
          <InfoRow label="双方准备" :value="`${round.ready.length} / 2`" :tone="round.ready.length === 2 ? 'success' : 'default'" />
          <InfoRow label="入席确认" :value="round.seatedConfirmed ? '裁判已确认' : '等待裁判'" :tone="round.seatedConfirmed ? 'success' : 'default'" />
          <InfoRow label="房主控制设备" :value="controllerLabel" :tone="controllerTone" />
        </Card>
        </DeskSide>

        <template v-if="isCup">
          <DeskSide :order="2"><TeamMatchCard /></DeskSide>
          <template v-if="!soloEvent && !independentStaff">
            <OrdersCard />
            <ResultConfirmCard />
          </template>
        </template>
        <DeskSide v-if="showRefereeForms" :order="3">
          <Card><Cell icon="referee" title="进入裁判工作区" summary="取码、入席、开赛、结算与判罚" arrow @click="emit('navigate', 'referee')" /></Card>
        </DeskSide>
      </template>
    </template>
  </Scaffold>
</template>

<style scoped>
.event-name { overflow-wrap: anywhere; }
.actions { margin: 0 var(--page-margin) var(--card-gap); display: grid; gap: 6px; }
.hint { font-size: var(--t-footnote1); color: var(--summary); text-align: center; }
</style>
