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
    handle: raw.user?.handle ? String(raw.user.handle).trim() : null,
    isVerified: Boolean(raw.user?.is_verified),
    album: raw.album_backlink?.playlist_name
      ? String(raw.album_backlink.playlist_name).trim()
      : null,
    releaseDate: raw.release_date ? String(raw.release_date).slice(0, 10) : null,
    duration: Number(raw.duration) || 0,
    playCount: Number(raw.play_count) || 0,
    isRemix: Boolean(raw.remix_of?.tracks?.length),
    isCover: Boolean(raw.cover_original_song_title || raw.cover_original_artist),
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
 * @param {number} [limit=15]
 * @returns {Promise<Array<object>>}
 */
export async function searchAudiusTracks(query, limit = 15) {
  const url = new URL(`${AUDIUS_API_BASE}/tracks/search`);
  url.searchParams.set('query', query);
  url.searchParams.set('limit', String(Math.min(Math.max(limit, 1), 25)));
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

/**
 * Resolves Audius redirects and verifies that the final stream URL returns
 * HTTP 200/206 playable audio before handing it to FFmpeg.
 *
 * @param {string} trackId
 * @returns {Promise<string>}
 */
export async function resolveVerifiedAudiusStreamUrl(trackId) {
  let currentUrl = resolveAudiusStreamUrl(trackId);

  for (let hop = 0; hop < 4; hop += 1) {
    const response = await fetch(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        Range: 'bytes=0-1023',
        Accept: 'audio/*,*/*;q=0.8',
      },
      signal: AbortSignal.timeout(10000),
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        throw new Error(`Audius stream redirect (HTTP ${response.status}) missing Location header.`);
      }
      currentUrl = new URL(location, currentUrl).href;
      await response.body?.cancel().catch(() => {});
      continue;
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    await response.body?.cancel().catch(() => {});

    if (response.status === 405 || response.status === 416) {
      // Node does not support Range probe on this edge; let FFmpeg open the resolved URL directly
      return currentUrl;
    }

    if (!response.ok && response.status !== 206) {
      throw new Error(`Audius audio stream returned HTTP ${response.status}.`);
    }

    if (contentType && (contentType.includes('text/html') || contentType.includes('application/json'))) {
      throw new Error(`Audius stream returned non-audio content (${contentType}).`);
    }

    return currentUrl;
  }

  return currentUrl;
}
