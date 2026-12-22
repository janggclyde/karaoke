import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SlidersHorizontal, Volume2 } from 'lucide-react';
import type { SoundboardClip, TvToast, VoiceClip } from '../../shared/types';
import { parseLrc } from '../../shared/lrc';
import { getClientSessionId, useKaraokeSocket } from '../lib/socket';
import { soundEngine } from '../lib/soundEngine';
import { PlatinumLyricsOverlay } from '../components/tv/PlatinumLyricsOverlay';
import { ScenicBackdrop } from '../components/tv/ScenicBackdrop';
import { TvHostDrawer } from '../components/tv/TvHostDrawer';
import { TvIdleScreen } from '../components/tv/TvIdleScreen';
import { TvOsdOverlay } from '../components/tv/TvOsdOverlay';
import { TvScoreScreen } from '../components/tv/TvScoreScreen';
import { VideoPlayer } from '../components/tv/VideoPlayer';

export function TvPage() {
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toasts, setToasts] = useState<TvToast[]>([]);
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const pcDigitsRef = useRef('');
  const pcSessionId = useRef(`tv_host_${getClientSessionId()}`);

  const handleVoice = useCallback((clip: VoiceClip) => {
    soundEngine.enqueueVoice(clip);
  }, []);

  const handleToast = useCallback((toast: TvToast) => {
    setToasts((prev) => [...prev.slice(-2), toast]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== toast.id));
    }, 4200);
  }, []);

  const handleSfx = useCallback((clip: SoundboardClip) => {
    soundEngine.playSoundboard(clip);
  }, []);

  const { socket, state, connected, cloudMode, hasSupabase, roomCode } = useKaraokeSocket({
    role: 'tv',
    onVoice: handleVoice,
    onToast: handleToast,
    onSfx: handleSfx,
  });

  // Unlock Web Audio + preload Platinum female announcer WAV clips on first click/key
  const unlockTvAudio = useCallback(() => {
    soundEngine.unlock();
    setAudioUnlocked(true);
  }, []);

  // Manage Idle Lounge BGM cleanly
  useEffect(() => {
    if (!audioUnlocked || !state) return;
    const shouldPlayIdleBgm = state.phase === 'idle' && state.idleBgmEnabled;
    soundEngine.setIdleBgm(shouldPlayIdleBgm);
    return () => {
      soundEngine.setIdleBgm(false);
    };
  }, [audioUnlocked, state?.phase, state?.idleBgmEnabled]);

  // Manage optional PC Microphone Activity Scoring
  useEffect(() => {
    if (!state) return;
    if (state.micScoringEnabled && (state.phase === 'playing' || state.phase === 'intro')) {
      void soundEngine.startMicSampling();
    } else if (!state.micScoringEnabled) {
      soundEngine.releaseMic();
    }
  }, [state?.micScoringEnabled, state?.phase, state?.currentItem?.queueId]);

  const handleSongEnded = useCallback(() => {
    const micEnergy = state?.micScoringEnabled ? soundEngine.stopAndComputeMicEnergy() : null;
    socket.emit('tv:song-ended', { micEnergy });
  }, [socket, state?.micScoringEnabled]);

  const handleFinishWithScore = useCallback(() => {
    const micEnergy = state?.micScoringEnabled ? soundEngine.stopAndComputeMicEnergy() : null;
    socket.emit('host:skip', { showScore: true, micEnergy });
  }, [socket, state?.micScoringEnabled]);

  const handleYouTubeError = useCallback(
    (songId: number, youtubeId: string, errorCode: number) => {
      socket.emit('tv:youtube-error', { songId, youtubeId, errorCode });
    },
    [socket]
  );

  // Classic TV Keyboard Shortcuts (including direct 0-9 numpad typing on PC!)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Ignore shortcuts if typing inside Host Drawer inputs
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (!audioUnlocked) {
        unlockTvAudio();
      }

      if (e.key === 'h' || e.key === 'H') {
        e.preventDefault();
        setDrawerOpen((o) => !o);
        return;
      }
      if (e.key === 'Escape' && drawerOpen) {
        setDrawerOpen(false);
        return;
      }
      if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        if (!document.fullscreenElement) {
          document.documentElement.requestFullscreen().catch(() => {});
        } else {
          document.exitFullscreen().catch(() => {});
        }
        return;
      }
      if (e.key === ' ') {
        e.preventDefault();
        socket.emit('host:toggle-pause');
        return;
      }
      if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        socket.emit('host:skip', { showScore: false });
        return;
      }
      if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        socket.emit('host:replay');
        return;
      }
      if (e.key === 'q' || e.key === 'Q') {
        e.preventDefault();
        socket.emit('host:toggle-qr');
        return;
      }
      if (e.key === 'v' || e.key === 'V') {
        e.preventDefault();
        socket.emit('host:cycle-display-mode');
        return;
      }
      if (e.key === '[') {
        e.preventDefault();
        socket.emit('host:nudge-lyrics-offset', { deltaMs: -500 });
        return;
      }
      if (e.key === ']') {
        e.preventDefault();
        socket.emit('host:nudge-lyrics-offset', { deltaMs: 500 });
        return;
      }

      // Party Soundboard Hotkeys (F1-F4)
      if (e.key === 'F1') {
        e.preventDefault();
        socket.emit('host:sfx', { clip: 'applause' });
        return;
      }
      if (e.key === 'F2') {
        e.preventDefault();
        socket.emit('host:sfx', { clip: 'cheer' });
        return;
      }
      if (e.key === 'F3') {
        e.preventDefault();
        socket.emit('host:sfx', { clip: 'drumroll' });
        return;
      }
      if (e.key === 'F4') {
        e.preventDefault();
        socket.emit('host:sfx', { clip: 'airhorn' });
        return;
      }

      // Direct PC Keyboard / Numpad Song Entry (plays live classic digit voiceover!)
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        const next = pcDigitsRef.current.length >= 5 ? e.key : pcDigitsRef.current + e.key;
        pcDigitsRef.current = next;
        socket.emit('keypad:press', { key: e.key, sessionId: pcSessionId.current });
        return;
      }
      if (e.key === 'Backspace') {
        if (pcDigitsRef.current.length > 0) {
          e.preventDefault();
          pcDigitsRef.current = pcDigitsRef.current.slice(0, -1);
          socket.emit('keypad:press', { key: 'DEL', sessionId: pcSessionId.current });
        }
        return;
      }
      if (e.key === 'Delete') {
        if (pcDigitsRef.current.length > 0) {
          e.preventDefault();
          pcDigitsRef.current = '';
          socket.emit('keypad:press', { key: 'CLEAR', sessionId: pcSessionId.current });
        }
        return;
      }
      if (e.key === 'Enter' && pcDigitsRef.current.length > 0) {
        e.preventDefault();
        const code = pcDigitsRef.current;
        pcDigitsRef.current = '';
        socket.emit('queue:reserve', {
          code,
          singerName: '',
          sessionId: pcSessionId.current,
        });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [audioUnlocked, drawerOpen, socket, unlockTvAudio]);

  // Keep pcDigitsRef synced if server auto-cleared after 5s timeout
  useEffect(() => {
    if (state?.digitInput.sessionId !== pcSessionId.current || !state?.digitInput.digits) {
      pcDigitsRef.current = '';
    }
  }, [state?.digitInput.digits, state?.digitInput.sessionId]);

  // Reset lyric playhead on new song
  useEffect(() => {
    setCurrentTimeMs(0);
  }, [state?.currentItem?.queueId]);

  const parsedLyrics = useMemo(() => {
    const lrc = state?.activeLyrics?.lrcText;
    return lrc ? parseLrc(lrc) : [];
  }, [state?.activeLyrics?.lrcText]);

  const showScenicCustomLyrics = Boolean(
    state &&
      (state.phase === 'intro' || state.phase === 'playing' || state.phase === 'paused') &&
      state.currentItem &&
      state.displayMode !== 'video' &&
      parsedLyrics.length > 0
  );

  if (!state) {
    return (
      <div className="fixed inset-0 bg-slate-950 flex flex-col items-center justify-center text-yellow-300 font-osd text-2xl tracking-widest">
        <div className="animate-pulse">LOADING PLATINUM FAM VIDEOKE...</div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 bg-black overflow-hidden">
      {/* Main Phase Renderer */}
      {state.phase === 'idle' && <TvIdleScreen state={state} roomCode={cloudMode ? roomCode : undefined} />}

      {(state.phase === 'intro' || state.phase === 'playing' || state.phase === 'paused') &&
        state.currentItem && (
          <>
            <VideoPlayer
              item={state.currentItem}
              paused={state.phase === 'paused'}
              volume={state.volume}
              muted={state.muted}
              playbackCommandSeq={state.playbackCommandSeq}
              lastPlaybackCommand={state.lastPlaybackCommand}
              onEnded={handleSongEnded}
              onYouTubeError={handleYouTubeError}
              onTimeUpdate={setCurrentTimeMs}
            />

            {/* Classic Platinum Scenic Mode covers YouTube visuals when synced lyrics exist! */}
            {showScenicCustomLyrics && (
              <>
                <ScenicBackdrop
                  localBackgrounds={state.backgrounds}
                  customBackdropUrls={state.customBackdropUrls}
                  seedKey={state.currentItem.queueId}
                />
                {state.phase !== 'intro' && (
                  <PlatinumLyricsOverlay
                    lines={parsedLyrics}
                    currentTimeMs={currentTimeMs}
                    offsetMs={state.activeLyrics?.offsetMs ?? 0}
                    songTitle={state.currentItem.song.title}
                    songArtist={state.currentItem.song.artist}
                    lyricsSource={state.activeLyrics?.source === 'custom' ? 'custom' : 'lrclib'}
                  />
                )}
              </>
            )}
          </>
        )}

      {state.phase === 'scoring' && state.lastScore && (
        <TvScoreScreen result={state.lastScore} nextItem={state.queue[0] ?? null} />
      )}

      {/* Always-on Classic Platinum OSD Overlay */}
      <TvOsdOverlay state={state} toasts={toasts} />

      {/* Subtle Hover Host Drawer Trigger (Bottom-Left) */}
      <button
        onClick={() => {
          unlockTvAudio();
          setDrawerOpen(true);
        }}
        title="Host Controls (Press H)"
        className="fixed bottom-4 left-4 z-40 opacity-20 hover:opacity-100 transition-opacity bg-slate-950/90 border border-yellow-400/60 text-yellow-300 px-3 py-2 rounded-xl flex items-center gap-2 text-xs font-osd font-bold tracking-wider"
      >
        <SlidersHorizontal className="w-4 h-4" />
        HOST [H]
      </button>

      {/* Connection lost / Supabase setup reminder */}
      {cloudMode && !hasSupabase && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 bg-amber-950/95 border border-amber-400 text-amber-100 px-4 py-2 rounded-xl text-xs font-semibold shadow-2xl max-w-xl text-center">
          Cloud Setup Needed for Phone QR Sync: Add{' '}
          <code className="text-yellow-300">SUPABASE_URL</code> and{' '}
          <code className="text-yellow-300">SUPABASE_ANON_KEY</code> in Vercel Project
          Settings → Environment Variables, then redeploy.
        </div>
      )}

      {!connected && (!cloudMode || hasSupabase) && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 bg-rose-600 text-white px-4 py-1.5 rounded-full text-xs font-bold shadow-lg">
          {cloudMode ? 'Connecting to Cloud Realtime Room...' : 'Reconnecting to Videoke Server...'}
        </div>
      )}

      {/* One-Click Audio Unlock Overlay (Required by Chrome/Edge for voiceover & autoplay) */}
      {!audioUnlocked && (
        <div
          onClick={unlockTvAudio}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center cursor-pointer"
        >
          <div className="bg-gradient-to-b from-blue-950 to-slate-950 border-2 border-yellow-400 rounded-3xl px-10 py-8 text-center max-w-lg mx-4 shadow-[0_0_60px_rgba(250,204,21,0.4)] hover:scale-[1.02] transition-transform">
            <div className="w-16 h-16 mx-auto rounded-full bg-yellow-400 text-black flex items-center justify-center mb-4 shadow-lg">
              <Volume2 className="w-9 h-9" />
            </div>
            <div className="font-osd text-3xl font-bold text-yellow-300 osd-shadow tracking-wider">
              POWER ON VIDEOKE AUDIO
            </div>
            <p className="text-slate-200 mt-2 text-base">
              Click anywhere or press any key to activate TV sound, classic digit voiceover, and
              auto-playing karaoke videos!
            </p>
            <div className="mt-5 inline-block px-6 py-2.5 rounded-xl bg-lime-400 text-black font-osd font-bold text-lg tracking-wider shadow-lg">
              START KARAOKE TV ▶
            </div>
          </div>
        </div>
      )}

      {/* Hidden Host Drawer toggled via H key */}
      <TvHostDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        state={state}
        socket={socket}
        roomCode={cloudMode ? roomCode : undefined}
        onFinishWithScore={handleFinishWithScore}
      />
    </div>
  );
}
