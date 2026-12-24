import type {
  ScoreBreakdown,
  ScoreTier,
  VocalTelemetry,
  VoiceClip,
} from './types.js';

export const SCORE_REMARKS: Record<ScoreTier, string[]> = {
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

function clampScore(val: number, min = 60, max = 100): number {
  return Math.max(min, Math.min(max, Math.round(val)));
}

function tierForScore(score: number): { tier: ScoreTier; voiceClip: VoiceClip } {
  if (score >= 95) return { tier: 'superstar', voiceClip: 'superstar' };
  if (score >= 89) return { tier: 'great', voiceClip: 'great' };
  if (score >= 82) return { tier: 'good', voiceClip: 'good' };
  return { tier: 'try_again', voiceClip: 'try-again' };
}

/**
 * Maps a 0..100 composite vocal index from real-time Pitchy + Meyda analysis
 * onto the classic 60..100 videoke rating scale deterministically (0% random roll).
 */
export function mapVocalIndexToVideokeScore(
  rawIndex: number,
  voicedSec: number,
  elapsedSec: number
): number {
  const effectiveElapsed = Math.max(1, elapsedSec);
  const participation = voicedSec / effectiveElapsed;

  // Almost complete silence while mic was active
  if (voicedSec < 1.2 || (effectiveElapsed >= 10 && participation < 0.035)) {
    return clampScore(60 + voicedSec * 4, 60, 67);
  }

  // Very brief vocalization (< 3.5s on a longer play)
  if (effectiveElapsed >= 14 && voicedSec < 3.5) {
    return clampScore(66 + (voicedSec / 3.5) * 9 + rawIndex * 0.06, 66, 76);
  }

  let mapped: number;
  if (rawIndex < 40) {
    // Off-pitch / weak mumbling -> 65..79
    mapped = 65 + (rawIndex / 40) * 14;
  } else if (rawIndex < 65) {
    // Casual / warming-up singing -> 79..89
    mapped = 79 + ((rawIndex - 40) / 25) * 10;
  } else if (rawIndex < 84) {
    // Clear, in-key, sustained singing -> 89..96
    mapped = 89 + ((rawIndex - 65) / 19) * 7;
  } else {
    // Superstar pitch clarity, diatonic key lock & strong sustain -> 96..100
    mapped = 96 + ((rawIndex - 84) / 16) * 4;
  }

  return clampScore(mapped, 60, 100);
}

/**
 * Computes the final synchronized karaoke score & breakdown for both Local PC Server
 * and Vercel/Supabase Cloud Engine.
 *
 * - When `micScoringEnabled` is true and real `VocalTelemetry` from an active mic exists,
 *   the score is 100% driven by the singer's real-time Pitch & Key Accuracy (46%),
 *   Sustain & Phrasing (29%), and Voice Projection & Presence (25%).
 * - When no mic is connected / permission wasn't granted / mic scoring is disabled,
 *   gracefully falls back to the classic Platinum family curve (78..100).
 */
export function computeSynchronizedScore(params: {
  micScoringEnabled: boolean;
  telemetry?: VocalTelemetry | null;
  legacyMicEnergy?: number | null;
  deterministicSeed?: number;
}): {
  score: number;
  tier: ScoreTier;
  remark: string;
  voiceClip: VoiceClip;
  breakdown?: ScoreBreakdown;
} {
  const { micScoringEnabled, telemetry, legacyMicEnergy, deterministicSeed } = params;

  // 1. Authoritative Real-Time Vocal DSP Path (Pitchy + Meyda telemetry)
  if (micScoringEnabled && telemetry && telemetry.micConnected && telemetry.elapsedSec >= 2.5) {
    const pitchAccuracy = clampScore(telemetry.pitchAccuracy, 0, 100);
    const sustainAndFlow = clampScore(telemetry.sustainAndFlow, 0, 100);
    const voiceProjection = clampScore(telemetry.voiceProjection, 0, 100);

    const rawIndex =
      pitchAccuracy * 0.46 + sustainAndFlow * 0.29 + voiceProjection * 0.25;

    const finalScore = mapVocalIndexToVideokeScore(
      rawIndex,
      telemetry.voicedSec,
      telemetry.elapsedSec
    );

    const { tier, voiceClip } = tierForScore(finalScore);
    const remarks = SCORE_REMARKS[tier];
    const pickIdx =
      typeof deterministicSeed === 'number'
        ? Math.abs(deterministicSeed) % remarks.length
        : Math.abs(Math.round(pitchAccuracy + sustainAndFlow + finalScore)) % remarks.length;

    const silentRemark =
      telemetry.voicedSec < 1.2 && telemetry.elapsedSec >= 10
        ? 'NO VOCALS DETECTED! GRAB THE MIC & SING!'
        : remarks[pickIdx];

    return {
      score: finalScore,
      tier,
      remark: silentRemark,
      voiceClip,
      breakdown: {
        micUsed: true,
        pitchAccuracy,
        sustainAndFlow,
        voiceProjection,
        voicedSec: Number(telemetry.voicedSec.toFixed(1)),
        elapsedSec: Number(telemetry.elapsedSec.toFixed(1)),
        detectedKey: telemetry.detectedKey,
      },
    };
  }

  // 2. Legacy / Simple Scalar Mic Energy Path (if provided by external caller)
  if (
    micScoringEnabled &&
    typeof legacyMicEnergy === 'number' &&
    !Number.isNaN(legacyMicEnergy)
  ) {
    const clampedEnergy = Math.max(0, Math.min(100, legacyMicEnergy));
    const finalScore =
      clampedEnergy < 8
        ? clampScore(64 + clampedEnergy, 60, 72)
        : clampScore(74 + clampedEnergy * 0.26, 74, 100);
    const { tier, voiceClip } = tierForScore(finalScore);
    const remarks = SCORE_REMARKS[tier];
    return {
      score: finalScore,
      tier,
      remark: remarks[finalScore % remarks.length],
      voiceClip,
    };
  }

  // 3. Classic Family Videoke Fallback Curve (when no microphone is attached or mic scoring is OFF)
  const roll = Math.random();
  let fallbackScore: number;
  if (roll < 0.14) fallbackScore = 97 + Math.floor(Math.random() * 4);
  else if (roll < 0.52) fallbackScore = 91 + Math.floor(Math.random() * 6);
  else if (roll < 0.88) fallbackScore = 84 + Math.floor(Math.random() * 7);
  else fallbackScore = 78 + Math.floor(Math.random() * 6);

  const { tier, voiceClip } = tierForScore(fallbackScore);
  const remarks = SCORE_REMARKS[tier];
  return {
    score: fallbackScore,
    tier,
    remark: remarks[Math.floor(Math.random() * remarks.length)],
    voiceClip,
  };
}
