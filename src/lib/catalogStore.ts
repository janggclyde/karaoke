import { sortSongsAlphabetically } from '../../shared/songSort';
import type { Song, SongCategory } from '../../shared/types';
import { SONG_CATEGORIES } from '../../shared/types';

interface StaticCatalogJson {
  version: number;
  sorted?: 'alpha';
  total: number;
  categories: SongCategory[];
  rows: Array<[number, string, string, string, number, string, number]>;
}

const CUSTOM_SONGS_KEY = 'videoke_cloud_custom_songs_v1';
const EDITED_SONGS_KEY = 'videoke_cloud_edited_songs_v1';
const DELETED_IDS_KEY = 'videoke_cloud_deleted_ids_v1';

let baseCatalogCache: Song[] | null = null;

export interface CustomCatalogOverlay {
  added: Song[];
  edited: Record<number, Partial<Song>>;
  deletedIds: number[];
}

export function readLocalOverlay(): CustomCatalogOverlay {
  try {
    const added = JSON.parse(localStorage.getItem(CUSTOM_SONGS_KEY) || '[]') as Song[];
    const edited = JSON.parse(localStorage.getItem(EDITED_SONGS_KEY) || '{}') as Record<
      number,
      Partial<Song>
    >;
    const deletedIds = JSON.parse(localStorage.getItem(DELETED_IDS_KEY) || '[]') as number[];
    return {
      added: Array.isArray(added) ? added : [],
      edited: edited && typeof edited === 'object' ? edited : {},
      deletedIds: Array.isArray(deletedIds) ? deletedIds : [],
    };
  } catch {
    return { added: [], edited: {}, deletedIds: [] };
  }
}

export function writeLocalOverlay(overlay: CustomCatalogOverlay): void {
  try {
    localStorage.setItem(CUSTOM_SONGS_KEY, JSON.stringify(overlay.added));
    localStorage.setItem(EDITED_SONGS_KEY, JSON.stringify(overlay.edited));
    localStorage.setItem(DELETED_IDS_KEY, JSON.stringify(overlay.deletedIds));
  } catch {
    // ignore quota issues
  }
}

export async function loadStaticBaseCatalog(): Promise<Song[]> {
  if (baseCatalogCache) return baseCatalogCache;
  const res = await fetch('/catalog.json');
  if (!res.ok) throw new Error('Failed to load /catalog.json');
  const data = (await res.json()) as StaticCatalogJson;
  const cats = data.categories ?? SONG_CATEGORIES;

  const decoded: Song[] = data.rows.map((r) => ({
    id: r[0],
    code: r[1],
    title: r[2],
    artist: r[3],
    category: (cats[r[4]] ?? 'English Classics') as SongCategory,
    sourceType: 'youtube',
    youtubeId: r[5],
    localPath: null,
    durationSec: r[6] ?? 210,
    playCount: 0,
  }));
  baseCatalogCache = data.sorted === 'alpha' ? decoded : sortSongsAlphabetically(decoded);
  return baseCatalogCache;
}

export function applyCatalogOverlay(
  base: Song[],
  overlay: CustomCatalogOverlay
): { songs: Song[]; categoryCounts: Record<string, number> } {
  const deleted = new Set(overlay.deletedIds);
  const merged: Song[] = [];

  for (const s of base) {
    if (deleted.has(s.id)) continue;
    const patch = overlay.edited[s.id];
    merged.push(patch ? { ...s, ...patch } : s);
  }
  for (const custom of overlay.added) {
    if (deleted.has(custom.id)) continue;
    const patch = overlay.edited[custom.id];
    merged.push(patch ? { ...custom, ...patch } : custom);
  }

  const hasMutations =
    overlay.added.length > 0 || Object.keys(overlay.edited).length > 0;
  const sorted = hasMutations ? sortSongsAlphabetically(merged) : merged;

  const categoryCounts: Record<string, number> = { All: sorted.length };
  for (const c of SONG_CATEGORIES) categoryCounts[c] = 0;
  for (const s of sorted) {
    categoryCounts[s.category] = (categoryCounts[s.category] ?? 0) + 1;
  }

  return { songs: sorted, categoryCounts };
}

export function pickMarqueeSongs(songs: Song[], count = 30): Song[] {
  if (songs.length <= count) return songs;
  const picked: Song[] = [];
  const usedIds = new Set<number>();
  const signaturePool = songs.filter((s) => {
    const n = Number(s.code);
    return n >= 10001 && n <= 10150;
  });
  const topTarget = Math.min(16, count, signaturePool.length);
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

export const CLOUD_CATEGORY_STARTS: Record<SongCategory, number> = {
  'OPM Classics': 10001,
  'OPM Rock': 20001,
  'English Classics': 30001,
  'Pop & Duets': 40001,
  '80s & 90s': 50001,
  Local: 90001,
};

export function allocateNextCloudCode(songs: Song[], category: SongCategory): string {
  const base = CLOUD_CATEGORY_STARTS[category] ?? 60001;
  const ceiling = base + 9998;
  const used = new Set(songs.map((s) => s.code));
  let maxInCat = base - 1;
  for (const s of songs) {
    const n = Number(s.code);
    if (n >= base && n <= ceiling && n > maxInCat) maxInCat = n;
  }
  let candidate = maxInCat + 1;
  if (candidate > ceiling) {
    candidate = 60001;
  }
  while (used.has(String(candidate).padStart(5, '0'))) candidate++;
  return String(candidate).padStart(5, '0');
}
