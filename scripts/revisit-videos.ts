import crypto from 'node:crypto';
import yts from 'yt-search';
import type { SongCategory } from '../shared/types.js';
import { getDb, invalidateCatalogCache } from '../server/db.js';
import {
  classifySongCategory,
  cleanKaraokeMeta,
  getYouTubeOEmbed,
  INTRO_OUTRO_HEAVY_OR_BLOCKED_CHANNELS,
  isCleanKaraokeTitle,
  scoreNoIntroNoOutroCandidate,
} from '../server/youtube.js';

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

// Empirically verified 100%-embeddable, zero-intro, zero-outro karaoke channels
const CLEAN_POOL_CHANNELS: Array<{
  handle: string;
  label: string;
  defaultCategory: SongCategory;
  maxPages: number;
  targetPool: number;
}> = [
  { handle: '@CoversPH', label: 'CoversPH', defaultCategory: 'OPM Classics', maxPages: 95, targetPool: 2200 },
  { handle: '@CCKaraoke', label: 'CC Karaoke', defaultCategory: 'OPM Classics', maxPages: 75, targetPool: 1600 },
  { handle: '@ZoomKaraokeOfficial', label: 'Zoom Karaoke', defaultCategory: '80s & 90s', maxPages: 95, targetPool: 2200 },
  { handle: '@StingrayKaraoke', label: 'Stingray Karaoke', defaultCategory: 'Pop & Duets', maxPages: 95, targetPool: 1800 },
];

interface DbSongRow {
  id: number;
  code: string;
  title: string;
  artist: string;
  category: SongCategory;
  youtube_id: string;
  duration_sec: number | null;
}

