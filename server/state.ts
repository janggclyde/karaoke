import crypto from 'node:crypto';
import os from 'node:os';
import type { Server as SocketIOServer } from 'socket.io';
import { computeSynchronizedScore } from '../shared/scoring.js';
import type {
  AudioInputDeviceInfo,
  KaraokeState,
  MicMode,
  NetworkInterfaceInfo,
  QueueItem,
  ReserveResponse,
  ScoreResult,
  SoundboardClip,
  TvToast,
  VocalTelemetry,
  VoiceClip,
  WebRtcLinkStatus,
} from '../shared/types.js';
import {
  addHallOfFameEntry,
  clearHallOfFame,
  getHallOfFame,
  getSetting,
  getSongByCode,
  getSongById,
  getTotalSongCount,
  incrementPlayCount,
  setSetting,
  updateSong,
} from './db.js';
import { listBackgroundFiles } from './localScanner.js';
import { findReplacementYouTubeId } from './youtube.js';

const DIGIT_LOCK_MS = 5000;
const INTRO_DURATION_MS = 3200;
const SCORE_DURATION_MS = 8400;
const MIC_STALE_TIMEOUT_MS = 3400;

function isHostSessionId(sessionId?: string | null): boolean {
  if (!sessionId) return true;
  return sessionId.startsWith('host_') || sessionId.startsWith('tv_host_');
}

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

export class KaraokeEngine {
  private io: SocketIOServer;
  private state: KaraokeState;
  private introTimer: NodeJS.Timeout | null = null;
  private scoreTimer: NodeJS.Timeout | null = null;
  private digitClearTimer: NodeJS.Timeout | null = null;
  private micWatchdogTimer: NodeJS.Timeout | null = null;
  private armedSessions = new Set<string>();
  private bestSongTelemetry: VocalTelemetry | null = null;
  private failedYoutubeIds = new Map<number, Set<string>>();
  private healingSongIds = new Set<number>();

  constructor(io: SocketIOServer, serverPort: number, httpsPort?: number) {
    this.io = io;
    const availableIps = detectNetworkInterfaces();
    const savedIp = getSetting('selectedHostIp');
    const selectedHostIp =
      savedIp && availableIps.some((i) => i.address === savedIp)
        ? savedIp
        : availableIps[0].address;

    const validMicModes: MicMode[] = [
      'off',
      'tv_mic',
      'bt_speaker_mic',
      'phone_score',
      'phone_amp',
    ];
    const rawSavedMode = getSetting('micMode') as MicMode | null;
    const initialMicMode: MicMode =
      rawSavedMode && validMicModes.includes(rawSavedMode)
        ? rawSavedMode
        : getSetting('micScoringEnabled') === 'false'
          ? 'off'
          : 'phone_score';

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
      micScoringEnabled: initialMicMode !== 'off',
      micMode: initialMicMode,
      micVolume: Number(getSetting('micVolume') ?? 100),
      micEcho: (getSetting('micEcho') ?? 'true') === 'true',
      phoneMicMuted: false,
      micClaimOpen: false,
      micResyncSeq: 0,
      webrtcLink: null,
      armedMicSessions: [],
      micLive: null,
      tvMicDevices: [],
      selectedTvMicId: getSetting('selectedTvMicId') ?? '',
      tvMicGain: Number(getSetting('tvMicGain') ?? 150),
      btLatencyMs: Number(getSetting('btLatencyMs') ?? 140),
      tvMicTesting: false,
      selectedHostIp,
      availableIps,
      serverPort,
      httpsPort,
      remoteUrl: `http://${selectedHostIp}:${serverPort}/remote`,
      totalSongs: getTotalSongCount(),
      hallOfFame: getHallOfFame(15),
      backgrounds: listBackgroundFiles(),
      playbackCommandSeq: 0,
      lastPlaybackCommand: null,
      songStartedAt: null,
    };

