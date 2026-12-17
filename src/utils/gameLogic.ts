import {
  AccuracyTier,
  AttemptRecord,
  GameMode,
  PersistedGameData,
  PlayerProfile,
  PlayerStats,
} from '../types/game';

export const TARGET_CS = 777;
export const TARGET_SECONDS = 7.77;
export const BLIND_HIDE_SECONDS = 3.0;
export const MAX_DIAL_SECONDS = 10.0;
export const AUTO_STOP_MS = 15000;
export const CLOSE_STREAK_THRESHOLD_CS = 10; // ±0.10s
export const MAX_PLAYER_NAME_LENGTH = 16;

const STORAGE_KEY = 'chrono_777_game_data_v2';
const LEGACY_STORAGE_KEY = 'chrono_777_game_data_v1';

export const MODE_INFO: Record<
  GameMode,
  { label: string; shortDesc: string; detailRule: string }
> = {
  classic: {
    label: '클래식',
    shortDesc: '실시간 숫자를 보며 정확히 7.77초에 멈추세요',
    detailRule: '0.00초부터 숫자가 계속 표시됩니다. 눈과 손의 반응 속도로 7.77을 노려보세요.',
  },
  blind: {
    label: '블라인드',
    shortDesc: '3.00초 이후 숫자가 숨겨집니다. 감각으로 7.77을 맞추세요',
    detailRule: '3.00초가 지나면 화면과 게이지가 가려집니다. 마음속으로 박자를 세어 7.77초에 정지하세요.',
  },
  rush: {
    label: '3라운드 러시',
    shortDesc: '3회 연속 도전의 총 오차 합계로 등급을 겨룹니다',
    detailRule: '연속 3번의 시도에서 발생한 7.77초와의 오차를 합산해 S~C 등급을 매깁니다.',
  },
};

export function formatCentiseconds(cs: number): string {
  const safeCs = Math.max(0, Math.floor(cs));
  const seconds = Math.floor(safeCs / 100);
  const hundredths = safeCs % 100;
  return `${seconds}.${hundredths.toString().padStart(2, '0')}`;
}

export function formatDeltaCs(deltaCs: number): string {
  if (deltaCs === 0) return '0.00초';
  const sign = deltaCs > 0 ? '+' : '-';
  const absCs = Math.abs(deltaCs);
  const sec = Math.floor(absCs / 100);
  const hun = absCs % 100;
  return `${sign}${sec}.${hun.toString().padStart(2, '0')}초`;
}

export function getAccuracyTier(deltaCs: number): AccuracyTier {
  const abs = Math.abs(deltaCs);
  if (abs === 0) return 'PERFECT';
  if (abs <= 3) return 'ALMOST';
  if (abs <= 10) return 'GREAT';
  if (abs <= 30) return 'GOOD';
  return 'MISS';
}

export function getTierMeta(tier: AccuracyTier, deltaCs: number): {
  title: string;
  subtitle: string;
  textClass: string;
  accentHex: string;
} {
  switch (tier) {
    case 'PERFECT':
      return {
        title: '완벽한 7.77 달성!',
        subtitle: '오차 0.00초 · 기적 같은 정밀도입니다',
        textClass: 'text-amber-300',
        accentHex: '#F59E0B',
      };
    case 'ALMOST':
      return {
        title: '초근접 아슬아슬!',
        subtitle: deltaCs < 0 ? '7.77초보다 아주 살짝 빨랐습니다' : '7.77초보다 아주 살짝 늦었습니다',
        textClass: 'text-emerald-300',
        accentHex: '#10B981',
      };
    case 'GREAT':
      return {
        title: '훌륭한 감각',
        subtitle: '0.10초 이내의 정확한 타이밍입니다',
        textClass: 'text-emerald-400',
        accentHex: '#10B981',
      };
    case 'GOOD':
      return {
        title: '좋은 시도',
        subtitle: deltaCs < 0 ? '조금 더 기다려 보세요' : '조금 더 일찍 눌러보세요',
        textClass: 'text-slate-200',
        accentHex: '#94A3B8',
      };
    case 'MISS':
      return {
        title: deltaCs < 0 ? '너무 빨랐어요' : '타이밍을 놓쳤어요',
        subtitle: deltaCs < 0 ? '리듬을 조금 더 천천히 세어보세요' : '7.77초를 지나쳤습니다',
        textClass: 'text-rose-400',
        accentHex: '#F43F5E',
      };
  }
}

export function getRushGrade(totalAbsErrorCs: number): {
  grade: 'S' | 'A' | 'B' | 'C';
  comment: string;
} {
  if (totalAbsErrorCs <= 15) {
    return { grade: 'S', comment: '인간 크로노미터 수준의 완벽한 리듬감입니다.' };
  }
  if (totalAbsErrorCs <= 45) {
    return { grade: 'A', comment: '매우 안정적이고 정밀한 타이밍 감각입니다.' };
  }
  if (totalAbsErrorCs <= 90) {
    return { grade: 'B', comment: '괜찮은 감각이지만 조금 더 집중할 수 있어요.' };
  }
  return { grade: 'C', comment: '박자를 일정하게 세며 다시 도전해 보세요.' };
}

