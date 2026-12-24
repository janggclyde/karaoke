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

const TARGET_FILIPINO = Number(process.env.TARGET_FILIPINO ?? 5000);
const TARGET_INTL_2000S = Number(process.env.TARGET_INTL ?? 5000);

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

// ============================================================================
// BUCKET A: 550+ FILIPINO 2000s & MODERN ERA (2000–2026) ARTISTS & BANDS
// ============================================================================
interface ArtistSpec {
  name: string;
  aliases?: string[];
  category: SongCategory;
}

const FILIPINO_2000S_MODERN_ROCK_BANDS: Array<string | [string, string[]]> = [
  ['Sponge Cola', ['spongecola']],
  'Hale',
  ['Cueshe', ['cueshé']],
  'Callalily',
  'Kamikazee',
  'Silent Sanctuary',
  ['6cyclemind', ['6 cyclemind', 'six cyclemind']],
  'Sugarfree',
  ['Itchyworms', ['the itchyworms']],
  'Parokya ni Edgar',
  'Rivermaya',
  'Bamboo',
  'Rico Blanco',
  'Urbandub',
  'Chicosci',
  'Typecast',
  ['Mayonnaise', ['mayonaise']],
  'Rocksteddy',
  'Sandwich',
  ['Moonstar88', ['moonstar 88']],
  'Imago',
  'Mojofly',
  'Session Road',
  'Kitchie Nadal',
  'Barbie Almalbis',
  'Acel Bisa',
  ['Up Dharma Down', ['udd']],
  ['Orange and Lemons', ['orange & lemons']],
  'Join The Club',
  'Soapdish',
  'Shamrock',
  'Brownman Revival',
  'Siakol',
  'Slapshock',
  'Queso',
  'Greyhoundz',
  'Kjwan',
  'Pedicab',
  'Pupil',
  'Franco',
  'Tanya Markova',
  'Giniling Festival',
  'Hilera',
  'Taken By Cars',
  'Ciudad',
  'Ang Bandang Shirley',
  'Gracenote',
  'Banda ni Kleggy',
  'Maryzark',
  'Faspitch',
  'Stonefree',
  'Letter Day Story',
  'Kiss Jane',
  'Kenyo',
  'Kala',
  'Dicta License',
  'December Avenue',
  ['Ben&Ben', ['ben & ben', 'ben and ben']],
  'IV of Spades',
  'Unique Salonga',
  'Zild',
  'Blaster',
  'Cup of Joe',
  'Lola Amour',
  'Dilaw',
  'SunKissed Lola',
  ['juan karlos', ['jk labajo', 'juan karlos labajo']],
  'I Belong to the Zoo',
  'This Band',
  'The Juans',
  'Magnus Haven',
  'Nobita',
  'Agsunta',
  'Munimuni',
  'The Ridleys',
  'Over October',
  "Any Name's Okay",
  'Autotelic',
  'Sud',
  'Jensen and The Flips',
  'Reese Lansangan',
  'Clara Benin',
  ['Leanne & Naara', ['leanne and naara']],
  'Bita and the Botflies',
  'Ebe Dancel',
  'Johnoy Danao',
  'Bullet Dumas',
  'Shirebound and Busking',
  'Sugarcane',
  'Nameless Kids',
  'Hey June!',
  'Cheats',
  'Oh, Flamingo!',
  'One Click Straight',
  'Carousel Casualties',
  'Healy After Dark',
  'Missing Filemon',
  'Junior Kilat',
  'Phylum',
  'Ambassadors',
  'Aggressive Audio',
  'Oh! Caraga',
  'Enchi',
  'True Faith',
  'Freestyle',
  'South Border',
  'Side A',
  'General Luna',
  'Razorback',
  'Wolfgang',
  'Noel Cabangon',
  'Bayang Barrios',
  'Tropical Depression',
  '123 Pikit!',
  'Kamara',
  'drive me to juliet',
  'MilesExperience',
  'She\'s Only Sixteen',
  'Rusty Machines',
  'The Ransom Collective',
  'ang bandang shirley',
  'Tanya Markova',
  'december avenue',
  'Silent Sanctuary',
  'Mayonnaise',
  'agaw agimat',
  'Datu\'s Tribe',
  'Peryodiko',
  'Cambio',
  ' Sugar Hiccup',
  'Color It Red',
  'Put3ska',
  'Brownman Revival',
  'Kapatid',
  'Pot',
  'Artstart',
  '6cyclemind',
  'paramita',
  'Narda',
  'wickermoss',
  'alyssa',
];

