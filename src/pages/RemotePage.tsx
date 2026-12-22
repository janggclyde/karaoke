import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Disc3, ListMusic, User, Wifi, WifiOff } from 'lucide-react';
import type { ReserveResponse, Song } from '../../shared/types';
import { getClientSessionId, useKaraokeSocket } from '../lib/socket';
import { NumberKeypad } from '../components/remote/NumberKeypad';
import { QueueSheet } from '../components/remote/QueueSheet';
import { SongbookList } from '../components/remote/SongbookList';

export function RemotePage() {
  const [songs, setSongs] = useState<Song[]>([]);
  const [categoryCounts, setCategoryCounts] = useState<Record<string, number>>({});
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [activeTab, setActiveTab] = useState<'songbook' | 'queue'>('songbook');
  const [digits, setDigits] = useState('');
  const [singerName, setSingerName] = useState(() => localStorage.getItem('videoke_singer') ?? '');
  const [editingName, setEditingName] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const sessionIdRef = useRef(getClientSessionId());
  const feedbackTimerRef = useRef<number | null>(null);

  const loadCatalog = useCallback(() => {
    fetch('/api/songs/catalog')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { songs?: Song[]; categoryCounts?: Record<string, number> } | null) => {
        if (data?.songs) {
          setSongs(data.songs);
          setCategoryCounts(data.categoryCounts ?? {});
        }
      })
      .catch(() => {})
      .finally(() => setLoadingCatalog(false));
  }, []);

  const { socket, state, connected } = useKaraokeSocket({
    onCatalogUpdated: loadCatalog,
  });

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  // Fast O(1) song lookup map by code for instant LCD readout as user punches digits!
  const songByCode = useMemo(() => {
    const map = new Map<string, Song>();
    for (const s of songs) {
      map.set(s.code, s);
    }
    return map;
  }, [songs]);

  const matchedSong = useMemo(() => {
    if (!digits) return null;
    return songByCode.get(digits) ?? songByCode.get(digits.padStart(5, '0')) ?? null;
  }, [digits, songByCode]);

  const queuedCodes = useMemo(() => {
    const set = new Set<string>();
    if (state?.queue) {
      for (const q of state.queue) set.add(q.song.code);
    }
    return set;
  }, [state?.queue]);

  const showFeedback = (type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = window.setTimeout(() => setFeedback(null), 3200);
  };

  const handleDigit = (d: string) => {
    setFeedback(null);
    setDigits((prev) => (prev.length >= 5 ? d : prev + d));
    // Immediately triggers live Classic Platinum English Female Voiceover on the TV!
    socket.emit('keypad:press', { key: d, sessionId: sessionIdRef.current });
  };

  const handleDelete = () => {
    setFeedback(null);
    setDigits((prev) => prev.slice(0, -1));
    socket.emit('keypad:press', { key: 'DEL', sessionId: sessionIdRef.current });
  };

  const handleClear = () => {
    setFeedback(null);
    setDigits('');
    socket.emit('keypad:press', { key: 'CLEAR', sessionId: sessionIdRef.current });
  };

  const handleReserve = () => {
    if (!digits || submitting) return;
    setSubmitting(true);
    const codeToReserve = digits;
    socket.emit(
      'queue:reserve',
      {
        code: codeToReserve,
        singerName: singerName.trim(),
        sessionId: sessionIdRef.current,
      },
      (res: ReserveResponse) => {
        setSubmitting(false);
        setDigits('');
        if (res?.ok) {
          showFeedback('ok', `✓ RESERVED ${res.song?.code}: ${res.song?.title}`);
        } else {
          showFeedback('err', res?.message || 'Could not reserve song');
        }
      }
    );
  };

  const saveSingerName = (val: string) => {
    const clean = val.slice(0, 24);
    setSingerName(clean);
    localStorage.setItem('videoke_singer', clean);
  };

  return (
    <div className="h-[100dvh] w-full max-w-xl mx-auto flex flex-col bg-[#070b14] text-white overflow-hidden">
      {/* Compact Classic Platinum Header */}
      <header className="px-3 py-2 bg-gradient-to-r from-blue-950 via-slate-900 to-blue-950 border-b border-yellow-400/50 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Disc3 className="w-6 h-6 text-yellow-300 shrink-0 animate-[spin_8s_linear_infinite]" />
          <div className="min-w-0">
            <div className="font-osd text-base font-bold text-yellow-300 tracking-wider leading-none truncate">
              PLATINUM SONGBOOK
            </div>
            <div className="flex items-center gap-1.5 text-[10px] text-slate-300 mt-0.5">
              {connected ? (
                <span className="inline-flex items-center gap-1 text-lime-300">
                  <Wifi className="w-3 h-3" /> Connected to TV
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-rose-400">
                  <WifiOff className="w-3 h-3" /> Reconnecting...
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Optional Singer Name Pill */}
        <button
          type="button"
          onClick={() => setEditingName((v) => !v)}
          className="px-2.5 py-1.5 rounded-full bg-slate-950/80 border border-cyan-400/50 text-xs font-semibold text-cyan-200 flex items-center gap-1.5 max-w-[145px] shrink-0"
        >
          <User className="w-3.5 h-3.5 text-yellow-300 shrink-0" />
          <span className="truncate">{singerName.trim() || 'Add Name'}</span>
        </button>
      </header>

      {/* Optional Name Editor Bar */}
      {editingName && (
        <div className="px-3 py-2 bg-slate-900 border-b border-cyan-500/40 flex items-center gap-2 shrink-0">
          <input
            type="text"
            value={singerName}
            onChange={(e) => saveSingerName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && setEditingName(false)}
            placeholder="Your nickname (optional, e.g. Tito Boy)"
            autoFocus
            className="flex-1 px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white focus:border-yellow-400 outline-none"
          />
          <button
            type="button"
            onClick={() => setEditingName(false)}
            className="px-3 py-1.5 rounded-lg bg-yellow-400 text-black font-osd font-bold text-xs"
          >
            DONE
          </button>
        </div>
      )}

      {/* Switcher: Songbook Binder vs Queue View */}
      <div className="grid grid-cols-2 bg-slate-950 border-b border-slate-800 shrink-0">
        <button
          type="button"
          onClick={() => setActiveTab('songbook')}
          className={`py-2 font-osd text-xs font-bold tracking-widest uppercase flex items-center justify-center gap-1.5 border-b-2 transition-colors ${
            activeTab === 'songbook'
              ? 'border-yellow-400 text-yellow-300 bg-blue-950/40'
              : 'border-transparent text-slate-400'
          }`}
        >
          <BookOpen className="w-4 h-4" />
          SONGBOOK ({songs.length.toLocaleString()})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('queue')}
          className={`py-2 font-osd text-xs font-bold tracking-widest uppercase flex items-center justify-center gap-1.5 border-b-2 transition-colors ${
            activeTab === 'queue'
              ? 'border-cyan-400 text-cyan-300 bg-blue-950/40'
              : 'border-transparent text-slate-400'
          }`}
        >
          <ListMusic className="w-4 h-4" />
          QUEUE ({state?.queue.length ?? 0})
        </button>
      </div>

      {/* TOP HALF: Scrollable Read-Only Songbook Binder OR Queue Viewer */}
      <div className="flex-1 min-h-0">
        {activeTab === 'songbook' ? (
          <SongbookList
            songs={songs}
            categoryCounts={categoryCounts}
            queuedCodes={queuedCodes}
            currentCode={state?.currentItem?.song.code ?? null}
            loading={loadingCatalog}
          />
        ) : (
          <QueueSheet state={state} />
        )}
      </div>

      {/* BOTTOM HALF: Docked Classic Physical-Style Number Keypad */}
      <NumberKeypad
        digits={digits}
        matchedSong={matchedSong}
        feedback={feedback}
        submitting={submitting}
        onDigit={handleDigit}
        onDelete={handleDelete}
        onClear={handleClear}
        onReserve={handleReserve}
      />
    </div>
  );
}
