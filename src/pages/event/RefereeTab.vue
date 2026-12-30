<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import OrdersCard from '../../components/cup/OrdersCard.vue';
import ResultConfirmCard from '../../components/cup/ResultConfirmCard.vue';
import RoundPrepCard from '../../components/cup/RoundPrepCard.vue';
import EventBanners from '../../components/event/EventBanners.vue';
import RefereeRooms from '../../components/event/RefereeRooms.vue';
import FlowSteps from '../../components/referee/FlowSteps.vue';
import SpectatorCard from '../../components/event/SpectatorCard.vue';
import { timeLabel } from '../../lib/format';
import { push } from '../../nav/navigator';
import { readClipboard } from '../../native';
import { desktop } from '../../stores/appearance';
import { act, action, connected, snapshot } from '../../stores/event';
import { controllerLabel, controllerReady, controllerTone } from '../../stores/controller';
import { busy, run, toast } from '../../stores/feedback';
import { active, bothReady, bpReady, canOfficiate, canRequestInvite, countdown, currentBestOf, currentDesk, independentStaff, inPrimaryRoom, inviteRequestLabel, isCup, manualEvent, match, myDesk, paused, playerName, remaining, renewWait,
  round, roundLabel, soloEvent, staff } from '../../stores/round';
import Banner from '../../ui/Banner.vue';
import BottomSheet from '../../ui/BottomSheet.vue';
import Card from '../../ui/Card.vue';
import Cell from '../../ui/Cell.vue';
import DeskSide from '../../ui/DeskSide.vue';
import CheckCell from '../../ui/CheckCell.vue';
import Dropdown from '../../ui/Dropdown.vue';
import EmptyState from '../../ui/EmptyState.vue';
import InfoRow from '../../ui/InfoRow.vue';
import MiButton from '../../ui/MiButton.vue';
import Scaffold from '../../ui/Scaffold.vue';
import SmallTitle from '../../ui/SmallTitle.vue';
import Tag from '../../ui/Tag.vue';
import TextField from '../../ui/TextField.vue';

// The referee decides when to take a code; readiness, expiry and failures never request one. The host phone only
// carries out explicit commands. Seated, start, end, result and clear all follow the server, and the next round
// needs both the result and the clear.
defineEmits<{ navigate: [tab: string] }>();
const selectedWinner = ref('');
const editingResult = ref(false);
const uncertainChecked = ref(false);
const manualOpen = ref(false);
const manualInvite = ref('');
const inviteAge = ref('');
const pauseOpen = ref(false);
const pauseReason = ref('');
// Round-scoped drafts clear only when the round changes, never on a poll.
watch([() => round.value?.id, canOfficiate], () => {
  selectedWinner.value = ''; editingResult.value = false; uncertainChecked.value = false;
  manualOpen.value = false; manualInvite.value = ''; inviteAge.value = '';
});

const players = computed(() => (match.value?.players ?? []).filter((id): id is string => !!id).map(id => ({ value: id, label: playerName(id) })));
const requestState = computed(() => round.value?.inviteRequest?.status ?? '');
const uncertain = computed(() => ['start_uncertain', 'starting'].includes(round.value?.status || ''));
const recentAudit = computed(() => snapshot.value?.audit.slice(0, 4) ?? []);
const preparationReady = computed(() => !snapshot.value?.cupRules || !!snapshot.value.roundPreparation?.canStart);
const pendingExternal = computed(() => snapshot.value?.cup?.teamMatches.filter(item => item.status === 'external').length ?? 0);
const waitingExternal = computed(() => pendingExternal.value > 0 && !snapshot.value?.cup?.currentTeamMatchId);
const rooms = computed(() => snapshot.value?.refereeRooms ?? []);
const pauseLabel = computed(() => (paused.value ? '恢复' : '暂停') + (rooms.value.length > 1 ? `全部 ${rooms.value.length} 场` : '赛事'));

function recordResult() { void run(async () => { await act('record-result', { winnerId: selectedWinner.value }); editingResult.value = false; }); }
function cancelStart() { void run(async () => { await act('cancel-start', { acknowledgeUncertain: uncertainChecked.value }); uncertainChecked.value = false; }); }
function readInvitation() { void run(async () => { manualInvite.value = await readClipboard(); }); }
async function submitInvite() {
  const ok = await run(async () => {
    if (!manualInvite.value.trim()) throw new Error('请粘贴游戏中刚复制的完整邀请码');
    if (!/^\d+$/.test(String(inviteAge.value))) throw new Error('请填写距离首次复制经过的秒数；重复复制不重新计时');
    await act('submit-invite', { text: manualInvite.value, ageSeconds: Number(inviteAge.value) });
    manualInvite.value = ''; inviteAge.value = ''; toast('邀请码已提交给本轮选手', 'success');
  });
  if (ok) manualOpen.value = false;
}
async function pause() { if (await action('pause', { reason: pauseReason.value.trim() })) { pauseOpen.value = false; pauseReason.value = ''; } }
</script>