const FILIPINO_2000S_MODERN_POP_RNB_PPOP: Array<string | [string, string[]]> = [
  ['Sarah Geronimo', ['sarah g']],
  'Yeng Constantino',
  'Moira Dela Torre',
  'Zack Tabudlo',
  'Arthur Nery',
  'Adie',
  'Maki',
  'BINI',
  'SB19',
  'TJ Monterde',
  'Dionela',
  'Earl Agustin',
  'Amiel Sol',
  'Rob Deniel',
  'Rhodessa',
  'Toneejay',
  'Erik Santos',
  'Christian Bautista',
  'Nina',
  'Kyla',
  'Juris',
  ['MYMP', ['m.y.m.p', 'make your momma proud']],
  ['Jay R', ['jay-r']],
  'Kris Lawrence',
  'Billy Crawford',
  'Toni Gonzaga',
  'Rachelle Ann Go',
  'Mark Bautista',
  'Jed Madela',
  ['Charice', ['jake zyrus', 'charice pempengco']],
  ['Ice Seguerra', ['aiza seguerra']],
  'Nyoy Volante',
  'Jimmy Bondoc',
  'Paolo Santos',
  'Luke Mejares',
  'Duncan Ramos',
  'Sitti',
  'Sabrina',
  'Princess Velasco',
  ['Jona', ['jonalyn viray']],
  'Maricris Garcia',
  'Aicelle Santos',
  'Bugoy Drilon',
  'Liezel Garcia',
  'Ronnie Liang',
  'Piolo Pascual',
  'Sam Milby',
  'Jericho Rosales',
  'Karylle',
  'Nikki Gil',
  'Daniel Padilla',
  'Kathryn Bernardo',
  'Nadine Lustre',
  'James Reid',
  'Janella Salvador',
  'Maris Racal',
  'Inigo Pascual',
  'Darren Espanto',
  'Lyca Gairanod',
  ['Morissette', ['morissette amon']],
  'Angeline Quinto',
  'KZ Tandingan',
  'Klarisse de Guzman',
  'Daryl Ong',
  'Michael Pangilinan',
  'Katrina Velarde',
  'Julie Anne San Jose',
  'Rita Daniela',
  'Glaiza de Castro',
  'Jireh Lim',
  'Davey Langit',
  'Sam Concepcion',
  'Tippy Dos Santos',
  'Quest',
  ['Thyro & Yumi', ['thyro', 'yumi lacsamana']],
  'Donnalyn Bartolome',
  'Yassi Pressman',
  'Janine Teñoso',
  'Janine Berdin',
  'Patch Quiwa',
  'Marion Aunor',
  'Kaye Cal',
  'Gigi De Lana',
  'Zephanie',
  'Elha Nympha',
  'Belle Mariano',
  'KD Estrada',
  'Alexa Ilacad',
  'Maymay Entrata',
  'Kim Chiu',
  'Maja Salvador',
  'Sarah Lahbati',
  'Regine Velasquez',
  'Ogie Alcasid',
  'Gary Valenciano',
  'Lani Misalucha',
  'Jaya',
  'Janno Gibbs',
  'Ariel Rivera',
  'Carol Banawa',
  'Roselle Nava',
  'Jolina Magdangal',
  'Vina Morales',
  'Karylle',
  'BGYO',
  'ALAMAT',
  'G22',
  'KAIA',
  'VXON',
  'Press Hit Play',
  'HORI7ON',
  'Pluus',
  'YGIG',
  'Pablo',
  'Josh Cullen',
  'Stell',
  'Felip',
  'Justin de Dios',
  'mrld',
  'Kenaniah',
  'Paul Pablo',
  'dwta',
  'Jikamarie',
  'Ace Banzuelo',
  'Fern.',
  'Paolo Sandejas',
  'Martti Franca',
  'Ferdinand Aragon',
  'Kurt Fick',
  'Jewel Villaflores',
  'Lourdes Maglinte',
  'Kitchie Nadal',
  'Hannah Precillas',
  'Golden Cañedo',
  'Jeremiah Tiangco',
  'Garrett Bolden',
  'Anthony Rosaldo',
  'jmielle',
  'JM Bales',
  'Roel Manlangit',
  'Marcelito Pomoy',
  'Mitoy Yonting',
  'Jason Dy',
  'noven belleza',
  'Moira',
  'Zack Tabudlo',
  'Gloc-9',
  'Salbakuta',
  'Gagong Rapper',
  'Repablikan',
  'Loonie',
  'Abra',
  'Ron Henley',
  'Smugglaz',
  'Shehyee',
  'Dello',
  'Curse One',
  'Breezy Boyz',
  'Hambog ng Sagpro',
  'Skusta Clee',
  'Flow G',
  'Ex Battalion',
  'Shanti Dope',
  'Al James',
  'CLR',
  'Hev Abi',
  'Hellmerry',
  'Nik Makino',
  'Matthaios',
  'Young Cocoa',
  'Because',
  'Just Hush',
  'Cean Jr.',
  'Demi',
  'Omar Baliw',
  'Kiyo',
  'Allison Shore',
  'Waiian',
  'Ez Mil',
  'Denise Julia',
  'Jess Connelly',
  'Alex Bruce',
  'Karencitta',
  'Midnasty',
  'Allmo$t',
  'ALLMO$T',
  'PDL',
  'Jnske',
  'Yuridope',
  'John Roa',
  'JRoa',
  'Emman',
  'Kristel Fulgar',
  'Sue Ramirez',
  'Loisa Andalio',
  'AC Bonifacio',
  'Jayda',
  'Frankie Pangilinan',
  'Claudia Barretto',
  ['Kiana V', ['kiana valenciano']],
  'Nica del Rosario',
  ['Stell', ['stell ajero']],
  'Vice Ganda',
  'Vhong Navarro',
  'Anne Curtis',
  'Alex Gonzaga',
  'Kyle Echarri',
  'Seth Fedelin',
  'Andrea Brillantes',
  'Francine Diaz',
  'Bailey May',
  'Ylona Garcia',
  'Khalil Ramos',
  'Matteo Guidicelli',
  'Xian Lim',
  'Gerald Santos',
  'Bryan Termulo',
  'Anja Aguilar',
  'Sam Mangubat',
  'Froilan Canlas',
  'Khimo Gumatay',
  'Reiven Umali',
  'Lyka Estrella',
  'Sofronio Vasquez',
  'Mark Carpio',
  'Pusakalye',
  ['Michael Pangilinan', ['khel pangilinan']],
  'Kean Cipriano',
  'Aia de Leon',
  'Ney Dimaculangan',
  'Migz Haleco',
  'Zel Bautista',
  'Arthur Miguel',
  'Jan Roberts',
  'Kyle Raphael',
  'Calein',
  'fitterkarma',
  'Sleep Alley',
  'Maki',
  'tihtus',
  'Pappel',
  'Tothapi',
  'Sunkissed Lola',
  'Project: Romeo',
  'Jolianne',
  'Kiyo',
  'Alisson Shore',
  'raven',
  'Shanne Dandan',
  'Geiko',
  'Ryannah J',
  'Cesca',
  'SAB',
  'Angela Ken',
  ' Lian Kyla',
  'nameless kids',
  'Hazel Faith',
  'Moira Lacambra',
  'Katrina Velarde',
  'Elaine Duran',
  'JM Yosures',
  ' Katrina',
  'Bryan Chong',
  'JR Crown',
  'CK YG',
  'O Side Mafia',
  'Costa Cashman',
  'Playaz',
  'Pricetagg',
  'Kris Delano',
  'Bugoy na Koykoy',
  'Mike Kosa',
  'slick one',
  'Kejs',
  'Still One',
  'Flickt One',
  'Abaddon',
  'Crazy As Pinoy',
  'Bassilyo',
  'Zaito',
  'Shernan',
  'Apekz',
  'Sixth Threat',
  'Mhot',
  'Sur Henyo',
  'Geo Ong',
  'Pio Balbuena',
  'skusta clee',
  'Jom',
  'Crakky',
  'Russell!',
  'Zae',
  'Illest Morena',
  'Dia Mate',
  'Coeli',
  'Zsaris',
  'Acoustik',
  'MYMP',
];

// ============================================================================
// BUCKET B: 550+ INTERNATIONAL 2000s ERA ARTISTS & BANDS
// ============================================================================
const INTL_2000S_POP_RNB_HIPHOP: Array<string | [string, string[]]> = [
  'Britney Spears',
  'Christina Aguilera',
  ['Beyonce', ['beyoncé']],
  "Destiny's Child",
  'Justin Timberlake',
  ['NSYNC', ['*nsync', 'n sync']],
  'Backstreet Boys',
  'Westlife',
  'Blue',
  'A1',
  'Ronan Keating',
  'Robbie Williams',
  'Mandy Moore',
  'Jessica Simpson',
  'Jennifer Lopez',
  'Shakira',
  'Kylie Minogue',
  'Nelly Furtado',
  'Gwen Stefani',
  'Fergie',
  ['Black Eyed Peas', ['the black eyed peas']],
  ['Pink', ['p!nk']],
  'Kelly Clarkson',
  'Avril Lavigne',
  'Alicia Keys',
  'Rihanna',
  'Lady Gaga',
  'Katy Perry',
  'Taylor Swift',
  'Miley Cyrus',
  'Hannah Montana',
  'Demi Lovato',
  'Selena Gomez',
  'Jonas Brothers',
  'Jesse McCartney',
  'JoJo',
  'Ashlee Simpson',
  'Hilary Duff',
  'Vanessa Carlton',
  'Michelle Branch',
  'Sara Bareilles',
  'Colbie Caillat',
  'Natasha Bedingfield',
  'Leona Lewis',
  'Duffy',
  'Amy Winehouse',
  'Adele',
  'Lily Allen',
  'Sugababes',
  'Girls Aloud',
  'Atomic Kitten',
  'S Club 7',
  'Spice Girls',
  'Emma Bunton',
  'Enrique Iglesias',
  'Ricky Martin',
  'Craig David',
  'Daniel Bedingfield',
  'James Blunt',
  'James Morrison',
  'Paolo Nutini',
  'Mika',
  'Jason Mraz',
  'Jack Johnson',
  'John Mayer',
  'Gavin DeGraw',
  'Rob Thomas',
  ['Michael Buble', ['michael bublé']],
  'Josh Groban',
  'Norah Jones',
  'Corinne Bailey Rae',
  'Joss Stone',
  'KT Tunstall',
  'Dido',
  'Anastacia',
  'Cascada',
  ['t.A.T.u.', ['tatu']],
  ['Pussycat Dolls', ['the pussycat dolls']],
  'Danity Kane',
  'Ciara',
  'Ashanti',
  'Brandy',
  'Monica',
  'Aaliyah',
  'Mary J. Blige',
  'Keyshia Cole',
  'Fantasia',
  'Jennifer Hudson',
  'Jordin Sparks',
  'Carrie Underwood',
  'Kelly Rowland',
  'Keri Hilson',
  'Cassie',
  'Amerie',
  'Kelis',
  'Estelle',
  'Pixie Lott',
  'Alexandra Burke',
  'Taio Cruz',
  'Jay Sean',
  'Iyaz',
  'Jason Derulo',
  'Bruno Mars',
  'Justin Bieber',
  ['Kesha', ['ke$ha']],
  'Carly Rae Jepsen',
  'Owl City',
  'Usher',
  'Ne-Yo',
  'Chris Brown',
  'Akon',
  'T-Pain',
  'Mario',
  'Omarion',
  'Marques Houston',
  'Bobby V',
  'Trey Songz',
  'Lloyd',
  'Jeremih',
  'Sean Kingston',
  'Flo Rida',
  'Pitbull',
  'Sean Paul',
  'Shaggy',
  'OutKast',
  'Eminem',
  '50 Cent',
  'Nelly',
  'Ja Rule',
  'Kanye West',
  ['Jay-Z', ['jay z']],
  'Pharrell Williams',
  'Snoop Dogg',
  'Ludacris',
  ['T.I.', ['ti']],
  'Lil Wayne',
  'Drake',
  'Kid Cudi',
  'B.o.B',
  'Lupe Fiasco',
  'Gym Class Heroes',
  'Travie McCoy',
  'Fort Minor',
  'Missy Elliott',
  'Eve',
  'Nicki Minaj',
  'John Legend',
  'Robin Thicke',
  'Musiq Soulchild',
  'Anthony Hamilton',
  'Ginuwine',
  'Tyrese',
  'Sisqo',
  'Timbaland',
  'Chingy',
  'Bow Wow',
  'Soulja Boy',
  'Chamillionaire',
  'Daddy Yankee',
  'David Guetta',
  'Calvin Harris',
  'Tiesto',
  'Bob Sinclar',
  'Daft Punk',
  'Gorillaz',
  'Basshunter',
  'Groove Coverage',
  'Lasgo',
  'Ian Van Dahl',
  'DJ Sammy',
  'September',
  'Edward Maya',
  'Stromae',
  'Busted',
  'McFly',
  'Gareth Gates',
  'Will Young',
  'Shayne Ward',
  'Lemar',
  '98 Degrees',
  'O-Town',
  'BBMak',
  'LFO',
  'Dream',
  '3LW',
  'B2K',
  '112',
  'Jagged Edge',
  ' Dru Hill',
  'Joe',
  'Avant',
  'pretty ricky',
  'Ray J',
  'pleasure p',
  'Day26',
  'girlicious',
  'The Saturdays',
  'Cheryl Cole',
  'Sophie Ellis-Bextor',
  'Rachel Stevens',
  'Delta Goodrem',
  'Kylie',
  'Wonder Girls',
  ["Girls' Generation", ['snsd']],
  'Super Junior',
  'BIGBANG',
  '2NE1',
  'BoA',
  'SHINee',
  'TVXQ',
  'Utada Hikaru',
  'RBD',
  'Juanes',
  'Luis Fonsi',
  'Marc Anthony',
  'Thalia',
  'Paulina Rubio',
];

