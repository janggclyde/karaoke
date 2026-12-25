import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpToLine,
  Crown,
  ListMusic,
  Mic,
  Smartphone,
  Sparkles,
  Trash2,
  Trophy,
} from 'lucide-react';
import type { KaraokeState, ReserveResponse } from '../../../shared/types';
import type { KaraokeTransport } from '../../lib/socket';

interface QueuePanelProps {
  state: KaraokeState;
  socket: KaraokeTransport;
}

export function QueuePanel({ state, socket }: QueuePanelProps) {
  const [code, setCode] = useState('');
  const [singer, setSinger] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const isPhoneMode = state.micMode === 'phone_score' || state.micMode === 'phone_amp';

  const handleReserve = (priority: boolean) => {
    if (!code.trim()) return;
    socket.emit(
      'queue:reserve',
      {
        code: code.trim(),
        singerName: singer.trim(),
        sessionId: 'host_dashboard',
        priority,
      },
      (res: unknown) => {
        const parsed = res as ReserveResponse | undefined;
        setMsg({ ok: Boolean(parsed?.ok), text: parsed?.message || 'Done' });
        if (parsed?.ok) setCode('');
        window.setTimeout(() => setMsg(null), 3500);
      }
    );
  };

  return (
    <div
      style={{ animationDelay: '140ms' }}
      className="animate-fade-up grid grid-cols-1 lg:grid-cols-12 gap-4"
    >
      {/* Live Queue Manager */}
      <div className="lg:col-span-8 glass-panel border border-slate-800 rounded-2xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-osd text-base font-bold text-yellow-300 tracking-wider">
            <ListMusic className="w-5 h-5" />
            SONG QUEUE ({state.queue.length})
          </div>
          {state.queue.length > 0 && (
            <button
              onClick={() => socket.emit('host:clear-queue')}
              className="text-xs px-2.5 py-1 rounded-lg bg-rose-950/80 hover:bg-rose-900 active:scale-95 transition-all border border-rose-500/40 text-rose-300 font-semibold"
            >
              Clear Queue
            </button>
          )}
        </div>

        {/* Host Quick Reserve Form */}
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            inputMode="numeric"
            maxLength={5}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            onKeyDown={(e) => e.key === 'Enter' && handleReserve(false)}
            placeholder="5-digit code (e.g. 10001)"
            className="w-44 px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 font-lcd text-sm text-yellow-300 focus:border-yellow-400 focus:ring-2 focus:ring-yellow-400/20 transition-all outline-none"
          />
          <input
            type="text"
            value={singer}
            onChange={(e) => setSinger(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleReserve(false)}
            placeholder="Singer name (optional)"
            className="flex-1 min-w-[140px] px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white focus:border-yellow-400 focus:ring-2 focus:ring-yellow-400/20 transition-all outline-none"
          />
          <button
            onClick={() => handleReserve(false)}
            className="px-4 py-2 rounded-xl bg-lime-500 hover:bg-lime-400 hover:-translate-y-0.5 active:scale-95 transition-all duration-200 text-black font-osd font-bold text-xs tracking-wider"
          >
            RESERVE
          </button>
          <button
            onClick={() => handleReserve(true)}
            className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 hover:-translate-y-0.5 active:scale-95 transition-all duration-200 text-black font-osd font-bold text-xs tracking-wider flex items-center gap-1"
          >
            <Sparkles className="w-3.5 h-3.5" />
            FIRST RESERVE
          </button>
        </div>

        {msg && (
          <div
            className={`animate-fade-in text-xs font-semibold px-3 py-2 rounded-lg border ${
              msg.ok
                ? 'bg-emerald-950/70 border-emerald-500/50 text-emerald-200'
                : 'bg-rose-950/70 border-rose-500/50 text-rose-200'
            }`}
          >
            {msg.text}
          </div>
        )}

        {/* Queue Rows */}
        {state.queue.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500 border border-dashed border-slate-800 rounded-xl">
            Queue is currently empty. Family members can scan the TV QR or use Quick Reserve above.
          </div>
        ) : (
          <div className="space-y-2 max-h-[340px] overflow-y-auto karaoke-scroll pr-1">
            {state.queue.map((item, idx) => (
              <div
                key={item.queueId}
                style={{ animationDelay: `${Math.min(idx * 35, 240)}ms` }}
                className="animate-fade-in flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-slate-950/90 border border-slate-800 hover:border-cyan-500/35 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-6 h-6 rounded-full bg-slate-800 text-slate-300 font-lcd text-xs font-bold flex items-center justify-center shrink-0">
                    {idx + 1}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-blue-950 border border-cyan-500/40 font-lcd text-xs font-bold text-yellow-300 shrink-0">
                    {item.song.code}
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-white truncate flex items-center gap-1.5">
                      {item.priority && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/60 text-amber-300 text-[10px] font-osd">
                          FIRST
                        </span>
                      )}
                      <span className="truncate">{item.song.title}</span>
                    </div>
                    <div className="text-xs text-slate-400 truncate flex items-center gap-1.5 flex-wrap">
                      <span className="truncate">
                        {item.song.artist}
                        {item.singerName ? ` • 🎤 ${item.singerName}` : ''}
                      </span>
                      {isPhoneMode &&
                        (item.reservedBySessionId ? (
                          state.armedMicSessions?.includes(item.reservedBySessionId) ? (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0 rounded bg-emerald-950 border border-emerald-400/50 text-emerald-300 text-[10px] font-osd font-bold">
                              <Mic className="w-2.5 h-2.5" /> MIC ARMED
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0 rounded bg-slate-900 border border-cyan-500/40 text-cyan-300 text-[10px] font-osd font-bold">
                              <Smartphone className="w-2.5 h-2.5" /> PHONE
                            </span>
                          )
                        ) : (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0 rounded bg-slate-900 border border-amber-400/40 text-amber-200 text-[10px] font-osd font-bold">
                            OPEN MIC
                          </span>
                        ))}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {idx > 0 && (
                    <button
                      onClick={() => socket.emit('host:first-reserve', { queueId: item.queueId })}
                      title="First Reserve (Move to Top)"
                      className="p-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/40 active:scale-90 transition-all text-amber-300"
                    >
                      <ArrowUpToLine className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    disabled={idx === 0}
                    onClick={() =>
                      socket.emit('host:move-queue', { queueId: item.queueId, direction: 'up' })
                    }
                    title="Move Up"
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 active:scale-90 transition-all disabled:opacity-30 text-slate-300"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button
                    disabled={idx === state.queue.length - 1}
                    onClick={() =>
                      socket.emit('host:move-queue', { queueId: item.queueId, direction: 'down' })
                    }
                    title="Move Down"
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 active:scale-90 transition-all disabled:opacity-30 text-slate-300"
                  >
                    <ArrowDown className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => socket.emit('host:remove-queue', { queueId: item.queueId })}
                    title="Remove from Queue"
                    className="p-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/40 active:scale-90 transition-all text-rose-300"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Tonight's Hall of Fame */}
      <div className="lg:col-span-4 glass-panel border border-slate-800 rounded-2xl p-4 flex flex-col">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2 font-osd text-base font-bold text-yellow-300 tracking-wider">
            <Trophy className="w-5 h-5" />
            HALL OF FAME
          </div>
          {state.hallOfFame.length > 0 && (
            <button
              onClick={() => socket.emit('host:reset-hof')}
              className="text-xs text-slate-400 hover:text-rose-400 transition-colors"
            >
              Reset
            </button>
          )}
        </div>

        {state.hallOfFame.length === 0 ? (
          <div className="flex-1 flex items-center justify-center text-xs text-slate-500 text-center border border-dashed border-slate-800 rounded-xl p-6">
            High scores from tonight&apos;s singers will appear here and rotate on the TV Idle
            screen.
          </div>
        ) : (
          <div className="space-y-2 max-h-[340px] overflow-y-auto karaoke-scroll pr-1">
            {state.hallOfFame.map((entry, idx) => (
              <div
                key={entry.id}
                style={{ animationDelay: `${Math.min(idx * 40, 240)}ms` }}
                className={`animate-fade-in flex items-center justify-between gap-2 px-3 py-2 rounded-xl border transition-colors ${
                  idx === 0
                    ? 'bg-gradient-to-r from-amber-950/50 to-slate-950 border-yellow-400/50'
                    : 'bg-slate-950 border-slate-800'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                      idx === 0
                        ? 'bg-yellow-400 text-black shadow-[0_0_10px_rgba(250,204,21,0.5)]'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {idx === 0 ? <Crown className="w-3.5 h-3.5" /> : idx + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white truncate">{entry.singerName}</div>
                    <div className="text-[11px] text-slate-400 truncate">
                      #{entry.songCode} {entry.songTitle}
                    </div>
                  </div>
                </div>
                <span className="font-osd text-lg font-bold text-lime-300 shrink-0">
                  {entry.score}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
