import yts from 'yt-search';
import type { SongCategory, YouTubeSearchCandidate } from '../shared/types.js';

export function extractYouTubeId(input: string): string | null {
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const url = new URL(trimmed);
    if (url.hostname.includes('youtu.be')) {
      const id = url.pathname.replace(/^\//, '').split('/')[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    const v = url.searchParams.get('v');
    if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
    const match = url.pathname.match(/\/(?:embed|shorts|v)\/([a-zA-Z0-9_-]{11})/);
    if (match) return match[1];
  } catch {
    const fallback = trimmed.match(/(?:v=|youtu\.be\/|embed\/)([a-zA-Z0-9_-]{11})/);
    if (fallback) return fallback[1];
  }
  return null;
}

export function extractPlaylistId(input: string): string | null {
  const trimmed = input.trim();
  if (/^(PL|RD|OLAK|UU)[a-zA-Z0-9_-]{10,}$/.test(trimmed)) return trimmed;
  try {
    const url = new URL(trimmed);
    const list = url.searchParams.get('list');
    if (list && list.length >= 10) return list;
  } catch {
    const match = trimmed.match(/[?&]list=([a-zA-Z0-9_-]+)/);
    if (match) return match[1];
  }
  return null;
}

const NOISE_PATTERNS: RegExp[] = [
  /\((?:[^)]*(?:karaoke|videoke|instrumental|lyrics?|minus\s*one|piano|guitar|acoustic|lower\s*key|higher\s*key|female\s*key|male\s*key|original\s*key|hd|hq|4k|audio|version|cover|sing\s*along|with\s*guide|no\s*guide|backing\s*track|multiplex|official)[^)]*)\)/gi,
  /\[(?:[^\]]*(?:karaoke|videoke|instrumental|lyrics?|minus\s*one|piano|guitar|acoustic|lower\s*key|higher\s*key|female\s*key|male\s*key|original\s*key|hd|hq|4k|audio|version|cover|sing\s*along|backing\s*track|official)[^\]]*)\]/gi,
  /\|\s*(?:coversph|sing\s*king|karafun|atomic\s*karaoke|pinoy\s*karaoke|cc\s*karaoke|zoom\s*karaoke|stingray\s*karaoke|karaoke\s*version|karaoke|videoke|lyrics?|hd|hq).*$/gi,
  /\b(?:karaoke\s+version|karaoke\s+lyrics|karaoke|videoke|minus\s+one|instrumental\s+with\s+lyrics|instrumental|with\s+lyrics|lyrics\s+video|sing\s+along|sing\s+king|coversph|karafun|atomic\s+karaoke|pinoy\s+karaoke|cc\s+karaoke|zoom\s+karaoke|hd\s+karaoke|hq\s+karaoke|official\s+karaoke|lower\s+key|higher\s+key|female\s+key|male\s+key|in\s+the\s+style\s+of)\b/gi,
  /[★☆♪♫🎵🎶🎤🔥✨❤️💔💯]+/g,
];

const OPM_ARTIST_HINTS =
  /\b(ogie alcasid|regine velasquez|aegis|eraserheads|parokya ni edgar|rivermaya|kamikazee|silent sanctuary|december avenue|ben&ben|moira|yeng constantino|sarah geronimo|gary valenciano|martin nievera|janno gibbs|jaya|lani misalucha|kyla|nina|juris|mymp|freestyle|south border|side a|neocolours|introvoys|true faith|cueshe|sponge cola|callalily|hale|6cyclemind|itchyworms|sugarfree|bamboo|rico blanco|ely buendia|gloc-9|andrew e|freddie aguilar|asin|apo hiking|rey valera|marco sison|rico j puno|claire dela fuente|imelda papin|eva eugenio|april boy|renzz verano|roel cortez|willie revillame|salbakuta|gagong rapper|siakol|grin department|yano|the youth|wolfgang|slapshock|urbandub|up dharma down|udd|iv of spades|arthur nery|zack tabudlo|adhie|juan karlos|jk labajo|tj monterde|kz tandingan|morissette|eriksantos|erik santos|christian bautista|jed madela|mark bautista|rachelle ann go|toni gonzaga|sharon cuneta|lea salonga|basil valdez|nonoy zuniga|hajji alejandro|celeste legaspi|pilita corrales|victor wood|eddie peregrina|donna cruz|vina morales|roselle nava|jolina magdangal|carol banawa|barbie almalbis|kitchie nadal|moonstar88|sitti|orange and lemons|soapdish|mayonnaise|join the club|typecast|chicosci|rocksteddy|sandwich|pedicab|pupil|dilaw|lola amour|cup of joe|maki|bini|sb19|heavens|al james|shanti dope|flow g|skusta clee|ex battalion|sunKissed lola|nobita|the juans|i belong to the zoo|this band|ag sunta|pinoy|opm|tagalog|visayan|bisaya|cebuano)\b/i;

