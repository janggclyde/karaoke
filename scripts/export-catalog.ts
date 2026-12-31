import fs from 'node:fs';
import path from 'node:path';
import { getAllSongsCached, getDb } from '../server/db.js';

getDb();
const { songs, categoryCounts } = getAllSongsCached();

// Only include YouTube songs in the cloud static catalog (local files only exist on host PC)
const cloudSongs = songs.filter((s) => s.sourceType === 'youtube' && s.youtubeId);

// Compact tuple format to keep Vercel CDN payload super small (~350 KB raw, ~110 KB gzipped)
// [id, code, title, artist, categoryIndex, youtubeId, durationSec]
const CATEGORIES = [
  'OPM Classics',
  'OPM Rock',
  'English Classics',
  'Pop & Duets',
  '80s & 90s',
  'Local',
];

const rows = cloudSongs.map((s) => [
  s.id,
  s.code,
  s.title,
  s.artist,
  Math.max(0, CATEGORIES.indexOf(s.category)),
  s.youtubeId,
  s.durationSec ?? 210,
]);

const outPath = path.resolve(process.cwd(), 'public', 'catalog.json');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(
  outPath,
  JSON.stringify({
    version: 1,
    sorted: 'alpha',
    total: rows.length,
    categories: CATEGORIES,
    categoryCounts,
    rows,
  })
);

const sizeKb = (fs.statSync(outPath).size / 1024).toFixed(1);
console.log(`Exported ${rows.length} songs to ${outPath} (${sizeKb} KB)`);
