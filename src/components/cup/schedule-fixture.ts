import type { Match } from '../../types';
import type { CupTeamMatch } from '../../cup-types';
import { teamMatchState } from '../../lib/format';

export const fixtureTime = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: 'long', day: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export function fixtureScores(item: CupTeamMatch, solo: boolean, duels: Match[]) {
  if (item.reportedScores) return item.reportedScores;
  if (solo && item.duelIds.length) return duels.find(duel => duel.id === item.duelIds[0])?.scores;
  if (item.eliminated.some(side => side.length)) return [item.eliminated[1]?.length, item.eliminated[0]?.length];
}

export function readyFixture(match: CupTeamMatch) {
  return match.status === 'pending' && match.teams.length === 2 && match.teams.every(Boolean);
}

export function liveFixture(match: CupTeamMatch) {
  return ['lineups', 'active', 'awaiting_confirmation', 'disputed'].includes(match.status);
}

export function acceptsScore(match: CupTeamMatch, currentId?: string | null) {
  return match.status === 'external' || readyFixture(match) || (match.id === currentId && match.status === 'lineups'
    && !match.duelIds.length && !Object.values(match.orderSubmitted).some(Boolean));
}

export function acceptsExternalMove(match: CupTeamMatch, currentId?: string | null) {
  return readyFixture(match) || (match.id === currentId && (match.status === 'lineups' || match.status === 'active'));
}

export function fixtureState(match: CupTeamMatch, manual: boolean) {
  if (match.status === 'external') return '外部补赛 · 待回填';
  if (readyFixture(match)) return manual ? '待录入比分' : '待开赛';
  if (match.status === 'complete' && match.reportedScores) {
    if (match.reportedScores[0] === match.reportedScores[1]) return match.external ? '外部赛果 · 平局' : '平局';
    if (match.external) return '外部赛果已回填';
  }
  return teamMatchState(match.status);
}
