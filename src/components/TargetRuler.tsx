import React from 'react';
import { AttemptRecord } from '../types/game';

interface TargetRulerProps {
  attempts: AttemptRecord[];
  latestAttempt: AttemptRecord | null;
}

const WINDOW_CS = 50; // ±0.50s around 7.77s

export const TargetRuler: React.FC<TargetRulerProps> = ({ attempts, latestAttempt }) => {
  const recent = attempts.slice(0, 8);

  const toPercent = (deltaCs: number) => {
    const clamped = Math.max(-WINDOW_CS, Math.min(WINDOW_CS, deltaCs));
    return ((clamped + WINDOW_CS) / (WINDOW_CS * 2)) * 100;
  };

  return (
    <div className="pt-4 border-t border-white/[0.07]">
      <div className="flex items-center justify-between text-xs text-slate-400 mb-3">
        <span className="font-medium text-slate-300">7.77 오차 분포 눈금</span>
        <span className="font-mono tabular-nums text-slate-500">-0.50초 ~ +0.50초</span>
      </div>

      <div className="relative h-10 flex items-center">
        {/* Horizontal axis */}
        <div className="w-full h-px bg-white/15 relative">
          {/* Center 7.77 target tick */}
          <div
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-0.5 h-5 bg-amber-400"
            style={{ left: '50%' }}
            title="목표 7.77초"
          />
          {/* -0.25s and +0.25s ticks */}
          <div
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-px h-2.5 bg-white/20"
            style={{ left: '25%' }}
          />
          <div
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-px h-2.5 bg-white/20"
            style={{ left: '75%' }}
          />
        </div>

        {/* Previous attempts markers */}
        {recent.map((item) => {
          const isLatest = latestAttempt?.id === item.id;
          const left = `${toPercent(item.deltaCs)}%`;
          return (
            <div
              key={item.id}
              style={{ left }}
              title={`${(item.stoppedCs / 100).toFixed(2)}초 (${item.deltaCs >= 0 ? '+' : ''}${(item.deltaCs / 100).toFixed(2)}초)`}
              className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 transition-transform duration-150 ${
                isLatest
                  ? 'w-3 h-3 rotate-45 bg-amber-400 border border-[#0D1117] z-20'
                  : 'w-2 h-2 rounded-full bg-slate-400/55 z-10'
              }`}
            />
          );
        })}
      </div>

      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 mt-1">
        <span>7.27 (빠름)</span>
        <span className="text-amber-400/90 font-medium">7.77</span>
        <span>8.27 (늦음)</span>
      </div>
    </div>
  );
};
