import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import type {
  HallOfFameEntry,
  KaraokeState,
  QueueItem,
  ReserveResponse,
  ScoreResult,
  ScoreTier,
  Song,
  SongCategory,
  SongDisplayMode,
  SongLyricsRecord,
  SoundboardClip,
  TvToast,
  VoiceClip,
} from '../../shared/types';
import {
  allocateNextCloudCode,
  applyCatalogOverlay,
  loadStaticBaseCatalog,
  readLocalOverlay,
  writeLocalOverlay,
  type CustomCatalogOverlay,
} from './catalogStore';
import {
  deleteCloudLyrics,
  getLocalCachedLyrics,
  resolveCloudLyricsForSong,
  saveCloudLyrics,
} from './lyricsStore';

const DIGIT_LOCK_MS = 5000;
const INTRO_DURATION_MS = 3200;
const SCORE_DURATION_MS = 7800;
const HOF_KEY = 'videoke_cloud_hof_v1';
const ROOM_STORAGE_KEY = 'videoke_cloud_room_code';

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

const SCORE_REMARKS: Record<ScoreTier, string[]> = {
  superstar: [
    'CONGRATULATIONS! YOU ARE A SUPERSTAR!',
    'BRAVO! WORLD-CLASS PERFORMANCE!',
    'STANDING OVATION! PINOY SINGING CHAMPION!',
    'UNBELIEVABLE! PLATINUM GRAND WINNER!',
  ],
  great: [
    'GREAT PERFORMANCE! BRAVO!',
    'AWESOME VOICE! THE CROWD LOVES YOU!',
    'AMAZING! YOU SING LIKE A PRO!',
    'FANTASTIC! ENCORE! ENCORE!',
  ],
  good: [
    'GOOD JOB! KEEP ON SINGING!',
    'WELL DONE! THAT WAS FUN!',
    'NICE PERFORMANCE! WARMING UP!',
    'SOLID SINGING! PASS THE MIC!',
  ],
  try_again: [
    'NICE TRY! SING ANOTHER SONG!',
    'PRACTICE MAKES PERFECT! ONE MORE!',
    'GOOD EFFORT! TRY YOUR FAVORITE HIT!',
  ],
};

