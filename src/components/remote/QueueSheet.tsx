import { ListMusic, Mic2, Sparkles } from 'lucide-react';
import type { KaraokeState } from '../../../shared/types';

interface QueueSheetProps {
  state: KaraokeState | null;
}

export function QueueSheet({ state }: QueueSheetProps) {
  if (!state) {
    return (
      <div className="h-full flex items-center justify-center text-slate-400 font-osd">
        Loading queue...
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto karaoke-scroll p-3 space-y-3 bg-[#0b1120] animate-fade-in">
      {/* Currently Playing Card */}
      <div className="glass-panel rounded-2xl border border-yellow-400/60 p-3.5 shadow-[0_10px_28px_rgba(0,0,0,0.5)]">
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <div className="flex items-center gap-2 text-[11px] font-osd font-bold tracking-widest text-lime-300 uppercase">
            <Mic2 className="w-4 h-4" />
            NOW SINGING ON TV
          </div>
          {state.currentItem && state.phase === 'playing' && (
            <span className="flex items-end gap-0.5 h-3 px-1.5">
              <span className="w-0.5 bg-lime-300 rounded-full eq-bar-1" />
              <span className="w-0.5 bg-lime-300 rounded-full eq-bar-2" />
              <span className="w-0.5 bg-lime-300 rounded-full eq-bar-3" />
            </span>
          )}
        </div>
        {state.currentItem ? (
          <div key={state.currentItem.queueId} className="animate-fade-in">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-yellow-400 text-black font-lcd text-xs font-extrabold shadow-[0_0_10px_rgba(250,204,21,0.4)]">
                {state.currentItem.song.code}
              </span>
              <span className="font-bold text-white text-base truncate">
                {state.currentItem.song.title}
              </span>
            </div>
            <div className="text-xs text-slate-300 mt-1">
              {state.currentItem.song.artist}
              {state.currentItem.singerName ? (
                <span className="text-yellow-300 font-semibold ml-1.5">
                  • 🎤 {state.currentItem.singerName}
                </span>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="text-sm text-slate-400">
            TV is on Standby — punch a 5-digit song number below to start singing!
          </div>
        )}
      </div>

      {/* Upcoming Queue */}
      <div>
        <div className="flex items-center justify-between px-1 mb-2">
          <div className="flex items-center gap-1.5 font-osd text-xs font-bold tracking-widest text-cyan-300 uppercase">
            <ListMusic className="w-4 h-4" />
            UP NEXT ({state.queue.length})
          </div>
          <span className="text-[11px] text-slate-500">Managed by Host PC</span>
        </div>

        {state.queue.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-800 py-8 text-center text-slate-500 text-sm animate-fade-in">
            No songs waiting in queue yet!
          </div>
        ) : (
          <div className="space-y-2">
            {state.queue.map((item, idx) => (
              <div
                key={item.queueId}
                style={{ animationDelay: `${Math.min(idx * 40, 280)}ms` }}
                className="animate-fade-in flex items-center gap-3 px-3 py-2.5 rounded-xl bg-slate-900/90 border border-slate-800 hover:border-cyan-500/35 transition-colors"
              >
                <div className="w-6 h-6 rounded-full bg-slate-800 text-slate-300 font-lcd text-xs font-bold flex items-center justify-center shrink-0">
                  {idx + 1}
                </div>
                <div className="px-2 py-0.5 rounded bg-blue-950 border border-cyan-500/40 font-lcd text-xs font-bold text-yellow-300 shrink-0">
                  {item.song.code}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-white truncate flex items-center gap-1.5">
                    {item.priority && (
                      <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    )}
                    <span className="truncate">{item.song.title}</span>
                  </div>
                  <div className="text-xs text-slate-400 truncate">
                    {item.song.artist}
                    {item.singerName ? ` • 🎤 ${item.singerName}` : ''}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
