<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import MatchSequence from '../../components/cup/MatchSequence.vue';
import MatchSimulator from '../../components/cup/MatchSimulator.vue';
import TabRow from '../../ui/TabRow.vue';
import BracketView from '../../components/cup/BracketView.vue';
import FixturePlanner from '../../components/cup/FixturePlanner.vue';
import FixtureRounds from '../../components/cup/FixtureRounds.vue';
import FixtureStandings from '../../components/cup/FixtureStandings.vue';
import FixtureTimes from '../../components/cup/FixtureTimes.vue';
import { acceptsScore } from '../../components/cup/schedule-fixture';
import EventBanners from '../../components/event/EventBanners.vue';
import { formatName } from '../../lib/format';
import { push } from '../../nav/navigator';
import { primaryEventId, snapshot } from '../../stores/event';
import { canManageFixture, cup, cupSeriesLabel, isCup, match, owner, playerName, staff, teamName } from '../../stores/round';
import Card from '../../ui/Card.vue';
import Cell from '../../ui/Cell.vue';
import EmptyState from '../../ui/EmptyState.vue';
import InfoRow from '../../ui/InfoRow.vue';
import MiButton from '../../ui/MiButton.vue';
import Scaffold from '../../ui/Scaffold.vue';
import SmallTitle from '../../ui/SmallTitle.vue';
import Tag from '../../ui/Tag.vue';

const legacyMatches = computed(() => snapshot.value?.matches ?? []);
const tournamentId = computed(() => primaryEventId(snapshot.value?.event.id ?? ''));
const config = computed(() => snapshot.value?.event.tournament);
const custom = computed(() => config.value?.schedule === 'custom');
const hasRounds = computed(() => custom.value || config.value?.schedule === 'round_robin');
const manual = computed(() => config.value?.matchMode === 'manual');
const page = ref<InstanceType<typeof Scaffold>>();
const mode = ref('sequence');
const views = computed(() => [
  { label: '对战顺序', value: 'sequence' },
  { label: hasRounds.value ? '分轮赛程' : '晋级签表', value: 'draw' },
  ...(!hasRounds.value ? [{ label: '模拟对阵', value: 'simulate' }] : []),
]);
watch(tournamentId, () => { mode.value = 'sequence'; showAllScores.value = false; });
watch(mode, () => page.value?.scroller?.scrollTo({ top: 0 }));
const scorePreviewCount = 4;
const showAllScores = ref(false);
const scoreable = computed(() => {
  if (!cup.value) return [];
  const currentId = cup.value.currentTeamMatchId;
  const candidates = cup.value.teamMatches.filter(item => (item.status === 'external' || (config.value && acceptsScore(item, currentId)))
    && canManageFixture(item));
  return [...candidates.filter(item => item.status === 'external'), ...candidates.filter(item => item.status !== 'external')];
});
const canToggleScores = computed(() => scoreable.value.length > scorePreviewCount);
const visibleScores = computed(() => canToggleScores.value && !showAllScores.value
  ? scoreable.value.slice(0, scorePreviewCount) : scoreable.value);
const boardNote = computed(() => {
  if (manual.value) return '点按已确定双方的场次录入比分。淘汰赛结算后会自动更新后续对阵。';
  if (config.value?.entrantType === 'solo') return '点按场次查看个人对决和赛果。';
  return '点按场次查看出场顺序和个人对决。轮空仅晋级，异议处理完毕后才确认晋级。';
});
</script>

