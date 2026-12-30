import { computed } from 'vue';
import type { CupTeam, CupTeamMatch } from '../cup-types';
import { serverNow } from './clock';
import { connected, primaryEventId, snapshot } from './event';
import { busy } from './feedback';
import { user } from './session';

// Everything below is derived from the server snapshot; nothing here predicts a state the server has not sent.
export const round = computed(() => snapshot.value?.round ?? null);
export const match = computed(() => snapshot.value?.currentMatch ?? null);
export const cup = computed(() => snapshot.value?.cup ?? null);
export const tournament = computed(() => snapshot.value?.event.tournament);
export const isCup = computed(() => !!cup.value);
export const manualEvent = computed(() => tournament.value?.matchMode === 'manual');
export const soloEvent = computed(() => tournament.value?.entrantType === 'solo');
export const lobby = computed(() => snapshot.value?.event.status === 'lobby');
export const finished = computed(() => snapshot.value?.event.status === 'finished');
/** Use the stored event rules, so historical brackets keep their original series lengths. */
export const currentBestOf = computed(() => match.value?.bestOf ?? snapshot.value?.event.bestOf ?? 3);
export const cupSeriesLabel = computed(() => {
  if (manualEvent.value) return '裁判录比分';
  if (tournament.value?.schedule === 'round_robin') return `BO${tournament.value.regularBestOf}`;
  return `普通 BO${cup.value?.regularBestOf ?? 3} · 决赛 BO${cup.value?.finalBestOf ?? 7}`;
});
export function teamLineupSize(team: CupTeam) { return cup.value?.teamSizeMode === 'per-team' ? team.playerIds.length : cup.value?.lineupSize || 0; }
export const staff = computed(() => !!snapshot.value?.capabilities.isStaff);
export const owner = computed(() => !!snapshot.value?.capabilities.isOwner);
export const currentPlayer = computed(() => !!snapshot.value?.capabilities.isCurrentPlayer);
export const paused = computed(() => !!snapshot.value?.event.paused);
export const active = computed(() => connected.value && !paused.value && !busy.value);
export const bothReady = computed(() => !!match.value && match.value.players.every(id => id && round.value?.ready.includes(id)));
export const ready = computed(() => !!user.value && !!round.value?.ready.includes(user.value.id));
export const bpReady = computed(() => !snapshot.value?.bpConfig || snapshot.value.bp?.status === 'complete');
export const invitePending = computed(() => ['pending', 'executing'].includes(round.value?.inviteRequest?.status || ''));
/** Seconds until the referee may ask for a new code: 65 s after the first copy, so the game has really rotated it. */
export const renewWait = computed(() => {
  const invite = round.value?.invite;
  return invite ? Math.max(0, Math.ceil(((invite.renewAfter ?? invite.firstCopiedAt + 65000) - serverNow.value) / 1000)) : 0;
});
export const canRequestInvite = computed(() => active.value && bothReady.value && bpReady.value && !!round.value
  && ['waiting_invite', 'waiting_seated'].includes(round.value.status) && !invitePending.value && renewWait.value === 0);
export const inviteRequestLabel = computed(() => {
  const status = round.value?.inviteRequest?.status;
  if (status === 'pending') return '已请求，等待房主设备领取';
  if (status === 'executing') return '房主正在取码，请稍候';
  if (renewWait.value) return `旧码冷却中 · ${renewWait.value} 秒后可重新取码`;
  return round.value?.invite ? '请求房主重新取码' : '请求房主取码并发送给选手';
});
export const remaining = computed(() => round.value?.invite ? Math.max(0, Math.floor((round.value.invite.expiresAt - serverNow.value) / 1000)) : 0);
/** The entry button needs at least 10 s left; an expired code is never revived by a local timer. */
export const inviteUsable = computed(() => active.value && bpReady.value && remaining.value >= 10 && !!round.value?.invite?.raw && !round.value?.startedAt);
export const countdown = computed(() => round.value?.startAt ? Math.max(0, Math.ceil((round.value.startAt - serverNow.value) / 1000)) : 0);

export const roundLabel = computed(() => {
  const value = round.value;
  if (paused.value) return '赛事已暂停';
  if (lobby.value) return '等待选手加入';
  if (finished.value) return '赛事已结束';
  if (manualEvent.value) return '在赛程进行录分';
  if (!value) return isCup.value ? '等待队际顺序或赛果确认' : '等待安排对阵';
  if (value.resultRecorded && value.clearConfirmed) return '本局已完成';
  if (value.endedAt) return '等待裁判结算与清场';
  if (value.startedAt) return '等待裁判确认比赛结束';
  if (value.startAt) return countdown.value ? `${countdown.value} 秒后请求开赛` : '等待房主执行开赛';
  if (value.seatedConfirmed) return '双方已就位，等待开赛';
  if (value.invite) return '等待裁判确认双方入席';
  if (snapshot.value?.bpConfig && bothReady.value && !bpReady.value) {
    const bp = snapshot.value.bp;
    if (bp?.status === 'loadout') return '等待选手锁定秘卷与通灵';
    if (bp?.side != null) return `${bp.side === 0 ? '蓝方' : '红方'}正在${bp.action === 'BAN' ? '禁用' : '选择'}忍者`;
    return '等待选手完成 BP';
  }
  return bothReady.value ? invitePending.value ? '房主正在执行裁判取码请求' : '双方已准备，等待裁判取码' : '等待双方准备';
});

export function playerName(id?: string | null) {
  return snapshot.value?.players.find(player => player.id === id)?.name || (id ? '选手' : '轮空');
}
/** Cup champions are team IDs; never resolve them through the player list. */
export function teamName(id?: string | null) { return cup.value?.teams.find(team => team.id === id)?.name || '待定'; }
export function teamById(id?: string | null) { return cup.value?.teams.find(team => team.id === id); }

export const currentTeamMatch = computed(() => cup.value?.teamMatches.find(item => item.id === cup.value?.currentTeamMatchId));
export const currentTeams = computed(() => (currentTeamMatch.value?.teams || []).map(teamById).filter((team): team is CupTeam => !!team));
/** Staff who play in the current team match must not referee it or see the opponent's private submissions. */
export const independentStaff = computed(() => staff.value && !currentTeams.value.some(team => team.playerIds.includes(user.value?.id || '')));
export const currentDesk = computed(() => snapshot.value?.refereeRooms?.find(room => room.eventId === snapshot.value?.event.id));
export const myDesk = computed(() => snapshot.value?.refereeRooms?.find(room => room.mine));
// An unclaimed desk accepts the first referee action, unless that referee is already covering another match.
export const canOfficiate = computed(() => independentStaff.value && (!snapshot.value?.refereeRooms || !!currentDesk.value?.mine || !!currentDesk.value?.canClaim));
export const inPrimaryRoom = computed(() => {
  const id = snapshot.value?.event.id;
  return !!id && primaryEventId(id) === id;
});
/** The selected fixture belongs to its referee. Independent reports go through room A. */
export function canManageFixture(item: CupTeamMatch) {
  if (!staff.value || snapshot.value?.event.status !== 'active') return false;
  if (item.id === cup.value?.currentTeamMatchId) return canOfficiate.value;
  return inPrimaryRoom.value && !item.teams.some(id => teamById(id)?.playerIds.includes(user.value?.id ?? ''));
}
