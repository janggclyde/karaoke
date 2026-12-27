import {
  Bluetooth,
  ExternalLink,
  Hand,
  Lock,
  Mic,
  MicOff,
  Music,
  Pause,
  Play,
  QrCode,
  Radio,
  RefreshCw,
  RotateCcw,
  SkipForward,
  Smartphone,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  Wifi,
} from 'lucide-react';
import type { KaraokeState, MicMode } from '../../../shared/types';
import type { KaraokeTransport } from '../../lib/socket';
import { QrCodeImg } from '../QrCodeImg';

const MIC_MODE_OPTIONS: Array<{
  mode: MicMode;
  label: string;
  desc: string;
}> = [
  { mode: 'off', label: 'OFF (CLASSIC)', desc: 'Classic Platinum family score curve' },
  {
    mode: 'bt_speaker_mic',
    label: 'BT SPEAKER + MIC',
    desc: 'Syncs mic from a Bluetooth karaoke speaker+mic connected to PC (echo-tolerant, zero music ducking)',
  },
  { mode: 'tv_mic', label: 'TV / PC MIC', desc: 'Score using wired/USB microphone plugged into TV/PC' },
  {
    mode: 'phone_score',
    label: 'PHONE MIC (SCORE)',
    desc: 'Auto-activates singer phone mic for vocal scoring when their song plays',
  },
  {
    mode: 'phone_amp',
    label: 'PHONE LIVE + SCORE',
    desc: 'Auto-activates singer phone for TV speaker voice audio + echo + vocal scoring',
  },
];

interface PlaybackPanelProps {
  state: KaraokeState;
  socket: KaraokeTransport;
  roomCode?: string;
}