<template>
  <Scaffold ref="page" title="赛程" wide>
    <template #subtitle>
      <span>{{ formatName(snapshot?.event.format, config) }}</span>
      <Tag v-if="manual">裁判录分</Tag>
      <Tag v-else-if="isCup">{{ hasRounds ? `BO${cup?.regularBestOf ?? 1}` : cupSeriesLabel }}</Tag>
      <Tag v-else-if="snapshot">BO{{ snapshot.event.bestOf }}</Tag>
    </template>
    <template v-if="snapshot">
      <EventBanners />
      <template v-if="isCup">
        <div v-if="cup?.teamMatches.length" class="view-picker">
          <TabRow v-model="mode" :options="views" label="赛程视图" />
        </div>
        <FixtureTimes v-if="staff && (owner || cup?.fixedTimes) && snapshot.event.status === 'active' && config?.matchMode === 'naruto'
          && cup?.locked && !cup.plannedRooms && mode === 'sequence'" :key="tournamentId" :cup="cup" />
        <Card v-if="!cup?.teamMatches.length"><EmptyState icon="bracket" title="尚未安排对阵" :text="custom ? '参赛名单锁定后，裁判可在赛程中添加对阵。' : '锁定参赛名单后自动生成赛程。'" /></Card>
        <MatchSimulator v-else-if="mode === 'simulate' && !hasRounds" :key="tournamentId" :cup="cup" :event-id="tournamentId" />
        <MatchSequence v-else-if="mode === 'sequence'" :key="tournamentId" :cup="cup" :scoreable="scoreable" />
        <template v-else>
          <details v-if="scoreable.length" class="record">
            <summary>线下录分 · {{ scoreable.length }} 场可录入</summary>
            <Card>
              <Cell v-for="item in visibleScores" :key="item.id" :title="item.status === 'external' ? `回填 ${item.code} 外部赛果` : `录入 ${item.code} 比分`"
                :summary="`${teamName(item.teams[0])} 对 ${teamName(item.teams[1])}`" multiline arrow @click="push('team-match', { id: item.id })" />
              <MiButton v-if="canToggleScores" variant="text" wide :aria-expanded="showAllScores" @click="showAllScores = !showAllScores">
                {{ showAllScores ? '收起录分场次' : `查看其余 ${scoreable.length - scorePreviewCount} 场录分` }}
              </MiButton>
            </Card>
          </details>
          <SmallTitle :text="config?.entrantType === 'solo' ? '个人对阵表' : '队际对阵表'"><template #end>{{ cup.teamMatches.length }} 场</template></SmallTitle>
          <p class="note">{{ boardNote }}</p>
          <FixtureRounds v-if="hasRounds" />
          <BracketView v-else />
        </template>
        <FixturePlanner v-if="custom && staff && snapshot.event.status === 'active'" />
        <FixtureStandings v-if="hasRounds" />
        <template v-if="cup?.championTeamId && mode !== 'simulate'">
          <SmallTitle text="最终成绩" />
          <Card>
            <InfoRow label="冠军" :value="teamName(cup.championTeamId)" tone="success" />
            <InfoRow v-if="cup.runnerUpTeamId" label="亚军" :value="teamName(cup.runnerUpTeamId)" />
            <InfoRow v-if="cup.thirdPlaceTeamId" label="季军" :value="teamName(cup.thirdPlaceTeamId)" />
          </Card>
        </template>
      </template>
      <template v-else>
        <template v-if="snapshot.event.format === 'round_robin' && snapshot.standings.length">
          <SmallTitle text="循环赛战绩"><template #end>同战绩保留并列</template></SmallTitle>
          <Card>
            <InfoRow v-for="item in snapshot.standings" :key="item.playerId" :label="playerName(item.playerId)" :value="`${item.matchWins} 胜 · 小局 ${item.gameWins} / ${item.gameLosses}`" />
          </Card>
        </template>
        <SmallTitle text="赛事赛程"><template #end>{{ legacyMatches.length }} 组对阵</template></SmallTitle>
        <Card>
          <EmptyState v-if="!legacyMatches.length" icon="bracket" title="还没有赛程" text="举办方锁定参赛名单后生成赛程。" />
          <div v-for="item in legacyMatches" :key="item.id" class="schedule-row" :class="{ current: item.id === match?.id }">
            <span class="seed mono">{{ item.stage }}–{{ item.index }}</span>
            <div class="who">
              <strong>{{ playerName(item.players[0]) }} <i>vs</i> {{ playerName(item.players[1]) }}</strong>
              <small>{{ item.id === match?.id ? '当前对战' : item.winnerId ? `胜者：${playerName(item.winnerId)}` : item.status === 'bye' ? '轮空晋级' : '等待开始' }}</small>
            </div>
            <b class="score tabular">{{ item.scores[0] }} : {{ item.scores[1] }}</b>
          </div>
        </Card>
      </template>
    </template>
  </Scaffold>
</template>

<style scoped>
.view-picker { position: sticky; top: calc(var(--appbar-h) + var(--safe-top) + 3px); z-index: 3; padding: 8px var(--page-margin) 12px; background: var(--surface); }
.record summary { padding: 12px 28px; font-size: var(--t-body2); color: var(--primary-text); cursor: pointer; }
.note { font-size: var(--t-footnote1); color: var(--summary); line-height: 1.6; padding: 0 28px 12px; }
.schedule-row { display: flex; align-items: center; gap: 12px; padding: 12px 16px; min-height: 60px; }
.schedule-row.current { background: var(--tint); }
.seed { min-width: 40px; font-size: var(--t-footnote1); color: var(--summary); }
.who { flex: 1; min-width: 0; display: grid; gap: 2px; }
.who strong { font-size: var(--t-body1); font-weight: var(--w-medium); overflow-wrap: anywhere; }
.who i { font-style: normal; color: var(--summary); font-size: var(--t-footnote1); padding: 0 4px; }
.who small { font-size: var(--t-footnote1); color: var(--summary); }
.score { font-size: var(--t-title4); font-weight: var(--w-bold); white-space: nowrap; }
</style>