const INTL_2000S_ROCK_ALT_INDIE_COUNTRY: Array<string | [string, string[]]> = [
  'Linkin Park',
  'Evanescence',
  'Coldplay',
  'Maroon 5',
  'Green Day',
  ['Blink-182', ['blink 182']],
  'Paramore',
  'My Chemical Romance',
  'Fall Out Boy',
  ['Panic! At The Disco', ['panic at the disco']],
  'Simple Plan',
  'Good Charlotte',
  'Sum 41',
  'New Found Glory',
  ['The All-American Rejects', ['all-american rejects', 'all american rejects']],
  'Yellowcard',
  'Boys Like Girls',
  'All Time Low',
  'We The Kings',
  'Metro Station',
  'Cute Is What We Aim For',
  ['The Red Jumpsuit Apparatus', ['red jumpsuit apparatus']],
  'Secondhand Serenade',
  'Dashboard Confessional',
  'Jimmy Eat World',
  'Taking Back Sunday',
  'Brand New',
  'The Used',
  'Hawthorne Heights',
  'AFI',
  ['Thirty Seconds to Mars', ['30 seconds to mars']],
  'Nickelback',
  'Creed',
  '3 Doors Down',
  'Lifehouse',
  ['Matchbox Twenty', ['matchbox 20']],
  'Goo Goo Dolls',
  'Train',
  'The Calling',
  'Hoobastank',
  'Incubus',
  'Foo Fighters',
  'Red Hot Chili Peppers',
  'System of a Down',
  'Korn',
  'Limp Bizkit',
  'Papa Roach',
  'Three Days Grace',
  'Breaking Benjamin',
  'Skillet',
  'Seether',
  'Staind',
  'Puddle of Mudd',
  'Default',
  'Theory of a Deadman',
  'Hinder',
  'Daughtry',
  'Shinedown',
  'Disturbed',
  'Slipknot',
  'Avenged Sevenfold',
  'Bullet For My Valentine',
  'Audioslave',
  'Velvet Revolver',
  'Muse',
  'Keane',
  'Snow Patrol',
  'Travis',
  'Franz Ferdinand',
  'Arctic Monkeys',
  'The Strokes',
  'The Killers',
  'Kings of Leon',
  'Kaiser Chiefs',
  'Kasabian',
  'Oasis',
  'U2',
  'Bon Jovi',
  'Weezer',
  'Fountains of Wayne',
  'Bowling for Soup',
  'Smash Mouth',
  'Sugar Ray',
  'Uncle Kracker',
  'Santana',
  'Switchfoot',
  'The Fray',
  'OneRepublic',
  'The Script',
  "Plain White T's",
  'Augustana',
  'Five for Fighting',
  'Counting Crows',
  'Death Cab for Cutie',
  'Modest Mouse',
  'MGMT',
  'Empire of the Sun',
  'Phoenix',
  'Vampire Weekend',
  ['Florence + The Machine', ['florence and the machine']],
  'Yeah Yeah Yeahs',
  'The White Stripes',
  'The Raconteurs',
  'Jet',
  'Wolfmother',
  'The Hives',
  'The Vines',
  'The Kooks',
  'Razorlight',
  'The Fratellis',
  'The Ting Tings',
  'Bloc Party',
  'Interpol',
  'Editors',
  'Stereophonics',
  'Manic Street Preachers',
  'Feeder',
  'Lostprophets',
  'Biffy Clyro',
  'Nightwish',
  'Within Temptation',
  'The Rasmus',
  'HIM',
  'Tokio Hotel',
  'relient k',
  'Anberlin',
  'Mae',
  'Cartel',
  'Mayday Parade',
  'Forever The Sickest Kids',
  'Cobra Starship',
  '3OH!3',
  'Hellogoodbye',
  'Motion City Soundtrack',
  'Say Anything',
  'Saves The Day',
  'Senses Fail',
  'Silverstein',
  'Underoath',
  'Saosin',
  'Story of the Year',
  'Finch',
  'Thrice',
  'Coheed and Cambria',
  'Rise Against',
  'Alkaline Trio',
  'NOFX',
  'Rancid',
  'The Offspring',
  'Lit',
  'Eve 6',
  'SR-71',
  'American Hi-Fi',
  'Nine Days',
  'Vertical Horizon',
  'Third Eye Blind',
  'vertical horizon',
  'Fuel',
  'Filter',
  'Chevelle',
  'Deftones',
  'A Perfect Circle',
  'Tool',
  'Queens of the Stone Age',
  'Tenacious D',
  'Jack White',
  'Beck',
  'Radiohead',
  'Cold War Kids',
  'Silversun Pickups',
  'Cage The Elephant',
  'Passion Pit',
  'Two Door Cinema Club',
  'Foster the People',
  'Mumford & Sons',
  'The Lumineers',
  'Of Monsters and Men',
  'Bastille',
  'Imagine Dragons',
  'Twenty One Pilots',
  'The Temper Trap',
  'Gotye',
  'Kimbra',
  'Christina Perri',
  'A Great Big World',
  'band of horses',
  'Iron & Wine',
  'Bon Iver',
  'Regina Spektor',
  'Fiona Apple',
  'Imogen Heap',
  'Frou Frou',
  'Zero 7',
  'Moby',
  'Fatboy Slim',
  'The Chemical Brothers',
  'Prodigy',
  ['Lady A', ['lady antebellum']],
  'Rascal Flatts',
  'Keith Urban',
  'Tim McGraw',
  'Faith Hill',
  'Shania Twain',
  ['The Chicks', ['dixie chicks']],
  'Sugarland',
  'Miranda Lambert',
  'Brad Paisley',
  'Kenny Chesney',
  'Toby Keith',
  'Zac Brown Band',
  'Lonestar',
  'Lee Ann Womack',
  'LeAnn Rimes',
  'Faith Hill',
  'Dierks Bentley',
  'Blake Shelton',
  'Luke Bryan',
  'Jason Aldean',
  'Eric Church',
  'Billy Currington',
  'Josh Turner',
  'Gary Allan',
  'Sara Evans',
  'Martina McBride',
  'Gretchen Wilson',
  'Kellie Pickler',
  ' Montgomery Gentry',
  'Brooks & Dunn',
  'Alan Jackson',
  'George Strait',
  'alson krauss',
  'Alison Krauss',
  'Norah Jones',
  'KT Tunstall',
  'Paolo Nutini',
  'The Corrs',
  'Savage Garden',
  'Darren Hayes',
  'Ronan Keating',
  'Westlife',
  'Boyzone',
  'Craig David',
  'Jay Sean',
  'Sugababes',
  'Liberty X',
  'B*Witched',
  'Five',
  'Steps',
  'Aqua',
  'Vengaboys',
  'Eiffel 65',
  'Gigi D\'Agostino',
  'ATB',
  'Darude',
  'Alice Deejay',
  'Fragma',
  'Modjo',
  'Kylie Minogue',
  'Sophie Ellis-Bextor',
  'Jamiroquai',
  'Morcheeba',
  'Massive Attack',
  'Portishead',
  'Dido',
  'Sarah McLachlan',
  'Vanessa Amorosi',
  'Natalie Imbruglia',
  'Gabrielle',
  'Des\'ree',
  'lighthouse family',
  'Simply Red',
  'Texas',
  'Stereophonics',
  'ash',
  'Supergrass',
  'Blur',
  'Pulp',
  'Suede',
  'The Verve',
  'Richard Ashcroft',
  'David Gray',
  'Damien Rice',
  'Glen Hansard',
  'Ray LaMontagne',
  'Amos Lee',
  'Jack Johnson',
  'Ben Harper',
  'KT Tunstall',
  'Feist',
  'Lykke Li',
  'Robyn',
  'Royksopp',
  'The Cardigans',
  'A-Teens',
  'Ace of Base',
  'Alcazar',
];

