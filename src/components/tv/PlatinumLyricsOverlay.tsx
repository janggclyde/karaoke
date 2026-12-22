import { useMemo } from 'react';
import type { LyricLine, LyricVoice } from '../../../shared/types';

interface PlatinumLyricsOverlayProps {
  lines: LyricLine[];
  currentTimeMs: number;
  offsetMs: number;
  songTitle: string;
  songArtist: string;
  lyricsSource: 'custom' | 'lrclib';
}

function getVoiceFillColor(voice: LyricVoice): { fill: string; glow: string; badge?: string } {
  if (voice === 'M') {
    return { fill: '#38bdf8', glow: 'rgba(56,189,248,0.65)', badge: 'MALE' };
  }
  if (voice === 'F') {
    return { fill: '#f472b6', glow: 'rgba(244,114,182,0.65)', badge: 'FEMALE' };
  }
  return { fill: '#facc15', glow: 'rgba(250,204,21,0.65)' };
}

function SweepLine({
  line,
  progress,
  isActive,
}: {
  line: LyricLine | null;
  progress: number;
  isActive: boolean;
}) {
  if (!line) {
    return <div className="min-h-[64px] md:min-h-[82px]" />;
  }

  const pct = Math.max(0, Math.min(100, progress * 100));
  const style = getVoiceFillColor(line.voice);

  return (
    <div className="flex flex-col items-center justify-center min-h-[64px] md:min-h-[82px] px-4">
      {style.badge && isActive && (
        <span
          className="mb-1 px-2.5 py-0.5 rounded-full text-[11px] font-osd font-bold tracking-widest uppercase border"
          style={{
            color: style.fill,
            borderColor: style.fill,
            backgroundColor: 'rgba(0,0,0,0.65)',
          }}
        >
          🎤 {style.badge}
        </span>
      )}
      <div className="relative inline-block max-w-[92vw] text-center leading-tight">
        {/* Base unsung layer: classic bold white with thick black TV outline */}
        <span
          className={`font-osd font-bold tracking-wide osd-shadow-lg block transition-all duration-150 ${
            isActive
              ? 'text-4xl sm:text-5xl md:text-6xl text-white scale-[1.02]'
              : 'text-3xl sm:text-4xl md:text-5xl text-slate-200/90'
          }`}
        >
          {line.text}
        </span>

        {/* Sweeping sung layer: wipes smoothly left-to-right at 60fps */}
        {pct > 0 && (
          <span
            aria-hidden="true"
            className={`font-osd font-bold tracking-wide osd-shadow-lg block absolute inset-0 pointer-events-none ${
              isActive
                ? 'text-4xl sm:text-5xl md:text-6xl scale-[1.02]'
                : 'text-3xl sm:text-4xl md:text-5xl'
            }`}
            style={{
              color: style.fill,
              clipPath: `inset(0 ${100 - pct}% 0 0)`,
              filter: `drop-shadow(0 0 10px ${style.glow})`,
            }}
          >
            {line.text}
          </span>
        )}
      </div>
    </div>
  );
}