const OPM_ROCK_HINTS =
  /\b(eraserheads|parokya ni edgar|rivermaya|kamikazee|siakol|bamboo|rico blanco|cueshe|sponge cola|callalily|hale|6cyclemind|itchyworms|sugarfree|urbandub|wolfgang|slapshock|yano|the youth|grin department|mayonnaise|rocksteddy|chicosci|typecast|sandwich|moonstar88|kitchie nadal|barbie almalbis|orange and lemons|join the club|aegis|soapdish|pupil|juan karlos|iv of spades|silent sanctuary|december avenue|this band|the juans)\b/i;

const OPM_TITLE_WORDS =
  /\b(bakit|ikaw|mahal|puso|pusong|halik|luha|sana|kahit|habang|hanggang|paalam|tadhana|harana|kisapmata|pare ko|huling|bimbo|kabet|buloy|gitara|narda|alapaap|ligaya|magasin|tuwing|umuulan|tagpuan|binibini|paraluman|pasilyo|raining in manila|ere|mundo|buwan|himig|kundiman|bayan|anak|tatsulok|beer|inuman|tropa|laklak|banyo|stupid love|chinita|torpe|kailan|pangarap|pag-ibig|pagibig|ngayon|bukas|kahapon|tuloy pa rin|yakap|nandito|iniibig|minamahal|kapalaran|sinaktan|paano|hindi na|di na|aking|iyong|natin|mundo|patawad|paubaya|ikaw lamang|kailangan|walang hanggan|bawat|sa piling|dalawang|tayo|pangako|sayo|sa'yo|basang-basa)\b/i;

const RETRO_ARTISTS =
  /\b(frank sinatra|elvis presley|bee gees|air supply|carpenters|abba|queen|beatles|elton john|billy joel|phil collins|lionel richie|whitney houston|celine dion|mariah carey|madonna|michael jackson|bon jovi|journey|scorpion|scorpions|guns n|aerosmith|bryan adams|richard marx|michael learns to rock|mltr|westlife|backstreet boys|nsync|boyzone|the corrs|cranberries|roxette|george michael|wham|cyndi lauper|toto|chicago|foreigner|eagles|fleetwood mac|rod stewart|barry manilow|neil diamond|kenny rogers|dolly parton|john denver|tom jones|engelbert|matt monro|paul anka|stevie wonder|earth wind|kool & the gang|modern talking|joy|rick astley|a-ha|tears for fears|depeche mode|metallica|nirvana|oasis|radiohead|green day|creed|matchbox|goo goo dolls|alanis|shania twain|toni braxton|boyz ii men|brian mcknight|k-ci|r\. kelly|all-4-one|98 degrees)\b/i;

const POP_DUET_HINTS =
  /\b(taylor swift|bruno mars|ed sheeran|adele|lady gaga|justin bieber|ariana grande|katy perry|rihanna|beyonce|sam smith|john legend|shawn mendes|billie eilish|olivia rodrigo|dua lipa|the weeknd|coldplay|maroon 5|one direction|harry styles|charlie puth|lewis capaldi|calum scott|sia|p!nk|pink|kelly clarkson|alicia keys|jason mraz|ne-yo|usher|chris brown|sza|sabrina carpenter|chappell roan|miley cyrus|selena gomez|demi lovato|avril lavigne|paramore|linkin park|evanescence|duet|feat\.|ft\.|& )\b/i;

export function cleanKaraokeMeta(
  rawTitle: string,
  channelName = ''
): { title: string; artist: string } {
  let cleaned = rawTitle.replace(/\s+/g, ' ').trim();
  for (const pat of NOISE_PATTERNS) {
    cleaned = cleaned.replace(pat, ' ');
  }
  cleaned = cleaned
    .replace(/[\(\[\{]\s*[\)\]\}]/g, ' ')
    .replace(/\s*[-–—|•·:]\s*$/g, '')
    .replace(/^\s*[-–—|•·:]\s*/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  let title = cleaned;
  let artist = '';

  const sepMatch = cleaned.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (sepMatch) {
    const left = sepMatch[1].trim();
    const right = sepMatch[2].trim();

    // Detect if left is likely Artist or Title:
    // Channels like Sing King, KaraFun, Zoom Karaoke use "Artist - Title"
    // Channels like CoversPH, Atomic Karaoke often use "Title - Artist"
    const ch = channelName.toLowerCase();
    const isTitleFirstChannel =
      ch.includes('coversph') ||
      ch.includes('atomic') ||
      ch.includes('pinoy') ||
      ch.includes('opm') ||
      ch.includes('cc karaoke') ||
      ch.includes('karoke');

    const leftLooksLikeArtist = OPM_ARTIST_HINTS.test(left) || RETRO_ARTISTS.test(left) || POP_DUET_HINTS.test(left);
    const rightLooksLikeArtist = OPM_ARTIST_HINTS.test(right) || RETRO_ARTISTS.test(right) || POP_DUET_HINTS.test(right);

    if (leftLooksLikeArtist && !rightLooksLikeArtist) {
      artist = left;
      title = right;
    } else if (rightLooksLikeArtist && !leftLooksLikeArtist) {
      title = left;
      artist = right;
    } else if (isTitleFirstChannel) {
      title = left;
      artist = right;
    } else {
      // Standard "Artist - Title"
      artist = left;
      title = right;
    }
  } else {
    const byMatch = cleaned.match(/^(.+?)\s+by\s+(.+)$/i);
    if (byMatch) {
      title = byMatch[1].trim();
      artist = byMatch[2].trim();
    }
  }

  title = title.replace(/^["'“”]+|["'“”]+$/g, '').replace(/\s+/g, ' ').trim();
  artist = artist.replace(/^["'“”]+|["'“”]+$/g, '').replace(/\s+/g, ' ').trim();

  if (!artist) {
    artist = 'Karaoke Classic';
  }
  if (!title) {
    title = rawTitle.slice(0, 60).trim() || 'Untitled Karaoke';
  }
  return { title, artist };
}

export function classifySongCategory(
  title: string,
  artist: string,
  channelName = '',
  defaultCategory: SongCategory = 'English Classics'
): SongCategory {
  const combined = `${title} ${artist} ${channelName}`;
  if (OPM_ROCK_HINTS.test(combined)) return 'OPM Rock';
  if (OPM_ARTIST_HINTS.test(combined) || OPM_TITLE_WORDS.test(title)) return 'OPM Classics';
  if (POP_DUET_HINTS.test(combined)) return 'Pop & Duets';
  if (RETRO_ARTISTS.test(combined)) return '80s & 90s';
  if (/coversph|pinoy|opm|tagalog|philippine/i.test(channelName)) return 'OPM Classics';
  return defaultCategory;
}

export async function isYouTubeEmbeddableViaOEmbed(youtubeId: string): Promise<boolean> {
  try {
    const res = await fetch(
      `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${encodeURIComponent(youtubeId)}&format=json`,
      { signal: AbortSignal.timeout(4000) }
    );
    return res.ok;
  } catch {
    return false;
  }
}

// Clean studio karaoke channels with minimal/zero spoken intros or channel bumpers
const CLEAN_NO_INTRO_CHANNELS =
  /\b(karafun|zoom karaoke|stingray karaoke|sing2piano|pianonest|karaoke version|acoustic karaoke|sing king|coversph|cc karaoke|atomic karaoke|higher key|lower key|studio instrumental|backing track)\b/i;

const INTRO_OR_CLUTTER_TITLE =
  /\b(with intro|spoken intro|extended intro|talking|commentary|live performance|live concert|reaction|tutorial|how to sing|medley|nonstop|non-stop|compilation|mashup|1 hour|2 hours|full album|shorts|#shorts|podcast|interview|behind the scenes)\b/i;

function scoreCleanNoIntroCandidate(title: string, channel: string, durationSec: number): number {
  let score = 0;
  if (INTRO_OR_CLUTTER_TITLE.test(title)) score -= 200;
  if (CLEAN_NO_INTRO_CHANNELS.test(channel)) score += 60;
  if (/karafun|zoom karaoke|stingray|karaoke version/i.test(channel)) score += 35;
  if (/\b(karaoke|instrumental|backing track|minus one)\b/i.test(title)) score += 25;
  if (/\b(no vocals|no guide|no intro|studio)\b/i.test(title)) score += 20;
  if (/\b(with vocals|guide melody|with guide|sing along with vocals)\b/i.test(title)) score -= 30;
  if (durationSec >= 120 && durationSec <= 380) score += 15;
  return score;
}

export async function searchYouTubeKaraoke(
  query: string,
  limit = 15
): Promise<YouTubeSearchCandidate[]> {
  const q = /karaoke|videoke|instrumental|minus one/i.test(query)
    ? query.trim()
    : `${query.trim()} karaoke`;

  const res = await yts(q);
  const videos = (res.videos ?? [])
    .filter(
      (v) =>
        v.videoId &&
        v.seconds >= 60 &&
        v.seconds <= 540 &&
        !INTRO_OR_CLUTTER_TITLE.test(v.title)
    )
    .sort(
      (a, b) =>
        scoreCleanNoIntroCandidate(b.title, b.author?.name ?? '', b.seconds ?? 0) -
        scoreCleanNoIntroCandidate(a.title, a.author?.name ?? '', a.seconds ?? 0)
    )
    .slice(0, limit);

  return videos.map((v) => ({
    youtubeId: v.videoId,
    title: v.title,
    channel: v.author?.name ?? 'YouTube',
    durationSec: v.seconds ?? 0,
    thumbnail: v.thumbnail ?? `https://i.ytimg.com/vi/${v.videoId}/mqdefault.jpg`,
  }));
}

export async function getYouTubeVideoInfo(
  urlOrId: string
): Promise<{ youtubeId: string; title: string; artist: string; durationSec: number; category: SongCategory } | null> {
  const youtubeId = extractYouTubeId(urlOrId);
  if (!youtubeId) return null;

  try {
    const info = await yts({ videoId: youtubeId });
    if (info && info.title) {
      const channel = info.author?.name ?? '';
      const meta = cleanKaraokeMeta(info.title, channel);
      const category = classifySongCategory(meta.title, meta.artist, channel);
      return {
        youtubeId,
        title: meta.title,
        artist: meta.artist,
        durationSec: info.seconds ?? 0,
        category,
      };
    }
  } catch {
    // Fallback to oEmbed
  }

  try {
    const res = await fetch(
      `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${encodeURIComponent(youtubeId)}&format=json`,
      { signal: AbortSignal.timeout(5000) }
    );
    if (res.ok) {
      const data = (await res.json()) as { title?: string; author_name?: string };
      const meta = cleanKaraokeMeta(data.title ?? 'Karaoke Track', data.author_name ?? '');
      const category = classifySongCategory(meta.title, meta.artist, data.author_name ?? '');
      return {
        youtubeId,
        title: meta.title,
        artist: meta.artist,
        durationSec: 210,
        category,
      };
    }
  } catch {
    // ignore
  }
  return null;
}

export async function fetchYouTubePlaylistVideos(
  playlistUrlOrId: string
): Promise<Array<{ youtubeId: string; rawTitle: string; channel: string; durationSec: number }>> {
  const listId = extractPlaylistId(playlistUrlOrId);
  if (!listId) return [];

  const res = await yts({ listId });
  const videos = res.videos ?? [];
  return videos
    .filter((v) => v.videoId && (!v.duration?.seconds || (v.duration.seconds >= 60 && v.duration.seconds <= 600)))
    .map((v) => ({
      youtubeId: v.videoId,
      rawTitle: v.title,
      channel: v.author?.name ?? '',
      durationSec: v.duration?.seconds ?? 210,
    }));
}

export async function findReplacementYouTubeId(
  title: string,
  artist: string,
  failedIds: Set<string>
): Promise<string | null> {
  const query = `${title} ${artist === 'Karaoke Classic' ? '' : artist} karaoke`.trim();
  try {
    const candidates = await searchYouTubeKaraoke(query, 12);
    for (const c of candidates) {
      if (failedIds.has(c.youtubeId)) continue;
      const ok = await isYouTubeEmbeddableViaOEmbed(c.youtubeId);
      if (ok) return c.youtubeId;
    }
  } catch (err) {
    console.error('[auto-heal] search error:', err);
  }
  return null;
}
