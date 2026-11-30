<script setup lang="ts">
import { computed, reactive, watch } from 'vue';
import { serverNow } from '../../stores/clock';
import { action, connected, snapshot } from '../../stores/event';
import { busy } from '../../stores/feedback';
import { cup, paused, round } from '../../stores/round';
import { user } from '../../stores/session';
import type { PreparationSide } from '../../types';
import Banner from '../../ui/Banner.vue';
import MiButton from '../../ui/MiButton.vue';
import SmallTitle from '../../ui/SmallTitle.vue';
import Tag from '../../ui/Tag.vue';
import TextField from '../../ui/TextField.vue';

// Each side bans two and then locks three ninjas, a scroll and a summon. A side's submission locks at once and both
// are revealed only when both are in; until then the server sends "submitted" without the names, and nothing here
// guesses them. The referee confirms the bans before lineups open, then confirms the lineups against the game room.
const prep = computed(() => snapshot.value?.roundPreparation ?? null);
const bothLineupsSubmitted = computed(() => prep.value?.sides.length === 2 && prep.value.sides.every(side => side.lineupSubmitted));
function canViewLoadout(side: PreparationSide) {
  return side.lineupSubmitted && (bothLineupsSubmitted.value || side.playerId === user.value?.id);
}
const disabled = computed(() => busy.value || !connected.value || paused.value);
const forms = reactive<Record<string, { bans: string[]; ninjas: string[]; scroll: string; summon: string; reason: string }>>({});
const form = (teamId: string) => (forms[teamId] ??= { bans: ['', ''], ninjas: ['', '', ''], scroll: '', summon: '', reason: '' });
// Only a new round clears drafts; a poll or the other side's submission never does.
watch(() => round.value?.id, () => { for (const key of Object.keys(forms)) delete forms[key]; });
function needsProxyReason(side: PreparationSide) {
  const team = cup.value?.teams.find(entry => entry.id === side.teamId);
  return user.value?.id !== side.playerId && user.value?.id !== team?.captainId;
}
const lineupLate = computed(() => !!prep.value?.bansConfirmedAt && !prep.value.confirmedAt && serverNow.value - prep.value.bansConfirmedAt > 180000);
const status = computed(() => prep.value?.confirmedAt ? '裁判已确认' : prep.value?.bansConfirmedAt ? '提交并核对阵容' : '每队各禁两名');
function submitBans(teamId: string) { void action('rules-submit-bans', { teamId, names: [...form(teamId).bans], reason: form(teamId).reason }); }
function submitLineup(teamId: string) {
  const value = form(teamId);
  void action('rules-submit-lineup', { teamId, ninjas: [...value.ninjas], scroll: value.scroll, summon: value.summon, reason: value.reason });
}
</script>

