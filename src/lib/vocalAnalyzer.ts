import Meyda from 'meyda';
import { PitchDetector } from 'pitchy';
import type { VocalTelemetry } from '../../shared/types';

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

// Krumhansl-Kessler Major & Minor pitch-class profiles for real-time diatonic key estimation
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

const FRAME_SIZE = 2048;
const POLL_INTERVAL_MS = 55; // ~18 Hz DSP frame rate
const MIC_DEVICE_STORAGE_KEY = 'videoke_mic_device_id';
const MIC_GAIN_STORAGE_KEY = 'videoke_tv_mic_gain';
const BT_LATENCY_STORAGE_KEY = 'videoke_bt_latency_ms';

const BT_LABEL_REGEX =
  /\b(bluetooth|hands-free|handsfree|headset|ag audio|bth|a2dp|hfp|le audio|partybox|jbl|konzert|platinum|micromatic|astron|sony|srs|ult|bose|soundcore|anker|marshall|harman|edifier|wireless|bt[-_\s])/i;

export type VocalCaptureProfile = 'tv_mic' | 'bt_speaker_mic' | 'phone_score' | 'phone_amp';

export interface AudioInputDevice {
  deviceId: string;
  label: string;
  isBluetooth: boolean;
}

export function isBluetoothAudioLabel(label: string): boolean {
  return BT_LABEL_REGEX.test(label);
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function midiToNoteName(midiRounded: number): string {
  const pc = ((midiRounded % 12) + 12) % 12;
  const octave = Math.floor(midiRounded / 12) - 1;
  return `${NOTE_NAMES[pc]}${octave}`;
}

/**
 * Estimates the singer's musical key and tonal scale consistency (0..100)
 * by correlating accumulated 12-pitch-class vocal energy against all 24 Major/Minor keys.
 */
function estimateKeyConsistency(pitchClassHist: Float64Array): {
  keyName: string | null;
  consistencyScore: number;
} {
  let totalEnergy = 0;
  for (let i = 0; i < 12; i++) totalEnergy += pitchClassHist[i];
  if (totalEnergy < 1.5) {
    return { keyName: null, consistencyScore: 76 };
  }

  let bestCorr = -1;
  let bestKey = 'C Major';
  let bestInScaleRatio = 0.7;

  const majorIntervals = [0, 2, 4, 5, 7, 9, 11];
  const minorIntervals = [0, 2, 3, 5, 7, 8, 10, 11]; // includes harmonic 7th

  const meanX = totalEnergy / 12;

  for (let root = 0; root < 12; root++) {
    for (const mode of ['Major', 'Minor'] as const) {
      const profile = mode === 'Major' ? MAJOR_PROFILE : MINOR_PROFILE;
      const meanY = profile.reduce((a, b) => a + b, 0) / 12;

      let num = 0;
      let denX = 0;
      let denY = 0;
      for (let i = 0; i < 12; i++) {
        const x = pitchClassHist[(root + i) % 12] - meanX;
        const y = profile[i] - meanY;
        num += x * y;
        denX += x * x;
        denY += y * y;
      }
      const corr = denX > 0 && denY > 0 ? num / Math.sqrt(denX * denY) : 0;

      const scaleSet = mode === 'Major' ? majorIntervals : minorIntervals;
      let inScaleEnergy = 0;
      for (const offset of scaleSet) {
        inScaleEnergy += pitchClassHist[(root + offset) % 12];
      }
      const inScaleRatio = inScaleEnergy / totalEnergy;

      if (corr > bestCorr) {
        bestCorr = corr;
        bestKey = `${NOTE_NAMES[root]} ${mode}`;
        bestInScaleRatio = inScaleRatio;
      }
    }
  }

  // Blend Pearson key correlation (0..1) + diatonic in-scale energy ratio (0.55..1.0)
  const normCorr = Math.max(0, Math.min(1, (bestCorr + 0.1) / 0.85));
  const normScale = Math.max(0, Math.min(1, (bestInScaleRatio - 0.45) / 0.45));
  const score = Math.round((normCorr * 0.45 + normScale * 0.55) * 100);
  return { keyName: bestKey, consistencyScore: Math.max(35, Math.min(100, score)) };
}

export class RealtimeVocalAnalyzer {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private preAmpGainNode: GainNode | null = null;
  private hpFilter: BiquadFilterNode | null = null;
  private presenceFilter: BiquadFilterNode | null = null;
  private lpFilter: BiquadFilterNode | null = null;
  private analyser: AnalyserNode | null = null;
  private detector: PitchDetector<Float32Array> = PitchDetector.forFloat32Array(FRAME_SIZE);
  private frameBuffer = new Float32Array(FRAME_SIZE);
  private pollTimer: number | null = null;
  private trackEndedCleanup: (() => void) | null = null;
  private reconnectTimer: number | null = null;

  private activeQueueId = '';
  private paused = false;
  private muted = false;
  private micConnected = false;
  private hasPermission = false;
  private sourceKind: 'tv' | 'phone' = 'tv';
  private captureProfile: VocalCaptureProfile = 'tv_mic';
  private sessionId: string | undefined = undefined;
  private permissionError: string | null = null;
  private selectedDeviceId: string = localStorage.getItem(MIC_DEVICE_STORAGE_KEY) ?? '';
  private activeResolvedDeviceId = '';
  private inputGainPercent: number = Number(localStorage.getItem(MIC_GAIN_STORAGE_KEY) ?? 140);
  private btLatencyMs: number = Number(localStorage.getItem(BT_LATENCY_STORAGE_KEY) ?? 140);
  private btLatencyRemainingSec = 0;
  private unvoicedGraceSec = 0;

  // Live instantaneous state
  private liveLevel = 0;
  private livePitchHz: number | null = null;
  private liveNote: string | null = null;
  private liveClarity = 0;
  private liveInTune = false;

  // Adaptive room noise floor (RMS)
  private noiseFloorRms = 0.0045;

  // Song-scoped DSP accumulators
  private lastTickAt = 0;
  private elapsedSec = 0;
  private voicedSec = 0;
  private currentPhraseSec = 0;
  private sustainedVoicedSec = 0; // voiced time inside smooth phrases >= 0.3s
  private phraseCount = 0;
  private recentMidiWindow: number[] = [];

  private pitchFrameWeightSum = 0;
  private pitchFrameQualitySum = 0;
  private stabilityWeightSum = 0;
  private stabilityScoreSum = 0;
  private snrDbSum = 0;
  private voicedFrameCount = 0;
  private pitchClassHist = new Float64Array(12);

  private listeners = new Set<(telemetry: VocalTelemetry) => void>();
  private deviceListeners = new Set<(devices: AudioInputDevice[]) => void>();
  private boundDeviceChange: (() => void) | null = null;

  constructor() {
    this.detector.clarityThreshold = 0.68;
    this.detector.minVolumeDecibels = -48;
    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.addEventListener) {
      this.boundDeviceChange = () => {
        void this.handleHardwareDeviceChange();
      };
      navigator.mediaDevices.addEventListener('devicechange', this.boundDeviceChange);
    }
  }

  onDevicesChanged(fn: (devices: AudioInputDevice[]) => void): () => void {
    this.deviceListeners.add(fn);
    return () => {
      this.deviceListeners.delete(fn);
    };
  }

  private async handleHardwareDeviceChange(): Promise<void> {
    const devices = await this.listDevices();
    for (const fn of this.deviceListeners) {
      fn(devices);
    }
    // If running in Bluetooth Speaker + Mic mode without a manually locked device (or if the newly plugged device is Bluetooth), sync immediately!
    if (this.stream && this.sourceKind === 'tv') {
      const hasCurrent =
        !this.activeResolvedDeviceId ||
        devices.some((d) => d.deviceId === this.activeResolvedDeviceId);
      const btCandidate = devices.find((d) => d.isBluetooth);
      const shouldAutoSwitchToBt =
        this.captureProfile === 'bt_speaker_mic' &&
        !this.selectedDeviceId &&
        btCandidate &&
        btCandidate.deviceId !== this.activeResolvedDeviceId;

      if (!hasCurrent || shouldAutoSwitchToBt) {
        this.stopStreamOnly();
        await this.ensureStream();
        this.emitSnapshot();
      }
    }
  }

  subscribe(fn: (telemetry: VocalTelemetry) => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  getSelectedDeviceId(): string {
    return this.selectedDeviceId;
  }

  getInputGainPercent(): number {
    return this.inputGainPercent;
  }

  setInputGainPercent(gainPercent: number): void {
    const clamped = Math.max(50, Math.min(300, Math.round(gainPercent)));
    this.inputGainPercent = clamped;
    localStorage.setItem(MIC_GAIN_STORAGE_KEY, String(clamped));
    if (this.preAmpGainNode && this.ctx) {
      const effectiveGain = this.computeEffectivePreAmpGain();
      this.preAmpGainNode.gain.setTargetAtTime(effectiveGain, this.ctx.currentTime, 0.02);
    }
  }

  getBtLatencyMs(): number {
    return this.btLatencyMs;
  }

  setBtLatencyMs(ms: number): void {
    const clamped = Math.max(0, Math.min(400, Math.round(ms)));
    this.btLatencyMs = clamped;
    localStorage.setItem(BT_LATENCY_STORAGE_KEY, String(clamped));
  }

  private computeEffectivePreAmpGain(): number {
    if (this.sourceKind === 'phone') return 1.0;
    const base = this.inputGainPercent / 100;
    // Bluetooth Hands-Free / speaker-mic inputs typically arrive -6 to -12 dB quieter
    return this.captureProfile === 'bt_speaker_mic'
      ? Math.max(0.5, Math.min(3.6, base * 1.15))
      : Math.max(0.5, Math.min(3.0, base));
  }

  getPermissionError(): string | null {
    return this.permissionError;
  }

  isConnected(): boolean {
    return this.micConnected;
  }

  hasMicPermission(): boolean {
    return this.hasPermission || this.micConnected;
  }

  getActiveStream(): MediaStream | null {
    return this.stream;
  }

  /**
   * Call inside a direct user tap (e.g. tapping RESERVE or "Ready My Mic" on /remote)
   * so mobile iOS Safari / Android Chrome grants microphone permission for the session,
   * then immediately releases the hardware mic while the singer waits in the queue.
   */
  async warmUpPermission(): Promise<boolean> {
    if (this.hasPermission || this.micConnected) return true;
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      this.permissionError = 'HTTPS required on mobile browsers for microphone access';
      return false;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      this.permissionError = 'Microphone API unavailable in this browser';
      return false;
    }
    try {
      // Disable echoCancellation / noiseSuppression / autoGainControl so browser & Windows
      // NEVER enter "Communications" call-ducking mode or switch Bluetooth A2DP stereo out!
      const tempStream = await navigator.mediaDevices.getUserMedia({
        audio: this.buildCaptureConstraints('phone_score', ''),
      });
      tempStream.getTracks().forEach((t) => t.stop());
      this.hasPermission = true;
      this.permissionError = null;
      return true;
    } catch (err) {
      this.permissionError =
        err instanceof Error ? err.message : 'Microphone permission denied';
      return false;
    }
  }

  private buildCaptureConstraints(
    profile: VocalCaptureProfile,
    targetDeviceId: string
  ): MediaTrackConstraints {
    // CRITICAL FIX FOR MUSIC VOLUME DUCKING:
    // Enabling echoCancellation / autoGainControl on TV/PC/Bluetooth mics causes Chromium & Windows
    // WASAPI to treat the browser as a voice call ("Communications" stream), which ducks music
    // volume whenever loud mic input occurs and cancels vocals that blend with speaker music!
    // Only enable echoCancellation on the singer's phone during live TV speaker amplification (`phone_amp`).
    const usePhoneLiveFeedbackGuard = profile === 'phone_amp';

    const constraints: Record<string, unknown> = {
      echoCancellation: usePhoneLiveFeedbackGuard,
      noiseSuppression: usePhoneLiveFeedbackGuard,
      autoGainControl: false,
      // Chromium WebRTC APM overrides to prevent OS communications ducking & double-talk suppression
      googEchoCancellation: usePhoneLiveFeedbackGuard,
      googEchoCancellation2: usePhoneLiveFeedbackGuard,
      googAutoGainControl: false,
      googAutoGainControl2: false,
      googNoiseSuppression: usePhoneLiveFeedbackGuard,
      googNoiseSuppression2: usePhoneLiveFeedbackGuard,
      googHighpassFilter: false,
      googTypingNoiseDetection: false,
      googAudioMirroring: false,
    };

    // Do NOT force 48kHz or mono constraints on Bluetooth speaker-mics (which often negotiate 16kHz mSBC or 44.1kHz stereo)
    if (profile !== 'bt_speaker_mic') {
      constraints.channelCount = { ideal: 1 };
    }
    if (targetDeviceId) {
      constraints.deviceId = { exact: targetDeviceId };
    }

    return constraints as MediaTrackConstraints;
  }

  async listDevices(): Promise<AudioInputDevice[]> {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      const inputs = all
        .filter((d) => d.kind === 'audioinput')
        .map((d, idx) => {
          const label = d.label || `Microphone ${idx + 1}`;
          return {
            deviceId: d.deviceId,
            label,
            isBluetooth: isBluetoothAudioLabel(label),
          };
        });
      // Sort Bluetooth audio inputs first when names are available so BT speaker-mics stand out
      return inputs.sort((a, b) => Number(b.isBluetooth) - Number(a.isBluetooth));
    } catch {
      return [];
    }
  }

  async selectDevice(deviceId: string): Promise<boolean> {
    const changed = this.selectedDeviceId !== deviceId;
    this.selectedDeviceId = deviceId;
    if (deviceId) {
      localStorage.setItem(MIC_DEVICE_STORAGE_KEY, deviceId);
    } else {
      localStorage.removeItem(MIC_DEVICE_STORAGE_KEY);
    }
    if (this.stream && changed) {
      this.stopStreamOnly();
      const ok = await this.ensureStream();
      this.emitSnapshot();
      return ok;
    }
    return true;
  }

  /**
   * Starts or attaches the real-time vocal analyzer to a specific queued song performance.
   * Resets song accumulators cleanly whenever `queueId` changes.
   */
  async startForSong(
    queueId: string,
    isPaused: boolean,
    source: 'tv' | 'phone' = 'tv',
    sessionId?: string,
    profile?: VocalCaptureProfile
  ): Promise<boolean> {
    const nextProfile: VocalCaptureProfile =
      profile ?? (source === 'phone' ? 'phone_score' : 'tv_mic');
    const profileChanged = this.captureProfile !== nextProfile;
    this.sourceKind = source;
    this.captureProfile = nextProfile;
    this.sessionId = sessionId;

    // Tune Pitchy MPM detector thresholds for Bluetooth speaker-mic echo & music bleed
    if (nextProfile === 'bt_speaker_mic') {
      this.detector.clarityThreshold = 0.52;
      this.detector.minVolumeDecibels = -52;
    } else {
      this.detector.clarityThreshold = 0.68;
      this.detector.minVolumeDecibels = -48;
    }

    if (this.activeQueueId !== queueId) {
      this.resetSongAccumulators(queueId);
    }
    this.paused = isPaused;

    if (profileChanged && this.stream) {
      this.stopStreamOnly();
    }

    const ok = await this.ensureStream();
    if (ok) {
      this.hasPermission = true;
      this.applyTrackMuteState();
      if (this.pollTimer === null) {
        this.lastTickAt = performance.now();
        this.pollTimer = window.setInterval(() => this.processFrame(), POLL_INTERVAL_MS);
      }
      // Refresh device labels now that permission is active
      void this.listDevices().then((devices) => {
        for (const fn of this.deviceListeners) fn(devices);
      });
    }
    this.emitSnapshot();
    return ok;
  }

  setPaused(isPaused: boolean): void {
    if (this.paused !== isPaused) {
      this.paused = isPaused;
      this.lastTickAt = performance.now();
      this.currentPhraseSec = 0;
      this.recentMidiWindow = [];
      this.emitSnapshot();
    }
  }

  setMuted(isMuted: boolean): void {
    if (this.muted !== isMuted) {
      this.muted = isMuted;
      this.applyTrackMuteState();
      this.lastTickAt = performance.now();
      this.currentPhraseSec = 0;
      this.recentMidiWindow = [];
      if (isMuted) {
        this.liveLevel = 0;
        this.livePitchHz = null;
        this.liveNote = null;
        this.liveClarity = 0;
        this.liveInTune = false;
      }
      this.emitSnapshot();
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  private applyTrackMuteState(): void {
    if (!this.stream) return;
    for (const track of this.stream.getAudioTracks()) {
      track.enabled = !this.muted;
    }
  }

  resetForReplay(): void {
    if (this.activeQueueId) {
      this.resetSongAccumulators(this.activeQueueId);
      this.emitSnapshot();
    }
  }

  private resetSongAccumulators(queueId: string): void {
    this.activeQueueId = queueId;
    this.lastTickAt = performance.now();
    this.elapsedSec = 0;
    this.voicedSec = 0;
    this.currentPhraseSec = 0;
    this.sustainedVoicedSec = 0;
    this.phraseCount = 0;
    this.recentMidiWindow = [];
    this.pitchFrameWeightSum = 0;
    this.pitchFrameQualitySum = 0;
    this.stabilityWeightSum = 0;
    this.stabilityScoreSum = 0;
    this.snrDbSum = 0;
    this.voicedFrameCount = 0;
    this.pitchClassHist.fill(0);
    this.livePitchHz = null;
    this.liveNote = null;
    this.liveClarity = 0;
    this.liveInTune = false;
    this.unvoicedGraceSec = 0;
    this.btLatencyRemainingSec =
      this.captureProfile === 'bt_speaker_mic' ? this.btLatencyMs / 1000 : 0;
  }

  private async resolvePreferredDeviceId(): Promise<string> {
    if (this.sourceKind === 'phone') return '';
    if (this.selectedDeviceId) return this.selectedDeviceId;
    if (this.captureProfile === 'bt_speaker_mic') {
      const devices = await this.listDevices();
      const bt = devices.find(
        (d) => d.isBluetooth && d.deviceId && d.deviceId !== 'communications'
      );
      if (bt) return bt.deviceId;
    }
    return '';
  }

  private async ensureStream(): Promise<boolean> {
    if (this.stream && this.analyser && this.ctx) {
      const liveTrack = this.stream.getAudioTracks().some((t) => t.readyState === 'live');
      if (liveTrack) {
        if (this.ctx.state === 'suspended') {
          await this.ctx.resume().catch(() => {});
        }
        this.micConnected = true;
        return true;
      }
      this.stopStreamOnly();
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      this.micConnected = false;
      this.permissionError = 'Microphone API unavailable in this browser';
      return false;
    }

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!this.ctx) {
        // Use native hardware sampleRate instead of forcing 48000 so Bluetooth endpoints never glitch or re-route
        this.ctx = new AudioCtx({ latencyHint: 'interactive' });
      }
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume().catch(() => {});
      }

      const preferredDeviceId = await this.resolvePreferredDeviceId();
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: this.buildCaptureConstraints(this.captureProfile, preferredDeviceId),
        });
      } catch (firstErr) {
        // Fallback cleanly to default input if a saved Bluetooth deviceId changed after re-pairing
        if (preferredDeviceId) {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: this.buildCaptureConstraints(this.captureProfile, ''),
          });
        } else {
          throw firstErr;
        }
      }

      // If we unlocked permission for the first time in bt_speaker_mic mode without device labels earlier,
      // check if a dedicated Bluetooth input is now visible and switch to it automatically!
      const firstTrack = stream.getAudioTracks()[0];
      const currentSettingsId = firstTrack?.getSettings?.().deviceId ?? '';
      if (
        this.captureProfile === 'bt_speaker_mic' &&
        !this.selectedDeviceId &&
        firstTrack &&
        !isBluetoothAudioLabel(firstTrack.label || '')
      ) {
        const devices = await this.listDevices();
        const btDevice = devices.find(
          (d) =>
            d.isBluetooth &&
            d.deviceId &&
            d.deviceId !== 'communications' &&
            d.deviceId !== currentSettingsId
        );
        if (btDevice) {
          try {
            const btStream = await navigator.mediaDevices.getUserMedia({
              audio: this.buildCaptureConstraints(this.captureProfile, btDevice.deviceId),
            });
            stream.getTracks().forEach((t) => t.stop());
            stream = btStream;
          } catch {
            // keep working default stream
          }
        }
      }

      const activeTrack = stream.getAudioTracks()[0];
      this.activeResolvedDeviceId = activeTrack?.getSettings?.().deviceId ?? preferredDeviceId;

      // Mark non-amplified capture tracks as 'music' so Chromium never activates speech/call ducking
      if (activeTrack && 'contentHint' in activeTrack) {
        try {
          activeTrack.contentHint =
            this.captureProfile === 'phone_amp' ? 'speech' : 'music';
        } catch {
          // ignore
        }
      }

      // Self-heal if Bluetooth speaker-mic renegotiates or reconnects mid-song
      if (activeTrack) {
        const onEnded = () => {
          if (!this.activeQueueId) return;
          this.stopStreamOnly();
          if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
          this.reconnectTimer = window.setTimeout(() => {
            this.reconnectTimer = null;
            if (this.activeQueueId) {
              void this.ensureStream().then(() => this.emitSnapshot());
            }
          }, 650);
        };
        activeTrack.addEventListener('ended', onEnded);
        this.trackEndedCleanup = () => activeTrack.removeEventListener('ended', onEnded);
      }

      const source = this.ctx.createMediaStreamSource(stream);
      const isBtSpeakerMic = this.captureProfile === 'bt_speaker_mic';

      // Programmable Pre-Amp Input Boost (lifts quiet Bluetooth HFP / speaker-mic inputs cleanly)
      const preAmp = this.ctx.createGain();
      preAmp.gain.value = this.computeEffectivePreAmpGain();

      // Vocal Band-Pass Filter Chain:
      // - In bt_speaker_mic mode, cuts speaker woofer bass bleed below 115 Hz, boosts human vocal
      //   formants (+3.8 dB @ 1650 Hz) over backing track bleed, and rolls off above 3400 Hz.
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = isBtSpeakerMic ? 115 : 85;
      hp.Q.value = isBtSpeakerMic ? 0.75 : 0.707;

      const presence = this.ctx.createBiquadFilter();
      presence.type = 'peaking';
      presence.frequency.value = isBtSpeakerMic ? 1650 : 1800;
      presence.Q.value = isBtSpeakerMic ? 0.95 : 1.0;
      presence.gain.value = isBtSpeakerMic ? 3.8 : 2.5;

      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = isBtSpeakerMic ? 3400 : 3800;
      lp.Q.value = 0.707;

      const analyser = this.ctx.createAnalyser();
      analyser.fftSize = FRAME_SIZE;
      analyser.smoothingTimeConstant = 0.2;

      source.connect(preAmp);
      preAmp.connect(hp);
      hp.connect(presence);
      presence.connect(lp);
      lp.connect(analyser);

      this.stream = stream;
      this.sourceNode = source;
      this.preAmpGainNode = preAmp;
      this.hpFilter = hp;
      this.presenceFilter = presence;
      this.lpFilter = lp;
      this.analyser = analyser;
      this.micConnected = true;
      this.permissionError = null;
      return true;
    } catch (err) {
      this.micConnected = false;
      this.permissionError =
        err instanceof Error ? err.message : 'Microphone permission denied';
      return false;
    }
  }

  private processFrame(): void {
    if (!this.analyser || !this.ctx) return;

    const now = performance.now();
    const dt = Math.min(0.25, Math.max(0.01, (now - this.lastTickAt) / 1000));
    this.lastTickAt = now;

    if (this.muted) {
      this.liveLevel = 0;
      this.livePitchHz = null;
      this.liveNote = null;
      this.liveClarity = 0;
      this.liveInTune = false;
      this.currentPhraseSec = 0;
      if (!this.paused) {
        this.elapsedSec += dt;
      }
      this.emitSnapshot();
      return;
    }

    this.analyser.getFloatTimeDomainData(this.frameBuffer);
    const sampleRate = this.ctx.sampleRate;

    // 1. Meyda Spectral & Loudness Feature Extraction
    Meyda.bufferSize = FRAME_SIZE;
    Meyda.sampleRate = sampleRate;
    const features = Meyda.extract(
      ['rms', 'spectralFlatness', 'spectralCentroid', 'zcr', 'chroma'],
      this.frameBuffer
    );

    const rms = features?.rms ?? 0;
    const flatness = features?.spectralFlatness ?? 1;
    const chroma = features?.chroma;

    // 2. Pitchy McLeod Pitch Method (MPM) Fundamental Frequency + Harmonic Clarity
    const [pitchHz, clarity] = this.detector.findPitch(this.frameBuffer, sampleRate);

    // Smooth visual VU level (0..100) using perceptual dBFS curve
    const db = 20 * Math.log10(Math.max(1e-5, rms));
    const targetLevel = Math.max(0, Math.min(100, Math.round(((db + 52) / 42) * 100)));
    this.liveLevel = Math.round(this.liveLevel * 0.45 + targetLevel * 0.55);

    const isBtSpeakerMic = this.captureProfile === 'bt_speaker_mic';

    // Compensate initial Bluetooth audio/mic wireless delay before counting song elapsed window
    let effectiveDt = dt;
    if (!this.paused && this.btLatencyRemainingSec > 0) {
      if (effectiveDt <= this.btLatencyRemainingSec) {
        this.btLatencyRemainingSec -= effectiveDt;
        effectiveDt = 0;
      } else {
        effectiveDt -= this.btLatencyRemainingSec;
        this.btLatencyRemainingSec = 0;
      }
    }

    // Update adaptive room noise floor during unvoiced/quiet frames.
    // In bt_speaker_mic mode, resist upward creep from continuous backing music bleed!
    const isHumanPitchRange = pitchHz >= 75 && pitchHz <= 1100;
    const quietClarityCutoff = isBtSpeakerMic ? 0.38 : 0.45;
    const looksQuietOrNoise =
      rms < this.noiseFloorRms * (isBtSpeakerMic ? 1.3 : 1.45) ||
      clarity < quietClarityCutoff;
    if (looksQuietOrNoise) {
      const alpha = rms < this.noiseFloorRms ? 0.14 : isBtSpeakerMic ? 0.004 : 0.015;
      const maxFloor = isBtSpeakerMic ? 0.022 : 0.035;
      this.noiseFloorRms = Math.max(
        0.0018,
        Math.min(maxFloor, this.noiseFloorRms * (1 - alpha) + rms * alpha)
      );
    }

    // Voiced Human Singing Gate:
    // Tuned in bt_speaker_mic mode to tolerate built-in speaker hardware echo/reverb + Bluetooth mSBC codec
    const snrRatio = rms / Math.max(0.0018, this.noiseFloorRms);
    const minClarity = isBtSpeakerMic ? 0.53 : 0.68;
    const minSnr = isBtSpeakerMic ? 1.48 : 1.8;
    const minRms = isBtSpeakerMic ? 0.0028 : 0.0038;
    const maxFlatness = isBtSpeakerMic ? 0.58 : 0.45;

    const isVoiced =
      isHumanPitchRange &&
      clarity >= minClarity &&
      snrRatio >= minSnr &&
      rms >= minRms &&
      flatness < maxFlatness;

    if (isVoiced) {
      this.unvoicedGraceSec = 0;
      const rawMidi = 69 + 12 * Math.log2(pitchHz / 440);
      this.recentMidiWindow.push(rawMidi);
      if (this.recentMidiWindow.length > 5) {
        this.recentMidiWindow.shift();
      }
      const smoothedMidi = median(this.recentMidiWindow);
      const nearestMidi = Math.round(smoothedMidi);
      const centsOff = Math.abs(smoothedMidi - nearestMidi) * 100; // 0..50 cents

      this.livePitchHz = Math.round(pitchHz * 10) / 10;
      this.liveNote = midiToNoteName(nearestMidi);
      this.liveClarity = Number(clarity.toFixed(2));
      this.liveInTune =
        centsOff <= (isBtSpeakerMic ? 32 : 28) &&
        clarity >= (isBtSpeakerMic ? 0.62 : 0.76);

      if (!this.paused) {
        this.elapsedSec += effectiveDt;
        this.voicedSec += dt;
        this.voicedFrameCount++;

        const prevPhrase = this.currentPhraseSec;
        this.currentPhraseSec += dt;
        if (prevPhrase < 0.28 && this.currentPhraseSec >= 0.28) {
          this.phraseCount++;
        }
        if (this.currentPhraseSec >= 0.28) {
          this.sustainedVoicedSec += dt;
        }

        // Semitone intonation quality (echo-compensated in bt_speaker_mic mode)
        const centScore =
          centsOff <= 15 ? 100 : Math.max(38, 100 - ((centsOff - 15) / 35) * 62);
        const clarityFloor = isBtSpeakerMic ? 0.5 : 0.66;
        const claritySpan = isBtSpeakerMic ? 0.34 : 0.28;
        const clarityScore = Math.max(
          42,
          Math.min(100, ((clarity - clarityFloor) / claritySpan) * 100)
        );
        const frameQuality = centScore * 0.64 + clarityScore * 0.36;

        const weight = Math.min(2.0, 0.6 + clarity);
        this.pitchFrameQualitySum += frameQuality * weight;
        this.pitchFrameWeightSum += weight;

        // Short-window pitch steadiness (penalizes wild random cracking while rewarding held notes & smooth melody steps)
        if (this.recentMidiWindow.length >= 3) {
          const prev = this.recentMidiWindow[this.recentMidiWindow.length - 2];
          const stepSemitones = Math.abs(rawMidi - prev);
          const stepStability =
            stepSemitones <= 0.65
              ? 100
              : stepSemitones <= 2.5
                ? 88
                : stepSemitones <= 5
                  ? 72
                  : 45;
          this.stabilityScoreSum += stepStability * dt;
          this.stabilityWeightSum += dt;
        }

        // Accumulate 12-pitch-class histogram (Pitchy fundamental + Meyda chroma harmonics)
        const pc = ((nearestMidi % 12) + 12) % 12;
        this.pitchClassHist[pc] += dt * clarity * 1.4;
        if (Array.isArray(chroma) && chroma.length === 12) {
          for (let c = 0; c < 12; c++) {
            this.pitchClassHist[c] += (chroma[c] ?? 0) * dt * 0.25;
          }
        }

        const snrDb = Math.min(30, Math.max(3, 20 * Math.log10(snrRatio)));
        this.snrDbSum += snrDb;
      }
    } else {
      this.unvoicedGraceSec += dt;
      // Bridge micro Bluetooth packet jitter / speaker echo tail (<165ms) without snapping sustained phrase flow
      const graceLimit = isBtSpeakerMic ? 0.165 : 0.06;
      if (this.unvoicedGraceSec > graceLimit) {
        this.livePitchHz = null;
        this.liveNote = null;
        this.liveClarity = 0;
        this.liveInTune = false;
        this.currentPhraseSec = 0;
        if (this.recentMidiWindow.length > 0) {
          this.recentMidiWindow.shift();
        }
      }
      if (!this.paused) {
        this.elapsedSec += effectiveDt;
      }
    }

    this.emitSnapshot();
  }

  getTelemetry(): VocalTelemetry {
    const framePitchAvg =
      this.pitchFrameWeightSum > 0
        ? this.pitchFrameQualitySum / this.pitchFrameWeightSum
        : 0;
    const { keyName, consistencyScore } = estimateKeyConsistency(this.pitchClassHist);

    // 1. Pitch & Intonation Accuracy (0..100): semitone accuracy + clarity + diatonic key lock
    const pitchAccuracy =
      this.voicedSec < 0.25
        ? 0
        : Math.round(
            Math.max(
              0,
              Math.min(100, framePitchAvg * 0.68 + consistencyScore * 0.32)
            )
          );

    // 2. Sustain & Phrasing Flow (0..100): sustained phrase ratio + note stability
    const sustainedRatio =
      this.voicedSec > 0 ? Math.min(1, this.sustainedVoicedSec / this.voicedSec) : 0;
    const stabilityAvg =
      this.stabilityWeightSum > 0
        ? this.stabilityScoreSum / this.stabilityWeightSum
        : framePitchAvg;
    const sustainAndFlow =
      this.voicedSec < 0.25
        ? 0
        : Math.round(
            Math.max(
              0,
              Math.min(100, sustainedRatio * 100 * 0.52 + stabilityAvg * 0.48)
            )
          );

    // 3. Voice Projection & Presence (0..100): vocal SNR above noise floor + song participation
    // Karaoke songs include instrumental intros, interludes, and outros, so singing >= 32% of
    // active elapsed time earns 100% participation credit.
    const avgSnrDb =
      this.voicedFrameCount > 0 ? this.snrDbSum / this.voicedFrameCount : 0;
    const snrScore = Math.max(0, Math.min(100, ((avgSnrDb - 3) / 16) * 100));
    const effectiveElapsed = Math.max(1, this.elapsedSec);
    const targetVoicedRatio = effectiveElapsed < 12 ? 0.22 : 0.32;
    const participationScore = Math.max(
      0,
      Math.min(100, (this.voicedSec / (effectiveElapsed * targetVoicedRatio)) * 100)
    );
    const voiceProjection =
      this.voicedSec < 0.2
        ? 0
        : Math.round(
            Math.max(0, Math.min(100, snrScore * 0.45 + participationScore * 0.55))
          );

    return {
      queueId: this.activeQueueId,
      micConnected: this.micConnected,
      muted: this.muted,
      sessionId: this.sessionId,
      source: this.sourceKind,
      level: this.muted ? 0 : this.liveLevel,
      pitchHz: this.muted ? null : this.livePitchHz,
      note: this.muted ? null : this.liveNote,
      clarity: this.muted ? 0 : this.liveClarity,
      inTune: this.muted ? false : this.liveInTune,
      voicedSec: Number(this.voicedSec.toFixed(2)),
      elapsedSec: Number(this.elapsedSec.toFixed(2)),
      pitchAccuracy,
      sustainAndFlow,
      voiceProjection,
      detectedKey: keyName,
      updatedAt: Date.now(),
    };
  }

  private emitSnapshot(): void {
    if (this.listeners.size === 0) return;
    const snap = this.getTelemetry();
    for (const fn of this.listeners) {
      fn(snap);
    }
  }

  /**
   * Stops song polling & returns the final telemetry snapshot for scoring,
   * while keeping the MediaStream warm so the next song starts with zero mic prompt delay.
   */
  finalizeSong(expectedQueueId?: string): VocalTelemetry | null {
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.liveLevel = 0;
    this.livePitchHz = null;
    this.liveNote = null;
    this.liveInTune = false;

    if (!this.micConnected || !this.activeQueueId) return null;
    if (expectedQueueId && this.activeQueueId !== expectedQueueId) return null;
    return this.getTelemetry();
  }

  private stopStreamOnly(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.trackEndedCleanup) {
      this.trackEndedCleanup();
      this.trackEndedCleanup = null;
    }
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // ignore
      }
      this.sourceNode = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.analyser = null;
    this.preAmpGainNode = null;
    this.hpFilter = null;
    this.presenceFilter = null;
    this.lpFilter = null;
    this.activeResolvedDeviceId = '';
    this.micConnected = false;
  }

  release(): void {
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.activeQueueId = '';
    this.muted = false;
    this.stopStreamOnly();
    this.liveLevel = 0;
    this.livePitchHz = null;
    this.liveNote = null;
    this.liveInTune = false;
  }
}

export const vocalAnalyzer = new RealtimeVocalAnalyzer();
