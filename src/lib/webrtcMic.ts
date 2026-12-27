import type { WebRtcLinkStatus, WebRtcSignalMessage } from '../../shared/types';
import type { KaraokeTransport } from './socket';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
  iceCandidatePoolSize: 2,
};

function tuneOpusLowLatencySdp(sdp: string): string {
  // Match Opus payload type dynamically across Chrome, Safari, Edge, and Firefox
  const opusMatch = sdp.match(/a=rtpmap:(\d+)\s+opus\/48000/i);
  if (!opusMatch) return sdp;
  const pt = opusMatch[1];
  const lowLatencyParams =
    'minptime=10;ptime=10;maxptime=20;useinbandfec=1;usedtx=0;cbr=1;stereo=0;sprop-stereo=0;maxaveragebitrate=64000';
  const fmtpRegex = new RegExp(`a=fmtp:${pt}\\s+[^\\r\\n]+`, 'i');
  if (fmtpRegex.test(sdp)) {
    return sdp.replace(fmtpRegex, `a=fmtp:${pt} ${lowLatencyParams}`);
  }
  return sdp.replace(
    new RegExp(`(a=rtpmap:${pt}\\s+opus\\/48000[^\\r\\n]*\\r?\\n)`, 'i'),
    `$1a=fmtp:${pt} ${lowLatencyParams}\r\n`
  );
}

/**
 * Runs on the Singer's Phone (`/remote`) in Mode B (`phone_amp`) ONLY while their
 * queued song is currently playing (`currentItem.reservedBySessionId === mySessionId`).
 * Includes automatic offer retry + Wi-Fi ICE self-healing so handshake races never stall.
 */
export class PhoneWebRtcMicSender {
  private pc: RTCPeerConnection | null = null;
  private queueId: string;
  private sessionId: string;
  private stream: MediaStream;
  private transport: KaraokeTransport;
  private onStateChange?: (status: WebRtcLinkStatus) => void;
  private pendingCandidates: RTCIceCandidateInit[] = [];
  private offerRetryTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private hadLiveConnection = false;
  private connectingInFlight = false;
  private destroyed = false;

  constructor(params: {
    queueId: string;
    sessionId: string;
    stream: MediaStream;
    transport: KaraokeTransport;
    onStateChange?: (status: WebRtcLinkStatus) => void;
  }) {
    this.queueId = params.queueId;
    this.sessionId = params.sessionId;
    this.stream = params.stream;
    this.transport = params.transport;
    this.onStateChange = params.onStateChange;
    void this.connect();
  }

  resync(): void {
    if (this.destroyed) return;
    void this.connect();
  }

