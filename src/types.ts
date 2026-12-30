import type { CupState } from './cup-types';

export type Role = 'owner' | 'referee' | 'player';
export type EventStatus = 'lobby' | 'active' | 'finished';

export interface TournamentConfig {
  entrantType: 'solo' | 'team';
  schedule: 'single' | 'double' | 'round_robin' | 'custom';
  matchMode: 'naruto' | 'manual';
  bpEnabled: boolean;
  thirdPlace: boolean;
  rosterSize: number;
  lineupSize: number;
  regularBestOf: number;
  finalBestOf: number;
}

export interface CupRulesCandidate { id: string; name: string; votes?: number }
export interface CupRulesState {
  phase: 'draft' | 'nominating' | 'voting' | 'review' | 'locked';
  nominationDeadline: number | null; votingDeadline: number | null;
  candidates: CupRulesCandidate[]; myVote: string[]; ballotCount: number | null;
  publicBans: string[]; technicalBans: string[];
  lockRecord: { source: string; actorId: string; at: number; reason: string; tied: boolean } | null;
  technicalRecord: { actorId: string; at: number; reason: string } | null;
}
export interface Lineup { ninjas: string[]; scroll: string; summon: string }
export interface PreparationSide {
  teamId: string; teamName: string; playerId: string; canSubmit: boolean; banSubmitted: boolean; lineupSubmitted: boolean;
  bans: string[] | null; lineup: Lineup | null;
}
export interface RoundPreparation {
  bansConfirmedAt: number | null; confirmedAt: number | null; replayed: boolean; canStart: boolean; canReferee: boolean;
  sides: PreparationSide[];
}
export interface BpNinja { id: string; name: string; quality?: string; aliases?: string[] }
export interface BpConfig {
  loadoutCatalogVersion?: string; alternatingPicks?: boolean;
  poolAdditions?: (BpNinja & { releaseDate: string })[];
  mode: 'arena-v1'; pool: BpNinja[]; publicBans: string[]; confirmedAt: number | null;
  source: 'builtin' | 'custom'; sourceCatalog: string; canConfigure: boolean; minimumPoolSize: number; availableCount: number;
}
export interface BpSide {
  scrollIds?: string[]; summonIds?: string[];
  playerId: string; name: string; bans: string[]; picks: string[]; scroll: string; summon: string; loadoutSubmitted: boolean;
}
export interface BpState {
  roundId: string; duelId: string; status: 'waiting_ready' | 'banning' | 'picking' | 'loadout' | 'complete';
  phaseKey: string; side: 0 | 1 | null; action: 'BAN' | 'PICK' | null; stepIndex: number; remainingInStep: number;
  deadlineAt: number | null; pausedRemainingMs?: number | null; canAct: boolean; mySide: 0 | 1 | null; persistentBans: string[]; usedNinjaIds: string[];
  sequence: { side: 0 | 1; action: 'BAN' | 'PICK'; count: number }[];
  sides: BpSide[]; history: { side: 0 | 1; action: 'BAN' | 'PICK'; ninjaId?: string; at: number; skipped?: number }[];
  unavailable: Record<string, string>; replayed: boolean;
}
export interface User { id: string; username: string; displayName: string }
export interface EventListItem { id: string; name: string; format: string; bestOf: number; status: EventStatus; role: Role; playerCount: number; tournament?: TournamentConfig }
export interface Player { id: string; name: string; seed: number; offline?: boolean }
export interface Match {
  id: string; stage: number; index: number; players: (string | null)[]; scores: number[]; winnerId: string | null; status: string;
  bestOf?: number; teamMatchId?: string; teamIds?: string[]; duelNumber?: number; games?: Record<string, unknown>[];
  interruption?: 'external' | 'orders-reopened';
  invalidStreak?: number; forfeit?: { loserId: string; reason: string; at: number; actorId: string } | null;
}
export interface Invite { raw?: string; firstCopiedAt: number; expiresAt: number; renewAfter?: number; version: number }
export interface InviteRequest { id: string; status: string; createdAt: number; expiresAt: number }
export interface Round {
  id: string; number: number; status: string; ready: string[];
  invite: Invite | null;
  spectatorInvite?: Invite | null;
  spectatorInviteRequest?: InviteRequest | null;
  inviteRequest?: InviteRequest | null;
  inviteRetryRequired?: boolean;
  seatedConfirmed: boolean; startedAt: number | null; endedAt: number | null;
  resultWinnerId: string | null; resultRecorded: boolean; clearConfirmed: boolean;
  startAt: number | null; lastError: string | null;
}
export interface AuditEntry { id: string; at: number; actorName: string; type: string; message: string }
export interface ControllerSummary {
  deviceId: string | null; lastSeen: number | null; online: boolean;
  warmupUntil?: number; warmupRemainingSeconds?: number; ready?: boolean;
}
export interface RefereeRoom {
  room: string; eventId: string; teamMatchId: string; code: string; teams: string[]; status: string;
  refereeName: string; claimId: string; mine: boolean; canClaim: boolean; canRelease: boolean;
}
export interface Snapshot {
  refereeRooms?: RefereeRoom[];
  cup?: CupState | null;
  cupRules?: CupRulesState;
  roundPreparation?: RoundPreparation | null;
  bpConfig?: BpConfig | null;
  bp?: BpState | null;
  serverTime: number; version: number; pollAfterMs?: number;
  event: {
    id: string; name: string; format: string; bestOf: number; countdownSeconds: number; status: EventStatus;
    tournament?: TournamentConfig;
    paused: boolean; pauseReason?: string; joinCode: string; refereeCode?: string; ownerId: string; championId?: string | null;
  };
  role: Role; players: Player[]; matches: Match[]; currentMatch: Match | null; round: Round | null;
  controller: ControllerSummary;
  audit: AuditEntry[];
  capabilities: { isStaff: boolean; isOwner: boolean; isCurrentPlayer: boolean; canSpectate?: boolean };
  standings: { playerId: string; matchWins: number; gameWins: number; gameLosses: number }[];
}
export interface UnchangedSnapshot {
  unchanged: true; serverTime: number; version: number; pollAfterMs: number;
  controller: ControllerSummary;
}