function buildSpecs(
  rawList: Array<string | [string, string[]]>,
  category: SongCategory
): ArtistSpec[] {
  const seen = new Set<string>();
  const out: ArtistSpec[] = [];
  for (const item of rawList) {
    const name = (Array.isArray(item) ? item[0] : item).trim();
    if (!name) continue;
    const low = name.toLowerCase();
    if (seen.has(low)) continue;
    seen.add(low);
    const aliases = Array.isArray(item) ? item[1] : undefined;
    out.push({ name, aliases, category });
  }
  return out;
}

const FILIPINO_SPECS: ArtistSpec[] = [
  ...buildSpecs(FILIPINO_2000S_MODERN_ROCK_BANDS, 'OPM Rock'),
  ...buildSpecs(FILIPINO_2000S_MODERN_POP_RNB_PPOP, 'OPM Classics'),
];

const INTL_2000S_SPECS: ArtistSpec[] = [
  ...buildSpecs(INTL_2000S_POP_RNB_HIPHOP, 'Pop & Duets'),
  ...buildSpecs(INTL_2000S_ROCK_ALT_INDIE_COUNTRY, 'English Classics'),
];

// Clean OPM & Dual Karaoke Channels (100% /youtubei/v1/browse pagination — zero /search calls!)
const ALL_CLEAN_CHANNELS: Array<{
  handle: string;
  label: string;
  maxPages: number;
  opmDedicated?: boolean;
}> = [
  // Wave 1: 42 Clean Filipino OPM & Pinoy Videoke Channels
  { handle: '@CoversPH', label: 'CoversPH', maxPages: 450, opmDedicated: true },
  { handle: '@karaokeytv0618', label: 'KaraokeyTV', maxPages: 450 },
  { handle: '@globalkaraokeytv', label: 'Global KaraokeyTV', maxPages: 350 },
  { handle: '@mibalmzkaraoke', label: 'Mi Balmz Karaoke Tracks', maxPages: 400 },
  { handle: '@briansvideokechannelofficial', label: "Brian's Videoke Channel", maxPages: 400 },
  { handle: '@MyAllTimeKaraoke', label: 'My All Time Karaoke', maxPages: 400, opmDedicated: true },
  { handle: '@GianttvGamingPH', label: 'GianttvGamingPH Karaoke', maxPages: 450 },
  { handle: '@KaraTrend', label: 'KaraTrend', maxPages: 300, opmDedicated: true },
  { handle: '@KaraoKeysPH', label: 'KaraoKeysPH', maxPages: 300 },
  { handle: '@KBArrangementsPh', label: 'KB Arrangements Ph', maxPages: 280, opmDedicated: true },
  { handle: '@GoldenKeysKaraoke', label: 'GoldenKeys Karaoke', maxPages: 350 },
  { handle: '@playorsing', label: 'Play or Sing', maxPages: 320 },
  { handle: '@ryscapestudio', label: 'RyScape STUDIO', maxPages: 280 },
  { handle: '@kantanapro', label: 'Kantana', maxPages: 300 },
  { handle: '@PROmusicCOVER', label: 'PRO music COVER', maxPages: 300 },
  { handle: '@AcousticHeaven.', label: 'AcousticHeaven', maxPages: 320 },
  { handle: '@PinoyVideokeTambayan', label: 'Pinoy Videoke Tambayan', maxPages: 350 },
  { handle: '@silence.karaoke', label: 'SILENCEKARAOKE', maxPages: 280 },
  { handle: '@KantahanKaraoke', label: 'Kantahan Karaoke', maxPages: 320, opmDedicated: true },
  { handle: '@KaraokerepublicPH', label: 'Karaoke Republic PH', maxPages: 280 },
  { handle: '@joshuacaburnay', label: 'Joshie Karaoke', maxPages: 240 },
  { handle: '@KaraokeAll-Stars', label: 'Karaoke All-Stars', maxPages: 350 },
  { handle: '@AcousticLounge', label: 'Acoustic Lounge', maxPages: 300 },
  { handle: '@DevillnetProductionKaraoke', label: 'D-Pro Karaoke', maxPages: 280 },
  { handle: '@KantahanPH', label: 'Kantahan PH', maxPages: 280 },
  { handle: '@OPMInstrumental', label: 'OPM Instrumental', maxPages: 240, opmDedicated: true },
  { handle: '@OPMKaraokeHits', label: 'OPM Karaoke Hits', maxPages: 260, opmDedicated: true },
  { handle: '@PinoySingAlong', label: 'Pinoy Sing Along', maxPages: 260, opmDedicated: true },
  { handle: '@KaraokeTimePH', label: 'Karaoke Time PH', maxPages: 260 },
  { handle: '@KaraokeNightPH', label: 'Karaoke Night PH', maxPages: 260 },
  { handle: '@PinoyKaraokeOnline', label: 'Pinoy Karaoke Online', maxPages: 260 },
  { handle: '@KaraokePilipinas', label: 'Karaoke Pilipinas', maxPages: 300 },
  { handle: '@MinusOnePH', label: 'MinusOnePH', maxPages: 280 },
  { handle: '@SingPH', label: 'SingPH', maxPages: 260, opmDedicated: true },
  { handle: '@KantaPH', label: 'KantaPH', maxPages: 260 },
  { handle: '@3sonkaraoke', label: '3Son Karaoke', maxPages: 300 },
  { handle: '@sing-alongkaraokechannel594', label: 'Sing-Along Karaoke Channel', maxPages: 300 },
  { handle: '@KaraokePH_Classics', label: 'Karaoke PH', maxPages: 300 },
  { handle: '@karaoketbee0520', label: 'Karaoke Tbee', maxPages: 280 },
  { handle: '@lyricircuit', label: 'Lyricircuit', maxPages: 260 },
  { handle: '@PlayLyricsKaraoke', label: 'PlayLyrics Karaoke', maxPages: 280 },
  { handle: '@eleakaraoke', label: 'Elea Karaoke', maxPages: 280 },
  { handle: '@agawmusickaraoke', label: 'Agaw Music Karaoke', maxPages: 280 },
  { handle: '@singtunadokaraoke', label: 'SingTunado Karaoke', maxPages: 260, opmDedicated: true },
  { handle: '@synctunado7856', label: 'SYNCTUNADO', maxPages: 260, opmDedicated: true },
  { handle: '@migznath4680', label: 'Migz Nath', maxPages: 220 },
  { handle: '@PrimeKaraokePH', label: 'Prime Karaoke PH', maxPages: 250 },
  { handle: '@apmusic828', label: 'APMusic', maxPages: 250 },

  // Wave 2: 14 Massive International Studio Karaoke Channels (160,000+ songs -> filtered strictly for 2000s International)
  { handle: '@MrEntertainerKaraokeChannel', label: 'MrEntertainerKaraoke', maxPages: 500 },
  { handle: '@CCKaraokeX', label: 'CC Karaoke X', maxPages: 260 },
  { handle: '@CCKaraoke', label: 'CC Karaoke', maxPages: 320 },
  { handle: '@KaraokeHits', label: 'Karaoke Hits', maxPages: 400 },
  { handle: '@KingOfKaraoke', label: 'King Of Karaoke', maxPages: 400 },
  { handle: '@TheKaraokeChannelOfficial', label: 'The Karaoke Channel', maxPages: 450 },
  { handle: '@KaraokeWorld', label: 'Karaoke World', maxPages: 350 },
  { handle: '@ShironKaraoke', label: 'Shiron Karaoke', maxPages: 300 },
  { handle: '@ceolifykaraoke', label: 'Ceolify Karaoke', maxPages: 300 },
  { handle: '@KaraokeAllKeys', label: 'Karaoke All Keys', maxPages: 300 },
  { handle: '@KaraokeOnVEVO', label: 'Karaoke On VEVO', maxPages: 420 },
  { handle: '@ZoomKaraokeOfficial', label: 'Zoom Karaoke', maxPages: 950 },
  { handle: '@partytymekaraokechannel6967', label: 'Party Tyme Karaoke', maxPages: 950 },
  { handle: '@StingrayKaraoke', label: 'Stingray Karaoke', maxPages: 950 },
];

