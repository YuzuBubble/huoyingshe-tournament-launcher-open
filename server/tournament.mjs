import { check, id, requireStaff, text } from './domain.mjs';

const seriesLengths = [1, 3, 5, 7, 9];

export function tournamentConfig(input) {
  check(input && typeof input === 'object' && !Array.isArray(input), '请填写通用赛事规则', 'INVALID_INPUT', 400);
  const { entrantType, schedule, matchMode } = input;
  check(['solo', 'team'].includes(entrantType), '请选择个人或团队赛事', 'INVALID_INPUT', 400);
  check(['single', 'double', 'round_robin', 'custom'].includes(schedule), '请选择有效赛制', 'INVALID_INPUT', 400);
  check(['naruto', 'manual'].includes(matchMode), '请选择火影对局或裁判录分', 'INVALID_INPUT', 400);
  check(schedule !== 'custom' || matchMode === 'manual', '自定义赛程使用裁判录分', 'INVALID_INPUT', 400);
  const bpEnabled = input.bpEnabled ?? matchMode === 'naruto';
  check(typeof bpEnabled === 'boolean' && (matchMode === 'naruto' || !bpEnabled), '忍者 BP 仅用于火影对局赛事', 'INVALID_INPUT', 400);
  const thirdPlace = input.thirdPlace ?? false;
  check(typeof thirdPlace === 'boolean' && (schedule === 'single' || !thirdPlace), '仅单败淘汰赛可设置季军赛', 'INVALID_INPUT', 400);
  const rosterSize = entrantType === 'solo' ? 1 : (input.rosterSize ?? 4);
  const lineupSize = entrantType === 'solo' ? 1 : (input.lineupSize ?? rosterSize);
  check(Number.isInteger(rosterSize) && rosterSize >= 1 && rosterSize <= 8 && Number.isInteger(lineupSize)
    && lineupSize >= 1 && lineupSize <= rosterSize, '每队可登记 1–8 人，出场人数不能超过登记人数', 'INVALID_INPUT', 400);
  const regularBestOf = input.regularBestOf ?? 1;
  const finalBestOf = input.finalBestOf ?? regularBestOf;
  check(seriesLengths.includes(regularBestOf) && seriesLengths.includes(finalBestOf), '局数须为 BO1、BO3、BO5、BO7 或 BO9', 'INVALID_INPUT', 400);
  return { entrantType, schedule, matchMode, bpEnabled, thirdPlace, rosterSize, lineupSize, regularBestOf, finalBestOf };
}

export const usesRoomControl = (event) => event.tournament?.matchMode !== 'manual';

export function applyTournamentAction(event, user, input) {
  if (!input.type.startsWith('tournament-')) return null;
  requireStaff(event, user.id);
  check(event.tournament?.matchMode === 'manual' && event.status === 'lobby', '仅手工录分赛事可在封盘前登记线下选手');
  if (input.type === 'tournament-add-participant') {
    const name = text(input.name, '选手或参赛者姓名', 1, 40);
    check(event.players.length < 64, '本场赛事最多 64 名选手', 'EVENT_CAPACITY');
    check(!event.players.some((player) => player.name === name), '该名称已登记，请使用可区分的名称', 'INVALID_INPUT', 400);
    event.players.push({ id: id(), name, seed: event.players.length + 1, offline: true });
    return `裁判登记线下选手 ${name}`;
  }
  if (input.type === 'tournament-remove-participant') {
    const index = event.players.findIndex((player) => player.id === input.playerId && player.offline === true);
    check(index !== -1, '未找到可移除的线下选手', 'INVALID_INPUT', 400);
    check(!event.cup.teams.some((team) => team.playerIds.includes(input.playerId)), '请先从队伍中移除此选手');
    check(!event.cup.teamMatches.some((match) => match.teams.includes(input.playerId)), '请先移除此选手的赛程');
    const [player] = event.players.splice(index, 1);
    event.players.forEach((entry, index) => { entry.seed = index + 1; });
    return `裁判移除线下选手 ${player.name}`;
  }
  check(false, '不支持此赛事操作', 'UNKNOWN_ACTION', 400);
}
