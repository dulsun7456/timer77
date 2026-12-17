import React, { useState } from 'react';
import { RefreshCw, RotateCcw, Trash2, Trophy, UserPlus } from 'lucide-react';
import { AttemptRecord, PlayerProfile, PlayerStats } from '../types/game';
import {
  MAX_PLAYER_NAME_LENGTH,
  MODE_INFO,
  formatCentiseconds,
  formatDeltaCs,
  sortPlayersByRank,
} from '../utils/gameLogic';

export type DbSyncMode = 'loading' | 'supabase' | 'unconfigured' | 'schema-missing';

interface RecordsPanelProps {
  players: PlayerProfile[];
  activePlayerId: string | null;
  activeStats: PlayerStats;
  history: AttemptRecord[];
  isRunning: boolean;
  dbSyncMode: DbSyncMode;
  dbError: string | null;
  onRefreshRemote: () => void;
  onRegisterPlayer: (name: string) => Promise<{ ok: boolean; error?: string }>;
  onSelectPlayer: (playerId: string | null) => void;
  onDeletePlayer: (playerId: string) => Promise<void>;
  onResetRecords: () => Promise<void>;
}

type PanelTab = 'leaderboard' | 'history';
type HistoryFilter = 'all' | 'active';

export const RecordsPanel: React.FC<RecordsPanelProps> = ({
  players,
  activePlayerId,
  activeStats,
  history,
  isRunning,
  dbSyncMode,
  dbError,
  onRefreshRemote,
  onRegisterPlayer,
  onSelectPlayer,
  onDeletePlayer,
  onResetRecords,
}) => {
  const [nameInput, setNameInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [activeTab, setActiveTab] = useState<PanelTab>('leaderboard');
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all');
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [confirmDeletePlayerId, setConfirmDeletePlayerId] = useState<string | null>(null);

  const activePlayer = players.find((p) => p.id === activePlayerId) ?? null;
  const rankedPlayers = sortPlayersByRank(players);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isRunning || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const result = await onRegisterPlayer(nameInput);
      if (!result.ok) {
        setFormError(result.error ?? '이름을 확인해 주세요.');
        return;
      }
      setNameInput('');
      setFormError(null);
      setActiveTab('leaderboard');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetClick = async () => {
    if (!confirmingReset) {
      setConfirmingReset(true);
      return;
    }
    setIsSubmitting(true);
    try {
      await onResetRecords();
      setConfirmingReset(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  const filteredHistory =
    historyFilter === 'active'
      ? history.filter((item) => item.playerId === activePlayerId)
      : history;

  return (
    <section
      id="records"
      aria-label="플레이어 순위표 및 기록"
      className="bg-[#161B22] border border-white/[0.08] rounded-xl p-6 flex flex-col gap-5"
    >
      {/* Setup guide shown only when Supabase secrets or schema are missing */}
      {(dbSyncMode === 'unconfigured' || dbSyncMode === 'schema-missing') && (
        <div className="p-3.5 bg-[#0D1117] border border-amber-500/30 rounded-lg text-xs text-slate-300 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-amber-300">
              {dbSyncMode === 'unconfigured'
                ? 'Supabase 연결 설정이 필요합니다'
                : 'Supabase 테이블 생성이 필요합니다'}
            </span>
            <button
              type="button"
              onClick={onRefreshRemote}
              className="inline-flex items-center gap-1 text-[11px] text-amber-300 hover:text-amber-200 underline underline-offset-2 shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" aria-hidden="true" />
              <span>다시 확인</span>
            </button>
          </div>
          {dbSyncMode === 'unconfigured' ? (
            <p className="text-slate-400 leading-relaxed">
              AI Studio의 Secrets 패널에 <span className="font-mono text-slate-200">SUPABASE_URL</span>과{' '}
              <span className="font-mono text-slate-200">SUPABASE_ANON_KEY</span>(Publishable / anon 공개키)를 등록하면
              모든 기기에서 공유되는 순위표가 활성화됩니다. (현재는 브라우저에 임시 저장됩니다.)
            </p>
          ) : (
            <p className="text-slate-400 leading-relaxed">
              Supabase SQL Editor에서 최신 <span className="font-mono text-slate-200">supabase/schema.sql</span>{' '}
              스크립트를 실행한 뒤 다시 확인을 눌러주세요.
            </p>
          )}
        </div>
      )}

      {dbError && (
        <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-lg text-xs text-rose-300" role="alert">
          {dbError}
        </div>
      )}

      {/* Player Registration & Roster */}
      <div className="flex flex-col gap-3 pb-5 border-b border-white/[0.08]">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#F0F6FC]">
              플레이어 및 순위표
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              참가자를 등록하고 7.77 최고 기록을 겨뤄보세요
            </p>
          </div>
          <span className="font-mono tabular-nums text-xs text-slate-400 shrink-0">
            {players.length}명 등록
          </span>
        </div>

        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <label htmlFor="player-name-input" className="sr-only">
            플레이어 이름
          </label>
          <input
            id="player-name-input"
            type="text"
            value={nameInput}
            maxLength={MAX_PLAYER_NAME_LENGTH}
            disabled={isRunning || isSubmitting}
            onChange={(e) => {
              setNameInput(e.target.value);
              if (formError) setFormError(null);
            }}
            placeholder="플레이어 이름 입력"
            className="flex-1 min-w-0 h-10 px-3 text-sm bg-[#0D1117] text-[#F0F6FC] placeholder:text-slate-500 border border-white/[0.1] rounded-lg focus:outline-none focus:border-amber-400/70 disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={isRunning || isSubmitting}
            className="h-10 inline-flex items-center gap-1.5 px-4 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{isSubmitting ? '등록 중' : '등록'}</span>
          </button>
        </form>

        {formError && (
          <p className="text-xs text-rose-400" role="alert">
            {formError}
          </p>
        )}

        {/* Quick Player Turn Switcher */}
        {players.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1" role="group" aria-label="플레이어 전환">
            {players.map((p) => {
              const selected = p.id === activePlayerId;
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={isRunning || isSubmitting}
                  onClick={() => {
                    onSelectPlayer(p.id);
                    setConfirmDeletePlayerId(null);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                    selected
                      ? 'bg-amber-500/15 border-amber-400/60 text-amber-200'
                      : 'bg-[#0D1117] border-white/[0.08] text-slate-300 hover:border-white/20 hover:text-[#F0F6FC]'
                  }`}
                >
                  {p.name}
                </button>
              );
            })}
            <button
              type="button"
              disabled={isRunning || isSubmitting}
              onClick={() => {
                onSelectPlayer(null);
                setConfirmDeletePlayerId(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                activePlayerId === null
                  ? 'bg-slate-700/40 border-slate-400/50 text-slate-100'
                  : 'bg-[#0D1117] border-white/[0.08] text-slate-400 hover:border-white/20 hover:text-slate-200'
              }`}
            >
              게스트
            </button>
          </div>
        )}
      </div>

      {/* Tab Switcher: Leaderboard vs History */}
      <div className="flex items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="기록 보기 전환"
          className="inline-flex items-center gap-1 p-1 bg-[#0D1117] border border-white/[0.07] rounded-lg"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'leaderboard'}
            onClick={() => setActiveTab('leaderboard')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'leaderboard'
                ? 'bg-[#212832] text-[#F0F6FC]'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            순위표
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'history'}
            onClick={() => setActiveTab('history')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'history'
                ? 'bg-[#212832] text-[#F0F6FC]'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            개인 기록
          </button>
        </div>

        {(players.length > 0 || history.length > 0) && (
          <div className="flex items-center gap-2 shrink-0">
            {confirmingReset ? (
              <>
                <button
                  type="button"
                  disabled={isRunning || isSubmitting}
                  onClick={handleResetClick}
                  className="px-2.5 py-1.5 text-xs font-medium text-rose-200 bg-rose-500/20 border border-rose-500/40 rounded-lg hover:bg-rose-500/30 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  초기화 확인
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingReset(false)}
                  className="px-2 py-1.5 text-xs font-medium text-slate-400 hover:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  취소
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={isRunning || isSubmitting}
                onClick={handleResetClick}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-400 hover:text-slate-200 border border-white/[0.08] rounded-lg hover:border-white/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>전체 초기화</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Tab 1: Ranked Leaderboard */}
      {activeTab === 'leaderboard' ? (
        <div className="flex flex-col gap-3">
          {dbSyncMode === 'loading' ? (
            <div className="py-10 text-center text-sm text-slate-400">
              순위표 데이터를 불러오는 중입니다...
            </div>
          ) : rankedPlayers.length === 0 ? (
            <div className="py-10 px-4 text-center border border-dashed border-white/[0.08] rounded-lg">
              <p className="text-sm text-slate-300 font-medium">
                등록된 플레이어가 아직 없습니다
              </p>
              <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
                위 입력창에 이름을 등록하면 플레이어별 최고 기록과 7.77 순위가 여기에 집계됩니다.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-white/[0.06] max-h-[400px] overflow-y-auto pr-1">
              {rankedPlayers.map((player, index) => {
                const rank = index + 1;
                const isActive = player.id === activePlayerId;
                const hasPlayed = player.stats.bestAbsDeltaCs !== null;
                const isFirst = rank === 1 && hasPlayed;
                const isPerfectBest = player.stats.bestAbsDeltaCs === 0;
                const isConfirmingDelete = confirmDeletePlayerId === player.id;

                return (
                  <li
                    key={player.id}
                    className={`py-3 px-2.5 -mx-2.5 rounded-lg flex items-center justify-between gap-3 transition-colors ${
                      isActive ? 'bg-amber-500/[0.07]' : ''
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-7 text-center font-mono tabular-nums text-sm font-bold shrink-0 ${
                          isFirst
                            ? 'text-amber-300'
                            : rank <= 3 && hasPlayed
                              ? 'text-slate-200'
                              : 'text-slate-500'
                        }`}
                      >
                        {isFirst ? (
                          <Trophy className="w-4 h-4 text-amber-400 mx-auto" aria-label="1위" />
                        ) : (
                          `${rank}위`
                        )}
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <button
                            type="button"
                            disabled={isRunning || isSubmitting}
                            onClick={() => onSelectPlayer(player.id)}
                            className="font-medium text-sm text-[#F0F6FC] hover:text-amber-300 truncate text-left cursor-pointer disabled:cursor-not-allowed"
                          >
                            {player.name}
                          </button>
                          {isActive && (
                            <span className="text-[11px] text-amber-300 font-medium shrink-0">
                              (현재)
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-400 font-mono tabular-nums mt-0.5">
                          7.77 성공 {player.stats.perfectCount}회 · 총 {player.stats.totalAttempts}회
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right font-mono tabular-nums">
                        {hasPlayed && player.stats.bestTimeCs !== null ? (
                          <>
                            <div
                              className={`text-sm font-bold ${
                                isPerfectBest ? 'text-amber-300' : 'text-[#F0F6FC]'
                              }`}
                            >
                              {formatCentiseconds(player.stats.bestTimeCs)}
                            </div>
                            <div
                              className={`text-[11px] ${
                                isPerfectBest
                                  ? 'text-amber-400'
                                  : (player.stats.bestAbsDeltaCs ?? 999) <= 10
                                    ? 'text-emerald-300'
                                    : 'text-slate-400'
                              }`}
                            >
                              {isPerfectBest
                                ? 'PERFECT'
                                : `오차 ±${((player.stats.bestAbsDeltaCs ?? 0) / 100).toFixed(2)}초`}
                            </div>
                          </>
                        ) : (
                          <span className="text-xs text-slate-500">기록 없음</span>
                        )}
                      </div>

                      {isConfirmingDelete ? (
                        <button
                          type="button"
                          disabled={isRunning || isSubmitting}
                          onClick={async () => {
                            setIsSubmitting(true);
                            try {
                              await onDeletePlayer(player.id);
                              setConfirmDeletePlayerId(null);
                            } finally {
                              setIsSubmitting(false);
                            }
                          }}
                          className="px-2 py-1 text-[11px] font-medium text-rose-200 bg-rose-500/20 border border-rose-500/40 rounded hover:bg-rose-500/30 whitespace-nowrap cursor-pointer"
                        >
                          삭제
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isRunning || isSubmitting}
                          aria-label={`${player.name} 삭제`}
                          onClick={() => setConfirmDeletePlayerId(player.id)}
                          className="p-1.5 text-slate-500 hover:text-rose-400 transition-colors cursor-pointer disabled:opacity-40"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : (
        /* Tab 2: Active Player Stats & Attempt History */
        <div className="flex flex-col gap-5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>
              선택된 플레이어:{' '}
              <strong className="text-[#F0F6FC] font-medium">
                {activePlayer ? activePlayer.name : '게스트'}
              </strong>
            </span>
            <span className="font-mono tabular-nums">
              최고 연속 ±0.10초: {activeStats.bestCloseStreak}회
            </span>
          </div>

          <div className="grid grid-cols-2 border-y border-white/[0.08] divide-x divide-white/[0.08]">
            <div className="py-3.5 pr-4">
              <div className="text-xs text-slate-400">최고 근접 기록</div>
              <div className="font-mono tabular-nums text-2xl font-bold text-[#F0F6FC] mt-1">
                {activeStats.bestTimeCs !== null
                  ? formatCentiseconds(activeStats.bestTimeCs)
                  : '-.--'}
              </div>
              <div className="font-mono tabular-nums text-xs text-slate-400 mt-1">
                {activeStats.bestAbsDeltaCs !== null
                  ? activeStats.bestAbsDeltaCs === 0
                    ? '오차 0.00초'
                    : `오차 ±${(activeStats.bestAbsDeltaCs / 100).toFixed(2)}초`
                  : '도전 기록 없음'}
              </div>
            </div>

            <div className="py-3.5 pl-4">
              <div className="text-xs text-slate-400">7.77 달성</div>
              <div className="font-mono tabular-nums text-2xl font-bold text-amber-300 mt-1 flex items-center gap-2">
                <span>{activeStats.perfectCount}회</span>
                {activeStats.perfectCount > 0 && (
                  <Trophy className="w-4 h-4 text-amber-400" aria-hidden="true" />
                )}
              </div>
              <div className="font-mono tabular-nums text-xs text-slate-400 mt-1">
                총 {activeStats.totalAttempts}회 시도
              </div>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-3 gap-2">
              <h3 className="text-xs font-medium text-slate-300">최근 시도 기록</h3>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setHistoryFilter('all')}
                  className={`cursor-pointer ${
                    historyFilter === 'all'
                      ? 'text-amber-300 font-medium'
                      : 'text-slate-500 hover:text-slate-300'
                  }`}
                >
                  전체
                </button>
                <span className="text-slate-600" aria-hidden="true">
                  /
                </span>
                <button
                  type="button"
                  onClick={() => setHistoryFilter('active')}
                  className={`cursor-pointer ${
                    historyFilter === 'active'
                      ? 'text-amber-300 font-medium'
                      : 'text-slate-500 hover:text-slate-300'
                  }`}
                >
                  현재 플레이어
                </button>
              </div>
            </div>

            {filteredHistory.length === 0 ? (
              <div className="py-8 text-center text-sm text-slate-500">
                표시할 시도 기록이 없습니다.
              </div>
            ) : (
              <ul className="divide-y divide-white/[0.06] max-h-[240px] overflow-y-auto pr-1">
                {filteredHistory.slice(0, 25).map((item) => {
                  const isPerfect = item.tier === 'PERFECT';
                  const isClose = item.tier === 'ALMOST' || item.tier === 'GREAT';
                  return (
                    <li
                      key={item.id}
                      className="py-2.5 flex items-center justify-between gap-3 text-sm"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`font-mono tabular-nums font-bold ${
                            isPerfect
                              ? 'text-amber-300'
                              : isClose
                                ? 'text-emerald-300'
                                : 'text-slate-200'
                          }`}
                        >
                          {formatCentiseconds(item.stoppedCs)}
                        </span>
                        <span className="text-slate-600" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-xs text-slate-200 truncate">
                          {item.playerName}
                        </span>
                        <span className="text-slate-600" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-xs text-slate-400 shrink-0">
                          {MODE_INFO[item.mode].label}
                        </span>
                      </div>

                      <div className="shrink-0 text-xs font-mono tabular-nums">
                        <span
                          className={
                            isPerfect
                              ? 'text-amber-300 font-semibold'
                              : item.deltaCs < 0
                                ? 'text-sky-300'
                                : 'text-rose-300'
                          }
                        >
                          {isPerfect ? 'PERFECT' : formatDeltaCs(item.deltaCs)}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