<template>
  <Scaffold title="裁判工作区">
    <template #subtitle>
      <Tag v-if="currentDesk" tone="solid">{{ currentDesk.room }} 场 · {{ currentDesk.code }}</Tag>
      <Tag :tone="paused ? 'warning' : 'primary'">{{ waitingExternal && !paused ? '等待外部赛果' : roundLabel }}</Tag>
    </template>
    <template #actions>
      <MiButton v-if="snapshot?.event.status === 'active'" class="pause-action" small :variant="paused ? 'primary' : 'default'" :icon="paused ? 'play' : 'pause'" :disabled="busy || !connected"
        @click="paused ? action('resume') : (pauseOpen = true)">{{ pauseLabel }}</MiButton>
    </template>
    <template v-if="snapshot && staff">
      <EventBanners />
      <RefereeRooms v-if="snapshot.event.status === 'active' && (rooms.length || !inPrimaryRoom)" :rooms="rooms" />
      <Card v-if="isCup && !independentStaff">
        <Cell icon="match" title="进入我的对局" summary="你是本场参赛选手，请由其他裁判执裁。" arrow @click="$emit('navigate', 'match')" />
      </Card>

      <Card v-if="manualEvent">
        <Cell icon="list" title="赛程与录分" summary="选择双方已确定的场次，录入现场比分" arrow @click="$emit('navigate', 'schedule')" />
      </Card>
      <section v-else-if="match && round" class="duel squircle">
        <div class="duel-names">
          <strong>{{ playerName(match.players[0]) }}</strong><span class="score tabular">{{ match.scores[0] }} : {{ match.scores[1] }}</span><strong>{{ playerName(match.players[1]) }}</strong>
        </div>
        <span class="duel-meta">BO{{ currentBestOf }} · 第 {{ round.number }} 小局</span>
        <FlowSteps />
      </section>
      <Card v-else>
        <EmptyState v-if="waitingExternal" icon="list" title="等待外部赛果" :text="`还有 ${pendingExternal} 场外部比赛待登记。录入结果后，签表会继续推进。`" />
        <EmptyState v-else icon="referee" title="当前没有需要处理的小局" :text="isCup ? '等待队际出场顺序或赛果确认；轮到下一场时这里会出现。' : '等待下一组对阵。'" />
        <Cell v-if="waitingExternal" icon="bracket" title="前往赛程登记外部赛果" arrow @click="$emit('navigate', 'schedule')" />
        <Cell v-else-if="snapshot.event.status === 'lobby' && isCup" icon="team" title="录入并锁定选手名单" summary="前往报名与规则，核对后封盘" arrow @click="$emit('navigate', 'teams')" />
      </Card>

      <Banner v-if="currentDesk?.claimId && !currentDesk.mine">当前由 {{ currentDesk.refereeName }} 执裁 {{ currentDesk.code }}。请先交接再操作。</Banner>
      <Banner v-else-if="currentDesk && myDesk && !currentDesk.mine">你已认领 {{ myDesk.room }} 场 {{ myDesk.code }}，请返回该场执裁或先释放。</Banner>
      <template v-if="canOfficiate && round && match">
        <RoundPrepCard v-if="snapshot.cupRules && (snapshot.bpConfig || snapshot.roundPreparation?.canReferee)" />
        <template v-if="!round.startedAt && !round.seatedConfirmed">
          <SmallTitle text="裁判决定取码时机" />
          <Card>
            <InfoRow label="双方准备" :value="`${round.ready.length} / 2`" :tone="bothReady ? 'success' : 'default'" />
            <InfoRow v-if="snapshot.bpConfig" label="选手 BP" :value="bpReady ? '双方已完成' : '等待双方完成禁选与阵容'" :tone="bpReady ? 'success' : 'warning'" />
            <InfoRow label="房主设备" :value="controllerLabel" :tone="controllerTone" />
            <InfoRow v-if="round.invite" label="当前邀请码" :value="remaining > 0 ? `剩余 ${remaining} 秒` : '已过期'" :tone="remaining >= 10 ? 'success' : 'error'" />
            <InfoRow v-if="requestState" label="取码请求" :value="({ pending: '等待房主设备领取', executing: '房主正在取码', succeeded: '已完成', failed: '失败', cancelled: '已取消', uncertain: '结果未知' } as Record<string, string>)[requestState] || requestState" />
            <div class="pad">
              <MiButton variant="primary" wide icon="bolt" :disabled="!canRequestInvite || !controllerReady" @click="action('request-invite')">{{ inviteRequestLabel }}</MiButton>
              <p class="helper">房主手机自动复制并上传邀请码；同一个码不因重复复制续期，过期后也须由你重新请求。{{ renewWait ? `首次复制 65 秒后才能换码，避免取到同一个旧码。` : '' }}</p>
              <p v-if="round.invite?.raw" class="helper">已发给本轮两名选手，剩余 {{ remaining }} 秒。让选手在自己的 App 点击进入游戏。</p>
            </div>
            <Banner v-if="round.inviteRetryRequired" tone="warning">上次取码失败或超时，系统不会自动重试。核实房主手机后再次请求，或改为手动提交。</Banner>
            <Banner v-if="round.lastError" tone="error" role="alert">{{ round.lastError }}</Banner>
            <Cell icon="edit" title="备用：裁判手动提交邀请码" :summary="bpReady ? '房主设备不可用时，粘贴游戏中复制的原文' : '双方完成 BP 后开放'" arrow :disabled="!bpReady" @click="manualOpen = true" />
          </Card>
        </template>

        <SmallTitle text="开赛流程" />
        <Card>
          <div class="pad stack">
            <template v-if="!round.startedAt">
              <MiButton variant="primary" wide icon="team" :disabled="!active || !bothReady || round.seatedConfirmed || !preparationReady" @click="action('confirm-seated')">确认双方身份正确且已入席</MiButton>
              <p v-if="!preparationReady && !round.seatedConfirmed" class="helper">{{ snapshot.bpConfig ? '等待双方完成 BP，再取码入房；确认入席时核对双方身份及游戏内阵容。' : '请先完成并确认本局双方禁选与阵容。' }}</p>
              <MiButton variant="primary" wide icon="play" :disabled="!active || !round.seatedConfirmed || !!round.startAt || !controllerReady" @click="action('authorize-start')">
                {{ round.startAt ? `已授权 · ${countdown ? `${countdown} 秒` : '等待设备'}` : `授权房主开赛 · ${snapshot.event.countdownSeconds} 秒倒计时` }}</MiButton>
              <CheckCell v-if="uncertain" v-model="uncertainChecked" title="我已查看游戏，确认尚未开始切磋；允许撤销未知结果的指令" />
              <MiButton v-if="round.startAt" variant="danger" wide :disabled="!connected || busy" @click="cancelStart">撤销本次开赛授权</MiButton>
              <MiButton wide :disabled="!active || !round.seatedConfirmed" @click="action('manual-start')">我已在游戏中手动开始</MiButton>
              <MiButton v-if="round.status === 'seated'" variant="danger" wide :disabled="!active" @click="action('revoke-seated')">选手离席，撤销入席确认及观战入口</MiButton>
            </template>
            <MiButton v-else-if="!round.endedAt" variant="primary" wide icon="clock" :disabled="!active" @click="action('end-game')">确认本局比赛已结束</MiButton>
            <Banner v-else tone="success">本局已结束，请在下方录入结果并确认清场。</Banner>
            <p class="helper">房主执行点击只代表系统完成了手势，不代表游戏已开赛；请以游戏画面为准。</p>
          </div>
        </Card>

        <SpectatorCard />
        <SmallTitle text="比赛结算" />
        <Card>
          <template v-if="!round.resultRecorded || editingResult">
            <Dropdown v-model="selectedWinner" title="本小局胜者" summary="只能选择本轮两名选手" :options="players" placeholder="选择已确认的胜者" :disabled="!active || !round.endedAt" />
            <div class="pad"><MiButton variant="primary" wide :disabled="!active || !round.endedAt || !selectedWinner" @click="recordResult">确认本局结果</MiButton></div>
          </template>
          <Cell v-else icon="check" :title="`本局胜者：${playerName(round.resultWinnerId)}`" summary="推进前仍可修正">
            <template #end><MiButton small variant="text" @click="editingResult = true; selectedWinner = round.resultWinnerId || ''">修正结果</MiButton></template>
          </Cell>
          <div class="pad stack">
            <MiButton wide icon="exit" :disabled="!active || !round.endedAt || round.clearConfirmed" @click="action('confirm-clear')">{{ round.clearConfirmed ? '已确认选手席清空' : '确认两位选手已退出，席位已清空' }}</MiButton>
            <MiButton variant="primary" wide trailing-icon="forward" :disabled="!active || !round.resultRecorded || !round.clearConfirmed" @click="action('advance')">完成本局，按赛制继续</MiButton>
            <p class="helper">录分与清场两项都完成后，才允许推进到下一小局或下一组对阵；二者先后不限。</p>
          </div>
        </Card>
      </template>

      <DeskSide v-if="isCup && !manualEvent && !soloEvent && (canOfficiate || !independentStaff)" :order="1">
        <OrdersCard />
        <ResultConfirmCard />
      </DeskSide>

      <DeskSide :order="2">
        <SmallTitle text="记录与异常" />
        <Card>
          <Cell v-if="isCup && !manualEvent && canOfficiate && snapshot.event.status === 'active'" icon="shield" title="异常处理与判罚" summary="重交出场顺序、BP 事故、重开与判负" arrow @click="push('rulings')" />
          <Cell v-if="pendingExternal && !waitingExternal" icon="bracket" title="查看待登记的外部赛果" :summary="`${pendingExternal} 场`" arrow @click="$emit('navigate', 'schedule')" />
          <ol v-if="desktop && recentAudit.length" class="recent" aria-label="最近记录">
            <li v-for="item in recentAudit" :key="item.id"><span class="recent-time tabular">{{ timeLabel(item.at) }}</span><span class="recent-text">{{ item.message }}</span></li>
          </ol>
          <Cell icon="list" title="赛事时间线" :summary="desktop ? '查看全部记录' : recentAudit[0] ? `${recentAudit[0].message} · ${timeLabel(recentAudit[0].at)}` : '暂无记录'" arrow @click="push('audit')" />
        </Card>
      </DeskSide>
    </template>

    <BottomSheet v-model:open="manualOpen" title="手动提交本轮邀请码">
      <form id="manual-invite" class="sheet-form" @submit.prevent="submitInvite">
        <TextField v-model="manualInvite" label="完整邀请码" multiline :rows="3" required maxlength="4096" mono help="粘贴游戏中房主复制的原文，保留全部符号和文字">
          <template #trailing><MiButton small variant="text" :disabled="busy" @click="readInvitation">从剪贴板读取</MiButton></template>
        </TextField>
        <TextField v-model="inviteAge" label="距首次复制已过去（秒）" type="number" min="0" max="54" required inputmode="numeric" help="不是距离再次复制的时间。若不知道首次复制时间，请等待旧码过期后重新获取；过期码不能作为新码上传。" />
      </form>
      <template #actions>
        <MiButton @click="manualOpen = false">取消</MiButton>
        <MiButton type="submit" form="manual-invite" variant="primary" :disabled="!canOfficiate || !active || !bothReady || !bpReady || !!round?.startedAt">提交给本轮选手</MiButton>
      </template>
    </BottomSheet>

    <BottomSheet v-model:open="pauseOpen" title="暂停赛事">
      <p v-if="rooms.length > 1" class="sheet-text">这会同时暂停全部 {{ rooms.length }} 场比赛。</p>
      <p class="sheet-text">暂停后停止发码、准备、开赛授权和房主命令；已开始的小局仍可录分和清场。恢复后继续原小局，倒计时扣除暂停时长。</p>
      <TextField v-model="pauseReason" label="暂停原因（可选）" maxlength="200" help="会显示给所有参与者" />
      <template #actions>
        <MiButton @click="pauseOpen = false">取消</MiButton>
        <MiButton variant="primary" :disabled="busy || !connected" @click="pause">暂停赛事</MiButton>
      </template>
    </BottomSheet>
  </Scaffold>
