import type { SongCategory } from '../shared/types.js';
import {
  CATEGORY_CODE_STARTS,
  formatSongCode,
  getDb,
  getTotalSongCount,
  invalidateCatalogCache,
} from '../server/db.js';
import { classifySongCategory, cleanKaraokeMeta } from '../server/youtube.js';

const TARGET_ADDITIONAL = Number(process.env.ADD_INTERNATIONAL ?? 1050);

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

// Clean, studio-grade international karaoke channels with minimal/zero intros
const INTERNATIONAL_NO_INTRO_CHANNELS: Array<{
  handle: string;
  label: string;
  defaultCategory: SongCategory;
  targetNew: number;
  maxPages: number;
}> = [
  { handle: '@karafun', label: 'KaraFun Karaoke', defaultCategory: 'English Classics', targetNew: 420, maxPages: 95 },
  { handle: '@ZoomKaraokeOfficial', label: 'Zoom Karaoke', defaultCategory: '80s & 90s', targetNew: 420, maxPages: 95 },
  { handle: '@StingrayKaraoke', label: 'Stingray Karaoke', defaultCategory: 'Pop & Duets', targetNew: 320, maxPages: 95 },
  { handle: '@Sing2Piano', label: 'Sing2Piano', defaultCategory: 'Pop & Duets', targetNew: 250, maxPages: 45 },
  { handle: '@PianoNest', label: 'PianoNest', defaultCategory: 'English Classics', targetNew: 200, maxPages: 40 },
];

interface RawVideoNode {
  videoId: string;
  rawTitle: string;
  durationSec: number;
}

interface HarvestedSong {
  title: string;
  artist: string;
  category: SongCategory;
  youtubeId: string;
  durationSec: number;
}

