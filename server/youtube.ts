import crypto from 'node:crypto';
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
  /\((?:[^)]*(?:karaoke|videoke|instrumental|lyrics?|minus\s*one|piano|guitar|acoustic|lower\s*key|higher\s*key|female\s*key|male\s*key|original\s*key|without\s*backing|with\s*backing|semitones?\s*(?:up|down)|hd|hq|4k|audio|version|cover|sing\s*along|with\s*guide|no\s*guide|backing\s*track|multiplex|official|uvr)[^)]*)\)/gi,
  /\[(?:[^\]]*(?:karaoke|videoke|instrumental|lyrics?|minus\s*one|piano|guitar|acoustic|lower\s*key|higher\s*key|female\s*key|male\s*key|original\s*key|without\s*backing|with\s*backing|semitones?\s*(?:up|down)|hd|hq|4k|audio|version|cover|sing\s*along|backing\s*track|official|uvr)[^\]]*)\]/gi,
  /\|\s*(?:coversph|sing\s*king|karafun|atomic\s*karaoke|pinoy\s*karaoke|cc\s*karaoke|zoom\s*karaoke|stingray\s*karaoke|karaoke\s*version|karaoke|videoke|lyrics?|hd|hq).*$/gi,
  /\b(?:with\s+lyrics\s+on\s+screen|lyrics\s+on\s+screen|karaoke\s+version|karaoke\s+lyrics|karaoke|videoke|minus\s+one|instrumental\s+with\s+lyrics|instrumental|with\s+lyrics|lyrics\s+video|sing\s+along|sing\s+king|coversph|karafun|atomic\s+karaoke|pinoy\s+karaoke|cc\s+karaoke|zoom\s+karaoke|stingray|hd\s+karaoke|hq\s+karaoke|official\s+karaoke|lower\s+key|higher\s+key|female\s+key|male\s+key|uvr)\b/gi,
  /[★☆♪♫🎵🎶🎤🔥✨❤️💔💯❄️🎄]+/g,
];

const OPM_ARTIST_HINTS =
  /\b(ogie alcasid|regine velasquez|aegis|eraserheads|parokya ni edgar|rivermaya|kamikazee|silent sanctuary|december avenue|ben&ben|moira|yeng constantino|sarah geronimo|gary valenciano|martin nievera|janno gibbs|jaya|lani misalucha|kyla|nina|juris|mymp|freestyle|south border|side a|neocolours|introvoys|true faith|cueshe|sponge cola|callalily|hale|6cyclemind|itchyworms|sugarfree|bamboo|rico blanco|ely buendia|gloc-9|andrew e|freddie aguilar|asin|apo hiking|rey valera|marco sison|rico j puno|claire dela fuente|imelda papin|eva eugenio|april boy|renz verano|roel cortez|willie revillame|salbakuta|gagong rapper|siakol|grin department|yano|the youth|wolfgang|slapshock|urbandub|up dharma down|udd|iv of spades|arthur nery|zack tabudlo|adie|juan karlos|jk labajo|tj monterde|kz tandingan|morissette|erik santos|christian bautista|jed madela|mark bautista|rachelle ann go|toni gonzaga|sharon cuneta|lea salonga|basil valdez|nonoy zuniga|hajji alejandro|celeste legaspi|pilita corrales|victor wood|eddie peregrina|donna cruz|vina morales|roselle nava|jolina magdangal|carol banawa|barbie almalbis|kitchie nadal|moonstar88|sitti|orange and lemons|soapdish|mayonnaise|join the club|typecast|chicosci|rocksteddy|sandwich|pedicab|pupil|dilaw|lola amour|cup of joe|maki|bini|sb19|al james|shanti dope|flow g|skusta clee|ex battalion|sunkissed lola|nobita|the juans|i belong to the zoo|this band|agsunta|ariel rivera|dingdong avanzado|wency cornejo|dionela|earl agustin|amiel sol|rob deniel|rhodessa|janine berdin|janine tenoso|janine teñoso|toneejay|sugarcane|over october|the ridleys|munimuni|autotelic|sud|clara benin|reese lansangan|unique salonga|zild|hev abi|hellmerry|denise julia|alamat|bgyo|g22|kaia|vxon|mrld|kenaniah|dwta|jikamarie|michael pangilinan|angeline quinto|jona|jonalyn viray|daryl ong|klarisse|bugoy drilon|julie anne san jose|daniel padilla|nadine lustre|james reid|jay r|kris lawrence|billy crawford|charice|jake zyrus|ice seguerra|aiza seguerra|nyoy volante|jimmy bondoc|paolo santos|imago|mojofly|session road|shamrock|brownman revival|franco|queso|kjwan|tanya markova|gracenote|banda ni kleggy|ebe dancel|johnoy danao|shirebound|loonie|abra|ron henley|smugglaz|curse one|repablikan|matthaios|nik makino|allison shore|kiyo|because|just hush|cean jr|pinoy|opm|tagalog|visayan|bisaya|cebuano)\b/i;

