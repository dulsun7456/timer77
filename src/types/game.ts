export type GameMode = 'classic' | 'blind' | 'rush';

export type PlayState = 'IDLE' | 'RUNNING' | 'RESULT' | 'RUSH_SUMMARY';

export type AccuracyTier = 'PERFECT' | 'ALMOST' | 'GREAT' | 'GOOD' | 'MISS';

export interface PlayerStats {
  totalAttempts: number;
  perfectCount: number;
  bestAbsDeltaCs: number | null;
  bestTimeCs: number | null;
  currentCloseStreak: number; // consecutive attempts within ±0.10s (10 cs)
  bestCloseStreak: number;
  bestRushTotalErrorCs: number | null;
}

export interface PlayerProfile {
  id: string;
  name: string;
  createdAt: number;
  stats: PlayerStats;
}

export interface AttemptRecord {
  id: string;
  playerId: string | null;
  playerName: string;
  mode: GameMode;
  elapsedMs: number;
  stoppedCs: number; // floor(elapsedMs / 10)
  deltaCs: number; // stoppedCs - 777
  tier: AccuracyTier;
  timestamp: number;
}

export interface PersistedGameData {
  players: PlayerProfile[];
  activePlayerId: string | null;
  guestStats: PlayerStats;
  history: AttemptRecord[];
  soundEnabled: boolean;
}
