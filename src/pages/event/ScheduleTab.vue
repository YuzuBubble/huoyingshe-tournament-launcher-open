<script setup lang="ts">
import { computed, ref } from 'vue';
import BracketView from '../../components/cup/BracketView.vue';
import FixturePlanner from '../../components/cup/FixturePlanner.vue';
import FixtureRounds from '../../components/cup/FixtureRounds.vue';
import FixtureStandings from '../../components/cup/FixtureStandings.vue';
import { acceptsScore } from '../../components/cup/schedule-fixture';
import EventBanners from '../../components/event/EventBanners.vue';
import { formatName } from '../../lib/format';
import { push } from '../../nav/navigator';
import { desktop } from '../../stores/appearance';
import { snapshot } from '../../stores/event';
import { cup, cupSeriesLabel, isCup, match, playerName, staff, teamName } from '../../stores/round';
import { user } from '../../stores/session';
import Card from '../../ui/Card.vue';
import Cell from '../../ui/Cell.vue';
import EmptyState from '../../ui/EmptyState.vue';
import InfoRow from '../../ui/InfoRow.vue';
import MiButton from '../../ui/MiButton.vue';
import Scaffold from '../../ui/Scaffold.vue';
import SmallTitle from '../../ui/SmallTitle.vue';
import Tag from '../../ui/Tag.vue';

const legacyMatches = computed(() => snapshot.value?.matches ?? []);
const config = computed(() => snapshot.value?.event.tournament);
const custom = computed(() => config.value?.schedule === 'custom');
const hasRounds = computed(() => custom.value || config.value?.schedule === 'round_robin');
const manual = computed(() => config.value?.matchMode === 'manual');
const scorePreviewCount = 4;
const showAllScores = ref(false);
const scoreable = computed(() => {
  const userId = user.value?.id;
  if (!staff.value || !userId || snapshot.value?.event.status !== 'active' || !cup.value) return [];
  const ownTeams = new Set(cup.value.teams.filter(team => team.playerIds.includes(userId)).map(team => team.id));
  const currentId = cup.value.currentTeamMatchId;
  const candidates = cup.value.teamMatches.filter(item => (item.status === 'external' || (config.value && !hasRounds.value && acceptsScore(item, currentId)))
    && !item.teams.some(id => id && ownTeams.has(id)));
  return [...candidates.filter(item => item.status === 'external'), ...candidates.filter(item => item.status !== 'external')];
});
const canToggleScores = computed(() => !desktop.value && scoreable.value.length > scorePreviewCount);
const visibleScores = computed(() => canToggleScores.value && !showAllScores.value
  ? scoreable.value.slice(0, scorePreviewCount) : scoreable.value);
const boardNote = computed(() => {
  if (manual.value) return '点按已确定双方的场次录入比分。淘汰赛结算后会自动更新后续对阵。';
  if (config.value?.entrantType === 'solo') return '点按场次查看个人对决和赛果。';
  return '点按场次查看出场顺序和个人对决。轮空仅晋级，异议处理完毕后才确认晋级。';
});
</script>

<template>
  <Scaffold title="赛程" wide>
    <template #subtitle>
      <span>{{ formatName(snapshot?.event.format, config) }}</span>
      <Tag v-if="manual">裁判录分</Tag>
      <Tag v-else-if="isCup">{{ hasRounds ? `BO${cup?.regularBestOf ?? 1}` : cupSeriesLabel }}</Tag>
      <Tag v-else-if="snapshot">BO{{ snapshot.event.bestOf }}</Tag>
    </template>
    <template v-if="snapshot">
      <EventBanners />
      <template v-if="isCup">
        <template v-if="scoreable.length">
          <SmallTitle text="线下录分"><template #end>{{ scoreable.length }} 场可录入</template></SmallTitle>
          <Card>
            <Cell v-for="item in visibleScores" :key="item.id" :title="item.status === 'external' ? `回填 ${item.code} 外部赛果` : `录入 ${item.code} 比分`"
              :summary="`${teamName(item.teams[0])} 对 ${teamName(item.teams[1])}`" multiline arrow @click="push('team-match', { id: item.id })" />
            <MiButton v-if="canToggleScores" variant="text" wide :aria-expanded="showAllScores" @click="showAllScores = !showAllScores">
              {{ showAllScores ? '收起录分场次' : `查看其余 ${scoreable.length - scorePreviewCount} 场录分` }}
            </MiButton>
          </Card>
        </template>
        <SmallTitle :text="config?.entrantType === 'solo' ? '个人对阵表' : '队际对阵表'"><template #end>{{ cup?.teamMatches.length ?? 0 }} 场</template></SmallTitle>
        <p v-if="cup?.teamMatches.length" class="note">{{ boardNote }}</p>
        <FixtureRounds v-if="cup?.teamMatches.length && hasRounds" />
        <BracketView v-else-if="cup?.teamMatches.length" />
        <Card v-else><EmptyState icon="bracket" title="尚未安排对阵" :text="custom ? '参赛名单锁定后，裁判可在赛程中添加对阵。' : '锁定参赛名单后自动生成赛程。'" /></Card>
        <FixturePlanner v-if="custom && staff && snapshot.event.status === 'active'" />
        <FixtureStandings v-if="hasRounds" />
        <template v-if="cup?.championTeamId">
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
