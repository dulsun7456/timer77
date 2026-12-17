import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Play,
  RotateCcw,
  Square,
  User,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ChronometerDial } from './components/ChronometerDial';
import { DbSyncMode, RecordsPanel } from './components/RecordsPanel';
import { TargetRuler } from './components/TargetRuler';
import {
  AccuracyTier,
  AttemptRecord,
  GameMode,
  PersistedGameData,
  PlayState,
  PlayerProfile,
} from './types/game';
import {
  createRemotePlayer,
  deleteRemotePlayer,
  fetchRemoteState,
  resetRemoteRecords,
  saveRemoteAttempt,
} from './utils/api';
import {
  AUTO_STOP_MS,
  BLIND_HIDE_SECONDS,
  INITIAL_STATS,
  MAX_PLAYER_NAME_LENGTH,
  MODE_INFO,
  TARGET_CS,
  applyAttemptToStats,
  createDefaultPersistedData,
  formatCentiseconds,
  formatDeltaCs,
  getAccuracyTier,
  getRushGrade,
  getTierMeta,
  loadGameData,
  saveGameData,
  sortPlayersByRank,
} from './utils/gameLogic';
import { soundEngine } from './utils/sound';

const MODES: GameMode[] = ['classic', 'blind', 'rush'];
const RUSH_ROUNDS = 3;

