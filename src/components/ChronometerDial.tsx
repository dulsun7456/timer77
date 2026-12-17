import React from 'react';
import { AccuracyTier, GameMode, PlayState } from '../types/game';
import { BLIND_HIDE_SECONDS, MAX_DIAL_SECONDS, formatCentiseconds } from '../utils/gameLogic';

interface ChronometerDialProps {
  elapsedMs: number;
  playState: PlayState;
  mode: GameMode;
  stoppedCs: number | null;
  tier: AccuracyTier | null;
}

const DIAL_SIZE = 320;
const CENTER = DIAL_SIZE / 2;
const RADIUS = 134;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const TARGET_RATIO = 7.77 / MAX_DIAL_SECONDS; // 0.777 of 10s dial

export const ChronometerDial: React.FC<ChronometerDialProps> = ({
  elapsedMs,
  playState,
  mode,
  stoppedCs,
  tier,
}) => {
  const currentSeconds = elapsedMs / 1000;
  const isBlindMasked =
    mode === 'blind' && playState === 'RUNNING' && currentSeconds >= BLIND_HIDE_SECONDS;

  // Progress ratio clamped 0..1 around the 10s sweep
  const visualSeconds = isBlindMasked
    ? BLIND_HIDE_SECONDS
    : Math.min(currentSeconds, MAX_DIAL_SECONDS);
  const progressRatio = Math.min(1, Math.max(0, visualSeconds / MAX_DIAL_SECONDS));
  const strokeDashoffset = CIRCUMFERENCE * (1 - progressRatio);

  // Target notch coordinates on the circle (top = -90deg)
  const targetAngleRad = (TARGET_RATIO * 360 - 90) * (Math.PI / 180);
  const notchInnerX = CENTER + (RADIUS - 11) * Math.cos(targetAngleRad);
  const notchInnerY = CENTER + (RADIUS - 11) * Math.sin(targetAngleRad);
  const notchOuterX = CENTER + (RADIUS + 11) * Math.cos(targetAngleRad);
  const notchOuterY = CENTER + (RADIUS + 11) * Math.sin(targetAngleRad);

  const displayedCs =
    playState === 'RESULT' && stoppedCs !== null
      ? stoppedCs
      : Math.floor(elapsedMs / 10);

  const subMillisecondDigit =
    playState === 'RESULT' ? Math.floor(elapsedMs % 10) : null;

  let arcColor = '#F59E0B';
  let digitColorClass = 'text-[#F0F6FC]';

  if (playState === 'RESULT' && tier) {
    if (tier === 'PERFECT') {
      arcColor = '#F59E0B';
      digitColorClass = 'text-amber-300';
    } else if (tier === 'ALMOST' || tier === 'GREAT') {
      arcColor = '#10B981';
      digitColorClass = 'text-emerald-300';
    } else if (tier === 'MISS') {
      arcColor = '#F43F5E';
      digitColorClass = 'text-rose-300';
    }
  } else if (isBlindMasked) {
    arcColor = '#475569';
    digitColorClass = 'text-slate-400';
  }

  return (
    <div className="relative flex items-center justify-center select-none">
      <svg
        viewBox={`0 0 ${DIAL_SIZE} ${DIAL_SIZE}`}
        className="w-[268px] h-[268px] sm:w-[320px] sm:h-[320px] overflow-visible"
        aria-hidden="true"
      >
        {/* Subtle outer precision tick ring */}
        {Array.from({ length: 60 }).map((_, i) => {
          const angle = ((i / 60) * 360 - 90) * (Math.PI / 180);
          const isMajor = i % 5 === 0;
          const r1 = RADIUS + 15;
          const r2 = RADIUS + (isMajor ? 22 : 18);
          return (
            <line
              key={i}
              x1={CENTER + r1 * Math.cos(angle)}
              y1={CENTER + r1 * Math.sin(angle)}
              x2={CENTER + r2 * Math.cos(angle)}
              y2={CENTER + r2 * Math.sin(angle)}
              stroke={isMajor ? 'rgba(240,246,252,0.22)' : 'rgba(240,246,252,0.08)'}
              strokeWidth={isMajor ? 1.5 : 1}
              strokeLinecap="round"
            />
          );
        })}

        {/* Background dial track */}
        <circle
          cx={CENTER}
          cy={CENTER}
          r={RADIUS}
          fill="#10151D"
          stroke="rgba(255,255,255,0.08)"
          strokeWidth={8}
        />

        {/* Active progress arc */}
        <circle
          cx={CENTER}
          cy={CENTER}
          r={RADIUS}
          fill="none"
          stroke={arcColor}
          strokeWidth={8}
          strokeLinecap="round"
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={strokeDashoffset}
          transform={`rotate(-90 ${CENTER} ${CENTER})`}
          className="transition-[stroke] duration-150"
        />

        {/* 7.77 Target Notch */}
        <line
          x1={notchInnerX}
          y1={notchInnerY}
          x2={notchOuterX}
          y2={notchOuterY}
          stroke="#F59E0B"
          strokeWidth={3}
          strokeLinecap="round"
        />
      </svg>

      {/* Center Readout */}
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6">
        <span className="text-xs font-medium tracking-wide text-slate-400 mb-2">
          {isBlindMasked ? '블라인드 구간 · 감각으로 정지' : '목표 7.77초'}
        </span>

        <div
          className={`font-mono tabular-nums text-6xl sm:text-7xl font-bold tracking-tight leading-none transition-colors duration-150 ${digitColorClass}`}
          aria-live="off"
        >
          {isBlindMasked ? '?.??' : formatCentiseconds(displayedCs)}
        </div>

        <div className="h-6 mt-2 flex items-center justify-center">
          {playState === 'RESULT' && subMillisecondDigit !== null ? (
            <span className="font-mono tabular-nums text-xs text-slate-400">
              정밀 측정 {(elapsedMs / 1000).toFixed(3)}초
            </span>
          ) : playState === 'RUNNING' && isBlindMasked ? (
            <span className="text-xs text-amber-400/90 font-medium">
              숫자가 숨겨졌습니다
            </span>
          ) : playState === 'IDLE' ? (
            <span className="text-xs text-slate-500">
              시작 후 정확히 7.77초에 멈추세요
            </span>
          ) : (
            <span className="text-xs text-slate-500">집중하세요</span>
          )}
        </div>
      </div>
    </div>
  );
};
