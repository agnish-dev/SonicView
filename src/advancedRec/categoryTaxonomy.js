// Universal multi-category music taxonomy and symmetric compatibility matrix.
// Classifies tracks strictly from observable title, genre, subtitle, and artist cues.
// Keeps distinct scenes and energy levels separated across all languages and genres.

export const CATEGORY_META = {
  soft_ballad: { label: 'Soft / Ballad', energy: 2, instrumental: false, allowVariants: ['unplugged', 'acoustic', 'reprise', 'live'] },
  sad_melancholy: { label: 'Sad / Melancholic', energy: 1, instrumental: false, allowVariants: ['unplugged', 'acoustic', 'reprise', 'lofi', 'lo-fi'] },
  retro_melody: { label: 'Retro / Classic Melody', energy: 2, instrumental: false, allowVariants: ['live', 'reprise', 'unplugged'] },
  folk_indie_acoustic: { label: 'Indie / Acoustic', energy: 2, instrumental: false, allowVariants: ['unplugged', 'acoustic', 'live'] },
  rnb_soul: { label: 'R&B / Soul', energy: 2, instrumental: false, allowVariants: ['live', 'acoustic', 'unplugged'] },
  sufi_ghazal: { label: 'Sufi / Ghazal', energy: 2, instrumental: false, allowVariants: ['live', 'unplugged', 'reprise'] },
  devotional: { label: 'Devotional', energy: 1, instrumental: false, allowVariants: ['live', 'acoustic'] },
  classical: { label: 'Classical / Score', energy: 1, instrumental: true, allowVariants: ['live', 'instrumental', 'acoustic'] },
  jazz_blues: { label: 'Jazz / Blues', energy: 2, instrumental: true, allowVariants: ['live', 'instrumental', 'acoustic'] },
  lofi_ambient: { label: 'Lo-Fi / Ambient', energy: 1, instrumental: true, allowVariants: ['lofi', 'lo-fi', 'instrumental', 'slowed'] },
  pop_mainstream: { label: 'Pop', energy: 3, instrumental: false, allowVariants: ['acoustic', 'live', 'remix'] },
  alt_rock: { label: 'Alt / Indie Rock', energy: 3, instrumental: false, allowVariants: ['live', 'unplugged', 'acoustic'] },
  metal_hard_rock: { label: 'Rock / Metal', energy: 5, instrumental: false, allowVariants: ['live'] },
  afrobeats_latin: { label: 'Afro / Latin', energy: 4, instrumental: false, allowVariants: ['remix', 'live'] },
  party_dance: { label: 'Party / Dance', energy: 4, instrumental: false, allowVariants: ['remix', 'live', 'mix'] },
  electronic_edm: { label: 'Electronic / EDM', energy: 4, instrumental: true, allowVariants: ['remix', 'live', 'mix'] },
  hiphop_rap: { label: 'Hip-Hop / Rap', energy: 4, instrumental: false, allowVariants: ['remix', 'live'] },
  phonk_hard: { label: 'Phonk / Hard Bass', energy: 5, instrumental: true, allowVariants: ['remix', 'slowed', 'edit'] },
  unknown: { label: 'Mixed', energy: 3, instrumental: false, allowVariants: [] },
};

