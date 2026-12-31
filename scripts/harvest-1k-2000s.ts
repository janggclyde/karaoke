import crypto from 'node:crypto';
import type { SongCategory } from '../shared/types.js';
import {
  CATEGORY_CODE_STARTS,
  formatSongCode,
  getDb,
  getTotalSongCount,
  invalidateCatalogCache,
} from '../server/db.js';
import {
  cleanKaraokeMeta,
  getYouTubeOEmbed,
  INTRO_OUTRO_HEAVY_OR_BLOCKED_CHANNELS,
  isCleanKaraokeTitle,
  TIER1_CLEAN_NO_INTRO_OUTRO_CHANNELS,
} from '../server/youtube.js';

const TARGET_OPM_2000S = Number(process.env.TARGET_OPM_2000S ?? 500);
const TARGET_INTL_2000S = Number(process.env.TARGET_INTL_2000S ?? 500);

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

const NON_LATIN_SCRIPT =
  /[\u3040-\u30ff\u4e00-\u9faf\u0400-\u04ff\u0600-\u06ff\u0e00-\u0e7f\uac00-\ud7af]/;

const STRICT_REJECT_TITLE =
  /\b(melody\s*version|\(melody\)|with\s*guide\s*vocal|guide\s*vocal|vocal\s*guide|with\s*lead\s*vocal|with\s*vocals|official\s*music\s*video|official\s*video|official\s*audio|official\s*lyric|lyric\s*video|cozy\s*cove|wish\s*107|myx\s*live|tower\s*sessions|rappler|drum\s*cover|guitar\s*cover|bass\s*cover|vocal\s*cover|piano\s*tutorial|guitar\s*tutorial|ukulele\s*tutorial|chords|reaction|teaser|trailer|episode\s*\d+|custom\s*remaster|opv\d+|full\s*album|playlist|megamix|non-?stop|medley|mashup|1\s*hour|2\s*hours|top\s*\d+|best\s*of|compilation|shorts|#shorts|live\s*at|live\s*concert|live\s*performance)\b/i;

const ALTERED_KEY_MARKER =
  /\b(lower\s*key|higher\s*key|male\s*key|female\s*key|lower\s*male|higher\s*female|\+[1-9]\s*key|-[1-9]\s*key|semitones?\s*(?:up|down)|[+-]\d\s*semitones?|without\s*backing\s*vocals|no\s*bvs)\b/i;

const KARAOKE_MARKER =
  /\b(karaoke|videoke|minus\s*one|instrumental|backing\s*track|sing\s*along|no\s*guide\s*melody)\b/i;

interface ArtistSpec {
  name: string;
  aliases?: string[];
  category: SongCategory;
  searchHint?: string;
}

// ============================================================================
// STRICTLY AUTHENTIC 2000s-ERA (2000–2009) FILIPINO OPM ARTISTS & BANDS
// ============================================================================
const OPM_2000S_ROCK_AND_BANDS: Array<string | [string, string[], string?]> = [
  ['Sugarfree', ['sugar free'], 'opm'],
  ['Barbie Almalbis', ["barbie's cradle", 'barbies cradle'], 'opm'],
  ['Mojofly', ['mojo fly'], 'opm'],
  ['Session Road', ['sessionroad'], 'opm'],
  ['Kitchie Nadal', [], 'opm'],
  ['Acel Bisa', ['acel van ommen'], 'opm'],
  ['Imago', [], 'opm'],
  ['Moonstar88', ['moonstar 88'], 'opm'],
  ['Sandwich', [], 'opm band'],
  ['Chicosci', [], 'opm'],
  ['Urbandub', [], 'opm'],
  ['Typecast', [], 'opm'],
  ['Pedicab', [], 'opm'],
  ['Pupil', [], 'opm'],
  ['Kjwan', ['k-jwan'], 'opm'],
  ['Franco', [], 'opm band'],
  ['Join The Club', [], 'opm'],
  ['Orange and Lemons', ['orange & lemons'], 'opm'],
  ['Up Dharma Down', ['udd'], 'opm'],
  ['Soapdish', ['soap dish'], 'opm'],
  ['Shamrock', [], 'opm'],
  ['Brownman Revival', [], 'opm'],
  ['Mayonnaise', ['mayonaise'], 'opm'],
  ['Rocksteddy', ['rock steady'], 'opm'],
  ['6cyclemind', ['6 cyclemind', 'six cyclemind'], 'opm'],
  ['Callalily', ['callalilly'], 'opm'],
  ['Cueshe', ['cueshé'], 'opm'],
  ['Sponge Cola', ['spongecola'], 'opm'],
  ['Hale', [], 'opm band'],
  ['Kamikazee', [], 'opm'],
  ['Silent Sanctuary', [], 'opm'],
  ['Itchyworms', ['the itchyworms'], 'opm'],
  ['Bamboo', ['bamboo manalac'], 'opm'],
  ['Rico Blanco', [], 'opm'],
  ['Parokya ni Edgar', ['parokya'], 'opm'],
  ['Rivermaya', [], 'opm'],
  ['Siakol', [], 'opm'],
  ['Slapshock', [], 'opm'],
  ['Queso', ['cheese opm'], 'opm'],
  ['Greyhoundz', [], 'opm'],
  ['Hilera', [], 'opm'],
  ['Stonefree', [], 'opm'],
  ['Letter Day Story', [], 'opm'],
  ['Kiss Jane', [], 'opm'],
  ['Tanya Markova', [], 'opm'],
  ['Banda ni Kleggy', [], 'opm'],
  ['Gracenote', [], 'opm'],
  ['Maryzark', [], 'opm'],
  ['Faspitch', [], 'opm'],
  ['Dicta License', [], 'opm'],
  ['Kala', [], 'opm band'],
  ['Kenyo', [], 'opm'],
  ['Taken By Cars', [], 'opm'],
  ['Ciudad', [], 'opm band'],
  ['Ang Bandang Shirley', [], 'opm'],
  ['Peryodiko', [], 'opm'],
  ['Paramita', [], 'opm'],
  ['Narda', [], 'opm band'],
  ['Bloomfields', ['the bloomfields'], 'opm'],
  ['Missing Filemon', [], 'bisrock'],
  ['Junior Kilat', [], 'bisrock'],
  ['Phylum', [], 'bisrock'],
  ['Ambassadors', [], 'bisrock'],
  ['Aggressive Audio', [], 'bisrock'],
  ['Scrambledeggs', [], 'bisrock'],
  ['True Faith', [], 'opm'],
  ['Freestyle', [], 'opm'],
  ['South Border', [], 'opm'],
  ['Side A', [], 'opm'],
];

const OPM_2000S_POP_RNB_ACOUSTIC_RAP: Array<string | [string, string[], string?]> = [
  ['Luke Mejares', [], 'opm'],
  ['Paolo Santos', [], 'opm'],
  ['Jimmy Bondoc', [], 'opm'],
  ['Nyoy Volante', [], 'opm'],
  ['Top Suzara', [], 'opm'],
  ['Jinky Vidal', [], 'opm'],
  ['Sitti', ['sitti navarro'], 'opm'],
  ['Princess Velasco', [], 'opm'],
  ['Ice Seguerra', ['aiza seguerra'], 'opm'],
  ['Juris', ['juris fernandez'], 'opm'],
  ['MYMP', ['m.y.m.p', 'make your momma proud'], 'opm'],
  ['Nina', ['nina girado'], 'opm'],
  ['Kyla', [], 'opm'],
  ['Jay R', ['jay-r', 'jay r sillona'], 'opm'],
  ['Kris Lawrence', [], 'opm'],
  ['Billy Crawford', [], 'opm'],
  ['Duncan Ramos', [], 'opm'],
  ['Thor Dulay', ['thor'], 'opm'],
  ['Amber Davis', [], 'opm'],
  ['King Girado', ['king opm'], 'opm'],
  ['Sheryn Regis', [], 'opm'],
  ['Erik Santos', [], 'opm'],
  ['Christian Bautista', [], 'opm'],
  ['Rachelle Ann Go', [], 'opm'],
  ['Mark Bautista', [], 'opm'],
  ['Sarah Geronimo', ['sarah g'], 'opm'],
  ['Jed Madela', [], 'opm'],
  ['Yeng Constantino', [], 'opm'],
  ['Jay-R Siaboc', ['jay r siaboc'], 'opm'],
  ['Ronnie Liang', [], 'opm'],
  ['Bugoy Drilon', [], 'opm'],
  ['Liezel Garcia', [], 'opm'],
  ['Laarni Lozada', [], 'opm'],
  ['Charice', ['charice pempengco', 'jake zyrus'], 'opm'],
  ['Jona', ['jonalyn viray'], 'opm'],
  ['Maricris Garcia', [], 'opm'],
  ['Aicelle Santos', [], 'opm'],
  ['Gerald Santos', [], 'opm'],
  ['Brenan Espartinez', [], 'opm'],
  ['Frenchie Dy', [], 'opm'],
  ['Toni Gonzaga', [], 'opm'],
  ['Karylle', [], 'opm'],
  ['Nikki Gil', [], 'opm'],
  ['Heart Evangelista', [], 'opm'],
  ['Piolo Pascual', [], 'opm'],
  ['Sam Milby', [], 'opm'],
  ['Jericho Rosales', [], 'opm'],
  ['Jennylyn Mercado', [], 'opm'],
  ['Dennis Trillo', [], 'opm'],
  ['Yasmin Kurdi', [], 'opm'],
  ['Josh Santana', [], 'opm'],
  ['17:28', ['1728'], 'opm'],
  ['Freshmen', [], 'opm'],
  ['Gloc-9', ['gloc 9'], 'opm'],
  ['Salbakuta', [], 'opm'],
  ['Gagong Rapper', [], 'opm'],
  ['Repablikan', ['repablikan syndicate'], 'opm'],
  ['Curse One', [], 'opm'],
  ['Dice & K9', ['dice and k9'], 'opm'],
  ['Stick Figgas', [], 'opm'],
  ['Loonie', [], 'opm'],
  ['SexBomb Girls', ['sexbomb'], 'opm'],
  ['Bayani Agbayani', [], 'opm'],
  ['Vhong Navarro', [], 'opm'],
  ['Lito Camo', [], 'opm'],
  ['Willie Revillame', [], 'opm'],
  ['Sandara Park', [], 'opm'],
  ['Roxanne Barcelo', ['roxee b'], 'opm'],
  ['Kim Chiu', [], 'opm'],
  ['Maja Salvador', [], 'opm'],
  ['Carol Banawa', [], 'opm'],
  ['Jolina Magdangal', [], 'opm'],
  ['Roselle Nava', [], 'opm'],
  ['Vina Morales', [], 'opm'],
  ['Tootsie Guevara', [], 'opm'],
  ['Regine Velasquez', [], 'opm 2000s'],
  ['Ogie Alcasid', [], 'opm 2000s'],
  ['Jaya', [], 'opm'],
  ['Lani Misalucha', [], 'opm'],
  ['Janno Gibbs', [], 'opm'],
  ['Gary Valenciano', [], 'opm'],
];

// ============================================================================
// STRICTLY AUTHENTIC 2000s-ERA (2000–2009) INTERNATIONAL ARTISTS & BANDS
// ============================================================================
const INTL_2000S_POP_RNB_HIPHOP: Array<string | [string, string[], string?]> = [
  ['Fort Minor', []],
  ['Vanessa Carlton', []],
  ['Michelle Branch', []],
  ['Jesse McCartney', []],
  ['Ashlee Simpson', []],
  ['Iyaz', []],
  ['Jay Sean', []],
  ['Taio Cruz', []],
  ['Natasha Bedingfield', []],
  ['Daniel Bedingfield', []],
  ['Gavin DeGraw', []],
  ['A1', ['a1 band'], 'band'],
  ['BBMak', []],
  ['O-Town', []],
  ['98 Degrees', []],
  ['Busted', []],
  ['McFly', []],
  ['Gareth Gates', []],
  ['Will Young', []],
  ['Shayne Ward', []],
  ['Delta Goodrem', []],
  ['Atomic Kitten', []],
  ['S Club 7', []],
  ['Girls Aloud', []],
  ['Sugababes', []],
  ['t.A.T.u.', ['tatu']],
  ['Cascada', []],
  ['Anastacia', []],
  ['Dido', []],
  ['KT Tunstall', []],
  ['Corinne Bailey Rae', []],
  ['Joss Stone', []],
  ['Norah Jones', []],
  ['Duffy', []],
  ['Amy Winehouse', []],
  ['Lily Allen', []],
  ['Leona Lewis', []],
  ['Sara Bareilles', []],
  ['Colbie Caillat', []],
  ['JoJo', [], 'singer 2000s'],
  ['Hilary Duff', []],
  ['Mandy Moore', []],
  ['Jessica Simpson', []],
  ['Nelly Furtado', []],
  ['Gwen Stefani', []],
  ['Fergie', []],
  ['Black Eyed Peas', ['the black eyed peas']],
  ['Pussycat Dolls', ['the pussycat dolls']],
  ['Kelly Clarkson', []],
  ['Avril Lavigne', []],
  ['Alicia Keys', []],
  ['Christina Aguilera', []],
  ['Britney Spears', []],
  ['Beyonce', ['beyoncé']],
  ["Destiny's Child", ['destinys child']],
  ['Justin Timberlake', []],
  ['NSYNC', ['*nsync', 'n sync']],
  ['Backstreet Boys', []],
  ['Westlife', []],
  ['Ronan Keating', []],
  ['Robbie Williams', []],
  ['Jennifer Lopez', []],
  ['Shakira', []],
  ['Kylie Minogue', []],
  ['Enrique Iglesias', []],
  ['Craig David', []],
  ['James Blunt', []],
  ['James Morrison', []],
  ['Paolo Nutini', []],
  ['Mika', []],
  ['Jason Mraz', []],
  ['Jack Johnson', []],
  ['John Mayer', []],
  ['Rob Thomas', []],
  ['Michael Buble', ['michael bublé']],
  ['Josh Groban', []],
  ['Jordin Sparks', []],
  ['Carrie Underwood', []],
  ['Jennifer Hudson', []],
  ['Fantasia', ['fantasia barrino']],
  ['Keyshia Cole', []],
  ['Ashanti', []],
  ['Ciara', []],
  ['Amerie', []],
  ['Keri Hilson', []],
  ['Kelly Rowland', []],
  ['Estelle', []],
  ['Sean Kingston', []],
  ['Jason Derulo', []],
  ['Usher', []],
  ['Ne-Yo', ['neyo']],
  ['Chris Brown', []],
  ['Akon', []],
  ['T-Pain', ['tpain']],
  ['Mario', [], 'r&b'],
  ['Omarion', []],
  ['Trey Songz', []],
  ['Flo Rida', []],
  ['Sean Paul', []],
  ['Shaggy', []],
  ['OutKast', ['outkast']],
  ['Nelly', []],
  ['Ja Rule', []],
  ['50 Cent', []],
  ['Eminem', []],
  ['Kanye West', []],
  ['Ludacris', []],
  ['Lil Wayne', []],
  ['Lupe Fiasco', []],
  ['B.o.B', ['bob']],
  ['Gym Class Heroes', []],
  ['Kid Cudi', []],
  ['John Legend', []],
  ['Robin Thicke', []],
  ['Musiq Soulchild', []],
  ['Timbaland', []],
  ['Gorillaz', []],
  ['Daft Punk', []],
  ['David Guetta', []],
  ['Bob Sinclar', []],
  ['Jonas Brothers', []],
  ['Miley Cyrus', []],
  ['Demi Lovato', []],
  ['Katy Perry', []],
  ['Pink', ['p!nk']],
  ['Rihanna', []],
  ['Lady Gaga', []],
];

const INTL_2000S_ROCK_ALT_POPPUNK_COUNTRY: Array<string | [string, string[], string?]> = [
  ['Plain White T\'s', ['plain white ts']],
  ['Secondhand Serenade', []],
  ['The Red Jumpsuit Apparatus', ['red jumpsuit apparatus']],
  ['Switchfoot', []],
  ['All Time Low', []],
  ['Boys Like Girls', []],
  ['Yellowcard', []],
  ['Dashboard Confessional', []],
  ['The All-American Rejects', ['all-american rejects', 'all american rejects']],
  ['Sum 41', []],
  ['New Found Glory', []],
  ['Good Charlotte', []],
  ['Simple Plan', []],
  ['We The Kings', []],
  ['Metro Station', []],
  ['Cute Is What We Aim For', []],
  ['Mayday Parade', []],
  ['Cobra Starship', []],
  ['3OH!3', []],
  ['Hellogoodbye', []],
  ['Relient K', []],
  ['Anberlin', []],
  ['Jimmy Eat World', []],
  ['Taking Back Sunday', []],
  ['The Used', []],
  ['Hawthorne Heights', []],
  ['Story of the Year', []],
  ['AFI', []],
  ['Thirty Seconds to Mars', ['30 seconds to mars']],
  ['My Chemical Romance', []],
  ['Fall Out Boy', []],
  ['Panic! At The Disco', ['panic at the disco']],
  ['Paramore', []],
  ['Blink-182', ['blink 182']],
  ['Linkin Park', []],
  ['Evanescence', []],
  ['The Fray', []],
  ['Augustana', []],
  ['Five for Fighting', []],
  ['The Calling', []],
  ['Lifehouse', []],
  ['Hoobastank', []],
  ['3 Doors Down', []],
  ['Creed', []],
  ['Nickelback', []],
  ['Daughtry', []],
  ['Hinder', []],
  ['Default', [], 'band'],
  ['Theory of a Deadman', []],
  ['Puddle of Mudd', []],
  ['Staind', []],
  ['Seether', []],
  ['Three Days Grace', []],
  ['Breaking Benjamin', []],
  ['Skillet', []],
  ['Papa Roach', []],
  ['Shinedown', []],
  ['Incubus', []],
  ['Audioslave', []],
  ['System of a Down', []],
  ['Avenged Sevenfold', []],
  ['Bullet For My Valentine', []],
  ['Matchbox Twenty', ['matchbox 20']],
  ['Vertical Horizon', []],
  ['Nine Days', []],
  ['Train', [], 'band'],
  ['OneRepublic', ['one republic']],
  ['The Script', []],
  ['Coldplay', []],
  ['Maroon 5', []],
  ['Keane', []],
  ['Snow Patrol', []],
  ['Travis', [], 'band'],
  ['Muse', []],
  ['Franz Ferdinand', []],
  ['Arctic Monkeys', []],
  ['The Strokes', []],
  ['The Killers', []],
  ['Kings of Leon', []],
  ['Kaiser Chiefs', []],
  ['Kasabian', []],
  ['Jet', [], 'band'],
  ['The Kooks', []],
  ['Razorlight', []],
  ['The Fratellis', []],
  ['The Ting Tings', []],
  ['The White Stripes', []],
  ['Yeah Yeah Yeahs', []],
  ['MGMT', []],
  ['Phoenix', [], 'band'],
  ['Vampire Weekend', []],
  ['Empire of the Sun', []],
  ['Florence + The Machine', ['florence and the machine']],
  ['Death Cab for Cutie', []],
  ['Weezer', []],
  ['Fountains of Wayne', []],
  ['Bowling for Soup', []],
  ['Foo Fighters', []],
  ['The Rasmus', []],
  ['Within Temptation', []],
  ['Nightwish', []],
  ['Tokio Hotel', []],
  ['Savage Garden', []],
  ['Darren Hayes', []],
  ['The Corrs', []],
  ['Lady A', ['lady antebellum']],
  ['Rascal Flatts', []],
  ['Keith Urban', []],
  ['Sugarland', []],
  ['Miranda Lambert', []],
  ['Brad Paisley', []],
  ['Dierks Bentley', []],
  ['Blake Shelton', []],
  ['Lonestar', []],
  ['Lee Ann Womack', []],
];

function buildSpecs(
  list: Array<string | [string, string[], string?]>,
  category: SongCategory
): ArtistSpec[] {
  const seen = new Set<string>();
  const out: ArtistSpec[] = [];
  for (const item of list) {
    const name = (Array.isArray(item) ? item[0] : item).trim();
    if (!name) continue;
    const low = name.toLowerCase();
    if (seen.has(low)) continue;
    seen.add(low);
    out.push({
      name,
      aliases: Array.isArray(item) ? item[1] : undefined,
      searchHint: Array.isArray(item) ? item[2] : undefined,
      category,
    });
  }
  return out;
}

const OPM_2000S_SPECS: ArtistSpec[] = [
  ...buildSpecs(OPM_2000S_ROCK_AND_BANDS, 'OPM Rock'),
  ...buildSpecs(OPM_2000S_POP_RNB_ACOUSTIC_RAP, 'OPM Classics'),
];

const INTL_2000S_SPECS: ArtistSpec[] = [
  ...buildSpecs(INTL_2000S_POP_RNB_HIPHOP, 'Pop & Duets'),
  ...buildSpecs(INTL_2000S_ROCK_ALT_POPPUNK_COUNTRY, 'English Classics'),
];

interface RawVideo {
  videoId: string;
  rawTitle: string;
  channel: string;
  durationSec: number;
}

interface CandidateSong {
  youtubeId: string;
  title: string;
  artist: string;
  category: SongCategory;
  durationSec: number;
  channel: string;
  bucket: 'opm2000s' | 'intl2000s';
}

function normAlnum(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function canonTitle(title: string): string {
  const stripped = title
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(
      /\b(acoustic|piano|female\s*key|male\s*key|lower\s*key|higher\s*key|remastered|remaster|version|ver\.?|ost|live|radio\s*edit|edit|duet|without\s*backing\s*vocals|with\s*backing\s*vocals|on\s*screen|cc|hd|hq)\b/gi,
      ' '
    );
  const base = normAlnum(stripped);
  return base.length >= 2 ? base : normAlnum(title);
}

// Map every artist alias to its canonical name so alias variants never duplicate
const ALIAS_TO_CANONICAL = new Map<string, string>();
for (const sp of [...OPM_2000S_SPECS, ...INTL_2000S_SPECS]) {
  const canon = normAlnum(sp.name).replace(/^the\s+/, '').trim();
  ALIAS_TO_CANONICAL.set(normAlnum(sp.name), canon);
  ALIAS_TO_CANONICAL.set(canon, canon);
  for (const al of sp.aliases ?? []) {
    ALIAS_TO_CANONICAL.set(normAlnum(al), canon);
    ALIAS_TO_CANONICAL.set(normAlnum(al).replace(/^the\s+/, '').trim(), canon);
  }
}

function canonArtist(artist: string): string {
  const fullNorm = normAlnum(artist);
  if (ALIAS_TO_CANONICAL.has(fullNorm)) return ALIAS_TO_CANONICAL.get(fullNorm)!;

  const primary =
    artist.split(/\b(?:ft\.?|feat\.?|featuring|with|duet\s+with|vs\.?|x)\b|[&,/]/i)[0] ?? artist;
  const base = normAlnum(primary).replace(/^the\s+/, '').trim();
  if (ALIAS_TO_CANONICAL.has(base)) return ALIAS_TO_CANONICAL.get(base)!;
  return base.length >= 2 ? base : fullNorm.replace(/^the\s+/, '').trim();
}

class Deduplicator {
  readonly seenIds = new Set<string>();
  private readonly seenPairs = new Set<string>();

  addExisting(youtubeId: string | null, title: string, artist: string): void {
    if (youtubeId) this.seenIds.add(youtubeId);
    for (const k of this.computeKeys(title, artist)) {
      this.seenPairs.add(k);
    }
  }

  hasOrRegister(youtubeId: string, title: string, artist: string): boolean {
    if (this.seenIds.has(youtubeId)) return true;
    const keys = this.computeKeys(title, artist);
    for (const k of keys) {
      if (this.seenPairs.has(k)) return true;
    }
    this.seenIds.add(youtubeId);
    for (const k of keys) {
      this.seenPairs.add(k);
    }
    return false;
  }

  private computeKeys(title: string, artist: string): string[] {
    const nt = normAlnum(title);
    const na = normAlnum(artist);
    const ct = canonTitle(title);
    const ca = canonArtist(artist);
    const out = [`${nt}::${na}`, `${ct}::${ca}`];
    if (nt && na) out.push(`${na}::${nt}`);
    if (ct && ca) out.push(`${ca}::${ct}`);
    return out;
  }
}

function toSmartTitleCase(s: string): string {
  const trimmed = s.replace(/\uFFFD/g, '').trim();
  if (!trimmed) return trimmed;
  const letters = trimmed.replace(/[^a-zA-Z]/g, '');
  if (letters.length >= 4 && letters === letters.toUpperCase()) {
    return trimmed
      .toLowerCase()
      .replace(/(^|[\s\-/'(["])([a-z])/g, (_m, p1: string, p2: string) => p1 + p2.toUpperCase());
  }
  return trimmed;
}

function stripVideokeNoise(raw: string): string {
  const withBracketArtist = raw.replace(
    /^([^[\]()]{2,55})\[\s*([^[\]]{2,40})\s*\]\s*(?:karaoke|videoke|minus\s*one|instrumental)/i,
    (_m, t: string, a: string) =>
      /karaoke|videoke|hd|hq|4k|key|version|lyrics|piano|acoustic|uvr/i.test(a)
        ? _m
        : `${t.trim()} - ${a.trim()} (Karaoke)`
  );

  return withBracketArtist
    .replace(/\uFFFD/g, ' ')
    .replace(/^\s*\(\d{4,6}\)\s*/, '')
    .replace(/\b\d{5,6}\s*\((?:hd|hq|4k)\)/gi, ' ')
    .replace(/^\s*\[(?:karaoke|videoke|hd|hq)[^\]]*\]\s*/i, '')
    .replace(/\s+-by\s+/gi, ' - ')
    .replace(/\s+~\s+/g, ' - ')
    .replace(/\b4k\s*uhd\b/gi, ' ')
    .replace(/\(\s*reyna\s*3c\s*\)/gi, ' ')
    .replace(/\(\s*no\s*guide\s*melody\s*\)/gi, ' ')
    .replace(/\(\s*piano\s*xl[^)]*\)/gi, ' ')
    .replace(/\(\s*cc\s*\)/gi, ' ')
    .replace(/\bon\s+screen\b/gi, ' ')
    .replace(/\bpinoy\s*karaoke\s*online\b/gi, ' ')
    .replace(/#[a-zA-Z0-9_]+/g, ' ')
    .replace(/【[^】]*】/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sideMatchesArtist(side: string, spec: ArtistSpec): boolean {
  const sideNorm = normAlnum(side).replace(/^the\s+/, '').trim();
  if (!sideNorm) return false;
  const names = [spec.name, ...(spec.aliases ?? [])]
    .map((n) => normAlnum(n).replace(/^the\s+/, '').trim())
    .filter(Boolean);

  for (const target of names) {
    if (sideNorm === target) return true;
    if (
      sideNorm.startsWith(`${target} ft `) ||
      sideNorm.startsWith(`${target} feat `) ||
      sideNorm.startsWith(`${target} featuring `) ||
      sideNorm.startsWith(`${target} and `) ||
      sideNorm.startsWith(`${target} x `) ||
      sideNorm.startsWith(`${target} with `)
    ) {
      return true;
    }
    if (target.includes(' ') && target.length >= 8) {
      const re = new RegExp(`(^|\\s)${target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`);
      if (re.test(sideNorm) && sideNorm.length <= target.length + 26) return true;
    }
  }
  return false;
}

function parseForTargetArtist(
  rawTitle: string,
  channel: string,
  spec: ArtistSpec
): { title: string; artist: string } | null {
  const preCleaned = stripVideokeNoise(rawTitle);
  const meta = cleanKaraokeMeta(preCleaned, channel);

  const stripped = preCleaned
    .replace(/\|.*$/, '')
    .replace(
      /\([^)]*(?:karaoke|videoke|instrumental|lyrics|version|minus one|key|hd|hq|piano|acoustic|full band|in the style of)[^)]*\)/gi,
      ' '
    )
    .replace(
      /\[[^\]]*(?:karaoke|videoke|instrumental|lyrics|version|minus one|key|hd|hq|uvr)[^\]]*\]/gi,
      ' '
    )
    .replace(
      /\b(?:karaoke\s*version|karaoke|videoke|instrumental|minus\s*one|with\s*lyrics|lyrics?|high\s*quality|hq|hd)\b/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();

  // Check "(In the Style of <Artist>)" pattern too
  const inStyleMatch = rawTitle.match(/\(\s*in\s+the\s+style\s+of\s+([^)]+)\)/i);
  const inStyleMatchesSpec = inStyleMatch ? sideMatchesArtist(inStyleMatch[1], spec) : false;

  const sepMatch =
    stripped.match(/^(.+?)\s+[•·]\s+(.+)$/) ||
    stripped.match(/^(.+?)\s+[-–—]\s+(.+)$/) ||
    stripped.match(/^(.+?)\s+by\s+(.+)$/i);

  let songTitle = '';
  if (sepMatch) {
    const left = sepMatch[1].replace(/^[-–—:|•\s]+|[-–—:|•\s]+$/g, '').trim();
    const right = sepMatch[2].replace(/^[-–—:|•\s]+|[-–—:|•\s]+$/g, '').trim();
    const leftIsArtist = sideMatchesArtist(left, spec);
    const rightIsArtist = sideMatchesArtist(right, spec);
    if (leftIsArtist && !rightIsArtist) {
      songTitle = right;
    } else if (rightIsArtist && !leftIsArtist) {
      songTitle = left;
    } else if (inStyleMatchesSpec && !leftIsArtist && !rightIsArtist) {
      songTitle = left;
    } else {
      return null;
    }
  } else if (inStyleMatchesSpec) {
    songTitle = stripped;
  } else {
    const metaArtistMatch = sideMatchesArtist(meta.artist, spec);
    const metaTitleMatch = sideMatchesArtist(meta.title, spec);
    if (metaArtistMatch && !metaTitleMatch) {
      songTitle = meta.title;
    } else if (metaTitleMatch && !metaArtistMatch) {
      songTitle = meta.artist;
    } else {
      return null;
    }
  }

  songTitle = toSmartTitleCase(
    songTitle
      .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
      .replace(/[\(\[\{]\s*[\)\]\}]/g, ' ')
      .replace(/\s*[-–—|•:]\s*$/g, '')
      .replace(/^\s*[-–—|•:]\s*/g, '')
      .replace(/\s+/g, ' ')
      .trim()
  );

  if (songTitle.length < 2 || songTitle.length > 82) return null;
  if (!/[a-zA-Z]{2,}/.test(songTitle)) return null;
  if (sideMatchesArtist(songTitle, spec)) return null;
  if (/^(karaoke|instrumental|minus one|videoke|lyrics|track)$/i.test(songTitle)) return null;

  return { title: songTitle, artist: spec.name };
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

function walkYoutubeJson(node: unknown, videosOut: RawVideo[], tokensOut: string[]): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) walkYoutubeJson(item, videosOut, tokensOut);
    return;
  }
  const obj = node as Record<string, unknown>;

  if (obj.videoRenderer && typeof obj.videoRenderer === 'object') {
    const vr = obj.videoRenderer as Record<string, unknown>;
    const videoId = typeof vr.videoId === 'string' ? vr.videoId : '';
    const titleRuns = (vr.title as { runs?: Array<{ text?: string }> } | undefined)?.runs;
    const simpleTitle = (vr.title as { simpleText?: string } | undefined)?.simpleText;
    const rawTitle = Array.isArray(titleRuns)
      ? titleRuns.map((r) => r.text ?? '').join('')
      : (simpleTitle ?? '');
    const ownerRuns = (vr.ownerText as { runs?: Array<{ text?: string }> } | undefined)?.runs;
    const channel = ownerRuns?.[0]?.text ?? '';
    const durText = (vr.lengthText as { simpleText?: string } | undefined)?.simpleText ?? '';
    const durationSec = parseDurationSec(durText);
    if (/^[a-zA-Z0-9_-]{11}$/.test(videoId) && rawTitle) {
      videosOut.push({ videoId, rawTitle, channel, durationSec });
    }
    return;
  }

  if (obj.lockupViewModel && typeof obj.lockupViewModel === 'object') {
    const lv = obj.lockupViewModel as Record<string, unknown>;
    const videoId = typeof lv.contentId === 'string' ? lv.contentId : '';
    const metaWrap = lv.metadata as Record<string, unknown> | undefined;
    const meta = metaWrap?.lockupMetadataViewModel as Record<string, unknown> | undefined;
    const titleObj = meta?.title as { content?: string } | undefined;
    const rawTitle = typeof titleObj?.content === 'string' ? titleObj.content : '';
    const durationSec = findBadgeDuration(lv.contentImage);
    if (/^[a-zA-Z0-9_-]{11}$/.test(videoId) && rawTitle) {
      videosOut.push({ videoId, rawTitle, channel: '', durationSec });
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

function buildArtistLookup(specs: ArtistSpec[]): Map<string, ArtistSpec> {
  const map = new Map<string, ArtistSpec>();
  for (const sp of specs) {
    map.set(normAlnum(sp.name), sp);
    map.set(normAlnum(sp.name).replace(/^the\s+/, '').trim(), sp);
    for (const al of sp.aliases ?? []) {
      map.set(normAlnum(al), sp);
      map.set(normAlnum(al).replace(/^the\s+/, '').trim(), sp);
    }
  }
  return map;
}

const INTL_2000S_LOOKUP = buildArtistLookup(INTL_2000S_SPECS);

function match2000sArtistField(
  rawField: string,
  lookup: Map<string, ArtistSpec>
): ArtistSpec | null {
  const cleaned = rawField
    .replace(
      /\b(?:karaoke|videoke|hd|hq|4k|official|version|instrumental|minus\s*one|lyrics?|original\s*key)\b/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;

  const full = normAlnum(cleaned);
  if (lookup.has(full)) return lookup.get(full)!;
  const fullNoThe = full.replace(/^the\s+/, '').trim();
  if (lookup.has(fullNoThe)) return lookup.get(fullNoThe)!;

  const primary =
    cleaned.split(/\b(?:ft\.?|feat\.?|featuring|with|duet\s+with|vs\.?|x)\b|[,/]/i)[0] ?? cleaned;
  const pNorm = normAlnum(primary).replace(/^the\s+/, '').trim();
  if (pNorm.length >= 2 && lookup.has(pNorm)) return lookup.get(pNorm)!;

  const parts = cleaned.split(/\b(?:ft\.?|feat\.?|featuring|with|and|x)\b|[&,/]/i);
  for (const p of parts) {
    const np = normAlnum(p).replace(/^the\s+/, '').trim();
    if (np.length >= 3 && lookup.has(np)) return lookup.get(np)!;
  }
  return null;
}

const INTL_CLEAN_BROWSE_CHANNELS: Array<{ handle: string; label: string; maxPages: number }> = [
  { handle: '@ZoomKaraokeOfficial', label: 'Zoom Karaoke', maxPages: 950 },
  { handle: '@StingrayKaraoke', label: 'Stingray Karaoke', maxPages: 950 },
  { handle: '@partytymekaraokechannel6967', label: 'Party Tyme Karaoke', maxPages: 900 },
  { handle: '@MrEntertainerKaraokeChannel', label: 'MrEntertainerKaraoke', maxPages: 750 },
  { handle: '@TheKaraokeChannelOfficial', label: 'The Karaoke Channel', maxPages: 700 },
  { handle: '@KaraokeOnVEVO', label: 'Karaoke On VEVO', maxPages: 500 },
  { handle: '@CCKaraoke', label: 'CC Karaoke', maxPages: 450 },
  { handle: '@CCKaraokeX', label: 'CC Karaoke X', maxPages: 350 },
  { handle: '@KaraokeHits', label: 'Karaoke Hits', maxPages: 500 },
  { handle: '@KingOfKaraoke', label: 'King Of Karaoke', maxPages: 500 },
  { handle: '@KaraokeWorld', label: 'Karaoke World', maxPages: 450 },
  { handle: '@ShironKaraoke', label: 'Shiron Karaoke', maxPages: 400 },
  { handle: '@ceolifykaraoke', label: 'Ceolify Karaoke', maxPages: 400 },
  { handle: '@KaraokeAllKeys', label: 'Karaoke All Keys', maxPages: 400 },
  { handle: '@SunflyKaraokeOfficial', label: 'Sunfly Karaoke', maxPages: 500 },
  { handle: '@SBI_Karaoke', label: 'SBI Karaoke', maxPages: 500 },
  { handle: '@ameritzkaraoke', label: 'Ameritz Karaoke', maxPages: 500 },
  { handle: '@Sing2Guitar', label: 'Sing2Guitar', maxPages: 400 },
];

async function browseChannelFor2000sIntl(
  source: { handle: string; label: string; maxPages: number },
  dedup: Deduplicator,
  needMore: () => boolean
): Promise<{ candidates: CandidateSong[]; pagesScanned: number }> {
  const candidates: CandidateSong[] = [];
  let pages = 0;

  try {
    const pageRes = await fetch(`https://www.youtube.com/${source.handle}/videos`, {
      headers: {
        'User-Agent': UA,
        'Accept-Language': 'en-US,en;q=0.9',
        Cookie: 'CONSENT=YES+cb.20210328-17-p0.en+FX+417',
      },
      signal: AbortSignal.timeout(15000),
    });
    if (!pageRes.ok) return { candidates, pagesScanned: 0 };

    const html = await pageRes.text();
    const apiKey = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1] ?? '';
    const clientVersion =
      html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/)?.[1] ?? '2.20260101.00.00';
    const visitorData = html.match(/"visitorData":"([^"]+)"/)?.[1] ?? '';
    const jsonStr =
      extractBalancedJson(html, 'var ytInitialData =') ||
      extractBalancedJson(html, 'window["ytInitialData"] =');
    if (!jsonStr) return { candidates, pagesScanned: 0 };

    const ingest = (nodes: RawVideo[]) => {
      for (const rv of nodes) {
        if (!needMore()) break;
        rv.channel = source.label;
        if (dedup.seenIds.has(rv.videoId)) continue;
        if (rv.durationSec > 0 && (rv.durationSec < 75 || rv.durationSec > 440)) continue;
        if (NON_LATIN_SCRIPT.test(rv.rawTitle)) continue;
        if (!isCleanKaraokeTitle(rv.rawTitle)) continue;
        if (STRICT_REJECT_TITLE.test(rv.rawTitle)) continue;
        if (ALTERED_KEY_MARKER.test(rv.rawTitle)) continue;

        const preCleaned = stripVideokeNoise(rv.rawTitle);
        const meta = cleanKaraokeMeta(preCleaned, source.label);
        const fromArtist = match2000sArtistField(meta.artist, INTL_2000S_LOOKUP);
        const fromTitle = !fromArtist ? match2000sArtistField(meta.title, INTL_2000S_LOOKUP) : null;
        const spec = fromArtist ?? fromTitle;
        if (!spec) continue;

        const parsed = parseForTargetArtist(rv.rawTitle, source.label, spec);
        const finalTitle =
          parsed?.title ??
          toSmartTitleCase((fromTitle && !fromArtist ? meta.artist : meta.title).trim());
        if (finalTitle.length < 2 || finalTitle.length > 82) continue;
        if (!/[a-zA-Z]{2,}/.test(finalTitle)) continue;
        if (sideMatchesArtist(finalTitle, spec)) continue;

        if (dedup.hasOrRegister(rv.videoId, finalTitle, spec.name)) continue;

        candidates.push({
          youtubeId: rv.videoId,
          title: finalTitle,
          artist: spec.name,
          category: spec.category,
          durationSec: rv.durationSec || 210,
          channel: source.label,
          bucket: 'intl2000s',
        });
      }
    };

    const firstVids: RawVideo[] = [];
    const firstTokens: string[] = [];
    walkYoutubeJson(JSON.parse(jsonStr), firstVids, firstTokens);
    ingest(firstVids);

    let token: string | null = firstTokens[0] ?? null;
    pages = 1;

    while (token && apiKey && needMore() && pages < source.maxPages) {
      try {
        const contRes = await fetch(
          `https://www.youtube.com/youtubei/v1/browse?key=${encodeURIComponent(apiKey)}&prettyPrint=false`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'User-Agent': UA,
              'Accept-Language': 'en-US,en;q=0.9',
              'X-Goog-Visitor-Id': visitorData,
            },
            body: JSON.stringify({
              context: {
                client: { clientName: 'WEB', clientVersion, visitorData, hl: 'en', gl: 'PH' },
              },
              continuation: token,
            }),
            signal: AbortSignal.timeout(11000),
          }
        );
        if (!contRes.ok) break;
        const batchVids: RawVideo[] = [];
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
  } catch {
    // ignore channel error
  }

  return { candidates, pagesScanned: pages };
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

function isAcceptableKaraokeVideo(v: RawVideo): boolean {
  if (!/^[a-zA-Z0-9_-]{11}$/.test(v.videoId)) return false;
  if (v.durationSec < 75 || v.durationSec > 440) return false;
  if (NON_LATIN_SCRIPT.test(v.rawTitle)) return false;
  if (!isCleanKaraokeTitle(v.rawTitle)) return false;
  if (STRICT_REJECT_TITLE.test(v.rawTitle)) return false;
  if (ALTERED_KEY_MARKER.test(v.rawTitle)) return false;
  if (INTRO_OUTRO_HEAVY_OR_BLOCKED_CHANNELS.test(v.channel)) return false;
  if (/karafun/i.test(v.channel)) return false;
  if (!KARAOKE_MARKER.test(v.rawTitle) && !KARAOKE_MARKER.test(v.channel)) return false;
  return true;
}

interface InnerTubeSession {
  apiKey: string;
  clientVersion: string;
}

async function initInnerTubeSession(): Promise<InnerTubeSession> {
  const res = await fetch('https://www.youtube.com/results?search_query=karaoke', {
    headers: {
      'User-Agent': UA,
      'Accept-Language': 'en-US,en;q=0.9',
      Cookie: 'CONSENT=YES+cb.20210328-17-p0.en+FX+417',
    },
    signal: AbortSignal.timeout(15000),
  });
  const html = await res.text();
  const apiKey = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1] ?? '';
  const clientVersion =
    html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/)?.[1] ?? '2.20260101.00.00';
  if (!apiKey) throw new Error('Could not obtain YouTube InnerTube API key');
  return { apiKey, clientVersion };
}

