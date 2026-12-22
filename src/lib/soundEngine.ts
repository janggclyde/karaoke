import type { ScoreTier, SoundboardClip, VoiceClip } from '../../shared/types';

const ALL_VOICE_CLIPS: VoiceClip[] = [
  '0',
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  'reserved',
  'invalid',
  'already-reserved',
  'clear',
  'superstar',
  'great',
  'good',
  'try-again',
];

class VideokeSoundEngine {
  private ctx: AudioContext | null = null;
  private voiceBuffers = new Map<VoiceClip, AudioBuffer>();
  private loadingPromise: Promise<void> | null = null;
  private voiceQueue: VoiceClip[] = [];
  private isSpeaking = false;
  private idleBgmTimer: number | null = null;
  private idleBgmRunning = false;
  private bgmStep = 0;

  // Optional PC Microphone Activity Meter
  private micStream: MediaStream | null = null;
  private micAnalyser: AnalyserNode | null = null;
  private micSampleTimer: number | null = null;
  private micEnergySamples: number[] = [];

  unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    if (!this.loadingPromise) {
      this.loadingPromise = this.preloadVoices();
    }
  }

  isUnlocked(): boolean {
    return Boolean(this.ctx && this.ctx.state === 'running');
  }

  private async preloadVoices(): Promise<void> {
    if (!this.ctx) return;
    await Promise.allSettled(
      ALL_VOICE_CLIPS.map(async (clip) => {
        try {
          const res = await fetch(`/audio/${clip}.wav`);
          if (!res.ok) return;
          const arr = await res.arrayBuffer();
          if (this.ctx) {
            const decoded = await this.ctx.decodeAudioData(arr);
            this.voiceBuffers.set(clip, decoded);
          }
        } catch {
          // ignore individual load error
        }
      })
    );
  }

  playKeypadBeep(freq = 1520, durationSec = 0.045, gainLevel = 0.14): void {
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(gainLevel, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.01);
  }

  playReserveChime(): void {
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [1046.5, 1318.5, 1567.98]; // C6, E6, G6 classic chime
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.065);
      gain.gain.setValueAtTime(0.18, now + idx * 0.065);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.065 + 0.28);
      osc.connect(gain).connect(this.ctx.destination);
      osc.start(now + idx * 0.065);
      osc.stop(now + idx * 0.065 + 0.3);
    });
  }

  playErrorBuzz(): void {
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    [0, 0.13].forEach((offset) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(210, now + offset);
      gain.gain.setValueAtTime(0.14, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.1);
      osc.connect(gain).connect(this.ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.11);
    });
  }

  enqueueVoice(clip: VoiceClip): void {
    this.unlock();
    // Classic Platinum feedback beep/chime paired with voiceover!
    if (/^[0-9]$/.test(clip)) {
      this.playKeypadBeep(1480, 0.04, 0.11);
    } else if (clip === 'reserved') {
      this.playReserveChime();
    } else if (clip === 'invalid' || clip === 'already-reserved') {
      this.playErrorBuzz();
    } else if (clip === 'clear') {
      this.playKeypadBeep(980, 0.06, 0.11);
    }

    // Keep queue crisp (cap backlog if someone mashes keypad rapidly)
    if (this.voiceQueue.length > 6) {
      this.voiceQueue = this.voiceQueue.slice(-3);
    }
    this.voiceQueue.push(clip);
    if (!this.isSpeaking) {
      void this.drainVoiceQueue();
    }
  }

  private async drainVoiceQueue(): Promise<void> {
    if (this.isSpeaking) return;
    this.isSpeaking = true;

    while (this.voiceQueue.length > 0) {
      const clip = this.voiceQueue.shift()!;
      if (this.loadingPromise) {
        await this.loadingPromise;
      }
      const buffer = this.voiceBuffers.get(clip);
      if (buffer && this.ctx) {
        await new Promise<void>((resolve) => {
          if (!this.ctx) {
            resolve();
            return;
          }
          const src = this.ctx.createBufferSource();
          const gain = this.ctx.createGain();
          src.buffer = buffer;
          gain.gain.value = 1.05;
          src.connect(gain).connect(this.ctx.destination);
          // Slight crisp cadence for consecutive digits
          const isDigit = /^[0-9]$/.test(clip);
          const nextIsDigit = this.voiceQueue[0] && /^[0-9]$/.test(this.voiceQueue[0]);
          if (isDigit && nextIsDigit) {
            const snappyMs = Math.max(180, Math.min(280, buffer.duration * 780));
            src.start();
            setTimeout(resolve, snappyMs);
          } else {
            src.onended = () => resolve();
            src.start();
          }
        });
      } else {
        // Fallback HTMLAudio if AudioContext not yet decoded
        await new Promise<void>((resolve) => {
          const audio = new Audio(`/audio/${clip}.wav`);
          audio.onended = () => resolve();
          audio.onerror = () => resolve();
          audio.play().catch(() => resolve());
        });
      }
    }

    this.isSpeaking = false;
  }

  playScoreFanfare(tier: ScoreTier): void {
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;

    // Classic Filipino videoke brass/trumpet fanfare!
    const sequence =
      tier === 'try_again'
        ? [
            { f: 392.0, t: 0, d: 0.18 },
            { f: 369.99, t: 0.2, d: 0.18 },
            { f: 349.23, t: 0.4, d: 0.18 },
            { f: 329.63, t: 0.6, d: 0.5 },
          ]
        : [
            { f: 523.25, t: 0.0, d: 0.13 }, // C5
            { f: 659.25, t: 0.13, d: 0.13 }, // E5
            { f: 783.99, t: 0.26, d: 0.13 }, // G5
            { f: 1046.5, t: 0.4, d: 0.22 }, // C6
            { f: 783.99, t: 0.64, d: 0.13 }, // G5
            { f: 1046.5, t: 0.78, d: 0.75 }, // C6 hold!
          ];

    for (const n of sequence) {
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();

      osc1.type = 'sawtooth';
      osc2.type = 'triangle';
      osc1.frequency.setValueAtTime(n.f, now + n.t);
      osc2.frequency.setValueAtTime(n.f * 1.004, now + n.t);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2400, now + n.t);

      gain.gain.setValueAtTime(0.001, now + n.t);
      gain.gain.linearRampToValueAtTime(0.2, now + n.t + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, now + n.t + n.d);

      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(gain).connect(this.ctx.destination);

      osc1.start(now + n.t);
      osc2.start(now + n.t);
      osc1.stop(now + n.t + n.d + 0.03);
      osc2.stop(now + n.t + n.d + 0.03);
    }

    if (tier !== 'try_again') {
      setTimeout(() => this.playSoundboard('applause'), 850);
    }
  }

  playSoundboard(clip: SoundboardClip): void {
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;

    if (clip === 'applause' || clip === 'cheer') {
      const duration = clip === 'cheer' ? 2.6 : 2.0;
      const sampleRate = this.ctx.sampleRate;
      const length = Math.floor(sampleRate * duration);
      const buffer = this.ctx.createBuffer(2, length, sampleRate);

      for (let ch = 0; ch < 2; ch++) {
        const data = buffer.getChannelData(ch);
        for (let i = 0; i < length; i++) {
          const t = i / sampleRate;
          const env =
            t < 0.2
              ? t / 0.2
              : t > duration - 0.5
                ? Math.max(0, (duration - t) / 0.5)
                : 1;
          // Rhythmic multi-hand clap texture
          const clapMod = 0.55 + 0.45 * Math.sin(t * (28 + ch * 7)) * Math.cos(t * 43);
          data[i] = (Math.random() * 2 - 1) * env * clapMod * 0.45;
        }
      }

      const noise = this.ctx.createBufferSource();
      noise.buffer = buffer;
      const bandpass = this.ctx.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.frequency.value = clip === 'cheer' ? 1400 : 1150;
      bandpass.Q.value = 0.7;

      const gain = this.ctx.createGain();
      gain.gain.value = 0.5;
      noise.connect(bandpass).connect(gain).connect(this.ctx.destination);
      noise.start(now);

      if (clip === 'cheer') {
        // Add joyful rising party whistle / whoop!
        const whistle = this.ctx.createOscillator();
        const wg = this.ctx.createGain();
        whistle.type = 'sine';
        whistle.frequency.setValueAtTime(750, now + 0.15);
        whistle.frequency.exponentialRampToValueAtTime(1650, now + 0.55);
        whistle.frequency.exponentialRampToValueAtTime(1250, now + 0.85);
        wg.gain.setValueAtTime(0.001, now + 0.15);
        wg.gain.linearRampToValueAtTime(0.14, now + 0.25);
        wg.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
        whistle.connect(wg).connect(this.ctx.destination);
        whistle.start(now + 0.15);
        whistle.stop(now + 0.95);
      }
      return;
    }

    if (clip === 'drumroll') {
      // Rapid building snare hits + final cymbal crash
      for (let i = 0; i < 24; i++) {
        const t = now + i * 0.062;
        const amp = 0.06 + (i / 24) * 0.22;
        const len = Math.floor(this.ctx.sampleRate * 0.055);
        const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let s = 0; s < len; s++) {
          d[s] = (Math.random() * 2 - 1) * Math.exp(-s / (len * 0.28));
        }
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        const hp = this.ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 900;
        const g = this.ctx.createGain();
        g.gain.value = amp;
        src.connect(hp).connect(g).connect(this.ctx.destination);
        src.start(t);
      }
      // Cymbal crash at 1.52s
      const crashLen = Math.floor(this.ctx.sampleRate * 1.1);
      const crashBuf = this.ctx.createBuffer(1, crashLen, this.ctx.sampleRate);
      const cd = crashBuf.getChannelData(0);
      for (let s = 0; s < crashLen; s++) {
        cd[s] = (Math.random() * 2 - 1) * Math.exp(-s / (crashLen * 0.35));
      }
      const crashSrc = this.ctx.createBufferSource();
      crashSrc.buffer = crashBuf;
      const crashFilter = this.ctx.createBiquadFilter();
      crashFilter.type = 'highpass';
      crashFilter.frequency.value = 2800;
      const cg = this.ctx.createGain();
      cg.gain.value = 0.35;
      crashSrc.connect(crashFilter).connect(cg).connect(this.ctx.destination);
      crashSrc.start(now + 1.52);
      return;
    }

    if (clip === 'airhorn') {
      // Iconic fiesta triple airhorn!
      const blasts = [
        { t: 0, d: 0.16 },
        { t: 0.2, d: 0.16 },
        { t: 0.4, d: 0.65 },
      ];
      for (const b of blasts) {
        for (const freq of [466.16, 474, 587.33, 932.33]) {
          const osc = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(freq, now + b.t);
          osc.frequency.linearRampToValueAtTime(freq * 0.985, now + b.t + b.d);
          g.gain.setValueAtTime(0.001, now + b.t);
          g.gain.linearRampToValueAtTime(0.09, now + b.t + 0.015);
          g.gain.setValueAtTime(0.085, now + b.t + b.d - 0.04);
          g.gain.exponentialRampToValueAtTime(0.001, now + b.t + b.d);
          osc.connect(g).connect(this.ctx.destination);
          osc.start(now + b.t);
          osc.stop(now + b.t + b.d + 0.02);
        }
      }
    }
  }

  // Soft retro Filipino videoke lounge/electric-piano waiting room BGM
  setIdleBgm(enabled: boolean): void {
    if (enabled && !this.idleBgmRunning) {
      this.unlock();
      this.idleBgmRunning = true;
      this.bgmStep = 0;

      // Gentle 4-chord warm lounge progression (Cmaj7 -> Am7 -> Dm7 -> G7)
      const chords = [
        [261.63, 329.63, 392.0, 493.88],
        [220.0, 261.63, 329.63, 392.0],
        [293.66, 349.23, 440.0, 523.25],
        [196.0, 246.94, 349.23, 392.0],
      ];

      const playStep = () => {
        if (!this.idleBgmRunning || !this.ctx || this.ctx.state !== 'running') return;
        const chord = chords[this.bgmStep % chords.length];
        this.bgmStep++;
        const now = this.ctx.currentTime;

        chord.forEach((freq, i) => {
          if (!this.ctx) return;
          const osc = this.ctx.createOscillator();
          const gain = this.ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now + i * 0.08);
          gain.gain.setValueAtTime(0.001, now + i * 0.08);
          gain.gain.linearRampToValueAtTime(0.028, now + i * 0.08 + 0.25);
          gain.gain.exponentialRampToValueAtTime(0.0008, now + 2.35);
          osc.connect(gain).connect(this.ctx.destination);
          osc.start(now + i * 0.08);
          osc.stop(now + 2.4);
        });
      };

      playStep();
      this.idleBgmTimer = window.setInterval(playStep, 2400);
    } else if (!enabled && this.idleBgmRunning) {
      this.idleBgmRunning = false;
      if (this.idleBgmTimer !== null) {
        clearInterval(this.idleBgmTimer);
        this.idleBgmTimer = null;
      }
    }
  }

  async startMicSampling(): Promise<boolean> {
    this.micEnergySamples = [];
    if (this.micStream && this.micAnalyser) {
      this.beginMicPoll();
      return true;
    }
    try {
      this.unlock();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!this.ctx) return false;
      const source = this.ctx.createMediaStreamSource(stream);
      const analyser = this.ctx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      this.micStream = stream;
      this.micAnalyser = analyser;
      this.beginMicPoll();
      return true;
    } catch {
      return false;
    }
  }

  private beginMicPoll(): void {
    if (this.micSampleTimer !== null) clearInterval(this.micSampleTimer);
    if (!this.micAnalyser) return;
    const data = new Uint8Array(this.micAnalyser.frequencyBinCount);
    this.micSampleTimer = window.setInterval(() => {
      if (!this.micAnalyser) return;
      this.micAnalyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) {
        const v = (data[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / data.length);
      this.micEnergySamples.push(Math.min(100, rms * 420));
    }, 250);
  }

  stopAndComputeMicEnergy(): number | null {
    if (this.micSampleTimer !== null) {
      clearInterval(this.micSampleTimer);
      this.micSampleTimer = null;
    }
    if (this.micEnergySamples.length < 4) return null;
    const activeSamples = this.micEnergySamples.filter((v) => v > 5);
    const activeRatio = activeSamples.length / this.micEnergySamples.length;
    const avgActive =
      activeSamples.length > 0
        ? activeSamples.reduce((a, b) => a + b, 0) / activeSamples.length
        : 0;
    this.micEnergySamples = [];
    return Math.round(Math.min(100, activeRatio * 65 + avgActive * 0.55));
  }

  releaseMic(): void {
    if (this.micSampleTimer !== null) {
      clearInterval(this.micSampleTimer);
      this.micSampleTimer = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
      this.micAnalyser = null;
    }
  }
}

export const soundEngine = new VideokeSoundEngine();