// Explicit symmetric compatibility scores (0..1).
// Any unlisted pair of two known categories defaults to 0.0 (incompatible).
const RAW_COMPAT_PAIRS = [
  // Calm / Melodic / Emotional cluster
  ['soft_ballad', 'sad_melancholy', 0.86],
  ['soft_ballad', 'folk_indie_acoustic', 0.82],
  ['soft_ballad', 'retro_melody', 0.74],
  ['soft_ballad', 'rnb_soul', 0.72],
  ['soft_ballad', 'lofi_ambient', 0.56],
  ['soft_ballad', 'jazz_blues', 0.54],
  ['soft_ballad', 'sufi_ghazal', 0.58],
  ['soft_ballad', 'classical', 0.48],
  ['soft_ballad', 'pop_mainstream', 0.40],

  ['sad_melancholy', 'folk_indie_acoustic', 0.78],
  ['sad_melancholy', 'lofi_ambient', 0.70],
  ['sad_melancholy', 'retro_melody', 0.64],
  ['sad_melancholy', 'rnb_soul', 0.62],
  ['sad_melancholy', 'sufi_ghazal', 0.56],
  ['sad_melancholy', 'classical', 0.52],
  ['sad_melancholy', 'jazz_blues', 0.46],
  ['sad_melancholy', 'alt_rock', 0.42],

  ['retro_melody', 'folk_indie_acoustic', 0.56],
  ['retro_melody', 'sufi_ghazal', 0.64],
  ['retro_melody', 'devotional', 0.40],
  ['retro_melody', 'jazz_blues', 0.54],
  ['retro_melody', 'classical', 0.46],
  ['retro_melody', 'rnb_soul', 0.44],

  ['folk_indie_acoustic', 'rnb_soul', 0.60],
  ['folk_indie_acoustic', 'jazz_blues', 0.60],
  ['folk_indie_acoustic', 'lofi_ambient', 0.56],
  ['folk_indie_acoustic', 'alt_rock', 0.64],
  ['folk_indie_acoustic', 'pop_mainstream', 0.46],
  ['folk_indie_acoustic', 'sufi_ghazal', 0.44],
  ['folk_indie_acoustic', 'classical', 0.42],

  ['rnb_soul', 'jazz_blues', 0.72],
  ['rnb_soul', 'lofi_ambient', 0.58],
  ['rnb_soul', 'pop_mainstream', 0.54],
  ['rnb_soul', 'afrobeats_latin', 0.48],
  ['rnb_soul', 'hiphop_rap', 0.36],

  // Spiritual / Classical / Instrumental
  ['sufi_ghazal', 'devotional', 0.54],
  ['sufi_ghazal', 'classical', 0.64],
  ['sufi_ghazal', 'jazz_blues', 0.40],
  ['sufi_ghazal', 'lofi_ambient', 0.42],

  ['devotional', 'classical', 0.66],

  ['classical', 'jazz_blues', 0.68],
  ['classical', 'lofi_ambient', 0.68],

  ['jazz_blues', 'lofi_ambient', 0.70],

  // Rock / Metal
  ['alt_rock', 'metal_hard_rock', 0.80],
  ['alt_rock', 'pop_mainstream', 0.48],

  ['metal_hard_rock', 'phonk_hard', 0.56],

  // Rhythmic / High-energy / Urban
  ['hiphop_rap', 'party_dance', 0.64],
  ['hiphop_rap', 'afrobeats_latin', 0.60],
  ['hiphop_rap', 'phonk_hard', 0.58],
  ['hiphop_rap', 'electronic_edm', 0.48],
  ['hiphop_rap', 'pop_mainstream', 0.36],

  ['phonk_hard', 'electronic_edm', 0.74],
  ['phonk_hard', 'party_dance', 0.52],

  ['electronic_edm', 'party_dance', 0.82],
  ['electronic_edm', 'afrobeats_latin', 0.62],
  ['electronic_edm', 'pop_mainstream', 0.58],

  ['party_dance', 'afrobeats_latin', 0.78],
  ['party_dance', 'pop_mainstream', 0.70],

  ['afrobeats_latin', 'pop_mainstream', 0.64],
];

const COMPAT_MAP = new Map();
for (const [a, b, score] of RAW_COMPAT_PAIRS) {
  COMPAT_MAP.set(`${a}|${b}`, score);
  COMPAT_MAP.set(`${b}|${a}`, score);
}