</template>

<style scoped>
@media (max-width: 390px) {
  .pause-action { font-size: var(--t-footnote1); padding-inline: 8px; }
  .pause-action :deep(svg) { display: none; }
}
.duel { margin: 4px var(--page-margin) var(--card-gap); border-radius: var(--r-card); background: var(--card); padding: 16px 4px 4px; display: grid; justify-items: center; gap: 4px; }
.duel-names { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 12px; width: 100%; padding: 0 12px; }
.duel-names strong { font-size: var(--t-main); font-weight: var(--w-bold); overflow-wrap: anywhere; }
.duel-names strong:first-child { text-align: right; }
.score { font-size: 28px; font-weight: var(--w-bold); white-space: nowrap; }
.duel-meta { font-size: var(--t-footnote1); color: var(--summary); }
.duel :deep(.steps) { width: 100%; }
.pad { padding: 4px 16px 16px; }
.stack { display: grid; gap: 10px; padding-top: 16px; }
.stack :deep(.cell) { padding-left: 0; padding-right: 0; }
.helper { font-size: var(--t-footnote1); color: var(--summary); line-height: 1.6; margin-top: 8px; }
.stack .helper { margin-top: 0; }
:deep(.card .banner) { margin: 0 16px 12px; }
.sheet-form { display: grid; gap: 12px; }
.recent { list-style: none; display: grid; gap: 10px; padding: 14px 16px 4px; }
.recent li { display: grid; grid-template-columns: auto 1fr; gap: 10px; font-size: var(--t-body2); line-height: 1.45; }
.recent-time { color: var(--summary); font-size: var(--t-footnote1); padding-top: 1px; }
.recent-text { overflow-wrap: anywhere; }
.sheet-text { font-size: var(--t-body2); color: var(--secondary-text); line-height: 1.6; }
</style>
