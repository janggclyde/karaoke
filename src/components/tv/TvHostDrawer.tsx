import { useEffect, useState } from 'react';
import {
  ArrowUpToLine,
  ExternalLink,
  Maximize,
  Mic,
  Music,
  Pause,
  Play,
  QrCode,
  RotateCcw,
  SkipForward,
  Trash2,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { KaraokeState, SoundboardClip } from '../../../shared/types';
import type { KaraokeTransport } from '../../lib/socket';
import { vocalAnalyzer, type AudioInputDevice } from '../../lib/vocalAnalyzer';

interface TvHostDrawerProps {
  open: boolean;
  onClose: () => void;
  state: KaraokeState;
  socket: KaraokeTransport;
  roomCode?: string;
  onFinishWithScore: () => void;
}

export function TvHostDrawer({
  open,
  onClose,
  state,
  socket,
  roomCode,
  onFinishWithScore,
}: TvHostDrawerProps) {
  const [quickCode, setQuickCode] = useState('');
  const [quickSinger, setQuickSinger] = useState('');
  const [micDevices, setMicDevices] = useState<AudioInputDevice[]>([]);
  const [selectedMicId, setSelectedMicId] = useState(() => vocalAnalyzer.getSelectedDeviceId());

  useEffect(() => {
    if (!open) return;
    void vocalAnalyzer.listDevices().then(setMicDevices);
  }, [open, state.micScoringEnabled]);

  if (!open) return null;

  const submitQuickReserve = (priority: boolean) => {
    if (!quickCode.trim()) return;
    socket.emit('queue:reserve', {
      code: quickCode.trim(),
      singerName: quickSinger.trim(),
      priority,
    });
    setQuickCode('');
  };

  const triggerSfx = (clip: SoundboardClip) => {
    socket.emit('host:sfx', { clip });
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex animate-fade-in">
      <div className="w-[380px] max-w-[92vw] h-full glass-panel border-r-2 border-yellow-400/70 shadow-2xl flex flex-col overflow-hidden text-white animate-drawer-in">
        {/* Header */}
        <div className="px-4 py-3 bg-slate-900 border-b border-slate-800 flex items-center justify-between">
          <div>
            <div className="font-osd text-lg font-bold text-yellow-300 tracking-wider">
              HOST QUICK DRAWER
            </div>
            <div className="text-xs text-slate-400">Press [H] anytime to hide</div>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={roomCode ? `/host?room=${encodeURIComponent(roomCode)}` : '/host'}
              target="_blank"
              rel="noreferrer"
              className="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold flex items-center gap-1"
            >
              Full /host <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto karaoke-scroll p-4 space-y-5">
          {/* Playback Controls */}
          <div className="space-y-3">
            <div className="text-xs font-osd tracking-widest text-slate-400 uppercase">
              Playback Controls
            </div>
            <div className="grid grid-cols-4 gap-2">
              <button
                onClick={() => socket.emit('host:toggle-pause')}
                className="flex flex-col items-center justify-center py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-yellow-300 text-xs font-semibold gap-1"
              >
                {state.phase === 'paused' ? (
                  <Play className="w-5 h-5" />
                ) : (
                  <Pause className="w-5 h-5" />
                )}
                {state.phase === 'paused' ? 'Resume' : 'Pause'}
              </button>
              <button
                onClick={() => socket.emit('host:replay')}
                className="flex flex-col items-center justify-center py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-300 text-xs font-semibold gap-1"
              >
                <RotateCcw className="w-5 h-5" />
                Replay
              </button>
              <button
                onClick={() => socket.emit('host:skip', { showScore: false })}
                className="flex flex-col items-center justify-center py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-orange-300 text-xs font-semibold gap-1"
              >
                <SkipForward className="w-5 h-5" />
                Skip
              </button>
              <button
                onClick={onFinishWithScore}
                className="flex flex-col items-center justify-center py-2.5 rounded-xl bg-emerald-800/80 hover:bg-emerald-700 text-emerald-100 text-xs font-semibold gap-1"
              >
                <Trophy className="w-5 h-5" />
                Score!
              </button>
            </div>

            {/* Volume */}
            <div className="flex items-center gap-3 bg-slate-900 rounded-xl px-3 py-2 border border-slate-800">
              <button
                onClick={() => socket.emit('host:toggle-mute')}
                className="text-slate-300 hover:text-white"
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
              <span className="font-lcd text-xs w-8 text-right text-yellow-300">
                {state.muted ? 0 : state.volume}%
              </span>
            </div>

            {/* Quick Toggles */}
            <div className="grid grid-cols-2 gap-2 text-xs font-semibold">
              <button
                onClick={() => socket.emit('host:toggle-qr')}
                className={`px-3 py-2 rounded-lg border flex items-center justify-center gap-1.5 ${
                  state.qrVisibleDuringPlay
                    ? 'bg-cyan-950/70 border-cyan-400/60 text-cyan-200'
                    : 'bg-slate-900 border-slate-700 text-slate-400'
                }`}
              >
                <QrCode className="w-4 h-4" />
                Corner QR: {state.qrVisibleDuringPlay ? 'ON' : 'OFF'}
              </button>
              <button
                onClick={() => socket.emit('host:toggle-idle-bgm')}
                className={`px-3 py-2 rounded-lg border flex items-center justify-center gap-1.5 ${
                  state.idleBgmEnabled
                    ? 'bg-emerald-950/70 border-emerald-400/60 text-emerald-200'
                    : 'bg-slate-900 border-slate-700 text-slate-400'
                }`}
              >
                <Music className="w-4 h-4" />
                Idle BGM: {state.idleBgmEnabled ? 'ON' : 'OFF'}
              </button>
              <button
                onClick={() => socket.emit('host:toggle-mic-scoring')}
                className={`px-3 py-2 rounded-lg border flex items-center justify-center gap-1.5 ${
                  state.micScoringEnabled
                    ? 'bg-lime-950/70 border-lime-400/60 text-lime-200'
                    : 'bg-slate-900 border-slate-700 text-slate-400'
                }`}
              >
                <Mic className="w-4 h-4" />
                Mic Score: {state.micScoringEnabled ? 'ON' : 'OFF'}
              </button>
              <button
                onClick={toggleFullscreen}
                className="px-3 py-2 rounded-lg border bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800 flex items-center justify-center gap-1.5"
              >
                <Maximize className="w-4 h-4" />
                Fullscreen [F]
              </button>
            </div>

            {/* TV Microphone Input Selector */}
            {state.micScoringEnabled && micDevices.length > 0 && (
              <div className="bg-slate-900/90 border border-slate-800 rounded-xl px-3 py-2 space-y-1">
                <label className="block text-[10px] font-osd tracking-wider text-lime-300 uppercase">
                  Vocal Microphone Input (Pitchy + Meyda DSP)
                </label>
                <select
                  value={selectedMicId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setSelectedMicId(id);
                    void vocalAnalyzer.selectDevice(id);
                  }}
                  className="w-full px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white outline-none focus:border-yellow-400"
                >
                  <option value="">System Default Microphone</option>
                  {micDevices.map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Soundboard SFX */}
          <div className="space-y-2">
            <div className="text-xs font-osd tracking-widest text-slate-400 uppercase">
              Party Soundboard SFX
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs font-bold">
              <button
                onClick={() => triggerSfx('applause')}
                className="py-2 rounded-lg bg-amber-600/30 hover:bg-amber-600/50 border border-amber-400/50 text-amber-200"
              >
                👏 Palakpak [F1]
              </button>
              <button
                onClick={() => triggerSfx('cheer')}
                className="py-2 rounded-lg bg-emerald-600/30 hover:bg-emerald-600/50 border border-emerald-400/50 text-emerald-200"
              >
                🎉 Cheer! [F2]
              </button>
              <button
                onClick={() => triggerSfx('drumroll')}
                className="py-2 rounded-lg bg-indigo-600/30 hover:bg-indigo-600/50 border border-indigo-400/50 text-indigo-200"
              >
                🥁 Drumroll [F3]
              </button>
              <button
                onClick={() => triggerSfx('airhorn')}
                className="py-2 rounded-lg bg-rose-600/30 hover:bg-rose-600/50 border border-rose-400/50 text-rose-200"
              >
                📣 Airhorn [F4]
              </button>
            </div>
          </div>

          {/* Host Quick Reserve */}
          <div className="space-y-2">
            <div className="text-xs font-osd tracking-widest text-slate-400 uppercase">
              Host Quick Reserve
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                inputMode="numeric"
                maxLength={5}
                value={quickCode}
                onChange={(e) => setQuickCode(e.target.value.replace(/\D/g, ''))}
                onKeyDown={(e) => e.key === 'Enter' && submitQuickReserve(false)}
                placeholder="Song # (e.g. 10001)"
                className="w-36 px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 font-lcd text-sm text-yellow-300 focus:border-yellow-400 outline-none"
              />
              <input
                type="text"
                value={quickSinger}
                onChange={(e) => setQuickSinger(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && submitQuickReserve(false)}
                placeholder="Singer (optional)"
                className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-sm focus:border-yellow-400 outline-none"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => submitQuickReserve(false)}
                className="py-2 rounded-lg bg-lime-600 hover:bg-lime-500 text-black font-bold text-xs"
              >
                RESERVE
              </button>
              <button
                onClick={() => submitQuickReserve(true)}
                className="py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs"
              >
                FIRST RESERVE (NEXT!)
              </button>
            </div>
          </div>

          {/* Queue */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-osd tracking-widest text-slate-400 uppercase">
                Queue ({state.queue.length})
              </span>
              {state.queue.length > 0 && (
                <button
                  onClick={() => socket.emit('host:clear-queue')}
                  className="text-xs text-rose-400 hover:text-rose-300"
                >
                  Clear All
                </button>
              )}
            </div>
            {state.queue.length === 0 ? (
              <div className="text-xs text-slate-500 py-3 text-center border border-dashed border-slate-800 rounded-lg">
                Queue is empty
              </div>
            ) : (
              <div className="space-y-1.5">
                {state.queue.map((item, idx) => (
                  <div
                    key={item.queueId}
                    className="flex items-center justify-between gap-2 bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">
                        <span className="font-lcd text-yellow-300 mr-1.5">{item.song.code}</span>
                        {item.song.title}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">
                        {item.song.artist}
                        {item.singerName ? ` • 🎤 ${item.singerName}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {idx > 0 && (
                        <button
                          onClick={() =>
                            socket.emit('host:first-reserve', { queueId: item.queueId })
                          }
                          title="First Reserve (Play Next)"
                          className="p-1.5 rounded bg-amber-500/20 hover:bg-amber-500/40 text-amber-300"
                        >
                          <ArrowUpToLine className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        onClick={() => socket.emit('host:remove-queue', { queueId: item.queueId })}
                        title="Remove"
                        className="p-1.5 rounded bg-rose-500/20 hover:bg-rose-500/40 text-rose-300"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Hotkeys Legend */}
          <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-3 text-[11px] text-slate-400 space-y-1">
            <div className="font-osd text-slate-200 font-bold tracking-wider uppercase mb-1">
              TV Keyboard Shortcuts
            </div>
            <div><span className="text-yellow-300 font-lcd">0–9 / Enter</span> — Punch song code &amp; reserve</div>
            <div><span className="text-yellow-300 font-lcd">Space</span> — Play / Pause &nbsp;•&nbsp; <span className="text-yellow-300 font-lcd">N</span> — Skip</div>
            <div><span className="text-yellow-300 font-lcd">R</span> — Replay &nbsp;•&nbsp; <span className="text-yellow-300 font-lcd">Q</span> — Toggle Corner QR</div>
            <div><span className="text-yellow-300 font-lcd">H</span> — Host Drawer &nbsp;•&nbsp; <span className="text-yellow-300 font-lcd">F</span> — Fullscreen</div>
            <div><span className="text-yellow-300 font-lcd">F1–F4</span> — Palakpak / Cheer / Drumroll / Airhorn</div>
          </div>
        </div>
      </div>

      {/* Click backdrop to close */}
      <div className="flex-1 bg-black/40" onClick={onClose} />
    </div>
  );
}
