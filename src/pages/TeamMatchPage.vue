<script setup lang="ts">
import { computed, ref } from 'vue';
import type { Match } from '../types';
import FixtureExternalForm from '../components/cup/FixtureExternalForm.vue';
import FixtureResultForm from '../components/cup/FixtureResultForm.vue';
import OrdersCard from '../components/cup/OrdersCard.vue';
import { acceptsExternalMove, acceptsScore, fixtureState, fixtureTime, liveFixture } from '../components/cup/schedule-fixture';
import { bracketName, deadlineLabel } from '../lib/format';
import { back, type PageEntry } from '../nav/navigator';
import { action, snapshot } from '../stores/event';
import { active, canManageFixture, cup, inPrimaryRoom, paused, playerName, staff, teamById, teamLineupSize, teamName } from '../stores/round';
import Banner from '../ui/Banner.vue';
import Card from '../ui/Card.vue';
import Dialog from '../ui/Dialog.vue';
import EmptyState from '../ui/EmptyState.vue';
import InfoRow from '../ui/InfoRow.vue';
import MiButton from '../ui/MiButton.vue';
import Scaffold from '../ui/Scaffold.vue';
import SmallTitle from '../ui/SmallTitle.vue';
import Tag from '../ui/Tag.vue';

const props = defineProps<{ entry: PageEntry }>();
const item = computed(() => cup.value?.teamMatches.find(entry => entry.id === props.entry.params.id));
const duels = computed(() => (snapshot.value?.matches ?? []).filter(duel => item.value?.duelIds.includes(duel.id)));
const config = computed(() => snapshot.value?.event.tournament);
const manual = computed(() => config.value?.matchMode === 'manual');
const solo = computed(() => config.value?.entrantType === 'solo');
const allowDraw = computed(() => ['round_robin', 'custom'].includes(config.value?.schedule ?? ''));
const independent = computed(() => !!item.value && canManageFixture(item.value));
const mayRecord = computed(() => independent.value && !!item.value && (config.value || item.value.status === 'external')
  && acceptsScore(item.value, cup.value?.currentTeamMatchId));
const mayMove = computed(() => independent.value && !manual.value && !!item.value
  && acceptsExternalMove(item.value, cup.value?.currentTeamMatchId));
const moveBlockReason = computed(() => {
  const fixture = item.value;
  if (!fixture || !mayMove.value) return undefined;
  const currentId = cup.value?.currentTeamMatchId;
  const round = fixture.id === currentId ? snapshot.value?.round : null;
  if (round?.startedAt != null && round.endedAt == null) return '请先在裁判工作区确认当前小局结束。';
  if (cup.value?.teamMatches.some(other => other.id !== fixture.id && (liveFixture(other) || other.status === 'external')
    && other.teams.some(id => id && fixture.teams.includes(id)))) return '有参赛方正在处理其他场次，请等待该场次结算。';
  return undefined;
});
const externalEvidence = computed(() => item.value?.rulings?.find(entry => entry.kind === 'external-result')?.reason);
const reopenedOrders = computed(() => item.value?.rulings?.filter(entry => entry.kind === 'orders-reopened') ?? []);
const mayRemove = computed(() => config.value?.schedule === 'custom' && staff.value && item.value?.status === 'pending'
  && snapshot.value?.event.status !== 'finished');
const removeOpen = ref(false);
const removed = ref(false);

function sideValue(side: number) {
  const fixture = item.value;
  const id = fixture?.teams[side];
  if (!id || !fixture) return '等待前置赛果';
  const suffix = fixture.winnerId === id ? ' · 胜' : '';
  if (fixture.reportedScores) return `${fixture.reportedScores[side]}${suffix}`;
  if (fixture.status === 'external') return '待回填比分';
  if (manual.value) return '待录入比分';
  if (solo.value) return duels.value[0] ? `${duels.value[0].scores[side]}${suffix}` : (suffix ? '胜' : '等待开赛');
  const team = teamById(id);
  if (!team) return '待定';
  const total = fixture.orders[id]?.length ?? teamLineupSize(team);
  const remaining = Math.max(0, total - (fixture.eliminated[side]?.length ?? 0));
  return `剩余 ${remaining} / ${total} 人${suffix}`;
}

function duelLabel(duel: Match) {
  if (duel.status === 'interrupted') {
    if (duel.interruption === 'external') return '外部补赛前中断';
    if (duel.interruption === 'orders-reopened') return '出场顺序重交前中断';
    return '对局已中断';
  }
  if (duel.forfeit) return `判负：${playerName(duel.forfeit.loserId)}`;
  if (duel.winnerId) return `${playerName(duel.winnerId)} ${solo.value ? '获胜' : '获胜留场'}`;
  return duel.status === 'active' ? '正在进行' : '等待结果';
}

async function removeFixture() {
  if (!item.value || !active.value || !mayRemove.value) return;
  if (await action('cup-remove-fixture', { teamMatchId: item.value.id })) {
    removeOpen.value = false;
    removed.value = true;
  }
}
</script>

