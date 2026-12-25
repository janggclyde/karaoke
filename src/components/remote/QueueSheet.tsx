import { Check, ListMusic, Mic, Mic2, Sparkles } from 'lucide-react';
import type { KaraokeState } from '../../../shared/types';

interface QueueSheetProps {
  state: KaraokeState | null;
  mySessionId?: string;
  isPhoneMicMode?: boolean;
  claimingQueueId?: string | null;
  onClaimMic?: (queueId: string) => void;
}

export function QueueSheet({
  state,
  mySessionId,
  isPhoneMicMode,
  claimingQueueId,
  onClaimMic,
}: QueueSheetProps) {
  if (!state) {
    return (
      <div className="h-full flex items-center justify-center text-slate-400 font-osd">
        Loading queue...
      </div>
    );
  }

  const isMyCurrent =
    Boolean(mySessionId) && state.currentItem?.reservedBySessionId === mySessionId;
  const canClaimCurrent =
    Boolean(isPhoneMicMode && onClaimMic && state.currentItem) &&
    !isMyCurrent &&
    (!state.currentItem?.reservedBySessionId || state.micClaimOpen);

  return (
    <div className="h-full overflow-y-auto karaoke-scroll p-3 space-y-3 bg-[#0b1120] animate-fade-in">
      {/* Currently Playing Card */}
      <div className="glass-panel rounded-2xl border border-yellow-400/60 p-3.5 shadow-[0_10px_28px_rgba(0,0,0,0.5)]">
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <div className="flex items-center gap-2 text-[11px] font-osd font-bold tracking-widest text-lime-300 uppercase">
            <Mic2 className="w-4 h-4" />
            NOW SINGING ON TV
          </div>
          {isMyCurrent ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-lime-500/20 border border-lime-400/70 text-[10px] font-osd font-bold text-lime-200">
              <Check className="w-3 h-3" /> YOUR MIC
            </span>
          ) : canClaimCurrent && state.currentItem ? (
            <button
              type="button"
              disabled={claimingQueueId === state.currentItem.queueId}
              onClick={() => onClaimMic?.(state.currentItem!.queueId)}
              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-[10px] font-osd font-extrabold active:scale-95 transition-all"
            >
              <Mic className="w-3 h-3" /> USE MY MIC
            </button>
          ) : state.currentItem && state.phase === 'playing' ? (
            <span className="flex items-end gap-0.5 h-3 px-1.5">
              <span className="w-0.5 bg-lime-300 rounded-full eq-bar-1" />
              <span className="w-0.5 bg-lime-300 rounded-full eq-bar-2" />
              <span className="w-0.5 bg-lime-300 rounded-full eq-bar-3" />
            </span>
          ) : null}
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
          <span className="text-[11px] text-slate-500">Synced with Host</span>
        </div>

        {state.queue.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-800 py-8 text-center text-slate-500 text-sm animate-fade-in">
            No songs waiting in queue yet!
          </div>
        ) : (
          <div className="space-y-2">
            {state.queue.map((item, idx) => {
              const isMine = Boolean(mySessionId) && item.reservedBySessionId === mySessionId;
              const canLinkQueued =
                Boolean(isPhoneMicMode && onClaimMic) && !item.reservedBySessionId;

              return (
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
                  {isMine ? (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-950 border border-emerald-400/60 text-emerald-200 text-[10px] font-osd font-bold shrink-0">
                      YOURS
                    </span>
                  ) : canLinkQueued ? (
                    <button
                      type="button"
                      disabled={claimingQueueId === item.queueId}
                      onClick={() => onClaimMic?.(item.queueId)}
                      className="px-2 py-1 rounded-lg bg-slate-950 border border-cyan-400/60 hover:bg-cyan-950 text-cyan-200 text-[10px] font-osd font-bold shrink-0 active:scale-95 transition-all flex items-center gap-1"
                    >
                      <Mic className="w-3 h-3 text-cyan-300" />
                      LINK MIC
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