<template>
  <template v-if="prep">
    <SmallTitle text="本小局禁选与阵容"><template #end><Tag :tone="prep.confirmedAt ? 'success' : 'primary'">{{ status }}</Tag></template></SmallTitle>
    <Banner v-if="prep.replayed" tone="success">本局为重赛，沿用原禁用、忍者、秘卷、通灵及顺序。</Banner>
    <Banner v-if="lineupLate" tone="error">提交阵容已超过 3 分钟，请裁判核实准备情况并按规则处理。</Banner>
    <article v-for="side in prep.sides" :key="side.teamId" class="rules-side card squircle">
      <header class="side-head">
        <h3>{{ side.teamName }}</h3>
        <Tag :tone="side.banSubmitted ? 'success' : 'default'">{{ side.banSubmitted ? '禁用已锁定' : '禁用待提交' }}</Tag>
        <Tag v-if="prep.bansConfirmedAt" :tone="side.lineupSubmitted ? 'success' : 'default'">{{ side.lineupSubmitted ? '阵容已锁定' : '阵容待提交' }}</Tag>
      </header>
      <dl class="facts">
        <div><dt>单局禁用</dt><dd>{{ side.bans ? side.bans.join('、') : side.banSubmitted ? '已锁定，等待双方提交后公开' : '尚未提交' }}</dd></div>
        <template v-if="side.lineup">
          <div><dt>忍者</dt><dd>{{ side.lineup.ninjas.join(' → ') }}</dd></div>
          <template v-if="canViewLoadout(side)">
            <div><dt>秘卷</dt><dd>{{ side.lineup.scroll }}</dd></div>
            <div><dt>通灵</dt><dd>{{ side.lineup.summon }}</dd></div>
          </template>
          <div v-else-if="side.lineupSubmitted"><dt>秘卷通灵</dt><dd>已锁定，双方提交后公开</dd></div>
        </template>
        <div v-else-if="side.lineupSubmitted"><dt>阵容</dt><dd>已锁定，等待双方提交后公开</dd></div>
      </dl>
      <form v-if="side.canSubmit && !side.banSubmitted && !round?.startedAt" class="side-form" @submit.prevent="submitBans(side.teamId)">
        <TextField v-for="i in 2" :key="i" v-model="form(side.teamId).bans[i - 1]" :label="`禁用 ${i}`" maxlength="80" required />
        <TextField v-if="needsProxyReason(side)" v-model="form(side.teamId).reason" label="裁判代录原因" minlength="2" maxlength="240" required help="本方确认方式及依据" />
        <MiButton type="submit" :disabled="disabled">提交并锁定 {{ side.teamName }} 两项禁用</MiButton>
      </form>
      <form v-if="prep.bansConfirmedAt && side.canSubmit && !side.lineupSubmitted && !round?.startedAt" class="side-form" @submit.prevent="submitLineup(side.teamId)">
        <TextField v-for="i in 3" :key="i" v-model="form(side.teamId).ninjas[i - 1]" :label="`第 ${i} 位忍者`" maxlength="80" required />
        <TextField v-model="form(side.teamId).scroll" label="秘卷及顺序" maxlength="120" required help="按确认的使用顺序填写" />
        <TextField v-model="form(side.teamId).summon" label="通灵及顺序" maxlength="120" required />
        <TextField v-if="needsProxyReason(side)" v-model="form(side.teamId).reason" label="裁判代录原因" minlength="2" maxlength="240" required />
        <MiButton type="submit" variant="primary" :disabled="disabled">提交并锁定 {{ side.teamName }} 阵容</MiButton>
      </form>
    </article>
    <div v-if="prep.canReferee" class="confirm">
      <MiButton v-if="!prep.bansConfirmedAt" variant="primary" wide :disabled="disabled || !prep.sides.every(side => side.banSubmitted)" @click="action('rules-confirm-bans')">已核对两队单局禁用，开始提交阵容</MiButton>
      <MiButton v-else-if="!prep.confirmedAt" variant="primary" wide :disabled="disabled || !prep.sides.every(side => side.lineupSubmitted)" @click="action('rules-confirm-lineups')">确认双方阵容与游戏内设置一致</MiButton>
      <Banner v-else tone="success">本局禁选已确认，可继续由裁判确认入席并授权开赛。</Banner>
    </div>
    <p class="note">按游戏内完整名称和形态填写。双方提交后，同时公开秘卷与通灵。请先由裁判确认两队禁用，再提交三名忍者、秘卷和通灵。</p>
  </template>
</template>

<style scoped>
.card { margin: 0 var(--page-margin) var(--card-gap); border-radius: var(--r-card); background: var(--card); padding: 16px; display: grid; gap: 12px; }
.side-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.side-head h3 { flex: 1 1 100%; font-size: var(--t-main); font-weight: var(--w-bold); overflow-wrap: anywhere; }
.facts { margin: 0; display: grid; gap: 6px; }
.facts div { display: grid; grid-template-columns: 4.5em 1fr; gap: 8px; font-size: var(--t-body2); line-height: 1.5; }
.facts dt { color: var(--summary); }
.facts dd { margin: 0; overflow-wrap: anywhere; }
.side-form { display: grid; gap: 12px; padding-top: 4px; }
.side-form :deep(.button) { justify-self: stretch; }
.confirm { margin: 0 0 var(--card-gap); padding: 0 var(--page-margin); }
.confirm :deep(.banner) { margin: 0; }
.note { font-size: var(--t-footnote1); color: var(--summary); line-height: 1.6; padding: 0 28px 12px; }
</style>
