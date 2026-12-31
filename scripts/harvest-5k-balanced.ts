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
  classifySongCategory,
  cleanKaraokeMeta,
  getYouTubeOEmbed,
  INTRO_OUTRO_HEAVY_OR_BLOCKED_CHANNELS,
  isCleanKaraokeTitle,
  TIER1_CLEAN_NO_INTRO_OUTRO_CHANNELS,
} from '../server/youtube.js';

const TARGET_OPM = Number(process.env.TARGET_OPM ?? 2500);
const TARGET_INTL = Number(process.env.TARGET_INTL ?? 2500);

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

const NON_LATIN_SCRIPT = /[\u3040-\u30ff\u4e00-\u9faf\u0400-\u04ff\u0600-\u06ff\u0e00-\u0e7f\uac00-\ud7af]/;

const STRICT_REJECT_TITLE =
  /\b(melody\s*version|\(melody\)|with\s*guide\s*vocal|guide\s*vocal|vocal\s*guide|with\s*lead\s*vocal|with\s*vocals|official\s*music\s*video|official\s*video|official\s*audio|official\s*lyric|lyric\s*video|cozy\s*cove|wish\s*107|myx\s*live|tower\s*sessions|rappler|drum\s*cover|guitar\s*cover|bass\s*cover|vocal\s*cover|piano\s*tutorial|guitar\s*tutorial|ukulele\s*tutorial|chords|reaction|teaser|trailer|episode\s*\d+|custom\s*remaster|opv\d+|full\s*album|playlist|megamix|non-?stop|medley|mashup|1\s*hour|2\s*hours|top\s*\d+|best\s*of|compilation|shorts|#shorts|live\s*at|live\s*concert|live\s*performance)\b/i;

const ALTERED_KEY_MARKER =
  /\b(lower\s*key|higher\s*key|male\s*key|female\s*key|lower\s*male|higher\s*female|\+[1-9]\s*key|-[1-9]\s*key|semitones?\s*(?:up|down)|[+-]\d\s*semitones?|without\s*backing\s*vocals|no\s*bvs)\b/i;

const KARAOKE_MARKER =
  /\b(karaoke|videoke|minus\s*one|instrumental|backing\s*track|sing\s*along|no\s*guide\s*melody)\b/i;

const GENERIC_ARTIST_NAMES = new Set([
  '',
  'karaoke',
  'karaoke classic',
  'classic',
  'unknown',
  'unknown artist',
  'various',
  'various artists',
  'videoke',
  'instrumental',
  'minus one',
  'opm',
  'opm karaoke',
  'pinoy karaoke',
  'tagalog karaoke',
  'english karaoke',
  'coversph',
  'zoom karaoke',
  'stingray karaoke',
  'party tyme karaoke',
  'cc karaoke',
]);

// Comprehensive all-era Filipino OPM artist & band recognition (1970s–2026)
const ALL_ERA_OPM_ARTISTS =
  /\b(rey valera|marco sison|rico j\.? puno|basil valdez|nonoy zuniga|nonoy zuñiga|hajji alejandro|sharon cuneta|regine velasquez|ogie alcasid|martin nievera|gary valenciano|zsa zsa padilla|kuh ledesma|lani misalucha|jaya|janno gibbs|jessa zaragoza|april boy|renz verano|roel cortez|victor wood|eddie peregrina|imelda papin|eva eugenio|claire dela fuente|didith reyes|dulce|pilita corrales|celeste legaspi|apo hiking|vst & co|vst and co|hotdog|boyfriends|cinderella|hagibis|freddie aguilar|asin|florante|noel cabangon|joey ayala|bayang barrios|yoyoy villame|max surban|fred panopio|blakdyak|willie revillame|andrew e|francis m|francis magalona|michael v|bitoy|ariel rivera|dingdong avanzado|raymond lauchengco|gino padilla|randy santiago|lloyd umali|chad borja|wency cornejo|afterimage|introvoys|neocolours|true faith|side a|south border|freestyle|passage|luke mejares|duncan ramos|jay r|jay-r|kris lawrence|billy crawford|jimmy bondoc|nyoy volante|paolo santos|ice seguerra|aiza seguerra|sitti|mymp|m\.y\.m\.p|juris|nina|kyla|sarah geronimo|yeng constantino|toni gonzaga|rachelle ann go|erik santos|christian bautista|mark bautista|jed madela|charice|jake zyrus|morissette|angeline quinto|kz tandingan|klarisse|jona|jonalyn viray|bugoy drilon|daryl ong|michael pangilinan|ronnie liang|piolo pascual|sam milby|daniel padilla|julie anne san jose|darren espanto|inigo pascual|janella salvador|maris racal|nadine lustre|james reid|donna cruz|vina morales|roselle nava|jolina magdangal|carol banawa|tootsie guevara|lea salonga|jam morales|sampaguita|juan dela cruz|pepe smith|eraserheads|ely buendia|rivermaya|rico blanco|bamboo|parokya ni edgar|chito miranda|kamikazee|siakol|yano|dong abay|teeth|grin department|the youth|wolfgang|razorback|slapshock|queso|greyhoundz|urbandub|franco|typecast|chicosci|sandwich|pedicab|pupil|kjwan|mayonnaise|rocksteddy|itchyworms|sugarfree|ebe dancel|sponge cola|spongecola|hale|cueshe|cueshé|callalily|kean cipriano|silent sanctuary|6cyclemind|moonstar88|imago|mojofly|session road|kitchie nadal|barbie almalbis|acel bisa|up dharma down|udd|armii millare|orange and lemons|orange & lemons|join the club|soapdish|shamrock|brownman revival|tropical depression|color it red|put3ska|alamid|orient pearl|rockstar|arkasia|jeremiah|father and sons|father & sons|white lies|aegis|salbakuta|gagong rapper|repablikan|curse one|smugglaz|abra|loonie|ron henley|gloc-9|gloc 9|shanti dope|al james|flow g|skusta clee|ex battalion|hev abi|hellmerry|nik makino|matthaios|allison shore|kiyo|because|just hush|cean jr|denise julia|december avenue|ben&ben|ben & ben|ben and ben|moira dela torre|moira|zack tabudlo|arthur nery|adie|juan karlos|jk labajo|iv of spades|unique salonga|zild|blaster|cup of joe|lola amour|dilaw|sunkissed lola|maki|bini|sb19|pablo|stell|felip|ken|josh cullen|alamat|bgyo|g22|vxon|kaia|tj monterde|dionela|earl agustin|amiel sol|rob deniel|rhodessa|toneejay|sugarcane|nobita|the juans|i belong to the zoo|this band|magnus haven|agsunta|munimuni|the ridleys|over october|any name's okay|autotelic|sud|jensen and the flips|clara benin|reese lansangan|leanne & naara|johnoy danao|bullet dumas|shirebound|janine tenoso|janine teñoso|janine berdin|mrld|dwta|kenaniah|jikamarie|gracenote|banda ni kleggy|tanya markova|missing filemon|junior kilat|oh! caraga|kurt fick|vispop|bisrock)\b/i;

const ALL_ERA_OPM_ROCK_BANDS =
  /\b(eraserheads|ely buendia|rivermaya|rico blanco|bamboo|parokya ni edgar|kamikazee|siakol|yano|teeth|grin department|the youth|wolfgang|razorback|slapshock|queso|greyhoundz|urbandub|franco|typecast|chicosci|sandwich|pedicab|pupil|kjwan|mayonnaise|rocksteddy|itchyworms|sugarfree|sponge cola|spongecola|hale|cueshe|cueshé|callalily|silent sanctuary|6cyclemind|moonstar88|imago|mojofly|session road|kitchie nadal|barbie almalbis|up dharma down|udd|orange and lemons|orange & lemons|join the club|soapdish|shamrock|brownman revival|tropical depression|color it red|put3ska|alamid|orient pearl|aegis|juan dela cruz|sampaguita|afterimage|wency cornejo|introvoys|december avenue|iv of spades|unique salonga|zild|juan karlos|jk labajo|cup of joe|lola amour|dilaw|sunkissed lola|this band|i belong to the zoo|the juans|nobita|magnus haven|agsunta|gracenote|banda ni kleggy|tanya markova|autotelic|munimuni|over october|the ridleys|missing filemon|junior kilat)\b/i;

const FILIPINO_VOCAB =
  /\b(ikaw|ako|mo|ko|ka|ang|ng|sa|na|pa|ba|lang|naman|pero|kahit|kung|bakit|paano|sana|mahal|puso|pusong|pag-ibig|pagibig|tadhana|mundo|buwan|araw|gabi|ulan|bituin|langit|luha|ngiti|yakap|halik|kamay|mata|tingin|palagi|binibini|paraluman|pasilyo|pantropiko|salamin|ere|multo|misteryoso|pahina|dilaw|sining|tibok|pagsamo|paubaya|tagpuan|kathang|ngalan|huling|sayaw|kundiman|gitara|narda|jeepney|harana|torpe|chinita|tala|hawak|kilometro|ikot|bawat|daan|hanggang|walang|hanggan|hindi|huwag|wag|tayo|tayong|dalawa|isang|muli|balik|uwi|uwian|tahanan|pahinga|kapit|bitaw|bitiw|malaya|ligaya|saya|lungkot|sakit|sugat|patawad|paalam|pangako|panaginip|pangarap|alaala|kahapon|ngayon|bukas|habang|buhay|bagyo|alon|dagat|hangin|apoy|kulay|dilim|liwanag|boses|awit|kanta|himig|tropa|barkada|kaibigan|inuman|alak|tambay|kantahan|dalaga|binata|babae|lalaki|nanay|tatay|anak|kapatid|pamilya|bayan|pilipinas|pinoy|manila|maynila|cebu|davao|baguio|tagalog|bisaya|gugma|gimingaw|kanimo|nako|nimo|kasingkasing|puhon|padayon|inday|dodong|kapalaran|sinaktan|iniibig|minamahal|kailangan|nandito|tuloy|pasko|buhok|umaga)\b/i;

// Known non-Filipino Western artists so OPM-focused channels never mislabel English covers as OPM
const KNOWN_WESTERN_ARTISTS =
  /\b(air supply|bread|carpenters|america|engelbert|tom jones|frank sinatra|elvis|beatles|queen|abba|bee gees|eagles|journey|bon jovi|scorpions|guns n|aerosmith|bryan adams|richard marx|mltr|michael learns|whitney houston|celine dion|mariah carey|madonna|michael jackson|phil collins|lionel richie|elton john|billy joel|kenny rogers|dolly parton|john denver|barry manilow|neil diamond|rod stewart|stevie wonder|chicago|toto|foreigner|fleetwood mac|roxette|the corrs|cranberries|oasis|nirvana|metallica|ac\/dc|led zeppelin|pink floyd|deep purple|black sabbath|taylor swift|bruno mars|ed sheeran|adele|lady gaga|justin bieber|ariana grande|katy perry|rihanna|beyonce|beyoncé|sam smith|john legend|shawn mendes|billie eilish|olivia rodrigo|dua lipa|the weeknd|coldplay|maroon 5|one direction|harry styles|charlie puth|lewis capaldi|calum scott|sia|pink|p!nk|kelly clarkson|alicia keys|jason mraz|ne-yo|usher|chris brown|sza|sabrina carpenter|chappell roan|miley cyrus|selena gomez|demi lovato|avril lavigne|paramore|linkin park|evanescence|green day|blink-182|my chemical romance|fall out boy|panic! at the disco|backstreet boys|westlife|boyzone|nsync|britney spears|christina aguilera|enrique iglesias|ricky martin|shakira|jennifer lopez|pitbull|eminPitbull|eminem|drake|kanye|post malone|kendrick lamar|travis scott|cardi b|nicki minaj|doja cat|hozier|lana del rey|lorde|imagine dragons|onerepublic|twenty one pilots|the killers|arctic monkeys|muse|radiohead|u2|rem|r\.e\.m\.|the police|sting|george michael|wham|cyndi lauper|modern talking|rick astley|a-ha|tears for fears|depeche mode|duran duran|spandau ballet|culture club|bonnie tyler|heart|starship|boston|kansas|styx|reo speedwagon|survivor|earth wind|kool & the gang|commodores|diana ross|marvin gaye|aretha franklin|ray charles|nat king cole|paul anka|matt monro|perry como|dean martin|andy williams|tony bennett|barbra streisand|cher|tina turner|shania twain|faith hill|tim mcgraw|garth brooks|alan jackson|george strait|kenny chesney|luke combs|morgan wallen|chris stapleton|kacey musgraves|carrie underwood|keith urban|rascal flatts|lady a|lady antebellum)\b/i;

interface ChannelSource {
  handle: string;
  label: string;
  maxPages: number;
  opmDedicated?: boolean;
  intlDedicated?: boolean;
  defaultCategory: SongCategory;
}

const OPM_CHANNELS: ChannelSource[] = [
  { handle: '@CoversPH', label: 'CoversPH', maxPages: 420, opmDedicated: true, defaultCategory: 'OPM Classics' },
  { handle: '@MyAllTimeKaraoke', label: 'My All Time Karaoke', maxPages: 420, opmDedicated: true, defaultCategory: 'OPM Classics' },
  { handle: '@PinoyVideokeTambayan', label: 'Pinoy Videoke Tambayan', maxPages: 380, opmDedicated: true, defaultCategory: 'OPM Classics' },
  { handle: '@karaokeytv0618', label: 'KaraokeyTV', maxPages: 420, defaultCategory: 'OPM Classics' },
  { handle: '@briansvideokechannelofficial', label: "Brian's Videoke Channel", maxPages: 400, defaultCategory: 'OPM Classics' },
  { handle: '@mibalmzkaraoke', label: 'Mi Balmz Karaoke Tracks', maxPages: 400, defaultCategory: 'OPM Classics' },
  { handle: '@GianttvGamingPH', label: 'GianttvGamingPH Karaoke', maxPages: 420, defaultCategory: 'OPM Classics' },
  { handle: '@KaraTrend', label: 'KaraTrend', maxPages: 320, opmDedicated: true, defaultCategory: 'OPM Classics' },
  { handle: '@KaraoKeysPH', label: 'KaraoKeysPH', maxPages: 320, defaultCategory: 'OPM Classics' },
  { handle: '@KBArrangementsPh', label: 'KB Arrangements Ph', maxPages: 300, opmDedicated: true, defaultCategory: 'OPM Classics' },
  { handle: '@GoldenKeysKaraoke', label: 'GoldenKeys Karaoke', maxPages: 350, defaultCategory: 'OPM Classics' },
  { handle: '@AcousticHeaven.', label: 'AcousticHeaven', maxPages: 350, defaultCategory: 'OPM Classics' },
  { handle: '@KantahanKaraoke', label: 'Kantahan Karaoke', maxPages: 320, opmDedicated: true, defaultCategory: 'OPM Classics' },
  { handle: '@KaraokerepublicPH', label: 'Karaoke Republic PH', maxPages: 300, opmDedicated: true, defaultCategory: 'OPM Classics' },
  { handle: '@KaraokePilipinas', label: 'Karaoke Pilipinas', maxPages: 320, opmDedicated: true, defaultCategory: 'OPM Classics' },
  { handle: '@MinusOnePH', label: 'MinusOnePH', maxPages: 300, opmDedicated: true, defaultCategory: 'OPM Classics' },
  { handle: '@PinoyKaraokeOnline', label: 'Pinoy Karaoke Online', maxPages: 300, opmDedicated: true, defaultCategory: 'OPM Classics' },
  { handle: '@KaraokePH_Classics', label: 'Karaoke PH', maxPages: 300, opmDedicated: true, defaultCategory: 'OPM Classics' },
  { handle: '@singtunadokaraoke', label: 'SingTunado Karaoke', maxPages: 280, opmDedicated: true, defaultCategory: 'OPM Classics' },
  { handle: '@synctunado7856', label: 'SYNCTUNADO', maxPages: 280, opmDedicated: true, defaultCategory: 'OPM Classics' },
  { handle: '@playorsing', label: 'Play or Sing', maxPages: 320, defaultCategory: 'OPM Classics' },
  { handle: '@kantanapro', label: 'Kantana', maxPages: 300, defaultCategory: 'OPM Classics' },
  { handle: '@globalkaraokeytv', label: 'Global KaraokeyTV', maxPages: 320, defaultCategory: 'OPM Classics' },
  { handle: '@3sonkaraoke', label: '3Son Karaoke', maxPages: 300, defaultCategory: 'OPM Classics' },
  { handle: '@karaoketbee0520', label: 'Karaoke Tbee', maxPages: 280, defaultCategory: 'OPM Classics' },
  { handle: '@eleakaraoke', label: 'Elea Karaoke', maxPages: 280, defaultCategory: 'OPM Classics' },
  { handle: '@agawmusickaraoke', label: 'Agaw Music Karaoke', maxPages: 280, defaultCategory: 'OPM Classics' },
  { handle: '@PrimeKaraokePH', label: 'Prime Karaoke PH', maxPages: 260, opmDedicated: true, defaultCategory: 'OPM Classics' },
  { handle: '@KantahanPH', label: 'Kantahan PH', maxPages: 260, opmDedicated: true, defaultCategory: 'OPM Classics' },
  { handle: '@OPMKaraokeHits', label: 'OPM Karaoke Hits', maxPages: 260, opmDedicated: true, defaultCategory: 'OPM Classics' },
  { handle: '@PinoySingAlong', label: 'Pinoy Sing Along', maxPages: 260, opmDedicated: true, defaultCategory: 'OPM Classics' },
  { handle: '@DevillnetProductionKaraoke', label: 'D-Pro Karaoke', maxPages: 260, defaultCategory: 'OPM Classics' },
];

const INTL_CHANNELS: ChannelSource[] = [
  { handle: '@ZoomKaraokeOfficial', label: 'Zoom Karaoke', maxPages: 550, intlDedicated: true, defaultCategory: '80s & 90s' },
  { handle: '@StingrayKaraoke', label: 'Stingray Karaoke', maxPages: 550, intlDedicated: true, defaultCategory: 'Pop & Duets' },
  { handle: '@partytymekaraokechannel6967', label: 'Party Tyme Karaoke', maxPages: 550, intlDedicated: true, defaultCategory: 'English Classics' },
  { handle: '@MrEntertainerKaraokeChannel', label: 'MrEntertainerKaraoke', maxPages: 450, intlDedicated: true, defaultCategory: '80s & 90s' },
  { handle: '@TheKaraokeChannelOfficial', label: 'The Karaoke Channel', maxPages: 450, intlDedicated: true, defaultCategory: 'English Classics' },
  { handle: '@KaraokeOnVEVO', label: 'Karaoke On VEVO', maxPages: 400, intlDedicated: true, defaultCategory: 'Pop & Duets' },
  { handle: '@CCKaraoke', label: 'CC Karaoke', maxPages: 320, intlDedicated: true, defaultCategory: 'English Classics' },
  { handle: '@CCKaraokeX', label: 'CC Karaoke X', maxPages: 260, intlDedicated: true, defaultCategory: 'Pop & Duets' },
  { handle: '@KaraokeHits', label: 'Karaoke Hits', maxPages: 350, intlDedicated: true, defaultCategory: 'Pop & Duets' },
  { handle: '@KingOfKaraoke', label: 'King Of Karaoke', maxPages: 350, intlDedicated: true, defaultCategory: 'English Classics' },
  { handle: '@KaraokeWorld', label: 'Karaoke World', maxPages: 320, intlDedicated: true, defaultCategory: 'English Classics' },
  { handle: '@ShironKaraoke', label: 'Shiron Karaoke', maxPages: 280, intlDedicated: true, defaultCategory: 'Pop & Duets' },
];

// Fallback search queries if channel browse needs top-up to hit exact 2,500 OPM + 2,500 International
const OPM_FALLBACK_QUERIES = [
  '70s opm classics karaoke',
  '80s opm classics karaoke',
  '90s opm love songs karaoke',
  '90s pinoy rock karaoke',
  'manila sound karaoke',
  'tagalog jukebox hits karaoke',
  'rey valera karaoke',
  'marco sison karaoke',
  'rico j puno karaoke',
  'basil valdez karaoke',
  'nonoy zuniga karaoke',
  'hajji alejandro karaoke',
  'sharon cuneta karaoke',
  'regine velasquez karaoke',
  'ogie alcasid karaoke',
  'martin nievera karaoke',
  'gary valenciano karaoke',
  'zsa zsa padilla karaoke',
  'lani misalucha karaoke',
  'jaya opm karaoke',
  'janno gibbs karaoke',
  'jessa zaragoza karaoke',
  'april boy regino karaoke',
  'renz verano karaoke',
  'roel cortez karaoke',
  'victor wood karaoke',
  'eddie peregrina karaoke',
  'imelda papin karaoke',
  'eva eugenio karaoke',
  'claire dela fuente karaoke',
  'apo hiking society karaoke',
  'vst and company karaoke',
  'hotdog band opm karaoke',
  'freddie aguilar karaoke',
  'asin opm karaoke',
  'ariel rivera karaoke',
  'dingdong avanzado karaoke',
  'raymond lauchengco karaoke',
  'randy santiago karaoke',
  'wency cornejo karaoke',
  'introvoys karaoke',
  'neocolours karaoke',
  'side a karaoke',
  'south border karaoke',
  'freestyle opm karaoke',
  'true faith opm karaoke',
  'donna cruz karaoke',
  'vina morales karaoke',
  'roselle nava karaoke',
  'jolina magdangal karaoke',
  'carol banawa karaoke',
  'eraserheads karaoke',
  'rivermaya karaoke',
  'parokya ni edgar karaoke',
  'aegis karaoke',
  'yano opm karaoke',
  'teeth opm karaoke',
  'grin department karaoke',
  'wolfgang opm karaoke',
  'tropical depression opm karaoke',
  'alamid karaoke',
  'rockstar opm karaoke',
  'jeremiah opm karaoke',
  'white lies opm karaoke',
  'andrew e karaoke',
  'francis magalona karaoke',
  'michael v opm karaoke',
  'gloc 9 karaoke',
  'bini karaoke',
  'sb19 karaoke',
  'cup of joe karaoke',
  'tj monterde karaoke',
  'maki opm karaoke',
  'dionela karaoke',
  'earl agustin karaoke',
  'amiel sol karaoke',
  'rob deniel karaoke',
  'arthur nery karaoke',
  'zack tabudlo karaoke',
  'adie opm karaoke',
  'ben&ben karaoke',
  'december avenue karaoke',
  'moira dela torre karaoke',
  'lola amour karaoke',
  'sunkissed lola karaoke',
  'dilaw opm karaoke',
  'hev abi karaoke',
  'flow g karaoke',
  'vispop bisaya karaoke',
  'cebuano love songs karaoke',
  'ilocano songs karaoke',
  'opm 2024 2025 karaoke',
  'opm teleserye theme songs karaoke',
  'himig handog karaoke',
];

const INTL_FALLBACK_QUERIES = [
  '80s power ballads karaoke zoom',
  '90s love songs karaoke zoom',
  '70s soft rock karaoke zoom',
  '60s oldies karaoke zoom',
  '2010s pop hits karaoke stingray',
  '2020s pop hits karaoke',
  'classic rock karaoke zoom',
  'motown soul classics karaoke',
  'disco classics 70s 80s karaoke',
  '90s r&b hits karaoke',
  'boyband 90s karaoke',
  'country classics karaoke party tyme',
  'modern country hits karaoke',
  'broadway musical karaoke',
  'disney songs karaoke',
  'duet love songs karaoke',
  'air supply karaoke',
  'michael learns to rock karaoke',
  'carpenters karaoke',
  'abba karaoke',
  'queen karaoke',
  'bee gees karaoke',
  'whitney houston karaoke',
  'celine dion karaoke',
  'mariah carey karaoke',
  'phil collins karaoke',
  'lionel richie karaoke',
  'elton john karaoke',
  'billy joel karaoke',
  'bon jovi karaoke',
  'journey karaoke',
  'scorpions karaoke',
  'bryan adams karaoke',
  'richard marx karaoke',
  'westlife karaoke',
  'backstreet boys karaoke',
  'the corrs karaoke',
  'roxette karaoke',
  'bruno mars karaoke',
  'ed sheeran karaoke',
  'adele karaoke',
  'the weeknd karaoke',
  'ariana grande karaoke',
  'dua lipa karaoke',
  'olivia rodrigo karaoke',
  'billie eilish karaoke',
  'sabrina carpenter karaoke',
  'chappell roan karaoke',
  'sza karaoke',
  'hozier karaoke',
  'harry styles karaoke',
  'one direction karaoke',
  'sam smith karaoke',
  'john legend karaoke',
  'alicia keys karaoke',
  'usher karaoke',
  'ne-yo karaoke',
  'fleetwood mac karaoke',
  'eagles karaoke',
  'chicago band karaoke',
  'toto karaoke',
  'foreigner karaoke',
  'earth wind and fire karaoke',
  'stevie wonder karaoke',
  'frank sinatra karaoke',
  'engelbert humperdinck karaoke',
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
  bucket: 'opm' | 'intl';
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

function canonArtist(artist: string): string {
  const primary =
    artist.split(/\b(?:ft\.?|feat\.?|featuring|with|duet\s+with|vs\.?|x)\b|[&,/]/i)[0] ?? artist;
  const base = normAlnum(primary).replace(/^the\s+/, '').trim();
  return base.length >= 2 ? base : normAlnum(artist).replace(/^the\s+/, '').trim();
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

function cleanField(raw: string): string {
  return toSmartTitleCase(
    raw
      .replace(
        /\b(?:karaoke\s*version|karaoke|videoke|platinum|reyna\s*3c?|megapro|hd|hq|4k|uhd|official|instrumental|minus\s*one|with\s*lyrics|lyrics?|original\s*key|pinoy\s*karaoke\s*online)\b/gi,
        ' '
      )
      .replace(/[\(\[\{]\s*[\)\]\}]/g, ' ')
      .replace(/^[\s\-–—|•·:/"“”‘’']+/, '')
      .replace(/[\s\-–—|•·:/"“”‘’']+$/, '')
      .replace(/\s+/g, ' ')
      .trim()
  );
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

function isAcceptableVideo(v: RawVideo, fromDedicatedChannel: boolean): boolean {
  if (!/^[a-zA-Z0-9_-]{11}$/.test(v.videoId)) return false;
  if (v.durationSec > 0 && (v.durationSec < 75 || v.durationSec > 440)) return false;
  if (!fromDedicatedChannel && v.durationSec === 0) return false;
  if (NON_LATIN_SCRIPT.test(v.rawTitle)) return false;
  if (!isCleanKaraokeTitle(v.rawTitle)) return false;
  if (STRICT_REJECT_TITLE.test(v.rawTitle)) return false;
  if (ALTERED_KEY_MARKER.test(v.rawTitle)) return false;
  if (INTRO_OUTRO_HEAVY_OR_BLOCKED_CHANNELS.test(v.channel)) return false;
  if (/karafun/i.test(v.channel)) return false;
  if (!fromDedicatedChannel && !KARAOKE_MARKER.test(v.rawTitle) && !KARAOKE_MARKER.test(v.channel)) {
    return false;
  }
  return true;
}

function parseCandidate(
  rv: RawVideo,
  channelLabel: string,
  source: { opmDedicated?: boolean; intlDedicated?: boolean; defaultCategory: SongCategory }
): Omit<CandidateSong, 'bucket'> & { bucket: 'opm' | 'intl' } | null {
  const preCleaned = stripVideokeNoise(rv.rawTitle);
  const meta = cleanKaraokeMeta(preCleaned, channelLabel);
  let title = cleanField(meta.title);
  let artist = cleanField(meta.artist);

  if (title.length < 2 || title.length > 85) return null;
  if (artist.length < 2 || artist.length > 75) return null;
  if (!/[a-zA-Z]{2,}/.test(title) || !/[a-zA-Z]{2,}/.test(artist)) return null;
  if (GENERIC_ARTIST_NAMES.has(normAlnum(artist))) return null;
  if (GENERIC_ARTIST_NAMES.has(normAlnum(title))) return null;
  if (normAlnum(title) === normAlnum(artist)) return null;

  // Fix accidental title/artist inversion if title is an exact known OPM/Western artist and artist isn't
  const titleLooksArtistOnly =
    (ALL_ERA_OPM_ARTISTS.test(title) && normAlnum(title).split(' ').length <= 3 && !ALL_ERA_OPM_ARTISTS.test(artist)) ||
    (KNOWN_WESTERN_ARTISTS.test(title) && normAlnum(title).split(' ').length <= 3 && !KNOWN_WESTERN_ARTISTS.test(artist));
  if (titleLooksArtistOnly && !FILIPINO_VOCAB.test(title)) {
    const tmp = title;
    title = artist;
    artist = tmp;
  }

  const combined = `${title} ${artist}`;
  const isWestern = KNOWN_WESTERN_ARTISTS.test(artist);
  const isOpmArtist = ALL_ERA_OPM_ARTISTS.test(combined);
  const hasFilipinoWords = FILIPINO_VOCAB.test(combined);

  let bucket: 'opm' | 'intl';
  if (!isWestern && (isOpmArtist || hasFilipinoWords || source.opmDedicated)) {
    bucket = 'opm';
  } else if (isWestern || source.intlDedicated) {
    bucket = 'intl';
  } else {
    // Mixed channel without clear OPM marker -> classify via classifySongCategory
    const cat = classifySongCategory(title, artist, channelLabel, source.defaultCategory);
    bucket = cat === 'OPM Classics' || cat === 'OPM Rock' ? 'opm' : 'intl';
  }

  let category: SongCategory;
  if (bucket === 'opm') {
    category = ALL_ERA_OPM_ROCK_BANDS.test(combined) ? 'OPM Rock' : 'OPM Classics';
  } else {
    const guessed = classifySongCategory(title, artist, channelLabel, source.defaultCategory);
    category =
      guessed === 'OPM Classics' || guessed === 'OPM Rock' || guessed === 'Local'
        ? source.defaultCategory
        : guessed;
  }

  return {
    youtubeId: rv.videoId,
    title,
    artist,
    category,
    durationSec: rv.durationSec || 210,
    channel: channelLabel,
    bucket,
  };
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
  const oembeds = await mapPool(afterSb, 60, async (c) => getYouTubeOEmbed(c.youtubeId));
  const passed: CandidateSong[] = [];
  for (let i = 0; i < afterSb.length; i++) {
    if (oembeds[i]?.ok) {
      passed.push(afterSb[i]);
      if (passed.length >= maxNeeded) break;
    }
  }
  return passed;
}

async function harvestChannel(
  source: ChannelSource,
  dedup: Deduplicator,
  needOpm: () => boolean,
  needIntl: () => boolean
): Promise<{ opm: CandidateSong[]; intl: CandidateSong[]; pagesScanned: number }> {
  const opm: CandidateSong[] = [];
  const intl: CandidateSong[] = [];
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
    if (!pageRes.ok) return { opm, intl, pagesScanned: 0 };

    const html = await pageRes.text();
    const apiKey = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1] ?? '';
    const clientVersion =
      html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/)?.[1] ?? '2.20260101.00.00';
    const visitorData = html.match(/"visitorData":"([^"]+)"/)?.[1] ?? '';
    const jsonStr =
      extractBalancedJson(html, 'var ytInitialData =') ||
      extractBalancedJson(html, 'window["ytInitialData"] =');
    if (!jsonStr) return { opm, intl, pagesScanned: 0 };

    const ingest = (nodes: RawVideo[]) => {
      for (const rv of nodes) {
        if (!needOpm() && !needIntl()) break;
        rv.channel = source.label;
        if (dedup.seenIds.has(rv.videoId)) continue;
        if (!isAcceptableVideo(rv, true)) continue;

        const parsed = parseCandidate(rv, source.label, source);
        if (!parsed) continue;
        if (parsed.bucket === 'opm' && !needOpm()) continue;
        if (parsed.bucket === 'intl' && !needIntl()) continue;

        if (dedup.hasOrRegister(parsed.youtubeId, parsed.title, parsed.artist)) continue;

        if (parsed.bucket === 'opm') opm.push(parsed);
        else intl.push(parsed);
      }
    };

    const firstVids: RawVideo[] = [];
    const firstTokens: string[] = [];
    walkYoutubeJson(JSON.parse(jsonStr), firstVids, firstTokens);
    ingest(firstVids);

    let token: string | null = firstTokens[0] ?? null;
    pages = 1;

    while (token && apiKey && (needOpm() || needIntl()) && pages < source.maxPages) {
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

  return { opm, intl, pagesScanned: pages };
}

async function initInnerTubeSession(): Promise<{ apiKey: string; clientVersion: string }> {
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
  return { apiKey, clientVersion };
}

async function searchYoutubePages(
  session: { apiKey: string; clientVersion: string },
  query: string,
  maxPages = 3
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
      `\nTargets: +${TARGET_OPM.toLocaleString()} OPM (Filipino) + +${TARGET_INTL.toLocaleString()} International = +${(TARGET_OPM + TARGET_INTL).toLocaleString()} unique songs`
  );

  const verifiedOpm: CandidateSong[] = [];
  const verifiedIntl: CandidateSong[] = [];

  // -------------------------------------------------------------------------
  // STEP 1: Paginate Clean OPM & International Studio Karaoke Channels
  // -------------------------------------------------------------------------
  const allChannels = [...OPM_CHANNELS, ...INTL_CHANNELS];
  console.log(`\n[Step 1] Scanning ${allChannels.length} clean karaoke channels via /youtubei/v1/browse...`);

  const BATCH_SIZE = 6;
  for (let i = 0; i < allChannels.length; i += BATCH_SIZE) {
    if (verifiedOpm.length >= TARGET_OPM && verifiedIntl.length >= TARGET_INTL) break;

    const slice = allChannels.slice(i, i + BATCH_SIZE);
    let pendingOpm = 0;
    let pendingIntl = 0;
    const remOpm = () => Math.max(0, TARGET_OPM - verifiedOpm.length);
    const remIntl = () => Math.max(0, TARGET_INTL - verifiedIntl.length);

    const results = await Promise.all(
      slice.map(async (ch) => {
        const out = await harvestChannel(
          ch,
          dedup,
          () => remOpm() > 0 && pendingOpm < Math.ceil(remOpm() * 1.25) + 120,
          () => remIntl() > 0 && pendingIntl < Math.ceil(remIntl() * 1.25) + 120
        );
        pendingOpm += out.opm.length;
        pendingIntl += out.intl.length;
        console.log(
          `   • ${ch.label.padEnd(26)} (${String(out.pagesScanned).padStart(3)}p) -> raw +${String(out.opm.length).padStart(4)} OPM | +${String(out.intl.length).padStart(4)} Intl`
        );
        return out;
      })
    );

    const rawOpm = results.flatMap((r) => r.opm);
    const rawIntl = results.flatMap((r) => r.intl);

    const [vOpm, vIntl] = await Promise.all([
      verifyCandidatesBatch(rawOpm, TARGET_OPM - verifiedOpm.length),
      verifyCandidatesBatch(rawIntl, TARGET_INTL - verifiedIntl.length),
    ]);
    verifiedOpm.push(...vOpm);
    verifiedIntl.push(...vIntl);

    console.log(
      `   ==> [Batch ${Math.floor(i / BATCH_SIZE) + 1}/${Math.ceil(allChannels.length / BATCH_SIZE)}] ` +
        `VERIFIED OPM: ${verifiedOpm.length.toLocaleString()}/${TARGET_OPM.toLocaleString()} | ` +
        `VERIFIED Intl: ${verifiedIntl.length.toLocaleString()}/${TARGET_INTL.toLocaleString()}`
    );
  }

  // -------------------------------------------------------------------------
  // STEP 2: Fallback InnerTube Artist/Era Search Top-Up (if either bucket is short)
  // -------------------------------------------------------------------------
  if (verifiedOpm.length < TARGET_OPM || verifiedIntl.length < TARGET_INTL) {
    console.log(`\n[Step 2] Running targeted InnerTube artist/era top-up queries...`);
    const session = await initInnerTubeSession();

    if (verifiedOpm.length < TARGET_OPM && session.apiKey) {
      for (let i = 0; i < OPM_FALLBACK_QUERIES.length && verifiedOpm.length < TARGET_OPM; i += 8) {
        const qSlice = OPM_FALLBACK_QUERIES.slice(i, i + 8);
        const searchLists = await Promise.all(
          qSlice.map((q) => searchYoutubePages(session, q, 3))
        );
        const rawBatch: CandidateSong[] = [];
        for (const list of searchLists) {
          for (const rv of list) {
            if (dedup.seenIds.has(rv.videoId)) continue;
            if (!isAcceptableVideo(rv, false)) continue;
            const parsed = parseCandidate(rv, rv.channel, {
              opmDedicated: true,
              defaultCategory: 'OPM Classics',
            });
            if (!parsed || parsed.bucket !== 'opm') continue;
            if (dedup.hasOrRegister(parsed.youtubeId, parsed.title, parsed.artist)) continue;
            rawBatch.push(parsed);
          }
        }
        const vBatch = await verifyCandidatesBatch(rawBatch, TARGET_OPM - verifiedOpm.length);
        verifiedOpm.push(...vBatch);
        console.log(
          `   [OPM Top-Up] VERIFIED OPM: ${verifiedOpm.length.toLocaleString()}/${TARGET_OPM.toLocaleString()}`
        );
      }
    }

    if (verifiedIntl.length < TARGET_INTL && session.apiKey) {
      for (let i = 0; i < INTL_FALLBACK_QUERIES.length && verifiedIntl.length < TARGET_INTL; i += 8) {
        const qSlice = INTL_FALLBACK_QUERIES.slice(i, i + 8);
        const searchLists = await Promise.all(
          qSlice.map((q) => searchYoutubePages(session, q, 3))
        );
        const rawBatch: CandidateSong[] = [];
        for (const list of searchLists) {
          for (const rv of list) {
            if (dedup.seenIds.has(rv.videoId)) continue;
            if (!isAcceptableVideo(rv, false)) continue;
            const parsed = parseCandidate(rv, rv.channel, {
              intlDedicated: true,
              defaultCategory: 'English Classics',
            });
            if (!parsed || parsed.bucket !== 'intl') continue;
            if (dedup.hasOrRegister(parsed.youtubeId, parsed.title, parsed.artist)) continue;
            rawBatch.push(parsed);
          }
        }
        const vBatch = await verifyCandidatesBatch(rawBatch, TARGET_INTL - verifiedIntl.length);
        verifiedIntl.push(...vBatch);
        console.log(
          `   [Intl Top-Up] VERIFIED Intl: ${verifiedIntl.length.toLocaleString()}/${TARGET_INTL.toLocaleString()}`
        );
      }
    }
  }

  // -------------------------------------------------------------------------
  // STEP 3: Atomic SQLite Insertion (preserving existing 5-digit codes)
  // -------------------------------------------------------------------------
  const allToInsert = [
    ...verifiedOpm.slice(0, TARGET_OPM),
    ...verifiedIntl.slice(0, TARGET_INTL),
  ];

  console.log(
    `\n[Step 3] Inserting ${allToInsert.length.toLocaleString()} verified unique songs into SQLite...`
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
        if (s.bucket === 'opm') insertedOpm++;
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
  console.log(`+5,000 BALANCED HARVEST COMPLETE in ${((Date.now() - t0) / 1000).toFixed(1)}s!`);
  console.log(`  + OPM (Filipino) Added   : +${insertedOpm.toLocaleString()} songs`);
  console.log(`  + International Added    : +${insertedIntl.toLocaleString()} songs`);
  console.log(`  = Total Unique Added     : +${(insertedOpm + insertedIntl).toLocaleString()} songs`);
  console.log(`  = New Total Songbook     : ${afterCount.toLocaleString()} songs`);
  for (const b of breakdown) {
    console.log(`    • ${b.category.padEnd(18)}: ${b.cnt.toLocaleString()}`);
  }
  console.log(`=======================================================\n`);
}

main().catch((err) => {
  console.error('5k balanced harvest failed:', err);
  process.exit(1);
});
