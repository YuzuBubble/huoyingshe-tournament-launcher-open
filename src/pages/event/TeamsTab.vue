<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import PublicBansCard from '../../components/cup/PublicBansCard.vue';
import EventBanners from '../../components/event/EventBanners.vue';
import type { CupTeam } from '../../cup-types';
import { scheduleNames } from '../../lib/format';
import type { Player } from '../../types';
import { push } from '../../nav/navigator';
import { action, connected, snapshot } from '../../stores/event';
import { busy } from '../../stores/feedback';
import { cup, lobby, cupSeriesLabel, playerName, staff } from '../../stores/round';
import { user } from '../../stores/session';
import Banner from '../../ui/Banner.vue';
import Card from '../../ui/Card.vue';
import Cell from '../../ui/Cell.vue';
import DeskSide from '../../ui/DeskSide.vue';
import Dialog from '../../ui/Dialog.vue';
import EmptyState from '../../ui/EmptyState.vue';
import InfoRow from '../../ui/InfoRow.vue';
import MiButton from '../../ui/MiButton.vue';
import Scaffold from '../../ui/Scaffold.vue';
import SmallTitle from '../../ui/SmallTitle.vue';
import Tag from '../../ui/Tag.vue';
import TextField from '../../ui/TextField.vue';

const emit = defineEmits<{ navigate: [tab: string] }>();
const tournament = computed(() => snapshot.value?.event.tournament);
const solo = computed(() => tournament.value?.entrantType === 'solo');
const manual = computed(() => tournament.value?.matchMode === 'manual');
const schedule = computed(() => tournament.value?.schedule ?? 'double');
const scheduleLabel = computed(() => scheduleNames[schedule.value]);
const players = computed(() => snapshot.value?.players ?? []);
const teams = computed(() => [...(cup.value?.teams || [])].sort((a, b) => a.seed - b.seed));
const editable = computed(() => staff.value && lobby.value && !cup.value?.locked);
const available = computed(() => !busy.value && connected.value);
const assigned = computed(() => new Set(teams.value.flatMap(team => team.playerIds)));
const unassigned = computed(() => players.value.filter(player => !assigned.value.has(player.id)));
const entrants = computed(() => solo.value ? players.value.length : teams.value.length);
const byes = computed(() => entrants.value > 1 ? 2 ** Math.ceil(Math.log2(entrants.value)) - entrants.value : 0);
const preset = computed(() => cup.value?.preset === 'muye-53');
const expectedSize = (team: CupTeam) => preset.value ? (team.playerIds.length === 5 ? 5 : 4) : cup.value?.rosterSize || 0;
const lockedReady = computed(() => solo.value ? entrants.value >= 2 && entrants.value <= 64
  : (preset.value ? teams.value.length === 13 && assigned.value.size === 53 && teams.value.filter(team => team.playerIds.length === 5).length === 1 : !!cup.value?.rosterSize && !!cup.value?.lineupSize && teams.value.length >= 2 && teams.value.length <= 16)
    && teams.value.every(team => team.playerIds.length === expectedSize(team) && team.playerIds.includes(team.captainId)));
const sizesOpen = ref(false);
const sizeEditorLabel = computed(() => {
  if (tournament.value) return sizesOpen.value ? '收起人数设置' : '调整队伍人数';
  return sizesOpen.value ? '收起测试人数设置' : '小规模联调人数设置';
});

const sizes = reactive<{ rosterSize: string | number; lineupSize: string | number }>({ rosterSize: '', lineupSize: '' });
function loadSizes() { sizes.rosterSize = cup.value?.rosterSize || ''; sizes.lineupSize = cup.value?.lineupSize || ''; }
watch([() => cup.value?.rosterSize, () => cup.value?.lineupSize], loadSizes, { immediate: true });
function toggleSizes() { if (sizesOpen.value) loadSizes(); sizesOpen.value = !sizesOpen.value; }
const lineupSize = computed(() => Number(manual.value ? sizes.rosterSize : sizes.lineupSize));
const validSizes = computed(() => Number.isInteger(Number(sizes.rosterSize)) && Number(sizes.rosterSize) >= 1 && Number(sizes.rosterSize) <= 8
  && Number.isInteger(lineupSize.value) && lineupSize.value >= 1 && lineupSize.value <= Number(sizes.rosterSize));
const configDirty = computed(() => !solo.value && !preset.value && (Number(sizes.rosterSize) !== cup.value?.rosterSize || lineupSize.value !== cup.value?.lineupSize));
const removing = ref<CupTeam | null>(null);
const removeOpen = computed({ get: () => !!removing.value, set: value => { if (!value) removing.value = null; } });
async function remove() { const team = removing.value; removing.value = null; if (team) await action('cup-remove-team', { teamId: team.id }); }

