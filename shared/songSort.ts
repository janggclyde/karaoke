import type { Song } from './types.js';

const COLLATOR = new Intl.Collator('en', {
  numeric: true,
  sensitivity: 'base',
});

function toSortableText(raw: string): string {
  return raw
    .replace(/\uFFFD/g, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/^[^a-zA-Z0-9]+/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function getTitleBucket(sortableTitle: string): number {
  if (!sortableTitle) return 2;
  const ch = sortableTitle.charCodeAt(0);
  // 'a'..'z' -> Bucket 0 (A-Z first)
  if (ch >= 97 && ch <= 122) return 0;
  // '0'..'9' -> Bucket 1 (0-9 after Z)
  if (ch >= 48 && ch <= 57) return 1;
  return 2;
}

export function getSongInitialLetter(title: string): string {
  const key = toSortableText(title);
  if (!key) return '#';
  const ch = key.charCodeAt(0);
  if (ch >= 97 && ch <= 122) return key[0].toUpperCase();
  return '#';
}

/**
 * Sorts songs alphabetically by Song Title (A-Z, then 0-9), with Artist (A-Z)
 * and 5-digit Song Code as deterministic tie-breakers, keeping all song codes intact.
 */
export function sortSongsAlphabetically<
  T extends Pick<Song, 'title' | 'artist' | 'code'>,
>(songs: readonly T[]): T[] {
  const decorated = songs.map((song) => {
    const titleKey = toSortableText(song.title);
    const artistKey = toSortableText(song.artist);
    return {
      song,
      bucket: getTitleBucket(titleKey),
      titleKey,
      artistKey,
      codeNum: Number(song.code) || 0,
    };
  });

  decorated.sort((a, b) => {
    if (a.bucket !== b.bucket) return a.bucket - b.bucket;
    const titleCmp = COLLATOR.compare(a.titleKey, b.titleKey);
    if (titleCmp !== 0) return titleCmp;
    const artistCmp = COLLATOR.compare(a.artistKey, b.artistKey);
    if (artistCmp !== 0) return artistCmp;
    return a.codeNum - b.codeNum;
  });

  return decorated.map((d) => d.song);
}
