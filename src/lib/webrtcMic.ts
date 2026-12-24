import type { WebRtcSignalMessage } from '../../shared/types';
import type { KaraokeTransport } from './socket';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

function tuneOpusLowLatencySdp(sdp: string): string {
  // Hint Opus codec to use 10ms packetization & mono voice optimization for snappy karaoke vocals
  return sdp.replace(
    /a=fmtp:(\d+) minptime=10;useinbandfec=1/g,
    'a=fmtp:$1 minptime=10;ptime=10;useinbandfec=1;stereo=0;maxaveragebitrate=64000'
  );
}

/**
 * Runs on the Singer's Phone (`/remote`) in Mode B (`phone_amp`) ONLY while their
 * queued song is currently playing (`currentItem.reservedBySessionId === mySessionId`).
 */
export class PhoneWebRtcMicSender {
  private pc: RTCPeerConnection | null = null;
  private queueId: string;
  private sessionId: string;
  private stream: MediaStream;
  private transport: KaraokeTransport;
  private onStateChange?: (status: 'connecting' | 'live' | 'closed') => void;
  private pendingCandidates: RTCIceCandidateInit[] = [];
  private destroyed = false;

  constructor(params: {
    queueId: string;
    sessionId: string;
    stream: MediaStream;
    transport: KaraokeTransport;
    onStateChange?: (status: 'connecting' | 'live' | 'closed') => void;
  }) {
    this.queueId = params.queueId;
    this.sessionId = params.sessionId;
    this.stream = params.stream;
    this.transport = params.transport;
    this.onStateChange = params.onStateChange;
    void this.connect();
  }

  private async connect(): Promise<void> {
    this.cleanupPeerOnly();
    if (this.destroyed || typeof RTCPeerConnection === 'undefined') return;

    this.onStateChange?.('connecting');
    const pc = new RTCPeerConnection(RTC_CONFIG);
    this.pc = pc;
    this.pendingCandidates = [];

    for (const track of this.stream.getAudioTracks()) {
      pc.addTrack(track, this.stream);
    }

    pc.onicecandidate = (ev) => {
      if (ev.candidate && !this.destroyed) {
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

    pc.onconnectionstatechange = () => {
      if (this.destroyed) return;
      if (pc.connectionState === 'connected') {
        this.onStateChange?.('live');
      } else if (
        pc.connectionState === 'failed' ||
        pc.connectionState === 'closed' ||
        pc.connectionState === 'disconnected'
      ) {
        this.onStateChange?.('closed');
      }
    };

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
          sdp: pc.localDescription ? { type: pc.localDescription.type, sdp: pc.localDescription.sdp } : tunedOffer,
        },
      };
      this.transport.emit('webrtc:signal', msg);
    } catch {
      this.onStateChange?.('closed');
    }
  }

  async handleSignal(msg: WebRtcSignalMessage): Promise<void> {
    if (this.destroyed) return;
    if (msg.target !== 'phone' || msg.queueId !== this.queueId) return;
    if (msg.toSessionId && msg.toSessionId !== this.sessionId) return;

    // If TV just switched into phone_amp mode or unlocked audio, send a fresh offer immediately
    if (msg.signal.type === 'ready') {
      await this.connect();
      return;
    }

    if (!this.pc) return;

    if (msg.signal.type === 'answer' && msg.signal.sdp) {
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
    const hangup: WebRtcSignalMessage = {
      queueId: this.queueId,
      fromSessionId: this.sessionId,
      target: 'tv',
      signal: { type: 'hangup' },
    };
    this.transport.emit('webrtc:signal', hangup);
    this.cleanupPeerOnly();
    this.onStateChange?.('closed');
  }
}

/**
 * Runs on the TV Player (`/tv`) in Mode B (`phone_amp`).
 * Receives the active singer's live phone mic over WebRTC and routes it through a
 * classic Filipino Videoke Vocal EQ + Anti-Clip Compressor + Slapback Echo DSP chain.
 */
export class TvWebRtcMicReceiver {
  private ctx: AudioContext | null = null;
  private pc: RTCPeerConnection | null = null;
  private hiddenAudioEl: HTMLAudioElement | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private masterGain: GainNode | null = null;
  private echoWetGain: GainNode | null = null;