const offlineName = ref('');
async function addParticipant() {
  const name = offlineName.value.trim();
  if (name && available.value && await action('tournament-add-participant', { name })) offlineName.value = '';
}
const removingPlayer = ref<Player | null>(null);
const removePlayerOpen = computed({ get: () => !!removingPlayer.value, set: value => { if (!value) removingPlayer.value = null; } });
async function removeParticipant() {
  const player = removingPlayer.value;
  removingPlayer.value = null;
  if (player) await action('tournament-remove-participant', { playerId: player.id });
}

const bpReady = computed(() => tournament.value ? !tournament.value.bpEnabled || !!snapshot.value?.bpConfig?.confirmedAt
  : snapshot.value?.cupRules?.phase === 'locked' && (!snapshot.value.bpConfig || !!snapshot.value.bpConfig.confirmedAt));
const participantRows = computed(() => solo.value ? players.value : unassigned.value);
const rosterCheckLabel = computed(() => solo.value ? '2–64 位选手已报名'
  : preset.value ? '13 支人数齐全的队伍，均已指定队长' : '2–16 支人数齐全的队伍，均已指定队长');
const checks = computed(() => [
  ...(!solo.value ? [{ label: preset.value ? '53 人正式配置：12 队各 4 人，另 1 队 5 人' : '队伍人数已经确认', done: preset.value || (!!cup.value?.rosterSize && !!cup.value?.lineupSize && !configDirty.value) }] : []),
  { label: rosterCheckLabel.value, done: lockedReady.value },
  ...(!tournament.value ? [{ label: '公共四禁已复核锁定', done: snapshot.value?.cupRules?.phase === 'locked' }] : []),
  ...(snapshot.value?.bpConfig ? [{ label: tournament.value ? 'BP 忍者池及公共禁用已核对' : '本届 BP 忍者池已核对锁定', done: !!snapshot.value.bpConfig.confirmedAt }] : []),
]);
const startLabel = computed(() => !tournament.value ? '锁定队伍名单并生成双败赛程'
  : schedule.value === 'custom' ? '锁定名单并开始赛事' : '锁定名单并生成赛程');
const scheduleNote = computed(() => {
  if (schedule.value === 'custom') return '封盘后可到「赛程」安排对阵并录入比分。';
  if (schedule.value === 'round_robin') return '各参赛单位互相对阵一次，结果计入循环赛积分。';
  const firstRound = entrants.value > 1 ? `当前 ${entrants.value} ${solo.value ? '人' : '队'}，首轮 ${byes.value} 个轮空。` : `至少需要 2 ${solo.value ? '人' : '队'}。`;
  return schedule.value === 'double' ? `${firstRound}败者组晋级者赢下首场总决赛时，开启重置决赛。` : firstRound;
});
async function start() { if (await action('start-event') && manual.value) emit('navigate', 'schedule'); }
</script>

