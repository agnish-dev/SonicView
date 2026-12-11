// src/utils/dnaAnalyzer.js
// Client-side Universal Music DNA Synthesizer & Acoustic Feature Extractor (Zero Server Dependency)

function simpleHash(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

const LANGUAGE_RULES = [
  { lang: 'Tamil', script: /[\u0B80-\u0BFF]/, cues: /\b(anirudh|a\.r\.?\s*rahman|ar rahman|yuvan|harris jayaraj|sid sriram|ilaiyaraaja|santhosh narayanan|gv prakash|dhanush|vijay sethupathi|hiphop tamizha|pradeep kumar|tamil)\b/i },
  { lang: 'South Indian', script: /[\u0C00-\u0C7F\u0D00-\u0D7F\u0C80-\u0CFF]/, cues: /\b(thaman|devi sri prasad|dsp|mm keeravani|hesam|vineeth sreenivasan|vijay prakash|sanjith hegde|raghu dixit|telugu|malayalam|kannada|tollywood|mollywood|sandalwood)\b/i },
  { lang: 'Marathi', script: null, cues: /\b(ajay-atul|ajay atul|avadhoot gupte|vaishali samant|belapur|zingaat|sairat|natrang|ved lavalay|marathi|lavani|abhang|bhavgeet)\b/i },
  { lang: 'Gujarati', script: /[\u0A80-\u0AFF]/, cues: /\b(kirtidan gadhvi|aditya gadhvi|kinjal dave|jignesh kaviraj|geeta rabari|gujarati|garba|dandiya|sugam)\b/i },
  { lang: 'Bhojpuri', script: null, cues: /\b(khesari lal|pawan singh|dinesh lal|nirahua|manoj tiwari|kalpana patowary|shilpi raj|pramod premi|bhojpuri)\b/i },
  { lang: 'Odia', script: /[\u0B00-\u0B7F]/, cues: /\b(humane sagar|aseema panda|akshaya mohanty|mantu chhuria|odia|oriya|sambalpuri)\b/i },
  { lang: 'Bengali', script: /[\u0980-\u09FF]/, cues: /\b(anupam roy|fossils|rupam islam|arnab|kabir suman|nachiketa|lagnajita|iman chakraborty|rabindra sangeet|bangla|bengali|bhalobasha|tomake|prithibi)\b/i },
  { lang: 'Punjabi', script: /[\u0A00-\u0A7F]/, cues: /\b(diljit|sidhu|moosewala|ap dhillon|karan aujla|shubh|talwiinder|harnoor|guru randhawa|amrinder gill|satinder sartaaj|nimrat khaira|bohemia|jazzy b|gippy grewal|babbu maan|punjabi|bhangra|jatt|sohniye|mahi|mutiyare)\b/i },
  { lang: 'Urdu / Sufi', script: null, cues: /\b(nusrat fateh|rahat fateh|abida parveen|farida khanum|mehdi hassan|ghulam ali|coke studio|ali sethi|atiff|afreen|tajdar|pasoori|ranjish|kaifi khalil|shafqat amanat|noor jehan|qawwali|ghazal|sufi)\b/i },
  { lang: 'Hindi', script: /[\u0900-\u097F]/, cues: /\b(arijit|pritam|shreya|kishore|lata|asha bhosle|mohammed rafi|mukesh|armaan|badshah|kumar sanu|alka|udit|neha kakkar|jubin|atif aslam|sonu nigam|bollywood|hindi|desi|shashwat sachdev|sachin-jigar|sachin jigar|vishal mishra|vishal-shekhar|amit trivedi|mithoon|sachet|parampara|anuv jain|prateek kuhad|aditya rikhari|aditya a|rahgir|vilen|mohit chauhan|kk|javed ali|b praak|tanishk|amaal|rochak|darshan|the local train|jasleen royal|papon|lucky ali|rekha bhardwaj|kailash kher|sunidhi|mitraz|maanu|annural|akhil|jagjit singh|hariharan|kavita krishnamurthy|palak muchhal|asees kaur|dhurandhar|shararat|baarishein|aasmaan|chaand|fitoor|dooriyan|ishq|pyaar|dil|mohabbat|zindagi|humsafar|naina|sanam|khwab|bewafa|kabira|kesariya|shayad|dekhle|aake|akhiyaan|kahani|suno|khaab|jhol|meri jaan|apna bana|bhajan|aarti|chalisa)\b/i },
  { lang: 'K-Pop', script: /[\uAC00-\uD7AF\u1100-\u11FF]/, cues: /\b(bts|blackpink|stray kids|newjeans|twice|seventeen|aespa|le sserafim|illit|jungkook|jimin|taeyeon|exo|nct|red velvet|enhypen|iu|g-dragon|k-pop|k-r&b|korean)\b/i },
  { lang: 'Japanese', script: /[\u3040-\u309F\u30A0-\u30FF]/, cues: /\b(yoasobi|fujii kaze|kenshi yonezu|ado|lisa|aimer|radwimps|vaundy|mariya takeuchi|miki matsubara|tatsuro yamashita|tomoko aran|yasuha|nujabes|joe hisaishi|j-pop|city pop|anime|ost)\b/i },
  { lang: 'Mandarin / CJK', script: /[\u4E00-\u9FFF]/, cues: /\b(jay chou|jj lin|eason chan|teresa teng|eric chou|c-pop|mandopop|cantopop)\b/i },
  { lang: 'Thai', script: /[\u0E00-\u0E7F]/, cues: /\b(t-pop|thai pop|bodyslam|tilly birds|three man down|bowkylion)\b/i },
  { lang: 'Russian / Cyrillic', script: /[\u0400-\u04FF]/, cues: /\b(molchat doma|kino|viktor tsoi|miyagi|ic3peak|morgenshtern|zemfira)\b/i },
  { lang: 'Turkish', script: /[ğşçıİ]/i, cues: /\b(tarkan|sezen aksu|mabel matiz|duman|baris manco|sagopa|ceza|semicenk|turkish|anatolian rock)\b/i },
  { lang: 'Arabic', script: /[\u0600-\u06FF\u0750-\u077F]/, cues: /\b(amr diab|nancy ajram|fairuz|umm kulthum|elissa|sherine|tamer hosny|cairokee|saad lamjarred|arabic|habibi)\b/i },
  { lang: 'French', script: null, cues: /\b(indila|stromae|daft punk|aya nakamura|edith piaf|zaz|angele|francis cabrel|chanson|french touch|dernier|alors on danse)\b/i },
  { lang: 'Spanish / Latin', script: null, cues: /\b(bad bunny|peso pluma|karol g|rosalia|daddy yankee|rauw alejandro|feid|j balvin|shakira|maluma|luis fonsi|reggaeton|bachata|cumbia|salsa|latin|bossa nova|funk carioca|anitta|alok)\b/i },
  { lang: 'English', script: null, cues: /\b(coldplay|taylor swift|ed sheeran|the weeknd|drake|billie eilish|arctic monkeys|radiohead|nirvana|metallica|pink floyd|beatles|queen|miles davis|john coltrane|louis armstrong|nina simone|david guetta|calvin harris|avicii|fred again|disclosure|bicep|eminem|kendrick|frank ocean|daniel caesar|harry styles|adele|katy perry|imagine dragons|tom odell|keane|james blunt|kodaline|kate bush|m83|fm-84|timecop1983|beethoven|mozart|chopin|hans zimmer|ludovico|don't|can't|won't|i'm|you're|your|this|that|running|night|city|hill|somewhere|another|someone|beautiful|paradise|yellow|demons|creep|love song|blue train|tonight|yesterday|goodbye|forever|together|waiting|falling|dreaming|alone)\b/i }
];

const GENRE_PROFILES = [
  {
    category: 'classical',
    pattern: /\b(raga|raag|classical|orchestra|symphony|sonata|concerto|chopin|mozart|beethoven|bach|vivaldi|carnatic|hindustani|sitar|bansuri|violin|piano solo|cello|pandit|ustad|zakir hussain|ravi shankar|hariprasad|shivkumar|aruna sairam|subbulakshmi|joe hisaishi|ludovico|yiruma|max richter|hans zimmer|film score|soundtrack)\b/i,
    mood: 'Classical & Orchestral',
    energy: 0.44, valence: 0.50, dance: 0.24, bpm: 78, instr: 0.84,
    tags: ['Classical', 'Instrumental', 'Acoustic Craft'],
    allowVariants: ['live', 'instrumental', 'acoustic']
  },
  {
    category: 'devotional_sufi',
    pattern: /\b(bhajan|aarti|chalisa|mantra|stotra|kirtan|devotional|qawwali|sufi|shabad|gurbani|naat|hamd|vandana|nusrat fateh|abida parveen|jagjit singh|anup jalota|hariharan|kailash kher|hanuman|shiv|krishna|ram siya|maula|tajdar)\b/i,
    mood: 'Spiritual & Soulful',
    energy: 0.48, valence: 0.64, dance: 0.36, bpm: 84, instr: 0.14,
    tags: ['Spiritual', 'Sufi / Devotional', 'Traditional'],
    allowVariants: ['live', 'unplugged', 'reprise']
  },
  {
    category: 'jazz_blues',
    pattern: /\b(jazz|blues|bebop|swing|bossa|saxophone|trumpet|miles davis|coltrane|bill evans|chet baker|ella fitzgerald|nina simone|louis armstrong|frank sinatra|norah jones|kamasi|blue train|kind of blue)\b/i,
    mood: 'Warm Jazz & Groove',
    energy: 0.50, valence: 0.60, dance: 0.52, bpm: 96, instr: 0.46,
    tags: ['Jazz', 'Blues', 'Improvisation'],
    allowVariants: ['live', 'instrumental', 'acoustic']
  },
  {
    category: 'electronic_edm',
    pattern: /\b(edm|house|techno|trance|dubstep|dnb|drum and bass|hardstyle|electro|progressive|synthwave|retrowave|phonk|brazilian funk|david guetta|calvin harris|martin garrix|avicii|fred again|disclosure|bicep|kaytranada|deadmau5|skrillex|daft punk|tiesto|armin|kavinsky|fm-84|the midnight|timecop1983|m83|wice|club mix)\b/i,
    mood: 'Electronic & Kinetic',
    energy: 0.84, valence: 0.70, dance: 0.84, bpm: 126, instr: 0.32,
    tags: ['Electronic', 'Synth / Club', 'Kinetic'],
    allowVariants: ['remix', 'live', 'mix']
  },
  {
    category: 'lofi_ambient',
    pattern: /\b(lofi|lo-fi|chillhop|ambient|study beats|meditation|sleep|rain sounds|tycho|brian eno|nujabes|potsu|shiloh|idealism|kudasai|tomppabeats)\b/i,
    mood: 'Atmospheric & Chill',
    energy: 0.34, valence: 0.48, dance: 0.42, bpm: 78, instr: 0.74,
    tags: ['Ambient', 'Lo-Fi', 'Deep Focus'],
    allowVariants: ['lofi', 'lo-fi', 'instrumental', 'slowed']
  },
  {
    category: 'metal_rock',
    pattern: /\b(metal|heavy|punk|grunge|hard rock|alt rock|rock|metallica|nirvana|linkin park|arctic monkeys|coldplay|radiohead|green day|foo fighters|ac\/dc|queen|the local train|bloodywood|parikrama|motherjane|indian ocean|imagine dragons|keane)\b/i,
    mood: 'Guitar-Driven & Dynamic',
    energy: 0.76, valence: 0.52, dance: 0.54, bpm: 120, instr: 0.16,
    tags: ['Rock / Alt', 'Band Sound', 'Live Guitars'],
    allowVariants: ['live', 'unplugged', 'acoustic']
  },
  {
    category: 'hiphop_rap',
    pattern: /\b(hip-hop|hip hop|rap|trap|drill|boom bap|freestyle|cypher|eminem|kendrick|drake|kanye|j\. cole|travis scott|21 savage|metro boomin|divine|krsna|raftaar|seedhe maut|emiway|mc stan|badshah|honey singh|sidhu|karan aujla|shubh|ap dhillon|talwiinder)\b/i,
    mood: 'Rhythmic & Urban Flow',
    energy: 0.74, valence: 0.56, dance: 0.78, bpm: 98, instr: 0.04,
    tags: ['Hip-Hop / Rap', '808 Groove', 'Flow'],
    allowVariants: ['remix', 'live']
  },
  {
    category: 'afrobeats_latin',
    pattern: /\b(afrobeat|afropop|amapiano|reggaeton|bachata|salsa|latin|burna boy|wizkid|tems|rema|bad bunny|karol g|shakira|peso pluma|cumbia|dancehall|funk carioca)\b/i,
    mood: 'Vibrant Rhythm & Dance',
    energy: 0.80, valence: 0.82, dance: 0.86, bpm: 108, instr: 0.06,
    tags: ['Afrobeats / Latin', 'Dance Groove', 'Percussive'],
    allowVariants: ['remix', 'live']
  },
  {
    category: 'folk_indie_acoustic',
    pattern: /\b(folk|indie|acoustic|unplugged|coke studio|mtv unplugged|country|bluegrass|anuv jain|prateek kuhad|aditya rikhari|lucky ali|rahgir|vilen|bharat chauhan|john mayer|ed sheeran|bon iver|taylor swift|james blunt|kodaline)\b/i,
    mood: 'Warm Indie & Acoustic',
    energy: 0.48, valence: 0.56, dance: 0.48, bpm: 94, instr: 0.12,
    tags: ['Indie', 'Acoustic', 'Singer-Songwriter'],
    allowVariants: ['unplugged', 'acoustic', 'live']
  }
];

export const INSTRUMENTAL_CATEGORIES = new Set(['classical', 'jazz_blues', 'lofi_ambient', 'electronic_edm']);

export function inferLanguageFromTrack(track) {
  if (!track) return 'Universal';
  const raw = `${track.title || ''} ${track.artist || ''} ${track.genre || ''} ${track.rawSubtitle || ''}`;
  const text = raw.toLowerCase();

  for (const rule of LANGUAGE_RULES) {
    if (rule.script && rule.script.test(raw)) {
      // Disambiguate Devanagari Marathi/Bhojpuri before defaulting to Hindi
      if (rule.lang === 'Hindi') {
        const marathi = LANGUAGE_RULES.find(r => r.lang === 'Marathi');
        if (marathi?.cues?.test(text)) return 'Marathi';
        const bhojpuri = LANGUAGE_RULES.find(r => r.lang === 'Bhojpuri');
        if (bhojpuri?.cues?.test(text)) return 'Bhojpuri';
      }
      return rule.lang;
    }
    if (rule.cues && rule.cues.test(text)) {
      return rule.lang;
    }
  }
  return 'Universal';
}

export function inferGenreCategory(track) {
  if (!track) return { category: 'pop', allowVariants: [] };
  const text = `${track.title || ''} ${track.artist || ''} ${track.genre || ''} ${track.rawSubtitle || ''}`.toLowerCase();
  for (const gp of GENRE_PROFILES) {
    if (gp.pattern.test(text)) {
      return gp;
    }
  }
  return null;
}

export function inferTrackAudioProfile(track) {
  if (!track) {
    return {
      energy: 0.6, valence: 0.55, danceability: 0.58, instrumentalness: 0.05,
      tempo: 110, bpm: 110, mood: 'Dynamic & Melodic', language: 'Universal',
      category: 'pop', allowVariants: [], releaseYear: '2022', aestheticTags: ['Contemporary']
    };
  }

  const title = (track.title || '').toLowerCase();
  const artist = (track.artist || '').toLowerCase();
  const genre = (track.genre || '').toLowerCase();
  const text = `${title} ${artist} ${genre}`;
  const seed = simpleHash(track.id || track.title || 'sonic');
  const language = inferLanguageFromTrack(track);
  const genreMatch = inferGenreCategory(track);

  let category = genreMatch?.category || 'pop';
  let allowVariants = genreMatch?.allowVariants || [];
  let mood = genreMatch?.mood || 'Dynamic & Melodic';
  let energyBase = typeof track.energy === 'number' ? track.energy / 100 : (genreMatch?.energy ?? 0.60);
  let valenceBase = typeof track.valence === 'number' ? track.valence / 100 : (genreMatch?.valence ?? 0.56);
  let danceBase = genreMatch?.dance ?? 0.56;
  let tempoBase = typeof track.bpm === 'number' ? track.bpm : (genreMatch?.bpm ?? 108);
  let instrBase = genreMatch?.instr ?? 0.05;
  let aestheticTags = genreMatch ? [...genreMatch.tags, language] : ['Contemporary', 'Melodic', language];

  // Mood refinements when no specialized genre took precedence, or blending emotional cues
  if (/\b(love|ishq|pyaar|dil|romance|saath|tere bina|tum hi|heart|humsafar|deewana|romantic|enna sona|perfect|baarishein|dooriyan)\b/.test(text)) {
    mood = genreMatch ? `${genreMatch.mood} • Romantic` : 'Romantic & Soulful';
    if (!genreMatch) {
      energyBase = typeof track.energy === 'number' ? track.energy / 100 : 0.50;
      valenceBase = typeof track.valence === 'number' ? track.valence / 100 : 0.72;
      danceBase = 0.46;
      tempoBase = typeof track.bpm === 'number' ? track.bpm : 92;
      aestheticTags = ['Romantic', 'Soulful', 'Melodic', language];
    }
  } else if (/\b(sad|judaai|dard|lonely|alone|cry|tears|broken|heartbreak|alvida|tujhe bhula|gham|melanchol|someone like you|another love)\b/.test(text)) {
    mood = genreMatch ? `${genreMatch.mood} • Reflective` : 'Melancholic & Reflective';
    if (!genreMatch) {
      energyBase = typeof track.energy === 'number' ? track.energy / 100 : 0.40;
      valenceBase = typeof track.valence === 'number' ? track.valence / 100 : 0.30;
      danceBase = 0.38;
      tempoBase = typeof track.bpm === 'number' ? track.bpm : 84;
      aestheticTags = ['Melancholic', 'Reflective', 'Emotional', language];
    }
  } else if (!genreMatch && /\b(party|nach|dance|club|dhol|daru|bass|beat|fest|shararat|demons)\b/.test(text)) {
    mood = 'Energetic & Euphoric';
    energyBase = typeof track.energy === 'number' ? track.energy / 100 : 0.84;
    valenceBase = typeof track.valence === 'number' ? track.valence / 100 : 0.78;
    danceBase = 0.82;
    tempoBase = typeof track.bpm === 'number' ? track.bpm : 124;
    aestheticTags = ['High Energy', 'Upbeat', 'Groove', language];
  } else if (!genreMatch && /\b(chill|night|rain|coffee|sleep|relax|calm|peace|slowed|dream)\b/.test(text)) {
    mood = 'Atmospheric & Chill';
    energyBase = typeof track.energy === 'number' ? track.energy / 100 : 0.42;
    valenceBase = typeof track.valence === 'number' ? track.valence / 100 : 0.52;
    danceBase = 0.46;
    tempoBase = typeof track.bpm === 'number' ? track.bpm : 88;
    aestheticTags = ['Atmospheric', 'Chill', 'Mellow', language];
  }

  const clamp = (v, min = 0.16) => parseFloat(Math.min(0.96, Math.max(min, v)).toFixed(2));
  const energy = typeof track.energy === 'number'
    ? clamp(track.energy / 100)
    : clamp(energyBase + ((seed % 15) - 7) / 100);
  const valence = typeof track.valence === 'number'
    ? clamp(track.valence / 100)
    : clamp(valenceBase + (((seed >> 2) % 15) - 7) / 100);
  const danceability = clamp(danceBase + (((seed >> 4) % 15) - 7) / 100);
  const instrumentalness = clamp(instrBase + (((seed >> 6) % 12) - 5) / 100, 0.01);
  const tempo = typeof track.bpm === 'number'
    ? track.bpm
    : Math.round(tempoBase + ((seed % 19) - 9));

  const explicitYear = String(track.year || '').match(/\b(19\d{2}|20\d{2})\b/)?.[1];
  const subtitleYear = String(track.rawSubtitle || track.title || '').match(/\b(19\d{2}|20\d{2})\b/)?.[1];
  const releaseYear = explicitYear || subtitleYear || (2019 + (seed % 7)).toString();

  return {
    energy,
    valence,
    danceability,
    instrumentalness,
    tempo,
    bpm: tempo,
    mood,
    language,
    category,
    allowVariants,
    releaseYear,
    aestheticTags: Array.from(new Set(aestheticTags.filter(t => t && t !== 'Universal')))
  };
}

export function synthesizeMusicDNA(track) {
  if (!track) return null;
  const profile = inferTrackAudioProfile(track);
  const yrInt = parseInt(profile.releaseYear, 10);
  const era = yrInt < 2000 ? 'Retro Era' : yrInt < 2015 ? '2000s Era' : 'Modern Era';
  const langLabel = profile.language === 'Universal' ? 'Global' : profile.language;

  return {
    ai_artist: track.artist || 'Featured Artist',
    ai_album: track.title || 'Official Single',
    mood: profile.mood,
    language: langLabel,
    release_time: profile.releaseYear,
    era,
    description: `A distinctive ${profile.mood.toLowerCase()} arrangement (${langLabel}) combining dynamic rhythmic foundations with expressive tonal textures.`,
    aesthetic_tags: profile.aestheticTags,
    stats: {
      energy: profile.energy,
      valence: profile.valence,
      danceability: profile.danceability,
      instrumentalness: profile.instrumentalness,
      tempo: profile.tempo
    }
  };
}


