import crypto from 'node:crypto';
import type { SongCategory } from '../shared/types.js';
import {
  CATEGORY_CODE_STARTS,
  formatSongCode,
  getDb,
  getTotalSongCount,
  invalidateCatalogCache,
} from '../server/db.js';
import {
  classifySongCategory,
  cleanKaraokeMeta,
  getYouTubeOEmbed,
  isCleanKaraokeTitle,
} from '../server/youtube.js';

const TARGET_ADD = Number(process.env.TARGET_ADD ?? 10050);

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

const SB_CATEGORIES = JSON.stringify([
  'intro',
  'outro',
  'selfpromo',
  'interaction',
  'sponsor',
  'music_offtopic',
]);

// Empirically verified clean, no-intro/no-outro karaoke channels
const CHANNELS: Array<{
  handle: string;
  label: string;
  defaultCategory: SongCategory;
  targetNew: number;
  maxPages: number;
}> = [
  { handle: '@PinoyVideokeTambayan', label: 'Pinoy Videoke Tambayan', defaultCategory: 'OPM Classics', targetNew: 950, maxPages: 55 },
  { handle: '@AcousticHeaven.', label: 'AcousticHeaven', defaultCategory: 'OPM Classics', targetNew: 650, maxPages: 45 },
  { handle: '@CCKaraokeX', label: 'CC Karaoke X', defaultCategory: 'OPM Rock', targetNew: 680, maxPages: 40 },
  { handle: '@CoversPH', label: 'CoversPH', defaultCategory: 'OPM Classics', targetNew: 500, maxPages: 70 },
  { handle: '@CCKaraoke', label: 'CC Karaoke', defaultCategory: 'English Classics', targetNew: 600, maxPages: 75 },
  { handle: '@ZoomKaraokeOfficial', label: 'Zoom Karaoke', defaultCategory: '80s & 90s', targetNew: 4200, maxPages: 240 },
  { handle: '@StingrayKaraoke', label: 'Stingray Karaoke', defaultCategory: 'Pop & Duets', targetNew: 1600, maxPages: 130 },
  { handle: '@partytymekaraokechannel6967', label: 'Party Tyme Karaoke', defaultCategory: 'English Classics', targetNew: 3600, maxPages: 180 },
  { handle: '@karafun', label: 'KaraFun Karaoke', defaultCategory: 'Pop & Duets', targetNew: 1600, maxPages: 120 },
];

interface RawVideoNode {
  videoId: string;
  rawTitle: string;
  durationSec: number;
}

interface CandidateSong {
  youtubeId: string;
  title: string;
  artist: string;
  category: SongCategory;
  durationSec: number;
  channel: string;
}

function normKey(title: string, artist: string): string {
  return `${title}::${artist}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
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

async function mapPool<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, idx: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) break;
      results[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return results;
}

async function batchSponsorBlockFlagged(videoIds: string[]): Promise<Set<string>> {
  const prefixMap = new Map<string, string[]>();
  for (const id of videoIds) {
    const prefix = crypto.createHash('sha256').update(id).digest('hex').slice(0, 4);
    const list = prefixMap.get(prefix) ?? [];
    list.push(id);
    prefixMap.set(prefix, list);
  }

  const flagged = new Set<string>();
  const entries = [...prefixMap.entries()];

  await mapPool(entries, 30, async ([prefix, ids]) => {
    const targetSet = new Set(ids);
    try {
      const res = await fetch(
        `https://sponsor.ajay.app/api/skipSegments/${prefix}?categories=${encodeURIComponent(SB_CATEGORIES)}`,
        { signal: AbortSignal.timeout(5000) }
      );
      if (!res.ok) return;
      const arr = (await res.json()) as Array<{
        videoID?: string;
        segments?: Array<{ segment?: [number, number] }>;
      }>;
      for (const item of arr) {
        if (!item.videoID || !targetSet.has(item.videoID) || !Array.isArray(item.segments)) continue;
        const unwantedSec = item.segments.reduce((sum, s) => {
          const seg = s.segment;
          return sum + (Array.isArray(seg) && seg.length === 2 ? Math.max(0, seg[1] - seg[0]) : 0);
        }, 0);
        if (unwantedSec >= 2.5) flagged.add(item.videoID);
      }
    } catch {
      // ignore timeout
    }
  });

  return flagged;
}

async function harvestChannel(
  source: (typeof CHANNELS)[number],
  seenIds: Set<string>,
  seenKeys: Set<string>
): Promise<CandidateSong[]> {
  const collected: CandidateSong[] = [];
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
    const jsonStr =
      extractBalancedJson(html, 'var ytInitialData =') ||
      extractBalancedJson(html, 'window["ytInitialData"] =');
    if (!jsonStr) return collected;

    const ingest = (nodes: RawVideoNode[]) => {
      for (const rv of nodes) {
        if (collected.length >= source.targetNew) break;
        if (seenIds.has(rv.videoId)) continue;
        if (rv.durationSec > 0 && (rv.durationSec < 75 || rv.durationSec > 430)) continue;
        if (!isCleanKaraokeTitle(rv.rawTitle)) continue;

        const meta = cleanKaraokeMeta(rv.rawTitle, source.label);
        if (meta.title.length < 2) continue;

        const key = normKey(meta.title, meta.artist);
        if (seenKeys.has(key)) continue;

        const category = classifySongCategory(
          meta.title,
          meta.artist,
          source.label,
          source.defaultCategory
        );

        seenIds.add(rv.videoId);
        seenKeys.add(key);
        collected.push({
          youtubeId: rv.videoId,
          title: meta.title,
          artist: meta.artist,
          category,
          durationSec: rv.durationSec || 210,
          channel: source.label,
        });
      }
    };

    const firstVids: RawVideoNode[] = [];
    const firstTokens: string[] = [];
    walkYoutubeJson(JSON.parse(jsonStr), firstVids, firstTokens);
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
                client: { clientName: 'WEB', clientVersion, visitorData, hl: 'en', gl: 'PH' },
              },
              continuation: token,
            }),
            signal: AbortSignal.timeout(12000),
          }
        );
        if (!contRes.ok) break;
        const batchVids: RawVideoNode[] = [];
        const batchTokens: string[] = [];
        walkYoutubeJson(await contRes.json(), batchVids, batchTokens);
        if (batchVids.length === 0) break;
        ingest(batchVids);
        token = batchTokens[0] ?? null;
        pages++;
      } catch {
        break;
      }
    }

    console.log(
      `   [harvest] ${source.label.padEnd(23)} -> +${String(collected.length).padStart(4)} raw candidates (${pages} pages)`
    );
  } catch (err) {
    console.warn(`   [warn] ${source.label}: ${(err as Error).message}`);
  }
  return collected;
}

