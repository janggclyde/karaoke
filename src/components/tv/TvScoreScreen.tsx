import { useEffect, useState } from 'react';
import { Mic2, Sparkles, Star, Trophy } from 'lucide-react';
import type { QueueItem, ScoreResult } from '../../../shared/types';
import { soundEngine } from '../../lib/soundEngine';

interface TvScoreScreenProps {
  result: ScoreResult;
  nextItem: QueueItem | null;
}

const CELEBRATION_SPARKS = [
  { left: '14%', top: '20%', delay: '0s', size: 'w-3 h-3', color: 'bg-yellow-300' },
  { left: '24%', top: '68%', delay: '0.4s', size: 'w-2.5 h-2.5', color: 'bg-cyan-300' },
  { left: '78%', top: '22%', delay: '0.2s', size: 'w-3.5 h-3.5', color: 'bg-lime-300' },
  { left: '84%', top: '64%', delay: '0.7s', size: 'w-2.5 h-2.5', color: 'bg-amber-400' },
  { left: '34%', top: '16%', delay: '0.9s', size: 'w-2 h-2', color: 'bg-pink-300' },
  { left: '66%', top: '76%', delay: '0.5s', size: 'w-3 h-3', color: 'bg-yellow-200' },
];

export function TvScoreScreen({ result, nextItem }: TvScoreScreenProps) {
  const [displayScore, setDisplayScore] = useState(0);
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    setRevealed(false);
    setDisplayScore(55);

    // Synchronized 1.15s arcade drumroll count-up -> exact reveal hit + brass fanfare!
    let step = 0;
    const totalSteps = 21;
    const timer = window.setInterval(() => {
      step++;
      const progress = step / totalSteps;
      if (step < totalSteps) {
        soundEngine.playScoreRollTick(progress);
        // Converge rolling numbers toward the real score in the last few ticks so it feels grounded
        const jitter = Math.round((1 - progress) * (Math.random() * 26 - 13));
        const interpolated = Math.round(58 + (result.score - 58) * progress + jitter);
        setDisplayScore(Math.max(55, Math.min(100, interpolated)));
      } else {
        setDisplayScore(result.score);
        setRevealed(true);
        soundEngine.playScoreFanfare(result.tier);
        clearInterval(timer);
      }
    }, 55);

    return () => clearInterval(timer);
  }, [result.timestamp, result.score, result.tier]);

  const starCount =
    result.score >= 95
      ? 5
      : result.score >= 89
        ? 4
        : result.score >= 82
          ? 3
          : result.score >= 72
            ? 2
            : 1;

  return (
    <div className="fixed inset-0 z-40 overflow-hidden select-none flex flex-col items-center justify-center bg-gradient-to-b from-[#071547] via-[#13114f] to-[#040614] animate-fade-in">
      {/* Rotating Golden Sunburst Rays */}
      <div
        className="absolute left-1/2 top-[45%] w-[140vmax] h-[140vmax] opacity-20 pointer-events-none animate-sunburst"
        style={{
          background:
            'repeating-conic-gradient(from 0deg, rgba(250,204,21,0.42) 0deg 10deg, transparent 10deg 24deg)',
        }}
      />

      {/* Animated golden celebration radial glow */}
      <div
        className="absolute inset-0 opacity-70"
        style={{
          background:
            'radial-gradient(circle at 50% 44%, rgba(250,204,21,0.36) 0%, rgba(56,189,248,0.14) 38%, transparent 72%)',
        }}
      />

      {/* Floating Celebration Sparkle Orbs when Score is Revealed */}
      {revealed &&
        result.score >= 85 &&
        CELEBRATION_SPARKS.map((sp, i) => (
          <span
            key={i}
            style={{ left: sp.left, top: sp.top, animationDelay: sp.delay }}
            className={`absolute rounded-full ${sp.size} ${sp.color} blur-[0.5px] shadow-[0_0_14px_currentColor] animate-ping pointer-events-none`}
          />
        ))}

      <div className="absolute inset-0 tv-scanlines" />

      <div className="relative z-10 text-center px-6 max-w-4xl w-full">
        <div className="inline-flex items-center gap-3 px-6 py-2 rounded-full bg-yellow-400/20 border-2 border-yellow-300 text-yellow-200 font-osd text-xl font-bold tracking-[0.3em] uppercase osd-shadow mb-4 animate-fade-up">
          <Trophy className="w-6 h-6 text-yellow-300 animate-bounce" />
          YOUR KARAOKE SCORE
          <Trophy className="w-6 h-6 text-yellow-300 animate-bounce" />
        </div>

        <div className="font-osd text-2xl md:text-3xl text-cyan-200 osd-shadow font-bold animate-fade-up [animation-delay:70ms]">
          🎤 {result.singerName.toUpperCase()} —{' '}
          <span className="text-white">{result.song.title}</span>
        </div>

        {/* Iconic Giant Classic Videoke Score Number */}
        <div className="my-6 flex items-center justify-center">
          <div
            className={`relative px-14 py-6 rounded-3xl border-4 border-yellow-300 bg-gradient-to-b from-blue-900/92 to-slate-950/96 shadow-[0_0_90px_rgba(250,204,21,0.55)] transition-transform ${
              revealed ? 'animate-pop-score' : ''
            }`}
          >
            <span className="font-pixel text-7xl md:text-9xl text-yellow-300 osd-shadow-lg tracking-wider">
              {String(displayScore).padStart(2, '0')}
            </span>
            {revealed && result.score >= 95 && (
              <Sparkles className="w-12 h-12 text-lime-300 absolute -top-5 -right-5 animate-bounce" />
            )}
          </div>
        </div>

        {/* Staggered Sequential Stars */}
        <div className="flex items-center justify-center gap-3 my-4">
          {Array.from({ length: 5 }).map((_, i) => {
            const lit = i < starCount && revealed;
            return (
              <Star
                key={i}
                style={{ transitionDelay: lit ? `${i * 95}ms` : '0ms' }}
                className={`w-10 h-10 md:w-12 md:h-12 transition-all duration-300 ${
                  lit
                    ? 'text-yellow-300 fill-yellow-300 scale-115 drop-shadow-[0_0_14px_rgba(253,224,71,0.9)]'
                    : 'text-slate-700 scale-95'
                }`}
              />
            );
          })}
        </div>

        {/* Classic Cheesy Platinum Remark */}
        <div
          className={`mt-3 font-osd text-3xl md:text-5xl font-extrabold tracking-wider osd-shadow-lg transition-all duration-500 ${
            revealed
              ? 'opacity-100 translate-y-0 text-gold-shimmer'
              : 'opacity-40 translate-y-2 text-slate-300'
          }`}
        >
          {revealed ? result.remark : 'ANALYZING VOCAL PERFORMANCE...'}
        </div>

        {/* Synchronized Real-Time Vocal Breakdown Bars (shown when scored from live microphone) */}
        {revealed && result.breakdown?.micUsed && (
          <div className="mt-5 mx-auto max-w-2xl glass-panel border border-lime-400/45 rounded-2xl px-5 py-3.5 animate-fade-up">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-osd font-bold tracking-widest text-lime-300 uppercase mb-2.5">
              <span className="inline-flex items-center gap-1.5">
                <Mic2 className="w-4 h-4" />
                LIVE VOCAL ANALYSIS BREAKDOWN
              </span>
              <span className="text-cyan-200 font-lcd">
                {Math.round(result.breakdown.voicedSec)}s VOCALS
                {result.breakdown.detectedKey ? ` • KEY: ${result.breakdown.detectedKey.toUpperCase()}` : ''}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left">
              {[
                {
                  label: 'PITCH & KEY',
                  val: result.breakdown.pitchAccuracy,
                  bar: 'from-lime-400 to-emerald-300',
                },
                {
                  label: 'SUSTAIN & FLOW',
                  val: result.breakdown.sustainAndFlow,
                  bar: 'from-yellow-300 to-amber-400',
                },
                {
                  label: 'PROJECTION',
                  val: result.breakdown.voiceProjection,
                  bar: 'from-cyan-400 to-sky-300',
                },
              ].map((m) => (
                <div key={m.label} className="bg-slate-950/75 border border-white/10 rounded-xl px-3 py-2">
                  <div className="flex items-center justify-between text-xs font-osd font-bold">
                    <span className="text-slate-300 tracking-wider">{m.label}</span>
                    <span className="font-lcd text-yellow-300">{m.val}%</span>
                  </div>
                  <div className="mt-1.5 h-2 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      style={{ width: `${m.val}%` }}
                      className={`h-full rounded-full bg-gradient-to-r ${m.bar} transition-all duration-700`}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Next Up Preview */}
        <div className="mt-6 inline-block glass-panel border border-cyan-400/55 rounded-2xl px-6 py-3 font-osd text-lg md:text-xl text-cyan-200 animate-fade-up [animation-delay:200ms]">
          {nextItem ? (
            <>
              NEXT UP:{' '}
              <span className="font-lcd text-yellow-300 font-bold">{nextItem.song.code}</span> —{' '}
              <span className="text-white font-bold">{nextItem.song.title}</span>
              {nextItem.singerName ? (
                <span className="text-amber-300 ml-2">({nextItem.singerName})</span>
              ) : null}
            </>
          ) : (
            <span>QUEUE COMPLETE — RETURNING TO STANDBY SCREEN</span>
          )}
        </div>
      </div>
    </div>
  );
}