export function PlaybackPanel({ state, socket, roomCode }: PlaybackPanelProps) {
  const isPhoneMode = state.micMode === 'phone_score' || state.micMode === 'phone_amp';
  const isPcOrBtMode = state.micMode === 'tv_mic' || state.micMode === 'bt_speaker_mic';
  const tvDevices = state.tvMicDevices ?? [];
  const hasDetectedBtInput = tvDevices.some((d) => d.isBluetooth);
  const currentOwnerSid = state.currentItem?.reservedBySessionId ?? null;
  const ownerPhoneArmed = Boolean(
    currentOwnerSid && state.armedMicSessions?.includes(currentOwnerSid)
  );
  const isPhoneMuted = Boolean(state.phoneMicMuted || state.micLive?.muted);
  const rtcLink =
    state.webrtcLink && state.webrtcLink.queueId === state.currentItem?.queueId
      ? state.webrtcLink
      : null;
  const localHttpsMicUrl =
    !roomCode && state.httpsPort && state.selectedHostIp
      ? `https://${state.selectedHostIp}:${state.httpsPort}/remote`
      : null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 animate-fade-up">
      {/* Now Playing + Playback Deck */}
      <div className="lg:col-span-8 glass-panel border border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-osd font-bold tracking-widest uppercase">
              <span
                className={`px-2.5 py-0.5 rounded-full inline-flex items-center gap-1.5 transition-colors ${
                  state.phase === 'playing'
                    ? 'bg-lime-500/20 text-lime-300 border border-lime-400/50'
                    : state.phase === 'paused'
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-400/50'
                      : state.phase === 'scoring'
                        ? 'bg-yellow-500/20 text-yellow-200 border border-yellow-400/50'
                        : 'bg-slate-800 text-slate-300 border border-slate-700'
                }`}
              >
                {state.phase === 'playing' && (
                  <span className="flex items-end gap-0.5 h-2.5">
                    <span className="w-0.5 bg-lime-300 rounded-full eq-bar-1" />
                    <span className="w-0.5 bg-lime-300 rounded-full eq-bar-2" />
                    <span className="w-0.5 bg-lime-300 rounded-full eq-bar-3" />
                  </span>
                )}
                {state.phase.toUpperCase()}
              </span>
              {state.currentItem && (
                <span className="px-2 py-0.5 rounded bg-blue-950 border border-cyan-500/40 font-lcd text-yellow-300">
                  #{state.currentItem.song.code}
                </span>
              )}
              {state.currentItem && (
                <span className="text-slate-400">
                  {state.currentItem.song.sourceType === 'local' ? 'LOCAL MP4' : 'YOUTUBE'}
                </span>
              )}
            </div>

            {state.currentItem ? (
              <div key={state.currentItem.queueId} className="mt-2 animate-fade-in">
                <h2 className="text-2xl font-bold text-white truncate">
                  {state.currentItem.song.title}
                </h2>
                <p className="text-sm text-slate-300">
                  {state.currentItem.song.artist}
                  {state.currentItem.singerName ? (
                    <span className="text-yellow-300 font-semibold ml-2">
                      • 🎤 {state.currentItem.singerName}
                    </span>
                  ) : null}
                </p>
              </div>
            ) : (
              <div className="mt-2">
                <h2 className="text-xl font-bold text-slate-300">Standby / Idle Screen</h2>
                <p className="text-sm text-slate-500">
                  Waiting for family members to reserve a song via QR keypad or Host Quick Reserve.
                </p>
              </div>
            )}
          </div>

          <a
            href={roomCode ? `/tv?room=${encodeURIComponent(roomCode)}` : '/tv'}
            target="_blank"
            rel="noreferrer"
            className="px-3.5 py-2 rounded-xl bg-yellow-400 hover:bg-yellow-300 hover:-translate-y-0.5 active:scale-95 transition-all duration-200 text-black font-osd font-bold text-xs tracking-wider flex items-center gap-1.5 shrink-0 shadow-[0_0_18px_rgba(250,204,21,0.3)]"
          >
            OPEN /TV SCREEN <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

        {/* Transport Controls */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <button
            onClick={() => socket.emit('host:toggle-pause')}
            disabled={!state.currentItem || state.phase === 'scoring'}
            className="py-3 rounded-xl bg-slate-800/90 hover:bg-slate-700 hover:border-yellow-400/50 hover:-translate-y-0.5 active:scale-95 transition-all duration-200 disabled:opacity-40 disabled:pointer-events-none border border-slate-700 text-yellow-300 font-osd font-bold text-sm flex items-center justify-center gap-2"
          >
            {state.phase === 'paused' ? (
              <>
                <Play className="w-4 h-4" /> RESUME
              </>
            ) : (
              <>
                <Pause className="w-4 h-4" /> PAUSE
              </>
            )}
          </button>

          <button
            onClick={() => socket.emit('host:replay')}
            disabled={!state.currentItem || state.phase === 'scoring'}
            className="py-3 rounded-xl bg-slate-800/90 hover:bg-slate-700 hover:border-cyan-400/50 hover:-translate-y-0.5 active:scale-95 transition-all duration-200 disabled:opacity-40 disabled:pointer-events-none border border-slate-700 text-cyan-300 font-osd font-bold text-sm flex items-center justify-center gap-2"
          >
            <RotateCcw className="w-4 h-4" /> REPLAY
          </button>

          <button
            onClick={() => socket.emit('host:skip', { showScore: false })}
            disabled={!state.currentItem && state.queue.length === 0}
            className="py-3 rounded-xl bg-slate-800/90 hover:bg-slate-700 hover:border-orange-400/50 hover:-translate-y-0.5 active:scale-95 transition-all duration-200 disabled:opacity-40 disabled:pointer-events-none border border-slate-700 text-orange-300 font-osd font-bold text-sm flex items-center justify-center gap-2"
          >
            <SkipForward className="w-4 h-4" /> SKIP NEXT
          </button>

          <button
            onClick={() => socket.emit('host:skip', { showScore: true })}
            disabled={!state.currentItem || state.phase === 'scoring'}
            className="py-3 rounded-xl bg-emerald-700/85 hover:bg-emerald-600 hover:-translate-y-0.5 active:scale-95 transition-all duration-200 disabled:opacity-40 disabled:pointer-events-none border border-emerald-400/60 text-white font-osd font-bold text-sm flex items-center justify-center gap-2 shadow-[0_0_16px_rgba(16,185,129,0.25)]"
          >
            <Trophy className="w-4 h-4" /> FINISH &amp; SCORE
          </button>
        </div>

        {/* Volume & Classic TV Settings */}
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <div className="flex items-center gap-2.5 bg-slate-950/90 border border-slate-800 rounded-xl px-3 py-2 flex-1 min-w-[210px]">
            <button
              onClick={() => socket.emit('host:toggle-mute')}
              className="text-slate-300 hover:text-white active:scale-90 transition-transform"
              title="Mute / Unmute"
            >
              {state.muted || state.volume === 0 ? (
                <VolumeX className="w-5 h-5 text-rose-400" />
              ) : (
                <Volume2 className="w-5 h-5 text-lime-400" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={100}
              value={state.muted ? 0 : state.volume}
              onChange={(e) => socket.emit('host:set-volume', { volume: Number(e.target.value) })}
              className="flex-1 accent-yellow-400 cursor-pointer"
            />
            <span className="font-lcd text-xs text-yellow-300 w-9 text-right">
              {state.muted ? 0 : state.volume}%
            </span>
          </div>

          <button
            onClick={() => socket.emit('host:toggle-qr')}
            className={`px-3 py-2 rounded-xl border text-xs font-osd font-bold tracking-wider flex items-center gap-1.5 active:scale-95 transition-all duration-200 ${
              state.qrVisibleDuringPlay
                ? 'bg-cyan-950/75 border-cyan-400/65 text-cyan-200 shadow-[0_0_12px_rgba(34,211,238,0.18)]'
                : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-600'
            }`}
          >
            <QrCode className="w-4 h-4" />
            CORNER QR: {state.qrVisibleDuringPlay ? 'ON' : 'OFF'}
          </button>

          <button
            onClick={() => socket.emit('host:toggle-idle-bgm')}
            className={`px-3 py-2 rounded-xl border text-xs font-osd font-bold tracking-wider flex items-center gap-1.5 active:scale-95 transition-all duration-200 ${
              state.idleBgmEnabled
                ? 'bg-emerald-950/75 border-emerald-400/65 text-emerald-200 shadow-[0_0_12px_rgba(52,211,153,0.18)]'
                : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-600'
            }`}
          >
            <Music className="w-4 h-4" />
            IDLE BGM: {state.idleBgmEnabled ? 'ON' : 'OFF'}
          </button>
        </div>

        {/* Host Settings: Toggleable Microphone & Singer Phone Auto-Mic Modes */}
        <div className="rounded-xl bg-slate-950/85 border border-slate-800 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-osd font-bold tracking-wider text-yellow-300 uppercase flex items-center gap-1.5">
              <Mic className="w-4 h-4 text-lime-300" />
              MICROPHONE &amp; SINGER AUTO-MIC MODE
            </div>
            <span className="text-[11px] text-slate-400">
              {MIC_MODE_OPTIONS.find((o) => o.mode === (state.micMode ?? 'phone_score'))?.desc}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {MIC_MODE_OPTIONS.map((opt) => {
              const active = (state.micMode ?? 'phone_score') === opt.mode;
              return (
                <button
                  key={opt.mode}
                  type="button"
                  onClick={() => socket.emit('host:set-mic-mode', { mode: opt.mode })}
                  className={`px-2.5 py-2 rounded-xl border text-xs font-osd font-bold tracking-wider flex items-center justify-center gap-1.5 active:scale-95 transition-all ${
                    active
                      ? opt.mode === 'off'
                        ? 'bg-slate-800 border-slate-500 text-white'
                        : opt.mode === 'bt_speaker_mic'
                          ? 'bg-blue-500/25 border-blue-400 text-blue-100 shadow-[0_0_14px_rgba(96,165,250,0.3)]'
                          : opt.mode === 'phone_amp'
                            ? 'bg-emerald-500/25 border-lime-400 text-lime-200 shadow-[0_0_14px_rgba(163,230,53,0.25)]'
                            : 'bg-cyan-500/20 border-cyan-400 text-cyan-200 shadow-[0_0_14px_rgba(34,211,238,0.2)]'
                      : 'bg-slate-900/90 border-slate-800 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                  }`}
                >
                  {opt.mode === 'off' ? (
                    <MicOff className="w-3.5 h-3.5 shrink-0" />
                  ) : opt.mode === 'bt_speaker_mic' ? (
                    <Bluetooth className="w-3.5 h-3.5 shrink-0 text-blue-300" />
                  ) : opt.mode === 'tv_mic' ? (
                    <Mic className="w-3.5 h-3.5 shrink-0" />
                  ) : opt.mode === 'phone_score' ? (
                    <Smartphone className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Radio className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span className="truncate">{opt.label}</span>
                </button>
              );
            })}
          </div>

          {/* Bluetooth Speaker + Mic / PC Hardware Mic Sync Controls */}
          {isPcOrBtMode && (
            <div className="pt-2 border-t border-slate-800/90 space-y-2.5 animate-fade-in">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
                <div className="md:col-span-6 space-y-1">
                  <label className="text-[11px] font-osd font-bold tracking-wider text-blue-200 uppercase flex items-center gap-1.5">
                    <Bluetooth className="w-3.5 h-3.5 text-blue-400" />
                    {state.micMode === 'bt_speaker_mic'
                      ? 'SYNCED BLUETOOTH SPEAKER / PC MIC INPUT'
                      : 'PC / TV HARDWARE MICROPHONE INPUT'}
                  </label>
                  <select
                    value={state.selectedTvMicId ?? ''}
                    onChange={(e) =>
                      socket.emit('host:select-tv-mic', { deviceId: e.target.value })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white outline-none focus:border-blue-400"
                  >
                    <option value="">
                      {state.micMode === 'bt_speaker_mic'
                        ? hasDetectedBtInput
                          ? '🔵 Auto-Sync Bluetooth Speaker Mic (Recommended)'
                          : '🔵 Auto-Sync Active Bluetooth / Default PC Mic'
                        : 'System Default Microphone'}
                    </option>
                    {tvDevices.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.isBluetooth ? `🔵 [BT] ${d.label}` : d.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-3 space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-osd font-bold text-lime-300">
                    <span>MIC GAIN BOOST</span>
                    <span className="font-lcd text-yellow-300">{state.tvMicGain ?? 150}%</span>
                  </div>
                  <input
                    type="range"
                    min={50}
                    max={300}
                    step={5}
                    value={state.tvMicGain ?? 150}
                    onChange={(e) =>
                      socket.emit('host:set-tv-mic-gain', { gain: Number(e.target.value) })
                    }
                    className="w-full accent-lime-400 cursor-pointer"
                  />
                </div>

                {state.micMode === 'bt_speaker_mic' ? (
                  <div className="md:col-span-3 space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-osd font-bold text-cyan-300">
                      <span>BT SYNC OFFSET</span>
                      <span className="font-lcd text-yellow-300">{state.btLatencyMs ?? 140}ms</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={400}
                      step={10}
                      value={state.btLatencyMs ?? 140}
                      onChange={(e) =>
                        socket.emit('host:set-bt-latency', {
                          latencyMs: Number(e.target.value),
                        })
                      }
                      className="w-full accent-cyan-400 cursor-pointer"
                    />
                  </div>
                ) : (
                  <div className="md:col-span-3 flex items-end justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => socket.emit('host:resync-mic')}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:border-cyan-400/60 text-cyan-200 font-osd font-bold text-[11px] tracking-wider flex items-center gap-1.5 active:scale-95 transition-all"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      REFRESH MIC
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => socket.emit('host:resync-mic')}
                    className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 hover:border-blue-400/70 text-blue-200 font-osd font-bold tracking-wider flex items-center gap-1.5 active:scale-95 transition-all"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    SYNC BT DEVICES
                  </button>

                  {state.phase === 'idle' && (
                    <button
                      type="button"
                      onClick={() => socket.emit('host:toggle-tv-mic-test')}
                      className={`px-2.5 py-1 rounded-lg border font-osd font-bold tracking-wider flex items-center gap-1.5 active:scale-95 transition-all ${
                        state.tvMicTesting
                          ? 'bg-lime-400 border-lime-300 text-slate-950 shadow-[0_0_12px_rgba(163,230,53,0.4)]'
                          : 'bg-slate-900 border-slate-700 hover:border-lime-400/60 text-lime-200'
                      }`}
                    >
                      <Mic className="w-3.5 h-3.5" />
                      {state.tvMicTesting ? 'STOP MIC TEST' : 'TEST SPEAKER MIC'}
                    </button>
                  )}
                </div>

                <span className="text-slate-400">
                  {state.micMode === 'bt_speaker_mic'
                    ? 'Echo-compensated vocal DSP active • Zero music ducking'
                    : 'Direct PC mic vocal DSP active • Zero music ducking'}
                </span>
              </div>
            </div>
          )}

          {/* Mode B Controls: Wireless TV Speaker Mic Volume & Classic Videoke Vocal Echo */}
          {state.micMode === 'phone_amp' && (
            <div className="flex flex-wrap items-center gap-3 pt-1 border-t border-slate-800/90 animate-fade-in">
              <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                <span className="text-xs font-osd font-bold text-lime-300 tracking-wider whitespace-nowrap">
                  VOICE VOL
                </span>
                <input
                  type="range"
                  min={0}
                  max={150}
                  value={state.micVolume ?? 100}
                  onChange={(e) =>
                    socket.emit('host:set-mic-volume', { volume: Number(e.target.value) })
                  }
                  className="flex-1 accent-lime-400 cursor-pointer"
                />
                <span className="font-lcd text-xs text-yellow-300 w-10 text-right">
                  {state.micVolume ?? 100}%
                </span>
              </div>

              <button
                type="button"
                onClick={() => socket.emit('host:toggle-mic-echo')}
                className={`px-3 py-1.5 rounded-lg border text-xs font-osd font-bold tracking-wider flex items-center gap-1.5 active:scale-95 transition-all ${
                  state.micEcho
                    ? 'bg-amber-500/20 border-amber-400/70 text-amber-200'
                    : 'bg-slate-900 border-slate-700 text-slate-400'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                VOCAL ECHO: {state.micEcho ? 'ON' : 'OFF'}
              </button>
            </div>
          )}

          {/* Live Synchronized Microphone Telemetry & Host Phone Mic Sync Controls */}
          {state.micMode !== 'off' && (state.currentItem || (isPcOrBtMode && state.tvMicTesting)) && (
            <div className="pt-2 border-t border-slate-800/90 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                {state.micLive?.micConnected ? (
                  <>
                    <div className="flex flex-wrap items-center gap-2.5 min-w-[200px]">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border font-osd font-bold tracking-wider ${
                          isPhoneMuted
                            ? 'bg-rose-950/80 border-rose-400/70 text-rose-200'
                            : state.micMode === 'phone_amp' && rtcLink?.status === 'live'
                              ? 'bg-emerald-500/20 border-lime-400 text-lime-200'
                              : 'bg-cyan-500/15 border-cyan-400/60 text-cyan-200'
                        }`}
                      >
                        {isPhoneMuted ? (
                          <>
                            <MicOff className="w-3.5 h-3.5 text-rose-300" />
                            SINGER MIC MUTED
                          </>
                        ) : state.micLive.source === 'phone' ? (
                          state.micMode === 'phone_amp' ? (
                            rtcLink?.status === 'live' ? (
                              <>
                                <Radio className="w-3.5 h-3.5 text-lime-300 animate-pulse" />
                                PHONE LIVE + SPEAKER
                                {rtcLink.rttMs !== null ? ` (${rtcLink.rttMs}ms)` : ''}
                              </>
                            ) : (
                              <>
                                <RefreshCw className="w-3.5 h-3.5 text-amber-300 animate-spin" />
                                {rtcLink?.status === 'reconnecting'
                                  ? 'RE-SYNCING TV SPEAKER...'
                                  : 'LINKING TV SPEAKER...'}
                              </>
                            )
                          ) : (
                            <>
                              <Smartphone className="w-3.5 h-3.5 text-lime-300" />
                              SINGER PHONE LIVE
                            </>
                          )
                        ) : state.micMode === 'bt_speaker_mic' ? (
                          <>
                            <Bluetooth className="w-3.5 h-3.5 text-blue-300" /> BT SPEAKER MIC LIVE
                          </>
                        ) : (
                          <>
                            <Mic className="w-3.5 h-3.5 text-lime-300" /> TV MIC LIVE
                          </>
                        )}
                      </span>

                      <div className="w-24 h-2 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          style={{
                            width: `${isPhoneMuted ? 0 : Math.max(4, state.micLive.level)}%`,
                          }}
                          className="h-full rounded-full bg-gradient-to-r from-lime-400 to-emerald-300 transition-all duration-100"
                        />
                      </div>

                      {!isPhoneMuted && state.micLive.note && (
                        <span className="px-1.5 py-0.5 rounded bg-blue-950 border border-yellow-400/50 font-lcd font-bold text-yellow-300">
                          ♪ {state.micLive.note}
                          {state.micLive.inTune ? ' ★' : ''}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-3 font-osd text-slate-300">
                      <span>
                        PITCH{' '}
                        <strong className="font-lcd text-lime-300">
                          {state.micLive.pitchAccuracy}%
                        </strong>
                      </span>
                      <span>
                        SUSTAIN{' '}
                        <strong className="font-lcd text-yellow-300">
                          {state.micLive.sustainAndFlow}%
                        </strong>
                      </span>
                      <span>
                        PROJ{' '}
                        <strong className="font-lcd text-cyan-300">
                          {state.micLive.voiceProjection}%
                        </strong>
                      </span>
                      {state.micLive.detectedKey && (
                        <span className="text-slate-400">({state.micLive.detectedKey})</span>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="text-slate-300 font-osd tracking-wide flex items-center gap-2">
                    {isPhoneMode ? (
                      !currentOwnerSid || state.micClaimOpen ? (
                        <span className="text-cyan-300">
                          🎤 Open Mic — Any singer can tap &quot;Use My Phone Mic&quot; on /remote to
                          connect!
                        </span>
                      ) : ownerPhoneArmed ? (
                        <span className="text-lime-300">
                          📱 Singer phone mic is ARMED — syncing audio stream...
                        </span>
                      ) : (
                        <span className="text-slate-400">
                          Waiting for singer phone mic permission — falls back to Classic Score if
                          unavailable.
                        </span>
                      )
                    ) : (
                      <span className="text-slate-400">
                        Waiting for TV browser microphone permission — falls back to Classic Score if
                        no mic is connected.
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Host Bi-Directional Phone Mic Sync Action Bar */}
              {isPhoneMode && (
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => socket.emit('host:toggle-phone-mute')}
                    disabled={!state.micLive?.micConnected && !state.phoneMicMuted}
                    className={`px-2.5 py-1 rounded-lg border font-osd font-bold text-[11px] tracking-wider flex items-center gap-1.5 active:scale-95 transition-all disabled:opacity-40 disabled:pointer-events-none ${
                      isPhoneMuted
                        ? 'bg-lime-400 border-lime-300 text-slate-950'
                        : 'bg-slate-900 border-slate-700 hover:border-rose-400/60 text-slate-200'
                    }`}
                  >
                    {isPhoneMuted ? (
                      <>
                        <Mic className="w-3.5 h-3.5" /> UNMUTE SINGER
                      </>
                    ) : (
                      <>
                        <MicOff className="w-3.5 h-3.5 text-rose-300" /> MUTE SINGER
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => socket.emit('host:resync-mic')}
                    title="Force immediate WebRTC & vocal telemetry re-handshake with singer phone"
                    className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 hover:border-cyan-400/60 text-cyan-200 font-osd font-bold text-[11px] tracking-wider flex items-center gap-1.5 active:scale-95 transition-all"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    RE-SYNC MIC
                  </button>

                  <button
                    type="button"
                    onClick={() => socket.emit('host:open-mic-claim')}
                    title="Release current phone lock so another phone can tap Use My Phone Mic"
                    className={`px-2.5 py-1 rounded-lg border font-osd font-bold text-[11px] tracking-wider flex items-center gap-1.5 active:scale-95 transition-all ${
                      !currentOwnerSid || state.micClaimOpen
                        ? 'bg-cyan-950/70 border-cyan-400/60 text-cyan-200'
                        : 'bg-slate-900 border-slate-700 hover:border-amber-400/60 text-amber-200'
                    }`}
                  >
                    <Hand className="w-3.5 h-3.5" />
                    {!currentOwnerSid || state.micClaimOpen ? 'MIC CLAIM OPEN' : 'HANDOVER MIC'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* QR Code & LAN Wi-Fi Adapter Selector */}
      <div className="lg:col-span-4 glass-panel border border-cyan-500/25 rounded-2xl p-4 flex items-center gap-4">
        <div className="bg-white rounded-xl p-2 shrink-0 animate-qr-halo">
          <QrCodeImg value={state.remoteUrl} alt="Mobile Remote QR" className="w-28 h-28 block" />
        </div>
        <div className="flex-1 min-w-0 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-osd font-bold text-cyan-300 tracking-wider uppercase">
            <Wifi className="w-4 h-4" />
            {roomCode ? `CLOUD ROOM: ${roomCode}` : 'PHONE QR ADDRESS'}
          </div>
          <a
            href={state.remoteUrl}
            target="_blank"
            rel="noreferrer"
            className="block font-lcd text-xs text-yellow-300 hover:underline break-all"
          >
            {state.remoteUrl}
          </a>
          {isPhoneMode && localHttpsMicUrl && (
            <div className="text-[11px] text-emerald-200/90 bg-emerald-950/50 border border-emerald-500/30 rounded-lg px-2 py-1">
              <span className="inline-flex items-center gap-1 font-osd font-bold text-lime-300">
                <Lock className="w-3 h-3" /> HTTPS PHONE MIC:
              </span>{' '}
              <a
                href={localHttpsMicUrl}
                target="_blank"
                rel="noreferrer"
                className="font-lcd text-yellow-200 hover:underline break-all"
              >
                {localHttpsMicUrl}
              </a>
            </div>
          )}
          {state.availableIps.length > 1 && (
            <div>
              <label className="block text-[10px] text-slate-400 uppercase mb-1">
                Switch Network Adapter (if QR doesn&apos;t load on Wi-Fi)
              </label>
              <select
                value={state.selectedHostIp}
                onChange={(e) => socket.emit('host:set-ip', { address: e.target.value })}
                className="w-full px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
              >
                {state.availableIps.map((iface) => (
                  <option key={`${iface.name}-${iface.address}`} value={iface.address}>
                    {iface.address} ({iface.name})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
