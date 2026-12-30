import type { CupState, CupTeamMatch, CupSource } from '../../cup-types';

type Fixture = CupTeamMatch;
export type Picks = Record<string, { pair: string; winner: string }>;
export type Slot = { ids: string[]; source?: CupSource };
export interface Projection {
  item: Fixture;
  sides: Slot[];
  winner: string | null;
  locked: boolean;
  conditional: boolean;
  skipped: boolean;
  bye: boolean;
  blocked: boolean;
  pair: string;
}

// Mirrors the room queue in server/cup.mjs. Match codes identify the draw, not the order of play.
function priority(m: Fixture) {
  return m.bracket === 'upper' ? m.stage * 2 - 1 : m.bracket === 'lower' ? m.stage + 1 : 100 + m.stage;
}
export function compareFixtures(a: Fixture, b: Fixture) {
  return priority(a) - priority(b) || Number(a.code.slice(1)) - Number(b.code.slice(1));
}

export function roundName(m: Fixture, single: boolean) {
  switch (m.bracket) {
    case 'upper': return single ? `淘汰赛第 ${m.stage} 轮` : `胜者组第 ${m.stage} 轮`;
    case 'lower': return `败者组第 ${m.stage} 轮`;
    case 'bronze': return '季军赛';
    case 'final': return '总决赛';
    case 'reset': return '重置决赛';
    default: return `第 ${m.stage} 轮`;
  }
}

// Walk the draw backwards so a route always points to the next playable match, even across several byes.
export function routes(byId: Map<string, Projection>) {
  type Destination = { match: Fixture; opposite: Slot };
  const targets = new Map<string, { winner?: Destination; loser?: Destination }>();
  for (const row of [...byId.values()].reverse()) {
    const { item } = row;
    if (row.skipped) continue;
    item.sources.forEach((source, side) => {
      if (!source.matchId || source.kind === 'seed' || !row.sides[side]?.ids.length) return;
      const links = targets.get(source.matchId) ?? {};
      links[source.kind] = row.bye ? targets.get(item.id)?.winner : { match: item, opposite: row.sides[1 - side]! };
      targets.set(source.matchId, links);
    });
  }
  return targets;
}

export function routeLabel(item: Fixture, links: ReturnType<typeof routes>) {
  const winner = links.get(item.id)?.winner?.match;
  const loser = links.get(item.id)?.loser?.match;
  if (item.status === 'skipped') return '';
  if (item.bracket === 'bronze') return '胜者获季军';
  if (item.bracket === 'final' && winner?.bracket === 'reset' && winner.status !== 'skipped') return `必要时加赛 ${winner.code}`;
  if (item.bracket === 'final' || item.bracket === 'reset') return '胜者夺冠';
  return [winner && `胜 → ${winner.code}`, loser && item.status !== 'bye' && `负 → ${loser.code}`].filter(Boolean).join('　');
}

const one = (id?: string | null) => id ? [id] : [];
export const known = (slot: Slot) => slot.ids.length === 1 ? slot.ids[0] : undefined;

// The server emits sources before their dependants. Empty means a real bye, multiple IDs mean undecided.
export function project(cup: CupState, picks: Picks = {}, random?: () => number) {
  const seeds = new Map(cup.teams.map(team => [team.seed, team.id]));
  const byId = new Map<string, Projection>();
  const results = new Map<string, { winner: string[]; loser: string[] }>();
  const accepted: Picks = {};
  const external = new Set(cup.teamMatches.filter(m => m.status === 'external').flatMap(m => m.teams));
  for (const item of cup.teamMatches) {
    const locked = ['complete', 'bye', 'skipped'].includes(item.status);
    const sides = item.teams.map((id, i): Slot => {
      const source = item.sources[i];
      if (id || !source || locked) return { ids: one(id), source };
      if (source.kind === 'seed') return { ids: one(seeds.get(source.seed ?? 0)), source };
      return { ids: results.get(source.matchId!)?.[source.kind] ?? [], source };
    });
    const final = item.bracket === 'reset' ? byId.get(item.sources[0]?.matchId ?? '') : undefined;
    const conditional = !!final && !final.winner;
    const skipped = item.status === 'skipped' || (!!final?.winner && final.winner === known(final.sides[0]!));
    const bye = item.status === 'bye' || (!skipped && sides.some(s => !s.ids.length));
    const blocked = item.status === 'external' || sides.some(s => external.has(known(s) ?? ''))
      || item.sources.some(source => !!source.matchId && byId.get(source.matchId)?.blocked);
    const [left, right] = sides.map(known);
    const pair = !locked && !skipped && !conditional && left && right && left !== right ? JSON.stringify([left, right]) : '';
    const possible = [...new Set(sides.flatMap(slot => slot.ids))];
    let winner = locked ? item.winnerId : bye && possible.length === 1 ? possible[0]! : null;
    if (pair) {
      const pick = picks[item.id];
      if (pick?.pair === pair && possible.includes(pick.winner)) winner = pick.winner;
      else if (random) winner = random() < 0.5 ? left! : right!;
      if (winner) accepted[item.id] = { pair, winner };
    }
    const winners = skipped ? [] : winner ? [winner] : possible;
    const losers = bye || skipped ? [] : locked ? one(item.loserId) : possible.filter(id => id !== winner);
    results.set(item.id, { winner: winners, loser: losers });
    byId.set(item.id, { item, sides, winner, locked, skipped, conditional, bye, blocked, pair });
  }
  return { byId, accepted };
}

export function schedule(cup: CupState) {
  const { byId } = project(cup);
  const ordered = [...byId.values()].sort((a, b) => compareFixtures(a.item, b.item));
  const active = ordered.find(row => row.item.id === cup.currentTeamMatchId);
  const completed = ordered.filter(row => row.item.status === 'complete')
    .sort((a, b) => (a.item.completedAt ?? 0) - (b.item.completedAt ?? 0));
  const pending = ordered.filter(row => row !== active && !row.locked && !row.bye && !row.conditional && !row.skipped);
  const waiting = pending.filter(row => row.blocked);
  const upcoming = pending.filter(row => !row.blocked);
  const others = ordered.filter(row => row.bye || row.skipped || row.conditional);
  const queue = active ? [active, ...upcoming] : upcoming;
  const numbered = [...completed, ...queue];
  const number = new Map(numbered.map((row, i) => [row.item.id, i + 1]));
  return { active, queue, completed, waiting, others, number, links: routes(byId), total: numbered.length + waiting.length };
}

export function followTeam(model: ReturnType<typeof project>, teamId: string) {
  const links = routes(model.byId);
  const path = [...model.byId.values()].filter(row => !row.conditional && !row.bye && !row.skipped
    && row.sides.some(side => known(side) === teamId)).sort((a, b) => compareFixtures(a.item, b.item));
  const current = path.find(row => !row.winner);
  const rivals = (slot?: Slot) => slot?.ids.filter(id => id !== teamId) ?? [];
  const opponent = (row: Projection) => rivals(row.sides.find(side => known(side) !== teamId));
  function outcome(result: 'winner' | 'loser') {
    if (!current) return;
    const next = links.get(current.item.id)?.[result];
    if (!next) return;
    if (next.match.bracket === 'reset') {
      // Only a win by the lower-bracket finalist leads to the reset match.
      if ((known(current.sides[1]!) === teamId) !== (result === 'winner')) return;
      return { match: next.match, rivals: opponent(current) };
    }
    return { match: next.match, rivals: rivals(next.opposite) };
  }
  return { path, current, opponent, win: outcome('winner'), loss: outcome('loser') };
}
