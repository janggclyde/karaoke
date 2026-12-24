import { useEffect, useMemo, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { io, type Socket } from 'socket.io-client';
import type {
  KaraokeState,
  SoundboardClip,
  TvToast,
  VoiceClip,
  WebRtcSignalMessage,
} from '../../shared/types';
import {
  CloudTvEngine,
  getSupabaseClient,
  HAS_SUPABASE,
  isCloudMode,
  resolveRoomCode,
} from './cloudEngine';
import { writeLocalOverlay, type CustomCatalogOverlay } from './catalogStore';

export interface KaraokeTransport {
  emit: (event: string, payload?: unknown, ack?: (res: unknown) => void) => void;
}

let sharedLocalSocket: Socket | null = null;

function getLocalSocket(): Socket {
  if (!sharedLocalSocket) {
    sharedLocalSocket = io(window.location.origin, {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 600,
    });
  }
  return sharedLocalSocket;
}

export function getClientSessionId(): string {
  const key = 'videoke_session_id';
  // Allow cross-protocol session handoff (e.g. HTTP :3456 -> HTTPS :3457 on Local Wi-Fi for phone mic)
  try {
    const params = new URLSearchParams(window.location.search);
    const sidFromUrl = params.get('sid')?.trim();
    if (sidFromUrl && /^sess_[a-zA-Z0-9_]{6,40}$/.test(sidFromUrl)) {
      localStorage.setItem(key, sidFromUrl);
      return sidFromUrl;
    }
  } catch {
    // ignore
  }
  let id = localStorage.getItem(key);
  if (!id) {
    id = `sess_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
    localStorage.setItem(key, id);
  }
  return id;
}

export function useKaraokeSocket(options?: {
  role?: 'tv' | 'remote' | 'host' | 'home';
  roomCodeOverride?: string;
  onVoice?: (clip: VoiceClip) => void;
  onToast?: (toast: TvToast) => void;
  onSfx?: (clip: SoundboardClip) => void;
  onCatalogUpdated?: () => void;
  onWebRtcSignal?: (msg: WebRtcSignalMessage) => void;
}) {
  const role = options?.role ?? 'remote';
  const cloud = isCloudMode();
  const [state, setState] = useState<KaraokeState | null>(null);
  const [connected, setConnected] = useState(false);
  const [roomCode, setRoomCode] = useState<string>(() => {
    if (!cloud) return '';
    if (options?.roomCodeOverride) return options.roomCodeOverride.toUpperCase();
    return resolveRoomCode(role === 'tv' || role === 'home');
  });

  // Update roomCode if caller changes override (e.g. user enters room code on /host or /remote)
  useEffect(() => {
    if (cloud && options?.roomCodeOverride) {
      setRoomCode(options.roomCodeOverride.toUpperCase());
    }
  }, [cloud, options?.roomCodeOverride]);

  const handlersRef = useRef(options);
  handlersRef.current = options;

  const tvEngineRef = useRef<CloudTvEngine | null>(null);
  const clientChannelRef = useRef<RealtimeChannel | null>(null);
  const clientBcRef = useRef<BroadcastChannel | null>(null);
  const pendingAcksRef = useRef(new Map<string, (res: unknown) => void>());

  useEffect(() => {
    // === MODE 1: LOCAL PC SERVER (Express + Socket.IO + SQLite) ===
    if (!cloud) {
      const socket = getLocalSocket();
      const handleConnect = () => setConnected(true);
      const handleDisconnect = () => setConnected(false);
      const handleState = (next: KaraokeState) => setState(next);
      const handleVoice = (p: { clip: VoiceClip }) => handlersRef.current?.onVoice?.(p.clip);
      const handleToast = (t: TvToast) => handlersRef.current?.onToast?.(t);
      const handleSfx = (p: { clip: SoundboardClip }) => handlersRef.current?.onSfx?.(p.clip);
      const handleCatalog = () => handlersRef.current?.onCatalogUpdated?.();
      const handleWebRtc = (msg: WebRtcSignalMessage) =>
        handlersRef.current?.onWebRtcSignal?.(msg);

      socket.on('connect', handleConnect);
      socket.on('disconnect', handleDisconnect);
      socket.on('state:update', handleState);
      socket.on('tv:voice', handleVoice);
      socket.on('tv:toast', handleToast);
      socket.on('tv:sfx', handleSfx);
      socket.on('catalog:updated', handleCatalog);
      socket.on('webrtc:signal', handleWebRtc);

      if (socket.connected) setConnected(true);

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
        socket.off('webrtc:signal', handleWebRtc);
      };
    }

    // === MODE 2: CLOUD MODE (Vercel + Supabase Realtime) ===
    if (!roomCode) {
      setConnected(false);
      return;
    }

    // TV Role runs the authoritative CloudTvEngine directly
    if (role === 'tv') {
      // Ensure URL displays ?room=XXXX so it's easy to share or bookmark
      const url = new URL(window.location.href);
      if (url.searchParams.get('room') !== roomCode) {
        url.searchParams.set('room', roomCode);
        window.history.replaceState({}, '', url.toString());
      }

      const engine = new CloudTvEngine(roomCode, {
        onState: (next) => setState(next),
        onVoice: (clip) => handlersRef.current?.onVoice?.(clip),
        onToast: (toast) => handlersRef.current?.onToast?.(toast),
        onSfx: (clip) => handlersRef.current?.onSfx?.(clip),
        onConnectedChange: (ok) => setConnected(ok),
        onCatalogUpdated: () => handlersRef.current?.onCatalogUpdated?.(),
        onWebRtcSignal: (msg) => handlersRef.current?.onWebRtcSignal?.(msg),
      });
      tvEngineRef.current = engine;

      return () => {
        engine.destroy();
        tvEngineRef.current = null;
      };
    }

    // Remote / Host / Home roles connect to the TV's Supabase Realtime channel
    const handleWireEvent = (event: string, payload: unknown) => {
      if (event === 'state:update' && payload) {
        setState(payload as KaraokeState);
      } else if (event === 'catalog:overlay' && payload) {
        writeLocalOverlay(payload as CustomCatalogOverlay);
        handlersRef.current?.onCatalogUpdated?.();
      } else if (event === 'ack:response' && payload) {
        const { reqId, response } = payload as { reqId?: string; response?: unknown };
        if (reqId && pendingAcksRef.current.has(reqId)) {
          const cb = pendingAcksRef.current.get(reqId)!;
          pendingAcksRef.current.delete(reqId);
          cb(response);
        }
      } else if (event === 'webrtc:signal' && payload) {
        const msg = payload as WebRtcSignalMessage;
        if (msg.target === 'phone') {
          handlersRef.current?.onWebRtcSignal?.(msg);
        }
      }
    };

    if (typeof BroadcastChannel !== 'undefined') {
      const bc = new BroadcastChannel(`karaoke-room:${roomCode}`);
      bc.onmessage = (ev) => {
        const msg = ev.data as { event?: string; payload?: unknown };
        if (msg?.event) handleWireEvent(msg.event, msg.payload);
      };
      bc.postMessage({ event: 'client:sync', payload: {} });
      clientBcRef.current = bc;
    }

    const sb = getSupabaseClient();
    let syncTimer: number | null = null;

    if (sb) {
      const ch = sb.channel(`karaoke-room:${roomCode}`, {
        config: { broadcast: { self: false } },
      });

      ch.on('broadcast', { event: 'state:update' }, ({ payload }) =>
        handleWireEvent('state:update', payload)
      );
      ch.on('broadcast', { event: 'catalog:overlay' }, ({ payload }) =>
        handleWireEvent('catalog:overlay', payload)
      );
      ch.on('broadcast', { event: 'ack:response' }, ({ payload }) =>
        handleWireEvent('ack:response', payload)
      );
      ch.on('broadcast', { event: 'webrtc:signal' }, ({ payload }) =>
        handleWireEvent('webrtc:signal', payload)
      );

      ch.subscribe((status) => {
        const ok = status === 'SUBSCRIBED';
        setConnected(ok);
        if (ok) {
          void ch.send({ type: 'broadcast', event: 'client:sync', payload: {} });
          syncTimer = window.setInterval(() => {
            void ch.send({ type: 'broadcast', event: 'client:sync', payload: {} });
          }, 3000);
        }
      });

      clientChannelRef.current = ch;
    } else {
      setConnected(false);
    }

    return () => {
      if (syncTimer) clearInterval(syncTimer);
      if (clientBcRef.current) {
        clientBcRef.current.close();
        clientBcRef.current = null;
      }
      if (clientChannelRef.current) {
        if (sb) void sb.removeChannel(clientChannelRef.current);
        clientChannelRef.current = null;
      }
    };
  }, [cloud, role, roomCode]);

  const transport: KaraokeTransport = useMemo(
    () => ({
      emit: (event: string, payload?: unknown, ack?: (res: unknown) => void) => {
        if (!cloud) {
          const sock = getLocalSocket();
          if (ack) sock.emit(event, payload, ack);
          else sock.emit(event, payload);
          return;
        }

        if (role === 'tv' && tvEngineRef.current) {
          tvEngineRef.current.handleIncoming(event, payload, ack);
          return;
        }

        // Remote / Host -> broadcast to TV over Supabase Realtime + local BroadcastChannel
        const body =
          payload && typeof payload === 'object'
            ? { ...(payload as Record<string, unknown>) }
            : {};

        if (ack) {
          const reqId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
          body.reqId = reqId;
          pendingAcksRef.current.set(reqId, ack);
          window.setTimeout(() => {
            if (pendingAcksRef.current.has(reqId)) {
              pendingAcksRef.current.delete(reqId);
              ack({
                ok: false,
                message: 'TV screen not responding — make sure /tv is open for this room!',
              });
            }
          }, 5000);
        }

        if (clientBcRef.current) {
          try {
            clientBcRef.current.postMessage({ event, payload: body });
          } catch {
            // ignore
          }
        }
        if (clientChannelRef.current) {
          void clientChannelRef.current.send({ type: 'broadcast', event, payload: body });
        }
      },
    }),
    [cloud, role]
  );

  return {
    socket: transport,
    state,
    connected,
    cloudMode: cloud,
    hasSupabase: HAS_SUPABASE,
    roomCode,
    setRoomCode,
  };
}
