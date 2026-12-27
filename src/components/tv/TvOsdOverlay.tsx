import { Bluetooth, Mic, MicOff, Pause, Radio, Smartphone, Sparkles } from 'lucide-react';
import type { KaraokeState, TvToast, VocalTelemetry } from '../../../shared/types';
import { QrCodeImg } from '../QrCodeImg';

interface TvOsdOverlayProps {
  state: KaraokeState;
  toasts: TvToast[];
  liveMic?: VocalTelemetry | null;
  wirelessSpeakerLive?: boolean;
}

export function TvOsdOverlay({
  state,
  toasts,
  liveMic,
  wirelessSpeakerLive,
}: TvOsdOverlayProps) {
  const isPlayingOrPaused =
    state.phase === 'playing' || state.phase === 'paused' || state.phase === 'intro';
  const nextUp = state.queue[0] ?? null;
  const digitInput = state.digitInput;
  const hasDigits = digitInput.digits.length > 0;

  return (
    <div className="fixed inset-0 pointer-events-none z-30 select-none">
      {/* Classic Platinum Top OSD Bar */}
      {(isPlayingOrPaused || state.queue.length > 0) && (
        <div className="flex items-start justify-between px-6 pt-4 gap-4 animate-slide-down">
          {/* Top-Left: RESERVE count & NEXT song in iconic bold green/yellow TV outline */}
          <div className="flex flex-col gap-1.5 max-w-[75%] bg-gradient-to-r from-black/65 via-black/40 to-transparent backdrop-blur-[2px] px-4 py-2 rounded-2xl border border-white/10">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 font-osd font-bold text-xl md:text-2xl tracking-wider osd-shadow">
              <span className="text-lime-400">
                RES:{' '}
                <span
                  key={state.queue.length}
                  className="font-lcd text-yellow-300 animate-digit-pop"
                >
                  {String(state.queue.length).padStart(2, '0')}
                </span>
              </span>

              {nextUp ? (
                <span
                  key={nextUp.queueId}
                  className="text-cyan-300 truncate max-w-[58vw] animate-fade-in"
                >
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
              <div className="font-osd text-sm md:text-base font-bold text-yellow-200/95 osd-shadow tracking-wide truncate flex items-center gap-2">
                {state.phase === 'playing' && (
                  <span className="inline-flex items-end gap-[2px] h-3.5 w-3.5 shrink-0">
                    <span className="w-1 bg-lime-400 rounded-full eq-bar-1" />
                    <span className="w-1 bg-yellow-300 rounded-full eq-bar-2" />
                    <span className="w-1 bg-cyan-300 rounded-full eq-bar-3" />
                  </span>
                )}
                <span className="truncate">
                  NOW PLAYING:{' '}
                  <span className="font-lcd text-lime-300">{state.currentItem.song.code}</span> —{' '}
                  {state.currentItem.song.title} ({state.currentItem.song.artist})
                  {state.currentItem.singerName ? ` • 🎤 ${state.currentItem.singerName}` : ''}
                </span>
              </div>
            )}

            {/* Live Real-Time Vocal Pitch & VU Meter Pill (tucked in top HUD so bottom lyrics stay 100% clear) */}
            {state.micMode !== 'off' && state.micScoringEnabled && isPlayingOrPaused && (
              <div className="flex flex-wrap items-center gap-2.5 pt-0.5 text-xs font-osd font-bold tracking-wider">
                {liveMic?.micConnected ? (
                  <>
                    <span
                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border transition-colors ${
                        liveMic.muted || state.phoneMicMuted
                          ? 'bg-rose-950/85 border-rose-400/75 text-rose-200'
                          : liveMic.inTune
                            ? 'bg-lime-500/25 border-lime-400/80 text-lime-200 shadow-[0_0_12px_rgba(163,230,53,0.35)]'
                            : liveMic.note
                              ? 'bg-cyan-500/20 border-cyan-400/70 text-cyan-200'
                              : 'bg-slate-900/80 border-white/15 text-slate-300'
                      }`}
                    >
                      {liveMic.muted || state.phoneMicMuted ? (
                        <MicOff className="w-3.5 h-3.5 text-rose-300" />
                      ) : liveMic.source === 'phone' ? (
                        wirelessSpeakerLive ? (
                          <Radio className="w-3.5 h-3.5 text-lime-300 animate-pulse" />
                        ) : (
                          <Smartphone className="w-3.5 h-3.5 text-cyan-300" />
                        )
                      ) : state.micMode === 'bt_speaker_mic' ? (
                        <Bluetooth className="w-3.5 h-3.5 text-blue-300" />
                      ) : (
                        <Mic className="w-3.5 h-3.5 text-lime-300" />
                      )}
                      <span>
                        {liveMic.muted || state.phoneMicMuted
                          ? 'PHONE MIC MUTED'
                          : liveMic.source === 'phone'
                            ? wirelessSpeakerLive
                              ? state.webrtcLink?.rttMs
                                ? `PHONE LIVE MIC • ${state.webrtcLink.rttMs}ms`
                                : 'PHONE LIVE MIC'
                              : 'PHONE MIC'
                            : state.micMode === 'bt_speaker_mic'
                              ? 'BT SPEAKER MIC'
                              : 'TV MIC'}
                      </span>
                      {!(liveMic.muted || state.phoneMicMuted) && (
                        <span className="w-16 h-2 rounded-full bg-slate-800/90 overflow-hidden inline-flex">
                          <span
                            style={{ width: `${Math.max(4, liveMic.level)}%` }}
                            className={`h-full rounded-full transition-all duration-75 ${
                              liveMic.inTune
                                ? 'bg-gradient-to-r from-lime-400 to-emerald-300'
                                : 'bg-gradient-to-r from-cyan-400 to-yellow-300'
                            }`}
                          />
                        </span>
                      )}
                    </span>

                    {!(liveMic.muted || state.phoneMicMuted) && liveMic.note ? (
                      <span className="px-2 py-0.5 rounded-full bg-blue-950/85 border border-yellow-400/60 text-yellow-300 font-lcd">
                        ♪ {liveMic.note}
                        {liveMic.inTune ? ' ★' : ''}
                      </span>
                    ) : null}

                    {liveMic.voicedSec >= 1.5 && (
                      <span className="text-cyan-200/90 osd-shadow">
                        PITCH <span className="font-lcd text-lime-300">{liveMic.pitchAccuracy}%</span>
                        {liveMic.detectedKey ? (
                          <span className="text-slate-300 ml-1.5">• {liveMic.detectedKey}</span>
                        ) : null}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-900/80 border border-amber-400/50 text-amber-200/90">
                    <MicOff className="w-3.5 h-3.5 text-amber-300" />
                    {state.micMode === 'phone_score' || state.micMode === 'phone_amp'
                      ? !state.currentItem?.reservedBySessionId || state.micClaimOpen
                        ? 'OPEN PHONE MIC — TAP "USE MY PHONE MIC" ON ANY PHONE'
                        : 'WAITING FOR SINGER PHONE MIC — CLASSIC FALLBACK READY'
                      : state.micMode === 'bt_speaker_mic'
                        ? 'NO BT SPEAKER MIC DETECTED — CHECK PC BLUETOOTH INPUT OR PRESS [H]'
                        : 'NO TV MIC DETECTED — CLASSIC SCORE FALLBACK'}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Top-Right: Compact Corner QR Badge during playback (never blocks bottom lyrics!) */}
          {isPlayingOrPaused && state.qrVisibleDuringPlay && (
            <div className="glass-panel border-2 border-cyan-400/80 rounded-2xl p-1.5 shadow-2xl flex flex-col items-center shrink-0 animate-fade-up">
              <div className="bg-white rounded-xl p-1">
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

      {/* LIVE DIGIT ENTRY POPUP — Classic Platinum [ 1 0 0 0 1 ] Green/Yellow Box with Per-Digit Pop */}
      {hasDigits && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-40 animate-fade-up">
          <div
            className={`glass-panel border-[3px] rounded-2xl px-8 py-4 text-center min-w-[360px] transition-colors duration-200 ${
              digitInput.matchedSong
                ? 'border-lime-400 shadow-[0_0_48px_rgba(74,222,128,0.5)]'
                : digitInput.digits.length >= 5
                  ? 'border-rose-400 shadow-[0_0_40px_rgba(251,113,133,0.4)]'
                  : 'border-cyan-400 shadow-[0_0_40px_rgba(34,211,238,0.35)]'
            }`}
          >
            <div className="font-osd text-xs font-bold tracking-[0.25em] text-cyan-300 uppercase mb-1.5">
              SONG NUMBER INPUT
            </div>

            <div className="flex items-center justify-center gap-2.5 font-lcd text-5xl md:text-6xl font-extrabold text-yellow-300 osd-shadow-lg">
              {Array.from({ length: 5 }).map((_, idx) => {
                const ch = digitInput.digits[idx];
                const isCursor = idx === digitInput.digits.length;
                return (
                  <span
                    key={`${idx}-${ch ?? 'empty'}`}
                    className={`w-11 md:w-13 text-center rounded-lg py-0.5 border ${
                      ch
                        ? 'animate-digit-pop bg-blue-950/80 border-yellow-400/50 text-yellow-300'
                        : isCursor
                          ? 'bg-slate-900/70 border-cyan-400/50 text-cyan-300/70 animate-lcd-cursor'
                          : 'bg-slate-950/50 border-white/10 text-slate-600'
                    }`}
                  >
                    {ch ?? '_'}
                  </span>
                );
              })}
            </div>

            <div className="mt-2.5 min-h-[28px] font-osd text-lg font-bold osd-shadow">
              {digitInput.matchedSong ? (
                <span key={digitInput.matchedSong.code} className="text-lime-300 animate-fade-in block">
                  {digitInput.matchedSong.title}{' '}
                  <span className="text-white/90 font-normal">
                    — {digitInput.matchedSong.artist}
                  </span>
                </span>
              ) : digitInput.digits.length >= 5 ? (
                <span className="text-rose-400 animate-shake inline-block">SONG NOT FOUND</span>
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
        <div className="fixed inset-0 flex items-center justify-center bg-black/60 backdrop-blur-xs z-35 animate-fade-in">
          <div className="relative overflow-hidden bg-gradient-to-b from-blue-950/95 via-indigo-950/95 to-slate-950/95 border-[3px] border-yellow-400 rounded-3xl px-12 py-8 text-center max-w-3xl mx-6 shadow-[0_0_75px_rgba(250,204,21,0.4)] animate-pop-score">
            {/* Ambient Stage Spotlight Cone */}
            <div
              className="absolute inset-0 opacity-30 pointer-events-none"
              style={{
                background:
                  'radial-gradient(circle at 50% 0%, rgba(250,204,21,0.55), transparent 68%)',
              }}
            />
            <div className="relative z-10">
              <div className="inline-flex items-center gap-2 font-osd text-lg font-bold tracking-[0.3em] text-lime-300 uppercase osd-shadow mb-2">
                <Sparkles className="w-5 h-5 text-yellow-300 animate-spin [animation-duration:4s]" />
                NOW SINGING
                <Sparkles className="w-5 h-5 text-yellow-300 animate-spin [animation-duration:4s]" />
              </div>
              <div className="font-lcd text-4xl font-extrabold text-cyan-300 osd-shadow mb-2">
                {state.currentItem.song.code}
              </div>
              <div className="font-osd text-4xl md:text-6xl font-extrabold text-gold-shimmer leading-tight">
                {state.currentItem.song.title}
              </div>
              <div className="font-osd text-2xl md:text-3xl text-white mt-2 osd-shadow">
                {state.currentItem.song.artist}
              </div>
              {state.currentItem.singerName && (
                <div className="mt-5 inline-block px-5 py-1.5 rounded-full bg-yellow-400/20 border border-yellow-300 text-yellow-200 font-osd text-xl font-bold tracking-wider animate-fade-up [animation-delay:140ms]">
                  🎤 RESERVED BY: {state.currentItem.singerName.toUpperCase()}
                </div>
              )}
              <div className="mt-6 flex items-center justify-center gap-3">
                <span className="w-4 h-4 rounded-full bg-lime-400 shadow-[0_0_12px_#a3e635] animate-bounce [animation-delay:0ms]" />
                <span className="w-4 h-4 rounded-full bg-yellow-400 shadow-[0_0_12px_#facc15] animate-bounce [animation-delay:150ms]" />
                <span className="w-4 h-4 rounded-full bg-orange-400 shadow-[0_0_12px_#fb923c] animate-bounce [animation-delay:300ms]" />
                <span className="w-4 h-4 rounded-full bg-rose-400 shadow-[0_0_12px_#fb7185] animate-bounce [animation-delay:450ms]" />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PAUSED OVERLAY */}
      {state.phase === 'paused' && (
        <div className="fixed inset-0 flex items-center justify-center bg-black/50 backdrop-blur-[2px] z-35 animate-fade-in">
          <div className="glass-panel border-2 border-yellow-400 rounded-2xl px-10 py-6 flex items-center gap-4 shadow-2xl animate-pop-score">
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

      {/* CLASSIC OSD TOAST NOTIFICATIONS */}
      {toasts.length > 0 && (
        <div className="fixed bottom-8 right-6 flex flex-col gap-2.5 z-50 max-w-md">
          {toasts.map((t) => {
            const borderColor =
              t.type === 'reserved'
                ? 'border-lime-400 bg-emerald-950/92 text-lime-200 shadow-[0_0_30px_rgba(74,222,128,0.28)]'
                : t.type === 'invalid' || t.type === 'duplicate'
                  ? 'border-rose-400 bg-rose-950/92 text-rose-200 shadow-[0_0_30px_rgba(251,113,133,0.28)]'
                  : t.type === 'heal'
                    ? 'border-amber-400 bg-amber-950/92 text-amber-200 shadow-[0_0_30px_rgba(251,191,36,0.28)]'
                    : 'border-cyan-400 bg-blue-950/92 text-cyan-200 shadow-[0_0_30px_rgba(34,211,238,0.28)]';
            return (
              <div
                key={t.id}
                className={`animate-toast-in border-2 rounded-2xl px-5 py-3 backdrop-blur-md ${borderColor}`}
              >
                <div className="flex items-center gap-2 font-osd text-lg font-bold tracking-wider osd-shadow">
                  {t.code && (
                    <span className="font-lcd bg-black/65 px-2 py-0.5 rounded-md text-yellow-300 text-base">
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