function parseDurationSec(raw: unknown): number {
  if (typeof raw === 'number') return raw;
  if (typeof raw === 'string') {
    const parts = raw.trim().split(':').map(Number);
    if (parts.some(Number.isNaN)) return 0;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return 0;
}

function normKey(title: string, artist: string): string {
  return `${title}::${artist}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function isIntroOrClutter(rawTitle: string): boolean {
  return /\b(with intro|spoken intro|extended intro|talking|commentary|live performance|live concert|medley|nonstop|non-stop|1 hour|2 hours|compilation|mashup|top 50|top 100|best of|full album|playlist|shorts|#shorts|tutorial|reaction|how to|live stream|challenge|mix \d|quiz|guess the|with vocals|guide melody)\b/i.test(
    rawTitle
  );
}

function findBadgeDuration(node: unknown): number {
  if (!node || typeof node !== 'object') return 0;
  if (Array.isArray(node)) {
    for (const item of node) {
      const d = findBadgeDuration(item);
      if (d > 0) return d;
    }
    return 0;
  }
  const obj = node as Record<string, unknown>;
  if (obj.thumbnailBadgeViewModel && typeof obj.thumbnailBadgeViewModel === 'object') {
    const t = (obj.thumbnailBadgeViewModel as { text?: string }).text;
    if (typeof t === 'string' && /^\d{1,2}:\d{2}(:\d{2})?$/.test(t.trim())) {
      return parseDurationSec(t);
    }
  }
  for (const v of Object.values(obj)) {
    if (v && typeof v === 'object') {
      const d = findBadgeDuration(v);
      if (d > 0) return d;
    }
  }
  return 0;
}

function walkYoutubeJson(node: unknown, videosOut: RawVideoNode[], tokensOut: string[]): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) walkYoutubeJson(item, videosOut, tokensOut);
    return;
  }

  const obj = node as Record<string, unknown>;

  if (obj.lockupViewModel && typeof obj.lockupViewModel === 'object') {
    const lv = obj.lockupViewModel as Record<string, unknown>;
    const videoId = typeof lv.contentId === 'string' ? lv.contentId : '';
    const metaWrap = lv.metadata as Record<string, unknown> | undefined;
    const meta = metaWrap?.lockupMetadataViewModel as Record<string, unknown> | undefined;
    const titleObj = meta?.title as { content?: string } | undefined;
    const rawTitle = typeof titleObj?.content === 'string' ? titleObj.content : '';
    const durationSec = findBadgeDuration(lv.contentImage);
    if (/^[a-zA-Z0-9_-]{11}$/.test(videoId) && rawTitle) {
      videosOut.push({ videoId, rawTitle, durationSec });
    }
    return;
  }

  if (obj.videoRenderer && typeof obj.videoRenderer === 'object') {
    const vr = obj.videoRenderer as Record<string, unknown>;
    const videoId = typeof vr.videoId === 'string' ? vr.videoId : '';
    let rawTitle = '';
    const titleObj = vr.title as Record<string, unknown> | undefined;
    if (titleObj) {
      if (typeof titleObj.simpleText === 'string') rawTitle = titleObj.simpleText;
      else if (Array.isArray(titleObj.runs)) {
        rawTitle = titleObj.runs
          .map((r) => (typeof (r as { text?: string }).text === 'string' ? (r as { text: string }).text : ''))
          .join('');
      }
    }
    const lenObj = vr.lengthText as { simpleText?: string } | undefined;
    const durationSec = parseDurationSec(lenObj?.simpleText ?? '');
    if (videoId && rawTitle) videosOut.push({ videoId, rawTitle, durationSec });
    return;
  }

  if (obj.continuationItemRenderer && typeof obj.continuationItemRenderer === 'object') {
    const cir = obj.continuationItemRenderer as Record<string, unknown>;
    const ep = cir.continuationEndpoint as Record<string, unknown> | undefined;
    const cc = ep?.continuationCommand as { token?: string } | undefined;
    if (cc?.token && typeof cc.token === 'string') tokensOut.push(cc.token);
    return;
  }

  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object') walkYoutubeJson(val, videosOut, tokensOut);
  }
}

function extractBalancedJson(source: string, marker: string): string | null {
  const idx = source.indexOf(marker);
  if (idx === -1) return null;
  const start = source.indexOf('{', idx + marker.length);
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
    } else {
      if (ch === '"') inString = true;
      else if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) return source.slice(start, i + 1);
      }
    }
  }
  return null;
}

async function harvestChannelNew(
  source: (typeof INTERNATIONAL_NO_INTRO_CHANNELS)[number],
  seenIds: Set<string>,
  seenKeys: Set<string>
): Promise<HarvestedSong[]> {
  const collected: HarvestedSong[] = [];
  try {
    const pageRes = await fetch(`https://www.youtube.com/${source.handle}/videos`, {
      headers: {
        'User-Agent': UA,
        'Accept-Language': 'en-US,en;q=0.9',
        Cookie: 'CONSENT=YES+cb.20210328-17-p0.en+FX+417',
      },
      signal: AbortSignal.timeout(15000),
    });
    if (!pageRes.ok) {
      console.log(`   [skip] ${source.handle}: HTTP ${pageRes.status}`);
      return collected;
    }

    const html = await pageRes.text();
    const apiKey = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1] ?? '';
    const clientVersion = html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/)?.[1] ?? '2.20260101.00.00';
    const visitorData = html.match(/"visitorData":"([^"]+)"/)?.[1] ?? '';
    const initialJsonStr =
      extractBalancedJson(html, 'var ytInitialData =') ||
      extractBalancedJson(html, 'window["ytInitialData"] =');
    if (!initialJsonStr) return collected;

    const initialData = JSON.parse(initialJsonStr);

    const ingest = (rawVideos: RawVideoNode[]) => {
      for (const rv of rawVideos) {
        if (collected.length >= source.targetNew) break;
        if (seenIds.has(rv.videoId)) continue;
        // Strict studio song length (1:20 to 7:30) filters out intros/teasers/compilations
        if (rv.durationSec > 0 && (rv.durationSec < 80 || rv.durationSec > 450)) continue;
        if (isIntroOrClutter(rv.rawTitle)) continue;

        const meta = cleanKaraokeMeta(rv.rawTitle, source.label);
        if (meta.title.length < 2) continue;

        const key = normKey(meta.title, meta.artist);
        if (seenKeys.has(key)) continue;

        let category = classifySongCategory(
          meta.title,
          meta.artist,
          source.label,
          source.defaultCategory
        );
        // Keep international harvest cleanly in English/International categories
        if (category === 'OPM Classics' || category === 'OPM Rock') {
          category = source.defaultCategory;
        }

        seenIds.add(rv.videoId);
        seenKeys.add(key);
        collected.push({
          title: meta.title,
          artist: meta.artist,
          category,
          youtubeId: rv.videoId,
          durationSec: rv.durationSec || 210,
        });
      }
    };

    const firstVids: RawVideoNode[] = [];
    const firstTokens: string[] = [];
    walkYoutubeJson(initialData, firstVids, firstTokens);
    ingest(firstVids);

    let token: string | null = firstTokens[0] ?? null;
    let pages = 1;

    while (token && apiKey && collected.length < source.targetNew && pages < source.maxPages) {
      try {
        const contRes = await fetch(
          `https://www.youtube.com/youtubei/v1/browse?key=${encodeURIComponent(apiKey)}&prettyPrint=false`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'User-Agent': UA,
              'Accept-Language': 'en-US,en;q=0.9',
              'X-Goog-Visitor-Id': visitorData,
            },
            body: JSON.stringify({
              context: {
                client: { clientName: 'WEB', clientVersion, visitorData, hl: 'en', gl: 'US' },
              },
              continuation: token,
            }),
            signal: AbortSignal.timeout(12000),
          }
        );
        if (!contRes.ok) break;
        const contJson = await contRes.json();
        const batchVids: RawVideoNode[] = [];
        const batchTokens: string[] = [];
        walkYoutubeJson(contJson, batchVids, batchTokens);
        if (batchVids.length === 0) break;
        ingest(batchVids);
        token = batchTokens[0] ?? null;
        pages++;
      } catch {
        break;
      }
    }

    console.log(
      `   [channel] ${source.label.padEnd(18)} -> +${String(collected.length).padStart(4)} new clean songs (${pages} pages)`
    );
  } catch (err) {
    console.warn(`   [warn] ${source.label}: ${(err as Error).message}`);
  }
  return collected;
}

