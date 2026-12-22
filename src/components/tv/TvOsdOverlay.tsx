import { Pause, Radio, Sparkles } from 'lucide-react';
import type { KaraokeState, TvToast } from '../../../shared/types';
import { QrCodeImg } from '../QrCodeImg';

interface TvOsdOverlayProps {
  state: KaraokeState;
  toasts: TvToast[];
}

export function TvOsdOverlay({ state, toasts }: TvOsdOverlayProps) {
  const isPlayingOrPaused =
    state.phase === 'playing' || state.phase === 'paused' || state.phase === 'intro';
  const nextUp = state.queue[0] ?? null;
  const digitInput = state.digitInput;
  const hasDigits = digitInput.digits.length > 0;

  return (
    <div className="fixed inset-0 pointer-events-none z-30 select-none">
      {/* Classic Platinum Top OSD Bar (visible whenever playing/intro/paused OR queue has songs) */}
      {(isPlayingOrPaused || state.queue.length > 0) && (
        <div className="flex items-start justify-between px-6 pt-4 gap-4">
          {/* Top-Left: RESERVE count & NEXT song in iconic bold green/yellow TV outline */}
          <div className="flex flex-col gap-1 max-w-[75%]">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 font-osd font-bold text-xl md:text-2xl tracking-wider osd-shadow">
              <span className="text-lime-400">
                RES:{' '}
                <span className="font-lcd text-yellow-300">
                  {String(state.queue.length).padStart(2, '0')}
                </span>
              </span>

              {nextUp ? (
                <span className="text-cyan-300 truncate max-w-[60vw]">
                  NEXT:{' '}
                  <span className="font-lcd text-yellow-300">{nextUp.song.code}</span>{' '}
                  <span className="text-white">{nextUp.song.title}</span>
                  {nextUp.singerName ? (
                    <span className="text-amber-300 text-lg ml-2">({nextUp.singerName})</span>
                  ) : null}
                </span>
              ) : (
                <span className="text-slate-200/85 text-lg">NEXT: -- RESERVE A SONG --</span>
              )}
            </div>

            {state.currentItem && (
              <div className="font-osd text-sm md:text-base font-bold text-yellow-200/95 osd-shadow tracking-wide truncate">
                NOW PLAYING:{' '}
                <span className="font-lcd text-lime-300">{state.currentItem.song.code}</span> —{' '}
                {state.currentItem.song.title} ({state.currentItem.song.artist})
                {state.currentItem.singerName ? ` • 🎤 ${state.currentItem.singerName}` : ''}
              </div>
            )}
          </div>

          {/* Top-Right: Compact Corner QR Badge during playback (never blocks bottom lyrics!) */}
          {isPlayingOrPaused && state.qrVisibleDuringPlay && (
            <div className="bg-black/75 border-2 border-cyan-400/75 rounded-xl p-1.5 shadow-2xl flex flex-col items-center shrink-0">
              <div className="bg-white rounded-lg p-1">
                <QrCodeImg
                  value={state.remoteUrl}
                  alt="Scan QR"
                  className="w-20 h-20 md:w-24 md:h-24 block"
                />
              </div>
              <span className="font-osd text-[10px] font-bold tracking-widest text-cyan-200 mt-1 uppercase">
                SCAN TO QUEUE
              </span>
            </div>
          )}
        </div>
      )}

      {/* LIVE DIGIT ENTRY POPUP — Classic Platinum [ 1 0 0 0 1 ] Green/Yellow Box */}
      {hasDigits && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-40">
          <div className="bg-blue-950/92 border-[3px] border-lime-400 rounded-2xl px-8 py-4 shadow-[0_0_40px_rgba(74,222,128,0.45)] text-center min-w-[340px]">
            <div className="font-osd text-xs font-bold tracking-[0.25em] text-cyan-300 uppercase mb-1">
              SONG NUMBER INPUT
            </div>
            <div className="font-lcd text-5xl md:text-6xl font-extrabold tracking-[0.22em] text-yellow-300 osd-shadow-lg">
              {digitInput.digits.padEnd(5, '_')}
            </div>
            <div className="mt-2 min-h-[28px] font-osd text-lg font-bold osd-shadow">
              {digitInput.matchedSong ? (
                <span className="text-lime-300">
                  {digitInput.matchedSong.title}{' '}
                  <span className="text-white/90 font-normal">
                    — {digitInput.matchedSong.artist}
                  </span>
                </span>
              ) : digitInput.digits.length >= 5 ? (
                <span className="text-rose-400">SONG NOT FOUND</span>
              ) : (
                <span className="text-slate-300 text-sm tracking-wider">
                  PRESS RESERVE TO QUEUE
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* CLASSIC PLATINUM "NOW SINGING" INTRO TITLE CARD */}
      {state.phase === 'intro' && state.currentItem && (
        <div className="fixed inset-0 flex items-center justify-center bg-black/55 backdrop-blur-[2px] z-35">
          <div className="bg-gradient-to-b from-blue-950/95 via-indigo-950/95 to-slate-950/95 border-[3px] border-yellow-400 rounded-3xl px-12 py-8 text-center max-w-3xl mx-6 shadow-[0_0_60px_rgba(250,204,21,0.35)] animate-pop-score">
            <div className="inline-flex items-center gap-2 font-osd text-lg font-bold tracking-[0.3em] text-lime-300 uppercase osd-shadow mb-2">
              <Sparkles className="w-5 h-5 text-yellow-300" />
              NOW SINGING
              <Sparkles className="w-5 h-5 text-yellow-300" />
            </div>
            <div className="font-lcd text-4xl font-extrabold text-cyan-300 osd-shadow mb-2">
              {state.currentItem.song.code}
            </div>
            <div className="font-osd text-4xl md:text-6xl font-bold text-yellow-300 osd-shadow-lg leading-tight">
              {state.currentItem.song.title}
            </div>
            <div className="font-osd text-2xl md:text-3xl text-white mt-2 osd-shadow">
              {state.currentItem.song.artist}
            </div>
            {state.currentItem.singerName && (
              <div className="mt-5 inline-block px-5 py-1.5 rounded-full bg-yellow-400/20 border border-yellow-300 text-yellow-200 font-osd text-xl font-bold tracking-wider">
                🎤 RESERVED BY: {state.currentItem.singerName.toUpperCase()}
              </div>
            )}
            <div className="mt-6 flex items-center justify-center gap-3">
              <span className="w-4 h-4 rounded-full bg-lime-400 animate-bounce [animation-delay:0ms]" />
              <span className="w-4 h-4 rounded-full bg-yellow-400 animate-bounce [animation-delay:150ms]" />
              <span className="w-4 h-4 rounded-full bg-orange-400 animate-bounce [animation-delay:300ms]" />
              <span className="w-4 h-4 rounded-full bg-rose-400 animate-bounce [animation-delay:450ms]" />
            </div>
          </div>
        </div>
      )}

      {/* PAUSED OVERLAY */}
      {state.phase === 'paused' && (
        <div className="fixed inset-0 flex items-center justify-center bg-black/45 z-35">
          <div className="bg-black/85 border-2 border-yellow-400 rounded-2xl px-10 py-6 flex items-center gap-4 shadow-2xl">
            <Pause className="w-12 h-12 text-yellow-300 animate-pulse" />
            <div>
              <div className="font-osd text-4xl font-bold text-yellow-300 osd-shadow tracking-widest">
                PAUSED
              </div>
              <div className="font-osd text-sm text-slate-300 tracking-wider">
                PRESS SPACE OR PLAY ON HOST DASHBOARD TO RESUME
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MIC SCORING LIVE INDICATOR */}
      {state.micScoringEnabled && isPlayingOrPaused && (
        <div className="fixed bottom-4 left-6 flex items-center gap-2 bg-black/65 border border-rose-400/60 px-3 py-1 rounded-full text-xs font-osd font-bold text-rose-300 tracking-widest">
          <Radio className="w-3.5 h-3.5 animate-pulse" />
          PC MIC SCORING ACTIVE
        </div>
      )}

      {/* CLASSIC OSD TOAST NOTIFICATIONS (Bottom-Right or Mid-Top) */}
      {toasts.length > 0 && (
        <div className="fixed bottom-8 right-6 flex flex-col gap-2.5 z-50 max-w-md">
          {toasts.map((t) => {
            const borderColor =
              t.type === 'reserved'
                ? 'border-lime-400 bg-emerald-950/92 text-lime-200'
                : t.type === 'invalid' || t.type === 'duplicate'
                  ? 'border-rose-400 bg-rose-950/92 text-rose-200'
                  : t.type === 'heal'
                    ? 'border-amber-400 bg-amber-950/92 text-amber-200'
                    : 'border-cyan-400 bg-blue-950/92 text-cyan-200';
            return (
              <div
                key={t.id}
                className={`border-2 rounded-xl px-5 py-3 shadow-2xl backdrop-blur-sm ${borderColor}`}
              >
                <div className="flex items-center gap-2 font-osd text-lg font-bold tracking-wider osd-shadow">
                  {t.code && (
                    <span className="font-lcd bg-black/60 px-2 py-0.5 rounded text-yellow-300 text-base">
                      {t.code}
                    </span>
                  )}
                  <span>{t.title}</span>
                </div>
                {t.subtitle && (
                  <div className="text-sm text-white/95 font-medium mt-0.5 truncate">
                    {t.subtitle}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
