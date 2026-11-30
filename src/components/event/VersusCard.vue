<script setup lang="ts">
import { computed } from 'vue';
import { bracketName, formatName, initial } from '../../lib/format';
import { snapshot } from '../../stores/event';
import { currentBestOf, currentTeamMatch, isCup, match, playerName, round, roundLabel, soloEvent, teamName, tournament } from '../../stores/round';
import { user } from '../../stores/session';
import Tag from '../../ui/Tag.vue';

// The current individual duel and its score, readiness and series length.
const sides = computed(() => (match.value?.players ?? [null, null]).map((id, side) => ({
  id, name: playerName(id), score: match.value?.scores[side] ?? 0, ready: !!id && !!round.value?.ready.includes(id), self: !!id && id === user.value?.id,
  team: isCup.value && !soloEvent.value ? teamName(match.value?.teamIds?.[side]) : '',
})));
const caption = computed(() => isCup.value && currentTeamMatch.value
  ? `${currentTeamMatch.value.code} · ${bracketName(currentTeamMatch.value.bracket)}`
  : `${formatName(snapshot.value?.event.format, tournament.value)} · 第 ${match.value?.stage ?? 1} 阶段`);
</script>

<template>
  <section class="versus squircle" :aria-label="`当前对阵：${sides[0]!.name} 对 ${sides[1]!.name}`">
    <div class="shade" aria-hidden="true" />
    <div class="caption"><span>{{ caption }}</span><span>BO{{ currentBestOf }}<template v-if="round"> · 第 {{ round.number }} 小局</template></span></div>
    <div class="board">
      <div v-for="(side, index) in sides" :key="index" class="side" :class="index ? 'b' : 'a'">
        <span class="avatar">{{ initial(side.name) }}</span>
        <h2 class="name">{{ side.name }}<small v-if="side.self">（我）</small></h2>
        <span v-if="side.team" class="team">{{ side.team }}</span>
        <Tag v-if="round" :tone="side.ready ? 'success' : 'default'">{{ side.ready ? '已准备' : '等待准备' }}</Tag>
      </div>
      <strong class="score tabular" aria-label="小局比分">{{ sides[0]!.score }}<i>:</i>{{ sides[1]!.score }}</strong>
    </div>
    <p class="state">{{ roundLabel }}</p>
  </section>
</template>

<style scoped>
.versus { position: relative; overflow: hidden; margin: 4px var(--page-margin) var(--card-gap); border-radius: var(--r-card); padding: 16px 16px 18px; color: #fff; background: #1B2232; isolation: isolate; }
.shade { position: absolute; inset: 0; z-index: -1; background: radial-gradient(ellipse at left bottom, #584047, transparent 60%), radial-gradient(ellipse at right top, #254b78, transparent 62%); }
[data-art="false"] .versus { background: var(--tint); color: var(--on-tint); }
[data-art="false"] .shade { display: none; }
.caption { display: flex; justify-content: space-between; gap: 12px; font-size: var(--t-footnote1); opacity: .82; }
.board { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 8px; margin-top: 18px; }
.side { display: grid; justify-items: center; gap: 6px; min-width: 0; text-align: center; }
.side.a { grid-column: 1; } .side.b { grid-column: 3; grid-row: 1; }
.avatar { display: grid; place-items: center; width: 46px; height: 46px; border-radius: 50%; font-size: 20px; font-weight: var(--w-bold); color: #fff; box-shadow: 0 0 0 2px rgba(255, 255, 255, .25); }
.a .avatar { background: #C2533F; } .b .avatar { background: #3E6FC9; }
.name { font-size: var(--t-main); font-weight: var(--w-bold); line-height: 1.3; overflow-wrap: anywhere; }
.name small { font-size: var(--t-footnote2); font-weight: 400; opacity: .8; }
.team { font-size: var(--t-footnote1); opacity: .78; overflow-wrap: anywhere; }
.side :deep(.tag) { background: rgba(255, 255, 255, .16); color: #fff; }
.side :deep(.tag.success) { background: rgba(54, 209, 103, .28); color: #C9F7D7; }
[data-art="false"] .side :deep(.tag) { background: color-mix(in srgb, var(--on-tint) 14%, transparent); color: var(--on-tint); }
.score { grid-column: 2; grid-row: 1; font-size: 44px; font-weight: var(--w-bold); letter-spacing: .02em; line-height: 1; white-space: nowrap; }
.score i { font-style: normal; opacity: .5; padding: 0 8px; }
.state { margin-top: 16px; text-align: center; font-size: var(--t-body2); opacity: .9; }
</style>
