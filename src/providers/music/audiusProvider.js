import { env } from '../../config/env.js';

const AUDIUS_API_BASE = 'https://api.audius.co/v1';

function normalizeAudiusTrack(raw) {
  if (!raw?.id || !raw?.title) return null;
  const artwork =
    raw.artwork?.['480x480'] ||
    raw.artwork?.['1000x1000'] ||
    raw.artwork?.['150x150'] ||
    null;

  const permalink = raw.permalink
    ? raw.permalink.startsWith('http')
      ? raw.permalink
      : `https://audius.co${raw.permalink}`
    : null;

  return {
    provider: 'audius',
    id: String(raw.id),
    title: String(raw.title).trim(),
    artist: String(raw.user?.name ?? 'Unknown Artist').trim(),
    duration: Number(raw.duration) || 0,
    artworkUrl: artwork,
    permalink,
    genre: raw.genre ? String(raw.genre).trim() : null,
    streamUrl: `${AUDIUS_API_BASE}/tracks/${encodeURIComponent(raw.id)}/stream?app_name=${encodeURIComponent(env.AUDIUS_APP_NAME)}`,
  };
}

/**
 * Searches official Audius public API for legally streamable full tracks.
 *
 * @param {string} query
 * @param {number} [limit=5]
 * @returns {Promise<Array<object>>}
 */
export async function searchAudiusTracks(query, limit = 5) {
  const url = new URL(`${AUDIUS_API_BASE}/tracks/search`);
  url.searchParams.set('query', query);
  url.searchParams.set('limit', String(Math.min(Math.max(limit, 1), 15)));
  url.searchParams.set('app_name', env.AUDIUS_APP_NAME);

  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    throw new Error(`Audius search returned HTTP ${response.status}`);
  }

  const payload = await response.json();
  const items = Array.isArray(payload?.data) ? payload.data : [];

  return items
    .filter((item) => item?.is_streamable !== false && !item?.is_delete)
    .map(normalizeAudiusTrack)
    .filter(Boolean)
    .slice(0, limit);
}

/**
 * Fetches trending tracks from Audius (optionally filtered by genre) for autoplay.
 *
 * @param {string | null} [genre=null]
 * @param {number} [limit=10]
 * @returns {Promise<Array<object>>}
 */
export async function getAudiusTrending(genre = null, limit = 10) {
  const url = new URL(`${AUDIUS_API_BASE}/tracks/trending`);
  url.searchParams.set('limit', String(Math.min(Math.max(limit, 1), 25)));
  url.searchParams.set('app_name', env.AUDIUS_APP_NAME);
  if (genre) {
    url.searchParams.set('genre', genre);
  }

  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    return [];
  }

  const payload = await response.json();
  const items = Array.isArray(payload?.data) ? payload.data : [];

  return items
    .filter((item) => item?.is_streamable !== false && !item?.is_delete)
    .map(normalizeAudiusTrack)
    .filter(Boolean);
}

export function resolveAudiusStreamUrl(trackId) {
  return `${AUDIUS_API_BASE}/tracks/${encodeURIComponent(trackId)}/stream?app_name=${encodeURIComponent(env.AUDIUS_APP_NAME)}`;
}
