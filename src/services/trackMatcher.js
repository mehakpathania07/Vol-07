/**
 * Accurate song matching, variant filtering, and ranking engine for VOL-07.
 * Strictly compares BOTH song title AND artist metadata (never trusting
 * fan uploaders who put another artist's name inside the track title).
 */

const VARIANT_RULES = [
  {
    type: 'remix',
    label: 'remix/edit',
    queryPattern: /\b(remix|rmx|rework|flip|bootleg|mashup|edit|vip|club mix|extended mix|jersey club|refix|re-?edit)\b/i,
    titlePattern: /\b(remix|rmx|rework|flip|bootleg|mashup|vip|club mix|extended mix|jersey club|refix|re-?edit)\b|\([^)]*\bedit\b[^)]*\)|\[[^\]]*\bedit\b[^\]]*\]|\bmix\b(?![^()]*\boriginal\b)/i,
  },
  {
    type: 'cover',
    label: 'cover/tribute',
    queryPattern: /\b(cover|tribute|parody)\b/i,
    titlePattern: /\b(cover|tribute|parody)\b/i,
  },
  {
    type: 'live',
    label: 'live/acoustic',
    queryPattern: /\b(live|acoustic|unplugged|concert|session)\b/i,
    titlePattern: /\b(live|acoustic|unplugged|concert|live session|tiny desk)\b/i,
  },
  {
    type: 'instrumental',
    label: 'instrumental/karaoke',
    queryPattern: /\b(instrumental|karaoke|backing track|acapella|a capella|type beat)\b/i,
    titlePattern: /\b(instrumental|karaoke|backing track|acapella|a capella|type beat|beat only)\b/i,
  },
  {
    type: 'unofficial',
    label: 'unofficial edit/re-upload',
    queryPattern: /\b(sped up|slowed|reverb|nightcore|8d|demo|wip)\b/i,
    titlePattern: /\b(sped up|slowed|nightcore|8d audio|free download|free dl|\[wip\]|\bwip\b|official music video|lyric video|\(lyrics\)|\[lyrics\])\b/i,
  },
];

const NOISE_PHRASES = [
  /\((?:official\s*(?:audio|video|track|release|single)?|explicit|clean|original\s*(?:mix|version)?|audio|hd|hq|4k|lyrics?|free\s*(?:dl|download))\)/gi,
  /\[(?:official\s*(?:audio|video|track|release|single)?|explicit|clean|original\s*(?:mix|version)?|audio|hd|hq|4k|lyrics?|free\s*(?:dl|download))\]/gi,
  /\b(?:feat\.?|ft\.?|featuring)\s+[^()[\]\-|]+/gi,
  /\bofficial\s+(?:audio|video|music\s+video)\b/gi,
];

const STOP_WORDS = new Set(['the', 'a', 'an', 'and', 'of', 'in', 'to', 'on', 'for', 'with']);

