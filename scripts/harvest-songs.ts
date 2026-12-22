import yts from 'yt-search';
import type { SongCategory } from '../shared/types.js';
import {
  CATEGORY_CODE_STARTS,
  formatSongCode,
  getDb,
  getTotalSongCount,
  invalidateCatalogCache,
} from '../server/db.js';
import { classifySongCategory, cleanKaraokeMeta } from '../server/youtube.js';

const TARGET_TOTAL = Number(process.env.TARGET_SONGS ?? 5050);

interface HarvestedSong {
  title: string;
  artist: string;
  category: SongCategory;
  youtubeId: string;
  durationSec: number;
}

const SIGNATURE_PINOY_CLASSICS: Array<{
  title: string;
  artist: string;
  category: SongCategory;
  query: string;
}> = [
  // OPM Classics (10001+)
  { title: 'Bakit Ngayon Ka Lang', artist: 'Ogie Alcasid & Regine Velasquez', category: 'OPM Classics', query: 'Bakit Ngayon Ka Lang Ogie Alcasid karaoke' },
  { title: 'Pusong Bato', artist: 'Aimee Torres', category: 'OPM Classics', query: 'Pusong Bato karaoke' },
  { title: 'Kahit Maputi Na Ang Buhok Ko', artist: 'Rey Valera', category: 'OPM Classics', query: 'Kahit Maputi Na Ang Buhok Ko karaoke' },
  { title: 'Sana Dalawa Ang Puso Ko', artist: "Bodjie's Law of Gravity", category: 'OPM Classics', query: 'Sana Dalawa Ang Puso Ko karaoke' },
  { title: 'Bakit Pa', artist: 'Jessa Zaragoza', category: 'OPM Classics', query: 'Bakit Pa Jessa Zaragoza karaoke' },
  { title: 'Nandito Ako', artist: 'Ogie Alcasid', category: 'OPM Classics', query: 'Nandito Ako Ogie Alcasid karaoke' },
  { title: 'Ikaw Lamang', artist: 'Silent Sanctuary', category: 'OPM Classics', query: 'Ikaw Lamang Silent Sanctuary karaoke' },
  { title: 'Kabet', artist: 'Gagong Rapper', category: 'OPM Classics', query: 'Kabet Gagong Rapper karaoke' },
  { title: 'Stupid Love', artist: 'Salbakuta', category: 'OPM Classics', query: 'Stupid Love Salbakuta karaoke' },
  { title: 'Di Ko Kayang Tanggapin', artist: 'April Boy Regino', category: 'OPM Classics', query: 'Di Ko Kayang Tanggapin April Boy Regino karaoke' },
  { title: 'Forevermore', artist: 'Side A', category: 'OPM Classics', query: 'Forevermore Side A karaoke' },
  { title: 'Rainbow', artist: 'South Border', category: 'OPM Classics', query: 'Rainbow South Border karaoke' },
  { title: 'Before I Let You Go', artist: 'Freestyle', category: 'OPM Classics', query: 'Before I Let You Go Freestyle karaoke' },
  { title: 'Tell Me Where It Hurts', artist: 'MYMP', category: 'OPM Classics', query: 'Tell Me Where It Hurts MYMP karaoke' },
  { title: 'Ikaw', artist: 'Yeng Constantino', category: 'OPM Classics', query: 'Ikaw Yeng Constantino karaoke' },
  { title: 'Tadhana', artist: 'Up Dharma Down', category: 'OPM Classics', query: 'Tadhana Up Dharma Down karaoke' },
  { title: 'Buwan', artist: 'Juan Karlos', category: 'OPM Classics', query: 'Buwan Juan Karlos karaoke' },
  { title: 'Kathang Isip', artist: 'Ben&Ben', category: 'OPM Classics', query: 'Kathang Isip Ben and Ben karaoke' },
  { title: 'Paubaya', artist: 'Moira Dela Torre', category: 'OPM Classics', query: 'Paubaya Moira Dela Torre karaoke' },
  { title: 'Pasilyo', artist: 'SunKissed Lola', category: 'OPM Classics', query: 'Pasilyo SunKissed Lola karaoke' },
  { title: 'Raining in Manila', artist: 'Lola Amour', category: 'OPM Classics', query: 'Raining in Manila Lola Amour karaoke' },
  { title: 'Anak', artist: 'Freddie Aguilar', category: 'OPM Classics', query: 'Anak Freddie Aguilar karaoke' },
  { title: 'Beer', artist: 'Itchyworms', category: 'OPM Classics', query: 'Beer Itchyworms karaoke' },
  { title: 'Ikaw At Ako', artist: 'Moira & Jason', category: 'OPM Classics', query: 'Ikaw At Ako Moira Jason karaoke' },
  { title: 'Tuwing Umuulan At Kapiling Ka', artist: 'Regine Velasquez', category: 'OPM Classics', query: 'Tuwing Umuulan At Kapiling Ka karaoke' },

  // OPM Rock & Bands (20001+)
  { title: 'Halik', artist: 'Aegis', category: 'OPM Rock', query: 'Halik Aegis karaoke' },
  { title: 'Luha', artist: 'Aegis', category: 'OPM Rock', query: 'Luha Aegis karaoke' },
  { title: 'Basang-Basa Sa Ulan', artist: 'Aegis', category: 'OPM Rock', query: 'Basang Basa Sa Ulan Aegis karaoke' },
  { title: 'Ang Huling El Bimbo', artist: 'Eraserheads', category: 'OPM Rock', query: 'Ang Huling El Bimbo Eraserheads karaoke' },
  { title: 'Pare Ko', artist: 'Eraserheads', category: 'OPM Rock', query: 'Pare Ko Eraserheads karaoke' },
  { title: 'With A Smile', artist: 'Eraserheads', category: 'OPM Rock', query: 'With A Smile Eraserheads karaoke' },
  { title: 'Harana', artist: 'Parokya Ni Edgar', category: 'OPM Rock', query: 'Harana Parokya Ni Edgar karaoke' },
  { title: 'Gitara', artist: 'Parokya Ni Edgar', category: 'OPM Rock', query: 'Gitara Parokya Ni Edgar karaoke' },
  { title: 'Kisapmata', artist: 'Rivermaya', category: 'OPM Rock', query: 'Kisapmata Rivermaya karaoke' },
  { title: '214', artist: 'Rivermaya', category: 'OPM Rock', query: '214 Rivermaya karaoke' },
  { title: 'Narda', artist: 'Kamikazee', category: 'OPM Rock', query: 'Narda Kamikazee karaoke' },
  { title: 'Huling Sayaw', artist: 'Kamikazee feat. Kyla', category: 'OPM Rock', query: 'Huling Sayaw Kamikazee karaoke' },
  { title: 'Laklak', artist: 'Teeth', category: 'OPM Rock', query: 'Laklak Teeth karaoke' },
  { title: 'Kung Wala Ka', artist: 'Hale', category: 'OPM Rock', query: 'Kung Wala Ka Hale karaoke' },
  { title: 'Jopay', artist: 'Mayonnaise', category: 'OPM Rock', query: 'Jopay Mayonnaise karaoke' },

  // English Classics & Ballads (30001+)
  { title: 'My Way', artist: 'Frank Sinatra', category: 'English Classics', query: 'My Way Frank Sinatra karaoke' },
  { title: 'Touch By Touch', artist: 'Joy', category: 'English Classics', query: 'Touch By Touch Joy karaoke' },
  { title: 'Through The Years', artist: 'Kenny Rogers', category: 'English Classics', query: 'Through The Years Kenny Rogers karaoke' },
  { title: 'Total Eclipse of the Heart', artist: 'Bonnie Tyler', category: 'English Classics', query: 'Total Eclipse of the Heart karaoke' },
  { title: 'I Will Always Love You', artist: 'Whitney Houston', category: 'English Classics', query: 'I Will Always Love You Whitney Houston karaoke' },
  { title: 'My Heart Will Go On', artist: 'Celine Dion', category: 'English Classics', query: 'My Heart Will Go On Celine Dion karaoke' },
  { title: 'Breathless', artist: 'The Corrs', category: 'English Classics', query: 'Breathless The Corrs karaoke' },
  { title: 'Careless Whisper', artist: 'George Michael', category: 'English Classics', query: 'Careless Whisper karaoke' },
  { title: 'Hotel California', artist: 'Eagles', category: 'English Classics', query: 'Hotel California karaoke' },
  { title: 'Bohemian Rhapsody', artist: 'Queen', category: 'English Classics', query: 'Bohemian Rhapsody Queen karaoke' },
  { title: 'Dancing Queen', artist: 'ABBA', category: 'English Classics', query: 'Dancing Queen ABBA karaoke' },
  { title: 'All Out Of Love', artist: 'Air Supply', category: 'English Classics', query: 'All Out Of Love Air Supply karaoke' },
  { title: 'Making Love Out of Nothing at All', artist: 'Air Supply', category: 'English Classics', query: 'Making Love Out of Nothing at All karaoke' },
  { title: '25 Minutes', artist: 'Michael Learns To Rock', category: 'English Classics', query: '25 Minutes Michael Learns To Rock karaoke' },
  { title: 'Paint My Love', artist: 'Michael Learns To Rock', category: 'English Classics', query: 'Paint My Love Michael Learns To Rock karaoke' },
  { title: 'Take Me Home Country Roads', artist: 'John Denver', category: 'English Classics', query: 'Take Me Home Country Roads karaoke' },
  { title: 'Top of the World', artist: 'Carpenters', category: 'English Classics', query: 'Top of the World Carpenters karaoke' },
  { title: 'Close To You', artist: 'Carpenters', category: 'English Classics', query: 'Close To You Carpenters karaoke' },
  { title: 'Always', artist: 'Bon Jovi', category: 'English Classics', query: 'Always Bon Jovi karaoke' },
  { title: 'I Want It That Way', artist: 'Backstreet Boys', category: 'English Classics', query: 'I Want It That Way Backstreet Boys karaoke' },
];