export default function App() {
  const [persisted, setPersisted] = useState<PersistedGameData>(() => loadGameData());
  const [dbSyncMode, setDbSyncMode] = useState<DbSyncMode>('loading');
  const [dbError, setDbError] = useState<string | null>(null);
  const [mode, setMode] = useState<GameMode>('classic');
  const [playState, setPlayState] = useState<PlayState>('IDLE');
  const [elapsedMs, setElapsedMs] = useState<number>(0);
  const [latestAttempt, setLatestAttempt] = useState<AttemptRecord | null>(null);
  const [rushAttempts, setRushAttempts] = useState<AttemptRecord[]>([]);

  // High-precision timing refs
  const startTimeRef = useRef<number>(0);
  const rafIdRef = useRef<number | null>(null);
  const lastWholeSecondRef = useRef<number>(0);
  const blindSoundPlayedRef = useRef<boolean>(false);
  const pointerStoppedLockRef = useRef<boolean>(false);

  const activePlayer =
    persisted.players.find((p) => p.id === persisted.activePlayerId) ?? null;
  const activePlayerName = activePlayer ? activePlayer.name : '게스트';
  const activeStats = activePlayer ? activePlayer.stats : persisted.guestStats;

  // Sync preferences and fallback data to localStorage
  useEffect(() => {
    saveGameData(persisted);
  }, [persisted]);

  const loadRemote = useCallback(async () => {
    try {
      const remote = await fetchRemoteState();
      if (!remote.configured) {
        setDbSyncMode('unconfigured');
        setDbError(null);
        return;
      }
      if (!remote.schemaReady) {
        setDbSyncMode(
          remote.configIssue === 'invalid-key' || remote.configIssue === 'unreachable-url'
            ? 'unconfigured'
            : 'schema-missing'
        );
        setDbError(remote.error ?? null);
        return;
      }

      setDbSyncMode('supabase');
      setDbError(null);
      setPersisted((prev) => {
        const stillValidActive =
          prev.activePlayerId &&
          remote.players.some((p) => p.id === prev.activePlayerId)
            ? prev.activePlayerId
            : remote.players[0]?.id ?? null;
        return {
          ...prev,
          players: remote.players,
          history: remote.history,
          activePlayerId: stillValidActive,
        };
      });
    } catch (err) {
      setDbSyncMode('unconfigured');
      setDbError(
        err instanceof Error ? err.message : '서버와 연결하지 못했습니다.'
      );
    }
  }, []);

  useEffect(() => {
    loadRemote();
  }, [loadRemote]);

  const stopRaf = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
  }, []);

  const recordAttemptLocally = useCallback(
    (attempt: AttemptRecord, rushTotalErrorCs: number | null) => {
      setPersisted((prev) => {
        const nextHistory = [attempt, ...prev.history].slice(0, 100);

        if (attempt.playerId) {
          const nextPlayers = prev.players.map((player) => {
            if (player.id !== attempt.playerId) return player;
            const updatedStats = applyAttemptToStats(player.stats, attempt);
            const bestRush =
              rushTotalErrorCs !== null &&
              (updatedStats.bestRushTotalErrorCs === null ||
                rushTotalErrorCs < updatedStats.bestRushTotalErrorCs)
                ? rushTotalErrorCs
                : updatedStats.bestRushTotalErrorCs;
            return {
              ...player,
              stats: { ...updatedStats, bestRushTotalErrorCs: bestRush },
            };
          });
          return {
            ...prev,
            players: nextPlayers,
            history: nextHistory,
          };
        }

        const updatedGuestStats = applyAttemptToStats(prev.guestStats, attempt);
        const bestGuestRush =
          rushTotalErrorCs !== null &&
          (updatedGuestStats.bestRushTotalErrorCs === null ||
            rushTotalErrorCs < updatedGuestStats.bestRushTotalErrorCs)
            ? rushTotalErrorCs
            : updatedGuestStats.bestRushTotalErrorCs;

        return {
          ...prev,
          guestStats: { ...updatedGuestStats, bestRushTotalErrorCs: bestGuestRush },
          history: nextHistory,
        };
      });
    },
    []
  );

  const persistAttemptToSupabase = useCallback(
    async (
      attempt: AttemptRecord,
      rushTotalErrorCs: number | null
    ) => {
      if (dbSyncMode !== 'supabase') return;
      try {
        const saved = await saveRemoteAttempt({
          playerId: attempt.playerId,
          mode: attempt.mode,
          elapsedMs: attempt.elapsedMs,
          stoppedCs: attempt.stoppedCs,
          rushTotalErrorCs,
        });
        setDbError(null);
        setPersisted((prev) => {
          const nextHistory = [
            saved.attempt,
            ...prev.history.filter((h) => h.id !== attempt.id),
          ].slice(0, 100);

          const nextPlayers = saved.player
            ? prev.players.map((p) =>
                p.id === saved.player!.id ? saved.player! : p
              )
            : prev.players;

          return {
            ...prev,
            players: nextPlayers,
            history: nextHistory,
          };
        });
      } catch (err) {
        setDbError(
          err instanceof Error ? err.message : 'Supabase에 기록을 저장하지 못했습니다.'
        );
      }
    },
    [dbSyncMode]
  );

  const finalizeStop = useCallback(
    (exactElapsedMs: number) => {
      stopRaf();
      const clampedMs = Math.min(exactElapsedMs, AUTO_STOP_MS);
      const stoppedCs = Math.floor(clampedMs / 10);
      const deltaCs = stoppedCs - TARGET_CS;
      const tier: AccuracyTier = getAccuracyTier(deltaCs);

      const attempt: AttemptRecord = {
        id: `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        playerId: activePlayer ? activePlayer.id : null,
        playerName: activePlayer ? activePlayer.name : '게스트',
        mode,
        elapsedMs: clampedMs,
        stoppedCs,
        deltaCs,
        tier,
        timestamp: Date.now(),
      };

      setElapsedMs(clampedMs);
      setLatestAttempt(attempt);
      soundEngine.playStopResult(persisted.soundEnabled, tier);

      if (mode === 'rush') {
        const nextRush = [...rushAttempts, attempt];
        setRushAttempts(nextRush);
        const isLastRound = nextRush.length >= RUSH_ROUNDS;

        if (isLastRound) {
          const totalErr = nextRush.reduce((sum, a) => sum + Math.abs(a.deltaCs), 0);
          recordAttemptLocally(attempt, totalErr);
          void persistAttemptToSupabase(attempt, totalErr);
          setPlayState('RUSH_SUMMARY');
          return;
        }
        recordAttemptLocally(attempt, null);
        void persistAttemptToSupabase(attempt, null);
        setPlayState('RESULT');
        return;
      }

      recordAttemptLocally(attempt, null);
      void persistAttemptToSupabase(attempt, null);
      setPlayState('RESULT');
    },
    [
      activePlayer,
      mode,
      persistAttemptToSupabase,
      persisted.soundEnabled,
      recordAttemptLocally,
      rushAttempts,
      stopRaf,
    ]
  );

  const startRun = useCallback(() => {
    stopRaf();
    if (playState === 'RUSH_SUMMARY') {
      setRushAttempts([]);
    }
    setLatestAttempt(null);
    setElapsedMs(0);
    lastWholeSecondRef.current = 0;
    blindSoundPlayedRef.current = false;
    startTimeRef.current = performance.now();
    setPlayState('RUNNING');
    soundEngine.playStart(persisted.soundEnabled);

    const tick = (now: number) => {
      const elapsed = now - startTimeRef.current;

      if (elapsed >= AUTO_STOP_MS) {
        finalizeStop(AUTO_STOP_MS);
        return;
      }

      const wholeSec = Math.floor(elapsed / 1000);
      if (wholeSec > lastWholeSecondRef.current) {
        lastWholeSecondRef.current = wholeSec;
        if (mode === 'blind' && wholeSec >= BLIND_HIDE_SECONDS) {
          if (!blindSoundPlayedRef.current) {
            blindSoundPlayedRef.current = true;
            soundEngine.playBlindLock(persisted.soundEnabled);
          }
        } else {
          soundEngine.playSecondTick(persisted.soundEnabled, wholeSec >= 6);
        }
      }

      setElapsedMs(elapsed);
      rafIdRef.current = requestAnimationFrame(tick);
    };

    rafIdRef.current = requestAnimationFrame(tick);
  }, [finalizeStop, mode, persisted.soundEnabled, playState, stopRaf]);

  const stopRun = useCallback(() => {
    if (playState !== 'RUNNING') return;
    const exactElapsed = performance.now() - startTimeRef.current;
    finalizeStop(exactElapsed);
  }, [finalizeStop, playState]);

  const resetToIdle = useCallback(() => {
    stopRaf();
    setPlayState('IDLE');
    setElapsedMs(0);
    setLatestAttempt(null);
    setRushAttempts([]);
  }, [stopRaf]);

  const handleModeChange = (nextMode: GameMode) => {
    if (playState === 'RUNNING') return;
    setMode(nextMode);
    resetToIdle();
  };

  // Cleanup animation frame on unmount and clear pointer stop lock on pointer release
  useEffect(() => {
    const clearLock = () => {
      window.setTimeout(() => {
        pointerStoppedLockRef.current = false;
      }, 0);
    };
    window.addEventListener('pointerup', clearLock);
    window.addEventListener('pointercancel', clearLock);
    return () => {
      stopRaf();
      window.removeEventListener('pointerup', clearLock);
      window.removeEventListener('pointercancel', clearLock);
    };
  }, [stopRaf]);

  // Low-latency keyboard controls: Space to Start or Stop, R to reset
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        if (playState === 'RUNNING') {
          stopRun();
        } else {
          startRun();
        }
      } else if (e.key === 'r' || e.key === 'R') {
        if (playState !== 'RUNNING') {
          resetToIdle();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [playState, resetToIdle, startRun, stopRun]);

  const toggleSound = () => {
    setPersisted((prev) => ({ ...prev, soundEnabled: !prev.soundEnabled }));
  };

  const handleRegisterPlayer = async (
    rawName: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const trimmed = rawName.trim().slice(0, MAX_PLAYER_NAME_LENGTH);
    if (!trimmed) {
      return { ok: false, error: '플레이어 이름을 입력해 주세요.' };
    }
    const duplicate = persisted.players.some(
      (p) => p.name.toLowerCase() === trimmed.toLowerCase()
    );
    if (duplicate) {
      return { ok: false, error: '이미 등록된 플레이어 이름입니다.' };
    }

    if (dbSyncMode === 'supabase') {
      try {
        const created = await createRemotePlayer(trimmed);
        setDbError(null);
        setPersisted((prev) => ({
          ...prev,
          players: [...prev.players, created],
          activePlayerId: created.id,
        }));
        resetToIdle();
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : '플레이어 등록에 실패했습니다.',
        };
      }
    }

    const newPlayer: PlayerProfile = {
      id: `p-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: trimmed,
      createdAt: Date.now(),
      stats: { ...INITIAL_STATS },
    };

    setPersisted((prev) => ({
      ...prev,
      players: [...prev.players, newPlayer],
      activePlayerId: newPlayer.id,
    }));
    resetToIdle();
    return { ok: true };
  };

  const handleSelectPlayer = (playerId: string | null) => {
    if (playState === 'RUNNING') return;
    setPersisted((prev) => ({
      ...prev,
      activePlayerId: playerId,
    }));
    resetToIdle();
  };

  const handleDeletePlayer = async (playerId: string) => {
    if (playState === 'RUNNING') return;
    if (dbSyncMode === 'supabase') {
      try {
        await deleteRemotePlayer(playerId);
        setDbError(null);
      } catch (err) {
        setDbError(
          err instanceof Error ? err.message : '플레이어 삭제에 실패했습니다.'
        );
        return;
      }
    }

    setPersisted((prev) => {
      const remaining = prev.players.filter((p) => p.id !== playerId);
      const nextActive =
        prev.activePlayerId === playerId
          ? remaining[0]?.id ?? null
          : prev.activePlayerId;
      return {
        ...prev,
        players: remaining,
        activePlayerId: nextActive,
        history: prev.history.filter((h) => h.playerId !== playerId),
      };
    });
    resetToIdle();
  };

  const handleResetRecords = async () => {
    if (playState === 'RUNNING') return;
    if (dbSyncMode === 'supabase') {
      try {
        await resetRemoteRecords();
        setDbError(null);
      } catch (err) {
        setDbError(
          err instanceof Error ? err.message : '기록 초기화에 실패했습니다.'
        );
        return;
      }
    }

    setPersisted((prev) => ({
      ...createDefaultPersistedData(),
      soundEnabled: prev.soundEnabled,
    }));
    resetToIdle();
  };

  const tierMeta = latestAttempt
    ? getTierMeta(latestAttempt.tier, latestAttempt.deltaCs)
    : null;

  const rushTotalErrorCs = rushAttempts.reduce(
    (sum, item) => sum + Math.abs(item.deltaCs),
    0
  );
  const rushSummary =
    playState === 'RUSH_SUMMARY' ? getRushGrade(rushTotalErrorCs) : null;

  const activeRushRound =
    playState === 'RUNNING'
      ? rushAttempts.length + 1
      : Math.min(rushAttempts.length, RUSH_ROUNDS);

  const rankedPlayers = sortPlayersByRank(persisted.players);
  const activeRankIndex = activePlayer
    ? rankedPlayers.findIndex((p) => p.id === activePlayer.id)
    : -1;
  const activeRankLabel =
    activePlayer &&
    activeRankIndex >= 0 &&
    activePlayer.stats.bestAbsDeltaCs !== null
      ? `현재 ${activeRankIndex + 1}위`
      : null;

  const rulerAttempts = activePlayer
    ? persisted.history.filter((item) => item.playerId === activePlayer.id)
    : persisted.history;

  return (
    <div className="min-h-screen bg-[#0D1117] text-[#F0F6FC] flex flex-col">
      {/* Top Bar Contract: Brand — Concise Links — 1 Primary Action */}
      <header className="border-b border-white/[0.08] bg-[#0D1117]/95 backdrop-blur-sm sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-8">
          <a
            href="#arena"
            className="font-display text-lg font-bold tracking-tight text-[#F0F6FC] whitespace-nowrap shrink-0"
          >
            7.77 크로노
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-400">
            <a
              href="#arena"
              className="hover:text-[#F0F6FC] transition-colors whitespace-nowrap shrink-0"
            >
              게임 플레이
            </a>
            <a
              href="#records"
              className="hover:text-[#F0F6FC] transition-colors whitespace-nowrap shrink-0"
            >
              순위표
            </a>
            <a
              href="#modes"
              className="hover:text-[#F0F6FC] transition-colors whitespace-nowrap shrink-0"
            >
              모드 안내
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={toggleSound}
              aria-pressed={persisted.soundEnabled}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-200 bg-[#161B22] border border-white/[0.1] rounded-lg hover:border-white/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-400"
            >
              {persisted.soundEnabled ? (
                <Volume2 className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
              ) : (
                <VolumeX className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
              )}
              <span>{persisted.soundEnabled ? '사운드 켜짐' : '사운드 꺼짐'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Game Workspace */}
      <main id="arena" className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-8 py-8 sm:py-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Primary Stage: Chronometer Arena */}
          <section
            aria-label="7.77 타이밍 경기장"
            className="lg:col-span-7 bg-[#161B22] border border-white/[0.08] rounded-xl p-6 sm:p-8 flex flex-col gap-6"
          >
            {/* Mode Segmented Control & Active Player Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-white/[0.07]">
              <div
                role="tablist"
                aria-label="게임 모드 선택"
                className="inline-flex items-center gap-1 p-1 bg-[#0D1117] border border-white/[0.07] rounded-lg self-start"
              >
                {MODES.map((m) => {
                  const active = mode === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      disabled={playState === 'RUNNING'}
                      onClick={() => handleModeChange(m)}
                      className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                        active
                          ? 'bg-[#212832] text-[#F0F6FC] shadow-sm'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {MODE_INFO[m].label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2 text-xs text-slate-400">
                <User className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                <span className="text-[#F0F6FC] font-medium truncate max-w-[140px]">
                  {activePlayerName}
                </span>
                {activeRankLabel ? (
                  <>
                    <span className="text-slate-600" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono tabular-nums text-amber-300">
                      {activeRankLabel}
                    </span>
                  </>
                ) : !activePlayer ? (
                  <>
                    <span className="text-slate-600" aria-hidden="true">
                      ·
                    </span>
                    <a
                      href="#records"
                      className="text-amber-300 hover:text-amber-200 underline underline-offset-2"
                    >
                      플레이어 등록 시 순위 반영
                    </a>
                  </>
                ) : null}
              </div>
            </div>

            <div className="text-center">
              <h1 className="font-display text-xl sm:text-2xl font-semibold text-[#F0F6FC] text-balance">
                정확히 7.77초에 멈추세요
              </h1>
              <p className="text-sm text-slate-400 mt-1">
                {MODE_INFO[mode].shortDesc}
              </p>
            </div>

            {/* 3-Round Rush Progress Strip */}
            {mode === 'rush' && (
              <div className="grid grid-cols-3 gap-3 border border-white/[0.07] bg-[#0D1117]/60 rounded-lg p-3">
                {[0, 1, 2].map((idx) => {
                  const roundItem = rushAttempts[idx];
                  const isCurrent =
                    playState === 'RUNNING' && activeRushRound === idx + 1;
                  return (
                    <div
                      key={idx}
                      className={`px-3 py-2 rounded-md border text-center ${
                        isCurrent
                          ? 'border-amber-400/50 bg-amber-400/5'
                          : 'border-white/[0.06] bg-[#161B22]/60'
                      }`}
                    >
                      <div className="text-[11px] text-slate-400">
                        라운드 {idx + 1}
                      </div>
                      <div className="font-mono tabular-nums text-sm font-semibold text-[#F0F6FC] mt-0.5">
                        {roundItem
                          ? formatCentiseconds(roundItem.stoppedCs)
                          : isCurrent
                            ? '진행 중'
                            : '대기'}
                      </div>
                      <div className="font-mono tabular-nums text-[11px] text-slate-400 mt-0.5">
                        {roundItem ? formatDeltaCs(roundItem.deltaCs) : '—'}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Central Chronometer Dial or Rush Summary */}
            {playState === 'RUSH_SUMMARY' && rushSummary ? (
              <div className="py-6 px-4 bg-[#0D1117]/70 border border-white/[0.08] rounded-xl text-center flex flex-col items-center gap-4">
                <div className="text-xs font-medium text-slate-400">
                  {activePlayerName} · 3라운드 러시 최종 결과
                </div>
                <div className="font-display text-6xl font-bold text-amber-300 leading-none">
                  {rushSummary.grade}등급
                </div>
                <div className="font-mono tabular-nums text-lg text-[#F0F6FC]">
                  총 오차 합계 {(rushTotalErrorCs / 100).toFixed(2)}초
                </div>
                <p className="text-sm text-slate-300 max-w-md">
                  {rushSummary.comment}
                </p>

                <div className="w-full max-w-sm border-t border-white/[0.08] pt-3 mt-1 divide-y divide-white/[0.06] text-sm">
                  {rushAttempts.map((a, i) => (
                    <div
                      key={a.id}
                      className="py-2 flex items-center justify-between font-mono tabular-nums"
                    >
                      <span className="text-slate-400">Round {i + 1}</span>
                      <span className="text-[#F0F6FC] font-semibold">
                        {formatCentiseconds(a.stoppedCs)}초
                      </span>
                      <span className="text-slate-300">
                        {formatDeltaCs(a.deltaCs)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="py-2 flex flex-col items-center">
                <ChronometerDial
                  elapsedMs={elapsedMs}
                  playState={playState}
                  mode={mode}
                  stoppedCs={latestAttempt?.stoppedCs ?? null}
                  tier={latestAttempt?.tier ?? null}
                />

                {/* Instant Result Feedback */}
                <div className="min-h-[56px] mt-4 flex flex-col items-center justify-center text-center">
                  {playState === 'RESULT' && latestAttempt && tierMeta ? (
                    <>
                      <div
                        className={`inline-flex items-center gap-2 text-base font-semibold ${tierMeta.textClass}`}
                      >
                        {latestAttempt.tier === 'PERFECT' && (
                          <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                        )}
                        <span>{tierMeta.title}</span>
                        <span className="text-slate-500" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-mono tabular-nums">
                          {formatDeltaCs(latestAttempt.deltaCs)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mt-1">
                        {latestAttempt.playerName} · {tierMeta.subtitle}
                      </p>
                    </>
                  ) : playState === 'RUNNING' ? (
                    <p className="text-xs text-slate-400">
                      {mode === 'blind' && elapsedMs / 1000 < BLIND_HIDE_SECONDS
                        ? '3.00초에 숫자가 사라집니다. 박자를 기억하세요.'
                        : '정확한 순간에 아래 정지 버튼을 누르세요.'}
                    </p>
                  ) : (
                    <p className="text-xs text-slate-500">
                      준비되면 시작 버튼을 누르거나 Space 키를 누르세요.
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Primary Tactile Control Bar */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              {playState === 'RUNNING' ? (
                <button
                  type="button"
                  onPointerDown={() => {
                    pointerStoppedLockRef.current = true;
                    stopRun();
                  }}
                  onClick={() => {
                    if (pointerStoppedLockRef.current) {
                      pointerStoppedLockRef.current = false;
                      return;
                    }
                    stopRun();
                  }}
                  className="flex-1 min-h-[56px] inline-flex items-center justify-center gap-2.5 px-6 py-3.5 text-base font-semibold bg-rose-500 hover:bg-rose-400 active:scale-[0.99] text-white rounded-xl transition-[background-color,transform] duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-white select-none"
                >
                  <Square className="w-4 h-4 fill-current" aria-hidden="true" />
                  <span>지금 정지!</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    if (pointerStoppedLockRef.current) {
                      pointerStoppedLockRef.current = false;
                      return;
                    }
                    startRun();
                  }}
                  className="flex-1 min-h-[56px] inline-flex items-center justify-center gap-2.5 px-6 py-3.5 text-base font-semibold bg-amber-500 hover:bg-amber-400 active:scale-[0.99] text-slate-950 rounded-xl transition-[background-color,transform] duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-300 select-none"
                >
                  <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                  <span>
                    {playState === 'RESULT'
                      ? mode === 'rush'
                        ? `다음 라운드 (${rushAttempts.length + 1}/3)`
                        : '다시 도전'
                      : playState === 'RUSH_SUMMARY'
                        ? '새 3라운드 러시 시작'
                        : '시작하기'}
                  </span>
                </button>
              )}

              {playState !== 'IDLE' && playState !== 'RUNNING' && (
                <button
                  type="button"
                  onClick={resetToIdle}
                  className="min-h-[56px] sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3.5 text-sm font-medium text-slate-300 bg-[#0D1117] border border-white/[0.1] hover:border-white/25 hover:text-[#F0F6FC] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                  <span>초기 화면</span>
                </button>
              )}
            </div>

            {/* Target Precision Ruler */}
            <TargetRuler
              attempts={rulerAttempts}
              latestAttempt={latestAttempt}
            />
          </section>

          {/* Secondary Stage: Player Registration, Ranked Leaderboard & History */}
          <div className="lg:col-span-5 flex flex-col gap-6">
            <RecordsPanel
              players={persisted.players}
              activePlayerId={persisted.activePlayerId}
              activeStats={activeStats}
              history={persisted.history}
              isRunning={playState === 'RUNNING'}
              dbSyncMode={dbSyncMode}
              dbError={dbError}
              onRefreshRemote={loadRemote}
              onRegisterPlayer={handleRegisterPlayer}
              onSelectPlayer={handleSelectPlayer}
              onDeletePlayer={handleDeletePlayer}
              onResetRecords={handleResetRecords}
            />
          </div>
        </div>

        {/* Mode Guide Section */}
        <section
          id="modes"
          aria-label="게임 모드 안내"
          className="mt-12 pt-10 border-t border-white/[0.08]"
        >
          <div className="mb-6">
            <h2 className="font-display text-lg font-semibold text-[#F0F6FC]">
              플레이 방법 및 모드 안내
            </h2>
            <p className="text-sm text-slate-400 mt-1">
              플레이어를 등록하고 세 가지 모드로 7.77초 감각을 겨뤄보세요.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {MODES.map((m, idx) => (
              <div
                key={m}
                className="bg-[#161B22] border border-white/[0.08] rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="text-xs font-mono tabular-nums text-amber-400/90">
                    0{idx + 1}. {MODE_INFO[m].label}
                  </div>
                  <h3 className="font-display text-base font-semibold text-[#F0F6FC] mt-1.5">
                    {MODE_INFO[m].shortDesc}
                  </h3>
                  <p className="text-sm text-slate-400 leading-relaxed mt-2">
                    {MODE_INFO[m].detailRule}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={playState === 'RUNNING'}
                  onClick={() => {
                    handleModeChange(m);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="self-start text-xs font-medium text-amber-300 hover:text-amber-200 underline underline-offset-4 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {mode === m ? '현재 선택된 모드' : `${MODE_INFO[m].label} 모드로 전환`}
                </button>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-white/[0.07] mt-12">
        <div className="max-w-6xl mx-auto px-4 sm:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span>7.77 크로노 · 정밀 스톱워치 타이밍 게임</span>
          <span>Space 키로 즉시 시작 및 정지</span>
        </div>
      </footer>
    </div>
  );
}
