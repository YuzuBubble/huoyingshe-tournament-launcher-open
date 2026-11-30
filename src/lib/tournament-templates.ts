import type { TournamentConfig } from '../types';

type TournamentTemplate = {
  value: string;
  label: string;
  summary: string;
  rules: Omit<TournamentConfig, 'matchMode' | 'bpEnabled'>;
};

const standardSeries = { regularBestOf: 1, finalBestOf: 3, thirdPlace: false };

export const tournamentTemplates = [
  { value: 'solo-single', label: '个人单败', summary: '普通 BO1，决赛 BO3', rules: {
    ...standardSeries, entrantType: 'solo', schedule: 'single', rosterSize: 1, lineupSize: 1,
  } },
  { value: 'team-double', label: '团队双败', summary: '四人擂台，设败者组与重置决赛', rules: {
    ...standardSeries, entrantType: 'team', schedule: 'double', rosterSize: 4, lineupSize: 4,
  } },
  { value: 'four-team-single', label: '四人团队单败', summary: '四人擂台，设季军赛，普通 BO1，决赛 BO3', rules: {
    ...standardSeries, entrantType: 'team', schedule: 'single', rosterSize: 4, lineupSize: 4, thirdPlace: true,
  } },
] as const satisfies readonly TournamentTemplate[];