  private clearTimers(): void {
    if (this.offerRetryTimer !== null) {
      clearTimeout(this.offerRetryTimer);
      this.offerRetryTimer = null;
    }
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private scheduleOfferRetry(expectedPc: RTCPeerConnection): void {
    if (this.offerRetryTimer !== null) clearTimeout(this.offerRetryTimer);
    this.offerRetryTimer = window.setTimeout(() => {
      if (this.destroyed || this.pc !== expectedPc) return;
      const st = expectedPc.connectionState;
      const iceSt = expectedPc.iceConnectionState;
      if (st !== 'connected' && iceSt !== 'connected' && iceSt !== 'completed') {
        void this.connect();
      }
    }, 2400);
  }

  private scheduleReconnect(delayMs: number, expectedPc: RTCPeerConnection): void {
    if (this.reconnectTimer !== null) return;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.destroyed || this.pc !== expectedPc) return;
      const st = expectedPc.connectionState;
      const iceSt = expectedPc.iceConnectionState;
      if (st !== 'connected' && iceSt !== 'connected' && iceSt !== 'completed') {
        void this.connect();
      }
    }, delayMs);
  }

  private async connect(): Promise<void> {
    if (this.destroyed || this.connectingInFlight || typeof RTCPeerConnection === 'undefined') {
      return;
    }
    this.connectingInFlight = true;
    this.clearTimers();
    this.cleanupPeerOnly();

    this.onStateChange?.(this.hadLiveConnection ? 'reconnecting' : 'connecting');
    const pc = new RTCPeerConnection(RTC_CONFIG);
    this.pc = pc;
    this.pendingCandidates = [];

    for (const track of this.stream.getAudioTracks()) {
      if ('contentHint' in track) {
        try {
          track.contentHint = 'speech';
        } catch {
          // ignore
        }
      }
      const sender = pc.addTrack(track, this.stream);
      try {
        const params = sender.getParameters();
        if (!params.encodings || params.encodings.length === 0) {
          params.encodings = [{}];
        }
        const enc = params.encodings[0] as RTCRtpEncodingParameters & {
          priority?: 'very-low' | 'low' | 'medium' | 'high';
          networkPriority?: 'very-low' | 'low' | 'medium' | 'high';
        };
        enc.maxBitrate = 64000;
        enc.priority = 'high';
        enc.networkPriority = 'high';
        void sender.setParameters(params).catch(() => {});
      } catch {
        // ignore browsers that disallow immediate setParameters
      }
    }

    pc.onicecandidate = (ev) => {
      if (ev.candidate && !this.destroyed && this.pc === pc) {
        const msg: WebRtcSignalMessage = {
          queueId: this.queueId,
          fromSessionId: this.sessionId,
          target: 'tv',
          signal: {
            type: 'candidate',
            candidate: ev.candidate.toJSON(),
          },
        };
        this.transport.emit('webrtc:signal', msg);
      }
    };

    const evaluateState = () => {
      if (this.destroyed || this.pc !== pc) return;
      const st = pc.connectionState;
      const ice = pc.iceConnectionState;

      if (st === 'connected' || ice === 'connected' || ice === 'completed') {
        this.hadLiveConnection = true;
        this.clearTimers();
        this.onStateChange?.('live');
      } else if (st === 'failed' || ice === 'failed') {
        this.onStateChange?.('reconnecting');
        this.scheduleReconnect(650, pc);
      } else if (st === 'disconnected' || ice === 'disconnected') {
        this.onStateChange?.('reconnecting');
        this.scheduleReconnect(1600, pc);
      } else if (st === 'closed') {
        this.onStateChange?.('idle');
      }
    };

    pc.onconnectionstatechange = evaluateState;
    pc.oniceconnectionstatechange = evaluateState;

    try {
      const rawOffer = await pc.createOffer({
        offerToReceiveAudio: false,
        offerToReceiveVideo: false,
      });
      if (this.destroyed || this.pc !== pc) return;
      const tunedOffer: RTCSessionDescriptionInit = {
        type: rawOffer.type,
        sdp: rawOffer.sdp ? tuneOpusLowLatencySdp(rawOffer.sdp) : rawOffer.sdp,
      };
      await pc.setLocalDescription(tunedOffer);

      const msg: WebRtcSignalMessage = {
        queueId: this.queueId,
        fromSessionId: this.sessionId,
        target: 'tv',
        signal: {
          type: 'offer',
          sdp: pc.localDescription
            ? { type: pc.localDescription.type, sdp: pc.localDescription.sdp }
            : tunedOffer,
        },
      };
      this.transport.emit('webrtc:signal', msg);
      this.scheduleOfferRetry(pc);
    } catch {
      this.scheduleReconnect(1200, pc);
    } finally {
      this.connectingInFlight = false;
    }
  }

  async handleSignal(msg: WebRtcSignalMessage): Promise<void> {
    if (this.destroyed) return;
    if (msg.target !== 'phone' || msg.queueId !== this.queueId) return;
    if (msg.toSessionId && msg.toSessionId !== this.sessionId) return;

    // If TV just switched into phone_amp mode, resynced, or unlocked audio, send a fresh offer immediately
    if (msg.signal.type === 'ready') {
      await this.connect();
      return;
    }

    if (!this.pc) return;

    if (msg.signal.type === 'answer' && msg.signal.sdp) {
      if (this.pc.signalingState !== 'have-local-offer') return;
      try {
        await this.pc.setRemoteDescription(new RTCSessionDescription(msg.signal.sdp));
        for (const c of this.pendingCandidates) {
          await this.pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
        }
        this.pendingCandidates = [];
      } catch {
        // ignore stale answer
      }
      return;
    }

    if (msg.signal.type === 'candidate' && msg.signal.candidate) {
      if (this.pc.remoteDescription) {
        await this.pc.addIceCandidate(new RTCIceCandidate(msg.signal.candidate)).catch(() => {});
      } else {
        this.pendingCandidates.push(msg.signal.candidate);
      }
    }
  }

  private cleanupPeerOnly(): void {
    if (this.pc) {
      try {
        this.pc.onicecandidate = null;
        this.pc.onconnectionstatechange = null;
        this.pc.oniceconnectionstatechange = null;
        this.pc.close();
      } catch {
        // ignore
      }
      this.pc = null;
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.clearTimers();
    const hangup: WebRtcSignalMessage = {
      queueId: this.queueId,
      fromSessionId: this.sessionId,
      target: 'tv',
      signal: { type: 'hangup' },
    };
    this.transport.emit('webrtc:signal', hangup);
    this.cleanupPeerOnly();
    this.onStateChange?.('idle');
  }
}