<template>
  <Scaffold :title="solo ? '选手与规则' : '队伍与规则'">
    <template #subtitle><span>{{ solo ? `${players.length} 人` : `${teams.length} 队 · ${assigned.size} 人` }}</span><Tag :tone="cup?.locked ? 'success' : 'primary'">{{ cup?.locked ? '名单已封盘' : '报名中' }}</Tag></template>
    <template v-if="cup">
      <EventBanners />
      <DeskSide :order="1">
      <section class="intro squircle">
        <div class="intro-decoration" aria-hidden="true"></div>
        <div class="intro-text">
          <h2>{{ cup.locked ? '参赛名单已封盘' : solo ? '核对参赛选手' : '录入参赛队伍' }}</h2>
          <p v-if="manual">{{ solo ? '裁判可登记线下选手。封盘后在赛程中录入对阵结果。' : '登记参赛选手后按实际队伍分组，封盘后在赛程中录入比赛比分。' }}</p>
          <p v-else-if="!solo">个人对决胜者继续出场，败者换成本队下一人。一队所有出场选手都落败，才记一次队伍失利。</p>
          <p v-else>参加本赛的选手使用加入码报名，封盘时按登记顺序生成赛程。</p>
        </div>
      </section>

      <SmallTitle text="人数与赛制" />
      <Card>
        <InfoRow v-if="tournament" label="赛程" :value="`${scheduleLabel}${tournament.thirdPlace ? ' · 设季军赛' : ''}`" />
        <InfoRow v-if="tournament" label="执行方式" :value="manual ? '线下独立录分' : '火影房间'" />
        <InfoRow label="参赛配置" :value="solo ? '个人赛' : preset ? '53 人 / 13 队，全员上场' : tournament ? '团队赛' : '自定义人数（测试或历史赛事）'" />
        <InfoRow label="个人对决" :value="schedule === 'round_robin' || schedule === 'custom' ? `BO${cup.regularBestOf}` : cupSeriesLabel" />
        <InfoRow v-if="preset" label="各队人数" value="12 队各 4 人，另 1 队 5 人" />
        <InfoRow v-if="!solo && !preset && (tournament || !editable)" :label="manual ? '每队登记人数' : '每队登记 / 每场出场'"
          :value="manual ? `${cup.rosterSize ?? '未定'} 人` : `${cup.rosterSize ?? '未定'} 人 / ${cup.lineupSize ?? '未定'} 人`" />
        <div v-if="editable && !solo" class="pad grid">
          <MiButton variant="text" @click="toggleSizes">{{ sizeEditorLabel }}</MiButton>
        </div>
      </Card>
      <Card v-if="editable && !solo && (sizesOpen || (!tournament && !preset))">
        <form class="pad grid" @submit.prevent="action('cup-configure', { rosterSize: Number(sizes.rosterSize), lineupSize })">
          <div :class="manual ? 'grid' : 'two'">
            <TextField v-model="sizes.rosterSize" label="每队登记人数" type="number" min="1" max="8" required inputmode="numeric" />
            <TextField v-if="!manual" v-model="sizes.lineupSize" label="每场出场人数" type="number" min="1" :max="Number(sizes.rosterSize) || 8" required inputmode="numeric" />
          </div>
          <p v-if="!manual" class="note">例如登记 4 人、出场 3 人，每场另 1 人休息。出场顺序在每场队际比赛前提交。</p>
          <MiButton type="submit" :disabled="!available || !validSizes || (!preset && !configDirty)">保存人数设置</MiButton>
        </form>
      </Card>
      </DeskSide>

      <template v-if="manual && editable">
        <SmallTitle text="登记线下选手" />
        <Card>
          <form class="pad grid" @submit.prevent="addParticipant">
            <TextField v-model="offlineName" label="选手姓名或昵称" required maxlength="40" />
            <MiButton type="submit" icon="plus" :disabled="!available || !offlineName.trim()">登记选手</MiButton>
          </form>
        </Card>
      </template>
      <template v-if="!solo">
      <SmallTitle text="已录入队伍"><template #end>{{ teams.length }} 队</template></SmallTitle>
      <Card v-if="!teams.length"><EmptyState icon="team" title="还没有队伍" :text="manual ? '登记选手后，按实际报名分队。' : '选手加入赛事后，按报名名单分队。'" /></Card>
      <article v-for="team in teams" :key="team.id" class="team card squircle cup-team-row">
        <header class="team-head">
          <span class="seed tabular">{{ team.seed }}</span>
          <h3>{{ team.name }}</h3>
          <Tag :tone="team.playerIds.length === expectedSize(team) ? 'success' : 'warning'">{{ team.playerIds.length }} / {{ expectedSize(team) || '待定' }} 人</Tag>
        </header>
        <p class="captain">队长：{{ playerName(team.captainId) }}<template v-if="cup.locked"> · 队际失利 {{ team.losses || 0 }} 次{{ schedule === 'double' && team.losses >= 2 ? ' · 已淘汰' : '' }}</template></p>
        <ul class="roster"><li v-for="id in team.playerIds" :key="id" :class="{ self: id === user?.id, captain: id === team.captainId }">{{ playerName(id) }}{{ id === user?.id ? '（我）' : '' }}</li></ul>
        <div v-if="editable" class="team-actions">
          <MiButton small icon="edit" :disabled="!available" @click="push('team-editor', { teamId: team.id })">编辑队伍</MiButton>
          <MiButton small variant="text" :disabled="!available" @click="removing = team">移除队伍</MiButton>
        </div>
      </article>
      <Card v-if="editable"><Cell icon="plus" title="新增队伍" arrow @click="push('team-editor')" /></Card>
      </template>
      <template v-if="solo || participantRows.length">
        <SmallTitle :text="solo ? '参赛选手' : '尚未分队的选手'"><template #end>{{ participantRows.length }} 人</template></SmallTitle>
        <Card v-if="!participantRows.length"><EmptyState icon="team" title="尚无选手报名" :text="manual ? '可登记线下选手，也可分享加入码。' : '选手使用赛事加入码报名。'" /></Card>
        <Card v-else-if="manual && editable">
          <InfoRow v-for="player in participantRows" :key="player.id" :label="player.name">
            <MiButton v-if="player.offline" small variant="text" :disabled="!available" @click="removingPlayer = player">移除登记</MiButton>
            <span v-else>账号选手</span>
          </InfoRow>
        </Card>
        <Card v-else pad><ul class="roster"><li v-for="player in participantRows" :key="player.id">{{ player.name }}</li></ul></Card>
      </template>

      <DeskSide :order="2">
      <PublicBansCard v-if="!tournament || tournament.bpEnabled" />

      <template v-if="!cup.locked">
        <SmallTitle :text="tournament ? '封盘名单' : '封盘并生成双败赛程'" />
        <Card>
          <ul class="checks">
            <li v-for="check in checks" :key="check.label" :class="{ done: check.done }"><span class="tick">{{ check.done ? '✓' : '' }}</span>{{ check.label }}</li>
          </ul>
          <p class="note">{{ scheduleNote }}</p>
          <Banner v-if="!solo && unassigned.length" tone="warning">另有 {{ unassigned.length }} 位已加入但未分队的选手。签表以已登记的队伍为准。</Banner>
          <div class="pad">
            <MiButton v-if="staff" variant="primary" wide icon="lock" :disabled="!available || !lockedReady || configDirty || !bpReady" @click="start">{{ startLabel }}</MiButton>
            <p v-else class="note flush">由裁判完成封盘。封盘后人数、队伍和签位不再修改。</p>
          </div>
        </Card>
      </template>
      <Card v-else><Cell icon="bracket" :title="tournament ? '查看赛程' : '查看双败签表'" arrow @click="emit('navigate', 'schedule')" /></Card>
      </DeskSide>
    </template>

    <Dialog v-model:open="removeOpen" :title="`移除 ${removing?.name ?? ''}？`" summary="移除后，这些选手回到未分队名单。">
      <template #actions>
        <MiButton @click="removing = null">取消</MiButton>
        <MiButton variant="primary" :disabled="!available" @click="remove">确认移除</MiButton>
      </template>
    </Dialog>
    <Dialog v-model:open="removePlayerOpen" :title="`移除 ${removingPlayer?.name ?? ''} 的登记？`">
      <template #actions>
        <MiButton @click="removingPlayer = null">取消</MiButton>
        <MiButton variant="primary" :disabled="!available" @click="removeParticipant">确认移除</MiButton>
      </template>
    </Dialog>
  </Scaffold>
