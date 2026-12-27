import { useEffect, useState } from 'react';
import {
  ArrowUpToLine,
  Bluetooth,
  ExternalLink,
  Hand,
  Maximize,
  Mic,
  MicOff,
  Music,
  Pause,
  Play,
  QrCode,
  RefreshCw,
  RotateCcw,
  SkipForward,
  Sparkles,
  Trash2,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { KaraokeState, MicMode, SoundboardClip } from '../../../shared/types';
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
      sessionId: 'tv_host_drawer',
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
                onClick={toggleFullscreen}
                className="col-span-2 px-3 py-2 rounded-lg border bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800 flex items-center justify-center gap-1.5"
              >
                <Maximize className="w-4 h-4" />
                Fullscreen [F]
              </button>
            </div>

            {/* Mic Mode Selector (Off / TV Mic / Singer Phone Score / Singer Phone Live TV Audio + Score) */}
            <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-2.5 space-y-2">
              <div className="text-[10px] font-osd tracking-wider text-yellow-300 uppercase flex items-center gap-1.5">
                <Mic className="w-3.5 h-3.5 text-lime-300" />
                Mic &amp; Singer Auto-Mic Mode
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-[11px] font-osd font-bold">
                {(
                  [
                    ['off', 'OFF (Classic)'],
                    ['bt_speaker_mic', '🔵 BT Speaker + Mic'],
                    ['tv_mic', 'TV / PC Mic'],
                    ['phone_score', 'Phone: Score'],
                    ['phone_amp', 'Phone: Live + Score'],
                  ] as Array<[MicMode, string]>
                ).map(([mode, label]) => {
                  const active = (state.micMode ?? 'phone_score') === mode;
                  return (
                    <button
                      key={mode}
                      onClick={() => socket.emit('host:set-mic-mode', { mode })}
                      className={`px-2 py-1.5 rounded-lg border transition-all ${
                        mode === 'bt_speaker_mic' ? 'col-span-2 ' : ''
                      }${
                        active
                          ? mode === 'bt_speaker_mic'
                            ? 'bg-blue-500/25 border-blue-400 text-blue-100'
                            : 'bg-lime-500/25 border-lime-400 text-lime-200'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              {state.micMode === 'phone_amp' && (
                <div className="space-y-2 pt-1.5 border-t border-slate-800 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-osd text-lime-300">VOICE VOL</span>
                    <input
                      type="range"
                      min={0}
                      max={150}
                      value={state.micVolume ?? 100}
                      onChange={(e) =>
                        socket.emit('host:set-mic-volume', { volume: Number(e.target.value) })
                      }
                      className="flex-1 accent-lime-400"
                    />
                    <span className="font-lcd text-[11px] text-yellow-300 w-9 text-right">
                      {state.micVolume ?? 100}%
                    </span>
                  </div>
                  <button
                    onClick={() => socket.emit('host:toggle-mic-echo')}
                    className={`w-full py-1.5 rounded-lg border text-xs font-osd font-bold flex items-center justify-center gap-1.5 ${
                      state.micEcho
                        ? 'bg-amber-500/20 border-amber-400/70 text-amber-200'
                        : 'bg-slate-950 border-slate-800 text-slate-400'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Vocal Echo: {state.micEcho ? 'ON' : 'OFF'}
                  </button>
                </div>
              )}

              {(state.micMode === 'phone_score' || state.micMode === 'phone_amp') &&
                state.currentItem && (
                  <div className="grid grid-cols-3 gap-1.5 pt-1.5 border-t border-slate-800 text-[10px] font-osd font-bold">
                    <button
                      onClick={() => socket.emit('host:toggle-phone-mute')}
                      disabled={!state.micLive?.micConnected && !state.phoneMicMuted}
                      className={`py-1.5 px-1.5 rounded-lg border flex items-center justify-center gap-1 disabled:opacity-40 ${
                        state.phoneMicMuted || state.micLive?.muted
                          ? 'bg-lime-400 border-lime-300 text-slate-950'
                          : 'bg-slate-950 border-slate-800 text-rose-200 hover:border-rose-400/50'
                      }`}
                    >
                      {state.phoneMicMuted || state.micLive?.muted ? (
                        <>
                          <Mic className="w-3 h-3" /> Unmute
                        </>
                      ) : (
                        <>
                          <MicOff className="w-3 h-3" /> Mute
                        </>
                      )}
                    </button>
                    <button
                      onClick={() => socket.emit('host:resync-mic')}
                      className="py-1.5 px-1.5 rounded-lg border bg-slate-950 border-slate-800 hover:border-cyan-400/50 text-cyan-200 flex items-center justify-center gap-1"
                    >
                      <RefreshCw className="w-3 h-3" /> Re-Sync
                    </button>
                    <button
                      onClick={() => socket.emit('host:open-mic-claim')}
                      className="py-1.5 px-1.5 rounded-lg border bg-slate-950 border-slate-800 hover:border-amber-400/50 text-amber-200 flex items-center justify-center gap-1"
                    >
                      <Hand className="w-3 h-3" /> Handover
                    </button>
                  </div>
                )}

              {(state.micMode === 'tv_mic' || state.micMode === 'bt_speaker_mic') && (
                <div className="pt-1.5 border-t border-slate-800 space-y-2">
                  <div className="space-y-1">
                    <label className="text-[10px] font-osd tracking-wider text-cyan-300 uppercase flex items-center gap-1">
                      {state.micMode === 'bt_speaker_mic' && (
                        <Bluetooth className="w-3 h-3 text-blue-300" />
                      )}
                      {state.micMode === 'bt_speaker_mic'
                        ? 'Bluetooth Speaker / PC Mic Input'
                        : 'TV / PC Hardware Mic Input'}
                    </label>
                    <select
                      value={state.selectedTvMicId ?? selectedMicId}
                      onChange={(e) => {
                        const id = e.target.value;
                        setSelectedMicId(id);
                        void vocalAnalyzer.selectDevice(id);
                        socket.emit('host:select-tv-mic', { deviceId: id });
                      }}
                      className="w-full px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white outline-none focus:border-yellow-400"
                    >
                      <option value="">
                        {state.micMode === 'bt_speaker_mic'
                          ? '🔵 Auto-Sync Bluetooth Speaker Mic'
                          : 'System Default Microphone'}
                      </option>
                      {(state.tvMicDevices && state.tvMicDevices.length > 0
                        ? state.tvMicDevices
                        : micDevices
                      ).map((d) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.isBluetooth ? `🔵 [BT] ${d.label}` : d.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px] font-osd text-lime-300">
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
                      className="w-full accent-lime-400"
                    />
                  </div>

                  {state.micMode === 'bt_speaker_mic' && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10px] font-osd text-cyan-300">
                        <span>BT SYNC OFFSET</span>
                        <span className="font-lcd text-yellow-300">
                          {state.btLatencyMs ?? 140}ms
                        </span>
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
                        className="w-full accent-cyan-400"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-1.5 text-[10px] font-osd font-bold">
                    <button
                      onClick={() => {
                        void vocalAnalyzer.listDevices().then((devs) => {
                          setMicDevices(devs);
                          socket.emit('tv:mic-devices', { devices: devs });
                        });
                        socket.emit('host:resync-mic');
                      }}
                      className="py-1.5 px-2 rounded-lg border bg-slate-950 border-slate-800 hover:border-blue-400/60 text-blue-200 flex items-center justify-center gap-1"
                    >
                      <RefreshCw className="w-3 h-3" /> Sync BT Mic
                    </button>
                    {state.phase === 'idle' && (
                      <button
                        onClick={() => socket.emit('host:toggle-tv-mic-test')}
                        className={`py-1.5 px-2 rounded-lg border flex items-center justify-center gap-1 ${
                          state.tvMicTesting
                            ? 'bg-lime-400 border-lime-300 text-slate-950'
                            : 'bg-slate-950 border-slate-800 hover:border-lime-400/60 text-lime-200'
                        }`}
                      >
                        <Mic className="w-3 h-3" />
                        {state.tvMicTesting ? 'Stop Test' : 'Test Mic'}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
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