// Western Pre-2000 & Modern Non-Filipino Artists (so OPM-dedicated channels never misclassify Western covers as Filipino OPM)
const NON_FILIPINO_WESTERN_ARTISTS =
  /\b(air supply|bread|carpenters|america|engelbert|tom jones|frank sinatra|elvis|beatles|queen|abba|bee gees|eagles|journey|bon jovi|scorpions|guns n|aerosmith|bryan adams|richard marx|mltr|michael learns|whitney houston|celine dion|mariah carey|madonna|michael jackson|phil collins|lionel richie|elton john|billy joel|kenny rogers|dolly parton|john denver|barry manilow|neil diamond|rod stewart|stevie wonder|chicago|toto|foreigner|fleetwood mac|roxette|the corrs|cranberries|oasis|nirvana|metallica|ac\/dc|led zeppelin|pink floyd|deep purple|black sabbath|righteous brothers|brenda lee|natalie cole|lara fabian|teddy swims|ava max|the weeknd|ed sheeran|sam smith|billie eilish|olivia rodrigo|dua lipa|harry styles|sabrina carpenter|chappell roan|sza|post malone|charlie puth|lewis capaldi|shawn mendes|camila cabello|halsey|chainsmokers|zedd|alan walker|marshMELLO|avicii|kygo|sia|lorde|lana del rey|hozier|george ezra|passenger|vance joy|james arthur|calum scott|clean bandit|anne-marie|little mix|one direction|5 seconds of summer|bts|blackpink|twice|exo|newjeans|ive|aespa|seventeen|stray kids|jungkook)\b/i;

// Pre-1995 OPM heritage-only artists excluded from 2000s/Modern Filipino bucket
const PRE_1995_HERITAGE_OPM =
  /\b(victor wood|eddie peregrina|imelda papin|eva eugenio|claire dela fuente|rico j\.? puno|marco sison|rey valera|freddie aguilar|asin|basil valdez|nonoy zuniga|hajji alejandro|pilita corrales|celeste legaspi|vst & co|hagibis|hotdog|juan dela cruz|sampaguita|roel cortez|april boy|renz verano|didith reyes|kuh ledesma|zsa zsa padilla|raymond lauchengco|jam morales|apo hiking society|florante|yoyoy villame|max surban|dulce|verna canon|boyfriends|cinderella)\b/i;

// Modern Tagalog/Cebuano vocabulary for channel-harvested modern OPM songs
const FILIPINO_MODERN_WORDS =
  /\b(ikaw|ako|mo|ko|ka|ang|ng|sa|na|pa|ba|lang|naman|pero|kahit|kung|bakit|paano|sana|mahal|puso|pag-ibig|pagibig|ibig|tadhana|mundo|buwan|araw|gabi|ulan|bituin|langit|luha|ngiti|yakap|halik|kamay|mata|tingin|palagi|binibini|paraluman|pasilyo|pantropiko|salamin|ere|multo|misteryoso|pahina|dilaw|sining|tibok|pagsamo|paubaya|tagpuan|kathang|isip|ngalan|huling|sayaw|kundiman|gitara|narda|jeepney|harana|torpe|chinita|tala|hawak|kilometro|ikot|bawat|daan|hanggang|walang|hanggan|di na|hindi|huwag|wag|tayo|tayong|dalawa|isa|isang|muli|balik|uwi|uwian|tahanan|pahinga|kapit|bitaw|bitiw|malaya|aya|ligaya|saya|lungkot|sakit|sugat|patawad|paalam|pangako|panaginip|pangarap|alaala|kahapon|ngayon|bukas|habang|buhay|kamatayan|ulan|bagyo|alon|dagat|hangin|apoy|init|lamig|kulay|dilim|liwanag|boses|awit|kanta|himig|sayaw|indak|tropa|barkada|kaibigan|inuman|pulutan|alak|beer|tambay|kantahan|harana|dalaga|binata|babae|lalaki|nanay|tatay|anak|kapatid|pamilya|bayan|pilipinas|pinoy|manila|cebu|davao|baguio|tagalog|bisaya|gugma|gimingaw|kanimo|akoa|imo|nako|nimo|kita|karon|ugma|kasingkasing|puhon|padayon|amper|balay|inday|dodong)\b/i;

// Non-karaoke / guide-melody / live-vocal / foreign-script exclusions
const STRICT_REJECT_TITLE =
  /\b(melody\s*version|\(melody\)|with\s*guide\s*vocal|guide\s*vocal|vocal\s*guide|with\s*lead\s*vocal|official\s*music\s*video|official\s*video|official\s*audio|official\s*lyric|lyric\s*video|cozy\s*cove|wish\s*107|myx\s*live|tower\s*sessions|rappler|drum\s*cover|guitar\s*cover|bass\s*cover|vocal\s*cover|piano\s*tutorial|guitar\s*tutorial|ukulele\s*tutorial|chords|reaction|teaser|trailer|episode\s*\d+|custom\s*remaster|opv\d+|full\s*album|playlist|megamix|non-?stop|medley|mashup|1\s*hour|2\s*hours)\b/i;

