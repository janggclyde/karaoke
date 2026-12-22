import { useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { BookOpen, Disc, Search, X } from 'lucide-react';
import type { Song } from '../../../shared/types';
import { SONG_CATEGORIES } from '../../../shared/types';

const LETTERS = ['ALL', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''), '#'];

interface SongbookListProps {
  songs: Song[];
  categoryCounts: Record<string, number>;
  queuedCodes: Set<string>;
  currentCode: string | null;
  loading: boolean;
}

export function SongbookList({
  songs,
  categoryCounts,
  queuedCodes,
  currentCode,
  loading,
}: SongbookListProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string>('All');
  const [letter, setLetter] = useState<string>('ALL');
  const parentRef = useRef<HTMLDivElement | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];

    return songs.filter((s) => {
      if (category !== 'All' && s.category !== category) return false;
      if (letter !== 'ALL') {
        if (letter === '#') {
          if (/^[A-Z]/i.test(s.title)) return false;
        } else if (!s.title.toUpperCase().startsWith(letter)) {
          return false;
        }
      }
      if (tokens.length > 0) {
        const hay = `${s.code} ${s.title} ${s.artist}`.toLowerCase();
        for (const t of tokens) {
          if (!hay.includes(t)) return false;
        }
      }
      return true;
    });
  }, [songs, query, category, letter]);

  const rowVirtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 56,
    overscan: 12,
  });

  const handleCategoryChange = (cat: string) => {
    setCategory(cat);
    parentRef.current?.scrollTo({ top: 0 });
  };

  const handleLetterChange = (l: string) => {
    setLetter(l);
    parentRef.current?.scrollTo({ top: 0 });
  };

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#0b1120]">
      {/* Search Bar */}
      <div className="px-3 pt-2.5 pb-2 bg-slate-900/95 border-b border-slate-800 space-y-2 shrink-0">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              parentRef.current?.scrollTo({ top: 0 });
            }}
            placeholder={`Search ${songs.length.toLocaleString()} songs by title, artist, or #...`}
            className="w-full pl-9 pr-8 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white placeholder:text-slate-500 focus:border-yellow-400 outline-none"
          />
          {query && (
            <button
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white p-0.5"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Category Tabs */}
        <div className="flex gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
          {['All', ...SONG_CATEGORIES].map((cat) => {
            const active = category === cat;
            const count = categoryCounts[cat] ?? 0;
            if (cat === 'Local' && count === 0) return null;
            return (
              <button
                key={cat}
                onClick={() => handleCategoryChange(cat)}
                className={`px-2.5 py-1 rounded-lg text-xs font-osd font-bold whitespace-nowrap transition-colors border ${
                  active
                    ? 'bg-yellow-400 text-black border-yellow-300'
                    : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-600'
                }`}
              >
                {cat}{' '}
                <span className={active ? 'text-black/75' : 'text-slate-500'}>
                  ({count.toLocaleString()})
                </span>
              </button>
            );
          })}
        </div>

        {/* Classic Songbook A-Z Index Tabs */}
        <div className="flex gap-1 overflow-x-auto pb-0.5">
          {LETTERS.map((l) => {
            const active = letter === l;
            return (
              <button
                key={l}
                onClick={() => handleLetterChange(l)}
                className={`min-w-[26px] px-1.5 py-0.5 rounded text-[11px] font-lcd font-bold transition-colors ${
                  active
                    ? 'bg-cyan-400 text-black'
                    : 'bg-slate-950/90 text-slate-400 hover:text-white'
                }`}
              >
                {l}
              </button>
            );
          })}
        </div>
      </div>

      {/* Binder Column Header */}
      <div className="px-3 py-1.5 bg-blue-950/80 border-b border-yellow-400/40 flex items-center justify-between text-[11px] font-osd font-bold tracking-wider text-yellow-200 uppercase shrink-0">
        <div className="flex items-center gap-3">
          <span className="w-[58px]">NO.</span>
          <span>SONG TITLE &amp; ARTIST</span>
        </div>
        <span className="text-cyan-300 font-lcd">
          {filtered.length.toLocaleString()} {filtered.length === 1 ? 'SONG' : 'SONGS'}
        </span>
      </div>

      {/* Strict Read-Only Virtualized Songbook Binder List */}
      <div
        ref={parentRef}
        className="flex-1 min-h-0 overflow-y-auto karaoke-scroll select-none"
      >
        {loading ? (
          <div className="h-full flex flex-col items-center justify-center text-slate-400 gap-2 p-6">
            <BookOpen className="w-8 h-8 text-yellow-400 animate-pulse" />
            <div className="font-osd text-sm tracking-wider">OPENING SONGBOOK...</div>
          </div>
        ) : filtered.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-slate-400 gap-2 p-6 text-center">
            <div className="font-osd text-base text-slate-300">No matching songs found</div>
            <div className="text-xs text-slate-500">
              Try clearing your search or switching category tabs
            </div>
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
                  className={`px-3 flex items-center gap-3 border-b border-slate-800/75 ${
                    isEven ? 'bg-slate-950/60' : 'bg-slate-900/45'
                  }`}
                >
                  {/* Classic Platinum Song Number Badge (Read-only binder!) */}
                  <div className="w-[62px] shrink-0 text-center py-1 rounded-md bg-blue-950/90 border border-cyan-500/40 font-lcd text-sm font-extrabold text-yellow-300 tracking-wide">
                    {song.code}
                  </div>

                  {/* Title & Artist */}
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-white truncate leading-snug">
                      {song.title}
                    </div>
                    <div className="text-xs text-slate-400 truncate flex items-center gap-1.5">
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
                    <span className="px-2 py-0.5 rounded-full bg-lime-500/20 border border-lime-400/70 text-lime-300 font-osd text-[10px] font-bold tracking-wider shrink-0">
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