export function normalizeText(input) {
  return String(input ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // strip combining diacritics
    .toLowerCase()
    .replace(/[’'`]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripNoisePhrases(input) {
  let out = String(input ?? '');
  for (const regex of NOISE_PHRASES) {
    out = out.replace(regex, ' ');
  }
  return out.replace(/\s+/g, ' ').trim();
}

function tokenize(input, dropStopWords = false) {
  const norm = normalizeText(input);
  if (!norm) return [];
  const tokens = norm.split(' ').filter(Boolean);
  if (!dropStopWords) return tokens;
  const filtered = tokens.filter((t) => !STOP_WORDS.has(t));
  return filtered.length > 0 ? filtered : tokens;
}

function bigramDice(a, b) {
  const na = normalizeText(a).replace(/\s+/g, '');
  const nb = normalizeText(b).replace(/\s+/g, '');
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.length < 2 || nb.length < 2) return na === nb ? 1 : 0;

  const bigramsA = new Map();
  for (let i = 0; i < na.length - 1; i += 1) {
    const bg = na.slice(i, i + 2);
    bigramsA.set(bg, (bigramsA.get(bg) ?? 0) + 1);
  }

  let overlap = 0;
  for (let i = 0; i < nb.length - 1; i += 1) {
    const bg = nb.slice(i, i + 2);
    const count = bigramsA.get(bg) ?? 0;
    if (count > 0) {
      overlap += 1;
      bigramsA.set(bg, count - 1);
    }
  }

  return (2 * overlap) / (na.length - 1 + (nb.length - 1));
}

function tokenF1(a, b) {
  const ta = new Set(tokenize(a, true));
  const tb = new Set(tokenize(b, true));
  if (ta.size === 0 || tb.size === 0) return 0;

  let hit = 0;
  for (const tok of ta) {
    if (tb.has(tok)) hit += 1;
  }
  if (hit === 0) return 0;

  const precision = hit / tb.size;
  const recall = hit / ta.size;
  return (2 * precision * recall) / (precision + recall);
}

/**
 * Splits a user query into structured `{ title, artist, requestedVariants, rawQuery }`.
 * Handles:
 * - explicit `artist` argument (`/play query:"A Moment Apart" artist:"ODESZA"`)
 * - `"Artist - Title"` / `"Artist — Title"` / `"Artist | Title"`
 * - `"Title by Artist"`
 *
 * @param {string} rawQuery
 * @param {string | null} [explicitArtist=null]
 */
export function parseTrackQuery(rawQuery, explicitArtist = null) {
  const trimmedQuery = String(rawQuery ?? '').trim();
  const trimmedArtist = explicitArtist ? String(explicitArtist).trim() : null;

  const requestedVariants = new Set();
  for (const rule of VARIANT_RULES) {
    if (rule.queryPattern.test(trimmedQuery)) {
      requestedVariants.add(rule.type);
    }
  }

  let title = trimmedQuery;
  let artist = trimmedArtist || null;
  let artistExplicit = Boolean(artist);

  if (!artist) {
    // Pattern 1: "Artist - Title" / "Artist — Title" / "Artist | Title"
    const dashMatch = trimmedQuery.match(/^(.+?)\s+(?:[-–—|])\s+(.+)$/);
    if (dashMatch && dashMatch[1].trim().length >= 2 && dashMatch[2].trim().length >= 2) {
      artist = dashMatch[1].trim();
      title = dashMatch[2].trim();
      artistExplicit = true;
    } else {
      // Pattern 2: "Title by Artist"
      const byMatch = trimmedQuery.match(/^(.+?)\s+by\s+(.+)$/i);
      if (byMatch && byMatch[1].trim().length >= 2 && byMatch[2].trim().length >= 2) {
        title = byMatch[1].trim();
        artist = byMatch[2].trim();
        artistExplicit = true;
      }
    }
  }

  return {
    rawQuery: trimmedQuery,
    title: stripNoisePhrases(title) || title,
    artist,
    artistExplicit,
    requestedVariants,
    providerQuery: artist && !trimmedQuery.toLowerCase().includes(artist.toLowerCase())
      ? `${artist} ${title}`
      : trimmedQuery,
  };
}

/**
 * Detects whether a track appears to be a remix, edit, cover, live, instrumental,
 * or unofficial video/lyrics re-upload based on both metadata and title text.
 */
export function detectTrackVariants(track) {
  const found = new Set();
  const titleText = String(track?.title ?? '');

  if (track?.isRemix) found.add('remix');
  if (track?.isCover) found.add('cover');

  for (const rule of VARIANT_RULES) {
    if (rule.titlePattern.test(titleText)) {
      found.add(rule.type);
    }
  }

  return [...found];
}

function splitEmbeddedArtistTitle(rawTitle) {
  const match = String(rawTitle ?? '').match(/^(.+?)\s*(?:[-–—|])\s*(.+)$/);
  if (!match) return null;
  return {
    left: match[1].trim(),
    right: match[2].trim(),
  };
}

function computeArtistScore(track, targetArtist) {
  if (!targetArtist) return null;

  const normTarget = normalizeText(targetArtist);
  const compactTarget = normTarget.replace(/\s+/g, '');
  if (!normTarget) return null;

  const candidates = [track?.artist, track?.handle].filter(Boolean);
  let best = 0;

  for (const cand of candidates) {
    const normCand = normalizeText(cand);
    const compactCand = normCand.replace(/\s+/g, '');
    if (!normCand) continue;

    if (normCand === normTarget || compactCand === compactTarget) {
      return 1;
    }
    const f1 = tokenF1(normTarget, normCand);
    const dice = bigramDice(normTarget, normCand);
    const contains =
      normTarget.length >= 4 && (normCand.includes(normTarget) || normTarget.includes(normCand))
        ? 0.72
        : 0;
    best = Math.max(best, f1, dice, contains);
  }

  return Number(best.toFixed(4));
}

function computeTitleScore(trackTitle, targetTitle) {
  const cleanedTrack = stripNoisePhrases(trackTitle);
  const cleanedTarget = stripNoisePhrases(targetTitle);
  const normTrack = normalizeText(cleanedTrack);
  const normTarget = normalizeText(cleanedTarget);

  if (!normTrack || !normTarget) return 0;
  if (normTrack === normTarget) return 1;

  // Compute direct similarity and penalize mashups/multi-track titles
  const f1 = tokenF1(normTarget, normTrack);
  const dice = bigramDice(normTarget, normTrack);
  const rawScore = 0.65 * f1 + 0.35 * dice;

  // Slight penalty if track title contains extra " x " mashup segments not in query
  const isMashup = /\s+x\s+/i.test(cleanedTrack) && !/\s+x\s+/i.test(cleanedTarget);
  return Number(Math.max(0, isMashup ? rawScore * 0.65 : rawScore).toFixed(4));
}

function isLikelyUnofficialReupload(track, parsed) {
  const embedded = splitEmbeddedArtistTitle(track?.title);
  if (!embedded) return false;

  // If uploader's own name doesn't match the prefix before " - " (e.g. Delo9211 uploading "Billie Eilish - BIRDS OF A FEATHER")
  const prefixMatchesUploader = computeArtistScore(track, embedded.left);
  if (prefixMatchesUploader !== null && prefixMatchesUploader >= 0.65) {
    return false;
  }

  // When user specified an artist and it appears in the title prefix instead of track.artist
  if (parsed.artist) {
    const artistInTitlePrefix =
      bigramDice(embedded.left, parsed.artist) >= 0.75 ||
      tokenF1(embedded.left, parsed.artist) >= 0.75;
    const uploaderMatchesRequested = computeArtistScore(track, parsed.artist);
    if (artistInTitlePrefix && (uploaderMatchesRequested ?? 0) < 0.65) {
      return true;
    }
  }

  // Even without an explicit artist, "Some Artist - Track Name" by a completely unrelated uploader
  // is almost always an unofficial re-upload or remix/edit.
  if (
    !track?.isVerified &&
    embedded.left.length >= 3 &&
    embedded.left.split(/\s+/).length <= 4 &&
    (prefixMatchesUploader ?? 0) < 0.5
  ) {
    return true;
  }

  return false;
}

/**
 * Scores, filters, and classifies candidate tracks against a parsed user query.
 *
 * @param {string} rawQuery
 * @param {Array<object>} rawTracks
 * @param {{ artist?: string | null, allowVariants?: boolean, maxResults?: number }} [options]
 */
export function matchAndRankTracks(
  rawQuery,
  rawTracks,
  { artist = null, allowVariants = false, maxResults = 8 } = {}
) {
  const parsed = parseTrackQuery(rawQuery, artist);
  const exact = [];
  const candidates = [];
  const variants = [];
  const filteredReasons = {
    remix: 0,
    cover: 0,
    live: 0,
    instrumental: 0,
    unofficial: 0,
    artistMismatch: 0,
    titleMismatch: 0,
  };

  for (const track of rawTracks) {
    const detectedVariants = detectTrackVariants(track);
    const disallowedVariants = detectedVariants.filter(
      (type) => !parsed.requestedVariants.has(type)
    );
    const unofficialReupload = isLikelyUnofficialReupload(track, parsed);

    // Check title similarity directly against title, and when artist is NOT matched,
    // also inspect right side of "Artist - Title" solely to accurately classify rejections.
    let titleScore = computeTitleScore(track.title, parsed.title);
    const embedded = splitEmbeddedArtistTitle(track.title);
    const rightTitleScore = embedded ? computeTitleScore(embedded.right, parsed.title) : 0;
    const effectiveTitleScore = Math.max(titleScore, unofficialReupload ? 0 : rightTitleScore);
    const artistScore = computeArtistScore(track, parsed.artist);

    // Also handle queries where user didn't use "-" (e.g. "A Moment Apart ODESZA" or "ODESZA A Moment Apart")
    let inferredArtistMatch = false;
    let combinedQueryScore = 0;
    if (!parsed.artist) {
      const combinedTitle = `${track.title} ${track.artist}`;
      combinedQueryScore = computeTitleScore(combinedTitle, parsed.rawQuery);
      // If user typed "Artist Song", check if track.artist appears inside the raw query
      const normArtist = normalizeText(track.artist);
      const normRaw = normalizeText(parsed.rawQuery);
      if (normArtist.length >= 3 && normRaw.includes(normArtist)) {
        inferredArtistMatch = true;
        const remainder = normRaw.replace(normArtist, ' ').replace(/\s+/g, ' ').trim();
        if (remainder.length >= 2) {
          titleScore = Math.max(titleScore, computeTitleScore(track.title, remainder));
        }
      }
    }

    const metadataBoost =
      (track.isVerified ? 0.06 : 0) +
      (track.album ? 0.04 : 0) +
      Math.min(0.04, Math.log10((Number(track.playCount) || 0) + 1) / 150);

    const baseScore = parsed.artist
      ? 0.58 * effectiveTitleScore + 0.42 * (artistScore ?? 0)
      : Math.max(titleScore, combinedQueryScore * 0.92);

    const finalScore = Number(Math.min(1, baseScore + metadataBoost).toFixed(4));

    const enriched = {
      ...track,
      matchScore: finalScore,
      titleScore: effectiveTitleScore,
      artistScore,
      variantTags: detectedVariants,
      isUnofficialReupload: unofficialReupload,
    };

    // Apply strict variant filtering unless explicitly requested or allowVariants=true
    if (!allowVariants && disallowedVariants.length > 0) {
      for (const v of disallowedVariants) {
        filteredReasons[v] = (filteredReasons[v] ?? 0) + 1;
      }
      variants.push({ ...enriched, matchTier: 'variant' });
      continue;
    }

    if (!allowVariants && parsed.requestedVariants.size === 0 && unofficialReupload) {
      filteredReasons.unofficial += 1;
      variants.push({ ...enriched, matchTier: 'unofficial' });
      continue;
    }

    if (parsed.artist) {
      let effectiveArtistScore = artistScore ?? 0;
      const allowEmbeddedArtist =
        (allowVariants || parsed.requestedVariants.size > 0) && embedded;

      if (effectiveArtistScore < 0.7 && allowEmbeddedArtist) {
        const prefixScore = Math.max(
          bigramDice(embedded.left, parsed.artist),
          tokenF1(embedded.left, parsed.artist)
        );
        if (prefixScore >= 0.75) {
          effectiveArtistScore = Number((prefixScore * 0.85).toFixed(4));
        }
      }

      const candidateTitleScore = allowEmbeddedArtist
        ? Math.max(titleScore, computeTitleScore(embedded.right, parsed.title))
        : effectiveTitleScore;

      if (effectiveArtistScore < 0.7) {
        filteredReasons.artistMismatch += 1;
        variants.push({ ...enriched, matchTier: 'artist_mismatch' });
        continue;
      }
      if (candidateTitleScore < 0.6) {
        filteredReasons.titleMismatch += 1;
        continue;
      }

      const isCleanOriginal =
        disallowedVariants.length === 0 &&
        !unofficialReupload &&
        detectedVariants.length === 0 &&
        (artistScore ?? 0) >= 0.8;

      if (effectiveTitleScore >= 0.85 && isCleanOriginal) {
        exact.push({ ...enriched, matchTier: 'exact' });
      } else {
        candidates.push({
          ...enriched,
          titleScore: candidateTitleScore,
          artistScore: effectiveArtistScore,
          matchTier: detectedVariants.length > 0 ? 'variant' : 'candidate',
        });
      }
    } else {
      const bestNoArtistTitle = Math.max(titleScore, effectiveTitleScore);
      if (bestNoArtistTitle < 0.7 && combinedQueryScore < 0.78) {
        filteredReasons.titleMismatch += 1;
        continue;
      }

      if (
        inferredArtistMatch &&
        titleScore >= 0.85 &&
        disallowedVariants.length === 0 &&
        !unofficialReupload
      ) {
        exact.push({ ...enriched, matchTier: 'exact' });
      } else if (
        bestNoArtistTitle >= 0.9 &&
        track.isVerified &&
        disallowedVariants.length === 0 &&
        !unofficialReupload
      ) {
        exact.push({ ...enriched, matchTier: 'exact' });
      } else {
        candidates.push({ ...enriched, matchTier: 'candidate' });
      }
    }
  }

  const byScoreDesc = (a, b) => {
    if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
    if (Boolean(b.isVerified) !== Boolean(a.isVerified)) return b.isVerified ? 1 : -1;
    if (Boolean(b.album) !== Boolean(a.album)) return b.album ? 1 : -1;
    return (Number(b.playCount) || 0) - (Number(a.playCount) || 0);
  };

  exact.sort(byScoreDesc);
  candidates.sort(byScoreDesc);
  variants.sort(byScoreDesc);

  const combinedMatches = [...exact, ...candidates].slice(0, maxResults);
  const filteredTotal = Object.values(filteredReasons).reduce((sum, n) => sum + n, 0);

  return {
    parsed,
    exact,
    candidates,
    matches: combinedMatches,
    variants: variants.slice(0, maxResults),
    filteredReasons,
    filteredTotal,
    totalScanned: rawTracks.length,
  };
}

/**
 * Formats a concise human-readable explanation of why results were filtered out.
 */
export function describeFilteredSummary(filteredReasons) {
  const parts = [];
  if (filteredReasons.remix > 0) parts.push(`${filteredReasons.remix} remix/edit`);
  if (filteredReasons.cover > 0) parts.push(`${filteredReasons.cover} cover/tribute`);
  if (filteredReasons.live > 0) parts.push(`${filteredReasons.live} live/acoustic`);
  if (filteredReasons.instrumental > 0) parts.push(`${filteredReasons.instrumental} instrumental/karaoke`);
  if (filteredReasons.unofficial > 0) parts.push(`${filteredReasons.unofficial} unofficial re-upload`);
  if (filteredReasons.artistMismatch > 0) parts.push(`${filteredReasons.artistMismatch} different artist`);
  if (filteredReasons.titleMismatch > 0) parts.push(`${filteredReasons.titleMismatch} unrelated title`);
  return parts.join(', ');
}