const NON_LATIN_SCRIPT = /[\u3040-\u30ff\u4e00-\u9faf\u0400-\u04ff\u0600-\u06ff\u0e00-\u0e7f]/;
const KARAOKE_MARKER =
  /\b(karaoke|videoke|minus\s*one|instrumental|backing\s*track|sing\s*along|no\s*guide\s*melody)\b/i;
const ALTERED_KEY_MARKER =
  /\b(lower\s*key|higher\s*key|male\s*key|female\s*key|lower\s*male|higher\s*female|\+[1-9]\s*key|-[1-9]\s*key|semitone)\b/i;

interface RawSearchVideo {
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
  bucket: 'filipino' | 'intl2000s';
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

function normKey(title: string, artist: string): string {
  // Strip key/acoustic modifiers from dedup key so we never add 3 key variants of the same song
  const cleanT = title
    .replace(/\b(acoustic|piano|female key|male key|lower key|higher key|version|ver\.?)\b/gi, ' ')
    .trim();
  const baseArtist = artist.split(/\b(?:ft\.?|feat\.?|featuring|with|x)\b/i)[0] ?? artist;
  return `${normAlnum(cleanT)}::${normAlnum(baseArtist)}`;
}

function toSmartTitleCase(s: string): string {
  const trimmed = s.trim();
  if (!trimmed) return trimmed;
  // Convert 100% ALL-CAPS titles (like "JEEPNEY" or "SA NGALAN NG PAG-IBIG") into clean Title Case
  const letters = trimmed.replace(/[^a-zA-Z]/g, '');
  if (letters.length >= 4 && letters === letters.toUpperCase()) {
    return trimmed
      .toLowerCase()
      .replace(/(^|[\s\-/'(["])([a-z])/g, (_m, p1: string, p2: string) => p1 + p2.toUpperCase());
  }
  return trimmed;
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

function stripVideokeNoise(raw: string): string {
  // Convert "TITLE [ ARTIST ] KARAOKE" -> "TITLE - ARTIST KARAOKE" when brackets hold a non-noise artist name
  const withBracketArtist = raw.replace(
    /^([^[\]()]{2,55})\[\s*([^[\]]{2,40})\s*\]\s*(?:karaoke|videoke|minus\s*one|instrumental)/i,
    (_m, t: string, a: string) =>
      /karaoke|videoke|hd|hq|4k|key|version|lyrics|piano|acoustic|uvr/i.test(a)
        ? _m
        : `${t.trim()} - ${a.trim()} (Karaoke)`
  );

  return withBracketArtist
    .replace(/^\s*\(\d{4,6}\)\s*/, '') // leading videoke number e.g. "(29583) Binibini"
    .replace(/\b\d{5,6}\s*\((?:hd|hq|4k)\)/gi, ' ')
    .replace(/^\s*\[(?:karaoke|videoke|hd|hq)[^\]]*\]\s*/i, '')
    .replace(/\s+-by\s+/gi, ' - ')
    .replace(/\s+~\s+/g, ' - ')
    .replace(/\s+\/\s+(?=[A-Z0-9])/g, ' - ')
    .replace(/\b4k\s*uhd\b/gi, ' ')
    .replace(/\(\s*reyna\s*3c\s*\)/gi, ' ')
    .replace(/\(\s*no\s*guide\s*melody\s*\)/gi, ' ')
    .replace(/\(\s*piano\s*xl[^)]*\)/gi, ' ')
    .replace(/\bpinoy\s*karaoke\s*online\b/gi, ' ')
    .replace(/#[a-zA-Z0-9_]+/g, ' ')
    .replace(/【[^】]*】/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sideMatchesArtist(side: string, spec: ArtistSpec): boolean {
  const sideNorm = normAlnum(side);
  if (!sideNorm) return false;
  const names = [spec.name, ...(spec.aliases ?? [])].map(normAlnum).filter(Boolean);
  for (const target of names) {
    if (sideNorm === target) return true;
    // Match "<Artist> ft. Someone" or "Someone ft. <Artist>"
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
    // For multi-word artist names (>= 8 chars), allow exact word-boundary containment on the artist side
    if (target.includes(' ') && target.length >= 8) {
      const re = new RegExp(`(^|\\s)${target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`);
      if (re.test(sideNorm) && sideNorm.length <= target.length + 26) return true;
    }
  }
  return false;
}

/**
 * Extracts `{ title, artist }` given a known `ArtistSpec`, guaranteeing `Title` and `Artist`
 * are never reversed regardless of whether a channel writes "Artist - Song" or "Song - Artist".
 */
function parseForTargetArtist(
  rawTitle: string,
  channel: string,
  spec: ArtistSpec
): { title: string; artist: string } | null {
  const preCleaned = stripVideokeNoise(rawTitle);
  const meta = cleanKaraokeMeta(preCleaned, channel);

  // Also try splitting pre-cleaned title directly on common separators
  const stripped = preCleaned
    .replace(/\|.*$/, '')
    .replace(/\([^)]*(?:karaoke|videoke|instrumental|lyrics|version|minus one|key|hd|hq|piano|acoustic|full band)[^)]*\)/gi, ' ')
    .replace(/\[[^\]]*(?:karaoke|videoke|instrumental|lyrics|version|minus one|key|hd|hq|uvr)[^\]]*\]/gi, ' ')
    .replace(/\b(?:karaoke\s*version|karaoke|videoke|instrumental|with\s*lyrics|high\s*quality|hq|hd)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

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
    } else {
      return null; // Neither side cleanly identifies this artist -> skip ambiguous match!
    }
  } else {
    // Fallback to cleanKaraokeMeta result if one of its fields matches spec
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
      .replace(/\s*[-–—|•:]\s*$/g, '')
      .replace(/^\s*[-–—|•:]\s*/g, '')
      .replace(/\s+/g, ' ')
      .trim()
  );

  if (songTitle.length < 2 || songTitle.length > 85) return null;
  if (!/[a-zA-Z]{2,}/.test(songTitle)) return null;
  if (sideMatchesArtist(songTitle, spec)) return null;
  if (/^(karaoke|instrumental|minus one|videoke|lyrics)$/i.test(songTitle)) return null;

  return { title: songTitle, artist: spec.name };
}

// Fast lookup index of normalized artist names -> ArtistSpec
function buildArtistLookup(specs: ArtistSpec[]): Map<string, ArtistSpec> {
  const map = new Map<string, ArtistSpec>();
  for (const sp of specs) {
    map.set(normAlnum(sp.name), sp);
    for (const al of sp.aliases ?? []) {
      map.set(normAlnum(al), sp);
    }
  }
  return map;
}

const FILIPINO_LOOKUP = buildArtistLookup(FILIPINO_SPECS);
const INTL_LOOKUP = buildArtistLookup(INTL_2000S_SPECS);

function cleanArtistToken(raw: string): string {
  return raw
    .replace(/\b(?:karaoke|videoke|platinum|reyna\s*3c?|megapro|hd|hq|4k|uhd|official|version|instrumental|minus\s*one|lyrics?|original\s*key|lower\s*key|higher\s*key|male\s*key|female\s*key|piano|acoustic|full\s*band|real\s*sound|pinoy\s*karaoke\s*online)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchLookupArtist(artistField: string, lookup: Map<string, ArtistSpec>): ArtistSpec | null {
  const cleaned = cleanArtistToken(artistField);
  if (!cleaned) return null;

  // 1. Check full string first (preserves "&" artists like "Ben&Ben", "Brooks & Dunn", "Mumford & Sons")
  const nFull = normAlnum(cleaned);
  if (lookup.has(nFull)) return lookup.get(nFull)!;

  // 2. Check primary artist before feat./ft./,/x/with/duet (without splitting on "&" first)
  const primaryNoAmp = cleaned.split(/\b(?:ft\.?|feat\.?|featuring|with|duet\s+with|vs\.?|x)\b|[,/]/i)[0] ?? cleaned;
  const nPrimary = normAlnum(primaryNoAmp);
  if (lookup.has(nPrimary)) return lookup.get(nPrimary)!;

  // 3. Finally check splitting on "&" or "and" for collab credits (e.g. "Cup of Joe & Janine Teñoso")
  const parts = cleaned.split(/\b(?:ft\.?|feat\.?|featuring|with|and|x)\b|[&,/]/i);
  for (const part of parts) {
    const np = normAlnum(part);
    if (np.length >= 3 && lookup.has(np)) return lookup.get(np)!;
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

function walkSearchJson(node: unknown, videosOut: RawSearchVideo[], tokensOut: string[]): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) walkSearchJson(item, videosOut, tokensOut);
    return;
  }
  const obj = node as Record<string, unknown>;

  if (obj.videoRenderer && typeof obj.videoRenderer === 'object') {
    const vr = obj.videoRenderer as Record<string, unknown>;
    const videoId = typeof vr.videoId === 'string' ? vr.videoId : '';
    const titleRuns = (vr.title as { runs?: Array<{ text?: string }> } | undefined)?.runs;
    const rawTitle = Array.isArray(titleRuns)
      ? titleRuns.map((r) => r.text ?? '').join('')
      : '';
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
    if (val && typeof val === 'object') walkSearchJson(val, videosOut, tokensOut);
  }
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

async function searchYoutubePages(
  session: InnerTubeSession,
  query: string,
  maxPages = 2
): Promise<RawSearchVideo[]> {
  const all: RawSearchVideo[] = [];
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
      const vids: RawSearchVideo[] = [];
      const tokens: string[] = [];
      walkSearchJson(await res.json(), vids, tokens);
      all.push(...vids);
      token = tokens[0] ?? null;
    } catch {
      break;
    }
  }

  // Rank Tier-1 clean no-intro/no-outro channels and original-key versions first!
  all.sort((a, b) => {
    const score = (v: RawSearchVideo) =>
      (TIER1_CLEAN_NO_INTRO_OUTRO_CHANNELS.test(v.channel) ? 100 : 0) -
      (ALTERED_KEY_MARKER.test(v.rawTitle) ? 40 : 0);
    return score(b) - score(a);
  });

  return all;
}

function isAcceptableKaraokeVideo(v: RawSearchVideo, fromDedicatedChannel = false): boolean {
  if (!/^[a-zA-Z0-9_-]{11}$/.test(v.videoId)) return false;
  if (v.durationSec < 75 || v.durationSec > 440) return false;
  if (NON_LATIN_SCRIPT.test(v.rawTitle)) return false;
  if (!isCleanKaraokeTitle(v.rawTitle)) return false;
  if (STRICT_REJECT_TITLE.test(v.rawTitle)) return false;
  if (INTRO_OUTRO_HEAVY_OR_BLOCKED_CHANNELS.test(v.channel)) return false;
  if (/karafun/i.test(v.channel)) return false; // recent KaraFun tracks return oEmbed 401
  if (!fromDedicatedChannel && !KARAOKE_MARKER.test(v.rawTitle) && !KARAOKE_MARKER.test(v.channel)) {
    return false;
  }
  return true;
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

async function harvestCleanChannelForBuckets(
  source: { handle: string; label: string; maxPages: number; opmDedicated?: boolean },
  seenIds: Set<string>,
  seenKeys: Set<string>,
  needFilipino: () => boolean,
  needIntl: () => boolean
): Promise<{ filipino: CandidateSong[]; intl: CandidateSong[]; pagesScanned: number }> {
  const filipino: CandidateSong[] = [];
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
    if (!pageRes.ok) return { filipino, intl, pagesScanned: 0 };

    const html = await pageRes.text();
    const apiKey = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1] ?? '';
    const clientVersion =
      html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/)?.[1] ?? '2.20260101.00.00';
    const visitorData = html.match(/"visitorData":"([^"]+)"/)?.[1] ?? '';
    const jsonStr =
      extractBalancedJson(html, 'var ytInitialData =') ||
      extractBalancedJson(html, 'window["ytInitialData"] =');
    if (!jsonStr) return { filipino, intl, pagesScanned: 0 };

    const ingest = (nodes: RawSearchVideo[]) => {
      for (const rv of nodes) {
        rv.channel = source.label;
        if (!needFilipino() && !needIntl()) break;
        if (seenIds.has(rv.videoId)) continue;
        if (!isAcceptableKaraokeVideo(rv, true)) continue;

        const cleanedRaw = stripVideokeNoise(rv.rawTitle);
        const meta = cleanKaraokeMeta(cleanedRaw, source.label);
        const title = toSmartTitleCase(cleanArtistToken(meta.title) || meta.title);
        const artist = toSmartTitleCase(cleanArtistToken(meta.artist));
        if (title.length < 2 || !artist || artist.toLowerCase() === 'karaoke classic') continue;
        if (!/[a-zA-Z]{2,}/.test(title)) continue;

        // Check curated 2000s/Modern Filipino OPM & 2000s International artist dictionaries
        const opmFromArtist = matchLookupArtist(artist, FILIPINO_LOOKUP);
        const opmFromTitle = !opmFromArtist ? matchLookupArtist(title, FILIPINO_LOOKUP) : null;
        const opmSpec = opmFromArtist ?? opmFromTitle;

        const intlFromArtist = matchLookupArtist(artist, INTL_LOOKUP);
        const intlFromTitle = !intlFromArtist ? matchLookupArtist(title, INTL_LOOKUP) : null;
        const intlSpec = intlFromArtist ?? intlFromTitle;

        // 1. Matched Curated 2000s/Modern Filipino OPM Artist
        if (opmSpec && needFilipino()) {
          const finalTitle = opmFromTitle && !opmFromArtist ? artist : title;
          if (finalTitle.length >= 2 && !sideMatchesArtist(finalTitle, opmSpec)) {
            const key = normKey(finalTitle, opmSpec.name);
            if (!seenKeys.has(key)) {
              seenIds.add(rv.videoId);
              seenKeys.add(key);
              filipino.push({
                youtubeId: rv.videoId,
                title: finalTitle,
                artist: opmSpec.name,
                category: opmSpec.category,
                durationSec: rv.durationSec || 210,
                channel: source.label,
                bucket: 'filipino',
              });
            }
          }
          continue;
        }

        // 2. Matched Curated 2000s International Artist
        if (intlSpec && needIntl()) {
          const finalTitle = intlFromTitle && !intlFromArtist ? artist : title;
          if (finalTitle.length >= 2 && !sideMatchesArtist(finalTitle, intlSpec)) {
            const key = normKey(finalTitle, intlSpec.name);
            if (!seenKeys.has(key)) {
              seenIds.add(rv.videoId);
              seenKeys.add(key);
              intl.push({
                youtubeId: rv.videoId,
                title: finalTitle,
                artist: intlSpec.name,
                category: intlSpec.category,
                durationSec: rv.durationSec || 210,
                channel: source.label,
                bucket: 'intl2000s',
              });
            }
          }
          continue;
        }

        // 3. Modern Tagalog/Cebuano/Filipino OPM tracks by emerging 2000s–2026 Filipino artists
        const combined = `${title} ${artist}`;
        const isExcludedHeritageOrWestern =
          PRE_1995_HERITAGE_OPM.test(combined) || NON_FILIPINO_WESTERN_ARTISTS.test(combined);

        if (
          needFilipino() &&
          !intlSpec &&
          !isExcludedHeritageOrWestern &&
          (FILIPINO_MODERN_WORDS.test(combined) || Boolean(source.opmDedicated))
        ) {
          const key = normKey(title, artist);
          if (!seenKeys.has(key)) {
            seenIds.add(rv.videoId);
            seenKeys.add(key);
            filipino.push({
              youtubeId: rv.videoId,
              title,
              artist,
              category: 'OPM Classics',
              durationSec: rv.durationSec || 210,
              channel: source.label,
              bucket: 'filipino',
            });
          }
        }
      }
    };

    const firstVids: RawSearchVideo[] = [];
    const firstTokens: string[] = [];
    walkSearchJson(JSON.parse(jsonStr), firstVids, firstTokens);
    ingest(firstVids);

    let token: string | null = firstTokens[0] ?? null;
    pages = 1;

    while (token && apiKey && (needFilipino() || needIntl()) && pages < source.maxPages) {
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
        const batchVids: RawSearchVideo[] = [];
        const batchTokens: string[] = [];
        walkSearchJson(await contRes.json(), batchVids, batchTokens);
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

  return { filipino, intl, pagesScanned: pages };
}