function computeClassicScore(micEnergy?: number | null): {
  score: number;
  tier: ScoreTier;
  remark: string;
  voiceClip: VoiceClip;
} {
  const roll = Math.random();
  let baseScore: number;
  if (roll < 0.14) baseScore = 97 + Math.floor(Math.random() * 4);
  else if (roll < 0.52) baseScore = 91 + Math.floor(Math.random() * 6);
  else if (roll < 0.88) baseScore = 84 + Math.floor(Math.random() * 7);
  else baseScore = 78 + Math.floor(Math.random() * 6);

  let finalScore = baseScore;
  if (typeof micEnergy === 'number' && !Number.isNaN(micEnergy)) {
    const micAdjusted =
      micEnergy < 10
        ? 66 + Math.floor(Math.random() * 10)
        : Math.round(baseScore * 0.55 + Math.min(100, 74 + micEnergy * 0.28) * 0.45);
    finalScore = Math.max(65, Math.min(100, micAdjusted));
  }

  let tier: ScoreTier;
  let voiceClip: VoiceClip;
  if (finalScore >= 95) {
    tier = 'superstar';
    voiceClip = 'superstar';
  } else if (finalScore >= 89) {
    tier = 'great';
    voiceClip = 'great';
  } else if (finalScore >= 82) {
    tier = 'good';
    voiceClip = 'good';
  } else {
    tier = 'try_again';
    voiceClip = 'try-again';
  }

  const list = SCORE_REMARKS[tier];
  return {
    score: finalScore,
    tier,
    remark: list[Math.floor(Math.random() * list.length)],
    voiceClip,
  };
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
  private failedYoutubeIds = new Map<number, Set<string>>();
  private healingSongIds = new Set<number>();
  private destroyed = false;

  constructor(roomCode: string, cb: CloudTvCallbacks) {
    this.roomCode = roomCode;
    this.cb = cb;

    const remoteUrl = `${window.location.origin}/remote?room=${encodeURIComponent(roomCode)}`;

    const savedCustomBgs = (() => {
      try {
        const arr = JSON.parse(localStorage.getItem('videoke_custom_bgs') || '[]');
        return Array.isArray(arr) ? arr.filter((u): u is string => typeof u === 'string') : [];
      } catch {
        return [];
      }
    })();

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
      micScoringEnabled: (localStorage.getItem('videoke_mic_score') ?? 'false') === 'true',
      selectedHostIp: roomCode,
      availableIps: [],
      serverPort: 443,
      remoteUrl,
      totalSongs: 0,
      hallOfFame: loadHof(),
      backgrounds: [],
      customBackdropUrls: savedCustomBgs,
      displayMode: (localStorage.getItem('videoke_display_mode') as SongDisplayMode) || 'auto',
      activeLyrics: null,
      playbackCommandSeq: 0,
      lastPlaybackCommand: null,
      songStartedAt: null,
    };

    void this.init();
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
        'host:sfx',
        'host:reset-hof',
        'host:set-display-mode',
        'host:cycle-display-mode',
        'host:nudge-lyrics-offset',
        'host:set-custom-backdrops',
        'host:cloud-save-lyrics',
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
      case 'tv:song-ended': {
        this.finishCurrentSong(typeof p.micEnergy === 'number' ? p.micEnergy : null);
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
        this.skipSong(Boolean(p.showScore), typeof p.micEnergy === 'number' ? p.micEnergy : null);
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
      case 'host:toggle-mic-scoring':
        this.state.micScoringEnabled = !this.state.micScoringEnabled;
        localStorage.setItem('videoke_mic_score', String(this.state.micScoringEnabled));
        this.broadcastState();
        break;
      case 'host:sfx':
        if (typeof p.clip === 'string') this.cb.onSfx(p.clip as SoundboardClip);
        break;
      case 'host:reset-hof':
        this.state.hallOfFame = [];
        saveHof([]);
        this.broadcastState();
        break;
      case 'host:set-display-mode':
        if (typeof p.mode === 'string') {
          this.state.displayMode = p.mode as SongDisplayMode;
          localStorage.setItem('videoke_display_mode', this.state.displayMode);
          this.emitToast({
            type: 'info',
            title:
              this.state.displayMode === 'video'
                ? 'DISPLAY: YOUTUBE VIDEO'
                : 'DISPLAY: CLASSIC SCENIC LYRICS',
          });
          this.broadcastState();
        }
        break;
      case 'host:cycle-display-mode': {
        const nextMode: SongDisplayMode = this.state.displayMode === 'video' ? 'auto' : 'video';
        this.state.displayMode = nextMode;
        localStorage.setItem('videoke_display_mode', nextMode);
        this.emitToast({
          type: 'info',
          title:
            nextMode === 'video'
              ? 'DISPLAY: YOUTUBE VIDEO'
              : 'DISPLAY: CLASSIC SCENIC LYRICS',
        });
        this.broadcastState();
        break;
      }
      case 'host:nudge-lyrics-offset': {
        if (this.state.currentItem && typeof p.deltaMs === 'number') {
          const songId = this.state.currentItem.song.id;
          const cur = this.state.activeLyrics ?? getLocalCachedLyrics(songId);
          const nextOffset = Math.max(-30000, Math.min(30000, (cur?.offsetMs ?? 0) + p.deltaMs));
          const updated: SongLyricsRecord = {
            songId,
            lrcText: cur?.lrcText ?? null,
            offsetMs: nextOffset,
            source: cur?.source ?? 'none',
            trackDurationSec: cur?.trackDurationSec ?? null,
          };
          this.state.activeLyrics = updated;
          void saveCloudLyrics(updated);
          const label = `${nextOffset >= 0 ? '+' : ''}${(nextOffset / 1000).toFixed(1)}s`;
          this.emitToast({
            type: 'info',
            title: `LYRICS SYNC: ${label}`,
            subtitle: 'Saved for this song',
          });
          this.broadcastState();
        }
        break;
      }
      case 'host:set-custom-backdrops': {
        if (Array.isArray(p.urls)) {
          const clean = (p.urls as unknown[])
            .map((u) => String(u).trim())
            .filter((u) => /^https?:\/\//i.test(u))
            .slice(0, 20);
          this.state.customBackdropUrls = clean;
          localStorage.setItem('videoke_custom_bgs', JSON.stringify(clean));
          this.broadcastState();
        }
        break;
      }
      case 'host:cloud-save-lyrics': {
        const songId = Number(p.songId);
        if (!songId) break;
        const lrcText = typeof p.lrcText === 'string' && p.lrcText.trim() ? p.lrcText.trim() : null;
        const offsetMs = typeof p.offsetMs === 'number' ? p.offsetMs : 0;
        const reset = Boolean(p.reset);

        if (reset) {
          void deleteCloudLyrics(songId);
          if (this.state.currentItem?.song.id === songId) {
            this.state.activeLyrics = null;
            this.broadcastState();
            void this.resolveLyricsCloud(this.state.currentItem.song, this.state.currentItem.queueId);
          }
        } else {
          const rec: SongLyricsRecord = {
            songId,
            lrcText,
            offsetMs,
            source: lrcText ? 'custom' : 'none',
          };
          void saveCloudLyrics(rec);
          if (this.state.currentItem?.song.id === songId) {
            this.state.activeLyrics = rec;
            this.broadcastState();
          }
        }
        break;
      }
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
    const queueItem: QueueItem = {
      queueId: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      song,
      singerName,
      reservedAt: Date.now(),
      priority: Boolean(params.priority),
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
    const next = this.state.queue.shift() ?? null;
    if (!next) {
      this.state.currentItem = null;
      this.state.activeLyrics = null;
      this.state.phase = 'idle';
      this.state.songStartedAt = null;
      this.broadcastState();
      return;
    }

    const fresh = this.findSongByCode(next.song.code) ?? next.song;
    next.song = fresh;
    this.state.currentItem = next;
    this.state.lastScore = null;
    this.state.activeLyrics = getLocalCachedLyrics(fresh.id);
    this.state.phase = 'intro';
    this.state.songStartedAt = Date.now();
    this.broadcastState();

    // Auto-resolve from Supabase PG / LRCLIB if not locally cached yet
    void this.resolveLyricsCloud(fresh, next.queueId);

    this.introTimer = window.setTimeout(() => {
      if (this.state.currentItem?.queueId === next.queueId && this.state.phase === 'intro') {
        this.state.phase = 'playing';
        this.state.songStartedAt = Date.now();
        this.broadcastState();
      }
    }, INTRO_DURATION_MS);
  }

  private async resolveLyricsCloud(song: Song, queueId: string): Promise<void> {
    try {
      const rec = await resolveCloudLyricsForSong(song);
      if (this.state.currentItem?.queueId === queueId) {
        this.state.activeLyrics = rec;
        this.broadcastState();
      }
    } catch {
      // fallback to original YouTube video
    }
  }

  private finishCurrentSong(micEnergy?: number | null): void {
    if (!this.state.currentItem || this.state.phase === 'scoring' || this.state.phase === 'idle') {
      return;
    }
    this.clearTimers();

    const finished = this.state.currentItem;
    const { score, tier, remark, voiceClip } = computeClassicScore(
      this.state.micScoringEnabled ? micEnergy : null
    );

    const scoreResult: ScoreResult = {
      song: finished.song,
      singerName: finished.singerName || 'Guest Singer',
      score,
      remark,
      tier,
      timestamp: Date.now(),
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

    this.state.lastScore = scoreResult;
    this.state.hallOfFame = nextHof;
    this.state.phase = 'scoring';
    this.broadcastState();

    window.setTimeout(() => {
      if (this.state.phase === 'scoring' && this.state.lastScore?.timestamp === scoreResult.timestamp) {
        this.emitVoice(voiceClip);
      }
    }, 1700);

    this.scoreTimer = window.setTimeout(() => {
      if (this.state.phase === 'scoring' && this.state.lastScore?.timestamp === scoreResult.timestamp) {
        this.startNextSong();
      }
    }, SCORE_DURATION_MS);
  }

  private skipSong(showScore = false, micEnergy?: number | null): void {
    if (this.state.phase === 'scoring') {
      this.startNextSong();
      return;
    }
    if (!this.state.currentItem) {
      if (this.state.queue.length > 0) this.startNextSong();
      return;
    }
    if (showScore) {
      this.finishCurrentSong(micEnergy);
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