// Top authentic OPM & International karaoke YouTube channels
const CHANNEL_SOURCES: Array<{
  handle: string;
  label: string;
  defaultCategory: SongCategory;
  targetVideos: number;
}> = [
  { handle: '@CoversPH', label: 'CoversPH', defaultCategory: 'OPM Classics', targetVideos: 1400 },
  { handle: '@AtomicKaraoke', label: 'Atomic Karaoke', defaultCategory: 'OPM Classics', targetVideos: 850 },
  { handle: '@CCKaraoke', label: 'CC Karaoke', defaultCategory: 'OPM Classics', targetVideos: 750 },
  { handle: '@ZoomKaraokeOfficial', label: 'Zoom Karaoke', defaultCategory: '80s & 90s', targetVideos: 850 },
  { handle: '@karafun', label: 'KaraFun Karaoke', defaultCategory: 'English Classics', targetVideos: 850 },
  { handle: '@StingrayKaraoke', label: 'Stingray Karaoke', defaultCategory: 'Pop & Duets', targetVideos: 850 },
  { handle: '@SingKing', label: 'Sing King', defaultCategory: 'Pop & Duets', targetVideos: 900 },
  { handle: '@KaraokeVersionOfficial', label: 'Karaoke Version', defaultCategory: '80s & 90s', targetVideos: 700 },
];

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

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