    this.micWatchdogTimer = setInterval(() => this.checkStaleMicTelemetry(), 1500);
    this.micWatchdogTimer.unref?.();
  }

  private checkStaleMicTelemetry(): void {
    const live = this.state.micLive;
    if (!live || !live.micConnected) return;
    const isTestActive = this.state.phase === 'idle' && Boolean(this.state.tvMicTesting);
    if (!isTestActive && (!this.state.currentItem || this.state.phase === 'idle' || this.state.phase === 'scoring')) {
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
    const ownerSessionId = isHostSessionId(params.sessionId) ? null : (params.sessionId ?? null);
    const queueItem: QueueItem = {
      queueId: crypto.randomUUID(),
      song,
      singerName,
      reservedAt: Date.now(),
      priority: Boolean(params.priority),
      reservedBySessionId: ownerSessionId,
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
    this.state.micLive = null;
    this.bestSongTelemetry = null;
    this.state.phoneMicMuted = false;
    this.state.webrtcLink = null;
    this.state.tvMicTesting = false;

    const next = this.state.queue.shift() ?? null;
    if (!next) {
      this.state.currentItem = null;
      this.state.micClaimOpen = false;
      this.state.phase = 'idle';
      this.state.songStartedAt = null;
      this.broadcastState();
      return;
    }

    // Refresh song record from DB in case it was edited or healed
    const freshSong = getSongById(next.song.id) ?? next.song;
    next.song = freshSong;

    this.state.currentItem = next;
    this.state.micClaimOpen = !next.reservedBySessionId;
    this.state.lastScore = null;
    this.state.phase = 'intro';
    this.state.songStartedAt = Date.now();
    incrementPlayCount(freshSong.id);
    this.broadcastState();

    this.introTimer = setTimeout(() => {
      if (this.state.currentItem?.queueId === next.queueId && this.state.phase === 'intro') {
        this.state.phase = 'playing';
        this.state.songStartedAt = Date.now();
        this.broadcastState();
      }
    }, INTRO_DURATION_MS);
  }

  setSessionMicArmed(sessionId: string, armed: boolean): void {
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

  setPhoneMicMuted(muted: boolean, sessionId?: string): void {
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

  togglePhoneMicMute(): void {
    this.setPhoneMicMuted(!this.state.phoneMicMuted);
  }

  resyncMic(): void {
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

  updateTvMicDevices(devices: AudioInputDeviceInfo[]): void {
    if (!Array.isArray(devices)) return;
    const sanitized: AudioInputDeviceInfo[] = devices
      .slice(0, 24)
      .map((d, idx) => ({
        deviceId: String(d?.deviceId ?? ''),
        label: String(d?.label || `Microphone ${idx + 1}`).slice(0, 96),
        isBluetooth: Boolean(d?.isBluetooth),
      }));
    this.state.tvMicDevices = sanitized;
    this.broadcastState();
  }

  selectTvMicDevice(deviceId: string): void {
    const clean = typeof deviceId === 'string' ? deviceId.trim().slice(0, 160) : '';
    this.state.selectedTvMicId = clean;
    setSetting('selectedTvMicId', clean);
    this.state.micResyncSeq++;
    this.broadcastState();
  }

  setTvMicGain(gain: number): void {
    const clamped = Math.max(50, Math.min(300, Math.round(gain)));
    this.state.tvMicGain = clamped;
    setSetting('tvMicGain', String(clamped));
    this.broadcastState();
  }

  setBtLatencyMs(latencyMs: number): void {
    const clamped = Math.max(0, Math.min(400, Math.round(latencyMs)));
    this.state.btLatencyMs = clamped;
    setSetting('btLatencyMs', String(clamped));
    this.broadcastState();
  }

  setTvMicTesting(enabled?: boolean): void {
    const next = typeof enabled === 'boolean' ? enabled : !this.state.tvMicTesting;
    this.state.tvMicTesting = next;
    if (next && (this.state.micMode === 'off' || this.state.micMode === 'phone_score' || this.state.micMode === 'phone_amp')) {
      this.setMicMode('bt_speaker_mic');
      return;
    }
    if (!next && this.state.phase === 'idle') {
      this.state.micLive = null;
    }
    this.broadcastState();
  }

  openMicClaim(): void {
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

  claimSongMic(params: {
    queueId: string;
    sessionId: string;
    singerName?: string;
  }): { ok: boolean; message: string } {
    const cleanSid = params.sessionId?.trim();
    if (!cleanSid || isHostSessionId(cleanSid)) {
      return { ok: false, message: 'Invalid phone session' };
    }
    const cleanName = (params.singerName ?? '').trim().slice(0, 28);

    // Case 1: Claiming the currently playing song's phone mic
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

    // Case 2: Linking phone mic ahead of time to an unclaimed/Host-reserved song in queue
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

  updateWebRtcStatus(payload: {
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

  updateMicTelemetry(telemetry: VocalTelemetry): void {
    if (this.state.micMode === 'off' || !this.state.micScoringEnabled) {
      return;
    }
    const isPcOrBtMode =
      this.state.micMode === 'tv_mic' || this.state.micMode === 'bt_speaker_mic';

    // Support live Bluetooth / PC Mic Test during Standby/Idle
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

    // Source priority: in tv_mic / bt_speaker_mic modes ignore phone telemetry; in phone_* modes enforce phone session ownership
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

  finishCurrentSong(options?: {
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

    addHallOfFameEntry({
      songCode: finished.song.code,
      songTitle: finished.song.title,
      songArtist: finished.song.artist,
      singerName: scoreResult.singerName,
      score,
      remark,
    });

    this.state.micLive = null;
    this.bestSongTelemetry = null;
    this.state.phoneMicMuted = false;
    this.state.webrtcLink = null;
    this.state.lastScore = scoreResult;
    this.state.hallOfFame = getHallOfFame(15);
    this.state.phase = 'scoring';
    this.broadcastState();

    // Synchronized announcer compliment: speaks at 2.25s right after the 1.15s score roll + brass fanfare peak!
    setTimeout(() => {
      if (this.state.phase === 'scoring' && this.state.lastScore?.timestamp === scoreResult.timestamp) {
        this.emitVoice(voiceClip);
      }
    }, 2250);

    this.scoreTimer = setTimeout(() => {
      if (this.state.phase === 'scoring' && this.state.lastScore?.timestamp === scoreResult.timestamp) {
        this.startNextSong();
      }
    }, SCORE_DURATION_MS);
  }

  skipSong(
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

  setMicMode(mode: MicMode): void {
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
    setSetting('micMode', mode);
    setSetting('micScoringEnabled', String(this.state.micScoringEnabled));
    this.broadcastState();
  }

  toggleMicScoring(): void {
    const nextMode: MicMode = this.state.micMode === 'off' ? 'phone_score' : 'off';
    this.setMicMode(nextMode);
  }

  setMicVolume(volume: number): void {
    const clamped = Math.max(0, Math.min(150, Math.round(volume)));
    this.state.micVolume = clamped;
    setSetting('micVolume', String(clamped));
    this.broadcastState();
  }

  toggleMicEcho(): void {
    this.state.micEcho = !this.state.micEcho;
    setSetting('micEcho', String(this.state.micEcho));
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
