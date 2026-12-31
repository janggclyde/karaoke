import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getSongInitialLetter, sortSongsAlphabetically } from '../shared/songSort.js';
import type {
  HallOfFameEntry,
  Song,
  SongCategory,
  SongSearchResult,
  SongSourceType,
} from '../shared/types.js';
import { SONG_CATEGORIES } from '../shared/types.js';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'karaoke.db');

let dbInstance: DatabaseSync | null = null;
let catalogCache: Song[] | null = null;
let categoryCountsCache: Record<string, number> | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;

    CREATE TABLE IF NOT EXISTS songs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      artist TEXT NOT NULL,
      category TEXT NOT NULL,
      source_type TEXT NOT NULL,
      youtube_id TEXT,
      local_path TEXT,
      duration_sec INTEGER,
      play_count INTEGER NOT NULL DEFAULT 0,
      search_text TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_songs_code ON songs(code);
    CREATE INDEX IF NOT EXISTS idx_songs_category ON songs(category);
    CREATE INDEX IF NOT EXISTS idx_songs_youtube_id ON songs(youtube_id);
    CREATE INDEX IF NOT EXISTS idx_songs_local_path ON songs(local_path);
    CREATE INDEX IF NOT EXISTS idx_songs_search_text ON songs(search_text);

    CREATE TABLE IF NOT EXISTS hall_of_fame (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      song_code TEXT NOT NULL,
      song_title TEXT NOT NULL,
      song_artist TEXT NOT NULL,
      singer_name TEXT NOT NULL,
      score INTEGER NOT NULL,
      remark TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_hof_score ON hall_of_fame(score DESC, created_at DESC);

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  dbInstance = db;
  return db;
}

export function invalidateCatalogCache(): void {
  catalogCache = null;
  categoryCountsCache = null;
}

function rowToSong(row: Record<string, unknown>): Song {
  return {
    id: Number(row.id),
    code: String(row.code),
    title: String(row.title),
    artist: String(row.artist),
    category: String(row.category) as SongCategory,
    sourceType: String(row.source_type) as SongSourceType,
    youtubeId: row.youtube_id ? String(row.youtube_id) : null,
    localPath: row.local_path ? String(row.local_path) : null,
    durationSec: row.duration_sec != null ? Number(row.duration_sec) : null,
    playCount: Number(row.play_count ?? 0),
  };
}

function makeSearchText(code: string, title: string, artist: string): string {
  return `${code} ${title} ${artist}`.toLowerCase().replace(/\s+/g, ' ').trim();
}

export const CATEGORY_CODE_STARTS: Record<SongCategory, number> = {
  'OPM Classics': 10001,
  'OPM Rock': 20001,
  'English Classics': 30001,
  'Pop & Duets': 40001,
  '80s & 90s': 50001,
  Local: 90001,
};

export function formatSongCode(num: number): string {
  return String(num).padStart(5, '0');
}

export function getNextAvailableCode(category: SongCategory): string {
  const db = getDb();
  const base = CATEGORY_CODE_STARTS[category] ?? 60001;
  const ceiling = base + 9998;

  const row = db
    .prepare(
      `SELECT MAX(CAST(code AS INTEGER)) AS maxCode
       FROM songs
       WHERE CAST(code AS INTEGER) >= ? AND CAST(code AS INTEGER) <= ?`
    )
    .get(base, ceiling) as { maxCode: number | null } | undefined;

  let candidate = row?.maxCode ? Number(row.maxCode) + 1 : base;
  if (candidate > ceiling) {
    // Fallback: find any unused 5-digit code starting from 60001
    const maxAny = db
      .prepare(`SELECT MAX(CAST(code AS INTEGER)) AS maxCode FROM songs WHERE CAST(code AS INTEGER) < 90000`)
      .get() as { maxCode: number | null } | undefined;
    candidate = Math.max(60001, Number(maxAny?.maxCode ?? 60000) + 1);
  }

  const checkStmt = db.prepare(`SELECT 1 FROM songs WHERE code = ?`);
  while (checkStmt.get(formatSongCode(candidate))) {
    candidate++;
  }
  return formatSongCode(candidate);
}

export function getSongByCode(rawInput: string): Song | null {
  const digits = rawInput.replace(/\D/g, '');
  if (!digits) return null;
  const db = getDb();

  // Exact match first, then 5-digit zero-padded match
  const exact = db.prepare(`SELECT * FROM songs WHERE code = ?`).get(digits) as
    | Record<string, unknown>
    | undefined;
  if (exact) return rowToSong(exact);

  if (digits.length < 5) {
    const padded = digits.padStart(5, '0');
    const match = db.prepare(`SELECT * FROM songs WHERE code = ?`).get(padded) as
      | Record<string, unknown>
      | undefined;
    if (match) return rowToSong(match);
  }
  return null;
}

