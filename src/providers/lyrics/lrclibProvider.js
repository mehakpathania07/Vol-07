import { env } from '../../config/env.js';
import { normalizeText, parseTrackQuery } from '../../services/trackMatcher.js';

const LRCLIB_BASE = 'https://lrclib.net/api';
const REQUEST_TIMEOUT_MS = 8000;
const RETRYABLE_STATUSES = new Set([502, 503, 504]);
const MAX_RETRIES = 1;

const VARIANT_CHECK_REGEX =
  /\b(remix|rmx|rework|flip|bootleg|mashup|vip|cover|tribute|parody|karaoke|instrumental|backing track|acapella|a capella|slowed|sped up|nightcore|8d|lo-?fi|live|acoustic|unplugged)\b/i;

const TITLE_NOISE_REGEX = [
  /\((?:from\s+["'“”]?[^)"'“”]+["'“”]?|official\s*(?:audio|video|music\s*video|track|lyric\s*video)?|lyrics?|explicit|clean|remaster(?:ed)?(?:\s*\d{4})?|original\s*(?:motion\s*picture\s*soundtrack|mix|version)?|audio|hd|hq|4k|feat\.?[^)]*|ft\.?[^)]*)\)/gi,
  /\[(?:from\s+["'“”]?[^\]"'“”]+["'“”]?|official\s*(?:audio|video|music\s*video|track|lyric\s*video)?|lyrics?|explicit|clean|remaster(?:ed)?(?:\s*\d{4})?|original\s*(?:motion\s*picture\s*soundtrack|mix|version)?|audio|hd|hq|4k|feat\.?[^\]]*|ft\.?[^\]]*)\]/gi,
  /\b(?:feat\.?|ft\.?|featuring)\s+[^()[\]\-|]+/gi,
];

/**
 * Typed error raised when LRCLIB cannot be reached or returns an invalid/error response.
 */