<template>
  <Scaffold :title="item ? `${item.code} · ${config?.schedule === 'single' && item.bracket === 'upper' ? '淘汰赛' : bracketName(item.bracket)}` : '场次详情'" backable :bottom-inset="false">
    <template v-if="item" #subtitle>
      <span v-if="item.scheduledAt">{{ fixtureTime.format(item.scheduledAt) }}</span>
      <Tag v-if="item.room" tone="primary">{{ item.room }} 场</Tag>
      <Tag :tone="item.status === 'disputed' ? 'error' : item.status === 'external' ? 'warning' : 'primary'">{{ fixtureState(item, manual) }}</Tag>
      <span v-if="!manual">个人对决 BO{{ item.bestOf }}</span>
    </template>
    <template v-if="item">
      <Card>
        <InfoRow v-for="(id, side) in item.teams" :key="side" :label="id ? teamName(id) : '待定'" :value="sideValue(side)"
          :tone="item.winnerId && item.winnerId === id ? 'success' : 'default'" />
      </Card>
      <Banner v-if="item.dispute" tone="error" title="异议">{{ item.dispute }}</Banner>
      <Banner v-if="item.resolution" tone="info" title="裁判复核">{{ item.resolution }}</Banner>
      <Banner v-if="staff && item.room && liveFixture(item) && item.id !== cup?.currentTeamMatchId">请在裁判工作区切换到 {{ item.room }} 场处理这场比赛。</Banner>
      <Banner v-else-if="staff && !inPrimaryRoom && acceptsScore(item)">待赛对阵和外部补赛由 A 场管理，请在裁判工作区切换到 A 场。</Banner>
      <template v-if="item.external">
        <SmallTitle text="外部补赛记录" />
        <Card>
          <InfoRow label="外部场次来源" :value="item.external.source" />
          <InfoRow label="转出原因" :value="item.external.reason" />
          <InfoRow label="转出时间" :value="deadlineLabel(item.external.at)" />
          <InfoRow v-if="externalEvidence" label="外部赛果依据" :value="externalEvidence" />
        </Card>
      </template>
      <FixtureExternalForm v-if="mayMove" :key="`move-${item.id}`" :fixture="item" :blocked-reason="moveBlockReason" />
      <Banner v-if="mayRecord && item.status === 'external' && paused" tone="warning">恢复赛事后可回填外部赛果。</Banner>
      <FixtureResultForm v-if="mayRecord" :key="`result-${item.id}-${item.status === 'external'}`" :fixture="item" :allow-draw="allowDraw" />
      <Card v-if="mayRemove" pad>
        <MiButton variant="text" wide :disabled="!active" @click="removeOpen = true">移除此对阵</MiButton>
      </Card>
      <template v-if="!manual && (!item.reportedScores || item.external)">
        <template v-if="!solo && (!item.external || Object.values(item.orderSubmitted).some(Boolean))">
          <SmallTitle :text="item.external ? '转出前出场顺序' : '出场顺序'" /><OrdersCard :match="item" :editable="false" />
        </template>
        <template v-if="reopenedOrders.length">
          <SmallTitle text="出场顺序重交记录" />
          <Card v-for="(ruling, index) in reopenedOrders" :key="`${ruling.at}-${index}`">
            <InfoRow label="退回时间" :value="deadlineLabel(ruling.at)" />
            <InfoRow label="重交原因" :value="ruling.reason" />
            <InfoRow v-for="(order, teamId) in ruling.priorOrders" :key="teamId" :label="`${teamName(teamId)}原出场顺序`"
              :value="order.map(playerName).join(' → ')" />
          </Card>
        </template>
        <SmallTitle :text="item.external ? '转出前个人对决' : '个人对决记录'"><template #end>{{ duels.length }} 场</template></SmallTitle>
        <Card>
          <EmptyState v-if="!duels.length" icon="match" title="还没有个人对决" :text="item.external ? '本场转出前没有个人对决记录。' : solo ? '比赛开始后将在这里显示。' : '双方提交出场顺序后，第一场个人对决自动开始。'" />
          <div v-for="(duel, index) in duels" :key="duel.id" class="duel">
            <span class="seat tabular">{{ index + 1 }}</span>
            <div class="who">
              <strong>{{ playerName(duel.players[0]) }} <i>vs</i> {{ playerName(duel.players[1]) }}</strong>
              <small>{{ duelLabel(duel) }}</small>
            </div>
            <b class="score tabular">{{ duel.scores[0] }} : {{ duel.scores[1] }}</b>
          </div>
        </Card>
      </template>
    </template>
    <Card v-else>
      <EmptyState icon="bracket" :title="removed ? '对阵已移除' : '找不到这场比赛'" text="请返回赛程重新选择。">
        <MiButton @click="back()">返回赛程</MiButton>
      </EmptyState>
    </Card>
  </Scaffold>
  <Dialog v-model:open="removeOpen" title="移除此对阵" :summary="`确认从自定义赛程移除 ${item?.code ?? ''}？`">
    <template #actions><MiButton @click="removeOpen = false">取消</MiButton><MiButton variant="danger" :disabled="!active || !mayRemove" @click="removeFixture">移除</MiButton></template>
  </Dialog>
</template>

<style scoped>
.duel { display: flex; align-items: center; gap: 12px; padding: 12px 16px; min-height: 60px; }
.seat { display: grid; place-items: center; width: 26px; height: 26px; border-radius: 50%; background: var(--field); font-size: var(--t-footnote1); font-weight: var(--w-bold); flex-shrink: 0; }
.who { flex: 1; min-width: 0; display: grid; gap: 2px; }
.who strong { font-size: var(--t-body1); font-weight: var(--w-medium); overflow-wrap: anywhere; }
.who i { font-style: normal; color: var(--summary); font-size: var(--t-footnote1); padding: 0 4px; }
.who small { font-size: var(--t-footnote1); color: var(--summary); }
.score { font-size: var(--t-title4); font-weight: var(--w-bold); white-space: nowrap; }
</style>
