import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import { computeSynchronizedScore } from '../../shared/scoring';
import type {
  AudioInputDeviceInfo,
  HallOfFameEntry,
  KaraokeState,
  MicMode,
  QueueItem,
  ReserveResponse,
  ScoreResult,
  Song,
  SongCategory,
  SoundboardClip,
  TvToast,
  VocalTelemetry,
  VoiceClip,
  WebRtcLinkStatus,
  WebRtcSignalMessage,
} from '../../shared/types';
import {
  allocateNextCloudCode,
  applyCatalogOverlay,
  loadStaticBaseCatalog,
  readLocalOverlay,
  writeLocalOverlay,
  type CustomCatalogOverlay,
} from './catalogStore';

const DIGIT_LOCK_MS = 5000;
const INTRO_DURATION_MS = 3200;
const SCORE_DURATION_MS = 8400;
const MIC_STALE_TIMEOUT_MS = 3400;
const HOF_KEY = 'videoke_cloud_hof_v1';
const ROOM_STORAGE_KEY = 'videoke_cloud_room_code';

function isHostSessionId(sessionId?: string | null): boolean {
  if (!sessionId) return true;
  return sessionId.startsWith('host_') || sessionId.startsWith('tv_host_');
}

export const SUPABASE_URL = (import.meta.env.SUPABASE_URL ?? '').trim();
export const SUPABASE_ANON_KEY = (import.meta.env.SUPABASE_ANON_KEY ?? '').trim();

export const HAS_SUPABASE = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

export function isLocalNetworkHost(): boolean {
  const h = window.location.hostname;
  return (
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h === '::1' ||
    /^192\.168\./.test(h) ||
    /^10\./.test(h) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h)
  );
}

/**
 * Cloud mode is active whenever Supabase env vars are configured (e.g. Vercel),
 * OR whenever the site is hosted on a non-local public domain (e.g. *.vercel.app)
 * even before env vars are added.
 */
export function isCloudMode(): boolean {
  if (HAS_SUPABASE) return true;
  return !isLocalNetworkHost();
}

let supabaseSingleton: SupabaseClient | null = null;
export function getSupabaseClient(): SupabaseClient | null {
  if (!HAS_SUPABASE) return null;
  if (!supabaseSingleton) {
    supabaseSingleton = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      realtime: { params: { eventsPerSecond: 20 } },
    });
  }
  return supabaseSingleton;
}

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 4; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function resolveRoomCode(createIfMissing: boolean): string {
  const params = new URLSearchParams(window.location.search);
  const fromUrl = params.get('room')?.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (fromUrl && fromUrl.length >= 2) {
    localStorage.setItem(ROOM_STORAGE_KEY, fromUrl);
    return fromUrl;
  }
  const saved = localStorage.getItem(ROOM_STORAGE_KEY);
  if (saved) return saved;
  if (createIfMissing) {
    const fresh = generateRoomCode();
    localStorage.setItem(ROOM_STORAGE_KEY, fresh);
    return fresh;
  }
  return '';
}

