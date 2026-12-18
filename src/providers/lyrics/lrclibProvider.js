import { env } from '../../config/env.js';

const LRCLIB_BASE = 'https://lrclib.net/api';

function cleanTrackTitle(title) {
  return String(title ?? '')
    .replace(/\([^)]*(?:official|audio|video|remix|edit|feat\.?|ft\.?|vol\.?|edition)[^)]*\)/gi, '')
    .replace(/\[[^\]]*(?:official|audio|video|remix|edit|feat\.?|ft\.?)[^\]]*\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Fetches lyrics (plain and synced LRC when available) from the legitimate LRCLIB API.
 * No API key required.
 *
 * @param {string} query Free-text query or track title
 * @param {string | null} [artistHint=null] Optional artist hint when looking up current track
 * @returns {Promise<object | null>}
 */
export async function fetchLyrics(query, artistHint = null) {
  const cleanedQuery = cleanTrackTitle(query) || String(query ?? '').trim();
  const headers = {
    Accept: 'application/json',
    'User-Agent': env.LRCLIB_USER_AGENT,
  };

  // Prefer exact track+artist lookup when both are known
  if (artistHint) {
    const getUrl = new URL(`${LRCLIB_BASE}/get`);
    getUrl.searchParams.set('track_name', cleanedQuery);
    getUrl.searchParams.set('artist_name', artistHint.trim());

    try {
      const response = await fetch(getUrl, {
        headers,
        signal: AbortSignal.timeout(10000),
      });
      if (response.ok) {
        const match = await response.json();
        if (match?.plainLyrics || match?.syncedLyrics) {
          return {
            title: match.trackName || cleanedQuery,
            artist: match.artistName || artistHint,
            album: match.albumName || null,
            plainLyrics: match.plainLyrics || null,
            syncedLyrics: match.syncedLyrics || null,
            instrumental: Boolean(match.instrumental),
            source: 'LRCLIB',
          };
        }
      }
    } catch {
      // Fall through to search endpoint
    }
  }

  const searchQuery = artistHint ? `${artistHint} ${cleanedQuery}` : cleanedQuery;
  const searchUrl = new URL(`${LRCLIB_BASE}/search`);
  searchUrl.searchParams.set('q', searchQuery.trim());

  const response = await fetch(searchUrl, {
    headers,
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    throw new Error(`LRCLIB returned HTTP ${response.status}`);
  }

  const results = await response.json();
  if (!Array.isArray(results) || results.length === 0) {
    return null;
  }

  const best =
    results.find((item) => item?.syncedLyrics && item?.plainLyrics) ||
    results.find((item) => item?.plainLyrics) ||
    results.find((item) => item?.syncedLyrics) ||
    results[0];

  if (!best) return null;

  return {
    title: best.trackName || cleanedQuery,
    artist: best.artistName || 'Unknown Artist',
    album: best.albumName || null,
    plainLyrics: best.plainLyrics || null,
    syncedLyrics: best.syncedLyrics || null,
    instrumental: Boolean(best.instrumental),
    source: 'LRCLIB',
  };
}