async function searchYoutubePages(
  session: InnerTubeSession,
  query: string,
  maxPages = 2
): Promise<RawVideo[]> {
  const all: RawVideo[] = [];
  let token: string | null = null;

  for (let p = 0; p < maxPages; p++) {
    if (p > 0 && !token) break;
    try {
      const body =
        p === 0
          ? {
              context: {
                client: {
                  clientName: 'WEB',
                  clientVersion: session.clientVersion,
                  hl: 'en',
                  gl: 'PH',
                },
              },
              query,
            }
          : {
              context: {
                client: {
                  clientName: 'WEB',
                  clientVersion: session.clientVersion,
                  hl: 'en',
                  gl: 'PH',
                },
              },
              continuation: token,
            };

      const res = await fetch(
        `https://www.youtube.com/youtubei/v1/search?key=${encodeURIComponent(session.apiKey)}&prettyPrint=false`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': UA,
            'Accept-Language': 'en-US,en;q=0.9',
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(10000),
        }
      );
      if (!res.ok) break;
      const vids: RawVideo[] = [];
      const tokens: string[] = [];
      walkYoutubeJson(await res.json(), vids, tokens);
      all.push(...vids);
      token = tokens[0] ?? null;
    } catch {
      break;
    }
  }

  all.sort((a, b) => {
    const score = (v: RawVideo) =>
      (TIER1_CLEAN_NO_INTRO_OUTRO_CHANNELS.test(v.channel) ? 100 : 0) -
      (ALTERED_KEY_MARKER.test(v.rawTitle) ? 50 : 0);
    return score(b) - score(a);
  });

  return all;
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

  await mapPool(entries, 32, async ([prefix, ids]) => {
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

async function verifyCandidatesBatch(
  candidates: CandidateSong[],
  maxNeeded: number
): Promise<CandidateSong[]> {
  if (candidates.length === 0 || maxNeeded <= 0) return [];
  const sbFlagged = await batchSponsorBlockFlagged(candidates.map((c) => c.youtubeId));
  const afterSb = candidates.filter((c) => !sbFlagged.has(c.youtubeId));
  const oembeds = await mapPool(afterSb, 50, async (c) => getYouTubeOEmbed(c.youtubeId));
  const passed: CandidateSong[] = [];
  for (let i = 0; i < afterSb.length; i++) {
    if (oembeds[i]?.ok) {
      passed.push(afterSb[i]);
      if (passed.length >= maxNeeded) break;
    }
  }
  return passed;
}

async function harvest2000sBucketByArtists(
  session: InnerTubeSession,
  specs: ArtistSpec[],
  bucket: 'opm2000s' | 'intl2000s',
  targetCount: number,
  dedup: Deduplicator,
  maxPerArtist: number
): Promise<CandidateSong[]> {
  const verified: CandidateSong[] = [];
  const WAVE_SIZE = 12;

  for (let i = 0; i < specs.length && verified.length < targetCount; i += WAVE_SIZE) {
    const wave = specs.slice(i, i + WAVE_SIZE);
    const waveLists = await mapPool(wave, 8, async (spec) => {
      const q = spec.searchHint
        ? `${spec.name} ${spec.searchHint} karaoke`
        : `${spec.name} karaoke`;
      const vids = await searchYoutubePages(session, q, 2);
      return { spec, vids };
    });

    const rawCandidates: CandidateSong[] = [];
    for (const { spec, vids } of waveLists) {
      let addedForArtist = 0;
      for (const rv of vids) {
        if (addedForArtist >= maxPerArtist) break;
        if (dedup.seenIds.has(rv.videoId)) continue;
        if (!isAcceptableKaraokeVideo(rv)) continue;

        const parsed = parseForTargetArtist(rv.rawTitle, rv.channel, spec);
        if (!parsed) continue;
        if (dedup.hasOrRegister(rv.videoId, parsed.title, parsed.artist)) continue;

        rawCandidates.push({
          youtubeId: rv.videoId,
          title: parsed.title,
          artist: parsed.artist,
          category: spec.category,
          durationSec: rv.durationSec || 210,
          channel: rv.channel,
          bucket,
        });
        addedForArtist++;
      }
    }

    const passed = await verifyCandidatesBatch(rawCandidates, targetCount - verified.length);
    verified.push(...passed);
    console.log(
      `   [${bucket}] Wave ${Math.floor(i / WAVE_SIZE) + 1}/${Math.ceil(specs.length / WAVE_SIZE)} ` +
        `-> raw ${String(rawCandidates.length).padStart(3)}, verified +${String(passed.length).padStart(3)} ` +
        `(${verified.length.toLocaleString()}/${targetCount.toLocaleString()})`
    );
  }

  return verified;
}

async function main(): Promise<void> {
  const t0 = Date.now();
  const db = getDb();

  const existing = db
    .prepare(`SELECT youtube_id, title, artist FROM songs`)
    .all() as Array<{ youtube_id: string | null; title: string; artist: string }>;

  const dedup = new Deduplicator();
  for (const r of existing) {
    dedup.addExisting(r.youtube_id, r.title, r.artist);
  }

  const beforeCount = getTotalSongCount();
  console.log(
    `\nCurrent DB: ${beforeCount.toLocaleString()} songs.` +
      `\nTargets: +${TARGET_OPM_2000S.toLocaleString()} Filipino 2000s + +${TARGET_INTL_2000S.toLocaleString()} International 2000s = +${(TARGET_OPM_2000S + TARGET_INTL_2000S).toLocaleString()} non-duplicate 2000s songs` +
      `\nCurated 2000s Artists: ${OPM_2000S_SPECS.length} OPM 2000s + ${INTL_2000S_SPECS.length} International 2000s`
  );

  const session = await initInnerTubeSession();

  console.log(`\n[Step 1] Harvesting +${TARGET_OPM_2000S} non-duplicate 2000s Filipino OPM songs...`);
  let verifiedOpm = await harvest2000sBucketByArtists(
    session,
    OPM_2000S_SPECS,
    'opm2000s',
    TARGET_OPM_2000S,
    dedup,
    18
  );

  // If first pass with cap=18 per artist needs a small top-up, do a deeper page 3-4 pass on remaining OPM 2000s artists
  if (verifiedOpm.length < TARGET_OPM_2000S) {
    console.log(`   [opm2000s] Running deep-catalog pass for remaining ${TARGET_OPM_2000S - verifiedOpm.length} songs...`);
    for (let i = 0; i < OPM_2000S_SPECS.length && verifiedOpm.length < TARGET_OPM_2000S; i += 12) {
      const wave = OPM_2000S_SPECS.slice(i, i + 12);
      const waveLists = await mapPool(wave, 8, async (spec) => ({
        spec,
        vids: await searchYoutubePages(session, `${spec.name} videoke karaoke`, 3),
      }));
      const rawCandidates: CandidateSong[] = [];
      for (const { spec, vids } of waveLists) {
        for (const rv of vids) {
          if (dedup.seenIds.has(rv.videoId)) continue;
          if (!isAcceptableKaraokeVideo(rv)) continue;
          const parsed = parseForTargetArtist(rv.rawTitle, rv.channel, spec);
          if (!parsed) continue;
          if (dedup.hasOrRegister(rv.videoId, parsed.title, parsed.artist)) continue;
          rawCandidates.push({
            youtubeId: rv.videoId,
            title: parsed.title,
            artist: parsed.artist,
            category: spec.category,
            durationSec: rv.durationSec || 210,
            channel: rv.channel,
            bucket: 'opm2000s',
          });
        }
      }
      const passed = await verifyCandidatesBatch(
        rawCandidates,
        TARGET_OPM_2000S - verifiedOpm.length
      );
      verifiedOpm.push(...passed);
    }
  }

  console.log(`\n[Step 2] Harvesting +${TARGET_INTL_2000S} non-duplicate 2000s International songs...`);
  const verifiedIntl: CandidateSong[] = [];

  if (TARGET_INTL_2000S > 0) {
    // 2A: Deep /youtubei/v1/browse pagination across clean International studio channels (zero /search throttling!)
    const CH_BATCH = 6;
    for (
      let i = 0;
      i < INTL_CLEAN_BROWSE_CHANNELS.length && verifiedIntl.length < TARGET_INTL_2000S;
      i += CH_BATCH
    ) {
      const slice = INTL_CLEAN_BROWSE_CHANNELS.slice(i, i + CH_BATCH);
      let pendingRaw = 0;
      const rem = () => Math.max(0, TARGET_INTL_2000S - verifiedIntl.length);

      const results = await Promise.all(
        slice.map(async (ch) => {
          const out = await browseChannelFor2000sIntl(
            ch,
            dedup,
            () => rem() > 0 && pendingRaw < Math.ceil(rem() * 1.35) + 90
          );
          pendingRaw += out.candidates.length;
          console.log(
            `   • ${ch.label.padEnd(24)} (${String(out.pagesScanned).padStart(3)}p) -> raw +${String(out.candidates.length).padStart(4)} 2000s Intl`
          );
          return out.candidates;
        })
      );

      const rawBatch = results.flat();
      const passed = await verifyCandidatesBatch(rawBatch, TARGET_INTL_2000S - verifiedIntl.length);
      verifiedIntl.push(...passed);
      console.log(
        `   ==> [Intl Browse Batch ${Math.floor(i / CH_BATCH) + 1}] VERIFIED Intl 2000s: ${verifiedIntl.length}/${TARGET_INTL_2000S}`
      );
    }

    // 2B: Fallback per-artist search if browse ever leaves a remainder
    if (verifiedIntl.length < TARGET_INTL_2000S) {
      const extra = await harvest2000sBucketByArtists(
        session,
        INTL_2000S_SPECS,
        'intl2000s',
        TARGET_INTL_2000S - verifiedIntl.length,
        dedup,
        14
      );
      verifiedIntl.push(...extra);
    }
  }

  // Top up either side if one exceeded or allow exact 1,000 total if one bucket was slightly under
  const allToInsert = [
    ...verifiedOpm.slice(0, TARGET_OPM_2000S),
    ...verifiedIntl.slice(0, TARGET_INTL_2000S),
  ];

  console.log(
    `\n[Step 3] Inserting ${allToInsert.length.toLocaleString()} verified non-duplicate 2000s songs into SQLite...`
  );

  const categoryNextCode: Record<SongCategory, number> = { ...CATEGORY_CODE_STARTS };
  for (const cat of Object.keys(CATEGORY_CODE_STARTS) as SongCategory[]) {
    const base = CATEGORY_CODE_STARTS[cat];
    const row = db
      .prepare(
        `SELECT MAX(CAST(code AS INTEGER)) AS maxCode
         FROM songs WHERE CAST(code AS INTEGER) >= ? AND CAST(code AS INTEGER) <= ?`
      )
      .get(base, base + 9998) as { maxCode: number | null } | undefined;
    if (row?.maxCode) categoryNextCode[cat] = Number(row.maxCode) + 1;
  }

  const maxOverflowRow = db
    .prepare(
      `SELECT MAX(CAST(code AS INTEGER)) AS maxCode FROM songs WHERE CAST(code AS INTEGER) >= 60001 AND CAST(code AS INTEGER) <= 89999`
    )
    .get() as { maxCode: number | null } | undefined;
  let overflowCursor = maxOverflowRow?.maxCode ? Number(maxOverflowRow.maxCode) + 1 : 60001;

  const usedCodes = new Set<string>(
    (db.prepare(`SELECT code FROM songs`).all() as Array<{ code: string }>).map((r) => r.code)
  );

  const allocCode = (cat: SongCategory): string => {
    const base = CATEGORY_CODE_STARTS[cat];
    const ceiling = base + 9998;
    let n = categoryNextCode[cat];
    while (n <= ceiling && usedCodes.has(formatSongCode(n))) n++;
    if (n <= ceiling) {
      categoryNextCode[cat] = n + 1;
      const code = formatSongCode(n);
      usedCodes.add(code);
      return code;
    }
    while (usedCodes.has(formatSongCode(overflowCursor))) overflowCursor++;
    const code = formatSongCode(overflowCursor++);
    usedCodes.add(code);
    return code;
  };

  const insertStmt = db.prepare(
    `INSERT OR IGNORE INTO songs (code, title, artist, category, source_type, youtube_id, local_path, duration_sec, search_text)
     VALUES (?, ?, ?, ?, 'youtube', ?, NULL, ?, ?)`
  );

  db.exec('BEGIN TRANSACTION');
  let insertedOpm = 0;
  let insertedIntl = 0;
  try {
    for (const s of allToInsert) {
      const code = allocCode(s.category);
      const searchText = `${code} ${s.title} ${s.artist}`
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
      const res = insertStmt.run(
        code,
        s.title,
        s.artist,
        s.category,
        s.youtubeId,
        s.durationSec,
        searchText
      );
      if (Number(res.changes) > 0) {
        if (s.bucket === 'opm2000s') insertedOpm++;
        else insertedIntl++;
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  invalidateCatalogCache();
  const afterCount = getTotalSongCount();
  const breakdown = db
    .prepare(`SELECT category, COUNT(*) AS cnt FROM songs GROUP BY category ORDER BY cnt DESC`)
    .all() as Array<{ category: string; cnt: number }>;

  console.log(`\n=======================================================`);
  console.log(`+1,000 2000s HARVEST COMPLETE in ${((Date.now() - t0) / 1000).toFixed(1)}s!`);
  console.log(`  + 2000s Filipino OPM Added   : +${insertedOpm.toLocaleString()} songs`);
  console.log(`  + 2000s International Added  : +${insertedIntl.toLocaleString()} songs`);
  console.log(`  = Total Non-Duplicate Added  : +${(insertedOpm + insertedIntl).toLocaleString()} songs`);
  console.log(`  = New Total Songbook         : ${afterCount.toLocaleString()} songs`);
  for (const b of breakdown) {
    console.log(`    • ${b.category.padEnd(18)}: ${b.cnt.toLocaleString()}`);
  }
  console.log(`=======================================================\n`);
}

main().catch((err) => {
  console.error('1k 2000s harvest failed:', err);
  process.exit(1);
});