function isBadTitle(rawTitle: string): boolean {
  return /\b(medley|nonstop|non-stop|1 hour|2 hours|compilation|mashup|top 50|top 100|best of|full album|playlist|shorts|#shorts|tutorial|reaction|how to|live stream|challenge|mix \d)\b/i.test(
    rawTitle
  );
}

interface RawVideoNode {
  videoId: string;
  rawTitle: string;
  durationSec: number;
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

function walkYoutubeJson(
  node: unknown,
  videosOut: RawVideoNode[],
  tokensOut: string[]
): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) walkYoutubeJson(item, videosOut, tokensOut);
    return;
  }

  const obj = node as Record<string, unknown>;

  // YouTube 2025/2026 lockupViewModel schema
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

  // Classic videoRenderer schema (fallback)
  if (obj.videoRenderer && typeof obj.videoRenderer === 'object') {
    const vr = obj.videoRenderer as Record<string, unknown>;
    const videoId = typeof vr.videoId === 'string' ? vr.videoId : '';
    let rawTitle = '';
    const titleObj = vr.title as Record<string, unknown> | undefined;
    if (titleObj) {
      if (typeof titleObj.simpleText === 'string') {
        rawTitle = titleObj.simpleText;
      } else if (Array.isArray(titleObj.runs)) {
        rawTitle = titleObj.runs
          .map((r) => (typeof (r as { text?: string }).text === 'string' ? (r as { text: string }).text : ''))
          .join('');
      }
    }
    const lenObj = vr.lengthText as { simpleText?: string } | undefined;
    const durationSec = parseDurationSec(lenObj?.simpleText ?? '');
    if (videoId && rawTitle) {
      videosOut.push({ videoId, rawTitle, durationSec });
    }
    return;
  }

  if (obj.continuationItemRenderer && typeof obj.continuationItemRenderer === 'object') {
    const cir = obj.continuationItemRenderer as Record<string, unknown>;
    const ep = cir.continuationEndpoint as Record<string, unknown> | undefined;
    const cc = ep?.continuationCommand as { token?: string } | undefined;
    if (cc?.token && typeof cc.token === 'string') {
      tokensOut.push(cc.token);
    }
    return;
  }

  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object') {
      walkYoutubeJson(val, videosOut, tokensOut);
    }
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
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
    } else {
      if (ch === '"') {
        inString = true;
      } else if (ch === '{') {
        depth++;
      } else if (ch === '}') {
        depth--;
        if (depth === 0) {
          return source.slice(start, i + 1);
        }
      }
    }
  }
  return null;
}