export function PlatinumLyricsOverlay({
  lines,
  currentTimeMs,
  offsetMs,
  songTitle,
  songArtist,
  lyricsSource,
}: PlatinumLyricsOverlayProps) {
  const effectiveMs = currentTimeMs + offsetMs;

  // Determine active line index, alternating top/bottom Platinum slots, and 4-dot countdown
  const view = useMemo(() => {
    if (lines.length === 0) {
      return {
        topLine: null as LyricLine | null,
        topProgress: 0,
        topActive: false,
        bottomLine: null as LyricLine | null,
        bottomProgress: 0,
        bottomActive: false,
        countdownDots: 0,
        isInstrumental: false,
      };
    }

    // Find latest line whose timeMs <= effectiveMs
    let currentIdx = -1;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].timeMs <= effectiveMs) currentIdx = i;
      else break;
    }

    // Before the very first line (Song Intro)
    if (currentIdx === -1) {
      const first = lines[0];
      const gap = first.timeMs - effectiveMs;
      const dots =
        gap > 150 && gap <= 4200 ? Math.min(4, Math.max(1, Math.ceil(gap / 950))) : 0;
      return {
        topLine: first,
        topProgress: 0,
        topActive: false,
        bottomLine: lines[1] ?? null,
        bottomProgress: 0,
        bottomActive: false,
        countdownDots: dots,
        isInstrumental: gap > 4200,
      };
    }

    const active = lines[currentIdx];
    const next = lines[currentIdx + 1] ?? null;

    // Check if we're in a long instrumental break between lines
    const afterActiveEnd = effectiveMs > active.endTimeMs + 900;
    const gapToNext = next ? next.timeMs - effectiveMs : 999999;

    if (afterActiveEnd && next && gapToNext > 200) {
      const nextIsEven = (currentIdx + 1) % 2 === 0;
      const nextNext = lines[currentIdx + 2] ?? null;
      const dots =
        gapToNext <= 4200 ? Math.min(4, Math.max(1, Math.ceil(gapToNext / 950))) : 0;
      return {
        topLine: nextIsEven ? next : nextNext,
        topProgress: 0,
        topActive: false,
        bottomLine: nextIsEven ? nextNext : next,
        bottomProgress: 0,
        bottomActive: false,
        countdownDots: dots,
        isInstrumental: gapToNext > 4200,
      };
    }

    // Active line singing: compute smooth 0..1 sweep progress
    const duration = Math.max(600, active.endTimeMs - active.timeMs);
    const activeProgress = Math.max(0, Math.min(1, (effectiveMs - active.timeMs) / duration));

    // Classic Platinum 2-Line Alternating Cadence:
    // Even indices live in Top Slot, Odd indices live in Bottom Slot!
    const activeIsEven = currentIdx % 2 === 0;
    const topLine = activeIsEven ? active : next;
    const bottomLine = activeIsEven ? next : active;

    return {
      topLine,
      topProgress: activeIsEven ? activeProgress : 0,
      topActive: activeIsEven,
      bottomLine,
      bottomProgress: activeIsEven ? 0 : activeProgress,
      bottomActive: !activeIsEven,
      countdownDots: 0,
      isInstrumental: false,
    };
  }, [lines, effectiveMs]);

  const offsetSec = (offsetMs / 1000).toFixed(1);

  return (
    <div className="fixed inset-0 z-20 pointer-events-none select-none flex flex-col justify-end pb-12 sm:pb-16 px-4">
      {/* Classic 4-Dot Beat Countdown (● ● ● ●) OR Instrumental Break Indicator */}
      <div className="min-h-[44px] flex items-center justify-center mb-3">
        {view.countdownDots > 0 ? (
          <div className="flex items-center gap-3.5 px-5 py-1.5 rounded-full bg-black/55 border border-yellow-400/50">
            {[4, 3, 2, 1].map((dotNum) => {
              const lit = dotNum <= view.countdownDots;
              const dotColor =
                dotNum === 1
                  ? 'bg-rose-400 shadow-[0_0_14px_#fb7185]'
                  : dotNum === 2
                    ? 'bg-orange-400 shadow-[0_0_14px_#fb923c]'
                    : dotNum === 3
                      ? 'bg-yellow-300 shadow-[0_0_14px_#fde047]'
                      : 'bg-lime-400 shadow-[0_0_14px_#a3e635]';
              return (
                <span
                  key={dotNum}
                  className={`w-4 h-4 md:w-5 md:h-5 rounded-full transition-all duration-150 ${
                    lit ? `${dotColor} scale-110` : 'bg-slate-600/40 scale-90'
                  }`}
                />
              );
            })}
          </div>
        ) : view.isInstrumental ? (
          <div className="px-5 py-1.5 rounded-full bg-blue-950/75 border border-cyan-400/50 font-osd text-base md:text-lg font-bold tracking-[0.22em] text-cyan-200 osd-shadow uppercase">
            ♪ {songTitle} — {songArtist} ♪
          </div>
        ) : null}
      </div>

      {/* Classic 2-Line Alternating Platinum Lyrics Box */}
      <div className="w-full max-w-6xl mx-auto space-y-3 sm:space-y-4">
        <SweepLine
          line={view.topLine}
          progress={view.topProgress}
          isActive={view.topActive}
        />
        <SweepLine
          line={view.bottomLine}
          progress={view.bottomProgress}
          isActive={view.bottomActive}
        />
      </div>

      {/* Subtle Bottom-Right Status Hint */}
      <div className="fixed bottom-3 right-5 bg-black/55 border border-white/15 rounded-lg px-2.5 py-1 text-[10px] font-lcd text-slate-300/80 tracking-wider">
        {lyricsSource === 'custom' ? 'CUSTOM LRC' : 'AUTO LYRICS'} • SYNC{' '}
        <span className="text-yellow-300">
          {offsetMs >= 0 ? `+${offsetSec}s` : `${offsetSec}s`}
        </span>{' '}
        • [V] VIDEO • [/] SYNC
      </div>
    </div>
  );
}
