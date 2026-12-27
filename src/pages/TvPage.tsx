import { useCallback, useEffect, useRef, useState } from 'react';
import { SlidersHorizontal, Volume2 } from 'lucide-react';
import type {
  SoundboardClip,
  TvToast,
  VocalTelemetry,
  VoiceClip,
  WebRtcSignalMessage,
} from '../../shared/types';
import { getClientSessionId, useKaraokeSocket } from '../lib/socket';
import { soundEngine } from '../lib/soundEngine';
import { vocalAnalyzer } from '../lib/vocalAnalyzer';
import { TvWebRtcMicReceiver } from '../lib/webrtcMic';
import { TvHostDrawer } from '../components/tv/TvHostDrawer';
import { TvIdleScreen } from '../components/tv/TvIdleScreen';
import { TvOsdOverlay } from '../components/tv/TvOsdOverlay';
import { TvScoreScreen } from '../components/tv/TvScoreScreen';
import { VideoPlayer } from '../components/tv/VideoPlayer';

export function TvPage() {
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toasts, setToasts] = useState<TvToast[]>([]);
  const [liveMic, setLiveMic] = useState<VocalTelemetry | null>(null);
  const [wirelessSpeakerLive, setWirelessSpeakerLive] = useState(false);
  const pcDigitsRef = useRef('');
  const pcSessionId = useRef(`tv_host_${getClientSessionId()}`);
  const lastMicWireAtRef = useRef(0);
  const lastMicConnectedRef = useRef(false);
  const lastReplaySeqRef = useRef(0);
  const lastMicResyncSeqRef = useRef(0);
  const rtcReceiverRef = useRef<TvWebRtcMicReceiver | null>(null);
  const socketRef = useRef<ReturnType<typeof useKaraokeSocket>['socket'] | null>(null);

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

  const handleWebRtcSignal = useCallback((msg: WebRtcSignalMessage) => {
    if (rtcReceiverRef.current && socketRef.current) {
      void rtcReceiverRef.current.handleSignal(msg, socketRef.current);
    }
  }, []);

  const { socket, state, connected, cloudMode, hasSupabase, roomCode } = useKaraokeSocket({
    role: 'tv',
    onVoice: handleVoice,
    onToast: handleToast,
    onSfx: handleSfx,
    onWebRtcSignal: handleWebRtcSignal,
  });
  socketRef.current = socket;

  // Initialize & clean up TV WebRTC wireless phone mic receiver (Mode B: phone_amp)
  useEffect(() => {
    const receiver = new TvWebRtcMicReceiver(
      (live) => setWirelessSpeakerLive(live),
      (report) => {
        socketRef.current?.emit('tv:webrtc-status', report);
      }
    );
    rtcReceiverRef.current = receiver;
    return () => {
      receiver.destroy();
      rtcReceiverRef.current = null;
    };
  }, []);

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

  // Subscribe to real-time Pitchy + Meyda vocal analyzer (~18 Hz local HUD, fast ~220ms network sync)
  useEffect(() => {
    const wireIntervalMs = cloudMode ? 260 : 220;
    const unsub = vocalAnalyzer.subscribe((snap) => {
      setLiveMic(snap);
      const now = Date.now();
      const connChanged = snap.micConnected !== lastMicConnectedRef.current;
      if (snap.queueId && (connChanged || now - lastMicWireAtRef.current >= wireIntervalMs)) {
        lastMicConnectedRef.current = snap.micConnected;
        lastMicWireAtRef.current = now;
        socket.emit('tv:mic-telemetry', snap);
      }
    });
    return () => {
      unsub();
      vocalAnalyzer.release();
    };
  }, [cloudMode, socket]);

  // Publish connected PC / Bluetooth microphone inputs to Host & auto-refresh on Bluetooth hot-plug
  useEffect(() => {
    let active = true;
    const syncDevices = async () => {
      const devices = await vocalAnalyzer.listDevices();
      if (!active) return;
      socket.emit('tv:mic-devices', {
        devices,
        selectedDeviceId: vocalAnalyzer.getSelectedDeviceId(),
      });
    };
    void syncDevices();
    const unsubDevices = vocalAnalyzer.onDevicesChanged((devices) => {
      if (!active) return;
      socket.emit('tv:mic-devices', {
        devices,
        selectedDeviceId: vocalAnalyzer.getSelectedDeviceId(),
      });
    });
    return () => {
      active = false;
      unsubDevices();
    };
  }, [socket, connected]);

  // Keep vocalAnalyzer device selection, pre-amp gain boost & Bluetooth latency synced with Host state
  useEffect(() => {
    if (!state) return;
    if (
      typeof state.selectedTvMicId === 'string' &&
      state.selectedTvMicId !== vocalAnalyzer.getSelectedDeviceId()
    ) {
      void vocalAnalyzer.selectDevice(state.selectedTvMicId);
    }
    if (
      typeof state.tvMicGain === 'number' &&
      state.tvMicGain !== vocalAnalyzer.getInputGainPercent()
    ) {
      vocalAnalyzer.setInputGainPercent(state.tvMicGain);
    }
    if (
      typeof state.btLatencyMs === 'number' &&
      state.btLatencyMs !== vocalAnalyzer.getBtLatencyMs()
    ) {
      vocalAnalyzer.setBtLatencyMs(state.btLatencyMs);
    }
  }, [state?.selectedTvMicId, state?.tvMicGain, state?.btLatencyMs]);

  // Manage real-time vocal pitch & spectral analysis lifecycle per song & MicMode (including Bluetooth Speaker + Mic & Idle Mic Test)
  useEffect(() => {
    if (!state) return;
    const activeSongPhase =
      state.phase === 'intro' || state.phase === 'playing' || state.phase === 'paused';
    const hasPhoneOwner = Boolean(state.currentItem?.reservedBySessionId);
    const isPcOrBtMicMode =
      state.micMode === 'tv_mic' || state.micMode === 'bt_speaker_mic';
    const isIdleMicTest =
      state.phase === 'idle' && Boolean(state.tvMicTesting) && isPcOrBtMicMode;

    // Use local TV/PC/Bluetooth hardware mic in 'tv_mic' or 'bt_speaker_mic' mode, during live Mic Test,
    // OR as fallback when a song has no phone session owner
    const shouldUseLocalTvMic =
      isIdleMicTest ||
      (activeSongPhase &&
        Boolean(state.currentItem) &&
        (isPcOrBtMicMode ||
          ((state.micMode === 'phone_score' || state.micMode === 'phone_amp') &&
            !hasPhoneOwner)));

    const targetProfile =
      state.micMode === 'bt_speaker_mic' ? 'bt_speaker_mic' : 'tv_mic';

    if (shouldUseLocalTvMic) {
      const targetQueueId =
        activeSongPhase && state.currentItem ? state.currentItem.queueId : '__mic_test__';
      lastMicWireAtRef.current = 0;
      void vocalAnalyzer.startForSong(
        targetQueueId,
        state.phase === 'paused',
        'tv',
        undefined,
        targetProfile
      );
      vocalAnalyzer.setPaused(state.phase === 'paused');
    } else {
      vocalAnalyzer.release();
      setLiveMic(null);
    }

    // Manage Mode B (phone_amp) WebRTC wireless mic audio receiver on TV
    if (
      state.micMode === 'phone_amp' &&
      activeSongPhase &&
      state.currentItem &&
      hasPhoneOwner
    ) {
      rtcReceiverRef.current?.prepareForSong(
        state.currentItem.queueId,
        state.currentItem.reservedBySessionId ?? null,
        socket
      );
    } else {
      rtcReceiverRef.current?.closePeer();
    }
  }, [
    socket,
    state?.micMode,
    state?.phase,
    state?.tvMicTesting,
    state?.currentItem?.queueId,
    state?.currentItem?.reservedBySessionId,
  ]);

  // Keep Mode B WebRTC TV speaker gain & classic videoke echo synced with Host & Phone Mute settings
  useEffect(() => {
    if (!state || !rtcReceiverRef.current) return;
    rtcReceiverRef.current.updateAudioSettings({
      micVolume: state.micVolume ?? 100,
      micEcho: state.micEcho ?? true,
      paused: state.phase === 'paused',
      tvMuted: state.muted,
      phoneMicMuted: state.phoneMicMuted,
    });
  }, [
    state?.micVolume,
    state?.micEcho,
    state?.phase,
    state?.muted,
    state?.phoneMicMuted,
    audioUnlocked,
  ]);

  // Force WebRTC / TV / Bluetooth mic re-handshake & device scan whenever Host clicks Re-Sync Mic
  useEffect(() => {
    if (!state) return;
    if (state.micResyncSeq !== lastMicResyncSeqRef.current) {
      lastMicResyncSeqRef.current = state.micResyncSeq;
      void vocalAnalyzer.listDevices().then((devices) => {
        socket.emit('tv:mic-devices', {
          devices,
          selectedDeviceId: vocalAnalyzer.getSelectedDeviceId(),
        });
      });
      if (state.micMode === 'phone_amp' && state.currentItem) {
        rtcReceiverRef.current?.requestResync(socket);
      } else if (
        (state.micMode === 'tv_mic' || state.micMode === 'bt_speaker_mic') &&
        (state.currentItem || state.tvMicTesting)
      ) {
        const qId = state.currentItem ? state.currentItem.queueId : '__mic_test__';
        const prof = state.micMode === 'bt_speaker_mic' ? 'bt_speaker_mic' : 'tv_mic';
        vocalAnalyzer.release();
        void vocalAnalyzer.startForSong(
          qId,
          state.phase === 'paused',
          'tv',
          undefined,
          prof
        );
      }
    }
  }, [
    socket,
    state?.micResyncSeq,
    state?.micMode,
    state?.currentItem,
    state?.phase,
    state?.tvMicTesting,
  ]);

  // Reset vocal analyzer accumulators cleanly whenever Host/TV replays the current song
  useEffect(() => {
    if (!state) return;
    if (state.playbackCommandSeq !== lastReplaySeqRef.current) {
      lastReplaySeqRef.current = state.playbackCommandSeq;
      if (state.lastPlaybackCommand === 'replay' && state.micScoringEnabled) {
        vocalAnalyzer.resetForReplay();
        const fresh = vocalAnalyzer.getTelemetry();
        if (fresh.queueId) {
          socket.emit('tv:mic-telemetry', fresh);
        }
      }
    }
  }, [
    socket,
    state?.playbackCommandSeq,
    state?.lastPlaybackCommand,
    state?.micScoringEnabled,
  ]);

  const handleSongEnded = useCallback(() => {
    const localSnap =
      state?.micScoringEnabled && state.currentItem && vocalAnalyzer.isConnected()
        ? vocalAnalyzer.finalizeSong(state.currentItem.queueId)
        : null;
    setLiveMic(null);
    rtcReceiverRef.current?.closePeer();
    socket.emit('tv:song-ended', { micTelemetry: localSnap });
  }, [socket, state?.micScoringEnabled, state?.currentItem]);

  const handleFinishWithScore = useCallback(() => {
    const localSnap =
      state?.micScoringEnabled && state.currentItem && vocalAnalyzer.isConnected()
        ? vocalAnalyzer.finalizeSong(state.currentItem.queueId)
        : null;
    setLiveMic(null);
    rtcReceiverRef.current?.closePeer();
    socket.emit('host:skip', { showScore: true, micTelemetry: localSnap });
  }, [socket, state?.micScoringEnabled, state?.currentItem]);

  const handleYouTubeError = useCallback(
    (songId: number, youtubeId: string, errorCode: number) => {
      socket.emit('tv:youtube-error', { songId, youtubeId, errorCode });
    },
    [socket]
  );

  // Classic TV Keyboard Shortcuts (including direct 0-9 numpad typing on PC!)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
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

  if (!state) {
    return (
      <div className="fixed inset-0 bg-slate-950 flex flex-col items-center justify-center text-yellow-300 font-osd text-2xl tracking-widest">
        <div className="animate-pulse">LOADING PLATINUM FAM VIDEOKE...</div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 bg-black overflow-hidden">
      {/* Persistent Fullscreen-Safe Video Player (never unmounted between songs so fullscreen autoplay never breaks) */}
      <VideoPlayer
        item={state.currentItem}
        active={
          (state.phase === 'intro' ||
            state.phase === 'playing' ||
            state.phase === 'paused') &&
          Boolean(state.currentItem)
        }
        audioUnlocked={audioUnlocked}
        paused={state.phase === 'paused'}
        volume={state.volume}
        muted={state.muted}
        playbackCommandSeq={state.playbackCommandSeq}
        lastPlaybackCommand={state.lastPlaybackCommand}
        onEnded={handleSongEnded}
        onYouTubeError={handleYouTubeError}
      />

      {/* Main Phase Renderer */}
      {state.phase === 'idle' && <TvIdleScreen state={state} roomCode={cloudMode ? roomCode : undefined} />}

      {state.phase === 'scoring' && state.lastScore && (
        <TvScoreScreen result={state.lastScore} nextItem={state.queue[0] ?? null} />
      )}

      {/* Always-on Classic Platinum OSD Overlay */}
      <TvOsdOverlay
        state={state}
        toasts={toasts}
        liveMic={state.micLive?.source === 'phone' ? state.micLive : (liveMic ?? state.micLive)}
        wirelessSpeakerLive={wirelessSpeakerLive}
      />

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
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center cursor-pointer animate-fade-in"
        >
          <div className="glass-panel border-2 border-yellow-400 rounded-3xl px-10 py-8 text-center max-w-lg mx-4 shadow-[0_0_65px_rgba(250,204,21,0.42)] hover:scale-[1.03] transition-transform duration-300 animate-fade-up">
            <div className="relative w-16 h-16 mx-auto mb-4">
              <span className="absolute inset-0 rounded-full bg-yellow-400/40 animate-ping" />
              <div className="relative w-16 h-16 rounded-full bg-gradient-to-br from-yellow-300 to-amber-500 text-black flex items-center justify-center shadow-lg">
                <Volume2 className="w-9 h-9" />
              </div>
            </div>
            <div className="font-osd text-3xl font-extrabold text-gold-shimmer tracking-wider">
              POWER ON VIDEOKE AUDIO
            </div>
            <p className="text-slate-200 mt-2 text-base">
              Click anywhere or press any key to activate TV sound, classic digit voiceover, and
              auto-playing karaoke videos!
            </p>
            <div className="mt-5 inline-block px-6 py-2.5 rounded-xl bg-gradient-to-r from-lime-400 to-emerald-400 text-black font-osd font-extrabold text-lg tracking-wider shadow-[0_0_24px_rgba(163,230,53,0.45)]">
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