export interface TvWebRtcLinkReport {
  queueId: string;
  status: WebRtcLinkStatus;
  rttMs: number | null;
}

/**
 * Runs on the TV Player (`/tv`) in Mode B (`phone_amp`).
 * Receives the active singer's live phone mic over WebRTC with ultra-low jitter buffer latency
 * and routes it through a classic Filipino Videoke Vocal EQ + Compressor + Slapback Echo DSP chain.
 */
export class TvWebRtcMicReceiver {
  private ctx: AudioContext | null = null;
  private pc: RTCPeerConnection | null = null;
  private hiddenAudioEl: HTMLAudioElement | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private masterGain: GainNode | null = null;
  private echoWetGain: GainNode | null = null;
  private statsTimer: number | null = null;

  private activeQueueId = '';
  private expectedSessionId: string | null = null;
  private pendingCandidates: RTCIceCandidateInit[] = [];
  private micVolume = 100;
  private micEcho = true;
  private muted = false;
  private linkStatus: WebRtcLinkStatus = 'idle';
  private lastRttMs: number | null = null;
  private onLiveChange?: (live: boolean) => void;
  private onLinkReport?: (report: TvWebRtcLinkReport) => void;

  constructor(
    onLiveChange?: (live: boolean) => void,
    onLinkReport?: (report: TvWebRtcLinkReport) => void
  ) {
    this.onLiveChange = onLiveChange;
    this.onLinkReport = onLinkReport;
  }

  private emitReport(status: WebRtcLinkStatus, rttMs: number | null, force = false): void {
    const statusChanged = this.linkStatus !== status;
    const rttChanged =
      rttMs !== this.lastRttMs &&
      (rttMs === null ||
        this.lastRttMs === null ||
        Math.abs(rttMs - this.lastRttMs) >= 4);

    this.linkStatus = status;
    this.lastRttMs = rttMs;
    this.onLiveChange?.(status === 'live');

    if ((force || statusChanged || rttChanged) && this.activeQueueId) {
      this.onLinkReport?.({
        queueId: this.activeQueueId,
        status,
        rttMs,
      });
    }
  }