const OPM_ROCK_HINTS =
  /\b(eraserheads|parokya ni edgar|rivermaya|kamikazee|siakol|bamboo|rico blanco|cueshe|sponge cola|callalily|hale|6cyclemind|itchyworms|sugarfree|urbandub|wolfgang|slapshock|yano|the youth|grin department|mayonnaise|rocksteddy|chicosci|typecast|sandwich|moonstar88|kitchie nadal|barbie almalbis|orange and lemons|join the club|aegis|soapdish|pupil|juan karlos|iv of spades|silent sanctuary|december avenue|this band|the juans)\b/i;

const OPM_TITLE_WORDS =
  /\b(bakit|ikaw|mahal|puso|pusong|halik|luha|sana|kahit|habang|hanggang|paalam|tadhana|harana|kisapmata|pare ko|huling|bimbo|kabet|buloy|gitara|narda|alapaap|ligaya|magasin|tuwing|umuulan|tagpuan|binibini|paraluman|pasilyo|raining in manila|ere|mundo|buwan|himig|kundiman|bayan|anak|tatsulok|beer|inuman|tropa|laklak|banyo|stupid love|chinita|torpe|kailan|pangarap|pag-ibig|pagibig|ngayon|bukas|kahapon|tuloy pa rin|yakap|nandito|iniibig|minamahal|kapalaran|sinaktan|paano|hindi na|di na|aking|iyong|natin|patawad|paubaya|ikaw lamang|kailangan|walang hanggan|bawat|sa piling|dalawang|tayo|pangako|sayo|sa'yo|basang-basa|pasko)\b/i;

const RETRO_ARTISTS =
  /\b(frank sinatra|elvis presley|bee gees|air supply|carpenters|abba|queen|beatles|elton john|billy joel|phil collins|lionel richie|whitney houston|celine dion|mariah carey|madonna|michael jackson|bon jovi|journey|scorpion|scorpions|guns n|aerosmith|bryan adams|richard marx|michael learns to rock|mltr|westlife|backstreet boys|nsync|boyzone|the corrs|cranberries|roxette|george michael|wham|cyndi lauper|toto|chicago|foreigner|eagles|fleetwood mac|rod stewart|barry manilow|neil diamond|kenny rogers|dolly parton|john denver|tom jones|engelbert|matt monro|paul anka|stevie wonder|earth wind|kool & the gang|modern talking|joy|rick astley|a-ha|tears for fears|depeche mode|metallica|nirvana|oasis|radiohead|green day|creed|matchbox|goo goo dolls|alanis|shania twain|toni braxton|boyz ii men|brian mcknight|k-ci|all-4-one|98 degrees|four seasons|frankie valli)\b/i;

const POP_DUET_HINTS =
  /\b(taylor swift|bruno mars|ed sheeran|adele|lady gaga|justin bieber|ariana grande|katy perry|rihanna|beyonce|sam smith|john legend|shawn mendes|billie eilish|olivia rodrigo|dua lipa|the weeknd|coldplay|maroon 5|one direction|harry styles|charlie puth|lewis capaldi|calum scott|sia|p!nk|pink|kelly clarkson|alicia keys|jason mraz|ne-yo|usher|chris brown|sza|sabrina carpenter|chappell roan|miley cyrus|selena gomez|demi lovato|avril lavigne|paramore|linkin park|evanescence|carly rae jepsen|duet|feat\.|ft\.|& )\b/i;

// Verified zero-intro / zero-outro / 100%-embeddable studio karaoke channels
export const TIER1_CLEAN_NO_INTRO_OUTRO_CHANNELS =
  /\b(zoom karaoke|stingray karaoke|coversph|cc karaoke|pinoy videoke|acousticheaven|party tyme|karaoke on vevo|the karaoke channel|karaokeytv|mi balmz|brian's videoke|my all time karaoke|goldenkeys karaoke|karaokeys|kb arrangements|mrentertainerkaraoke|mr entertainer|play or sing|ryscape|kantana|acoustic lounge)\b/i;

// Channels empirically verified to include 7s+ intro bumpers, 15-20s subscribe outros, or disabled embeds
export const INTRO_OUTRO_HEAVY_OR_BLOCKED_CHANNELS =
  /\b(atomic karaoke|sing king|sing2piano|musisi karaoke|karaoke fun|karaoke sesh|7clouds|wish 107\.5|nine degrees north)\b/i;

export const INTRO_OUTRO_CLUTTER_TITLE =
  /\b(with intro|spoken intro|extended intro|with outro|extended outro|talking|commentary|live performance|live concert|live zenith|live at|reaction|tutorial|how to sing|medley|nonstop|non-stop|compilation|mashup|1 hour|2 hours|top \d+|best .* songs|& more|and more!|full album|shorts|#shorts|podcast|interview|behind the scenes|with vocals|guide melody|quiz|guess the)\b/i;

export function isCleanKaraokeTitle(rawTitle: string): boolean {
  return !INTRO_OUTRO_CLUTTER_TITLE.test(rawTitle);
}

export function cleanKaraokeMeta(
  rawTitle: string,
  channelName = ''
): { title: string; artist: string } {
  // Handle "(In the Style of Artist)" before stripping parentheses
  let styleArtist = '';
  const styleMatch = rawTitle.match(/\(\s*in\s+the\s+style\s+of\s+([^)]+)\)/i);
  if (styleMatch) {
    styleArtist = styleMatch[1].trim();
  }

  let cleaned = rawTitle
    .replace(/\(\s*in\s+the\s+style\s+of\s+[^)]+\)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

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
  let artist = styleArtist;

  // Support both " - " and " • " separators (e.g. CC Karaoke uses "Artist • Title")
  const bulletMatch = cleaned.match(/^(.+?)\s+[•·]\s+(.+)$/);
  const dashMatch = !bulletMatch ? cleaned.match(/^(.+?)\s+[-–—]\s+(.+)$/) : null;

  if (bulletMatch) {
    // CC Karaoke & bullet channels use "Artist • Title"
    artist = bulletMatch[1].trim();
    title = bulletMatch[2].trim();
  } else if (dashMatch) {
    const left = dashMatch[1].trim();
    const right = dashMatch[2].trim();

    const ch = channelName.toLowerCase();
    // CoversPH, KaraFun, Pinoy/OPM channels use "Title - Artist"
    // Zoom Karaoke, Stingray Karaoke use "Artist - Title"
    const isTitleFirstChannel =
      ch.includes('coversph') ||
      ch.includes('karafun') ||
      ch.includes('atomic') ||
      ch.includes('pinoy') ||
      ch.includes('opm');

    const isArtistFirstChannel =
      ch.includes('zoom karaoke') ||
      ch.includes('stingray') ||
      ch.includes('party tyme') ||
      ch.includes('acousticheaven');

    const leftLooksLikeArtist =
      OPM_ARTIST_HINTS.test(left) || RETRO_ARTISTS.test(left) || POP_DUET_HINTS.test(left);
    const rightLooksLikeArtist =
      OPM_ARTIST_HINTS.test(right) || RETRO_ARTISTS.test(right) || POP_DUET_HINTS.test(right);

    if (isArtistFirstChannel) {
      artist = left;
      title = right;
    } else if (isTitleFirstChannel) {
      title = left;
      artist = right;
    } else if (leftLooksLikeArtist && !rightLooksLikeArtist) {
      artist = left;
      title = right;
    } else if (rightLooksLikeArtist && !leftLooksLikeArtist) {
      title = left;
      artist = right;
    } else {
      artist = left;
      title = right;
    }
  } else if (!artist) {
    const byMatch = cleaned.match(/^(.+?)\s+by\s+(.+)$/i);
    if (byMatch) {
      title = byMatch[1].trim();
      artist = byMatch[2].trim();
    }
  }

  title = title.replace(/^["'“”]+|["'“”]+$/g, '').replace(/\s+/g, ' ').trim();
  artist = artist.replace(/^["'“”]+|["'“”]+$/g, '').replace(/\s+/g, ' ').trim();

  if (!artist) artist = 'Karaoke Classic';
  if (!title) title = rawTitle.slice(0, 60).trim() || 'Untitled Karaoke';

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

export async function getYouTubeOEmbed(
  youtubeId: string
): Promise<{ ok: boolean; title?: string; authorName?: string; status: number }> {
  try {
    const res = await fetch(
      `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${encodeURIComponent(youtubeId)}&format=json`,
      { signal: AbortSignal.timeout(4500) }
    );
    if (!res.ok) return { ok: false, status: res.status };
    const data = (await res.json()) as { title?: string; author_name?: string };
    return {
      ok: true,
      status: 200,
      title: data.title,
      authorName: data.author_name,
    };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function isYouTubeEmbeddableViaOEmbed(youtubeId: string): Promise<boolean> {
  const res = await getYouTubeOEmbed(youtubeId);
  return res.ok;
}

const SB_CATEGORIES = JSON.stringify([
  'intro',
  'outro',
  'selfpromo',
  'interaction',
  'sponsor',
  'music_offtopic',
]);

/**
 * Queries SponsorBlock (privacy-preserving 4-hex SHA256 prefix) to check if a YouTube video
 * has community-flagged intro, outro, subscribe promo, or non-music talking padding (>= 2.5s).
 */
export async function hasSponsorBlockIntroOrOutro(youtubeId: string): Promise<boolean> {
  try {
    const prefix = crypto.createHash('sha256').update(youtubeId).digest('hex').slice(0, 4);
    const res = await fetch(
      `https://sponsor.ajay.app/api/skipSegments/${prefix}?categories=${encodeURIComponent(SB_CATEGORIES)}`,
      { signal: AbortSignal.timeout(3500) }
    );
    if (res.status === 404) return false; // clean: zero flagged segments
    if (!res.ok) return false;
    const list = (await res.json()) as Array<{
      videoID?: string;
      segments?: Array<{ segment?: [number, number]; category?: string }>;
    }>;
    const hit = list.find((item) => item.videoID === youtubeId);
    if (!hit || !Array.isArray(hit.segments)) return false;
    const unwantedSec = hit.segments.reduce((sum, seg) => {
      const s = seg.segment;
      return sum + (Array.isArray(s) && s.length === 2 ? Math.max(0, s[1] - s[0]) : 0);
    }, 0);
    return unwantedSec >= 2.5;
  } catch {
    return false;
  }
}

export function scoreNoIntroNoOutroCandidate(
  title: string,
  channel: string,
  durationSec: number
): number {
  let score = 0;
  if (!isCleanKaraokeTitle(title)) score -= 300;
  if (TIER1_CLEAN_NO_INTRO_OUTRO_CHANNELS.test(channel)) score += 110;
  else if (/karafun/i.test(channel)) score += 45;
  if (INTRO_OUTRO_HEAVY_OR_BLOCKED_CHANNELS.test(channel)) score -= 160;
  if (/\b(karaoke|instrumental|minus one|videoke)\b/i.test(title)) score += 30;
  if (/\b(no intro|without backing vocals|lyrics on screen)\b/i.test(title)) score += 20;
  if (durationSec >= 110 && durationSec <= 370) score += 20;
  else if (durationSec > 430) score -= 45; // unusually long videos often have long outros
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
    .filter((v) => v.videoId && v.seconds >= 70 && v.seconds <= 480 && isCleanKaraokeTitle(v.title))
    .sort(
      (a, b) =>
        scoreNoIntroNoOutroCandidate(b.title, b.author?.name ?? '', b.seconds ?? 0) -
        scoreNoIntroNoOutroCandidate(a.title, a.author?.name ?? '', a.seconds ?? 0)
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
    // fallback to oEmbed
  }

  const oembed = await getYouTubeOEmbed(youtubeId);
  if (oembed.ok && oembed.title) {
    const meta = cleanKaraokeMeta(oembed.title, oembed.authorName ?? '');
    const category = classifySongCategory(meta.title, meta.artist, oembed.authorName ?? '');
    return {
      youtubeId,
      title: meta.title,
      artist: meta.artist,
      durationSec: 210,
      category,
    };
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
    .filter(
      (v) =>
        v.videoId &&
        isCleanKaraokeTitle(v.title) &&
        (!v.duration?.seconds || (v.duration.seconds >= 70 && v.duration.seconds <= 480))
    )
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
    const candidates = await searchYouTubeKaraoke(query, 14);
    let embeddableFallback: string | null = null;

    for (const c of candidates) {
      if (failedIds.has(c.youtubeId)) continue;
      const [embedOk, hasIntroOutro] = await Promise.all([
        isYouTubeEmbeddableViaOEmbed(c.youtubeId),
        hasSponsorBlockIntroOrOutro(c.youtubeId),
      ]);
      if (!embedOk) continue;
      if (!hasIntroOutro && !INTRO_OUTRO_HEAVY_OR_BLOCKED_CHANNELS.test(c.channel)) {
        return c.youtubeId; // Tier-1 embeddable + zero intro/outro!
      }
      if (!embeddableFallback) embeddableFallback = c.youtubeId;
    }
    return embeddableFallback;
  } catch (err) {
    console.error('[auto-heal] search error:', err);
  }
  return null;
}
