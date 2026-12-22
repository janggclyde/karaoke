import crypto from 'node:crypto';
import os from 'node:os';
import type { Server as SocketIOServer } from 'socket.io';
import type {
  KaraokeState,
  NetworkInterfaceInfo,
  QueueItem,
  ReserveResponse,
  ScoreResult,
  ScoreTier,
  Song,
  SongDisplayMode,
  SongLyricsRecord,
  SoundboardClip,
  TvToast,
  VoiceClip,
} from '../shared/types.js';
import {
  addHallOfFameEntry,
  clearHallOfFame,
  getHallOfFame,
  getSetting,
  getSongByCode,
  getSongById,
  getSongLyricsRecord,
  getTotalSongCount,
  incrementPlayCount,
  saveSongLyricsRecord,
  setSetting,
  updateSong,
  updateSongLyricsOffset,
} from './db.js';
import { listBackgroundFiles } from './localScanner.js';
import { fetchSyncedLyricsFromLrclib } from './lyrics.js';
import { findReplacementYouTubeId } from './youtube.js';

const DIGIT_LOCK_MS = 5000;
const INTRO_DURATION_MS = 3200;
const SCORE_DURATION_MS = 7800;

export function detectNetworkInterfaces(): NetworkInterfaceInfo[] {
  const nets = os.networkInterfaces();
  const list: NetworkInterfaceInfo[] = [];

  for (const [name, addrs] of Object.entries(nets)) {
    if (!addrs) continue;
    for (const addr of addrs) {
      if (addr.family === 'IPv4' && !addr.internal) {
        list.push({ name, address: addr.address });
      }
    }
  }

  // Prioritize Wi-Fi / Ethernet 192.168.* over virtual adapters (WSL, Hyper-V, VirtualBox, Docker)
  const scoreAdapter = (item: NetworkInterfaceInfo): number => {
    const n = item.name.toLowerCase();
    let score = 0;
    if (/wi-fi|wifi|wlan|wireless/.test(n)) score += 100;
    else if (/ethernet|lan/.test(n)) score += 80;
    if (/vethernet|wsl|docker|virtualbox|vmware|loopback|tailscale|zerotier|hamachi|vpn/.test(n)) {
      score -= 100;
    }
    if (item.address.startsWith('192.168.')) score += 50;
    else if (item.address.startsWith('10.')) score += 30;
    else if (/^172\.(1[6-9]|2\d|3[01])\./.test(item.address)) score += 10;
    return score;
  };

  list.sort((a, b) => scoreAdapter(b) - scoreAdapter(a));
  if (list.length === 0) {
    list.push({ name: 'Localhost', address: '127.0.0.1' });
  }
  return list;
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
  // Classic Platinum weighted curve: joyful family-friendly 82-100 distribution
  const roll = Math.random();
  let baseScore: number;
  if (roll < 0.14) {
    baseScore = 97 + Math.floor(Math.random() * 4); // 97..100 jackpot
  } else if (roll < 0.52) {
    baseScore = 91 + Math.floor(Math.random() * 6); // 91..96
  } else if (roll < 0.88) {
    baseScore = 84 + Math.floor(Math.random() * 7); // 84..90
  } else {
    baseScore = 78 + Math.floor(Math.random() * 6); // 78..83
  }

  let finalScore = baseScore;
  if (typeof micEnergy === 'number' && !Number.isNaN(micEnergy)) {
    // micEnergy is 0..100 based on singing activity detected on host PC mic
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

  const remarks = SCORE_REMARKS[tier];
  const remark = remarks[Math.floor(Math.random() * remarks.length)];
  return { score: finalScore, tier, remark, voiceClip };
}

export class KaraokeEngine {
  private io: SocketIOServer;
  private state: KaraokeState;
  private introTimer: NodeJS.Timeout | null = null;
  private scoreTimer: NodeJS.Timeout | null = null;
  private digitClearTimer: NodeJS.Timeout | null = null;
  private failedYoutubeIds = new Map<number, Set<string>>();
  private healingSongIds = new Set<number>();

  constructor(io: SocketIOServer, serverPort: number) {
    this.io = io;
    const availableIps = detectNetworkInterfaces();
    const savedIp = getSetting('selectedHostIp');
    const selectedHostIp =
      savedIp && availableIps.some((i) => i.address === savedIp)
        ? savedIp
        : availableIps[0].address;

    const savedCustomBgs = (() => {
      try {
        const parsed = JSON.parse(getSetting('customBackdropUrls') ?? '[]');
        return Array.isArray(parsed) ? parsed.filter((u): u is string => typeof u === 'string') : [];
      } catch {
        return [];
      }
    })();

    const savedDisplayMode = (getSetting('displayMode') as SongDisplayMode | null) ?? 'auto';

    this.state = {
      phase: 'idle',
      currentItem: null,
      queue: [],
      lastScore: null,
      digitInput: {
        digits: '',
        sessionId: null,
        matchedSong: null,
        updatedAt: 0,
      },
      volume: Number(getSetting('volume') ?? 85),
      muted: false,
      qrVisibleDuringPlay: (getSetting('qrVisibleDuringPlay') ?? 'true') === 'true',
      idleBgmEnabled: (getSetting('idleBgmEnabled') ?? 'false') === 'true',
      micScoringEnabled: (getSetting('micScoringEnabled') ?? 'false') === 'true',
      selectedHostIp,
      availableIps,
      serverPort,
      remoteUrl: `http://${selectedHostIp}:${serverPort}/remote`,
      totalSongs: getTotalSongCount(),
      hallOfFame: getHallOfFame(15),
      backgrounds: listBackgroundFiles(),
      customBackdropUrls: savedCustomBgs,
      displayMode: savedDisplayMode,
      activeLyrics: null,
      playbackCommandSeq: 0,
      lastPlaybackCommand: null,
      songStartedAt: null,
    };
  }

  getState(): KaraokeState {
    return this.state;
  }

  broadcastState(): void {
    this.io.emit('state:update', this.state);
  }

  refreshCatalogStats(): void {
    this.state.totalSongs = getTotalSongCount();
    this.broadcastState();
    this.io.emit('catalog:updated', { totalSongs: this.state.totalSongs });
  }

  refreshBackgrounds(): void {
    this.state.backgrounds = listBackgroundFiles();
    this.broadcastState();
  }

  private emitVoice(clip: VoiceClip): void {
    this.io.emit('tv:voice', { clip, timestamp: Date.now() });
  }

  private emitToast(toast: Omit<TvToast, 'id' | 'createdAt'>): void {
    this.io.emit('tv:toast', {
      ...toast,
      id: crypto.randomUUID(),
      createdAt: Date.now(),
    } satisfies TvToast);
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
    this.digitClearTimer = setTimeout(() => {
      if (this.state.digitInput.digits) {
        this.state.digitInput = {
          digits: '',
          sessionId: null,
          matchedSong: null,
          updatedAt: Date.now(),
        };
        this.broadcastState();
      }
    }, DIGIT_LOCK_MS);
  }

  handleDigitPress(sessionId: string, key: string): { acceptedOnTv: boolean } {
    const now = Date.now();
    const cur = this.state.digitInput;
    const isLockedByOther =
      cur.sessionId !== null &&
      cur.sessionId !== sessionId &&
      cur.digits.length > 0 &&
      now - cur.updatedAt < DIGIT_LOCK_MS;

    if (isLockedByOther) {
      return { acceptedOnTv: false };
    }

    if (key === 'CLEAR') {
      this.state.digitInput = {
        digits: '',
        sessionId: null,
        matchedSong: null,
        updatedAt: now,
      };
      if (this.digitClearTimer) clearTimeout(this.digitClearTimer);
      this.emitVoice('clear');
      this.broadcastState();
      return { acceptedOnTv: true };
    }

    if (key === 'DEL') {
      const next = cur.sessionId === sessionId ? cur.digits.slice(0, -1) : '';
      this.state.digitInput = {
        digits: next,
        sessionId: next ? sessionId : null,
        matchedSong: next ? getSongByCode(next) : null,
        updatedAt: now,
      };
      if (next) this.scheduleDigitAutoClear();
      this.broadcastState();
      return { acceptedOnTv: true };
    }

    if (/^[0-9]$/.test(key)) {
      const base = cur.sessionId === sessionId ? cur.digits : '';
      if (base.length >= 5) {
        // Start fresh if already 5 digits
        const next = key;
        this.state.digitInput = {
          digits: next,
          sessionId,
          matchedSong: getSongByCode(next),
          updatedAt: now,
        };
      } else {
        const next = base + key;
        this.state.digitInput = {
          digits: next,
          sessionId,
          matchedSong: getSongByCode(next),
          updatedAt: now,
        };
      }
      this.emitVoice(key as VoiceClip);
      this.scheduleDigitAutoClear();
      this.broadcastState();
      return { acceptedOnTv: true };
    }

    return { acceptedOnTv: false };
  }

  reserveSong(params: {
    code: string;
    singerName?: string;
    sessionId?: string;
    priority?: boolean;
  }): ReserveResponse {
    const cleanedCode = params.code.replace(/\D/g, '');
    if (!cleanedCode) {
      return { ok: false, reason: 'empty', message: 'Enter a song number first' };
    }

    // Release TV digit overlay if this session owns it (or always clear on submit)
    if (!params.sessionId || this.state.digitInput.sessionId === params.sessionId) {
      this.state.digitInput = {
        digits: '',
        sessionId: null,
        matchedSong: null,
        updatedAt: Date.now(),
      };
      if (this.digitClearTimer) clearTimeout(this.digitClearTimer);
    }

    const song = getSongByCode(cleanedCode);
    if (!song) {
      this.emitVoice('invalid');
      this.emitToast({
        type: 'invalid',
        code: cleanedCode.padStart(5, '0'),
        title: 'INVALID SONG NUMBER',
        subtitle: `No song found for ${cleanedCode}`,
      });
      this.broadcastState();
      return {
        ok: false,
        reason: 'invalid',
        message: `Invalid song number (${cleanedCode})`,
      };
    }

    // Duplicate check: currently playing or already in queue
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
      queueId: crypto.randomUUID(),
      song,
      singerName,
      reservedAt: Date.now(),
      priority: Boolean(params.priority),
    };

    if (params.priority) {
      this.state.queue.unshift(queueItem);
    } else {
      this.state.queue.push(queueItem);
    }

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

    return {
      ok: true,
      song,
      queueItem,
      message: `Reserved ${song.code}: ${song.title}`,
    };
  }

  startNextSong(): void {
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

    // Refresh song record from DB in case it was edited or healed
    const freshSong = getSongById(next.song.id) ?? next.song;
    next.song = freshSong;

    this.state.currentItem = next;
    this.state.lastScore = null;
    this.state.activeLyrics = getSongLyricsRecord(freshSong.id);
    this.state.phase = 'intro';
    this.state.songStartedAt = Date.now();
    incrementPlayCount(freshSong.id);
    this.broadcastState();

    // Auto-fetch synced .lrc lyrics from LRCLIB if not yet cached for this song
    if (!this.state.activeLyrics) {
      void this.resolveLyricsForSong(freshSong, next.queueId);
    }

    this.introTimer = setTimeout(() => {
      if (this.state.currentItem?.queueId === next.queueId && this.state.phase === 'intro') {
        this.state.phase = 'playing';
        this.state.songStartedAt = Date.now();
        this.broadcastState();
      }
    }, INTRO_DURATION_MS);
  }

  private async resolveLyricsForSong(song: Song, queueId: string): Promise<void> {
    try {
      const fetched = await fetchSyncedLyricsFromLrclib(song.title, song.artist, song.durationSec);
      const saved = saveSongLyricsRecord(song.id, {
        lrcText: fetched?.lrcText ?? null,
        offsetMs: 0,
        source: fetched ? 'lrclib' : 'none',
        trackDurationSec: fetched?.trackDurationSec ?? null,
      });
      if (this.state.currentItem?.queueId === queueId) {
        this.state.activeLyrics = saved;
        this.broadcastState();
      }
    } catch {
      // keep fallback to original YouTube video
    }
  }

  setDisplayMode(mode: SongDisplayMode): void {
    this.state.displayMode = mode;
    setSetting('displayMode', mode);
    this.emitToast({
      type: 'info',
      title:
        mode === 'video'
          ? 'DISPLAY: YOUTUBE VIDEO'
          : mode === 'scenic'
            ? 'DISPLAY: SCENIC LYRICS'
            : 'DISPLAY: AUTO SCENIC / VIDEO',
    });
    this.broadcastState();
  }

  cycleDisplayMode(): void {
    // Quick [V] toggle between Auto Scenic Lyrics & Original YouTube Video
    const next: SongDisplayMode = this.state.displayMode === 'video' ? 'auto' : 'video';
    this.setDisplayMode(next);
  }

  nudgeActiveLyricsOffset(deltaMs: number): void {
    if (!this.state.currentItem) return;
    const songId = this.state.currentItem.song.id;
    const cur = this.state.activeLyrics ?? getSongLyricsRecord(songId);
    const nextOffset = Math.max(-30000, Math.min(30000, (cur?.offsetMs ?? 0) + deltaMs));
    const updated = updateSongLyricsOffset(songId, nextOffset);
    this.state.activeLyrics = updated ?? {
      songId,
      lrcText: cur?.lrcText ?? null,
      offsetMs: nextOffset,
      source: cur?.source ?? 'none',
    };
    const secLabel = `${nextOffset >= 0 ? '+' : ''}${(nextOffset / 1000).toFixed(1)}s`;
    this.emitToast({
      type: 'info',
      title: `LYRICS SYNC: ${secLabel}`,
      subtitle: 'Saved for this song',
    });
    this.broadcastState();
  }

  refreshActiveLyricsIfCurrent(songId: number, updated: SongLyricsRecord | null): void {
    if (this.state.currentItem?.song.id === songId) {
      this.state.activeLyrics = updated;
      this.broadcastState();
    }
  }

  setCustomBackdropUrls(urls: string[]): void {
    const clean = urls
      .map((u) => u.trim())
      .filter((u) => /^https?:\/\//i.test(u))
      .slice(0, 20);
    this.state.customBackdropUrls = clean;
    setSetting('customBackdropUrls', JSON.stringify(clean));
    this.broadcastState();
  }

  finishCurrentSong(micEnergy?: number | null): void {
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

    addHallOfFameEntry({
      songCode: finished.song.code,
      songTitle: finished.song.title,
      songArtist: finished.song.artist,
      singerName: scoreResult.singerName,
      score,
      remark,
    });

    this.state.lastScore = scoreResult;
    this.state.hallOfFame = getHallOfFame(15);
    this.state.phase = 'scoring';
    this.broadcastState();

    // Delayed announcer compliment right after fanfare hits!
    setTimeout(() => {
      if (this.state.phase === 'scoring' && this.state.lastScore?.timestamp === scoreResult.timestamp) {
        this.emitVoice(voiceClip);
      }
    }, 1700);

    this.scoreTimer = setTimeout(() => {
      if (this.state.phase === 'scoring' && this.state.lastScore?.timestamp === scoreResult.timestamp) {
        this.startNextSong();
      }
    }, SCORE_DURATION_MS);
  }

  skipSong(showScore = false, micEnergy?: number | null): void {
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

  togglePause(): void {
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

  replaySong(): void {
    if (!this.state.currentItem) return;
    if (this.state.phase === 'paused') {
      this.state.phase = 'playing';
    }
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

  removeFromQueue(queueId: string): void {
    const before = this.state.queue.length;
    this.state.queue = this.state.queue.filter((q) => q.queueId !== queueId);
    if (this.state.queue.length !== before) {
      this.broadcastState();
    }
  }

  promoteFirstReserve(queueId: string): void {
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

  moveQueueItem(queueId: string, direction: 'up' | 'down'): void {
    const idx = this.state.queue.findIndex((q) => q.queueId === queueId);
    if (idx === -1) return;
    const target = direction === 'up' ? idx - 1 : idx + 1;
    if (target < 0 || target >= this.state.queue.length) return;
    const copy = [...this.state.queue];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    this.state.queue = copy;
    this.broadcastState();
  }

  clearQueue(): void {
    this.state.queue = [];
    this.broadcastState();
  }

  setVolume(volume: number): void {
    const clamped = Math.max(0, Math.min(100, Math.round(volume)));
    this.state.volume = clamped;
    this.state.muted = clamped === 0;
    setSetting('volume', String(clamped));
    this.broadcastState();
  }

  toggleMute(): void {
    this.state.muted = !this.state.muted;
    this.broadcastState();
  }

  toggleQrDuringPlay(): void {
    this.state.qrVisibleDuringPlay = !this.state.qrVisibleDuringPlay;
    setSetting('qrVisibleDuringPlay', String(this.state.qrVisibleDuringPlay));
    this.broadcastState();
  }

  toggleIdleBgm(): void {
    this.state.idleBgmEnabled = !this.state.idleBgmEnabled;
    setSetting('idleBgmEnabled', String(this.state.idleBgmEnabled));
    this.broadcastState();
  }

  toggleMicScoring(): void {
    this.state.micScoringEnabled = !this.state.micScoringEnabled;
    setSetting('micScoringEnabled', String(this.state.micScoringEnabled));
    this.broadcastState();
  }

  setSelectedHostIp(address: string): void {
    this.state.availableIps = detectNetworkInterfaces();
    const valid = this.state.availableIps.some((i) => i.address === address);
    if (!valid) return;
    this.state.selectedHostIp = address;
    this.state.remoteUrl = `http://${address}:${this.state.serverPort}/remote`;
    setSetting('selectedHostIp', address);
    this.broadcastState();
  }

  triggerSoundboard(clip: SoundboardClip): void {
    this.io.emit('tv:sfx', { clip, timestamp: Date.now() });
  }

  resetHallOfFame(): void {
    clearHallOfFame();
    this.state.hallOfFame = [];
    this.broadcastState();
  }

  async handleYouTubePlaybackError(songId: number, failedYoutubeId: string, errorCode: number): Promise<void> {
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
          subtitle: `Could not find embeddable backup for ${song.title}. Skipping...`,
        });
        setTimeout(() => {
          if (this.state.currentItem?.song.id === songId) {
            this.startNextSong();
          }
        }, 2200);
        return;
      }

      console.log(
        `[auto-heal] YouTube error ${errorCode} on ${song.code} (${failedYoutubeId}). Searching backup...`
      );
      this.emitToast({
        type: 'heal',
        code: song.code,
        title: 'AUTO-HEALING VIDEO...',
        subtitle: `Finding working karaoke mirror for ${song.title}`,
      });

      const replacementId = await findReplacementYouTubeId(song.title, song.artist, failedSet);
      if (replacementId && this.state.currentItem?.song.id === songId) {
        const updated = updateSong(songId, { youtubeId: replacementId });
        if (updated) {
          this.state.currentItem = {
            ...this.state.currentItem,
            song: updated,
          };
          this.state.playbackCommandSeq++;
          this.emitToast({
            type: 'reserved',
            code: song.code,
            title: 'BACKUP FOUND!',
            subtitle: `Switched to working video for ${song.title}`,
          });
          this.broadcastState();
          return;
        }
      }

      this.emitToast({
        type: 'invalid',
        code: song.code,
        title: 'NO EMBED BACKUP FOUND',
        subtitle: `Skipping ${song.title}...`,
      });
      setTimeout(() => {
        if (this.state.currentItem?.song.id === songId) {
          this.startNextSong();
        }
      }, 2000);
    } finally {
      this.healingSongIds.delete(songId);
    }
  }
}
