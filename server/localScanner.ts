import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response } from 'express';
import {
  getSongByLocalPath,
  insertSong,
  removeMissingLocalSongs,
} from './db.js';

export const SONGS_DIR = path.resolve(process.cwd(), 'songs');
export const BACKGROUNDS_DIR = path.resolve(process.cwd(), 'backgrounds');

const VIDEO_EXTS = new Set(['.mp4', '.webm', '.mkv', '.mov']);
const BG_EXTS = new Set(['.mp4', '.webm', '.jpg', '.jpeg', '.png', '.webp']);

function parseLocalFilename(fileName: string): { title: string; artist: string } {
  const base = path.basename(fileName, path.extname(fileName)).replace(/_/g, ' ').trim();
  const dash = base.match(/^(.+?)\s+-\s+(.+)$/);
  if (dash) {
    return { artist: dash[1].trim(), title: dash[2].trim() };
  }
  return { title: base || 'Local Karaoke Video', artist: 'Local Video' };
}

function walkFiles(dir: string, exts: Set<string>, baseDir = dir): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, exts, baseDir));
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (exts.has(ext)) {
        results.push(path.relative(baseDir, full).replace(/\\/g, '/'));
      }
    }
  }
  return results;
}

export function scanLocalSongs(): { added: number; removed: number; totalLocal: number } {
  fs.mkdirSync(SONGS_DIR, { recursive: true });
  const files = walkFiles(SONGS_DIR, VIDEO_EXTS);
  const existingSet = new Set(files);

  let added = 0;
  for (const relPath of files) {
    if (!getSongByLocalPath(relPath)) {
      const { title, artist } = parseLocalFilename(relPath);
      insertSong({
        title,
        artist,
        category: 'Local',
        sourceType: 'local',
        localPath: relPath,
      });
      added++;
    }
  }

  const removed = removeMissingLocalSongs(existingSet);
  return { added, removed, totalLocal: files.length };
}

export function listBackgroundFiles(): string[] {
  fs.mkdirSync(BACKGROUNDS_DIR, { recursive: true });
  return walkFiles(BACKGROUNDS_DIR, BG_EXTS).map((rel) => `/backgrounds-media/${encodeURI(rel)}`);
}

export function startFolderWatchers(onSongsChange: () => void, onBackgroundsChange: () => void): void {
  fs.mkdirSync(SONGS_DIR, { recursive: true });
  fs.mkdirSync(BACKGROUNDS_DIR, { recursive: true });

  let songsTimer: NodeJS.Timeout | null = null;
  let bgTimer: NodeJS.Timeout | null = null;

  try {
    fs.watch(SONGS_DIR, { recursive: true }, () => {
      if (songsTimer) clearTimeout(songsTimer);
      songsTimer = setTimeout(() => {
        const res = scanLocalSongs();
        if (res.added > 0 || res.removed > 0) {
          console.log(`[localScanner] Rescanned songs/: +${res.added}, -${res.removed}`);
          onSongsChange();
        }
      }, 800);
    });
  } catch (err) {
    console.warn('[localScanner] Could not watch songs/ folder:', err);
  }

  try {
    fs.watch(BACKGROUNDS_DIR, { recursive: true }, () => {
      if (bgTimer) clearTimeout(bgTimer);
      bgTimer = setTimeout(() => {
        onBackgroundsChange();
      }, 600);
    });
  } catch (err) {
    console.warn('[localScanner] Could not watch backgrounds/ folder:', err);
  }
}

function getMimeType(ext: string): string {
  switch (ext.toLowerCase()) {
    case '.mp4':
      return 'video/mp4';
    case '.webm':
      return 'video/webm';
    case '.mkv':
      return 'video/x-matroska';
    case '.mov':
      return 'video/quicktime';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.png':
      return 'image/png';
    case '.webp':
      return 'image/webp';
    default:
      return 'application/octet-stream';
  }
}

export function streamSafeFile(baseDir: string, relPathParam: string, req: Request, res: Response): void {
  const decoded = decodeURIComponent(relPathParam);
  const resolved = path.resolve(baseDir, decoded);
  if (!resolved.startsWith(baseDir + path.sep) && resolved !== baseDir) {
    res.status(403).send('Forbidden');
    return;
  }
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    res.status(404).send('Not found');
    return;
  }

  const stat = fs.statSync(resolved);
  const fileSize = stat.size;
  const contentType = getMimeType(path.extname(resolved));
  const range = req.headers.range;

  if (range) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : Math.min(start + 4 * 1024 * 1024 - 1, fileSize - 1);
    const safeStart = isNaN(start) ? 0 : Math.max(0, Math.min(start, fileSize - 1));
    const safeEnd = isNaN(end) ? fileSize - 1 : Math.max(safeStart, Math.min(end, fileSize - 1));
    const chunkSize = safeEnd - safeStart + 1;

    res.writeHead(206, {
      'Content-Range': `bytes ${safeStart}-${safeEnd}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': contentType,
      'Cache-Control': 'no-cache',
    });
    fs.createReadStream(resolved, { start: safeStart, end: safeEnd }).pipe(res);
  } else {
    res.writeHead(200, {
      'Content-Length': fileSize,
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes',
    });
    fs.createReadStream(resolved).pipe(res);
  }
}