export const INITIAL_STATS: PlayerStats = {
  totalAttempts: 0,
  perfectCount: 0,
  bestAbsDeltaCs: null,
  bestTimeCs: null,
  currentCloseStreak: 0,
  bestCloseStreak: 0,
  bestRushTotalErrorCs: null,
};

export function createDefaultPersistedData(): PersistedGameData {
  return {
    players: [],
    activePlayerId: null,
    guestStats: { ...INITIAL_STATS },
    history: [],
    soundEnabled: true,
  };
}

export function loadGameData(): PersistedGameData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedGameData>;
      const players = Array.isArray(parsed.players)
        ? parsed.players.map((p) => ({
            ...p,
            stats: { ...INITIAL_STATS, ...(p.stats ?? {}) },
          }))
        : [];
      const activeIdValid =
        typeof parsed.activePlayerId === 'string' &&
        players.some((p) => p.id === parsed.activePlayerId)
          ? parsed.activePlayerId
          : players[0]?.id ?? null;

      return {
        players,
        activePlayerId: activeIdValid,
        guestStats: { ...INITIAL_STATS, ...(parsed.guestStats ?? {}) },
        history: Array.isArray(parsed.history) ? parsed.history.slice(0, 100) : [],
        soundEnabled: typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : true,
      };
    }

    // Migrate v1 history if present
    const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw) as {
        stats?: Partial<PlayerStats>;
        history?: Array<Omit<AttemptRecord, 'playerId' | 'playerName'>>;
        soundEnabled?: boolean;
      };
      return {
        players: [],
        activePlayerId: null,
        guestStats: { ...INITIAL_STATS, ...(legacy.stats ?? {}) },
        history: Array.isArray(legacy.history)
          ? legacy.history.slice(0, 100).map((item) => ({
              ...item,
              playerId: null,
              playerName: '게스트',
            }))
          : [],
        soundEnabled: typeof legacy.soundEnabled === 'boolean' ? legacy.soundEnabled : true,
      };
    }

    return createDefaultPersistedData();
  } catch {
    return createDefaultPersistedData();
  }
}

export function saveGameData(data: PersistedGameData): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function applyAttemptToStats(prev: PlayerStats, attempt: AttemptRecord): PlayerStats {
  const absDelta = Math.abs(attempt.deltaCs);
  const isBetter = prev.bestAbsDeltaCs === null || absDelta < prev.bestAbsDeltaCs;
  const isClose = absDelta <= CLOSE_STREAK_THRESHOLD_CS;
  const nextStreak = isClose ? prev.currentCloseStreak + 1 : 0;

  return {
    ...prev,
    totalAttempts: prev.totalAttempts + 1,
    perfectCount: prev.perfectCount + (attempt.tier === 'PERFECT' ? 1 : 0),
    bestAbsDeltaCs: isBetter ? absDelta : prev.bestAbsDeltaCs,
    bestTimeCs: isBetter ? attempt.stoppedCs : prev.bestTimeCs,
    currentCloseStreak: nextStreak,
    bestCloseStreak: Math.max(prev.bestCloseStreak, nextStreak),
  };
}

export function sortPlayersByRank(players: PlayerProfile[]): PlayerProfile[] {
  return [...players].sort((a, b) => {
    const aHasScore = a.stats.bestAbsDeltaCs !== null;
    const bHasScore = b.stats.bestAbsDeltaCs !== null;

    if (aHasScore && !bHasScore) return -1;
    if (!aHasScore && bHasScore) return 1;

    if (aHasScore && bHasScore) {
      const deltaDiff =
        (a.stats.bestAbsDeltaCs as number) - (b.stats.bestAbsDeltaCs as number);
      if (deltaDiff !== 0) return deltaDiff;
    }

    // Tie-breaker 1: More exact 7.77 hits
    if (b.stats.perfectCount !== a.stats.perfectCount) {
      return b.stats.perfectCount - a.stats.perfectCount;
    }

    // Tie-breaker 2: Better 3-round rush error if available
    if (
      a.stats.bestRushTotalErrorCs !== null &&
      b.stats.bestRushTotalErrorCs !== null &&
      a.stats.bestRushTotalErrorCs !== b.stats.bestRushTotalErrorCs
    ) {
      return a.stats.bestRushTotalErrorCs - b.stats.bestRushTotalErrorCs;
    }

    // Tie-breaker 3: Higher close streak, then earlier registration
    if (b.stats.bestCloseStreak !== a.stats.bestCloseStreak) {
      return b.stats.bestCloseStreak - a.stats.bestCloseStreak;
    }

    return a.createdAt - b.createdAt;
  });
}
