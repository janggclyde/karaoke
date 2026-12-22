import type { Song, SongLyricsRecord } from '../../shared/types';
import { getSupabaseClient } from './cloudEngine';

const LYRICS_CACHE_KEY = 'videoke_cloud_lyrics_v1';

// Null = not yet checked; true = song_lyrics table exists in Supabase Postgres; false = zero-SQL mode
let pgLyricsTableState: boolean | null = null;

function readLocalLyricsMap(): Record<string, SongLyricsRecord> {
  try {
    const raw = JSON.parse(localStorage.getItem(LYRICS_CACHE_KEY) || '{}');
    return raw && typeof raw === 'object' ? (raw as Record<string, SongLyricsRecord>) : {};
  } catch {
    return {};
  }
}

function writeLocalLyricsMap(map: Record<string, SongLyricsRecord>): void {
  try {
    // Cap local cache cleanly at 300 songs (keeping custom lyrics first)
    const entries = Object.entries(map);
    if (entries.length > 300) {
      entries.sort((a, b) => (a[1].source === 'custom' ? -1 : b[1].source === 'custom' ? 1 : 0));
      const trimmed = Object.fromEntries(entries.slice(0, 300));
      localStorage.setItem(LYRICS_CACHE_KEY, JSON.stringify(trimmed));
      return;
    }
    localStorage.setItem(LYRICS_CACHE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function getLocalCachedLyrics(songId: number): SongLyricsRecord | null {
  const map = readLocalLyricsMap();
  return map[String(songId)] ?? null;
}

export async function loadCloudLyrics(songId: number): Promise<SongLyricsRecord | null> {
  const local = getLocalCachedLyrics(songId);

  const sb = getSupabaseClient();
  if (sb && pgLyricsTableState !== false) {
    try {
      const { data, error } = await sb
        .from('song_lyrics')
        .select('song_id, lrc_text, offset_ms, source, track_duration_sec')
        .eq('song_id', songId)
        .maybeSingle();

      if (error) {
        // Table not created (zero-SQL mode) -> disable PG calls silently for session
        if (error.code === '42P01' || error.code === 'PGRST205' || /does not exist|Not Found/i.test(error.message)) {
          pgLyricsTableState = false;
        }
      } else {
        pgLyricsTableState = true;
        if (data) {
          const rec: SongLyricsRecord = {
            songId: Number(data.song_id),
            lrcText: data.lrc_text ?? null,
            offsetMs: Number(data.offset_ms ?? 0),
            source: (data.source as SongLyricsRecord['source']) || 'custom',
            trackDurationSec: data.track_duration_sec != null ? Number(data.track_duration_sec) : null,
          };
          const map = readLocalLyricsMap();
          map[String(songId)] = rec;
          writeLocalLyricsMap(map);
          return rec;
        }
      }
    } catch {
      // fallback to local cache
    }
  }

  return local;
}

export async function saveCloudLyrics(record: SongLyricsRecord): Promise<void> {
  const map = readLocalLyricsMap();
  map[String(record.songId)] = record;
  writeLocalLyricsMap(map);

  const sb = getSupabaseClient();
  if (sb && pgLyricsTableState !== false) {
    try {
      const { error } = await sb.from('song_lyrics').upsert(
        {
          song_id: record.songId,
          lrc_text: record.lrcText,
          offset_ms: Math.round(record.offsetMs),
          source: record.source,
          track_duration_sec: record.trackDurationSec ?? null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'song_id' }
      );
      if (error) {
        if (error.code === '42P01' || error.code === 'PGRST205' || /does not exist/i.test(error.message)) {
          pgLyricsTableState = false;
        }
      } else {
        pgLyricsTableState = true;
      }
    } catch {
      // ignore
    }
  }
}

export async function deleteCloudLyrics(songId: number): Promise<void> {
  const map = readLocalLyricsMap();
  delete map[String(songId)];
  writeLocalLyricsMap(map);

  const sb = getSupabaseClient();
  if (sb && pgLyricsTableState !== false) {
    try {
      await sb.from('song_lyrics').delete().eq('song_id', songId);
    } catch {
      // ignore
    }
  }
}

export async function resolveCloudLyricsForSong(song: Song): Promise<SongLyricsRecord> {
  const existing = await loadCloudLyrics(song.id);
  if (existing) return existing;

  try {
    const qs = new URLSearchParams({
      title: song.title,
      artist: song.artist,
      ...(song.durationSec ? { duration: String(song.durationSec) } : {}),
    });
    const res = await fetch(`/api/lyrics?${qs.toString()}`);
    if (res.ok) {
      const data = (await res.json()) as {
        ok?: boolean;
        lrcText?: string | null;
        trackDurationSec?: number | null;
      };
      const rec: SongLyricsRecord = {
        songId: song.id,
        lrcText: data.ok && data.lrcText ? data.lrcText : null,
        offsetMs: 0,
        source: data.ok && data.lrcText ? 'lrclib' : 'none',
        trackDurationSec: data.trackDurationSec ?? null,
      };
      await saveCloudLyrics(rec);
      return rec;
    }
  } catch {
    // ignore
  }

  return { songId: song.id, lrcText: null, offsetMs: 0, source: 'none' };
}