  prepareForSong(
    queueId: string,
    expectedSessionId: string | null,
    transport: KaraokeTransport
  ): void {
    const changed =
      this.activeQueueId !== queueId || this.expectedSessionId !== expectedSessionId;
    if (changed) {
      this.closePeer(false);
      this.activeQueueId = queueId;
      this.expectedSessionId = expectedSessionId;
    }

    // Notify the singer's phone that TV is ready to accept their live WebRTC voice offer
    if (queueId && expectedSessionId) {
      if (this.linkStatus === 'idle') {
        this.emitReport('connecting', null, true);
      }
      if (changed || !this.pc) {
        this.sendReadySignal(transport);
      }
    } else if (queueId) {
      this.emitReport('idle', null, changed);
    }
  }

  requestResync(transport: KaraokeTransport): void {
    if (!this.activeQueueId) return;
    this.closePeer(false);
    if (this.expectedSessionId) {
      this.emitReport('reconnecting', null, true);
      this.sendReadySignal(transport);
    }
  }

  private sendReadySignal(transport: KaraokeTransport): void {
    if (!this.activeQueueId) return;
    const readyMsg: WebRtcSignalMessage = {
      queueId: this.activeQueueId,
      fromSessionId: 'tv',
      target: 'phone',
      toSessionId: this.expectedSessionId ?? undefined,
      signal: { type: 'ready' },
    };
    transport.emit('webrtc:signal', readyMsg);
  }

  updateAudioSettings(params: {
    micVolume: number;
    micEcho: boolean;
    paused: boolean;
    tvMuted: boolean;
    phoneMicMuted?: boolean;
  }): void {
    this.micVolume = params.micVolume;
    this.micEcho = params.micEcho;
    this.muted = params.paused || params.tvMuted || Boolean(params.phoneMicMuted);

    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }

    if (this.masterGain && this.ctx) {
      // Scale vocal mix cleanly below 0 dBFS headroom so loud chorus belts NEVER trigger
      // OS shared-mode master limiter ducking of the YouTube music backing track!
      const targetGain = this.muted ? 0 : Math.max(0, Math.min(1.15, (this.micVolume / 100) * 0.78));
      this.masterGain.gain.setTargetAtTime(targetGain, this.ctx.currentTime, 0.018);
    }
    if (this.echoWetGain && this.ctx) {
      const targetEcho = this.micEcho ? 0.34 : 0;
      this.echoWetGain.gain.setTargetAtTime(targetEcho, this.ctx.currentTime, 0.025);
    }
  }

  async handleSignal(msg: WebRtcSignalMessage, transport: KaraokeTransport): Promise<void> {
    if (msg.target !== 'tv' || !this.activeQueueId || msg.queueId !== this.activeQueueId) {
      return;
    }
    // Strictly authorize ONLY the phone session that owns this song
    if (this.expectedSessionId && msg.fromSessionId !== this.expectedSessionId) {
      return;
    }

    if (msg.signal.type === 'hangup') {
      this.closePeer();
      return;
    }

    if (msg.signal.type === 'offer' && msg.signal.sdp) {
      this.closePeer(false);
      if (typeof RTCPeerConnection === 'undefined') return;

      this.emitReport(this.linkStatus === 'live' ? 'reconnecting' : 'connecting', null);

      const pc = new RTCPeerConnection(RTC_CONFIG);
      this.pc = pc;
      this.pendingCandidates = [];

      pc.onicecandidate = (ev) => {
        if (ev.candidate && this.pc === pc) {
          const out: WebRtcSignalMessage = {
            queueId: this.activeQueueId,
            fromSessionId: 'tv',
            target: 'phone',
            toSessionId: msg.fromSessionId,
            signal: {
              type: 'candidate',
              candidate: ev.candidate.toJSON(),
            },
          };
          transport.emit('webrtc:signal', out);
        }
      };

      pc.ontrack = (ev) => {
        // Minimize Chromium/WebRTC NetEq jitter buffer playout latency (~12ms target)
        const lowLatencyReceiver = ev.receiver as RTCRtpReceiver & {
          playoutDelayHint?: number;
          jitterBufferTarget?: number;
        };
        try {
          if ('playoutDelayHint' in lowLatencyReceiver) {
            lowLatencyReceiver.playoutDelayHint = 0.012;
          }
          if ('jitterBufferTarget' in lowLatencyReceiver) {
            lowLatencyReceiver.jitterBufferTarget = 12;
          }
        } catch {
          // ignore if read-only in non-Chromium engine
        }

        const remoteStream = ev.streams?.[0] ?? new MediaStream([ev.track]);
        this.attachVocalDspChain(remoteStream);
      };

      const handleConnChange = () => {
        if (this.pc !== pc) return;
        const st = pc.connectionState;
        const ice = pc.iceConnectionState;
        if (st === 'connected' || ice === 'connected' || ice === 'completed') {
          this.emitReport('live', this.lastRttMs, true);
          this.startStatsMonitor(pc);
        } else if (st === 'disconnected' || ice === 'disconnected') {
          this.emitReport('reconnecting', null);
        } else if (st === 'failed' || ice === 'failed' || st === 'closed') {
          this.stopStatsMonitor();
          this.emitReport('idle', null);
        }
      };

      pc.onconnectionstatechange = handleConnChange;
      pc.oniceconnectionstatechange = handleConnChange;

      try {
        await pc.setRemoteDescription(new RTCSessionDescription(msg.signal.sdp));
        for (const c of this.pendingCandidates) {
          await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
        }
        this.pendingCandidates = [];

        const rawAnswer = await pc.createAnswer();
        const tunedAnswer: RTCSessionDescriptionInit = {
          type: rawAnswer.type,
          sdp: rawAnswer.sdp ? tuneOpusLowLatencySdp(rawAnswer.sdp) : rawAnswer.sdp,
        };
        await pc.setLocalDescription(tunedAnswer);

        const ansMsg: WebRtcSignalMessage = {
          queueId: this.activeQueueId,
          fromSessionId: 'tv',
          target: 'phone',
          toSessionId: msg.fromSessionId,
          signal: {
            type: 'answer',
            sdp: pc.localDescription
              ? { type: pc.localDescription.type, sdp: pc.localDescription.sdp }
              : tunedAnswer,
          },
        };
        transport.emit('webrtc:signal', ansMsg);
      } catch {
        this.closePeer();
      }
      return;
    }

    if (msg.signal.type === 'candidate' && msg.signal.candidate && this.pc) {
      if (this.pc.remoteDescription) {
        await this.pc.addIceCandidate(new RTCIceCandidate(msg.signal.candidate)).catch(() => {});
      } else {
        this.pendingCandidates.push(msg.signal.candidate);
      }
    }
  }

  private startStatsMonitor(expectedPc: RTCPeerConnection): void {
    this.stopStatsMonitor();
    const poll = async () => {
      if (this.pc !== expectedPc) return;
      try {
        const stats = await expectedPc.getStats();
        let activeRttMs: number | null = null;
        stats.forEach((report) => {
          if (
            report.type === 'candidate-pair' &&
            (report as { state?: string; nominated?: boolean }).state === 'succeeded' &&
            (report as { nominated?: boolean }).nominated !== false &&
            typeof (report as { currentRoundTripTime?: number }).currentRoundTripTime === 'number'
          ) {
            activeRttMs = Math.max(
              1,
              Math.round((report as { currentRoundTripTime: number }).currentRoundTripTime * 1000)
            );
          }
        });
        if (this.pc === expectedPc && this.linkStatus === 'live') {
          this.emitReport('live', activeRttMs);
        }
      } catch {
        // ignore stats error
      }
    };
    void poll();
    this.statsTimer = window.setInterval(() => {
      void poll();
    }, 1800);
  }

  private stopStatsMonitor(): void {
    if (this.statsTimer !== null) {
      clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
  }

  private attachVocalDspChain(stream: MediaStream): void {
    // Chromium requires attaching a WebRTC MediaStream to an HTMLMediaElement (even muted) to pull RTP frames
    if (!this.hiddenAudioEl) {
      const el = document.createElement('audio');
      el.autoplay = true;
      el.muted = true;
      el.setAttribute('playsinline', 'true');
      this.hiddenAudioEl = el;
    }
    this.hiddenAudioEl.srcObject = stream;
    void this.hiddenAudioEl.play().catch(() => {});

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!this.ctx) {
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }

    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // ignore
      }
    }

    const ctx = this.ctx;
    const source = ctx.createMediaStreamSource(stream);

    // 1. Vocal High-Pass (95 Hz) — cuts mic handling thumps & low-end boom
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 95;
    hp.Q.value = 0.707;

    // 2. Vocal Presence Boost (+2.8 dB @ 2.2 kHz) — helps singer cut cleanly over backing track
    const presence = ctx.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 2200;
    presence.Q.value = 1.0;
    presence.gain.value = 2.8;

    // 3. Anti-Feedback High-Cut (7.2 kHz) — tames high-frequency speaker squeal
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 7200;
    lp.Q.value = 0.707;

    // 4. Dynamics Compressor — prevents loud chorus belts from clipping TV speakers
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 12;
    comp.ratio.value = 4;
    comp.attack.value = 0.003;
    comp.release.value = 0.16;

    // 5. Classic Filipino Videoke Vocal Echo Loop (132ms tight slapback delay)
    const delay = ctx.createDelay(0.5);
    delay.delayTime.value = 0.132;

    const echoFilter = ctx.createBiquadFilter();
    echoFilter.type = 'lowpass';
    echoFilter.frequency.value = 2500;

    const feedback = ctx.createGain();
    feedback.gain.value = 0.25;

    const echoWet = ctx.createGain();
    echoWet.gain.value = this.micEcho ? 0.34 : 0;

    const master = ctx.createGain();
    master.gain.value = this.muted
      ? 0
      : Math.max(0, Math.min(1.15, (this.micVolume / 100) * 0.78));

    // 6. Post-Master Brickwall Vocal Limiter (-4.5 dBFS ceiling)
    // Guarantees loud vocal + echo peaks NEVER exceed 0 dBFS into Windows/TV OS mixer,
    // preventing OS-level system limiter ducking from lowering the karaoke music volume!
    const brickwallLimiter = ctx.createDynamicsCompressor();
    brickwallLimiter.threshold.value = -4.5;
    brickwallLimiter.knee.value = 3;
    brickwallLimiter.ratio.value = 20;
    brickwallLimiter.attack.value = 0.001;
    brickwallLimiter.release.value = 0.085;

    source.connect(hp);
    hp.connect(presence);
    presence.connect(lp);
    lp.connect(comp);

    // Dry path -> Master
    comp.connect(master);

    // Wet Echo loop -> Master
    comp.connect(delay);
    delay.connect(echoFilter);
    echoFilter.connect(feedback);
    feedback.connect(delay);
    echoFilter.connect(echoWet);
    echoWet.connect(master);

    master.connect(brickwallLimiter);
    brickwallLimiter.connect(ctx.destination);

    this.sourceNode = source;
    this.echoWetGain = echoWet;
    this.masterGain = master;
  }

  closePeer(reportIdle = true): void {
    this.stopStatsMonitor();
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // ignore
      }
      this.sourceNode = null;
    }
    if (this.hiddenAudioEl) {
      this.hiddenAudioEl.srcObject = null;
    }
    if (this.pc) {
      try {
        this.pc.onicecandidate = null;
        this.pc.ontrack = null;
        this.pc.onconnectionstatechange = null;
        this.pc.oniceconnectionstatechange = null;
        this.pc.close();
      } catch {
        // ignore
      }
      this.pc = null;
    }
    if (reportIdle) {
      this.emitReport('idle', null);
    } else {
      this.onLiveChange?.(false);
    }
  }

  destroy(): void {
    this.closePeer(false);
    this.activeQueueId = '';
    this.expectedSessionId = null;
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