async function main(): Promise<void> {
  const start = Date.now();
  const db = getDb();

  const existingRows = db
    .prepare(`SELECT youtube_id, title, artist FROM songs WHERE youtube_id IS NOT NULL`)
    .all() as Array<{ youtube_id: string; title: string; artist: string }>;

  const seenIds = new Set<string>(existingRows.map((r) => r.youtube_id));
  const seenKeys = new Set<string>(existingRows.map((r) => normKey(r.title, r.artist)));

  const beforeCount = getTotalSongCount();
  console.log(`Current DB: ${beforeCount} songs. Harvesting +${TARGET_ADDITIONAL} clean no-intro English & International songs...`);

  const batchResults = await Promise.all(
    INTERNATIONAL_NO_INTRO_CHANNELS.map((src) => harvestChannelNew(src, seenIds, seenKeys))
  );

  const allNew: HarvestedSong[] = [];
  for (const list of batchResults) {
    for (const s of list) {
      if (allNew.length >= TARGET_ADDITIONAL) break;
      allNew.push(s);
    }
  }

  // Allocate sequential 5-digit codes in English Classics / Pop & Duets / 80s & 90s
  const categoryNextCode: Record<SongCategory, number> = { ...CATEGORY_CODE_STARTS };
  for (const cat of Object.keys(CATEGORY_CODE_STARTS) as SongCategory[]) {
    const base = CATEGORY_CODE_STARTS[cat];
    const row = db
      .prepare(
        `SELECT MAX(CAST(code AS INTEGER)) AS maxCode
         FROM songs WHERE CAST(code AS INTEGER) >= ? AND CAST(code AS INTEGER) <= ?`
      )
      .get(base, base + 9998) as { maxCode: number | null } | undefined;
    if (row?.maxCode) categoryNextCode[cat] = Number(row.maxCode) + 1;
  }

  const usedCodes = new Set<string>(
    (db.prepare(`SELECT code FROM songs`).all() as Array<{ code: string }>).map((r) => r.code)
  );

  const allocCode = (cat: SongCategory): string => {
    let n = categoryNextCode[cat];
    while (usedCodes.has(formatSongCode(n))) n++;
    categoryNextCode[cat] = n + 1;
    const code = formatSongCode(n);
    usedCodes.add(code);
    return code;
  };

  const insertStmt = db.prepare(
    `INSERT OR IGNORE INTO songs (code, title, artist, category, source_type, youtube_id, local_path, duration_sec, search_text)
     VALUES (?, ?, ?, ?, 'youtube', ?, NULL, ?, ?)`
  );

  db.exec('BEGIN TRANSACTION');
  let inserted = 0;
  try {
    for (const s of allNew) {
      const code = allocCode(s.category);
      const searchText = `${code} ${s.title} ${s.artist}`.toLowerCase().replace(/\s+/g, ' ').trim();
      const res = insertStmt.run(
        code,
        s.title,
        s.artist,
        s.category,
        s.youtubeId,
        s.durationSec,
        searchText
      );
      if (Number(res.changes) > 0) inserted++;
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  invalidateCatalogCache();
  const afterCount = getTotalSongCount();
  const breakdown = db
    .prepare(`SELECT category, COUNT(*) AS cnt FROM songs GROUP BY category ORDER BY cnt DESC`)
    .all() as Array<{ category: string; cnt: number }>;

  console.log(`\n================================================`);
  console.log(`INTERNATIONAL HARVEST COMPLETE in ${((Date.now() - start) / 1000).toFixed(1)}s!`);
  console.log(`Added: +${inserted} | Total Songbook: ${afterCount}`);
  for (const b of breakdown) console.log(`  - ${b.category}: ${b.cnt}`);
  console.log(`================================================\n`);
}

main().catch((err) => {
  console.error('International harvest failed:', err);
  process.exit(1);
});
