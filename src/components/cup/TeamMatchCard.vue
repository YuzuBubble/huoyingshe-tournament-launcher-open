<script setup lang="ts">
import { computed } from 'vue';
import { bracketName, teamMatchState } from '../../lib/format';
import { push } from '../../nav/navigator';
import { cup, currentTeamMatch, currentTeams, soloEvent, teamName, teamLineupSize, teamById, tournament } from '../../stores/round';
import Card from '../../ui/Card.vue';
import Cell from '../../ui/Cell.vue';
import StatusCard from '../../ui/StatusCard.vue';
import Tag from '../../ui/Tag.vue';

// The current team match of the double-elimination bracket: each side's remaining starters, who has confirmed, and
// the individual duel length. KOF: the duel winner stays on, the loser is replaced; a team is out of this match only
// when its whole lineup has fallen.
const current = computed(() => currentTeamMatch.value);
function remaining(teamId: string) {
  const side = current.value?.teams.indexOf(teamId) ?? -1;
  const team = teamById(teamId);
  return Math.max(0, (team ? teamLineupSize(team) : 0) - (current.value?.eliminated[side]?.length || 0));
}
const tone = computed(() => current.value?.status === 'disputed' ? 'error' : current.value?.status === 'awaiting_confirmation' ? 'warning' : current.value?.status === 'active' ? 'success' : 'default');
</script>

<template>
  <StatusCard v-if="cup?.championTeamId" tone="success" icon="trophy" :headline="teamName(cup.championTeamId)" :summary="cup.runnerUpTeamId ? `亚军：${teamName(cup.runnerUpTeamId)}` : undefined">
    <template #tags><Tag tone="success">{{ tournament ? '赛事冠军' : '木叶杯冠军' }}</Tag></template>
  </StatusCard>
  <Card v-if="current" class="team-match">
    <header class="head">
      <span class="kicker">{{ current.code }} · {{ bracketName(current.bracket) }}</span>
      <Tag :tone="tone">{{ teamMatchState(current.status) }}</Tag>
    </header>
    <h2 class="title">{{ soloEvent ? '当前个人对阵' : '当前队际比赛' }}</h2>
    <div class="teams">
      <div v-for="team in currentTeams" :key="team.id" class="team">
        <strong>{{ team.name }}</strong>
        <span v-if="!soloEvent">剩余 {{ remaining(team.id) }} / {{ teamLineupSize(team) }} 人</span>
        <small v-if="current.confirmations.includes(team.id)">✓ 队际结果已确认</small>
      </div>
    </div>
    <p class="note">本场 BO{{ current.bestOf }}，先赢 {{ Math.floor(current.bestOf / 2) + 1 }} 局胜出。<template v-if="!soloEvent">胜者留场，败者换人。{{ current.bracket === 'reset' ? '重置决赛需重新提交出场顺序。' : '下一场队际比赛恢复选手出场资格。' }}</template></p>
    <Cell icon="list" :title="soloEvent ? '查看本场对决记录' : '出场顺序与个人对决记录'" arrow @click="push('team-match', { id: current.id })" />
  </Card>
</template>

<style scoped>
.head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 16px 16px 0; }
.kicker { font-size: var(--t-footnote1); color: var(--summary); }
.title { font-size: var(--t-title4); font-weight: var(--w-bold); padding: 6px 16px 0; }
.teams { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; padding: 14px 16px 4px; }
.team { display: grid; gap: 4px; min-width: 0; padding: 12px; border-radius: 12px; background: var(--field); }
.team strong { font-size: var(--t-main); font-weight: var(--w-bold); overflow-wrap: anywhere; }
.team span { font-size: var(--t-body2); color: var(--field-label); }
.team small { font-size: var(--t-footnote1); color: var(--on-success-container); font-weight: var(--w-medium); }
.note { font-size: var(--t-footnote1); color: var(--summary); line-height: 1.6; padding: 10px 16px 4px; }
</style>