// 1. Explicit track-level format/genre/mood cues (checked FIRST on title + genre + subtitle).
// High precision: ensures a versatile singer's party song isn't labeled soft_ballad or vice versa.
const TITLE_EXPLICIT_RULES = [
  {
    category: 'devotional',
    re: /\b(bhajan|aarti|chalisa|mantra|stotra|kirtan|devotional|shabad|gurbani|naat|hamd|vandana|bhakti|ashtakam|suprabhatam|stotram|hanuman chalisa|shiv tandav|ram siya|jai shri ram|hare krishna|om namah|gayatri mantra|durga|ganesh|sai baba|krishna bhajan|mata rani|govinda)\b/i,
  },
  {
    category: 'sufi_ghazal',
    re: /\b(qawwali|ghazal|sufi|kalam|sufiana|maula|tajdar|afreen|kun faya|nit khair|dama dam|ranjish|hothon se|chupke chupke|jhuki jhuki|tumko dekha)\b/i,
  },
  {
    category: 'phonk_hard',
    re: /\b(phonk|drift phonk|cowbell|brazilian funk|montagem|hardstyle|bass boosted|gym phonk|aggressive phonk)\b/i,
  },
  {
    category: 'lofi_ambient',
    re: /\b(lo-?fi|chillhop|study beats|ambient|sleep music|meditation|rain sounds|binaural|deep focus|relaxing piano|night ambience|chill beats)\b/i,
  },
  {
    category: 'classical',
    re: /\b(raga|raag|classical|orchestra|symphony|sonata|concerto|nocturne|carnatic|hindustani|sitar|bansuri|flute instrumental|piano solo|violin solo|cello|film score|main theme|instrumental suite|bandish|thumri|alap)\b/i,
  },
  {
    category: 'jazz_blues',
    re: /\b(jazz|blues|bebop|swing|bossa nova|saxophone|trumpet solo|smooth jazz|late night jazz|jazz trio)\b/i,
  },
  {
    category: 'hiphop_rap',
    re: /\b(hip-?hop|rap|trap|drill|boom\s*bap|freestyle|cypher|diss track|gangsta|barz|spitting|dhh|desi hip hop|gully|grime|uk drill|memphis rap|808s?|pluggn?b|rage beat)\b/i,
  },
  {
    category: 'metal_hard_rock',
    re: /\b(heavy metal|death metal|thrash|metalcore|nu-?metal|hardcore punk|punk rock|grunge|hard rock|guitar shred|metal)\b/i,
  },
  {
    category: 'electronic_edm',
    re: /\b(edm|house music|deep house|tech house|techno|trance|dubstep|drum and bass|dnb|progressive house|future bass|synthwave|retrowave|outrun|club mix|festival mix|electro)\b/i,
  },
  {
    category: 'party_dance',
    re: /\b(party|dance floor|club banger|dhol|bhangra|item song|dj song|dj remix|wedding dance|sangeet|garba|dandiya|nach|naach|balle|shava|twerk|banger|hype|workout|gym anthem|badtameez|nashe si|dilliwali|bala|zingaat|kala chashma|kar gayi chull|london thumakda|chammak challo|lungi dance|muqabala|ghungroo|jumme ki|swaggy|hookah bar|desi boyz|let'?s nacho|abhi toh party|chittiyaan kalaiyaan|patola|nacho|naatu naatu|kuthu|mass bgm|disco|boogie)\b/i,
  },
  {
    category: 'afrobeats_latin',
    re: /\b(afrobeats?|afropop|amapiano|reggaeton|bachata|cumbia|salsa|dancehall|merengue|dembow|funk carioca|latin pop)\b/i,
  },
  {
    category: 'sad_melancholy',
    re: /\b(sad song|sad version|heartbreak|heartbroken|broken heart|breakup|melanchol|slowcore|lonely|judaai|dard|alvida|tujhe bhula|channa mereya|agar tum saath|bedardeya|hamari adhuri|phir bhi tumko|tadap|bewafa|aansu|tanha|khamoshi|gham|bhula dena|jag soona|toota|yaad teri|kyun main jaagoon|mann mera|milne hai mujhse|phir le aaya|kabira|zaroorat|empathy|grief|grieving|tears|crying|miss you)\b/i,
  },
  {
    category: 'soft_ballad',
    re: /\b(soft|ballad|melody|romantic|love song|lullaby|acoustic ballad|piano ballad|soothing|gentle|tender|calm|peaceful|serenade|unplugged|intimate|barbaad|saiyaara|tum hi ho|kesariya|shayad|baarishein|apna bana le|ve kamleya|raataan lambiyan|tera ban jaunga|pehli nazar|tujh mein rab|raabta|hawayein|samjhawan|janam janam|enna sona|jeene laga|terebin|tere bina|humsafar|pal pal dil|khairiyat|subhanallah|zaalima|itni si baat|tu jaane na|phir mohabbat|ae dil hai mushkil|bekhayali|tujhe kitna chahne|tu hai kahan|heeriye|satranga|o maahi|husn|jo tum mere ho|saajna|bulleya|kaun tujhe|tera hone laga|maahi ve|pee loon|sunn raha|banjaara|sanam re|bolna|nazm nazm|naina|rasiya|dil diyan gallan|jeena jeena|pashmina|ik tara|meherbaan|dooba dooba|saibo|tu mile|khuda jaane|ishq wala love|all of me|perfect|say you won'?t let go|someone like you|let her go|fix you|the night we met|until i found you|my love mine|glimpse of us|birds of a feather|ocean eyes|falling in love|make you feel my love|a thousand years|thinking out loud|photograph|stay with me|like i'?m gonna lose you|shallow)\b/i,
  },
  {
    category: 'folk_indie_acoustic',
    re: /\b(indie|acoustic|folk|singer-?songwriter|unplugged|coke studio|mtv unplugged|country|bluegrass|fingerpicking|bedroom pop|dream pop|campfire)\b/i,
  },
  {
    category: 'rnb_soul',
    re: /\b(r&b|rnb|neo-?soul|soulful|motown|gospel soul|quiet storm|smooth groove|slow jam)\b/i,
  },
  {
    category: 'alt_rock',
    re: /\b(alt(?:ernative)? rock|indie rock|post-?rock|shoegaze|pop punk|rock ballad|soft rock|classic rock|rock anthem)\b/i,
  },
  {
    category: 'retro_melody',
    re: /\b(90s|80s|70s|60s|old hindi|evergreen|golden oldies|retro|purane gaane|classic melody|vintage|nostalgic)\b/i,
  },
];

// 2. Signature artist rules (checked strictly on track.artist to avoid title collisions like "King of My Heart").
const ARTIST_CATEGORY_RULES = [
  {
    category: 'devotional',
    re: /\b(anup jalota|gulshan kumar|hari om sharan|lakhbir singh|jaya kishori|maithili thakur|hansraj raghuwanshi|rasraj ji|b praak devotional|t-series bhakti)\b/i,
  },
  {
    category: 'sufi_ghazal',
    re: /\b(nusrat fateh ali|rahat fateh ali|abida parveen|farida khanum|mehdi hassan|ghulam ali|jagjit singh|chitra singh|pankaj udhas|talat aziz|ali sethi|kailash kher|wadali brothers|nooran sisters|satinder sartaaj|sajjad ali|kaifi khalil|shafqat amanat|rekha bhardwaj)\b/i,
  },
  {
    category: 'classical',
    re: /\b(pandit|ustad|zakir hussain|ravi shankar|hariprasad chaurasia|shivkumar sharma|bismillah khan|bhimsen joshi|aruna sairam|subbulakshmi|bombay jayashri|ludovico einaudi|yiruma|max richter|joe hisaishi|hans zimmer|chopin|mozart|beethoven|bach|vivaldi|tchaikovsky|debussy|olafur arnalds|nils frahm)\b/i,
  },
  {
    category: 'jazz_blues',
    re: /\b(miles davis|john coltrane|bill evans|chet baker|ella fitzgerald|nina simone|louis armstrong|frank sinatra|norah jones|kamasi washington|dave brubeck|herbie hancock|stan getz|sarah vaughan|b\.?\s*b\.?\s*king|eric clapton|john mayer trio|robert glasper)\b/i,
  },
  {
    category: 'lofi_ambient',
    re: /\b(lofi girl|chilledcow|potsu|shiloh dynasty|idealism|kudasai|jinsang|tomppabeats|kupla|saib|nujabes|tycho|brian eno|boards of canada|aphex twin ambient|hammock|stars of the lid)\b/i,
  },
  {
    category: 'phonk_hard',
    re: /\b(dvrst|kordhell|hensonn|playamane|moon deity|kslv|interworld|sxmpra|ghostface playa|freddie dredd|haarper|pharmacist|mupp)\b/i,
  },
  {
    category: 'electronic_edm',
    re: /\b(david guetta|calvin harris|martin garrix|avicii|fred again|disclosure|bicep|kaytranada|deadmau5|skrillex|daft punk|tiesto|armin van buuren|alan walker|marshmello|kygo|zedd|illenium|flume|odesza|rufus du sol|ben bohmer|kavinsky|fm-84|the midnight|timecop1983|carpenter brut|gunship|home|trevor something|dj snake|dipl[o]?|alesso|hardwell|kshmr|nucleya|ritviz)\b/i,
  },
  {
    category: 'hiphop_rap',
    re: /\b(kr\$na|krsna|seedhe maut|divine|raftaar|emiway|mc stan|karma|talha anjum|talhah yunus|young stunners|dino james|badshah|yo yo honey singh|honey singh|paradox|mc square|bohemia|naezy|yashraj|hanumankind|fotty seven|bali|bantai|muhfaad|brodha v|prabh deep|dhanji|sidhu moose\s?wala|moosewala|karan aujla|shubh|ikky|eminem|kendrick lamar|kendrick|kanye west|j\.?\s*cole|travis scott|21 savage|metro boomin|playboi carti|future|lil wayne|lil uzi|lil baby|young thug|gunna|migos|a\$ap rocky|asap rocky|tyler,? the creator|snoop dogg|50 cent|2pac|tupac|notorious b\.?i\.?g|biggie|jay-?z|nicki minaj|cardi b|megan thee stallion|ice spice|central cee|stormzy|skepta|pop smoke|juice wrld|xxxtentacion|joyner lucas|logic|jack harlow|don toliver|yeat|ken carson|offset|quavo|takeoff|dr\.? dre|ice cube|eazy-e|wu-tang)\b/i,
  },
  {
    category: 'hiphop_rap',
    // Short exact artist names matched strictly as full artist tokens
    re: /(?:^|[,&/|×]\s*)(king|nas|nf|dave|drake|tyga|logic|russ|yg)(?:\s*[,&/|×]|$)/i,
  },
  {
    category: 'metal_hard_rock',
    re: /\b(metallica|iron maiden|slayer|megadeth|pantera|slipknot|korn|system of a down|rammstein|avenged sevenfold|black sabbath|judas priest|bring me the horizon|lamb of god|bloodywood|disturbed|deftones|rage against the machine|ac\/dc|motorhead|tool)\b/i,
  },
  {
    category: 'alt_rock',
    re: /\b(linkin park|arctic monkeys|radiohead|nirvana|green day|foo fighters|pink floyd|the strokes|tame impala|the local train|parikrama|motherjane|indian ocean|imagine dragons|red hot chili peppers|oasis|muse|fall out boy|my chemical romance|paramore|twenty one pilots|the killers|the neighbourhood|blur|keane|gorillaz|queens of the stone age)\b/i,
  },
  {
    category: 'afrobeats_latin',
    re: /\b(burna boy|wizkid|tems|rema|davido|asake|omah lay|ckay|ayra starr|bad bunny|karol g|rosalia|daddy yankee|rauw alejandro|feid|j balvin|shakira|maluma|luis fonsi|peso pluma|anitta|ozuna|nicky jam)\b/i,
  },
  {
    category: 'rnb_soul',
    re: /\b(frank ocean|daniel caesar|h\.e\.r\.?|sza|steve lacy|giveon|leon bridges|khruangbin|brent faiyaz|bryson tiller|summer walker|kehlani|khalid|anderson \.paak|d'angelo|alicia keys|john legend|solange|erykah badu|jorja smith|snoh aalegra|sampha|blood orange|lucky daye|sir)\b/i,
  },
  {
    category: 'folk_indie_acoustic',
    re: /\b(anuv jain|prateek kuhad|aditya rikhari|rahgir|vilen|bharat chauhan|lucky ali|jasleen royal|papon|mitraz|maanu|the yellow diary|when chai met toast|oaff|savera|john mayer|bon iver|vance joy|passenger|the lumineers|kodaline|james blunt|sufjan stevens|phoebe bridgers|boy pablo|clairo|men i trust|rex orange county|mac demarco|wallows|cigarettes after sex|beach house|lord huron|mitski|stephen sanchez|joji|hozier|noah kahan|gracie abrams|beabadoobee|faye webster|laufey)\b/i,
  },
  {
    category: 'retro_melody',
    re: /\b(kishore kumar|lata mangeshkar|asha bhosle|mohammed rafi|mukesh|kumar sanu|udit narayan|alka yagnik|anuradha paudwal|kavita krishnamurthy|sadhana sargam|abhi?jeet bhattacharya|abhijeet|s\.?\s*p\.?\s*balasubrahmanyam|ilaiyaraaja|r\.?\s*d\.?\s*burman|s\.?\s*d\.?\s*burman|nadeem-?shravan|jatin-?lalit|anand-?milind|laxmikant-?pyarelal|manna dey|hemant kumar|talat mahmood|geeta dutt|yesudas|p\.?\s*susheela)\b/i,
  },
  {
    category: 'soft_ballad',
    re: /\b(arijit singh|jubin nautiyal|the rish|faheem abdullah|arslan nizami|shreya ghoshal|atif aslam|sonu nigam|darshan raval|armaan malik|vishal mishra|mohit chauhan|javed ali|shaan|palak muchhal|asees kaur|tulsi kumar|mithoon|sachin-?jigar|pritam|rochak kohli|amaal mallik|tanishk bagchi|sachet-?parampara|sachet tandon|parampara tandon|stebin ben|akhil|gajendra verma|harshdeep kaur|jonita gandhi|shilpa rao|neeti mohan|monali thakur|anupam roy|lagnajita|sid sriram|harris jayaraj|yuvan shankar|a\.?\s*r\.?\s*rahman|ar rahman|shankar mahadevan|hariharan|k\.?\s*s\.?\s*chithra|chinmayi|haricharan|karthik|pradeep kumar|vineeth sreenivasan|hesam|ed sheeran|adele|sam smith|lewis capaldi|calum scott|james arthur|dean lewis|coldplay|fujii kaze|mariya takeuchi)\b/i,
  },
  {
    category: 'pop_mainstream',
    re: /\b(taylor swift|dua lipa|harry styles|billie eilish|olivia rodrigo|ariana grande|sabrina carpenter|katy perry|bruno mars|the weeknd|justin bieber|shawn mendes|selena gomez|charlie puth|miley cyrus|lady gaga|rihanna|beyonce|doja cat|camila cabello|bts|blackpink|newjeans|twice|stray kids|seventeen|aespa|le sserafim|illit|jungkook|jimin|taeyeon|yoasobi|ado|kenshi yonezu|vaundy|neha kakkar|dhvani bhanushali|sunidhi chauhan|guru randhawa|hardy sandhu|harrdy sandhu|diljit dosanjh|ap dhillon|gurinder gill|talwiinder|harnoor|arjan dhillon|anirudh ravichander|devi sri prasad|thaman)\b/i,
  },
];

// Genre text hint from explicit track.genre property (used if already tagged, e.g., soundbank/playlist)
const GENRE_FIELD_RULES = [
  { category: 'phonk_hard', re: /\b(phonk)\b/i },
  { category: 'hiphop_rap', re: /\b(hip-?hop|rap|trap|drill|grime)\b/i },
  { category: 'electronic_edm', re: /\b(electronic|edm|synthwave|house|techno|trance|dubstep|dnb)\b/i },
  { category: 'party_dance', re: /\b(dance|club|party|bhangra|punjabi)\b/i },
  { category: 'afrobeats_latin', re: /\b(afro|latin|reggaeton|salsa|bachata)\b/i },
  { category: 'metal_hard_rock', re: /\b(metal|hard rock|punk|grunge)\b/i },
  { category: 'alt_rock', re: /\b(rock|alt)\b/i },
  { category: 'rnb_soul', re: /\b(r&b|rnb|soul|neo-?soul)\b/i },
  { category: 'lofi_ambient', re: /\b(lo-?fi|ambient|chillhop)\b/i },
  { category: 'jazz_blues', re: /\b(jazz|blues|bossa)\b/i },
  { category: 'classical', re: /\b(classical|orchestra|score)\b/i },
  { category: 'devotional', re: /\b(devotional|bhajan|gospel)\b/i },
  { category: 'sufi_ghazal', re: /\b(sufi|ghazal|qawwali)\b/i },
  { category: 'sad_melancholy', re: /\b(melanchol|sad)\b/i },
  { category: 'soft_ballad', re: /\b(ballad|romantic|melodic|desi melodic)\b/i },
  { category: 'folk_indie_acoustic', re: /\b(indie|acoustic|folk|dream pop|city pop)\b/i },
  { category: 'pop_mainstream', re: /\b(pop|k-?pop|j-?pop)\b/i },
];

// Energy adjustment modifiers when title explicitly flips the mood of an otherwise versatile artist
const SOFT_TITLE_CUE_RE = /\b(acoustic|unplugged|ballad|soft|piano version|slow|stripped|lullaby|reprise|sad|heartbreak|dard|judaai|alvida|tujhe bhula|baarishein|channa mereya|tum hi|kabira|shayad|kesariya|barbaad|saiyaara|husn|with you|love song|love story|ishq|humsafar|naina|khairiyat|raabta|samjhawan|apna bana|terebin|tere bina|intimate|gentle)\b/i;
const HIGH_ENERGY_TITLE_CUE_RE = /\b(rap|trap|drill|cypher|freestyle|diss|party|club|dj|remix|dance|banger|hype|bass|808|bhangra|dhol|nach|naach|workout|gym|hard|phonk|dubstep|edm|techno|house)\b/i;

export function getCategoryLabel(category) {
  return CATEGORY_META[category]?.label || 'Mixed';
}

export function getCategoryMeta(category) {
  return CATEGORY_META[category] || CATEGORY_META.unknown;
}

/**
 * Classifies a track across 18 distinct genre/mood categories using
 * title/genre/subtitle cues first, then strict artist-field rules.
 * Returns { category, confidence, energy, label, isInstrumental, allowVariants }.
 */
export function classifyTrackCategory(track) {
  if (!track) {
    return {
      category: 'unknown',
      confidence: 0,
      energy: 3,
      label: 'Mixed',
      isInstrumental: false,
      allowVariants: [],
    };
  }

  const titlePart = String(track.title || '');
  const subtitlePart = String(track.rawSubtitle || '');
  const genrePart = String(track.genre || '').replace(/^(recommended|curated|unknown)$/i, '');
  const artistPart = String(track.artist || '').replace(/\s*-\s*topic$/i, '');

  const contentText = `${titlePart} ${subtitlePart} ${genrePart}`;

  let category = 'unknown';
  let confidence = 0;

  // 1. Explicit track-level cues (highest precision — overrides versatile artist defaults)
  for (const rule of TITLE_EXPLICIT_RULES) {
    if (rule.re.test(contentText)) {
      category = rule.category;
      confidence = 0.92;
      break;
    }
  }

  // 2. Explicit genre field (for curated/soundbank/tagged tracks)
  if (category === 'unknown' && genrePart) {
    for (const rule of GENRE_FIELD_RULES) {
      if (rule.re.test(genrePart)) {
        category = rule.category;
        confidence = 0.78;
        break;
      }
    }
  }

  // 3. Strict artist-field rules (never tested against song title)
  if (category === 'unknown' && artistPart) {
    for (const rule of ARTIST_CATEGORY_RULES) {
      if (rule.re.test(artistPart)) {
        category = rule.category;
        confidence = 0.74;
        break;
      }
    }
  }

  // 4. Special override: if artist rule picked high-energy/hiphop/pop but title clearly says soft/acoustic/sad,
  // re-route to soft_ballad/sad_melancholy/folk_indie_acoustic (and vice versa).
  if (category === 'unknown' && titlePart) {
    if (HIGH_ENERGY_TITLE_CUE_RE.test(titlePart)) {
      category = 'party_dance';
      confidence = 0.65;
    } else if (SOFT_TITLE_CUE_RE.test(titlePart)) {
      category = 'soft_ballad';
      confidence = 0.65;
    }
  } else if (
    (category === 'pop_mainstream' || category === 'hiphop_rap') &&
    SOFT_TITLE_CUE_RE.test(titlePart) &&
    !HIGH_ENERGY_TITLE_CUE_RE.test(titlePart)
  ) {
    // Versatile pop/urban singers releasing an acoustic/soft ballad (e.g., "With You", "Perfect", "Unplugged")
    category = /\b(acoustic|unplugged|stripped)\b/i.test(titlePart) ? 'folk_indie_acoustic' : 'soft_ballad';
    confidence = 0.72;
  }

  // 5. Fallback to explicit track numeric energy when provided (0..100)
  const meta = getCategoryMeta(category);
  let energy = meta.energy;
  if (typeof track.energy === 'number' && Number.isFinite(track.energy)) {
    const eNorm = track.energy > 1 ? track.energy : track.energy * 100;
    energy = Math.max(1, Math.min(5, Math.round(eNorm / 20)));
    if (category === 'unknown') {
      if (energy <= 1) category = 'lofi_ambient';
      else if (energy === 2) category = 'soft_ballad';
      else if (energy === 3) category = 'pop_mainstream';
      else category = 'party_dance';
      confidence = 0.55;
    }
  }

  const finalMeta = getCategoryMeta(category);
  return {
    category,
    confidence,
    energy,
    label: finalMeta.label,
    isInstrumental: finalMeta.instrumental,
    allowVariants: finalMeta.allowVariants,
  };
}

/**
 * Symmetric compatibility score between two category IDs:
 * - 1.0: exact same category
 * - 0.36..0.86: compatible adjacent categories
 * - 0.55: when either side is 'unknown' (neutral — never unfairly blocks unlabelled tracks)
 * - 0.0: incompatible clash (e.g., soft_ballad vs hiphop_rap, devotional vs party_dance, classical vs metal)
 */
export function getCategoryCompatibility(catA, catB) {
  if (!catA || !catB || catA === 'unknown' || catB === 'unknown') return 0.55;
  if (catA === catB) return 1.0;
  return COMPAT_MAP.get(`${catA}|${catB}`) ?? 0.0;
}

/**
 * Returns true if two tracks strongly belong to incompatible music categories.
 */
export function areCategoriesIncompatible(catA, catB) {
  if (!catA || !catB || catA === 'unknown' || catB === 'unknown') return false;
  if (catA === catB) return false;
  return (COMPAT_MAP.get(`${catA}|${catB}`) ?? 0.0) === 0.0;
}

/**
 * Energy distance check (0..4) for smooth flow & preventing jarring mood jumps.
 */
export function getEnergyGap(energyA, energyB) {
  const a = typeof energyA === 'number' ? energyA : 3;
  const b = typeof energyB === 'number' ? energyB : 3;
  return Math.abs(a - b);
}