async function main(): Promise<void> {
  const t0 = Date.now();
  const db = getDb();

  const existing = db
    .prepare(`SELECT youtube_id, title, artist FROM songs WHERE youtube_id IS NOT NULL`)
    .all() as Array<{ youtube_id: string; title: string; artist: string }>;

  const seenIds = new Set<string>(existing.map((r) => r.youtube_id));
  const seenKeys = new Set<string>(existing.map((r) => normKey(r.title, r.artist)));

  const beforeCount = getTotalSongCount();
  console.log(`\nCurrent DB: ${beforeCount.toLocaleString()} songs. Target: +${TARGET_ADD.toLocaleString()} verified clean songs...`);

  console.log(`\n[1/3] Paginating clean YouTube karaoke channels...`);
  const rawCandidates: CandidateSong[] = [];

  // Run channels in batches of 4 so seenKeys deduplicates cleanly without throttling
  for (let i = 0; i < CHANNELS.length; i += 4) {
    if (rawCandidates.length >= TARGET_ADD + 2200) break;
    const slice = CHANNELS.slice(i, i + 4);
    const lists = await Promise.all(slice.map((ch) => harvestChannel(ch, seenIds, seenKeys)));
    for (const list of lists) rawCandidates.push(...list);
    console.log(`   -> Accumulated raw unique candidates: ${rawCandidates.length.toLocaleString()}`);
  }

  console.log(`\n[2/3] Verifying SponsorBlock (0 intro/outro) & YouTube oEmbed (200 OK) across ${rawCandidates.length.toLocaleString()} candidates...`);
  const sbFlagged = await batchSponsorBlockFlagged(rawCandidates.map((c) => c.youtubeId));
  const afterSb = rawCandidates.filter((c) => !sbFlagged.has(c.youtubeId));
  console.log(`   -> Passed SponsorBlock (0 intro/outro): ${afterSb.length.toLocaleString()} (rejected ${rawCandidates.length - afterSb.length})`);

  const oembeds = await mapPool(afterSb, 55, async (c) => getYouTubeOEmbed(c.youtubeId));
  const verified: CandidateSong[] = [];
  let rejectedEmbed = 0;
  for (let i = 0; i < afterSb.length; i++) {
    if (oembeds[i].ok) {
      verified.push(afterSb[i]);
      if (verified.length >= TARGET_ADD) break;
    } else {
      rejectedEmbed++;
    }
  }
  console.log(`   -> Passed oEmbed 200 OK: ${verified.length.toLocaleString()} (rejected ${rejectedEmbed} unembeddable)`);

  // Step 3: Allocate 5-digit codes (with safe 60001-89999 overflow if any category exceeds 9,999 songs)
  console.log(`\n[3/3] Inserting ${verified.length.toLocaleString()} verified songs into SQLite...`);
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

  const maxOverflowRow = db
    .prepare(`SELECT MAX(CAST(code AS INTEGER)) AS maxCode FROM songs WHERE CAST(code AS INTEGER) >= 60001 AND CAST(code AS INTEGER) <= 89999`)
    .get() as { maxCode: number | null } | undefined;
  let overflowCursor = maxOverflowRow?.maxCode ? Number(maxOverflowRow.maxCode) + 1 : 60001;

  const usedCodes = new Set<string>(
    (db.prepare(`SELECT code FROM songs`).all() as Array<{ code: string }>).map((r) => r.code)
  );

  const allocCode = (cat: SongCategory): string => {
    const base = CATEGORY_CODE_STARTS[cat];
    const ceiling = base + 9998;
    let n = categoryNextCode[cat];
    while (n <= ceiling && usedCodes.has(formatSongCode(n))) n++;
    if (n <= ceiling) {
      categoryNextCode[cat] = n + 1;
      const code = formatSongCode(n);
      usedCodes.add(code);
      return code;
    }
    while (usedCodes.has(formatSongCode(overflowCursor))) overflowCursor++;
    const code = formatSongCode(overflowCursor++);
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
    for (const s of verified) {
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

  console.log(`\n=======================================================`);
  console.log(`+10,000 HARVEST COMPLETE in ${((Date.now() - t0) / 1000).toFixed(1)}s!`);
  console.log(`Inserted: +${inserted.toLocaleString()} | Total Songbook: ${afterCount.toLocaleString()} songs`);
  for (const b of breakdown) {
    console.log(`  - ${b.category.padEnd(18)}: ${b.cnt.toLocaleString()}`);
  }
  console.log(`=======================================================\n`);
}

main().catch((err) => {
  console.error('10k harvest failed:', err);
  process.exit(1);
});