</template>

<style scoped>
.intro { position: relative; overflow: hidden; margin: 4px var(--page-margin) var(--card-gap); border-radius: var(--r-card); background: var(--card); }
.intro-decoration { height: 80px; background: linear-gradient(to bottom, transparent, var(--card)), repeating-linear-gradient(120deg, var(--tint) 0 28px, var(--card) 28px 30px, var(--tint) 30px 50px); }
[data-art="false"] .intro-decoration { display: none; }
.intro-text { position: relative; padding: 0 16px 16px; margin-top: -26px; display: grid; gap: 6px; }
[data-art="false"] .intro-text { margin-top: 0; padding-top: 16px; }
.intro-text h2 { font-size: var(--t-title4); font-weight: var(--w-bold); }
.intro-text p { font-size: var(--t-body2); color: var(--summary); line-height: 1.55; }
.pad { padding: 16px; }
.grid { display: grid; gap: 12px; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.note { font-size: var(--t-footnote1); color: var(--summary); line-height: 1.6; padding: 4px 16px 12px; }
.note.flush, .grid .note { padding: 0; }
.card { margin: 0 var(--page-margin) var(--card-gap); border-radius: var(--r-card); background: var(--card); }
.team { padding: 14px 16px 16px; display: grid; gap: 8px; }
.team-head { display: flex; align-items: center; gap: 10px; }
.team-head h3 { flex: 1; min-width: 0; font-size: var(--t-main); font-weight: var(--w-bold); overflow-wrap: anywhere; }
.seed { display: grid; place-items: center; min-width: 28px; height: 28px; border-radius: 8px; background: var(--field); font-size: var(--t-footnote1); font-weight: var(--w-bold); color: var(--field-label); }
.captain { font-size: var(--t-body2); color: var(--summary); }
.roster { list-style: none; display: flex; flex-wrap: wrap; gap: 8px; }
.roster li { padding: 6px 10px; border-radius: 10px; background: var(--field); font-size: var(--t-body2); overflow-wrap: anywhere; }
.roster .captain { box-shadow: inset 0 0 0 1.5px var(--primary); background: var(--tint); color: var(--on-tint); }
.roster .self { font-weight: var(--w-bold); }
.team-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 4px; }
.checks { list-style: none; display: grid; gap: 10px; padding: 16px 16px 8px; }
.checks li { display: flex; align-items: center; gap: 10px; font-size: var(--t-body2); color: var(--summary); }
.checks .done { color: var(--on-surface); }
.tick { display: grid; place-items: center; width: 22px; height: 22px; border-radius: 50%; background: var(--field); color: var(--on-primary); font-size: 12px; font-weight: var(--w-bold); flex-shrink: 0; }
.done .tick { background: var(--primary); }
:deep(.card .banner) { margin: 0 16px 12px; }
</style>
