import { useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { BookOpen, Disc, ListMusic, Mic, MicOff, Search, User, X } from 'lucide-react';
import type { Song } from '../../../shared/types';
import { InstallAppButton } from '../InstallAppButton';

interface SongbookListProps {
  songs: Song[];
  queuedCodes: Set<string>;
  currentCode: string | null;
  loading: boolean;
  connected: boolean;
  queueCount: number;
  singerName: string;
  showMicButton?: boolean;
  micState?: 'live' | 'muted' | 'armed' | 'unarmed' | 'needs_https';
  onMicButtonClick?: () => void;
  onOpenQueue: () => void;
  onToggleEditName: () => void;
}

export function SongbookList({
  songs,
  queuedCodes,
  currentCode,
  loading,
  connected,
  queueCount,
  singerName,
  showMicButton,
  micState = 'unarmed',
  onMicButtonClick,
  onOpenQueue,
  onToggleEditName,
}: SongbookListProps) {
  const [query, setQuery] = useState('');
  const parentRef = useRef<HTMLDivElement | null>(null);

  // Precompute lowercased search haystacks once for instant <2ms filtering across 16,000+ songs
  const searchHaystacks = useMemo(
    () => songs.map((s) => `${s.code} ${s.title} ${s.artist}`.toLowerCase()),
    [songs]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return songs;
    const tokens = q.split(/\s+/).filter(Boolean);
    return songs.filter((_, idx) => {
      const hay = searchHaystacks[idx];
      for (const t of tokens) {
        if (!hay.includes(t)) return false;
      }
      return true;
    });
  }, [songs, searchHaystacks, query]);

  const rowVirtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 52,
    overscan: 14,
  });

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#0b1120] animate-fade-in">
      {/* Single Ultra-Compact Top Bar: Search Input + Queue Toggle + Singer Name */}
      <div className="px-2.5 py-1.5 bg-slate-900/95 backdrop-blur border-b border-slate-800/90 flex items-center gap-1.5 shrink-0">
        <div className="relative flex-1 min-w-0 group">
          <Search className="w-4 h-4 text-slate-400 group-focus-within:text-yellow-300 transition-colors absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              parentRef.current?.scrollTo({ top: 0 });
            }}
            placeholder={
              songs.length > 0
                ? `Search ${songs.length.toLocaleString()} songs...`
                : 'Search song or #...'
            }
            className="w-full pl-8 pr-7 py-1.5 rounded-lg bg-slate-950 border border-slate-700/90 text-sm text-white placeholder:text-slate-500 focus:border-yellow-400 focus:ring-2 focus:ring-yellow-400/20 transition-all duration-200 outline-none"
          />
          {query && (
            <button
              onClick={() => {
                setQuery('');
                parentRef.current?.scrollTo({ top: 0 });
              }}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white active:scale-90 transition-all p-0.5"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Compact Queue Button with Live Connection Dot */}
        <button
          type="button"
          onClick={onOpenQueue}
          className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700/90 hover:border-cyan-400/70 hover:bg-slate-900 active:scale-95 transition-all duration-200 text-xs font-osd font-bold text-cyan-200 flex items-center gap-1.5 shrink-0"
          title="View Queue"
        >
          <span className="relative flex h-2 w-2">
            {connected && (
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-lime-400 opacity-75" />
            )}
            <span
              className={`relative inline-flex rounded-full h-2 w-2 ${
                connected ? 'bg-lime-400' : 'bg-rose-500'
              }`}
            />
          </span>
          <ListMusic className="w-3.5 h-3.5 text-cyan-300" />
          <span>{queueCount}</span>
        </button>

        {/* Compact Phone Mic Ready / Live Indicator Button (only when Host enables Phone Mic mode) */}
        {showMicButton && (
          <button
            type="button"
            onClick={onMicButtonClick}
            title={
              micState === 'live'
                ? 'Your Phone Mic is ON AIR (tap to mute)'
                : micState === 'armed'
                  ? 'Phone Mic Ready — will auto-start on your song'
                  : micState === 'needs_https'
                    ? 'Switch to HTTPS for Phone Mic'
                    : 'Tap once to ready your Phone Mic'
            }
            className={`px-2 py-1.5 rounded-lg border text-xs font-osd font-bold flex items-center gap-1 shrink-0 active:scale-95 transition-all duration-200 ${
              micState === 'live'
                ? 'bg-lime-400 border-lime-200 text-slate-950 shadow-[0_0_12px_rgba(163,230,53,0.5)]'
                : micState === 'muted'
                  ? 'bg-rose-950/85 border-rose-400/70 text-rose-200'
                  : micState === 'armed'
                    ? 'bg-emerald-950/85 border-emerald-400/60 text-emerald-200'
                    : 'bg-slate-950 border-amber-400/55 text-amber-200'
            }`}
          >
            {micState === 'muted' ? (
              <MicOff className="w-3.5 h-3.5" />
            ) : (
              <Mic className={`w-3.5 h-3.5 ${micState === 'live' ? 'animate-pulse' : ''}`} />
            )}
          </button>
        )}

        {/* Compact Optional Singer Name Button */}
        <button
          type="button"
          onClick={onToggleEditName}
          title="Your Singer Name (optional)"
          className={`px-2 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1 max-w-[92px] shrink-0 active:scale-95 transition-all duration-200 ${
            singerName.trim()
              ? 'bg-blue-950/85 border-cyan-500/60 text-cyan-200 hover:border-cyan-400'
              : 'bg-slate-950 border-slate-700/90 text-slate-400 hover:border-slate-500 hover:text-slate-200'
          }`}
        >
          <User className="w-3.5 h-3.5 text-yellow-300 shrink-0" />
          {singerName.trim() ? <span className="truncate">{singerName.trim()}</span> : null}
        </button>

        {/* Compact 1-Tap Web App Download Button (hidden automatically once installed) */}
        <InstallAppButton variant="icon" />
      </div>

      {/* Strict Read-Only Virtualized Songbook Binder List */}
      <div
        ref={parentRef}
        className="flex-1 min-h-0 overflow-y-auto karaoke-scroll select-none"
      >
        {loading ? (
          <div className="h-full flex flex-col items-center justify-center text-slate-400 gap-2.5 p-6 animate-fade-in">
            <BookOpen className="w-8 h-8 text-yellow-400 animate-pulse" />
            <div className="font-osd text-xs tracking-widest text-yellow-200/80">
              LOADING SONGBOOK...
            </div>
          </div>
        ) : filtered.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-slate-400 gap-1.5 p-6 text-center animate-fade-in">
            <div className="font-osd text-sm text-slate-300">No matching songs found</div>
            <div className="text-xs text-slate-500">Try another song title, artist, or code</div>
          </div>
        ) : (
          <div
            style={{
              height: `${rowVirtualizer.getTotalSize()}px`,
              width: '100%',
              position: 'relative',
            }}
          >
            {rowVirtualizer.getVirtualItems().map((vRow) => {
              const song = filtered[vRow.index];
              const isPlaying = currentCode === song.code;
              const isQueued = queuedCodes.has(song.code);
              const isEven = vRow.index % 2 === 0;

              return (
                <div
                  key={song.id}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: `${vRow.size}px`,
                    transform: `translateY(${vRow.start}px)`,
                  }}
                  className={`px-2.5 flex items-center gap-2.5 border-b transition-colors duration-150 ${
                    isPlaying
                      ? 'bg-lime-950/35 border-lime-500/35'
                      : isQueued
                        ? 'bg-amber-950/20 border-amber-500/25'
                        : isEven
                          ? 'bg-slate-950/60 border-slate-800/75 hover:bg-slate-800/50'
                          : 'bg-slate-900/45 border-slate-800/75 hover:bg-slate-800/50'
                  }`}
                >
                  {/* Classic Platinum Song Number Badge */}
                  <div
                    className={`w-[58px] shrink-0 text-center py-0.5 rounded font-lcd text-sm font-extrabold tracking-wide transition-colors ${
                      isPlaying
                        ? 'bg-lime-400 text-slate-950 shadow-[0_0_12px_rgba(163,230,53,0.45)]'
                        : isQueued
                          ? 'bg-amber-500/20 border border-amber-400/60 text-amber-200'
                          : 'bg-blue-950/90 border border-cyan-500/40 text-yellow-300'
                    }`}
                  >
                    {song.code}
                  </div>

                  {/* Title & Artist */}
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-white truncate leading-tight">
                      {song.title}
                    </div>
                    <div className="text-xs text-slate-400 truncate flex items-center gap-1.5 leading-tight mt-0.5">
                      <span>{song.artist}</span>
                      {song.sourceType === 'local' && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0 rounded bg-emerald-950 border border-emerald-500/50 text-emerald-300 text-[10px] font-bold">
                          <Disc className="w-2.5 h-2.5" /> LOCAL
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Status Pill if Currently Singing or Already Reserved */}
                  {isPlaying ? (
                    <span className="px-2 py-0.5 rounded-full bg-lime-500/20 border border-lime-400/75 text-lime-300 font-osd text-[10px] font-bold tracking-wider shrink-0 inline-flex items-center gap-1.5">
                      <span className="flex items-end gap-0.5 h-2.5">
                        <span className="w-0.5 bg-lime-300 rounded-full eq-bar-1" />
                        <span className="w-0.5 bg-lime-300 rounded-full eq-bar-2" />
                        <span className="w-0.5 bg-lime-300 rounded-full eq-bar-3" />
                      </span>
                      SINGING
                    </span>
                  ) : isQueued ? (
                    <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/70 text-amber-300 font-osd text-[10px] font-bold tracking-wider shrink-0">
                      QUEUED
                    </span>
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
