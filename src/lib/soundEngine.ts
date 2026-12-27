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

  playScoreRollTick(progress0to1: number): void {
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const clamped = Math.max(0, Math.min(1, progress0to1));
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(540 + clamped * 440, now);
    gain.gain.setValueAtTime(0.065, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.036);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.042);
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

  /**
   * Synthesizes a realistic, non-raspy stereo crowd applause buffer composed of ~175-230
   * discrete human hand-claps distributed across the stereo room.
   * Each individual clapper has a unique resonant palm-cavity bandpass (680-1480 Hz),
   * triple-micro-strike palm transient, Haas inter-aural stereo spread, and pinked
   * excitation so there is zero harsh white-noise static or sandpaper rasp.
   */
  private buildRealisticApplauseBuffer(
    ctx: AudioContext,
    durationSec: number,
    clapsPerSec: number
  ): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const totalSamples = Math.floor(sampleRate * durationSec);
    const buffer = ctx.createBuffer(2, totalSamples, sampleRate);
    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);

    const totalClaps = Math.round(durationSec * clapsPerSec);

    for (let c = 0; c < totalClaps; c++) {
      // Natural crowd density curve: brisk build-up, lively body, and distinct tapering claps at end
      const u = Math.random();
      const tStart =
        u < 0.84
          ? (u / 0.84) * (durationSec - 0.45)
          : durationSec - 0.45 + Math.pow((u - 0.84) / 0.16, 0.72) * 0.4;

      const crowdEnv =
        tStart < 0.14
          ? 0.3 + 0.7 * (tStart / 0.14)
          : tStart > durationSec - 0.65
            ? Math.max(0.08, Math.pow((durationSec - tStart) / 0.65, 1.25))
            : 1.0;

      const velocity = (0.45 + Math.random() * 0.55) * crowdEnv;
      const startSample = Math.floor(tStart * sampleRate);
      if (startSample >= totalSamples - 64) continue;

      // Per-person cupped-palm vs flat-palm cavity resonance (680..1460 Hz)
      const palmFreq = 680 + Math.random() * 780;
      const palmQ = 1.45 + Math.random() * 0.95;
      const fCoeff = Math.min(0.65, 2 * Math.sin((Math.PI * palmFreq) / sampleRate));
      const qDamp = 1 / palmQ;

      // Stereo placement + subtle Haas inter-aural delay (0..0.38 ms)
      const pan = (Math.random() * 2 - 1) * 0.84;
      const angle = ((pan + 1) * Math.PI) / 4;
      const gainL = Math.cos(angle) * velocity * 0.16;
      const gainR = Math.sin(angle) * velocity * 0.16;
      const haasSamples = Math.floor(Math.random() * (sampleRate * 0.00038));
      const delayL = pan > 0 ? haasSamples : 0;
      const delayR = pan < 0 ? haasSamples : 0;

      // Acoustic triple-micro-strike palm contact timings + smooth room decay
      const s2 = 0.0055 + Math.random() * 0.004;
      const s3 = s2 + 0.006 + Math.random() * 0.0045;
      const decayTau = 0.022 + Math.random() * 0.024;
      const clapLenSamples = Math.min(
        totalSamples - startSample,
        Math.floor((s3 + decayTau * 4.4) * sampleRate)
      );

      let low = 0;
      let band = 0;
      let warmNoise = 0;

      for (let i = 0; i < clapLenSamples; i++) {
        const dt = i / sampleRate;

        // Smooth 3-micro-strike handclap transient (1.2ms soft attack avoids digital clicks)
        let env = 0;
        if (dt < s2) {
          const a = Math.min(1, dt / 0.0012);
          env = a * Math.exp(-dt / 0.0055) * 0.72;
        } else if (dt < s3) {
          const d2 = dt - s2;
          const a = Math.min(1, d2 / 0.0011);
          env = a * Math.exp(-d2 / 0.006) * 0.86;
        } else {
          const d3 = dt - s3;
          const a = Math.min(1, d3 / 0.0012);
          env = a * (0.78 * Math.exp(-d3 / 0.011) + 0.34 * Math.exp(-d3 / decayTau));
        }

        // One-pole pinked/warmed excitation removes harsh high-frequency white-noise rasp
        const white = Math.random() * 2 - 1;
        warmNoise = warmNoise * 0.62 + white * 0.38;

        // 2-pole Chamberlin State-Variable Bandpass for organic fleshy palm pop
        low += fCoeff * band;
        const high = warmNoise - low - qDamp * band;
        band += fCoeff * high;

        // Blend resonant palm cavity pop + warm low-mid palm thump
        const sample = (band * 0.82 + low * 0.18) * env;

        const idxL = startSample + i + delayL;
        const idxR = startSample + i + delayR;
        if (idxL < totalSamples) left[idxL] += sample * gainL;
        if (idxR < totalSamples) right[idxR] += sample * gainR;
      }
    }

    // Soft-knee analog saturation so overlapping claps glue together smoothly without clipping
    for (let i = 0; i < totalSamples; i++) {
      left[i] = Math.tanh(left[i] * 1.15) * 0.85;
      right[i] = Math.tanh(right[i] * 1.15) * 0.85;
    }

    return buffer;
  }

  playSoundboard(clip: SoundboardClip): void {
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;

    if (clip === 'applause' || clip === 'cheer') {
      const duration = clip === 'cheer' ? 2.65 : 2.15;
      const density = clip === 'cheer' ? 92 : 76;
      const buffer = this.buildRealisticApplauseBuffer(this.ctx, duration, density);

      const claps = this.ctx.createBufferSource();
      claps.buffer = buffer;

      // Gentle room warmth shaping: clean out sub-mud <170 Hz and roll off >3.3 kHz so zero hiss remains
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 170;
      hp.Q.value = 0.707;

      const bodyBoost = this.ctx.createBiquadFilter();
      bodyBoost.type = 'peaking';
      bodyBoost.frequency.value = 920;
      bodyBoost.Q.value = 0.85;
      bodyBoost.gain.value = 2.2;

      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 3300;
      lp.Q.value = 0.707;

      const gain = this.ctx.createGain();
      gain.gain.value = 0.85;

      claps.connect(hp);
      hp.connect(bodyBoost);
      bodyBoost.connect(lp);
      lp.connect(gain);
      gain.connect(this.ctx.destination);
      claps.start(now);

      if (clip === 'cheer') {
        // Warm multi-voice celebratory crowd vowel swell ("Wooo / Yeah!") through vocal formants
        const cheerBus = this.ctx.createGain();
        cheerBus.gain.setValueAtTime(0.0001, now + 0.08);
        cheerBus.gain.linearRampToValueAtTime(0.22, now + 0.38);
        cheerBus.gain.setValueAtTime(0.2, now + 1.15);
        cheerBus.gain.exponentialRampToValueAtTime(0.001, now + 2.25);

        const formant1 = this.ctx.createBiquadFilter();
        formant1.type = 'bandpass';
        formant1.frequency.setValueAtTime(520, now + 0.08);
        formant1.frequency.linearRampToValueAtTime(730, now + 0.75);
        formant1.Q.value = 2.4;

        const formant2 = this.ctx.createBiquadFilter();
        formant2.type = 'bandpass';
        formant2.frequency.setValueAtTime(1020, now + 0.08);
        formant2.frequency.linearRampToValueAtTime(1320, now + 0.75);
        formant2.Q.value = 2.8;

        const smoothLp = this.ctx.createBiquadFilter();
        smoothLp.type = 'lowpass';
        smoothLp.frequency.value = 2400;

        const voicePitches = [220, 277.18, 329.63, 440, 554.37];
        for (const baseFreq of voicePitches) {
          const osc = this.ctx.createOscillator();
          const vGain = this.ctx.createGain();
          osc.type = 'sawtooth';
          const detune = 0.985 + Math.random() * 0.03;
          osc.frequency.setValueAtTime(baseFreq * detune * 0.9, now + 0.08);
          osc.frequency.exponentialRampToValueAtTime(baseFreq * detune * 1.08, now + 0.52);
          osc.frequency.exponentialRampToValueAtTime(baseFreq * detune * 1.02, now + 2.2);
          vGain.gain.value = 0.24;
          osc.connect(vGain);
          vGain.connect(formant1);
          vGain.connect(formant2);
          osc.start(now + 0.08);
          osc.stop(now + 2.3);
        }

        formant1.connect(smoothLp);
        formant2.connect(smoothLp);
        smoothLp.connect(cheerBus);
        cheerBus.connect(this.ctx.destination);
      }
      return;
    }

    if (clip === 'drumroll') {
      // Warm 30-stroke accelerating acoustic snare buzz roll + smooth bronze cymbal splash
      const strokes = 30;
      for (let i = 0; i < strokes; i++) {
        const progress = i / strokes;
        const t = now + i * 0.049;
        const amp = 0.055 + Math.pow(progress, 1.3) * 0.22;

        // 1. Warm snare drum head membrane thump
        const bodyOsc = this.ctx.createOscillator();
        const bodyGain = this.ctx.createGain();
        bodyOsc.type = 'triangle';
        bodyOsc.frequency.setValueAtTime(205, t);
        bodyOsc.frequency.exponentialRampToValueAtTime(132, t + 0.038);
        bodyGain.gain.setValueAtTime(amp * 0.55, t);
        bodyGain.gain.exponentialRampToValueAtTime(0.001, t + 0.042);
        bodyOsc.connect(bodyGain).connect(this.ctx.destination);
        bodyOsc.start(t);
        bodyOsc.stop(t + 0.046);

        // 2. Pinked snare wire snap (filtered smoothly so it never sounds papery/raspy)
        const len = Math.floor(this.ctx.sampleRate * 0.052);
        const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = buf.getChannelData(0);
        let warm = 0;
        for (let s = 0; s < len; s++) {
          warm = warm * 0.52 + (Math.random() * 2 - 1) * 0.48;
          const attack = Math.min(1, s / (this.ctx.sampleRate * 0.0015));
          d[s] = warm * attack * Math.exp(-s / (len * 0.3));
        }
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1550;
        bp.Q.value = 0.85;
        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 3900;
        const g = this.ctx.createGain();
        g.gain.value = amp;
        src.connect(bp).connect(lp).connect(g).connect(this.ctx.destination);
        src.start(t);
      }

      // Warm bronze cymbal crash at 1.48s
      const crashTime = now + 1.48;
      const crashLen = Math.floor(this.ctx.sampleRate * 1.25);
      const crashBuf = this.ctx.createBuffer(1, crashLen, this.ctx.sampleRate);
      const cd = crashBuf.getChannelData(0);
      let shimmerState = 0;
      for (let s = 0; s < crashLen; s++) {
        shimmerState = shimmerState * 0.42 + (Math.random() * 2 - 1) * 0.58;
        const attack = Math.min(1, s / (this.ctx.sampleRate * 0.004));
        cd[s] = shimmerState * attack * Math.exp(-s / (crashLen * 0.34));
      }
      const crashSrc = this.ctx.createBufferSource();
      crashSrc.buffer = crashBuf;
      const crashBp = this.ctx.createBiquadFilter();
      crashBp.type = 'bandpass';
      crashBp.frequency.value = 3800;
      crashBp.Q.value = 0.55;
      const crashLp = this.ctx.createBiquadFilter();
      crashLp.type = 'lowpass';
      crashLp.frequency.value = 6200;
      const cg = this.ctx.createGain();
      cg.gain.value = 0.36;
      crashSrc.connect(crashBp).connect(crashLp).connect(cg).connect(this.ctx.destination);
      crashSrc.start(crashTime);
      return;
    }

    if (clip === 'airhorn') {
      // Iconic fiesta triple airhorn routed through warm resonant horn bell flare filter!
      const blasts = [
        { t: 0, d: 0.16 },
        { t: 0.2, d: 0.16 },
        { t: 0.4, d: 0.68 },
      ];
      const hornFilter = this.ctx.createBiquadFilter();
      hornFilter.type = 'lowpass';
      hornFilter.frequency.value = 2350;
      hornFilter.Q.value = 1.25;
      hornFilter.connect(this.ctx.destination);

      for (const b of blasts) {
        for (const freq of [466.16, 473.8, 587.33, 932.33]) {
          const osc = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(freq * 0.96, now + b.t);
          osc.frequency.exponentialRampToValueAtTime(freq, now + b.t + 0.022);
          osc.frequency.linearRampToValueAtTime(freq * 0.988, now + b.t + b.d);
          g.gain.setValueAtTime(0.001, now + b.t);
          g.gain.linearRampToValueAtTime(0.095, now + b.t + 0.016);
          g.gain.setValueAtTime(0.088, now + b.t + b.d - 0.045);
          g.gain.exponentialRampToValueAtTime(0.001, now + b.t + b.d);
          osc.connect(g).connect(hornFilter);
          osc.start(now + b.t);
          osc.stop(now + b.t + b.d + 0.025);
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
}

export const soundEngine = new VideokeSoundEngine();