async function harvestChannelDirect(
  source: (typeof CHANNEL_SOURCES)[number],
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
    const apiKeyMatch = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/);
    const clientVerMatch = html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/);
    const initialJsonStr =
      extractBalancedJson(html, 'var ytInitialData =') ||
      extractBalancedJson(html, 'window["ytInitialData"] =');

    if (!initialJsonStr) {
      console.log(`   [skip] ${source.handle}: ytInitialData not found`);
      return collected;
    }

    const apiKey = apiKeyMatch?.[1] ?? '';
    const clientVersion = clientVerMatch?.[1] ?? '2.20250501.00.00';
    const visitorData = html.match(/"visitorData":"([^"]+)"/)?.[1] ?? '';
    const initialData = JSON.parse(initialJsonStr);

    const ingestBatch = (rawVideos: RawVideoNode[]) => {
      for (const rv of rawVideos) {
        if (collected.length >= source.targetVideos) break;
        if (seenIds.has(rv.videoId)) continue;
        if (rv.durationSec > 0 && (rv.durationSec < 60 || rv.durationSec > 600)) continue;
        if (isBadTitle(rv.rawTitle)) continue;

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
          title: meta.title,
          artist: meta.artist,
          category,
          youtubeId: rv.videoId,
          durationSec: rv.durationSec || 210,
        });
      }
    };

    const firstVideos: RawVideoNode[] = [];
    const firstTokens: string[] = [];
    walkYoutubeJson(initialData, firstVideos, firstTokens);
    ingestBatch(firstVideos);

    let token: string | null = firstTokens[0] ?? null;
    let pages = 1;
    const maxPages = Math.ceil(source.targetVideos / 25) + 12;

    while (token && apiKey && collected.length < source.targetVideos && pages < maxPages) {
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
                client: {
                  clientName: 'WEB',
                  clientVersion,
                  visitorData,
                  hl: 'en',
                  gl: 'PH',
                },
              },
              continuation: token,
            }),
            signal: AbortSignal.timeout(12000),
          }
        );

        if (!contRes.ok) break;
        const contJson = await contRes.json();
        const batchVideos: RawVideoNode[] = [];
        const batchTokens: string[] = [];
        walkYoutubeJson(contJson, batchVideos, batchTokens);

        if (batchVideos.length === 0) break;
        ingestBatch(batchVideos);
        token = batchTokens[0] ?? null;
        pages++;
      } catch {
        break;
      }
    }

    console.log(
      `   [channel] ${source.label.padEnd(18)} -> ${String(collected.length).padStart(4)} songs (${pages} pages)`
    );
  } catch (err) {
    console.warn(`   [warn] ${source.label}: ${(err as Error).message}`);
  }
  return collected;
}

