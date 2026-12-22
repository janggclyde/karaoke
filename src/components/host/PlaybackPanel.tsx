import {
  ExternalLink,
  Image as ImageIcon,
  Mic,
  Music,
  Pause,
  Play,
  QrCode,
  RotateCcw,
  SkipForward,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  Wifi,
} from 'lucide-react';
import type { KaraokeState, Song } from '../../../shared/types';
import type { KaraokeTransport } from '../../lib/socket';
import { QrCodeImg } from '../QrCodeImg';

interface PlaybackPanelProps {
  state: KaraokeState;
  socket: KaraokeTransport;
  roomCode?: string;
  onEditLyrics?: (song: Song) => void;
}

export function PlaybackPanel({ state, socket, roomCode, onEditLyrics }: PlaybackPanelProps) {

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      {/* Now Playing + Playback Deck */}
      <div className="lg:col-span-8 bg-slate-900/90 border border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-osd font-bold tracking-widest uppercase">
              <span
                className={`px-2 py-0.5 rounded-full ${
                  state.phase === 'playing'
                    ? 'bg-lime-500/20 text-lime-300 border border-lime-400/50'
                    : state.phase === 'paused'
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-400/50'
                      : state.phase === 'scoring'
                        ? 'bg-yellow-500/20 text-yellow-200 border border-yellow-400/50'
                        : 'bg-slate-800 text-slate-300 border border-slate-700'
                }`}
              >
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
              <div className="mt-2">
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
            className="px-3.5 py-2 rounded-xl bg-yellow-400 hover:bg-yellow-300 text-black font-osd font-bold text-xs tracking-wider flex items-center gap-1.5 shrink-0"
          >
            OPEN /TV SCREEN <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

        {/* Transport Controls */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <button
            onClick={() => socket.emit('host:toggle-pause')}
            disabled={!state.currentItem || state.phase === 'scoring'}
            className="py-3 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-yellow-300 font-osd font-bold text-sm flex items-center justify-center gap-2"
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
            className="py-3 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-cyan-300 font-osd font-bold text-sm flex items-center justify-center gap-2"
          >
            <RotateCcw className="w-4 h-4" /> REPLAY
          </button>

          <button
            onClick={() => socket.emit('host:skip', { showScore: false })}
            disabled={!state.currentItem && state.queue.length === 0}
            className="py-3 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-orange-300 font-osd font-bold text-sm flex items-center justify-center gap-2"
          >
            <SkipForward className="w-4 h-4" /> SKIP NEXT
          </button>

          <button
            onClick={() => socket.emit('host:skip', { showScore: true })}
            disabled={!state.currentItem || state.phase === 'scoring'}
            className="py-3 rounded-xl bg-emerald-700/80 hover:bg-emerald-600 disabled:opacity-40 border border-emerald-400/50 text-white font-osd font-bold text-sm flex items-center justify-center gap-2"
          >
            <Trophy className="w-4 h-4" /> FINISH &amp; SCORE
          </button>
        </div>

        {/* Volume & Classic TV Settings */}
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <div className="flex items-center gap-2.5 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 flex-1 min-w-[210px]">
            <button
              onClick={() => socket.emit('host:toggle-mute')}
              className="text-slate-300 hover:text-white"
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
              className="flex-1 accent-yellow-400"
            />
            <span className="font-lcd text-xs text-yellow-300 w-9 text-right">
              {state.muted ? 0 : state.volume}%
            </span>
          </div>

          <button
            onClick={() => socket.emit('host:toggle-qr')}
            className={`px-3 py-2 rounded-xl border text-xs font-osd font-bold tracking-wider flex items-center gap-1.5 ${
              state.qrVisibleDuringPlay
                ? 'bg-cyan-950/70 border-cyan-400/60 text-cyan-200'
                : 'bg-slate-950 border-slate-800 text-slate-400'
            }`}
          >
            <QrCode className="w-4 h-4" />
            CORNER QR: {state.qrVisibleDuringPlay ? 'ON' : 'OFF'}
          </button>

          <button
            onClick={() => socket.emit('host:toggle-idle-bgm')}
            className={`px-3 py-2 rounded-xl border text-xs font-osd font-bold tracking-wider flex items-center gap-1.5 ${
              state.idleBgmEnabled
                ? 'bg-emerald-950/70 border-emerald-400/60 text-emerald-200'
                : 'bg-slate-950 border-slate-800 text-slate-400'
            }`}
          >
            <Music className="w-4 h-4" />
            IDLE BGM: {state.idleBgmEnabled ? 'ON' : 'OFF'}
          </button>

          <button
            onClick={() => socket.emit('host:toggle-mic-scoring')}
            className={`px-3 py-2 rounded-xl border text-xs font-osd font-bold tracking-wider flex items-center gap-1.5 ${
              state.micScoringEnabled
                ? 'bg-rose-950/70 border-rose-400/60 text-rose-200'
                : 'bg-slate-950 border-slate-800 text-slate-400'
            }`}
          >
            <Mic className="w-4 h-4" />
            PC MIC SCORE: {state.micScoringEnabled ? 'ON' : 'OFF'}
          </button>
        </div>

        {/* Classic Platinum Scenic Lyrics & Live Sync Controls */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800/80">
          <button
            onClick={() => socket.emit('host:cycle-display-mode')}
            className={`px-3 py-1.5 rounded-xl border text-xs font-osd font-bold tracking-wider flex items-center gap-1.5 ${
              state.displayMode !== 'video'
                ? 'bg-indigo-950/80 border-indigo-400/70 text-indigo-200'
                : 'bg-slate-950 border-slate-700 text-slate-300'
            }`}
          >
            <ImageIcon className="w-4 h-4" />
            {state.displayMode === 'video'
              ? 'VIDEO MODE (ORIGINAL YT)'
              : 'SCENIC + CUSTOM LYRICS [V]'}
          </button>

          {state.currentItem && (
            <>
              <div className="flex items-center gap-1 bg-slate-950 border border-slate-800 rounded-xl px-2 py-1 text-xs">
                <span className="text-slate-400 font-osd px-1">SYNC:</span>
                <button
                  onClick={() => socket.emit('host:nudge-lyrics-offset', { deltaMs: -500 })}
                  className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-yellow-300 font-lcd"
                >
                  -0.5s
                </button>
                <span className="font-lcd font-bold text-lime-300 px-1.5">
                  {((state.activeLyrics?.offsetMs ?? 0) >= 0 ? '+' : '') +
                    ((state.activeLyrics?.offsetMs ?? 0) / 1000).toFixed(1)}
                  s
                </span>
                <button
                  onClick={() => socket.emit('host:nudge-lyrics-offset', { deltaMs: 500 })}
                  className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-yellow-300 font-lcd"
                >
                  +0.5s
                </button>
              </div>

              {onEditLyrics && (
                <button
                  onClick={() => onEditLyrics(state.currentItem!.song)}
                  className="px-3 py-1.5 rounded-xl bg-yellow-400/15 hover:bg-yellow-400/25 border border-yellow-400/60 text-yellow-200 text-xs font-osd font-bold flex items-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  EDIT CURRENT LYRICS
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* QR Code & LAN Wi-Fi Adapter Selector */}
      <div className="lg:col-span-4 bg-slate-900/90 border border-slate-800 rounded-2xl p-4 flex items-center gap-4">
        <div className="bg-white rounded-xl p-2 shrink-0">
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
