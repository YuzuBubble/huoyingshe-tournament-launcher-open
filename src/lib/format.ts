import type { CupBracket, CupMatchStatus, CupSource, CupTeamMatch } from '../cup-types';
import type { EventStatus, Role, TournamentConfig } from '../types';

export function roleName(role?: Role | string) {
  return ({ owner: '举办方', referee: '裁判', player: '选手' } as Record<string, string>)[role || ''] || '成员';
}

export const scheduleNames = { single: '单败淘汰', double: '双败淘汰', round_robin: '单循环', custom: '自定义赛程' };

export function formatName(format?: string, tournament?: TournamentConfig) {
  if (tournament) {
    const entrant = tournament.entrantType === 'solo' ? '个人' : tournament.matchMode === 'naruto' ? '团队擂台' : '团队';
    return `${entrant} · ${scheduleNames[tournament.schedule]}`;
  }
  if (format === 'tournament') return '通用赛事';
  return format === 'muye_cup' ? '木叶杯 · 团队擂台双败' : format === 'round_robin' ? '单循环赛（历史赛事）' : '单淘汰赛（历史赛事）';
}

export function eventStatusName(status?: EventStatus | string) {
  return status === 'lobby' ? '报名中' : status === 'finished' ? '已结束' : '进行中';
}

export function bracketName(bracket: CupBracket | string) {
  return ({ upper: '胜者组', lower: '败者组', final: '总决赛', reset: '重置决赛', bronze: '季军赛', league: '循环赛', custom: '自定义' } as Record<string, string>)[bracket] || bracket;
}

export function teamMatchState(status: CupMatchStatus | string) {
  return ({
    pending: '等待前置赛果', lineups: '等待出场顺序', active: '正在比赛', awaiting_confirmation: '等待双方确认',
    disputed: '赛果有异议', complete: '已完成', bye: '轮空晋级', skipped: '无需进行',
  } as Record<string, string>)[status] || status;
}

export function sourceLabel(source: CupSource | undefined, matches: CupTeamMatch[]) {
  if (!source) return '待定';
  if (source.kind === 'seed') return source.seed ? `签位 ${source.seed}` : '轮空';
  const match = matches.find(item => item.id === source.matchId);
  return `${match?.code || '前置场次'} ${source.kind === 'winner' ? '胜者' : '败者'}`;
}

const clock = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const dayClock = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
export const timeLabel = (at: number) => clock.format(at);
export const deadlineLabel = (at: number | null) => at ? dayClock.format(at) : '未设置';

/** First visible character of a display name, for avatar circles. */
export function initial(name?: string | null) {
  return Array.from((name || '').trim())[0] || '?';
}