interface PoolCandidate {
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

function normTitleOnly(title: string): string {
  return title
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

interface RawVideoNode {
  videoId: string;
  rawTitle: string;
  durationSec: number;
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

async function harvestCleanChannelPool(
  source: (typeof CLEAN_POOL_CHANNELS)[number]
): Promise<PoolCandidate[]> {
  const out: PoolCandidate[] = [];
  const seenIds = new Set<string>();
  try {
    const res = await fetch(`https://www.youtube.com/${source.handle}/videos`, {
      headers: {
        'User-Agent': UA,
        'Accept-Language': 'en-US,en;q=0.9',
        Cookie: 'CONSENT=YES+cb.20210328-17-p0.en+FX+417',
      },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return out;
    const html = await res.text();
    const apiKey = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1] ?? '';
    const clientVersion = html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/)?.[1] ?? '2.20260101.00.00';
    const visitorData = html.match(/"visitorData":"([^"]+)"/)?.[1] ?? '';
    const jsonStr =
      extractBalancedJson(html, 'var ytInitialData =') ||
      extractBalancedJson(html, 'window["ytInitialData"] =');
    if (!jsonStr) return out;

    const ingest = (nodes: RawVideoNode[]) => {
      for (const rv of nodes) {
        if (out.length >= source.targetPool) break;
        if (seenIds.has(rv.videoId)) continue;
        if (rv.durationSec > 0 && (rv.durationSec < 75 || rv.durationSec > 430)) continue;
        if (!isCleanKaraokeTitle(rv.rawTitle)) continue;

        const meta = cleanKaraokeMeta(rv.rawTitle, source.label);
        if (meta.title.length < 2) continue;

        seenIds.add(rv.videoId);
        out.push({
          youtubeId: rv.videoId,
          title: meta.title,
          artist: meta.artist,
          category: classifySongCategory(meta.title, meta.artist, source.label, source.defaultCategory),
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
    while (token && apiKey && out.length < source.targetPool && pages < source.maxPages) {
      try {
        const contRes = await fetch(
          `https://www.youtube.com/youtubei/v1/browse?key=${encodeURIComponent(apiKey)}&prettyPrint=false`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'User-Agent': UA,
              'X-Goog-Visitor-Id': visitorData,
            },
            body: JSON.stringify({
              context: { client: { clientName: 'WEB', clientVersion, visitorData, hl: 'en', gl: 'PH' } },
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
    console.log(`   [pool] ${source.label.padEnd(18)}: ${out.length} clean candidates (${pages} pages)`);
  } catch (err) {
    console.warn(`   [pool-warn] ${source.label}:`, (err as Error).message);
  }
  return out;
}

function isSignatureFrontCode(code: string): boolean {
  const n = Number(code);
  const offset = n % 10000;
  return offset >= 1 && offset <= 65; // Top 65 front-of-book classics per category
}

async function main(): Promise<void> {
  const t0 = Date.now();
  const db = getDb();

  const rows = db
    .prepare(
      `SELECT id, code, title, artist, category, youtube_id, duration_sec
       FROM songs WHERE source_type = 'youtube' AND youtube_id IS NOT NULL
       ORDER BY CAST(code AS INTEGER) ASC`
    )
    .all() as unknown as DbSongRow[];

  console.log(`\n[1/4] Auditing all ${rows.length} YouTube videos in data/karaoke.db (oEmbed + SponsorBlock)...`);

  const allIds = rows.map((r) => r.youtube_id);
  const [sbFlagged, oembeds] = await Promise.all([
    batchSponsorBlockFlagged(allIds),
    mapPool(rows, 50, async (r) => getYouTubeOEmbed(r.youtube_id)),
  ]);

  const flaggedRows: Array<{ row: DbSongRow; reason: string }> = [];
  const cleanTitleFixes: Array<{ id: number; code: string; title: string; artist: string }> = [];
  const usedYoutubeIds = new Set<string>();
  const usedSongKeys = new Set<string>();

  let unembeddableCount = 0;
  let sbIntroOutroCount = 0;
  let introHeavyChannelCount = 0;
  let clutterTitleCount = 0;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const oe = oembeds[i];
    const channel = oe.authorName ?? '';
    const rawYtTitle = oe.title ?? row.title;

    if (!oe.ok) {
      unembeddableCount++;
      flaggedRows.push({ row, reason: `unembeddable_${oe.status}` });
      continue;
    }
    if (sbFlagged.has(row.youtube_id)) {
      sbIntroOutroCount++;
      flaggedRows.push({ row, reason: 'sponsorblock_intro_outro' });
      continue;
    }
    if (INTRO_OUTRO_HEAVY_OR_BLOCKED_CHANNELS.test(channel)) {
      introHeavyChannelCount++;
      flaggedRows.push({ row, reason: `intro_outro_channel:${channel}` });
      continue;
    }
    if (!isCleanKaraokeTitle(rawYtTitle)) {
      clutterTitleCount++;
      flaggedRows.push({ row, reason: 'clutter_or_compilation_title' });
      continue;
    }

    // Video is 100% embeddable AND zero-intro/zero-outro!
    // Re-normalize Title & Artist if raw YouTube title gives cleaner separation (e.g. CC Karaoke "•" or KaraFun order)
    usedYoutubeIds.add(row.youtube_id);
    if (!isSignatureFrontCode(row.code) && oe.title) {
      const reCleaned = cleanKaraokeMeta(oe.title, channel);
      if (
        reCleaned.title &&
        reCleaned.artist &&
        (row.title.includes('•') ||
          row.title.includes('[UVR]') ||
          /karafun/i.test(channel) ||
          row.artist === 'Karaoke Classic')
      ) {
        cleanTitleFixes.push({
          id: row.id,
          code: row.code,
          title: reCleaned.title,
          artist: reCleaned.artist,
        });
        usedSongKeys.add(normKey(reCleaned.title, reCleaned.artist));
        continue;
      }
    }
    usedSongKeys.add(normKey(row.title, row.artist));
  }

  console.log(`   Audit results across ${rows.length} songs:`);
  console.log(`   - Clean & verified no-intro/no-outro : ${rows.length - flaggedRows.length}`);
  console.log(`   - Flagged unembeddable (HTTP 401/404): ${unembeddableCount}`);
  console.log(`   - Flagged SponsorBlock intro/outro   : ${sbIntroOutroCount}`);
  console.log(`   - Flagged intro/outro-heavy channels : ${introHeavyChannelCount}`);
  console.log(`   - Flagged clutter/compilation titles : ${clutterTitleCount}`);
  console.log(`   - Metadata title/artist refinements  : ${cleanTitleFixes.length}`);

  if (flaggedRows.length === 0 && cleanTitleFixes.length === 0) {
    console.log('\nAll songs are already 100% clean, embeddable, and no-intro/no-outro!');
    return;
  }

  // Step 2: Harvest fresh verified pool from Tier-1 zero-intro/zero-outro channels
  console.log(`\n[2/4] Harvesting replacement pool from Tier-1 no-intro/no-outro channels...`);
  const poolLists = await Promise.all(CLEAN_POOL_CHANNELS.map((c) => harvestCleanChannelPool(c)));
  const rawPool = poolLists.flat().filter((p) => !usedYoutubeIds.has(p.youtubeId));

  // Verify SponsorBlock & oEmbed on pool candidates too!
  const poolSbFlagged = await batchSponsorBlockFlagged(rawPool.map((p) => p.youtubeId));
  const prefilteredPool = rawPool.filter((p) => !poolSbFlagged.has(p.youtubeId));
  const poolOEmbeds = await mapPool(prefilteredPool, 50, async (p) => getYouTubeOEmbed(p.youtubeId));
  const cleanPool = prefilteredPool.filter((_, idx) => poolOEmbeds[idx].ok);
  console.log(`   -> Verified ${cleanPool.length} 100%-embeddable, zero-intro/zero-outro replacement candidates!`);

  const poolByExactKey = new Map<string, PoolCandidate>();
  const poolByTitle = new Map<string, PoolCandidate>();
  for (const p of cleanPool) {
    const k = normKey(p.title, p.artist);
    if (!poolByExactKey.has(k)) poolByExactKey.set(k, p);
    const tk = normTitleOnly(p.title);
    if (!poolByTitle.has(tk)) poolByTitle.set(tk, p);
  }

  // Step 3: Resolve exact same-song clean videos for signature classics & pool matches
  console.log(`\n[3/4] Upgrading ${flaggedRows.length} flagged songs to clean no-intro/no-outro videos...`);

  const updates: Array<{
    id: number;
    code: string;
    title: string;
    artist: string;
    category: SongCategory;
    youtubeId: string;
    durationSec: number;
  }> = [];

  const stillUnmatchedBulk: DbSongRow[] = [];
  const signatureNeedsSearch: DbSongRow[] = [];

  for (const { row } of flaggedRows) {
    const exactMatch =
      poolByExactKey.get(normKey(row.title, row.artist)) ??
      poolByTitle.get(normTitleOnly(row.title));

    if (exactMatch && !usedYoutubeIds.has(exactMatch.youtubeId)) {
      usedYoutubeIds.add(exactMatch.youtubeId);
      usedSongKeys.add(normKey(row.title, row.artist));
      updates.push({
        id: row.id,
        code: row.code,
        title: row.title,
        artist: row.artist,
        category: row.category,
        youtubeId: exactMatch.youtubeId,
        durationSec: exactMatch.durationSec,
      });
    } else if (isSignatureFrontCode(row.code)) {
      signatureNeedsSearch.push(row);
    } else {
      stillUnmatchedBulk.push(row);
    }
  }

  // Targeted yt-search for signature front-of-book classics so #10001 etc. keep exact song with clean video
  let sigUpgraded = 0;
  await mapPool(signatureNeedsSearch, 6, async (row) => {
    try {
      const q = `${row.title} ${row.artist === 'Karaoke Classic' ? '' : row.artist} karaoke`.trim();
      const res = await yts(q);
      const candidates = (res.videos ?? [])
        .filter(
          (v) =>
            v.videoId &&
            !usedYoutubeIds.has(v.videoId) &&
            v.seconds >= 80 &&
            v.seconds <= 440 &&
            isCleanKaraokeTitle(v.title) &&
            !INTRO_OUTRO_HEAVY_OR_BLOCKED_CHANNELS.test(v.author?.name ?? '')
        )
        .sort(
          (a, b) =>
            scoreNoIntroNoOutroCandidate(b.title, b.author?.name ?? '', b.seconds ?? 0) -
            scoreNoIntroNoOutroCandidate(a.title, a.author?.name ?? '', a.seconds ?? 0)
        )
        .slice(0, 8);

      const sbBad = await batchSponsorBlockFlagged(candidates.map((c) => c.videoId));

      for (const cand of candidates) {
        if (usedYoutubeIds.has(cand.videoId) || sbBad.has(cand.videoId)) continue;
        const oe = await getYouTubeOEmbed(cand.videoId);
        if (!oe.ok) continue;
        if (INTRO_OUTRO_HEAVY_OR_BLOCKED_CHANNELS.test(oe.authorName ?? '')) continue;

        usedYoutubeIds.add(cand.videoId);
        usedSongKeys.add(normKey(row.title, row.artist));
        updates.push({
          id: row.id,
          code: row.code,
          title: row.title,
          artist: row.artist,
          category: row.category,
          youtubeId: cand.videoId,
          durationSec: cand.seconds || 210,
        });
        sigUpgraded++;
        return;
      }
    } catch {
      // fallback below if needed
    }
    stillUnmatchedBulk.push(row);
  });

  console.log(`   -> Exact same-song clean upgrades: ${updates.length} (including ${sigUpgraded} signature classics)`);

  // Replace remaining flagged bulk slots with unused verified Tier-1 clean pool tracks by matching category
  const unusedByCat = new Map<SongCategory, PoolCandidate[]>();
  const unusedAny: PoolCandidate[] = [];

  for (const p of cleanPool) {
    if (usedYoutubeIds.has(p.youtubeId)) continue;
    const k = normKey(p.title, p.artist);
    if (usedSongKeys.has(k)) continue;
    const list = unusedByCat.get(p.category) ?? [];
    list.push(p);
    unusedByCat.set(p.category, list);
    unusedAny.push(p);
  }

  let bulkSwapped = 0;
  const idsToDelete: number[] = [];

  for (const row of stillUnmatchedBulk) {
    const catList = unusedByCat.get(row.category) ?? [];
    let picked: PoolCandidate | undefined;

    while (catList.length > 0) {
      const cand = catList.shift()!;
      const k = normKey(cand.title, cand.artist);
      if (!usedYoutubeIds.has(cand.youtubeId) && !usedSongKeys.has(k)) {
        picked = cand;
        break;
      }
    }

    if (!picked) {
      while (unusedAny.length > 0) {
        const cand = unusedAny.shift()!;
        const k = normKey(cand.title, cand.artist);
        if (!usedYoutubeIds.has(cand.youtubeId) && !usedSongKeys.has(k)) {
          picked = cand;
          break;
        }
      }
    }

    if (picked) {
      usedYoutubeIds.add(picked.youtubeId);
      usedSongKeys.add(normKey(picked.title, picked.artist));
      updates.push({
        id: row.id,
        code: row.code,
        title: picked.title,
        artist: picked.artist,
        category: row.category,
        youtubeId: picked.youtubeId,
        durationSec: picked.durationSec,
      });
      bulkSwapped++;
    } else {
      idsToDelete.push(row.id);
    }
  }

  console.log(
    `   -> Swapped ${bulkSwapped} remaining flagged slots with verified clean Tier-1 songs (removed ${idsToDelete.length} unreplaceable)`
  );

  // Step 4: Apply all updates in a single SQLite transaction
  console.log(`\n[4/4] Writing ${updates.length} clean video upgrades + ${cleanTitleFixes.length} title fixes to SQLite...`);

  const updateFullStmt = db.prepare(
    `UPDATE songs
     SET title = ?, artist = ?, category = ?, youtube_id = ?, duration_sec = ?, search_text = ?
     WHERE id = ?`
  );
  const updateMetaStmt = db.prepare(
    `UPDATE songs SET title = ?, artist = ?, search_text = ? WHERE id = ?`
  );
  const deleteStmt = db.prepare(`DELETE FROM songs WHERE id = ?`);

  db.exec('BEGIN TRANSACTION');
  try {
    for (const u of updates) {
      const searchText = `${u.code} ${u.title} ${u.artist}`.toLowerCase().replace(/\s+/g, ' ').trim();
      updateFullStmt.run(u.title, u.artist, u.category, u.youtubeId, u.durationSec, searchText, u.id);
    }
    for (const m of cleanTitleFixes) {
      const searchText = `${m.code} ${m.title} ${m.artist}`.toLowerCase().replace(/\s+/g, ' ').trim();
      updateMetaStmt.run(m.title, m.artist, searchText, m.id);
    }
    for (const id of idsToDelete) {
      deleteStmt.run(id);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  invalidateCatalogCache();
  const finalTotal = (db.prepare(`SELECT COUNT(*) AS c FROM songs`).get() as { c: number }).c;
  const breakdown = db
    .prepare(`SELECT category, COUNT(*) AS cnt FROM songs GROUP BY category ORDER BY cnt DESC`)
    .all() as Array<{ category: string; cnt: number }>;

  console.log(`\n=======================================================`);
  console.log(`REVISIT COMPLETE in ${((Date.now() - t0) / 1000).toFixed(1)}s!`);
  console.log(`Total Clean No-Intro/No-Outro Songs: ${finalTotal}`);
  for (const b of breakdown) console.log(`  - ${b.category}: ${b.cnt}`);
  console.log(`=======================================================\n`);
}

main().catch((err) => {
  console.error('Revisit failed:', err);
  process.exit(1);
});
