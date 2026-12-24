import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Disc3, User } from 'lucide-react';
import type { ReserveResponse, Song } from '../../shared/types';
import {
  applyCatalogOverlay,
  loadStaticBaseCatalog,
  readLocalOverlay,
} from '../lib/catalogStore';
import { isCloudMode } from '../lib/cloudEngine';
import { getClientSessionId, useKaraokeSocket } from '../lib/socket';
import { NumberKeypad } from '../components/remote/NumberKeypad';
import { QueueSheet } from '../components/remote/QueueSheet';
import { SongbookList } from '../components/remote/SongbookList';

export function RemotePage() {
  const [songs, setSongs] = useState<Song[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [activeTab, setActiveTab] = useState<'songbook' | 'queue'>('songbook');
  const [digits, setDigits] = useState('');
  const [roomInput, setRoomInput] = useState('');
  const [singerName, setSingerName] = useState(() => localStorage.getItem('videoke_singer') ?? '');
  const [editingName, setEditingName] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const sessionIdRef = useRef(getClientSessionId());
  const feedbackTimerRef = useRef<number | null>(null);

  const loadCatalog = useCallback(() => {
    if (isCloudMode()) {
      loadStaticBaseCatalog()
        .then((base) => {
          const merged = applyCatalogOverlay(base, readLocalOverlay());
          setSongs(merged.songs);
        })
        .catch(() => {})
        .finally(() => setLoadingCatalog(false));
      return;
    }

    fetch('/api/songs/catalog')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { songs?: Song[] } | null) => {
        if (data?.songs) {
          setSongs(data.songs);
        }
      })
      .catch(() => {})
      .finally(() => setLoadingCatalog(false));
  }, []);

  const { socket, state, connected, cloudMode, roomCode, setRoomCode } = useKaraokeSocket({
    role: 'remote',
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
      (res: unknown) => {
        const parsed = res as ReserveResponse | undefined;
        setSubmitting(false);
        setDigits('');
        if (parsed?.ok) {
          showFeedback('ok', `✓ RESERVED ${parsed.song?.code}: ${parsed.song?.title}`);
        } else {
          showFeedback('err', parsed?.message || 'Could not reserve song');
        }
      }
    );
  };

  const saveSingerName = (val: string) => {
    const clean = val.slice(0, 24);
    setSingerName(clean);
    localStorage.setItem('videoke_singer', clean);
  };

  // In Cloud Mode, if opened manually without scanning the TV QR, ask for the 4-letter Room Code
  if (cloudMode && !roomCode) {
    return (
      <div className="h-[100dvh] bg-[#070b14] text-white flex items-center justify-center p-6">
        <div className="max-w-sm w-full glass-panel animate-fade-up border-2 border-yellow-400/70 rounded-2xl p-6 text-center space-y-4">
          <Disc3 className="w-12 h-12 text-yellow-300 mx-auto animate-[spin_7s_linear_infinite]" />
          <div>
            <h1 className="font-osd text-2xl font-bold text-gold-shimmer tracking-wider">
              JOIN KARAOKE ROOM
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              Scan the QR code on the TV screen, or enter the 4-letter Room Code shown on the TV:
            </p>
          </div>
          <input
            type="text"
            maxLength={8}
            value={roomInput}
            onChange={(e) => setRoomInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            placeholder="e.g. K7M4"
            className="w-full text-center font-lcd text-2xl font-bold tracking-[0.25em] py-2.5 rounded-xl bg-slate-950 border border-cyan-400/60 focus:border-yellow-400 focus:ring-2 focus:ring-yellow-400/20 transition-all text-yellow-300 outline-none"
          />
          <button
            type="button"
            disabled={roomInput.length < 2}
            onClick={() => {
              localStorage.setItem('videoke_cloud_room_code', roomInput);
              setRoomCode(roomInput);
            }}
            className="w-full py-3 rounded-xl bg-lime-400 hover:bg-lime-300 active:scale-[0.98] transition-all disabled:opacity-40 text-black font-osd font-extrabold tracking-wider"
          >
            OPEN SONGBOOK &amp; KEYPAD
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="h-[100dvh] w-full max-w-xl mx-auto flex flex-col bg-[#070b14] text-white overflow-hidden">
      {/* Optional Pop-down Singer Name Input (only shown when user taps the small user icon) */}
      {editingName && (
        <div className="animate-slide-down px-2.5 py-1.5 bg-slate-900/95 backdrop-blur border-b border-cyan-500/40 flex items-center gap-2 shrink-0">
          <input
            type="text"
            value={singerName}
            onChange={(e) => saveSingerName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && setEditingName(false)}
            placeholder="Your nickname (optional)"
            autoFocus
            className="flex-1 px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white focus:border-yellow-400 focus:ring-2 focus:ring-yellow-400/20 transition-all outline-none"
          />
          <button
            type="button"
            onClick={() => setEditingName(false)}
            className="px-2.5 py-1 rounded-lg bg-yellow-400 hover:bg-yellow-300 active:scale-95 transition-all text-black font-osd font-bold text-xs"
          >
            OK
          </button>
        </div>
      )}

      {/* Slim Back Bar ONLY when viewing Queue */}
      {activeTab === 'queue' && (
        <div className="animate-slide-down px-2.5 py-1.5 bg-slate-900/95 backdrop-blur border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('songbook')}
            className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 hover:border-yellow-400/60 active:scale-95 transition-all text-xs font-osd font-bold text-yellow-300 flex items-center gap-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            BACK TO SONGS ({songs.length.toLocaleString()})
          </button>
          <button
            type="button"
            onClick={() => setEditingName((v) => !v)}
            className="px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 hover:border-cyan-400/60 active:scale-95 transition-all text-xs text-cyan-200 flex items-center gap-1 max-w-[110px]"
          >
            <User className="w-3.5 h-3.5 text-yellow-300 shrink-0" />
            <span className="truncate">{singerName.trim() || 'Name'}</span>
          </button>
        </div>
      )}

      {/* TOP HALF: Maximized Songbook List (only slim search bar at top) OR Queue Viewer */}
      <div className="flex-1 min-h-0">
        {activeTab === 'songbook' ? (
          <SongbookList
            songs={songs}
            queuedCodes={queuedCodes}
            currentCode={state?.currentItem?.song.code ?? null}
            loading={loadingCatalog}
            connected={connected}
            queueCount={state?.queue.length ?? 0}
            singerName={singerName}
            onOpenQueue={() => setActiveTab('queue')}
            onToggleEditName={() => setEditingName((v) => !v)}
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