// Supplementary 2000s & Modern Filipino OPM topic queries if artist wave needs top-up
const OPM_MODERN_TOPIC_QUERIES = [
  'modern opm karaoke',
  '2000s opm karaoke',
  '2010s opm karaoke',
  '2020s opm karaoke',
  'opm hugot karaoke',
  'opm viral karaoke',
  'ppop karaoke',
  'himig handog karaoke',
  'philpop karaoke',
  'teleserye theme song karaoke',
  'pinoy rock 2000s karaoke',
  'opm banda 2000s karaoke',
  'opm indie karaoke',
  'pinoy r&b karaoke',
  'pinoy hip hop karaoke',
  'pinoy rap karaoke',
  'tagalog love songs 2000s karaoke',
  'tagalog modern songs karaoke',
  'bisrock karaoke',
  'vispop karaoke',
  'cebuano modern song karaoke',
  'bisaya modern love song karaoke',
  'ilocano modern song karaoke',
  'opm 2022 karaoke',
  'opm 2023 karaoke',
  'opm 2024 karaoke',
  'opm 2025 karaoke',
  'opm 2026 karaoke',
  'opm acoustic 2000s karaoke',
  'opm duet 2000s karaoke',
  'pinoy Pop 2000s videoke',
  'bagong opm karaoke',
  'sikat na opm 2024 karaoke',
  'sikat na opm 2023 karaoke',
  'sikat na opm 2000s karaoke',
];

