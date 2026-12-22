import type { LyricLine, LyricVoice } from './types.js';

const LINE_TIME_RE = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const VOICE_TAG_RE = /^\s*\[(M|F|D|MALE|FEMALE|DUET)\]\s*/i;

function parseTimeMs(minStr: string, secStr: string, fracStr?: string): number {
  const min = Number(minStr);
  const sec = Number(secStr);
  let ms = 0;
  if (fracStr) {
    if (fracStr.length === 1) ms = Number(fracStr) * 100;
    else if (fracStr.length === 2) ms = Number(fracStr) * 10;
    else ms = Number(fracStr.slice(0, 3));
  }
  return Math.round((min * 60 + sec) * 1000 + ms);
}

function normalizeVoice(tag?: string): LyricVoice {
  if (!tag) return 'D';
  const u = tag.toUpperCase();
  if (u === 'M' || u === 'MALE') return 'M';
  if (u === 'F' || u === 'FEMALE') return 'F';
  return 'D';
}

export function formatLrcTime(ms: number): string {
  const clamped = Math.max(0, Math.round(ms));
  const totalSec = Math.floor(clamped / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  const cs = Math.floor((clamped % 1000) / 10);
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function parseLrc(lrcText: string): LyricLine[] {
  if (!lrcText || !lrcText.trim()) return [];
  const rawLines = lrcText.replace(/\r\n/g, '\n').split('\n');
  const parsed: Array<{ timeMs: number; text: string; voice: LyricVoice }> = [];

  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;

    // Collect all [mm:ss.xx] timestamps on this line (LRC supports repeated chorus lines on one line)
    const times: number[] = [];
    LINE_TIME_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = LINE_TIME_RE.exec(trimmed)) !== null) {
      times.push(parseTimeMs(m[1], m[2], m[3]));
    }
    if (times.length === 0) continue;

    // Remove timestamps + inline word timestamps <mm:ss.xx> for clean display text
    let text = trimmed
      .replace(LINE_TIME_RE, '')
      .replace(/<\d{1,2}:\d{2}(?:[.:]\d{1,3})?>/g, '')
      .trim();

    let voice: LyricVoice = 'D';
    const vm = text.match(VOICE_TAG_RE);
    if (vm) {
      voice = normalizeVoice(vm[1]);
      text = text.replace(VOICE_TAG_RE, '').trim();
    }

    // Skip metadata-only or blank marker lines (e.g. "[00:01.00] ♪" kept as instrumental break if empty)
    if (!text) continue;
    // Skip common credit/watermark lines baked into some LRCLIB entries
    if (/^(synced by|lyrics by|lrc by|made by|www\.)/i.test(text)) continue;

    for (const timeMs of times) {
      parsed.push({ timeMs, text, voice });
    }
  }

  parsed.sort((a, b) => a.timeMs - b.timeMs);

  // Compute smart endTimeMs per line so the Platinum sweep bar paces smoothly
  const result: LyricLine[] = parsed.map((item, idx) => {
    const next = parsed[idx + 1];
    // Estimate natural singing duration based on character count (clamped 1.6s..7.5s)
    const estimatedMs = Math.max(1600, Math.min(7200, item.text.length * 105));
    const endTimeMs = next
      ? Math.min(next.timeMs - 80, item.timeMs + estimatedMs)
      : item.timeMs + estimatedMs;
    return {
      timeMs: item.timeMs,
      endTimeMs: Math.max(item.timeMs + 700, endTimeMs),
      text: item.text,
      voice: item.voice,
    };
  });

  return result;
}

export function serializeLrc(lines: Array<{ timeMs: number; text: string; voice?: LyricVoice }>): string {
  return lines
    .filter((l) => l.text.trim().length > 0)
    .sort((a, b) => a.timeMs - b.timeMs)
    .map((l) => {
      const prefix = l.voice && l.voice !== 'D' ? `[${l.voice}] ` : '';
      return `[${formatLrcTime(l.timeMs)}] ${prefix}${l.text.trim()}`;
    })
    .join('\n');
}
