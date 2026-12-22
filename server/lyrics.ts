interface LrclibTrack {
  id: number;
  trackName?: string;
  artistName?: string;
  duration?: number;
  instrumental?: boolean;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

export interface FetchedLyrics {
  lrcText: string;
  trackDurationSec: number | null;
}

const LRCLIB_HEADERS = {
  'User-Agent': 'PlatinumFamVideoke/1.0 (https://github.com/janggclyde/karaoke)',
  Accept: 'application/json',
};

function cleanLookupText(raw: string): string {
  return raw
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\b(feat\.?|ft\.?|featuring|with)\b.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normTokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 1);
}

function scoreCandidate(
  cand: LrclibTrack,
  targetTitle: string,
  targetArtist: string,
  targetDurationSec?: number | null
): number {
  if (!cand.syncedLyrics || cand.syncedLyrics.trim().length < 25) return -1000;
  // Require at least 4 timestamped lines to reject empty/stub entries
  const lineMatches = cand.syncedLyrics.match(/\[\d{1,2}:\d{2}/g);
  if (!lineMatches || lineMatches.length < 4) return -1000;

  let score = 0;
  const candTitle = (cand.trackName ?? '').toLowerCase();
  const candArtist = (cand.artistName ?? '').toLowerCase();
  const tClean = targetTitle.toLowerCase();
  const aClean = targetArtist.toLowerCase();

  if (candTitle === tClean) score += 60;
  else if (candTitle.includes(tClean) || tClean.includes(candTitle)) score += 35;

  const titleToks = normTokens(tClean);
  const candTitleToks = new Set(normTokens(candTitle));
  if (titleToks.length > 0) {
    const overlap = titleToks.filter((t) => candTitleToks.has(t)).length / titleToks.length;
    score += Math.round(overlap * 40);
  }

  if (aClean && aClean !== 'karaoke classic' && aClean !== 'unknown artist') {
    if (candArtist === aClean) score += 50;
    else if (candArtist.includes(aClean) || aClean.includes(candArtist)) score += 30;
    else {
      const artistToks = normTokens(aClean);
      const candArtistToks = new Set(normTokens(candArtist));
      if (artistToks.length > 0) {
        const aOverlap = artistToks.filter((t) => candArtistToks.has(t)).length / artistToks.length;
        score += Math.round(aOverlap * 30);
      }
    }
  }

  // Prefer studio duration matching the karaoke track duration
  if (targetDurationSec && targetDurationSec > 30 && typeof cand.duration === 'number') {
    const diff = Math.abs(cand.duration - targetDurationSec);
    if (diff <= 5) score += 25;
    else if (diff <= 15) score += 12;
    else if (diff > 45) score -= 25;
  }

  return score;
}

export async function fetchSyncedLyricsFromLrclib(
  rawTitle: string,
  rawArtist: string,
  durationSec?: number | null
): Promise<FetchedLyrics | null> {
  const title = cleanLookupText(rawTitle);
  const artist = cleanLookupText(
    /karaoke classic|unknown artist|local video/i.test(rawArtist) ? '' : rawArtist
  );
  if (!title) return null;

  // 1. Exact get lookup if artist is known
  if (artist) {
    try {
      const qs = new URLSearchParams({ track_name: title, artist_name: artist });
      const res = await fetch(`https://lrclib.net/api/get?${qs.toString()}`, {
        headers: LRCLIB_HEADERS,
        signal: AbortSignal.timeout(5500),
      });
      if (res.ok) {
        const track = (await res.json()) as LrclibTrack;
        if (scoreCandidate(track, title, artist, durationSec) >= 50 && track.syncedLyrics) {
          return {
            lrcText: track.syncedLyrics,
            trackDurationSec: typeof track.duration === 'number' ? Math.round(track.duration) : null,
          };
        }
      }
    } catch {
      // fall through to search
    }
  }

  // 2. Search lookup (handles slightly different artist spelling / duets / OPM tags)
  const queries: string[] = [];
  if (artist) queries.push(`${title} ${artist}`);
  queries.push(title);

  for (const q of queries) {
    try {
      const qs = new URLSearchParams({ q });
      const res = await fetch(`https://lrclib.net/api/search?${qs.toString()}`, {
        headers: LRCLIB_HEADERS,
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) continue;
      const list = (await res.json()) as LrclibTrack[];
      if (!Array.isArray(list) || list.length === 0) continue;

      let best: LrclibTrack | null = null;
      let bestScore = 45; // minimum quality threshold so we never display wrong song lyrics

      for (const item of list) {
        const s = scoreCandidate(item, title, artist, durationSec);
        if (s > bestScore) {
          bestScore = s;
          best = item;
        }
      }

      if (best?.syncedLyrics) {
        return {
          lrcText: best.syncedLyrics,
          trackDurationSec: typeof best.duration === 'number' ? Math.round(best.duration) : null,
        };
      }
    } catch {
      // try next query
    }
  }

  return null;
}