async function harvestSignatureClassics(
  seenIds: Set<string>,
  seenKeys: Set<string>
): Promise<HarvestedSong[]> {
  const results: HarvestedSong[] = [];
  const concurrency = 6;

  for (let i = 0; i < SIGNATURE_PINOY_CLASSICS.length; i += concurrency) {
    const batch = SIGNATURE_PINOY_CLASSICS.slice(i, i + concurrency);
    const settled = await Promise.allSettled(
      batch.map(async (item) => {
        const key = normKey(item.title, item.artist);
        if (seenKeys.has(key)) return null;
        const res = await yts(item.query);
        const match = (res.videos ?? []).find(
          (v) => v.videoId && v.seconds >= 90 && v.seconds <= 540 && !isBadTitle(v.title)
        );
        if (!match) return null;
        return {
          title: item.title,
          artist: item.artist,
          category: item.category,
          youtubeId: match.videoId,
          durationSec: match.seconds ?? 210,
        } satisfies HarvestedSong;
      })
    );

    for (const s of settled) {
      if (s.status === 'fulfilled' && s.value) {
        const v = s.value;
        const key = normKey(v.title, v.artist);
        if (!seenIds.has(v.youtubeId) && !seenKeys.has(key)) {
          seenIds.add(v.youtubeId);
          seenKeys.add(key);
          results.push(v);
        }
      }
    }
  }
  return results;
}

async function main(): Promise<void> {
  const start = Date.now();
  const db = getDb();

  const existingRows = db
    .prepare(`SELECT youtube_id, title, artist FROM songs WHERE youtube_id IS NOT NULL`)
    .all() as Array<{ youtube_id: string; title: string; artist: string }>;

  const seenIds = new Set<string>(existingRows.map((r) => r.youtube_id));
  const seenKeys = new Set<string>(existingRows.map((r) => normKey(r.title, r.artist)));

  const currentCount = getTotalSongCount();
  console.log(`Current DB songs: ${currentCount}. Target: ${TARGET_TOTAL}`);

  const allHarvested: HarvestedSong[] = [];

  // Step 1: Ensure signature classics are present
  const signatures = await harvestSignatureClassics(seenIds, seenKeys);
  if (signatures.length > 0) {
    console.log(`[1/2] Added ${signatures.length} signature Filipino classics.`);
    allHarvested.push(...signatures);
  }

  // Step 2: Direct YouTube Channel pagination across top OPM & International Karaoke channels
  const needed = Math.max(0, TARGET_TOTAL - currentCount - allHarvested.length);
  if (needed > 0) {
    console.log(`\n[2/2] Harvesting real YouTube karaoke channels (need +${needed})...`);
    // Run 4 channels concurrently for fast throughput
    for (let i = 0; i < CHANNEL_SOURCES.length; i += 4) {
      if (currentCount + allHarvested.length >= TARGET_TOTAL + 100) break;
      const batch = CHANNEL_SOURCES.slice(i, i + 4);
      const batchResults = await Promise.all(
        batch.map((src) => harvestChannelDirect(src, seenIds, seenKeys))
      );
      for (const list of batchResults) {
        allHarvested.push(...list);
      }
      console.log(`   -> Total in DB + harvested so far: ${currentCount + allHarvested.length}`);
    }
  }

  // Write to SQLite in a single fast transaction with 5-digit Platinum category codes
  console.log(`\nWriting ${allHarvested.length} new real karaoke songs into SQLite...`);
  const categoryNextCode: Record<SongCategory, number> = { ...CATEGORY_CODE_STARTS };
  for (const cat of Object.keys(CATEGORY_CODE_STARTS) as SongCategory[]) {
    const base = CATEGORY_CODE_STARTS[cat];
    const row = db
      .prepare(
        `SELECT MAX(CAST(code AS INTEGER)) AS maxCode
         FROM songs WHERE CAST(code AS INTEGER) >= ? AND CAST(code AS INTEGER) <= ?`
      )
      .get(base, base + 9998) as { maxCode: number | null } | undefined;
    if (row?.maxCode) {
      categoryNextCode[cat] = Number(row.maxCode) + 1;
    }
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
    for (const s of allHarvested) {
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
  const finalCount = getTotalSongCount();
  const breakdown = db
    .prepare(`SELECT category, COUNT(*) AS cnt FROM songs GROUP BY category ORDER BY cnt DESC`)
    .all() as Array<{ category: string; cnt: number }>;

  const elapsedSec = ((Date.now() - start) / 1000).toFixed(1);
  console.log(`\n================================================`);
  console.log(`HARVEST COMPLETE in ${elapsedSec}s!`);
  console.log(`Inserted: ${inserted} | Total in Songbook: ${finalCount}`);
  for (const b of breakdown) {
    console.log(`  - ${b.category}: ${b.cnt}`);
  }
  console.log(`================================================\n`);
}

main().catch((err) => {
  console.error('Harvest failed:', err);
  process.exit(1);
});
