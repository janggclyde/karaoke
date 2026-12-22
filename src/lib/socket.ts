import { useEffect, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { KaraokeState, SoundboardClip, TvToast, VoiceClip } from '../../shared/types';

let sharedSocket: Socket | null = null;

export function getSocket(): Socket {
  if (!sharedSocket) {
    sharedSocket = io(window.location.origin, {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 600,
    });
  }
  return sharedSocket;
}

export function getClientSessionId(): string {
  const key = 'videoke_session_id';
  let id = localStorage.getItem(key);
  if (!id) {
    id = `sess_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
    localStorage.setItem(key, id);
  }
  return id;
}

export function useKaraokeSocket(handlers?: {
  onVoice?: (clip: VoiceClip) => void;
  onToast?: (toast: TvToast) => void;
  onSfx?: (clip: SoundboardClip) => void;
  onCatalogUpdated?: () => void;
}) {
  const [state, setState] = useState<KaraokeState | null>(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const socket = getSocket();

    const handleConnect = () => setConnected(true);
    const handleDisconnect = () => setConnected(false);
    const handleState = (next: KaraokeState) => setState(next);
    const handleVoice = (payload: { clip: VoiceClip }) => handlers?.onVoice?.(payload.clip);
    const handleToast = (toast: TvToast) => handlers?.onToast?.(toast);
    const handleSfx = (payload: { clip: SoundboardClip }) => handlers?.onSfx?.(payload.clip);
    const handleCatalog = () => handlers?.onCatalogUpdated?.();

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('state:update', handleState);
    socket.on('tv:voice', handleVoice);
    socket.on('tv:toast', handleToast);
    socket.on('tv:sfx', handleSfx);
    socket.on('catalog:updated', handleCatalog);

    if (socket.connected) setConnected(true);

    // Hydrate immediately via HTTP in case socket takes a moment
    fetch('/api/state')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: KaraokeState | null) => {
        if (data) setState((prev) => prev ?? data);
      })
      .catch(() => {});

    return () => {
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('state:update', handleState);
      socket.off('tv:voice', handleVoice);
      socket.off('tv:toast', handleToast);
      socket.off('tv:sfx', handleSfx);
      socket.off('catalog:updated', handleCatalog);
    };
  }, []);

  return { socket: getSocket(), state, connected };
}