function loadHof(): HallOfFameEntry[] {
  try {
    const raw = JSON.parse(localStorage.getItem(HOF_KEY) || '[]') as HallOfFameEntry[];
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function saveHof(entries: HallOfFameEntry[]): void {
  try {
    localStorage.setItem(HOF_KEY, JSON.stringify(entries.slice(0, 20)));
  } catch {
    // ignore
  }
}

export interface CloudTvCallbacks {
  onState: (state: KaraokeState) => void;
  onVoice: (clip: VoiceClip) => void;
  onToast: (toast: TvToast) => void;
  onSfx: (clip: SoundboardClip) => void;
  onConnectedChange: (connected: boolean) => void;
  onCatalogUpdated: () => void;
  onWebRtcSignal?: (msg: WebRtcSignalMessage) => void;
}

/**
 * Runs inside the `/tv` tab in Cloud Mode (Vercel + Supabase Realtime).
 * Acts as the authoritative room state engine so zero SQL tables are needed in Supabase.
 */
export class CloudTvEngine {
  readonly roomCode: string;
  private cb: CloudTvCallbacks;
  private channel: RealtimeChannel | null = null;
  private localBc: BroadcastChannel | null = null;
  private baseSongs: Song[] = [];
  private overlay: CustomCatalogOverlay = readLocalOverlay();
  private songs: Song[] = [];
  private songByCode = new Map<string, Song>();
  private state: KaraokeState;
  private introTimer: number | null = null;
  private scoreTimer: number | null = null;
  private digitClearTimer: number | null = null;
  private micWatchdogTimer: number | null = null;
  private armedSessions = new Set<string>();
  private bestSongTelemetry: VocalTelemetry | null = null;
  private failedYoutubeIds = new Map<number, Set<string>>();
  private healingSongIds = new Set<number>();
  private destroyed = false;

  constructor(roomCode: string, cb: CloudTvCallbacks) {
    this.roomCode = roomCode;
    this.cb = cb;

    const remoteUrl = `${window.location.origin}/remote?room=${encodeURIComponent(roomCode)}`;

    const validMicModes: MicMode[] = [
      'off',
      'tv_mic',
      'bt_speaker_mic',
      'phone_score',
      'phone_amp',
    ];
    const rawSavedMode = localStorage.getItem('videoke_mic_mode') as MicMode | null;
    const initialMicMode: MicMode =
      rawSavedMode && validMicModes.includes(rawSavedMode)
        ? rawSavedMode
        : localStorage.getItem('videoke_mic_score') === 'false'
          ? 'off'
          : 'phone_score';

    this.state = {
      phase: 'idle',
      currentItem: null,
      queue: [],
      lastScore: null,
      digitInput: { digits: '', sessionId: null, matchedSong: null, updatedAt: 0 },
      volume: Number(localStorage.getItem('videoke_vol') ?? 85),
      muted: false,
      qrVisibleDuringPlay: (localStorage.getItem('videoke_qr_play') ?? 'true') === 'true',
      idleBgmEnabled: (localStorage.getItem('videoke_idle_bgm') ?? 'false') === 'true',
      micScoringEnabled: initialMicMode !== 'off',
      micMode: initialMicMode,
      micVolume: Number(localStorage.getItem('videoke_mic_vol') ?? 100),
      micEcho: (localStorage.getItem('videoke_mic_echo') ?? 'true') === 'true',
      phoneMicMuted: false,
      micClaimOpen: false,
      micResyncSeq: 0,
      webrtcLink: null,
      armedMicSessions: [],
      micLive: null,
      tvMicDevices: [],
      selectedTvMicId: localStorage.getItem('videoke_mic_device_id') ?? '',
      tvMicGain: Number(localStorage.getItem('videoke_tv_mic_gain') ?? 150),
      btLatencyMs: Number(localStorage.getItem('videoke_bt_latency_ms') ?? 140),
      tvMicTesting: false,
      selectedHostIp: roomCode,
      availableIps: [],
      serverPort: 443,
      remoteUrl,
      totalSongs: 0,
      hallOfFame: loadHof(),
      backgrounds: [],
      playbackCommandSeq: 0,
      lastPlaybackCommand: null,
      songStartedAt: null,
    };

    this.micWatchdogTimer = window.setInterval(() => this.checkStaleMicTelemetry(), 1500);
    void this.init();
  }

  private checkStaleMicTelemetry(): void {
    if (this.destroyed) return;
    const live = this.state.micLive;
    if (!live || !live.micConnected) return;
    const isTestActive = this.state.phase === 'idle' && Boolean(this.state.tvMicTesting);
    if (
      !isTestActive &&
      (!this.state.currentItem || this.state.phase === 'idle' || this.state.phase === 'scoring')
    ) {
      return;
    }
    if (Date.now() - live.updatedAt > MIC_STALE_TIMEOUT_MS) {
      this.state.micLive = {
        ...live,
        micConnected: false,
        level: 0,
        pitchHz: null,
        note: null,
        clarity: 0,
        inTune: false,
        updatedAt: Date.now(),
      };
      this.broadcastState();
    }
  }

  private async init(): Promise<void> {
    try {
      this.baseSongs = await loadStaticBaseCatalog();
      this.rebuildCatalog();
    } catch (err) {
      console.error('[cloudEngine] catalog load error:', err);
    }

    if (this.destroyed) return;

    // 1. Same-browser BroadcastChannel (instant local multi-tab /tv <-> /host even offline)
    if (typeof BroadcastChannel !== 'undefined') {
      this.localBc = new BroadcastChannel(`karaoke-room:${this.roomCode}`);
      this.localBc.onmessage = (ev) => {
        const msg = ev.data as { event?: string; payload?: unknown };
        if (msg?.event) this.handleIncoming(msg.event, msg.payload);
      };
    }

    // 2. Supabase Realtime Broadcast (firewall-proof cross-device phone <-> TV <-> host)
    const sb = getSupabaseClient();
    if (sb) {
      const ch = sb.channel(`karaoke-room:${this.roomCode}`, {
        config: { broadcast: { self: false } },
      });

      const events = [
        'client:sync',
        'keypad:press',
        'queue:reserve',
        'mic:arm-status',
        'mic:set-muted',
        'mic:claim',
        'tv:webrtc-status',
        'tv:mic-devices',
        'tv:mic-telemetry',
        'host:toggle-pause',
        'host:skip',
        'host:replay',
        'host:remove-queue',
        'host:first-reserve',
        'host:move-queue',
        'host:clear-queue',
        'host:set-volume',
        'host:toggle-mute',
        'host:toggle-qr',
        'host:toggle-idle-bgm',
        'host:toggle-mic-scoring',
        'host:set-mic-mode',
        'host:select-tv-mic',
        'host:set-tv-mic-gain',
        'host:set-bt-latency',
        'host:toggle-tv-mic-test',
        'host:set-mic-volume',
        'host:toggle-mic-echo',
        'host:toggle-phone-mute',
        'host:resync-mic',
        'host:open-mic-claim',
        'webrtc:signal',
        'host:sfx',
        'host:reset-hof',
        'host:cloud-add-songs',
        'host:cloud-update-song',
        'host:cloud-delete-song',
      ];

      for (const evt of events) {
        ch.on('broadcast', { event: evt }, ({ payload }) => {
          this.handleIncoming(evt, payload);
        });
      }

      ch.subscribe((status) => {
        if (this.destroyed) return;
        const ok = status === 'SUBSCRIBED';
        this.cb.onConnectedChange(ok);
        if (ok) {
          this.broadcastState();
          this.broadcastOverlay();
        }
      });

      this.channel = ch;
    } else {
      // No Supabase env vars yet — still mark local-tab mode ready so TV screen works
      this.cb.onConnectedChange(true);
    }

    this.broadcastState();
  }

  destroy(): void {
    this.destroyed = true;
    this.clearTimers();
    if (this.digitClearTimer) clearTimeout(this.digitClearTimer);
    if (this.micWatchdogTimer) clearInterval(this.micWatchdogTimer);
    if (this.localBc) this.localBc.close();
    if (this.channel) {
      const sb = getSupabaseClient();
      if (sb) void sb.removeChannel(this.channel);
    }
  }

  private rebuildCatalog(): void {
    const { songs } = applyCatalogOverlay(this.baseSongs, this.overlay);
    this.songs = songs;
    this.songByCode.clear();
    for (const s of songs) this.songByCode.set(s.code, s);
    this.state = { ...this.state, totalSongs: songs.length };
  }

  private findSongByCode(raw: string): Song | null {
    const digits = raw.replace(/\D/g, '');
    if (!digits) return null;
    return this.songByCode.get(digits) ?? this.songByCode.get(digits.padStart(5, '0')) ?? null;
  }

  private sendWire(event: string, payload: unknown): void {
    if (this.localBc) {
      try {
        this.localBc.postMessage({ event, payload });
      } catch {
        // ignore
      }
    }
    if (this.channel) {
      void this.channel.send({ type: 'broadcast', event, payload });
    }
  }

  private broadcastState(): void {
    const snapshot: KaraokeState = {
      ...this.state,
      queue: [...this.state.queue],
      hallOfFame: [...this.state.hallOfFame],
      digitInput: { ...this.state.digitInput },
    };
    this.cb.onState(snapshot);
    this.sendWire('state:update', snapshot);
  }

  private broadcastOverlay(): void {
    this.sendWire('catalog:overlay', this.overlay);
  }

  private emitVoice(clip: VoiceClip): void {
    this.cb.onVoice(clip);
  }

  private emitToast(toast: Omit<TvToast, 'id' | 'createdAt'>): void {
    this.cb.onToast({
      ...toast,
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      createdAt: Date.now(),
    });
  }

  private clearTimers(): void {
    if (this.introTimer) {
      clearTimeout(this.introTimer);
      this.introTimer = null;
    }
    if (this.scoreTimer) {
      clearTimeout(this.scoreTimer);
      this.scoreTimer = null;
    }
  }

  private scheduleDigitAutoClear(): void {
    if (this.digitClearTimer) clearTimeout(this.digitClearTimer);
    this.digitClearTimer = window.setTimeout(() => {
      if (this.state.digitInput.digits) {
        this.state.digitInput = { digits: '', sessionId: null, matchedSong: null, updatedAt: Date.now() };
        this.broadcastState();
      }
    }, DIGIT_LOCK_MS);
  }

  handleIncoming(event: string, payload: unknown, localAck?: (res: unknown) => void): void {
    const p = (payload ?? {}) as Record<string, unknown>;

    switch (event) {
      case 'client:sync': {
        this.broadcastState();
        this.broadcastOverlay();
        break;
      }
      case 'keypad:press': {
        this.handleDigitPress(String(p.sessionId ?? 'guest'), String(p.key ?? ''));
        break;
      }
      case 'queue:reserve': {
        const res = this.reserveSong({
          code: String(p.code ?? ''),
          singerName: typeof p.singerName === 'string' ? p.singerName : '',
          sessionId: typeof p.sessionId === 'string' ? p.sessionId : undefined,
          priority: Boolean(p.priority),
        });
        if (localAck) localAck(res);
        if (typeof p.reqId === 'string') {
          this.sendWire('ack:response', { reqId: p.reqId, response: res });
        }
        break;
      }
      case 'mic:arm-status': {
        if (typeof p.sessionId === 'string') {
          this.setSessionMicArmed(p.sessionId, Boolean(p.armed));
        }
        break;
      }
      case 'mic:set-muted': {
        this.setPhoneMicMuted(
          Boolean(p.muted),
          typeof p.sessionId === 'string' ? p.sessionId : undefined
        );
        break;
      }
      case 'mic:claim': {
        const res = this.claimSongMic({
          queueId: String(p.queueId ?? ''),
          sessionId: String(p.sessionId ?? ''),
          singerName: typeof p.singerName === 'string' ? p.singerName : '',
        });
        if (localAck) localAck(res);
        if (typeof p.reqId === 'string') {
          this.sendWire('ack:response', { reqId: p.reqId, response: res });
        }
        break;
      }
      case 'tv:webrtc-status': {
        if (typeof p.queueId === 'string' && typeof p.status === 'string') {
          this.updateWebRtcStatus({
            queueId: p.queueId,
            status: p.status as WebRtcLinkStatus,
            rttMs: typeof p.rttMs === 'number' ? p.rttMs : null,
          });
        }
        break;
      }
      case 'tv:mic-devices': {
        if (Array.isArray(p.devices)) {
          this.state.tvMicDevices = (p.devices as AudioInputDeviceInfo[])
            .slice(0, 24)
            .map((d, idx) => ({
              deviceId: String(d?.deviceId ?? ''),
              label: String(d?.label || `Microphone ${idx + 1}`).slice(0, 96),
              isBluetooth: Boolean(d?.isBluetooth),
            }));
          this.broadcastState();
        }
        break;
      }
      case 'tv:mic-telemetry': {
        if (p && typeof p.queueId === 'string') {
          this.updateMicTelemetry(p as unknown as VocalTelemetry);
        }
        break;
      }
      case 'tv:song-ended': {
        this.finishCurrentSong({
          micTelemetry: (p.micTelemetry as VocalTelemetry | null | undefined) ?? null,
          micEnergy: typeof p.micEnergy === 'number' ? p.micEnergy : null,
        });
        break;
      }
      case 'tv:youtube-error': {
        void this.handleYouTubeError(
          Number(p.songId),
          String(p.youtubeId ?? ''),
          Number(p.errorCode ?? 150)
        );
        break;
      }
      case 'host:toggle-pause':
        this.togglePause();
        break;
      case 'host:skip':
        this.skipSong(Boolean(p.showScore), {
          micTelemetry: (p.micTelemetry as VocalTelemetry | null | undefined) ?? null,
          micEnergy: typeof p.micEnergy === 'number' ? p.micEnergy : null,
        });
        break;
      case 'host:replay':
        this.replaySong();
        break;
      case 'host:remove-queue':
        if (typeof p.queueId === 'string') this.removeFromQueue(p.queueId);
        break;
      case 'host:first-reserve':
        if (typeof p.queueId === 'string') this.promoteFirstReserve(p.queueId);
        break;
      case 'host:move-queue':
        if (typeof p.queueId === 'string' && (p.direction === 'up' || p.direction === 'down')) {
          this.moveQueueItem(p.queueId, p.direction);
        }
        break;
      case 'host:clear-queue':
        this.state.queue = [];
        this.broadcastState();
        break;
      case 'host:set-volume':
        if (typeof p.volume === 'number') {
          const v = Math.max(0, Math.min(100, Math.round(p.volume)));
          this.state.volume = v;
          this.state.muted = v === 0;
          localStorage.setItem('videoke_vol', String(v));
          this.broadcastState();
        }
        break;
      case 'host:toggle-mute':
        this.state.muted = !this.state.muted;
        this.broadcastState();
        break;
      case 'host:toggle-qr':
        this.state.qrVisibleDuringPlay = !this.state.qrVisibleDuringPlay;
        localStorage.setItem('videoke_qr_play', String(this.state.qrVisibleDuringPlay));
        this.broadcastState();
        break;
      case 'host:toggle-idle-bgm':
        this.state.idleBgmEnabled = !this.state.idleBgmEnabled;
        localStorage.setItem('videoke_idle_bgm', String(this.state.idleBgmEnabled));
        this.broadcastState();
        break;
      case 'host:toggle-mic-scoring': {
        const nextMode: MicMode = this.state.micMode === 'off' ? 'phone_score' : 'off';
        this.setMicMode(nextMode);
        break;
      }
      case 'host:set-mic-mode':
        if (typeof p.mode === 'string') {
          this.setMicMode(p.mode as MicMode);
        }
        break;
      case 'host:select-tv-mic': {
        const clean = typeof p.deviceId === 'string' ? p.deviceId.trim().slice(0, 160) : '';
        this.state.selectedTvMicId = clean;
        if (clean) localStorage.setItem('videoke_mic_device_id', clean);
        else localStorage.removeItem('videoke_mic_device_id');
        this.state.micResyncSeq++;
        this.broadcastState();
        break;
      }
      case 'host:set-tv-mic-gain': {
        if (typeof p.gain === 'number') {
          const clamped = Math.max(50, Math.min(300, Math.round(p.gain)));
          this.state.tvMicGain = clamped;
          localStorage.setItem('videoke_tv_mic_gain', String(clamped));
          this.broadcastState();
        }
        break;
      }
      case 'host:set-bt-latency': {
        if (typeof p.latencyMs === 'number') {
          const clamped = Math.max(0, Math.min(400, Math.round(p.latencyMs)));
          this.state.btLatencyMs = clamped;
          localStorage.setItem('videoke_bt_latency_ms', String(clamped));
          this.broadcastState();
        }
        break;
      }
      case 'host:toggle-tv-mic-test': {
        const next =
          typeof p.enabled === 'boolean' ? p.enabled : !this.state.tvMicTesting;
        this.state.tvMicTesting = next;
        if (
          next &&
          (this.state.micMode === 'off' ||
            this.state.micMode === 'phone_score' ||
            this.state.micMode === 'phone_amp')
        ) {
          this.setMicMode('bt_speaker_mic');
          break;
        }
        if (!next && this.state.phase === 'idle') {
          this.state.micLive = null;
        }
        this.broadcastState();
        break;
      }
      case 'host:set-mic-volume':
        if (typeof p.volume === 'number') {
          const v = Math.max(0, Math.min(150, Math.round(p.volume)));
          this.state.micVolume = v;
          localStorage.setItem('videoke_mic_vol', String(v));
          this.broadcastState();
        }
        break;
      case 'host:toggle-mic-echo':
        this.state.micEcho = !this.state.micEcho;
        localStorage.setItem('videoke_mic_echo', String(this.state.micEcho));
        this.broadcastState();
        break;
      case 'host:toggle-phone-mute':
        this.setPhoneMicMuted(!this.state.phoneMicMuted);
        break;
      case 'host:resync-mic':
        this.resyncMic();
        break;
      case 'host:open-mic-claim':
        this.openMicClaim();
        break;
      case 'webrtc:signal': {
        const msg = payload as WebRtcSignalMessage;
        if (msg?.queueId && msg?.signal) {
          if (msg.target === 'tv') {
            this.cb.onWebRtcSignal?.(msg);
          } else {
            this.sendWire('webrtc:signal', msg);
          }
        }
        break;
      }
      case 'host:sfx':
        if (typeof p.clip === 'string') this.cb.onSfx(p.clip as SoundboardClip);
        break;
      case 'host:reset-hof':
        this.state.hallOfFame = [];
        saveHof([]);
        this.broadcastState();
        break;
      case 'host:cloud-add-songs': {
        const items = Array.isArray(p.items)
          ? (p.items as Array<{
              youtubeId: string;
              title: string;
              artist: string;
              category: SongCategory;
              durationSec?: number;
            }>)
          : [];
        const addedSongs = this.addCloudSongs(items);
        if (typeof p.reqId === 'string') {
          this.sendWire('ack:response', {
            reqId: p.reqId,
            response: { ok: true, added: addedSongs, skipped: items.length - addedSongs.length },
          });
        }
        break;
      }
      case 'host:cloud-update-song': {
        const id = Number(p.id);
        const updates = (p.updates ?? {}) as Partial<Song>;
        this.overlay.edited[id] = { ...(this.overlay.edited[id] ?? {}), ...updates };
        writeLocalOverlay(this.overlay);
        this.rebuildCatalog();
        this.broadcastOverlay();
        this.broadcastState();
        this.cb.onCatalogUpdated();
        break;
      }
      case 'host:cloud-delete-song': {
        const id = Number(p.id);
        if (!this.overlay.deletedIds.includes(id)) {
          this.overlay.deletedIds.push(id);
        }
        writeLocalOverlay(this.overlay);
        this.rebuildCatalog();
        this.broadcastOverlay();
        this.broadcastState();
        this.cb.onCatalogUpdated();
        break;
      }
    }
  }

  private addCloudSongs(
    items: Array<{
      youtubeId: string;
      title: string;
      artist: string;
      category: SongCategory;
      durationSec?: number;
    }>
  ): Song[] {
    const existingYt = new Set(this.songs.map((s) => s.youtubeId).filter(Boolean));
    let maxId = this.songs.reduce((acc, s) => Math.max(acc, s.id), 10000);
    const created: Song[] = [];

    for (const item of items) {
      if (!item.youtubeId || existingYt.has(item.youtubeId)) continue;
      existingYt.add(item.youtubeId);
      const code = allocateNextCloudCode([...this.songs, ...created], item.category);
      const song: Song = {
        id: ++maxId,
        code,
        title: item.title || 'Untitled Karaoke',
        artist: item.artist || 'Karaoke Classic',
        category: item.category || 'English Classics',
        sourceType: 'youtube',
        youtubeId: item.youtubeId,
        localPath: null,
        durationSec: item.durationSec ?? 210,
        playCount: 0,
      };
      this.overlay.added.push(song);
      created.push(song);
    }

    if (created.length > 0) {
      writeLocalOverlay(this.overlay);
      this.rebuildCatalog();
      this.broadcastOverlay();
      this.broadcastState();
      this.cb.onCatalogUpdated();
    }
    return created;
  }

  private handleDigitPress(sessionId: string, key: string): void {
    const now = Date.now();
    const cur = this.state.digitInput;
    const isLockedByOther =
      cur.sessionId !== null &&
      cur.sessionId !== sessionId &&
      cur.digits.length > 0 &&
      now - cur.updatedAt < DIGIT_LOCK_MS;

    if (isLockedByOther) return;

    if (key === 'CLEAR') {
      this.state.digitInput = { digits: '', sessionId: null, matchedSong: null, updatedAt: now };
      if (this.digitClearTimer) clearTimeout(this.digitClearTimer);
      this.emitVoice('clear');
      this.broadcastState();
      return;
    }

    if (key === 'DEL') {
      const next = cur.sessionId === sessionId ? cur.digits.slice(0, -1) : '';
      this.state.digitInput = {
        digits: next,
        sessionId: next ? sessionId : null,
        matchedSong: next ? this.findSongByCode(next) : null,
        updatedAt: now,
      };
      if (next) this.scheduleDigitAutoClear();
      this.broadcastState();
      return;
    }

    if (/^[0-9]$/.test(key)) {
      const base = cur.sessionId === sessionId ? cur.digits : '';
      const next = base.length >= 5 ? key : base + key;
      this.state.digitInput = {
        digits: next,
        sessionId,
        matchedSong: this.findSongByCode(next),
        updatedAt: now,
      };
      this.emitVoice(key as VoiceClip);
      this.scheduleDigitAutoClear();
      this.broadcastState();
    }
  }

  private reserveSong(params: {
    code: string;
    singerName?: string;
    sessionId?: string;
    priority?: boolean;
  }): ReserveResponse {
    const cleanedCode = params.code.replace(/\D/g, '');
    if (!cleanedCode) {
      return { ok: false, reason: 'empty', message: 'Enter a song number first' };
    }

    if (!params.sessionId || this.state.digitInput.sessionId === params.sessionId) {
      this.state.digitInput = { digits: '', sessionId: null, matchedSong: null, updatedAt: Date.now() };
      if (this.digitClearTimer) clearTimeout(this.digitClearTimer);
    }

    const song = this.findSongByCode(cleanedCode);
    if (!song) {
      this.emitVoice('invalid');
      this.emitToast({
        type: 'invalid',
        code: cleanedCode.padStart(5, '0'),
        title: 'INVALID SONG NUMBER',
        subtitle: `No song found for ${cleanedCode}`,
      });
      this.broadcastState();
      return { ok: false, reason: 'invalid', message: `Invalid song number (${cleanedCode})` };
    }

    const isPlayingNow = this.state.currentItem?.song.code === song.code;
    const isInQueue = this.state.queue.some((q) => q.song.code === song.code);
    if (isPlayingNow || isInQueue) {
      this.emitVoice('already-reserved');
      this.emitToast({
        type: 'duplicate',
        code: song.code,
        title: 'ALREADY RESERVED!',
        subtitle: `${song.title} - ${song.artist}`,
      });
      this.broadcastState();
      return {
        ok: false,
        reason: 'duplicate',
        song,
        message: `${song.code} (${song.title}) is already reserved!`,
      };
    }

    const singerName = (params.singerName ?? '').trim().slice(0, 28);
    const ownerSessionId = isHostSessionId(params.sessionId) ? null : (params.sessionId ?? null);
    const queueItem: QueueItem = {
      queueId: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      song,
      singerName,
      reservedAt: Date.now(),
      priority: Boolean(params.priority),
      reservedBySessionId: ownerSessionId,
    };

    if (params.priority) this.state.queue.unshift(queueItem);
    else this.state.queue.push(queueItem);

    this.emitVoice('reserved');
    this.emitToast({
      type: 'reserved',
      code: song.code,
      title: params.priority ? 'FIRST RESERVE!' : 'SONG RESERVED!',
      subtitle: `${song.title} — ${song.artist}${singerName ? ` (${singerName})` : ''}`,
    });

    if (this.state.phase === 'idle') {
      this.startNextSong();
    } else {
      this.broadcastState();
    }

    return { ok: true, song, queueItem, message: `Reserved ${song.code}: ${song.title}` };
  }

  private startNextSong(): void {
    this.clearTimers();
    this.state.micLive = null;
    this.bestSongTelemetry = null;
    this.state.phoneMicMuted = false;
    this.state.tvMicTesting = false;
    this.state.webrtcLink = null;
    const next = this.state.queue.shift() ?? null;
    if (!next) {
      this.state.currentItem = null;
      this.state.micClaimOpen = false;
      this.state.phase = 'idle';
      this.state.songStartedAt = null;
      this.broadcastState();
      return;
    }

    const fresh = this.findSongByCode(next.song.code) ?? next.song;
    next.song = fresh;
    this.state.currentItem = next;
    this.state.micClaimOpen = !next.reservedBySessionId;
    this.state.lastScore = null;
    this.state.phase = 'intro';
    this.state.songStartedAt = Date.now();
    this.broadcastState();

    this.introTimer = window.setTimeout(() => {
      if (this.state.currentItem?.queueId === next.queueId && this.state.phase === 'intro') {
        this.state.phase = 'playing';
        this.state.songStartedAt = Date.now();
        this.broadcastState();
      }
    }, INTRO_DURATION_MS);
  }

  private setSessionMicArmed(sessionId: string, armed: boolean): void {
    if (!sessionId || isHostSessionId(sessionId)) return;
    const had = this.armedSessions.has(sessionId);
    if (armed) {
      if (this.armedSessions.size >= 50 && !had) {
        const oldest = this.armedSessions.values().next().value;
        if (oldest) this.armedSessions.delete(oldest);
      }
      this.armedSessions.add(sessionId);
    } else {
      this.armedSessions.delete(sessionId);
    }
    if (had !== armed) {
      this.state.armedMicSessions = [...this.armedSessions];
      this.broadcastState();
    }
  }

  private setPhoneMicMuted(muted: boolean, sessionId?: string): void {
    const cur = this.state.currentItem;
    if (!cur) return;
    if (
      sessionId &&
      !isHostSessionId(sessionId) &&
      cur.reservedBySessionId &&
      cur.reservedBySessionId !== sessionId
    ) {
      return;
    }
    this.state.phoneMicMuted = Boolean(muted);
    if (this.state.micLive && this.state.micLive.queueId === cur.queueId) {
      this.state.micLive = {
        ...this.state.micLive,
        muted: this.state.phoneMicMuted,
        level: this.state.phoneMicMuted ? 0 : this.state.micLive.level,
        pitchHz: this.state.phoneMicMuted ? null : this.state.micLive.pitchHz,
        note: this.state.phoneMicMuted ? null : this.state.micLive.note,
        inTune: this.state.phoneMicMuted ? false : this.state.micLive.inTune,
        updatedAt: Date.now(),
      };
    }
    this.broadcastState();
  }

  private resyncMic(): void {
    if (!this.state.currentItem && !this.state.tvMicTesting) return;
    this.state.phoneMicMuted = false;
    this.state.micResyncSeq++;
    if (this.state.micMode === 'phone_amp' && this.state.webrtcLink) {
      this.state.webrtcLink = {
        ...this.state.webrtcLink,
        status: 'reconnecting',
        updatedAt: Date.now(),
      };
    }
    this.broadcastState();
  }

  private openMicClaim(): void {
    if (!this.state.currentItem) return;
    this.state.currentItem = {
      ...this.state.currentItem,
      reservedBySessionId: null,
    };
    this.state.micClaimOpen = true;
    this.state.phoneMicMuted = false;
    this.state.micLive = null;
    this.state.webrtcLink = null;
    this.state.micResyncSeq++;
    this.emitToast({
      type: 'info',
      code: this.state.currentItem.song.code,
      title: 'PHONE MIC HANDOVER READY',
      subtitle: 'Tap "Use My Phone Mic" on any phone to sing!',
    });
    this.broadcastState();
  }

  private claimSongMic(params: {
    queueId: string;
    sessionId: string;
    singerName?: string;
  }): { ok: boolean; message: string } {
    const cleanSid = params.sessionId?.trim();
    if (!cleanSid || isHostSessionId(cleanSid)) {
      return { ok: false, message: 'Invalid phone session' };
    }
    const cleanName = (params.singerName ?? '').trim().slice(0, 28);

    if (this.state.currentItem && this.state.currentItem.queueId === params.queueId) {
      const cur = this.state.currentItem;
      const anotherPhoneLive =
        cur.reservedBySessionId &&
        cur.reservedBySessionId !== cleanSid &&
        !this.state.micClaimOpen &&
        this.state.micLive?.queueId === cur.queueId &&
        this.state.micLive?.source === 'phone' &&
        this.state.micLive?.micConnected;

      if (anotherPhoneLive) {
        return { ok: false, message: 'Another singer phone mic is already active on this song' };
      }

      this.state.currentItem = {
        ...cur,
        reservedBySessionId: cleanSid,
        singerName: cur.singerName || cleanName,
      };
      this.state.micClaimOpen = false;
      this.state.phoneMicMuted = false;
      this.state.micLive = null;
      this.state.webrtcLink = null;
      this.state.micResyncSeq++;
      this.armedSessions.add(cleanSid);
      this.state.armedMicSessions = [...this.armedSessions];

      this.emitToast({
        type: 'reserved',
        code: cur.song.code,
        title: 'PHONE MIC LINKED!',
        subtitle: `${this.state.currentItem.singerName || 'Singer'} connected to #${cur.song.code}`,
      });
      this.broadcastState();
      return { ok: true, message: 'Phone mic linked to current song!' };
    }

    const qIdx = this.state.queue.findIndex((q) => q.queueId === params.queueId);
    if (qIdx !== -1) {
      const item = this.state.queue[qIdx];
      if (item.reservedBySessionId && item.reservedBySessionId !== cleanSid) {
        return { ok: false, message: 'This queued song is already linked to another phone' };
      }
      const updatedQueue = [...this.state.queue];
      updatedQueue[qIdx] = {
        ...item,
        reservedBySessionId: cleanSid,
        singerName: item.singerName || cleanName,
      };
      this.state.queue = updatedQueue;
      this.armedSessions.add(cleanSid);
      this.state.armedMicSessions = [...this.armedSessions];
      this.broadcastState();
      return { ok: true, message: `Phone mic linked for #${item.song.code}!` };
    }

    return { ok: false, message: 'Song is no longer active' };
  }

  private updateWebRtcStatus(payload: {
    queueId: string;
    status: WebRtcLinkStatus;
    rttMs: number | null;
  }): void {
    if (!this.state.currentItem || this.state.currentItem.queueId !== payload.queueId) {
      return;
    }
    this.state.webrtcLink = {
      queueId: payload.queueId,
      status: payload.status,
      rttMs: payload.rttMs,
      updatedAt: Date.now(),
    };
    this.broadcastState();
  }

  private setMicMode(mode: MicMode): void {
    const valid: MicMode[] = ['off', 'tv_mic', 'bt_speaker_mic', 'phone_score', 'phone_amp'];
    if (!valid.includes(mode)) return;
    this.state.micMode = mode;
    this.state.micScoringEnabled = mode !== 'off';
    this.state.phoneMicMuted = false;
    if (mode !== 'tv_mic' && mode !== 'bt_speaker_mic') {
      this.state.tvMicTesting = false;
    }
    if (mode !== 'phone_amp') {
      this.state.webrtcLink = null;
    }
    if (mode === 'off' || mode === 'tv_mic' || mode === 'bt_speaker_mic') {
      this.state.micLive = null;
    }
    localStorage.setItem('videoke_mic_mode', mode);
    localStorage.setItem('videoke_mic_score', String(this.state.micScoringEnabled));
    this.broadcastState();
  }

  private updateMicTelemetry(telemetry: VocalTelemetry): void {
    if (this.state.micMode === 'off' || !this.state.micScoringEnabled) {
      return;
    }
    const isPcOrBtMode =
      this.state.micMode === 'tv_mic' || this.state.micMode === 'bt_speaker_mic';

    if (
      this.state.phase === 'idle' &&
      this.state.tvMicTesting &&
      isPcOrBtMode &&
      telemetry.queueId === '__mic_test__' &&
      telemetry.source === 'tv'
    ) {
      this.state.micLive = {
        ...telemetry,
        updatedAt: Date.now(),
      };
      this.broadcastState();
      return;
    }

    if (!this.state.currentItem) return;
    if (telemetry.queueId !== this.state.currentItem.queueId) return;
    if (this.state.phase === 'scoring' || this.state.phase === 'idle') return;

    if (isPcOrBtMode && telemetry.source === 'phone') return;
    if (this.state.micMode === 'phone_score' || this.state.micMode === 'phone_amp') {
      if (telemetry.source === 'phone' && telemetry.sessionId) {
        if (!this.state.currentItem.reservedBySessionId) {
          this.state.currentItem = {
            ...this.state.currentItem,
            reservedBySessionId: telemetry.sessionId,
          };
          this.state.micClaimOpen = false;
        } else if (this.state.currentItem.reservedBySessionId !== telemetry.sessionId) {
          return;
        }
      }
      if (
        this.state.micLive?.queueId === this.state.currentItem.queueId &&
        this.state.micLive?.source === 'phone' &&
        this.state.micLive?.micConnected &&
        telemetry.source === 'tv'
      ) {
        return;
      }
    }

    const effectiveMuted = Boolean(this.state.phoneMicMuted || telemetry.muted);
    const normalized: VocalTelemetry = {
      ...telemetry,
      muted: effectiveMuted,
      level: effectiveMuted || !telemetry.micConnected ? 0 : telemetry.level,
      pitchHz: effectiveMuted || !telemetry.micConnected ? null : telemetry.pitchHz,
      note: effectiveMuted || !telemetry.micConnected ? null : telemetry.note,
      inTune: effectiveMuted || !telemetry.micConnected ? false : telemetry.inTune,
      updatedAt: Date.now(),
    };

    if (
      normalized.micConnected &&
      normalized.elapsedSec >= 1 &&
      (!this.bestSongTelemetry ||
        this.bestSongTelemetry.queueId !== normalized.queueId ||
        normalized.voicedSec >= this.bestSongTelemetry.voicedSec)
    ) {
      this.bestSongTelemetry = { ...normalized, micConnected: true };
    }

    this.state.micLive = normalized;
    this.broadcastState();
  }

  private finishCurrentSong(options?: {
    micTelemetry?: VocalTelemetry | null;
    micEnergy?: number | null;
  }): void {
    if (!this.state.currentItem || this.state.phase === 'scoring' || this.state.phase === 'idle') {
      return;
    }
    this.clearTimers();

    const finished = this.state.currentItem;
    const directOpt =
      options?.micTelemetry?.queueId === finished.queueId && options.micTelemetry.micConnected
        ? options.micTelemetry
        : null;
    const liveCandidate =
      this.state.micLive?.queueId === finished.queueId && this.state.micLive.micConnected
        ? this.state.micLive
        : null;
    const savedBest =
      this.bestSongTelemetry?.queueId === finished.queueId ? this.bestSongTelemetry : null;
    const candidateTelemetry = directOpt ?? liveCandidate ?? savedBest;

    const { score, tier, remark, voiceClip, breakdown } = computeSynchronizedScore({
      micScoringEnabled: this.state.micScoringEnabled,
      telemetry: candidateTelemetry,
      legacyMicEnergy: options?.micEnergy ?? null,
    });

    const scoreResult: ScoreResult = {
      song: finished.song,
      singerName: finished.singerName || 'Guest Singer',
      score,
      remark,
      tier,
      timestamp: Date.now(),
      breakdown,
    };

    const newEntry: HallOfFameEntry = {
      id: Date.now(),
      songCode: finished.song.code,
      songTitle: finished.song.title,
      songArtist: finished.song.artist,
      singerName: scoreResult.singerName,
      score,
      remark,
      createdAt: Date.now(),
    };

    const nextHof = [...this.state.hallOfFame, newEntry]
      .sort((a, b) => b.score - a.score || b.createdAt - a.createdAt)
      .slice(0, 15);
    saveHof(nextHof);

    this.state.micLive = null;
    this.bestSongTelemetry = null;
    this.state.phoneMicMuted = false;
    this.state.webrtcLink = null;
    this.state.lastScore = scoreResult;
    this.state.hallOfFame = nextHof;
    this.state.phase = 'scoring';
    this.broadcastState();

    window.setTimeout(() => {
      if (this.state.phase === 'scoring' && this.state.lastScore?.timestamp === scoreResult.timestamp) {
        this.emitVoice(voiceClip);
      }
    }, 2250);

    this.scoreTimer = window.setTimeout(() => {
      if (this.state.phase === 'scoring' && this.state.lastScore?.timestamp === scoreResult.timestamp) {
        this.startNextSong();
      }
    }, SCORE_DURATION_MS);
  }

  private skipSong(
    showScore = false,
    options?: { micTelemetry?: VocalTelemetry | null; micEnergy?: number | null }
  ): void {
    if (this.state.phase === 'scoring') {
      this.startNextSong();
      return;
    }
    if (!this.state.currentItem) {
      if (this.state.queue.length > 0) this.startNextSong();
      return;
    }
    if (showScore) {
      this.finishCurrentSong(options);
    } else {
      this.emitToast({
        type: 'info',
        title: 'SKIPPING SONG',
        subtitle: this.state.queue[0]
          ? `Next: ${this.state.queue[0].song.code} — ${this.state.queue[0].song.title}`
          : 'Returning to standby',
      });
      this.startNextSong();
    }
  }

  private togglePause(): void {
    if (this.state.phase === 'playing') {
      this.state.phase = 'paused';
      this.state.lastPlaybackCommand = 'pause';
      this.state.playbackCommandSeq++;
      this.broadcastState();
    } else if (this.state.phase === 'paused') {
      this.state.phase = 'playing';
      this.state.lastPlaybackCommand = 'play';
      this.state.playbackCommandSeq++;
      this.broadcastState();
    }
  }

  private replaySong(): void {
    if (!this.state.currentItem) return;
    if (this.state.phase === 'paused') this.state.phase = 'playing';
    this.state.micLive = null;
    this.bestSongTelemetry = null;
    this.state.phoneMicMuted = false;
    this.state.lastPlaybackCommand = 'replay';
    this.state.playbackCommandSeq++;
    this.state.songStartedAt = Date.now();
    this.emitToast({
      type: 'info',
      code: this.state.currentItem.song.code,
      title: 'REPLAYING SONG',
      subtitle: this.state.currentItem.song.title,
    });
    this.broadcastState();
  }

  private removeFromQueue(queueId: string): void {
    this.state.queue = this.state.queue.filter((q) => q.queueId !== queueId);
    this.broadcastState();
  }

  private promoteFirstReserve(queueId: string): void {
    const idx = this.state.queue.findIndex((q) => q.queueId === queueId);
    if (idx <= 0) return;
    const [item] = this.state.queue.splice(idx, 1);
    item.priority = true;
    this.state.queue.unshift(item);
    this.emitToast({
      type: 'reserved',
      code: item.song.code,
      title: 'FIRST RESERVE!',
      subtitle: `${item.song.title} moved to play NEXT`,
    });
    this.broadcastState();
  }

  private moveQueueItem(queueId: string, direction: 'up' | 'down'): void {
    const idx = this.state.queue.findIndex((q) => q.queueId === queueId);
    if (idx === -1) return;
    const target = direction === 'up' ? idx - 1 : idx + 1;
    if (target < 0 || target >= this.state.queue.length) return;
    const copy = [...this.state.queue];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    this.state.queue = copy;
    this.broadcastState();
  }

  private async handleYouTubeError(
    songId: number,
    failedYoutubeId: string,
    _errorCode: number
  ): Promise<void> {
    if (!this.state.currentItem || this.state.currentItem.song.id !== songId) return;
    if (this.healingSongIds.has(songId)) return;
    this.healingSongIds.add(songId);

    try {
      const failedSet = this.failedYoutubeIds.get(songId) ?? new Set<string>();
      failedSet.add(failedYoutubeId);
      this.failedYoutubeIds.set(songId, failedSet);
      const song = this.state.currentItem.song;

      if (failedSet.size > 3) {
        this.emitToast({
          type: 'invalid',
          code: song.code,
          title: 'VIDEO UNAVAILABLE',
          subtitle: `Skipping ${song.title}...`,
        });
        window.setTimeout(() => {
          if (this.state.currentItem?.song.id === songId) this.startNextSong();
        }, 2000);
        return;
      }

      this.emitToast({
        type: 'heal',
        code: song.code,
        title: 'AUTO-HEALING VIDEO...',
        subtitle: `Finding working karaoke mirror for ${song.title}`,
      });

      const res = await fetch('/api/youtube-heal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: song.title,
          artist: song.artist,
          failedIds: Array.from(failedSet),
        }),
      });
      const data = (await res.json()) as { ok?: boolean; replacementId?: string };

      if (data?.ok && data.replacementId && this.state.currentItem?.song.id === songId) {
        this.overlay.edited[songId] = {
          ...(this.overlay.edited[songId] ?? {}),
          youtubeId: data.replacementId,
        };
        writeLocalOverlay(this.overlay);
        this.rebuildCatalog();

        this.state.currentItem = {
          ...this.state.currentItem,
          song: { ...this.state.currentItem.song, youtubeId: data.replacementId },
        };
        this.state.playbackCommandSeq++;
        this.emitToast({
          type: 'reserved',
          code: song.code,
          title: 'BACKUP FOUND!',
          subtitle: `Switched to working video for ${song.title}`,
        });
        this.broadcastOverlay();
        this.broadcastState();
        return;
      }

      this.emitToast({
        type: 'invalid',
        code: song.code,
        title: 'NO EMBED BACKUP FOUND',
        subtitle: `Skipping ${song.title}...`,
      });
      window.setTimeout(() => {
        if (this.state.currentItem?.song.id === songId) this.startNextSong();
      }, 2000);
    } catch {
      window.setTimeout(() => {
        if (this.state.currentItem?.song.id === songId) this.startNextSong();
      }, 2000);
    } finally {
      this.healingSongIds.delete(songId);
    }
  }
}
