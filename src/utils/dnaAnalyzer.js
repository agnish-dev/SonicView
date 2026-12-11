// src/utils/dnaAnalyzer.js
// Client-side Music DNA Synthesizer & Acoustic Feature Extractor (Zero Server Dependency)

function simpleHash(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

export function inferLanguageFromTrack(track) {
  if (!track) return 'International';
  const raw = `${track.title || ''} ${track.artist || ''} ${track.genre || ''} ${track.rawSubtitle || ''}`;
  const text = raw.toLowerCase();

  if (
    /[\u0B80-\u0BFF]/.test(raw) ||
    /\b(anirudh|a\.r\.?\s*rahman|ar rahman|yuvan|harris jayaraj|sid sriram|ilaiyaraaja|santhosh narayanan|gv prakash|dhanush|tamil)\b/.test(text)
  ) {
    return 'Tamil';
  }
  if (
    /[\u0C00-\u0C7F\u0D00-\u0D7F\u0C80-\u0CFF]/.test(raw) ||
    /\b(thaman|devi sri prasad|dsp|mm keeravani|telugu|malayalam|kannada)\b/.test(text)
  ) {
    return 'South Indian';
  }
  if (
    /[\u0980-\u09FF]/.test(raw) ||
    /\b(anupam roy|fossils|arnab|kabir suman|rabindra|bangla|bengali|bhalobasha)\b/.test(text)
  ) {
    return 'Bengali';
  }
  if (
    /[\u0A00-\u0A7F]/.test(raw) ||
    /\b(diljit|sidhu|moosewala|ap dhillon|karan aujla|shubh|talwiinder|harnoor|guru randhawa|amrinder gill|satinder sartaaj|punjabi|bhangra|jatt|sohniye|mahi)\b/.test(text)
  ) {
    return 'Punjabi';
  }
  if (
    /[\u0900-\u097F]/.test(raw) ||
    /\b(arijit|pritam|shreya|kishore|lata|armaan|badshah|kumar sanu|alka|udit|neha|jubin|atif|sonu|bollywood|hindi|desi|shashwat sachdev|sachin-jigar|sachin jigar|vishal mishra|vishal-shekhar|amit trivedi|mithoon|sachet|parampara|anuv jain|prateek kuhad|aditya rikhari|aditya a|rahgir|vilen|mohit chauhan|kk|rahat|javed ali|b praak|tanishk|amaal|rochak|darshan|the local train|jasleen royal|papon|lucky ali|rekha bhardwaj|kailash kher|sunidhi|mitraz|kaifi khalil|maanu|annural|akhil|dhurandhar|shararat|baarishein|aasmaan|chaand|fitoor|dooriyan|ishq|pyaar|dil|mohabbat|zindagi|humsafar|naina|sanam|khwab|bewafa|kabira|kesariya|shayad|dekhle|aake|akhiyaan|kahani|suno|khaab|jhol|meri jaan|apna bana)\b/.test(text)
  ) {
    return 'Hindi';
  }
  if (
    /[\uAC00-\uD7AF\u1100-\u11FF]/.test(raw) ||
    /\b(bts|blackpink|stray kids|newjeans|twice|seventeen|aespa|le sserafim|jungkook|jimin|taeyeon|k-pop|k-r&b)\b/.test(text)
  ) {
    return 'K-Pop';
  }
  if (
    /[\u3040-\u309F\u30A0-\u30FF]/.test(raw) ||
    /\b(yoasobi|fujii kaze|kenshi yonezu|ado|lisa|aimer|radwimps|vaundy|mariya takeuchi|j-pop|city pop|anime)\b/.test(text)
  ) {
    return 'Japanese';
  }
  if (/\b(bad bunny|peso pluma|karol g|rosalia|daddy yankee|rauw alejandro|feid|j balvin|shakira|maluma|reggaeton|bachata|latin)\b/.test(text)) {
    return 'Spanish';
  }
  if (/[\u0600-\u06FF\u0750-\u077F]/.test(raw) || /\b(amr diab|nancy ajram|sherine|arabic)\b/.test(text)) {
    return 'Arabic';
  }
  return 'English';
}

export function inferTrackAudioProfile(track) {
  if (!track) return { energy: 0.6, valence: 0.55, danceability: 0.58, instrumentalness: 0.05, tempo: 110, bpm: 110, mood: 'Dynamic & Melodic', language: 'English', releaseYear: '2022', aestheticTags: ['Contemporary'] };

  const title = (track.title || '').toLowerCase();
  const artist = (track.artist || '').toLowerCase();
  const genre = (track.genre || '').toLowerCase();
  const text = `${title} ${artist} ${genre}`;
  const seed = simpleHash(track.id || track.title || 'sonic');
  const language = inferLanguageFromTrack(track);

  let mood = 'Dynamic & Melodic';
  let energyBase = typeof track.energy === 'number' ? track.energy / 100 : 0.60;
  let valenceBase = typeof track.valence === 'number' ? track.valence / 100 : 0.56;
  let danceBase = 0.56;
  let tempoBase = typeof track.bpm === 'number' ? track.bpm : 108;
  let aestheticTags = [language, 'Melodic'];

  if (/\b(love|ishq|pyaar|dil|romance|saath|tere bina|tum hi|heart|humsafar|deewana|romantic|enna sona|perfect|baarishein|dooriyan)\b/.test(text)) {
    mood = 'Romantic & Soulful';
    energyBase = typeof track.energy === 'number' ? track.energy / 100 : 0.50;
    valenceBase = typeof track.valence === 'number' ? track.valence / 100 : 0.72;
    danceBase = 0.46;
    tempoBase = typeof track.bpm === 'number' ? track.bpm : 92;
    aestheticTags = ['Romantic', 'Soulful', 'Acoustic', language];
  } else if (/\b(sad|judaai|dard|lonely|alone|cry|tears|broken|heartbreak|alvida|tujhe bhula|gham|melanchol|someone like you|another love)\b/.test(text)) {
    mood = 'Melancholic & Reflective';
    energyBase = typeof track.energy === 'number' ? track.energy / 100 : 0.40;
    valenceBase = typeof track.valence === 'number' ? track.valence / 100 : 0.30;
    danceBase = 0.38;
    tempoBase = typeof track.bpm === 'number' ? track.bpm : 84;
    aestheticTags = ['Melancholic', 'Reflective', 'Emotional', language];
  } else if (/\b(party|nach|dance|club|dhol|daru|bhangra|bass|remix|dj|beat|fest|rock|shararat|demons|clocks|synthwave)\b/.test(text)) {
    mood = 'Energetic & Euphoric';
    energyBase = typeof track.energy === 'number' ? track.energy / 100 : 0.84;
    valenceBase = typeof track.valence === 'number' ? track.valence / 100 : 0.78;
    danceBase = 0.82;
    tempoBase = typeof track.bpm === 'number' ? track.bpm : 124;
    aestheticTags = ['High Energy', 'Upbeat', 'Groove', language];
  } else if (/\b(chill|lofi|lo-fi|night|rain|coffee|sleep|relax|calm|peace|slowed|acoustic|unplg|dream|ambient|indie)\b/.test(text)) {
    mood = 'Atmospheric & Chill';
    energyBase = typeof track.energy === 'number' ? track.energy / 100 : 0.42;
    valenceBase = typeof track.valence === 'number' ? track.valence / 100 : 0.52;
    danceBase = 0.46;
    tempoBase = typeof track.bpm === 'number' ? track.bpm : 88;
    aestheticTags = ['Atmospheric', 'Acoustic Indie', 'Chill', language];
  } else {
    aestheticTags = ['Contemporary', 'Melodic', language];
  }

  const clamp = (v) => parseFloat(Math.min(0.95, Math.max(0.18, v)).toFixed(2));
  const energy = typeof track.energy === 'number'
    ? clamp(track.energy / 100)
    : clamp(energyBase + ((seed % 15) - 7) / 100);
  const valence = typeof track.valence === 'number'
    ? clamp(track.valence / 100)
    : clamp(valenceBase + (((seed >> 2) % 15) - 7) / 100);
  const danceability = clamp(danceBase + (((seed >> 4) % 15) - 7) / 100);
  const instrumentalness = clamp(0.02 + (((seed >> 6) % 14) / 100));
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
    releaseYear,
    aestheticTags
  };
}

export function synthesizeMusicDNA(track) {
  if (!track) return null;
  const profile = inferTrackAudioProfile(track);
  const yrInt = parseInt(profile.releaseYear, 10);
  const era = yrInt < 2000 ? 'Retro Era' : yrInt < 2015 ? '2000s Era' : 'Modern Era';

  return {
    ai_artist: track.artist || 'Featured Artist',
    ai_album: track.title || 'Official Single',
    mood: profile.mood,
    language: profile.language,
    release_time: profile.releaseYear,
    era,
    description: `A distinctive ${profile.mood.toLowerCase()} arrangement in ${profile.language} combining dynamic rhythmic foundations with expressive vocal textures.`,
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

