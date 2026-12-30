export interface CupTeam {
  id: string;
  name: string;
  captainId: string;
  playerIds: string[];
  seed: number;
  losses: number;
}

export interface CupSource {
  kind: 'seed' | 'winner' | 'loser';
  seed?: number;
  matchId?: string;
}

export type CupBracket = 'upper' | 'lower' | 'final' | 'reset' | 'bronze' | 'league' | 'custom';
export type CupMatchStatus = 'pending' | 'lineups' | 'active' | 'external' | 'awaiting_confirmation' | 'disputed' | 'complete' | 'bye' | 'skipped';

export interface CupExternalMatch {
  source: string;
  reason: string;
  actorId: string;
  at: number;
}

export interface CupRuling {
  kind: string;
  reason: string;
  at: number;
  priorOrders?: Record<string, string[]>;
}

export interface CupTeamMatch {
  id: string;
  code: string;
  scheduledAt?: number;
  room?: string;
  stage: number;
  index: number;
  bracket: CupBracket;
  teams: (string | null)[];
  sources: CupSource[];
  status: CupMatchStatus;
  bestOf: number;
  orders: Record<string, string[]>;
  orderSubmitted: Record<string, boolean>;
  eliminated: string[][];
  duelIds: string[];
  winnerId: string | null;
  loserId: string | null;
  confirmations: string[];
  dispute: string | null;
  resolution: string | null;
  external?: CupExternalMatch;
  rulings?: CupRuling[];
  completedAt?: number;
  reportedScores?: [number, number];
  technicalRestarts?: Record<string, number>;
}

export interface CupStanding {
  teamId: string;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  points: number;
  scoreFor: number;
  scoreAgainst: number;
  rank: number;
}

export interface CupState {
  fixedTimes?: boolean;
  plannedRooms?: boolean;
  preset?: 'muye-53' | null;
  teamSizeMode?: 'uniform' | 'per-team';
  regularBestOf?: number;
  finalBestOf?: number;
  rosterSize: number | null;
  lineupSize: number | null;
  teams: CupTeam[];
  teamMatches: CupTeamMatch[];
  currentTeamMatchId: string | null;
  championTeamId: string | null;
  runnerUpTeamId: string | null;
  thirdPlaceTeamId?: string | null;
  standings?: CupStanding[];
  locked: boolean;
}