export class LyricsApiError extends Error {
  /**
   * @param {'TIMEOUT' | 'NETWORK' | 'RATE_LIMITED' | 'HTTP_ERROR' | 'INVALID_RESPONSE'} code
   * @param {string} message
   * @param {number | null} [status=null]
   * @param {Error | null} [cause=null]
   */
  constructor(code, message, status = null, cause = null) {
    super(message, cause ? { cause } : undefined);
    this.name = 'LyricsApiError';
    this.code = code;
    this.status = status;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function cleanTitleForLookup(title) {
  let out = String(title ?? '');
  for (const regex of TITLE_NOISE_REGEX) {
    out = out.replace(regex, ' ');
  }
  return out
    .replace(/\s+-\s+(?:remaster(?:ed)?|single\s+version|radio\s+edit|from\s+.*).*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripVariantTokens(text) {
  return String(text ?? '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(input) {
  const norm = normalizeText(input);
  return norm ? norm.split(' ').filter(Boolean) : [];
}

function bigramDice(a, b) {
  const na = normalizeText(a).replace(/\s+/g, '');
  const nb = normalizeText(b).replace(/\s+/g, '');
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.length < 2 || nb.length < 2) return 0;

  const map = new Map();
  for (let i = 0; i < na.length - 1; i += 1) {
    const bg = na.slice(i, i + 2);
    map.set(bg, (map.get(bg) ?? 0) + 1);
  }

  let overlap = 0;
  for (let i = 0; i < nb.length - 1; i += 1) {
    const bg = nb.slice(i, i + 2);
    const count = map.get(bg) ?? 0;
    if (count > 0) {
      overlap += 1;
      map.set(bg, count - 1);
    }
  }

  return (2 * overlap) / (na.length - 1 + (nb.length - 1));
}

function tokenF1(a, b) {
  const ta = new Set(tokenize(a));
  const tb = new Set(tokenize(b));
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

function splitArtistCredits(artistString) {
  return String(artistString ?? '')
    .split(/\s*(?:,|&|\/|\bx\b|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\band\b|\bwith\b)\s*/i)
    .map((part) => part.trim())
    .filter(Boolean);
}

function computeArtistScore(expectedArtist, candidateArtist) {
  const normExpected = normalizeText(expectedArtist);
  const normCandidate = normalizeText(candidateArtist);
  if (!normExpected || !normCandidate) return 0;
  if (normExpected === normCandidate) return 1.0;

  // Handle multi-artist credits common on Bollywood tracks (e.g. "Arijit Singh, Shilpa Rao")
  const candidateCredits = splitArtistCredits(candidateArtist);
  const expectedCredits = splitArtistCredits(expectedArtist);

  let best = Math.max(tokenF1(normExpected, normCandidate), bigramDice(normExpected, normCandidate));

  for (const ec of expectedCredits) {
    const normEc = normalizeText(ec);
    if (!normEc) continue;
    for (const cc of candidateCredits) {
      const normCc = normalizeText(cc);
      if (!normCc) continue;
      if (normEc === normCc) return 0.98;
      const creditScore = Math.max(tokenF1(normEc, normCc) * 0.95, bigramDice(normEc, normCc) * 0.9);
      if (creditScore > best) best = creditScore;
    }
  }

  return best;
}

function computeTitleScore(expectedTitle, candidateTitle) {
  const rawExpected = normalizeText(expectedTitle);
  const cleanExpected = normalizeText(cleanTitleForLookup(expectedTitle));
  const rawCandidate = normalizeText(candidateTitle);
  const cleanCandidate = normalizeText(cleanTitleForLookup(candidateTitle));
  const baseCandidate = normalizeText(stripVariantTokens(cleanTitleForLookup(candidateTitle)));

  if (!rawExpected || !rawCandidate) return 0;
  if (rawExpected === rawCandidate) return 1.0;
  if (cleanExpected && cleanExpected === cleanCandidate) return 0.98;
  if (cleanExpected && cleanExpected === baseCandidate) return 0.94;

  // Handle Bollywood soundtrack suffixes like "Kal Ho Naa Ho (Kal Ho Naa Ho)"
  const f1 = Math.max(
    tokenF1(cleanExpected || rawExpected, cleanCandidate || rawCandidate),
    tokenF1(cleanExpected || rawExpected, baseCandidate || rawCandidate)
  );
  const dice = Math.max(
    bigramDice(cleanExpected || rawExpected, cleanCandidate || rawCandidate),
    bigramDice(cleanExpected || rawExpected, baseCandidate || rawCandidate)
  );
  return 0.6 * f1 + 0.4 * dice;
}

function hasDisallowedVariant(queryText, candidateTitle) {
  const qNorm = normalizeText(queryText);
  const tNorm = normalizeText(candidateTitle);
  if (!VARIANT_CHECK_REGEX.test(tNorm)) return false;

  const qMatches = qNorm.match(new RegExp(VARIANT_CHECK_REGEX.source, 'gi')) ?? [];
  const tMatches = tNorm.match(new RegExp(VARIANT_CHECK_REGEX.source, 'gi')) ?? [];
  if (tMatches.length === 0) return false;
  const allowedSet = new Set(qMatches.map((m) => m.toLowerCase()));
  return tMatches.some((tag) => !allowedSet.has(tag.toLowerCase()));
}

function hasUsableContent(item) {
  return Boolean(item?.plainLyrics?.trim() || item?.syncedLyrics?.trim() || item?.instrumental);
}

/**
 * Scores a single LRCLIB record against the user's title/artist query.
 * Returns null when the record should be strictly rejected (wrong artist, wrong song, unwanted variant).
 */
function scoreCandidate(item, { title, artist, rawQuery, durationSec = 0 }) {
  if (!item || !item.trackName || !hasUsableContent(item)) return null;

  // Reject remix/cover/live/karaoke/slowed/lofi unless requested in the query
  if (hasDisallowedVariant(`${rawQuery} ${title}`, item.trackName)) {
    return null;
  }

  let titleScore;
  let artistScore = 1;

  if (artist) {
    titleScore = computeTitleScore(title, item.trackName);
    artistScore = computeArtistScore(artist, item.artistName ?? '');

    // Strict matching: BOTH title and artist must genuinely match
    if (artistScore < 0.72 || titleScore < 0.7) {
      return null;
    }
  } else {
    // Combined free-text query with no explicit separator (e.g. "Kesariya Arijit Singh")
    const directTitleScore = computeTitleScore(rawQuery, item.trackName);
    const combinedTokens = new Set(tokenize(`${cleanTitleForLookup(item.trackName)} ${item.artistName ?? ''}`));
    const queryTokens = tokenize(cleanTitleForLookup(rawQuery));

    let covered = 0;
    for (const tok of queryTokens) {
      if (combinedTokens.has(tok)) covered += 1;
    }
    const queryCoverage = queryTokens.length > 0 ? covered / queryTokens.length : 0;

    // Require either a strong exact-ish title match, or full token coverage across title+artist
    if (directTitleScore < 0.78 && queryCoverage < 0.85) {
      return null;
    }

    titleScore = Math.max(directTitleScore, queryCoverage * 0.92);
    artistScore = queryCoverage;
  }

  // Rank: exact title/artist first, then duration closeness, then synced LRC availability
  let score = titleScore * 0.55 + artistScore * 0.45;

  if (durationSec > 0 && Number.isFinite(Number(item.duration)) && Number(item.duration) > 0) {
    const diff = Math.abs(Number(item.duration) - durationSec);
    if (diff <= 3) score += 0.14;
    else if (diff <= 8) score += 0.08;
    else if (diff <= 20) score += 0.02;
    else if (diff > 60) score -= 0.08;
  }

  if (item.syncedLyrics?.trim()) score += 0.05;
  if (item.plainLyrics?.trim()) score += 0.02;
  if (item.albumName) score += 0.01;
  if (/\b(?:soundtrack|ost|original motion picture)\b/i.test(String(item.albumName ?? ''))) {
    score += 0.01;
  }

  return { item, score, titleScore, artistScore };
}

function normalizeResult(match, matchScore = 1) {
  const plainLyrics = match.plainLyrics?.trim() || null;
  const syncedLyrics = match.syncedLyrics?.trim() || null;

  return {
    id: match.id ?? null,
    title: String(match.trackName ?? '').trim(),
    artist: String(match.artistName ?? 'Unknown Artist').trim(),
    album: match.albumName ? String(match.albumName).trim() : null,
    duration: Number.isFinite(Number(match.duration)) ? Math.round(Number(match.duration)) : 0,
    plainLyrics,
    syncedLyrics,
    hasPlain: Boolean(plainLyrics),
    hasSynced: Boolean(syncedLyrics),
    instrumental: Boolean(match.instrumental),
    source: 'LRCLIB',
    sourceUrl: 'https://lrclib.net',
    matchScore: Number(matchScore.toFixed(4)),
  };
}

function getHeaders() {
  return {
    Accept: 'application/json',
    'User-Agent': env.LRCLIB_USER_AGENT,
  };
}

/**
 * Fetches JSON from LRCLIB with timeout handling, single retry on transient 502-504,
 * and typed error classification. Returns `{ notFound: true }` on HTTP 404.
 */
async function lrclibGetJson(url) {
  let lastError = null;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    let response;
    try {
      response = await fetch(url, {
        headers: getHeaders(),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      const isTimeout =
        error?.name === 'TimeoutError' ||
        error?.name === 'AbortError' ||
        /timeout|aborted/i.test(String(error?.message ?? ''));
      lastError = new LyricsApiError(
        isTimeout ? 'TIMEOUT' : 'NETWORK',
        isTimeout
          ? 'LRCLIB request timed out. Please try again in a moment.'
          : 'Could not connect to LRCLIB right now. Please try again shortly.',
        null,
        error
      );

      if (attempt < MAX_RETRIES && !isTimeout) {
        await sleep(300);
        continue;
      }
      throw lastError;
    }

    if (response.status === 404) {
      return { notFound: true, data: null };
    }

    if (response.status === 429) {
      throw new LyricsApiError(
        'RATE_LIMITED',
        'LRCLIB is temporarily rate-limiting requests. Please wait a few seconds and try again.',
        429
      );
    }

    if (RETRYABLE_STATUSES.has(response.status) && attempt < MAX_RETRIES) {
      await sleep(350);
      continue;
    }

    if (!response.ok) {
      throw new LyricsApiError(
        'HTTP_ERROR',
        `LRCLIB returned an unexpected error (HTTP ${response.status}). Please try again later.`,
        response.status
      );
    }

    try {
      const data = await response.json();
      return { notFound: false, data };
    } catch (error) {
      throw new LyricsApiError(
        'INVALID_RESPONSE',
        'LRCLIB returned malformed data. Please try again shortly.',
        response.status,
        error
      );
    }
  }

  throw lastError ?? new LyricsApiError('NETWORK', 'LRCLIB request failed.');
}

async function lookupPair({ title, artist, album = null, durationSec = 0, rawQuery }) {
  const cleanTitle = cleanTitleForLookup(title) || title;
  let lastApiError = null;

  // 1. Exact lookup via /api/get when both title and artist are provided
  if (artist) {
    const getUrl = new URL(`${LRCLIB_BASE}/get`);
    getUrl.searchParams.set('track_name', cleanTitle);
    getUrl.searchParams.set('artist_name', artist);
    if (album) getUrl.searchParams.set('album_name', album);
    if (durationSec > 0) getUrl.searchParams.set('duration', String(Math.round(durationSec)));

    try {
      const res = await lrclibGetJson(getUrl);
      if (!res.notFound && res.data) {
        const scored = scoreCandidate(res.data, {
          title: cleanTitle,
          artist,
          rawQuery,
          durationSec,
        });
        if (scored) {
          return { result: normalizeResult(scored.item, scored.score), error: null };
        }
      }
    } catch (error) {
      lastApiError = error;
    }

    // Retry /api/get without album/duration if optional hints caused a 404 miss
    if (album || durationSec > 0) {
      const relaxedUrl = new URL(`${LRCLIB_BASE}/get`);
      relaxedUrl.searchParams.set('track_name', cleanTitle);
      relaxedUrl.searchParams.set('artist_name', artist);

      try {
        const res = await lrclibGetJson(relaxedUrl);
        if (!res.notFound && res.data) {
          const scored = scoreCandidate(res.data, {
            title: cleanTitle,
            artist,
            rawQuery,
            durationSec,
          });
          if (scored) {
            return { result: normalizeResult(scored.item, scored.score), error: null };
          }
        }
      } catch (error) {
        lastApiError = error;
      }
    }
  }

  // 2. Targeted search via /api/search with track_name + artist_name (or q)
  const searchUrl = new URL(`${LRCLIB_BASE}/search`);
  if (artist) {
    searchUrl.searchParams.set('track_name', cleanTitle);
    searchUrl.searchParams.set('artist_name', artist);
  } else {
    searchUrl.searchParams.set('q', cleanTitle);
  }

  let candidates = [];
  try {
    const res = await lrclibGetJson(searchUrl);
    if (Array.isArray(res.data)) {
      candidates = res.data;
    }
  } catch (error) {
    lastApiError = error;
  }

  // 3. Fallback search with combined `q` when targeted params yielded 0 rows
  if (candidates.length === 0 && artist) {
    const fallbackUrl = new URL(`${LRCLIB_BASE}/search`);
    fallbackUrl.searchParams.set('q', `${cleanTitle} ${artist}`.trim());
    try {
      const res = await lrclibGetJson(fallbackUrl);
      if (Array.isArray(res.data)) {
        candidates = res.data;
      }
    } catch (error) {
      lastApiError = error;
    }
  }

  const scoredList = [];
  for (const item of candidates) {
    const scored = scoreCandidate(item, {
      title: cleanTitle,
      artist,
      rawQuery,
      durationSec,
    });
    if (scored) scoredList.push(scored);
  }

  if (scoredList.length > 0) {
    scoredList.sort((a, b) => b.score - a.score);
    return { result: normalizeResult(scoredList[0].item, scoredList[0].score), error: null };
  }

  return { result: null, error: candidates.length === 0 ? lastApiError : null };
}

/**
 * Fetches strictly matched plain or time-synced LRC lyrics from LRCLIB.
 * No API key required. Never substitutes lyrics from an unrelated song or artist.
 *
 * @param {string} query Song title or combined `"Artist - Title"` / `"Title - Artist"` / `"Title by Artist"`
 * @param {string | { artist?: string | null, album?: string | null, duration?: number | null } | null} [artistOrOptions=null]
 * @returns {Promise<object | null>}
 */
export async function fetchLyrics(query, artistOrOptions = null) {
  const rawQuery = String(query ?? '').trim();
  if (!rawQuery) return null;

  const opts =
    typeof artistOrOptions === 'string'
      ? { artist: artistOrOptions, album: null, duration: 0 }
      : {
          artist: artistOrOptions?.artist ?? null,
          album: artistOrOptions?.album ?? null,
          duration: Number(artistOrOptions?.duration) || 0,
        };

  const explicitArtist = opts.artist ? String(opts.artist).trim() : null;
  const parsed = parseTrackQuery(rawQuery, explicitArtist);

  // Strip embedded "Artist - Title" prefix inside track.title when caller passed explicit artist
  // (common with Audius uploads like artist="SHIP WREK", title="Tame Impala - Let It Happen").
  let primaryTitle = parsed.title;
  if (explicitArtist) {
    const dashParts = rawQuery.match(/^(.+?)\s+(?:[-–—|])\s+(.+)$/);
    if (dashParts) {
      const leftNorm = normalizeText(dashParts[1]);
      const artistNorm = normalizeText(explicitArtist);
      if (leftNorm === artistNorm) {
        primaryTitle = dashParts[2].trim();
      }
    }
  }

  const firstAttempt = await lookupPair({
    title: primaryTitle,
    artist: parsed.artist,
    album: opts.album,
    durationSec: opts.duration,
    rawQuery,
  });

  if (firstAttempt.result) {
    return firstAttempt.result;
  }

  // If the user typed "Title - Artist" instead of "Artist - Title" (no explicit artist arg),
  // try the swapped pair strictly before reporting not found.
  let secondError = null;
  if (!explicitArtist && parsed.artistExplicit && parsed.artist) {
    const dashMatch = rawQuery.match(/^(.+?)\s+(?:[-–—|])\s+(.+)$/);
    if (dashMatch) {
      const swapped = await lookupPair({
        title: parsed.artist,
        artist: parsed.title,
        album: null,
        durationSec: opts.duration,
        rawQuery,
      });
      if (swapped.result) {
        return swapped.result;
      }
      secondError = swapped.error;
    }
  }

  const finalError = firstAttempt.error ?? secondError;
  if (finalError) {
    throw finalError;
  }

  return null;
}