  private activeQueueId = '';
  private expectedSessionId: string | null = null;
  private pendingCandidates: RTCIceCandidateInit[] = [];
  private micVolume = 100;
  private micEcho = true;
  private muted = false;
  private onLiveChange?: (live: boolean) => void;

  constructor(onLiveChange?: (live: boolean) => void) {
    this.onLiveChange = onLiveChange;
  }

  prepareForSong(
    queueId: string,
    expectedSessionId: string | null,
    transport: KaraokeTransport
  ): void {
    if (this.activeQueueId !== queueId || this.expectedSessionId !== expectedSessionId) {
      this.closePeer();
      this.activeQueueId = queueId;
      this.expectedSessionId = expectedSessionId;
    }

    // Notify the singer's phone that TV is ready to accept their live WebRTC voice offer
    if (queueId && expectedSessionId) {
      const readyMsg: WebRtcSignalMessage = {
        queueId,
        fromSessionId: 'tv',
        target: 'phone',
        toSessionId: expectedSessionId,
        signal: { type: 'ready' },
      };
      transport.emit('webrtc:signal', readyMsg);
    }
  }

  updateAudioSettings(params: {
    micVolume: number;
    micEcho: boolean;
    paused: boolean;
    tvMuted: boolean;
  }): void {
    this.micVolume = params.micVolume;
    this.micEcho = params.micEcho;
    this.muted = params.paused || params.tvMuted;

    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }

    if (this.masterGain && this.ctx) {
      const targetGain = this.muted ? 0 : Math.max(0, Math.min(1.6, this.micVolume / 100));
      this.masterGain.gain.setTargetAtTime(targetGain, this.ctx.currentTime, 0.025);
    }
    if (this.echoWetGain && this.ctx) {
      const targetEcho = this.micEcho ? 0.34 : 0;
      this.echoWetGain.gain.setTargetAtTime(targetEcho, this.ctx.currentTime, 0.03);
    }
  }

  async handleSignal(msg: WebRtcSignalMessage, transport: KaraokeTransport): Promise<void> {
    if (msg.target !== 'tv' || !this.activeQueueId || msg.queueId !== this.activeQueueId) {
      return;
    }
    // Strictly authorize ONLY the phone session that queued this song
    if (this.expectedSessionId && msg.fromSessionId !== this.expectedSessionId) {
      return;
    }

    if (msg.signal.type === 'hangup') {
      this.closePeer();
      return;
    }

    if (msg.signal.type === 'offer' && msg.signal.sdp) {
      this.closePeer();
      if (typeof RTCPeerConnection === 'undefined') return;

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
        const remoteStream = ev.streams?.[0] ?? new MediaStream([ev.track]);
        this.attachVocalDspChain(remoteStream);
      };

      pc.onconnectionstatechange = () => {
        if (this.pc !== pc) return;
        if (pc.connectionState === 'connected') {
          this.onLiveChange?.(true);
        } else if (
          pc.connectionState === 'failed' ||
          pc.connectionState === 'closed' ||
          pc.connectionState === 'disconnected'
        ) {
          this.onLiveChange?.(false);
        }
      };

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

    // 5. Classic Filipino Videoke Vocal Echo Loop (138ms warm slapback delay)
    const delay = ctx.createDelay(0.5);
    delay.delayTime.value = 0.138;

    const echoFilter = ctx.createBiquadFilter();
    echoFilter.type = 'lowpass';
    echoFilter.frequency.value = 2500;

    const feedback = ctx.createGain();
    feedback.gain.value = 0.26;

    const echoWet = ctx.createGain();
    echoWet.gain.value = this.micEcho ? 0.34 : 0;

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : Math.max(0, Math.min(1.6, this.micVolume / 100));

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

    master.connect(ctx.destination);

    this.sourceNode = source;
    this.echoWetGain = echoWet;
    this.masterGain = master;
  }

  closePeer(): void {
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
        this.pc.close();
      } catch {
        // ignore
      }
      this.pc = null;
    }
    this.onLiveChange?.(false);
  }

  destroy(): void {
    this.closePeer();
    this.activeQueueId = '';
    this.expectedSessionId = null;
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
