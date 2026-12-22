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
  loadVideoById: (id: string) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (sec: number, allowSeekAhead: boolean) => void;
  setVolume: (vol: number) => void;
  mute: () => void;
  unMute: () => void;
  getCurrentTime: () => number;
  getPlayerState: () => number;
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
  item: QueueItem;
  paused: boolean;
  volume: number;
  muted: boolean;
  playbackCommandSeq: number;
  lastPlaybackCommand: 'play' | 'pause' | 'replay' | null;
  onEnded: () => void;
  onYouTubeError: (songId: number, youtubeId: string, errorCode: number) => void;
  onTimeUpdate?: (timeMs: number) => void;
}

export function VideoPlayer({
  item,
  paused,
  volume,
  muted,
  playbackCommandSeq,
  lastPlaybackCommand,
  onEnded,
  onYouTubeError,
  onTimeUpdate,
}: VideoPlayerProps) {
  const ytContainerRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const onEndedRef = useRef(onEnded);
  const onYtErrorRef = useRef(onYouTubeError);
  const onTimeUpdateRef = useRef(onTimeUpdate);
  const lastSeqRef = useRef(playbackCommandSeq);

  onEndedRef.current = onEnded;
  onYtErrorRef.current = onYouTubeError;
  onTimeUpdateRef.current = onTimeUpdate;

  const isYouTube = item.song.sourceType === 'youtube';
  const youtubeId = item.song.youtubeId;
  const localUrl = item.song.localPath ? `/media/${encodeURI(item.song.localPath)}` : '';

  // Mount / reload YouTube player whenever queueId or youtubeId (e.g. after auto-heal) changes
  useEffect(() => {
    if (!isYouTube || !youtubeId) return;
    let cancelled = false;

    const mountPlayer = async () => {
      await loadYouTubeApi();
      if (cancelled || !ytContainerRef.current || !window.YT?.Player) return;

      // Clear previous player cleanly
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // ignore
        }
        ytPlayerRef.current = null;
      }

      const mountNode = document.createElement('div');
      mountNode.style.width = '100%';
      mountNode.style.height = '100%';
      ytContainerRef.current.innerHTML = '';
      ytContainerRef.current.appendChild(mountNode);

      ytPlayerRef.current = new window.YT.Player(mountNode, {
        videoId: youtubeId,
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
            e.target.setVolume(volume);
            if (muted) e.target.mute();
            else e.target.unMute();
            if (!paused) e.target.playVideo();
          },
          onStateChange: (e: { data: number }) => {
            if (cancelled) return;
            if (e.data === window.YT?.PlayerState.ENDED) {
              onEndedRef.current();
            }
          },
          onError: (e: { data: number }) => {
            if (cancelled) return;
            onYtErrorRef.current(item.song.id, youtubeId, e.data);
          },
        },
      });
    };

    void mountPlayer();

    return () => {
      cancelled = true;
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // ignore
        }
        ytPlayerRef.current = null;
      }
    };
  }, [isYouTube, item.queueId, item.song.id, youtubeId]);

  // Sync play/pause & volume for YouTube
  useEffect(() => {
    const p = ytPlayerRef.current;
    if (!isYouTube || !p) return;
    try {
      p.setVolume(volume);
      if (muted) p.mute();
      else p.unMute();
      if (paused) p.pauseVideo();
      else p.playVideo();
    } catch {
      // player may still be initializing
    }
  }, [isYouTube, paused, volume, muted]);

  // Sync play/pause & volume for Local HTML5 video
  useEffect(() => {
    const v = localVideoRef.current;
    if (isYouTube || !v) return;
    v.volume = Math.max(0, Math.min(1, volume / 100));
    v.muted = muted;
    if (paused) {
      v.pause();
    } else {
      v.play().catch(() => {});
    }
  }, [isYouTube, paused, volume, muted, localUrl]);

  // Handle explicit Replay command
  useEffect(() => {
    if (playbackCommandSeq === lastSeqRef.current) return;
    lastSeqRef.current = playbackCommandSeq;
    if (lastPlaybackCommand !== 'replay') return;

    if (isYouTube && ytPlayerRef.current) {
      try {
        ytPlayerRef.current.seekTo(0, true);
        ytPlayerRef.current.playVideo();
      } catch {
        // ignore
      }
    } else if (!isYouTube && localVideoRef.current) {
      localVideoRef.current.currentTime = 0;
      localVideoRef.current.play().catch(() => {});
    }
  }, [playbackCommandSeq, lastPlaybackCommand, isYouTube]);

  // 60fps interpolated playback timestamp loop for buttery Platinum sweeping lyrics
  useEffect(() => {
    let rafId = 0;
    let lastAnchorMs = 0;
    let lastPerfMs = performance.now();
    let lastPollPerf = 0;

    const tick = (now: number) => {
      if (isYouTube) {
        const p = ytPlayerRef.current;
        if (p && typeof p.getCurrentTime === 'function') {
          const playing =
            !paused &&
            typeof p.getPlayerState === 'function' &&
            p.getPlayerState() === window.YT?.PlayerState.PLAYING;

          if (now - lastPollPerf >= 180) {
            lastPollPerf = now;
            try {
              const ytMs = (p.getCurrentTime() || 0) * 1000;
              lastAnchorMs = ytMs;
              lastPerfMs = now;
            } catch {
              // ignore while player initializing
            }
          }
          const smoothMs = playing ? lastAnchorMs + (now - lastPerfMs) : lastAnchorMs;
          onTimeUpdateRef.current?.(Math.max(0, smoothMs));
        }
      } else {
        const v = localVideoRef.current;
        if (v) {
          onTimeUpdateRef.current?.((v.currentTime || 0) * 1000);
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isYouTube, paused, item.queueId]);

  return (
    <div className="fixed inset-0 bg-black overflow-hidden">
      {isYouTube ? (
        <div ref={ytContainerRef} className="w-full h-full pointer-events-none" />
      ) : (
        <video
          key={item.queueId + localUrl}
          ref={localVideoRef}
          src={localUrl}
          autoPlay
          playsInline
          onEnded={() => onEndedRef.current()}
          className="w-full h-full object-contain bg-black"
        />
      )}
    </div>
  );
}
