import type { CupTeamMatch } from '../../cup-types';
import { teamMatchState } from '../../lib/format';

export function readyFixture(match: CupTeamMatch) {
  return match.status === 'pending' && match.teams.length === 2 && match.teams.every(Boolean);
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
