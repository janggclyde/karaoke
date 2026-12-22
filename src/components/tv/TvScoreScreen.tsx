import { useEffect, useState } from 'react';
import { Sparkles, Star, Trophy } from 'lucide-react';
import type { QueueItem, ScoreResult } from '../../../shared/types';
import { soundEngine } from '../../lib/soundEngine';

interface TvScoreScreenProps {
  result: ScoreResult;
  nextItem: QueueItem | null;
}

export function TvScoreScreen({ result, nextItem }: TvScoreScreenProps) {
  const [displayScore, setDisplayScore] = useState(0);
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    soundEngine.playScoreFanfare(result.tier);
    setRevealed(false);

    // Classic arcade/Platinum rolling number reveal!
    let step = 0;
    const totalSteps = 22;
    const timer = window.setInterval(() => {
      step++;
      if (step < totalSteps) {
        setDisplayScore(Math.floor(55 + Math.random() * 45));
      } else {
        setDisplayScore(result.score);
        setRevealed(true);
        clearInterval(timer);
      }
    }, 55);

    return () => clearInterval(timer);
  }, [result.timestamp, result.score, result.tier]);

  const starCount =
    result.score >= 95 ? 5 : result.score >= 90 ? 4 : result.score >= 84 ? 3 : 2;

  return (
    <div className="fixed inset-0 z-40 overflow-hidden select-none flex flex-col items-center justify-center bg-gradient-to-b from-[#071547] via-[#13114f] to-[#040614]">
      {/* Animated golden celebration radial glow */}
      <div
        className="absolute inset-0 opacity-65"
        style={{
          background:
            'radial-gradient(circle at 50% 44%, rgba(250,204,21,0.34) 0%, rgba(56,189,248,0.12) 38%, transparent 72%)',
        }}
      />
      <div className="absolute inset-0 tv-scanlines" />

      <div className="relative z-10 text-center px-6 max-w-4xl w-full">
        <div className="inline-flex items-center gap-3 px-6 py-2 rounded-full bg-yellow-400/20 border-2 border-yellow-300 text-yellow-200 font-osd text-xl font-bold tracking-[0.3em] uppercase osd-shadow mb-4">
          <Trophy className="w-6 h-6 text-yellow-300" />
          YOUR KARAOKE SCORE
          <Trophy className="w-6 h-6 text-yellow-300" />
        </div>

        <div className="font-osd text-2xl md:text-3xl text-cyan-200 osd-shadow font-bold">
          🎤 {result.singerName.toUpperCase()} —{' '}
          <span className="text-white">{result.song.title}</span>
        </div>

        {/* Iconic Giant Classic Videoke Score Number */}
        <div className="my-6 flex items-center justify-center">
          <div
            className={`relative px-14 py-6 rounded-3xl border-4 border-yellow-300 bg-gradient-to-b from-blue-900/90 to-slate-950/95 shadow-[0_0_80px_rgba(250,204,21,0.5)] ${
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

        {/* Stars */}
        <div className="flex items-center justify-center gap-3 my-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <Star
              key={i}
              className={`w-10 h-10 md:w-12 md:h-12 transition-all duration-300 ${
                i < starCount && revealed
                  ? 'text-yellow-300 fill-yellow-300 scale-110 drop-shadow-[0_0_12px_rgba(253,224,71,0.85)]'
                  : 'text-slate-600'
              }`}
            />
          ))}
        </div>

        {/* Classic Cheesy Platinum Remark */}
        <div
          className={`mt-4 font-osd text-3xl md:text-5xl font-bold tracking-wider osd-shadow-lg transition-opacity duration-300 ${
            revealed ? 'opacity-100 text-lime-300' : 'opacity-40 text-slate-300'
          }`}
        >
          {revealed ? result.remark : 'CALCULATING PERFORMANCE...'}
        </div>

        {/* Next Up Preview */}
        <div className="mt-10 inline-block bg-black/65 border border-cyan-400/50 rounded-xl px-6 py-3 font-osd text-lg md:text-xl text-cyan-200">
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