export function getSongById(id: number): Song | null {
  const db = getDb();
  const row = db.prepare(`SELECT * FROM songs WHERE id = ?`).get(id) as
    | Record<string, unknown>
    | undefined;
  return row ? rowToSong(row) : null;
}

export function getSongByYouTubeId(youtubeId: string): Song | null {
  const db = getDb();
  const row = db.prepare(`SELECT * FROM songs WHERE youtube_id = ?`).get(youtubeId) as
    | Record<string, unknown>
    | undefined;
  return row ? rowToSong(row) : null;
}

export function getSongByLocalPath(localPath: string): Song | null {
  const db = getDb();
  const row = db.prepare(`SELECT * FROM songs WHERE local_path = ?`).get(localPath) as
    | Record<string, unknown>
    | undefined;
  return row ? rowToSong(row) : null;
}

export function getAllSongsCached(): { songs: Song[]; categoryCounts: Record<string, number> } {
  if (catalogCache && categoryCountsCache) {
    return { songs: catalogCache, categoryCounts: categoryCountsCache };
  }
  const db = getDb();
  const rows = db
    .prepare(`SELECT * FROM songs`)
    .all() as Record<string, unknown>[];
  const songs = sortSongsAlphabetically(rows.map(rowToSong));

  const counts: Record<string, number> = { All: songs.length };
  for (const cat of SONG_CATEGORIES) counts[cat] = 0;
  for (const s of songs) {
    counts[s.category] = (counts[s.category] ?? 0) + 1;
  }

  catalogCache = songs;
  categoryCountsCache = counts;
  return { songs, categoryCounts: counts };
}

export function getTotalSongCount(): number {
  const db = getDb();
  const row = db.prepare(`SELECT COUNT(*) AS cnt FROM songs`).get() as { cnt: number };
  return Number(row.cnt);
}

export function searchSongs(params: {
  q?: string;
  category?: string;
  letter?: string;
  offset?: number;
  limit?: number;
}): SongSearchResult {
  const { songs, categoryCounts } = getAllSongsCached();
  const q = (params.q ?? '').trim().toLowerCase();
  const category = params.category && params.category !== 'All' ? params.category : null;
  const letter = (params.letter ?? '').trim().toUpperCase();

  let filtered = songs;

  if (category) {
    filtered = filtered.filter((s) => s.category === category);
  }

  if (letter && letter !== 'ALL') {
    if (letter === '#') {
      filtered = filtered.filter((s) => getSongInitialLetter(s.title) === '#');
    } else {
      filtered = filtered.filter((s) => getSongInitialLetter(s.title) === letter);
    }
  }

  if (q) {
    const tokens = q.split(/\s+/).filter(Boolean);
    filtered = filtered.filter((s) => {
      const hay = `${s.code} ${s.title} ${s.artist}`.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });
  }

  const offset = Math.max(0, params.offset ?? 0);
  const limit = Math.min(500, Math.max(1, params.limit ?? 100));

  return {
    songs: filtered.slice(offset, offset + limit),
    total: filtered.length,
    categoryCounts,
  };
}