async function main(): Promise<void> {
  const t0 = Date.now();
  const db = getDb();

  const existing = db
    .prepare(`SELECT youtube_id, title, artist FROM songs WHERE youtube_id IS NOT NULL`)
    .all() as Array<{ youtube_id: string; title: string; artist: string }>;

  const seenIds = new Set<string>(existing.map((r) => r.youtube_id));
  const seenKeys = new Set<string>(existing.map((r) => normKey(r.title, r.artist)));

  const beforeCount = getTotalSongCount();
  console.log(
    `\nCurrent DB: ${beforeCount.toLocaleString()} songs.` +
      `\nTargets: +${TARGET_FILIPINO.toLocaleString()} Filipino (2000s & Modern) +` +
      ` +${TARGET_INTL_2000S.toLocaleString()} International (2000s)` +
      ` | Curated Artists: ${FILIPINO_SPECS.length} OPM + ${INTL_2000S_SPECS.length} Intl 2000s`
  );

  const verifiedFilipino: CandidateSong[] = [];
  const verifiedIntl: CandidateSong[] = [];

  // -------------------------------------------------------------------------
  // Paginate all 62 clean OPM & International Studio Karaoke Channels via /youtubei/v1/browse
  // (Zero /search requests; verifies SponsorBlock 0-intro/outro + oEmbed 200 per batch)
  // -------------------------------------------------------------------------
  console.log(
    `\n[Step 1] Paginating ${ALL_CLEAN_CHANNELS.length} clean karaoke channels via /youtubei/v1/browse...`
  );

  const BATCH_SIZE = 6;
  for (let i = 0; i < ALL_CLEAN_CHANNELS.length; i += BATCH_SIZE) {
    if (
      verifiedFilipino.length >= TARGET_FILIPINO &&
      verifiedIntl.length >= TARGET_INTL_2000S
    ) {
      break;
    }

    const slice = ALL_CLEAN_CHANNELS.slice(i, i + BATCH_SIZE);
    // Collect ~18% buffer over remaining target so SponsorBlock + oEmbed rejections don't leave us short
    let pendingFilBuffer = 0;
    let pendingIntlBuffer = 0;
    const remFil = () => Math.max(0, TARGET_FILIPINO - verifiedFilipino.length);
    const remIntl = () => Math.max(0, TARGET_INTL_2000S - verifiedIntl.length);

    const results = await Promise.all(
      slice.map(async (ch) => {
        const out = await harvestCleanChannelForBuckets(
          ch,
          seenIds,
          seenKeys,
          () => remFil() > 0 && pendingFilBuffer < Math.ceil(remFil() * 1.28) + 150,
          () => remIntl() > 0 && pendingIntlBuffer < Math.ceil(remIntl() * 1.28) + 150
        );
        pendingFilBuffer += out.filipino.length;
        pendingIntlBuffer += out.intl.length;
        console.log(
          `     • ${ch.label.padEnd(28)} (${String(out.pagesScanned).padStart(3)}p) -> raw +${String(out.filipino.length).padStart(4)} OPM | +${String(out.intl.length).padStart(4)} Intl2000s`
        );
        return out;
      })
    );

    const rawFil = results.flatMap((r) => r.filipino);
    const rawInt = results.flatMap((r) => r.intl);

    const [vFil, vInt] = await Promise.all([
      verifyCandidatesBatch(rawFil, TARGET_FILIPINO - verifiedFilipino.length),
      verifyCandidatesBatch(rawInt, TARGET_INTL_2000S - verifiedIntl.length),
    ]);
    verifiedFilipino.push(...vFil);
    verifiedIntl.push(...vInt);

    console.log(
      `   ==> [Batch ${Math.floor(i / BATCH_SIZE) + 1}/${Math.ceil(ALL_CLEAN_CHANNELS.length / BATCH_SIZE)}] ` +
        `VERIFIED Filipino 2000s/Modern: ${verifiedFilipino.length.toLocaleString()}/${TARGET_FILIPINO.toLocaleString()} | ` +
        `VERIFIED Intl 2000s: ${verifiedIntl.length.toLocaleString()}/${TARGET_INTL_2000S.toLocaleString()}`
    );
  }

  // -------------------------------------------------------------------------
  // STEP 4: Atomic SQLite Insertion of Both Verified Buckets
  // -------------------------------------------------------------------------
  const allToInsert = [
    ...verifiedFilipino.slice(0, TARGET_FILIPINO),
    ...verifiedIntl.slice(0, TARGET_INTL_2000S),
  ];

  console.log(
    `\n[Step 4] Inserting ${allToInsert.length.toLocaleString()} verified clean songs ` +
      `(${verifiedFilipino.slice(0, TARGET_FILIPINO).length.toLocaleString()} Filipino 2000s/Modern + ` +
      `${verifiedIntl.slice(0, TARGET_INTL_2000S).length.toLocaleString()} International 2000s) into SQLite...`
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
  let insertedFil = 0;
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
        if (s.bucket === 'filipino') insertedFil++;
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
  console.log(`DUAL 2000s & MODERN HARVEST COMPLETE in ${((Date.now() - t0) / 1000).toFixed(1)}s!`);
  console.log(`  + Filipino 2000s & Modern Era : +${insertedFil.toLocaleString()} songs`);
  console.log(`  + International 2000s Era     : +${insertedIntl.toLocaleString()} songs`);
  console.log(`  = Total Added                 : +${(insertedFil + insertedIntl).toLocaleString()} songs`);
  console.log(`  = New Total Songbook          : ${afterCount.toLocaleString()} songs`);
  for (const b of breakdown) {
    console.log(`    • ${b.category.padEnd(18)}: ${b.cnt.toLocaleString()}`);
  }
  console.log(`=======================================================\n`);
}

main().catch((err) => {
  console.error('2000s/Modern harvest failed:', err);
  process.exit(1);
});
