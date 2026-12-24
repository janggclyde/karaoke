import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Disc3, Lock, Mic, MicOff, Radio, User } from 'lucide-react';
import type {
  ReserveResponse,
  Song,
  VocalTelemetry,
  WebRtcSignalMessage,
} from '../../shared/types';
import {
  applyCatalogOverlay,
  loadStaticBaseCatalog,
  readLocalOverlay,
} from '../lib/catalogStore';
import { isCloudMode } from '../lib/cloudEngine';
import { getClientSessionId, useKaraokeSocket } from '../lib/socket';
import { vocalAnalyzer } from '../lib/vocalAnalyzer';
import { PhoneWebRtcMicSender } from '../lib/webrtcMic';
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
  const [micArmed, setMicArmed] = useState(() => vocalAnalyzer.hasMicPermission());
  const [phoneMicMuted, setPhoneMicMuted] = useState(false);
  const [myMicTelemetry, setMyMicTelemetry] = useState<VocalTelemetry | null>(null);
  const [rtcStatus, setRtcStatus] = useState<'connecting' | 'live' | 'closed'>('closed');

  const sessionIdRef = useRef(getClientSessionId());
  const feedbackTimerRef = useRef<number | null>(null);
  const rtcSenderRef = useRef<PhoneWebRtcMicSender | null>(null);
  const lastMicWireAtRef = useRef(0);
  const lastReplaySeqRef = useRef(0);

  const isSecure = typeof window !== 'undefined' ? window.isSecureContext : true;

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

  const handleWebRtcSignal = useCallback((msg: WebRtcSignalMessage) => {
    if (rtcSenderRef.current) {
      void rtcSenderRef.current.handleSignal(msg);
    }
  }, []);

  const { socket, state, connected, cloudMode, roomCode, setRoomCode } = useKaraokeSocket({
    role: 'remote',
    onCatalogUpdated: loadCatalog,
    onWebRtcSignal: handleWebRtcSignal,
  });

  const isPhoneMicMode =
    state?.micMode === 'phone_score' || state?.micMode === 'phone_amp';
  const activeSongPhase =
    state?.phase === 'intro' || state?.phase === 'playing' || state?.phase === 'paused';
  const isMySongTurn = Boolean(
    isPhoneMicMode &&
      activeSongPhase &&
      state?.currentItem?.reservedBySessionId &&
      state.currentItem.reservedBySessionId === sessionIdRef.current
  );

  // Reset per-turn mute flag whenever a new song becomes current
  useEffect(() => {
    setPhoneMicMuted(false);
  }, [state?.currentItem?.queueId]);

  // Stream local phone Pitchy+Meyda telemetry whenever this phone's queued song is playing
  useEffect(() => {
    const unsub = vocalAnalyzer.subscribe((snap) => {
      setMyMicTelemetry(snap);
      const now = Date.now();
      if (snap.queueId && snap.source === 'phone' && now - lastMicWireAtRef.current >= 650) {
        lastMicWireAtRef.current = now;
        socket.emit('tv:mic-telemetry', snap);
      }
    });
    return () => {
      unsub();
      if (rtcSenderRef.current) {
        rtcSenderRef.current.destroy();
        rtcSenderRef.current = null;
      }
      vocalAnalyzer.release();
    };
  }, [socket]);

  // Automatically turn ON this singer's phone mic ONLY during their song, and turn OFF right after!
  useEffect(() => {
    let cancelled = false;
    const activeQueueId = state?.currentItem?.queueId ?? '';
    const isPaused = state?.phase === 'paused';
    const wantLiveAmp = state?.micMode === 'phone_amp';

    if (!isMySongTurn || !activeQueueId || phoneMicMuted || !isSecure) {
      if (rtcSenderRef.current) {
        rtcSenderRef.current.destroy();
        rtcSenderRef.current = null;
      }
      vocalAnalyzer.release();
      setMyMicTelemetry(null);
      setRtcStatus('closed');
      return;
    }

    lastMicWireAtRef.current = 0;
    void vocalAnalyzer.startForSong(activeQueueId, Boolean(isPaused), 'phone').then((ok) => {
      if (cancelled) return;
      if (ok) {
        setMicArmed(true);
        vocalAnalyzer.setPaused(Boolean(isPaused));
        const stream = vocalAnalyzer.getActiveStream();
        if (wantLiveAmp && stream) {
          if (rtcSenderRef.current) {
            rtcSenderRef.current.destroy();
          }
          rtcSenderRef.current = new PhoneWebRtcMicSender({
            queueId: activeQueueId,
            sessionId: sessionIdRef.current,
            stream,
            transport: socket,
            onStateChange: setRtcStatus,
          });
        } else if (!wantLiveAmp && rtcSenderRef.current) {
          rtcSenderRef.current.destroy();
          rtcSenderRef.current = null;
          setRtcStatus('closed');
        }
      }
    });

    return () => {
      cancelled = true;
    };
  }, [
    isMySongTurn,
    phoneMicMuted,
    isSecure,
    socket,
    state?.currentItem?.queueId,
    state?.micMode,
    state?.phase,
  ]);

  // Reset vocal accumulators if Host replays this singer's song
  useEffect(() => {
    if (!state || !isMySongTurn) return;
    if (state.playbackCommandSeq !== lastReplaySeqRef.current) {
      lastReplaySeqRef.current = state.playbackCommandSeq;
      if (state.lastPlaybackCommand === 'replay') {
        vocalAnalyzer.resetForReplay();
        const fresh = vocalAnalyzer.getTelemetry();
        if (fresh.queueId) socket.emit('tv:mic-telemetry', fresh);
      }
    }
  }, [isMySongTurn, socket, state?.playbackCommandSeq, state?.lastPlaybackCommand]);

  const jumpToLocalHttpsForMic = useCallback(() => {
    const httpsPort = state?.httpsPort ?? 3457;
    const url = new URL(window.location.href);
    url.protocol = 'https:';
    url.port = String(httpsPort);
    url.searchParams.set('sid', sessionIdRef.current);
    window.location.href = url.toString();
  }, [state?.httpsPort]);

  const handleMicPillPress = useCallback(() => {
    if (!isSecure) {
      jumpToLocalHttpsForMic();
      return;
    }
    if (isMySongTurn) {
      if (!myMicTelemetry?.micConnected && !phoneMicMuted) {
        // Retry granting permission right on tap during turn
        void vocalAnalyzer
          .startForSong(state!.currentItem!.queueId, state?.phase === 'paused', 'phone')
          .then((ok) => {
            if (ok) setMicArmed(true);
          });
      } else {
        setPhoneMicMuted((m) => !m);
      }
      return;
    }
    void vocalAnalyzer.warmUpPermission().then((ok) => {
      if (ok) {
        setMicArmed(true);
        showFeedback('ok', '🎤 Phone mic armed! It will auto-start on your song.');
      } else {
        showFeedback('err', 'Allow microphone access in browser settings');
      }
    });
  }, [
    isMySongTurn,
    isSecure,
    jumpToLocalHttpsForMic,
    myMicTelemetry?.micConnected,
    phoneMicMuted,
    state,
  ]);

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
    // Arm mobile browser mic permission seamlessly on the user's RESERVE tap gesture!
    if (isPhoneMicMode && isSecure && !micArmed) {
      void vocalAnalyzer.warmUpPermission().then((ok) => {
        if (ok) setMicArmed(true);
      });
    }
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
            showMicButton={Boolean(isPhoneMicMode)}
            micState={
              !isSecure
                ? 'needs_https'
                : isMySongTurn && !phoneMicMuted && myMicTelemetry?.micConnected
                  ? 'live'
                  : isMySongTurn && phoneMicMuted
                    ? 'muted'
                    : micArmed
                      ? 'armed'
                      : 'unarmed'
            }
            onMicButtonClick={handleMicPillPress}
            onOpenQueue={() => setActiveTab('queue')}
            onToggleEditName={() => setEditingName((v) => !v)}
          />
        ) : (
          <QueueSheet state={state} />
        )}
      </div>

      {/* AUTO-ACTIVATED SINGER MIC BAR (Only shown when YOUR reserved song is currently playing!) */}
      {isMySongTurn && state?.currentItem && (
        <div className="animate-slide-down px-3 py-2 bg-gradient-to-r from-emerald-950 via-slate-900 to-emerald-950 border-t border-lime-400/70 flex items-center justify-between gap-2 shrink-0">
          {!isSecure ? (
            <>
              <div className="text-xs text-amber-200 font-osd font-bold truncate flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-yellow-300 shrink-0" />
                <span>YOUR SONG! SWITCH TO HTTPS TO ENABLE PHONE MIC</span>
              </div>
              <button
                type="button"
                onClick={jumpToLocalHttpsForMic}
                className="px-2.5 py-1 rounded-lg bg-yellow-400 text-black font-osd font-extrabold text-xs shrink-0 active:scale-95 transition-transform"
              >
                ENABLE HTTPS MIC
              </button>
            </>
          ) : !myMicTelemetry?.micConnected && !phoneMicMuted ? (
            <>
              <div className="text-xs text-yellow-200 font-osd font-bold truncate flex items-center gap-1.5">
                <Mic className="w-4 h-4 text-lime-300 animate-pulse shrink-0" />
                <span>IT&apos;S YOUR TURN! TAP TO ACTIVATE YOUR PHONE MIC</span>
              </div>
              <button
                type="button"
                onClick={handleMicPillPress}
                className="px-3 py-1 rounded-lg bg-lime-400 text-black font-osd font-extrabold text-xs shrink-0 active:scale-95 transition-transform"
              >
                TURN ON MIC
              </button>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-osd font-extrabold tracking-wider shrink-0 ${
                    phoneMicMuted
                      ? 'bg-rose-500/25 border border-rose-400 text-rose-200'
                      : 'bg-lime-400 text-slate-950 shadow-[0_0_12px_rgba(163,230,53,0.6)]'
                  }`}
                >
                  {phoneMicMuted ? (
                    <>
                      <MicOff className="w-3 h-3" /> MUTED
                    </>
                  ) : state.micMode === 'phone_amp' ? (
                    <>
                      <Radio className="w-3 h-3 animate-pulse" />
                      {rtcStatus === 'live' ? 'LIVE TV MIC' : 'LINKING TV...'}
                    </>
                  ) : (
                    <>
                      <Mic className="w-3 h-3" /> ON AIR • SCORE
                    </>
                  )}
                </span>

                {!phoneMicMuted && myMicTelemetry && (
                  <>
                    <div className="w-16 sm:w-24 h-2 rounded-full bg-slate-800 overflow-hidden shrink-0">
                      <div
                        style={{ width: `${Math.max(5, myMicTelemetry.level)}%` }}
                        className="h-full rounded-full bg-gradient-to-r from-lime-400 to-yellow-300 transition-all duration-75"
                      />
                    </div>
                    {myMicTelemetry.note && (
                      <span className="font-lcd text-xs font-bold text-yellow-300 shrink-0">
                        ♪ {myMicTelemetry.note}
                      </span>
                    )}
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={() => setPhoneMicMuted((m) => !m)}
                className={`px-2.5 py-1 rounded-lg font-osd font-bold text-xs shrink-0 active:scale-95 transition-all ${
                  phoneMicMuted
                    ? 'bg-lime-400 text-black'
                    : 'bg-slate-800 border border-slate-600 text-slate-200'
                }`}
              >
                {phoneMicMuted ? 'UNMUTE' : 'MUTE'}
              </button>
            </>
          )}
        </div>
      )}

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
