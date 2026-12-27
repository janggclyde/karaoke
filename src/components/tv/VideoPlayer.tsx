import { useEffect, useRef } from 'react';
import type { QueueItem } from '../../../shared/types';

declare global {
  interface Window {
    YT?: {
      Player: new (
        el: HTMLElement | string,
        opts: Record<string, unknown>
      ) => YTPlayerInstance;
      PlayerState: {
        UNSTARTED?: number;
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
        CUED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface YTPlayerInstance {
  loadVideoById: (idOrOpts: string | { videoId: string; startSeconds?: number }, startSeconds?: number) => void;
  cueVideoById?: (id: string) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo?: () => void;
  seekTo: (sec: number, allowSeekAhead: boolean) => void;
  setVolume: (vol: number) => void;
  mute: () => void;
  unMute: () => void;
  isMuted?: () => boolean;
  getCurrentTime: () => number;
  getPlayerState: () => number;
  getIframe?: () => HTMLIFrameElement;
  destroy: () => void;
}

let ytApiPromise: Promise<void> | null = null;
function loadYouTubeApi(): Promise<void> {
  if (window.YT?.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;
  ytApiPromise = new Promise<void>((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve();
    };
    const tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(tag);
  });
  return ytApiPromise;
}

interface VideoPlayerProps {
  item: QueueItem | null;
  active: boolean;
  audioUnlocked: boolean;
  paused: boolean;
  volume: number;
  muted: boolean;
  playbackCommandSeq: number;
  lastPlaybackCommand: 'play' | 'pause' | 'replay' | null;
  onEnded: () => void;
  onYouTubeError: (songId: number, youtubeId: string, errorCode: number) => void;
}

/**
 * Persistent Fullscreen-Safe Karaoke Video Player.
 *
 * Keeps a single YouTube IFrame Player + single HTML5 <video> element alive across
 * idle -> intro -> playing -> scoring -> next queued song transitions.
 * Destroying and recreating cross-origin iframes while in Fullscreen mode causes browsers
 * to revoke transient autoplay activation on the next queued song; reusing the persistent
 * player via `loadVideoById()` preserves fullscreen autoplay indefinitely.
 */
export function VideoPlayer({
  item,
  active,
  audioUnlocked,
  paused,
  volume,
  muted,
  playbackCommandSeq,
  lastPlaybackCommand,
  onEnded,
  onYouTubeError,
}: VideoPlayerProps) {
  const ytContainerRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const ytReadyRef = useRef(false);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);

  const onEndedRef = useRef(onEnded);
  const onYtErrorRef = useRef(onYouTubeError);
  const lastSeqRef = useRef(playbackCommandSeq);
  const loadedYtKeyRef = useRef('');
  const loadedLocalKeyRef = useRef('');
  const endedQueueIdRef = useRef('');
  const forcedAutoplayMuteRef = useRef(false);
  const watchdogTimersRef = useRef<number[]>([]);

  const itemRef = useRef(item);
  const activeRef = useRef(active);
  const audioUnlockedRef = useRef(audioUnlocked);
  const pausedRef = useRef(paused);
  const volumeRef = useRef(volume);
  const mutedRef = useRef(muted);

  onEndedRef.current = onEnded;
  onYtErrorRef.current = onYouTubeError;
  itemRef.current = item;
  activeRef.current = active;
  audioUnlockedRef.current = audioUnlocked;
  pausedRef.current = paused;
  volumeRef.current = volume;
  mutedRef.current = muted;

  const isYouTube = Boolean(active && item && item.song.sourceType === 'youtube' && item.song.youtubeId);
  const isLocal = Boolean(active && item && item.song.sourceType === 'local' && item.song.localPath);
  const youtubeId = item?.song.youtubeId ?? '';
  const localUrl = item?.song.localPath ? `/media/${encodeURI(item.song.localPath)}` : '';
  const ytSongKey = isYouTube && item ? `${item.queueId}:${youtubeId}` : '';
  const localSongKey = isLocal && item ? `${item.queueId}:${localUrl}` : '';

  const clearWatchdogs = () => {
    for (const id of watchdogTimersRef.current) {
      window.clearTimeout(id);
    }
    watchdogTimersRef.current = [];
  };

  const scheduleYouTubeAutoplayWatchdogs = (expectedKey: string) => {
    clearWatchdogs();
    const checkpoints = [450, 1150, 2300];
    checkpoints.forEach((delayMs, idx) => {
      const timer = window.setTimeout(() => {
        const p = ytPlayerRef.current;
        if (!p || !ytReadyRef.current) return;
        if (loadedYtKeyRef.current !== expectedKey || !activeRef.current || pausedRef.current) {
          return;
        }
        try {
          const st = p.getPlayerState();
          // 1 = PLAYING, 3 = BUFFERING, 0 = ENDED
          if (st === 1 || st === 3 || st === 0) return;

          if (idx < checkpoints.length - 1 || audioUnlockedRef.current) {
            p.setVolume(volumeRef.current);
            if (mutedRef.current) p.mute();
            else p.unMute();
            p.playVideo();
          } else {
            // Last-resort fallback if browser blocked unmuted start prior to user unlock click
            forcedAutoplayMuteRef.current = true;
            p.mute();
            p.playVideo();
          }
        } catch {
          // ignore transient iframe state errors
        }
      }, delayMs);
      watchdogTimersRef.current.push(timer);
    });
  };

  const syncYouTubeSong = () => {
    const p = ytPlayerRef.current;
    if (!p || !ytReadyRef.current) return;

    const curItem = itemRef.current;
    const curIsYt = Boolean(
      activeRef.current && curItem && curItem.song.sourceType === 'youtube' && curItem.song.youtubeId
    );
    const curYtId = curItem?.song.youtubeId ?? '';
    const desiredKey = curIsYt && curItem ? `${curItem.queueId}:${curYtId}` : '';

    if (!desiredKey) {
      clearWatchdogs();
      if (loadedYtKeyRef.current) {
        loadedYtKeyRef.current = '';
        forcedAutoplayMuteRef.current = false;
        try {
          if (p.stopVideo) p.stopVideo();
          else p.pauseVideo();
        } catch {
          // ignore
        }
      }
      return;
    }

    if (loadedYtKeyRef.current !== desiredKey) {
      loadedYtKeyRef.current = desiredKey;
      endedQueueIdRef.current = '';
      forcedAutoplayMuteRef.current = false;
      try {
        p.setVolume(volumeRef.current);
        if (mutedRef.current) p.mute();
        else p.unMute();
        p.loadVideoById(curYtId, 0);
        if (pausedRef.current) {
          p.pauseVideo();
        } else {
          p.playVideo();
          scheduleYouTubeAutoplayWatchdogs(desiredKey);
        }
      } catch {
        // ignore
      }
    }
  };

  // Mount persistent YouTube IFrame Player ONCE for the entire TV session
  useEffect(() => {
    let cancelled = false;

    const initPersistentYouTubePlayer = async () => {
      await loadYouTubeApi();
      if (cancelled || !ytContainerRef.current || !window.YT?.Player || ytPlayerRef.current) {
        return;
      }

      const mountNode = document.createElement('div');
      mountNode.style.width = '100%';
      mountNode.style.height = '100%';
      ytContainerRef.current.innerHTML = '';
      ytContainerRef.current.appendChild(mountNode);

      const player = new window.YT.Player(mountNode, {
        width: '100%',
        height: '100%',
        playerVars: {
          autoplay: 1,
          controls: 0,
          disablekb: 1,
          fs: 0,
          iv_load_policy: 3,
          modestbranding: 1,
          playsinline: 1,
          rel: 0,
          origin: window.location.origin,
        },
        events: {
          onReady: (e: { target: YTPlayerInstance }) => {
            if (cancelled) return;
            ytReadyRef.current = true;
            try {
              const iframe = e.target.getIframe?.();
              if (iframe) {
                iframe.setAttribute(
                  'allow',
                  'autoplay; fullscreen; encrypted-media; picture-in-picture'
                );
              }
            } catch {
              // ignore
            }
            syncYouTubeSong();
          },
          onStateChange: (e: { data: number; target: YTPlayerInstance }) => {
            if (cancelled || !loadedYtKeyRef.current || !activeRef.current) return;
            const ytState = window.YT?.PlayerState;

            // If YouTube cues the video instead of auto-starting, trigger play immediately
            if (e.data === ytState?.CUED && !pausedRef.current) {
              try {
                e.target.playVideo();
              } catch {
                // ignore
              }
              return;
            }

            if (e.data === ytState?.PLAYING) {
              if (
                forcedAutoplayMuteRef.current &&
                audioUnlockedRef.current &&
                !mutedRef.current
              ) {
                forcedAutoplayMuteRef.current = false;
                try {
                  e.target.unMute();
                  e.target.setVolume(volumeRef.current);
                } catch {
                  // ignore
                }
              }
              return;
            }

            if (e.data === ytState?.ENDED) {
              const qId = itemRef.current?.queueId ?? '';
              if (qId && endedQueueIdRef.current !== qId) {
                endedQueueIdRef.current = qId;
                onEndedRef.current();
              }
            }
          },
          onError: (e: { data: number }) => {
            if (cancelled || !loadedYtKeyRef.current || !activeRef.current) return;
            const cur = itemRef.current;
            if (cur && cur.song.sourceType === 'youtube' && cur.song.youtubeId) {
              onYtErrorRef.current(cur.song.id, cur.song.youtubeId, e.data);
            }
          },
        },
      });

      ytPlayerRef.current = player;
      try {
        const iframe = player.getIframe?.();
        if (iframe) {
          iframe.setAttribute(
            'allow',
            'autoplay; fullscreen; encrypted-media; picture-in-picture'
          );
        }
      } catch {
        // ignore
      }
    };

    void initPersistentYouTubePlayer();

    return () => {
      cancelled = true;
      clearWatchdogs();
      ytReadyRef.current = false;
      loadedYtKeyRef.current = '';
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // ignore
        }
        ytPlayerRef.current = null;
      }
    };
  }, []);

  // Load or stop YouTube song whenever active song changes
  useEffect(() => {
    syncYouTubeSong();
  }, [ytSongKey]);

  // Sync play/pause, volume, mute & user audio-unlock state for YouTube
  useEffect(() => {
    const p = ytPlayerRef.current;
    if (!isYouTube || !p || !ytReadyRef.current || !loadedYtKeyRef.current) return;
    try {
      p.setVolume(volume);
      if (muted) {
        p.mute();
      } else if (audioUnlocked || !forcedAutoplayMuteRef.current) {
        forcedAutoplayMuteRef.current = false;
        p.unMute();
      }
      if (paused) {
        clearWatchdogs();
        p.pauseVideo();
      } else {
        p.playVideo();
      }
    } catch {
      // player may still be transitioning
    }
  }, [isYouTube, paused, volume, muted, audioUnlocked]);

  // Load or stop persistent Local HTML5 <video> whenever local song changes
  useEffect(() => {
    const v = localVideoRef.current;
    if (!v) return;

    if (!localSongKey || !localUrl) {
      if (loadedLocalKeyRef.current) {
        loadedLocalKeyRef.current = '';
        v.pause();
        v.removeAttribute('src');
        v.load();
      }
      return;
    }

    if (loadedLocalKeyRef.current !== localSongKey) {
      loadedLocalKeyRef.current = localSongKey;
      endedQueueIdRef.current = '';
      v.src = localUrl;
      v.volume = Math.max(0, Math.min(1, volumeRef.current / 100));
      v.muted = mutedRef.current;
      v.load();
      if (!pausedRef.current) {
        v.play().catch(() => {
          // Fallback muted start if user has not clicked unlock yet
          v.muted = true;
          v.play().catch(() => {});
        });
      }
    }
  }, [localSongKey, localUrl]);

  // Sync play/pause, volume, mute & audio-unlock for persistent Local HTML5 <video>
  useEffect(() => {
    const v = localVideoRef.current;
    if (!isLocal || !v || !loadedLocalKeyRef.current) return;
    v.volume = Math.max(0, Math.min(1, volume / 100));
    v.muted = muted;
    if (paused) {
      v.pause();
    } else {
      v.play().catch(() => {});
    }
  }, [isLocal, paused, volume, muted, audioUnlocked]);

  // Handle explicit Replay command
  useEffect(() => {
    if (playbackCommandSeq === lastSeqRef.current) return;
    lastSeqRef.current = playbackCommandSeq;
    if (lastPlaybackCommand !== 'replay' || !active) return;

    endedQueueIdRef.current = '';
    if (isYouTube && ytPlayerRef.current && ytReadyRef.current) {
      try {
        ytPlayerRef.current.seekTo(0, true);
        ytPlayerRef.current.playVideo();
      } catch {
        // ignore
      }
    } else if (isLocal && localVideoRef.current) {
      localVideoRef.current.currentTime = 0;
      localVideoRef.current.play().catch(() => {});
    }
  }, [playbackCommandSeq, lastPlaybackCommand, active, isYouTube, isLocal]);

  return (
    <div
      aria-hidden={!active}
      className={`fixed inset-0 bg-black overflow-hidden transition-opacity duration-200 ${
        active && item ? 'opacity-100 z-0' : 'opacity-0 pointer-events-none -z-10'
      }`}
    >
      <div
        ref={ytContainerRef}
        className={`w-full h-full pointer-events-none ${
          isYouTube ? 'opacity-100' : 'opacity-0'
        }`}
      />
      <video
        ref={localVideoRef}
        playsInline
        onEnded={() => {
          if (!isLocal) return;
          const qId = itemRef.current?.queueId ?? '';
          if (qId && endedQueueIdRef.current !== qId) {
            endedQueueIdRef.current = qId;
            onEndedRef.current();
          }
        }}
        className={`fixed inset-0 w-full h-full object-contain bg-black pointer-events-none ${
          isLocal ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </div>
  );
}