export function insertSong(input: {
  code?: string;
  title: string;
  artist: string;
  category: SongCategory;
  sourceType: SongSourceType;
  youtubeId?: string | null;
  localPath?: string | null;
  durationSec?: number | null;
}): Song {
  const db = getDb();
  const code = input.code
    ? formatSongCode(Number(input.code.replace(/\D/g, '') || 1))
    : getNextAvailableCode(input.category);

  const title = input.title.trim() || 'Untitled Song';
  const artist = input.artist.trim() || 'Unknown Artist';
  const searchText = makeSearchText(code, title, artist);

  const res = db
    .prepare(
      `INSERT INTO songs (code, title, artist, category, source_type, youtube_id, local_path, duration_sec, search_text)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      code,
      title,
      artist,
      input.category,
      input.sourceType,
      input.youtubeId ?? null,
      input.localPath ?? null,
      input.durationSec ?? null,
      searchText
    );

  invalidateCatalogCache();
  return getSongById(Number(res.lastInsertRowid))!;
}

export function updateSong(
  id: number,
  updates: Partial<{
    code: string;
    title: string;
    artist: string;
    category: SongCategory;
    youtubeId: string | null;
    durationSec: number | null;
  }>
): Song | null {
  const existing = getSongById(id);
  if (!existing) return null;

  const code = updates.code
    ? formatSongCode(Number(updates.code.replace(/\D/g, '') || existing.code))
    : existing.code;
  const title = (updates.title ?? existing.title).trim();
  const artist = (updates.artist ?? existing.artist).trim();
  const category = updates.category ?? existing.category;
  const youtubeId = updates.youtubeId !== undefined ? updates.youtubeId : existing.youtubeId;
  const durationSec = updates.durationSec !== undefined ? updates.durationSec : existing.durationSec;
  const searchText = makeSearchText(code, title, artist);

  const db = getDb();
  db.prepare(
    `UPDATE songs
     SET code = ?, title = ?, artist = ?, category = ?, youtube_id = ?, duration_sec = ?, search_text = ?
     WHERE id = ?`
  ).run(code, title, artist, category, youtubeId, durationSec, searchText, id);

  invalidateCatalogCache();
  return getSongById(id);
}

export function deleteSong(id: number): boolean {
  const db = getDb();
  const res = db.prepare(`DELETE FROM songs WHERE id = ?`).run(id);
  if (Number(res.changes) > 0) {
    invalidateCatalogCache();
    return true;
  }
  return false;
}

export function incrementPlayCount(id: number): void {
  const db = getDb();
  db.prepare(`UPDATE songs SET play_count = play_count + 1 WHERE id = ?`).run(id);
  invalidateCatalogCache();
}

export function removeMissingLocalSongs(existingRelPaths: Set<string>): number {
  const db = getDb();
  const locals = db
    .prepare(`SELECT id, local_path FROM songs WHERE source_type = 'local'`)
    .all() as Array<{ id: number; local_path: string }>;

  let removed = 0;
  const delStmt = db.prepare(`DELETE FROM songs WHERE id = ?`);
  for (const row of locals) {
    if (!existingRelPaths.has(row.local_path)) {
      delStmt.run(row.id);
      removed++;
    }
  }
  if (removed > 0) invalidateCatalogCache();
  return removed;
}

export function addHallOfFameEntry(entry: {
  songCode: string;
  songTitle: string;
  songArtist: string;
  singerName: string;
  score: number;
  remark: string;
}): HallOfFameEntry {
  const db = getDb();
  const now = Date.now();
  const res = db
    .prepare(
      `INSERT INTO hall_of_fame (song_code, song_title, song_artist, singer_name, score, remark, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      entry.songCode,
      entry.songTitle,
      entry.songArtist,
      entry.singerName || 'Guest Singer',
      entry.score,
      entry.remark,
      now
    );

  return {
    id: Number(res.lastInsertRowid),
    songCode: entry.songCode,
    songTitle: entry.songTitle,
    songArtist: entry.songArtist,
    singerName: entry.singerName || 'Guest Singer',
    score: entry.score,
    remark: entry.remark,
    createdAt: now,
  };
}

export function getHallOfFame(limit = 15): HallOfFameEntry[] {
  const db = getDb();
  // Show today's top scores first (last 24 hours), falling back to all-time if empty
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  let rows = db
    .prepare(
      `SELECT * FROM hall_of_fame WHERE created_at >= ? ORDER BY score DESC, created_at DESC LIMIT ?`
    )
    .all(cutoff, limit) as Record<string, unknown>[];

  if (rows.length === 0) {
    rows = db
      .prepare(`SELECT * FROM hall_of_fame ORDER BY score DESC, created_at DESC LIMIT ?`)
      .all(limit) as Record<string, unknown>[];
  }

  return rows.map((r) => ({
    id: Number(r.id),
    songCode: String(r.song_code),
    songTitle: String(r.song_title),
    songArtist: String(r.song_artist),
    singerName: String(r.singer_name),
    score: Number(r.score),
    remark: String(r.remark),
    createdAt: Number(r.created_at),
  }));
}

export function clearHallOfFame(): void {
  const db = getDb();
  db.prepare(`DELETE FROM hall_of_fame`).run();
}

export function getSetting(key: string): string | null {
  const db = getDb();
  const row = db.prepare(`SELECT value FROM settings WHERE key = ?`).get(key) as
    | { value: string }
    | undefined;
  return row ? row.value : null;
}

export function setSetting(key: string, value: string): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(key, value);
}

export function getRandomMarqueeSongs(count = 25): Song[] {
  const { songs } = getAllSongsCached();
  if (songs.length <= count) return songs;
  // Prioritize signature OPM Classics (10001-10150) mixed with random picks across the A-Z catalog
  const picked: Song[] = [];
  const usedIds = new Set<number>();
  const signaturePool = songs.filter((s) => {
    const n = Number(s.code);
    return n >= 10001 && n <= 10150;
  });
  const topTarget = Math.min(15, count, signaturePool.length);
  while (picked.length < topTarget) {
    const s = signaturePool[Math.floor(Math.random() * signaturePool.length)];
    if (!usedIds.has(s.id)) {
      usedIds.add(s.id);
      picked.push(s);
    }
  }
  while (picked.length < count && usedIds.size < songs.length) {
    const s = songs[Math.floor(Math.random() * songs.length)];
    if (!usedIds.has(s.id)) {
      usedIds.add(s.id);
      picked.push(s);
    }
  }
  return picked;
}
