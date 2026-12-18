import { env } from '../../config/env.js';

const JAMENDO_API_BASE = 'https://api.jamendo.com/v3.0';

function normalizeJamendoTrack(raw) {
  if (!raw?.id || !raw?.name || !raw?.audio) return null;
  return {
    provider: 'jamendo',
    id: String(raw.id),
    title: String(raw.name).trim(),
    artist: String(raw.artist_name ?? 'Unknown Artist').trim(),
    duration: Number(raw.duration) || 0,
    artworkUrl: raw.album_image || raw.image || null,
    permalink: raw.shareurl || null,
    genre: null,
    streamUrl: String(raw.audio),
  };
}

export function isJamendoEnabled() {
  return Boolean(env.JAMENDO_CLIENT_ID);
}

/**
 * Searches official Jamendo v3 API for Creative Commons full tracks when JAMENDO_CLIENT_ID is set.
 *
 * @param {string} query
 * @param {number} [limit=5]
 * @returns {Promise<Array<object>>}
 */
export async function searchJamendoTracks(query, limit = 5) {
  if (!env.JAMENDO_CLIENT_ID) return [];

  const url = new URL(`${JAMENDO_API_BASE}/tracks/`);
  url.searchParams.set('client_id', env.JAMENDO_CLIENT_ID);
  url.searchParams.set('format', 'json');
  url.searchParams.set('limit', String(Math.min(Math.max(limit, 1), 15)));
  url.searchParams.set('search', query);
  url.searchParams.set('audioformat', 'mp32');

  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    throw new Error(`Jamendo search returned HTTP ${response.status}`);
  }

  const payload = await response.json();
  const items = Array.isArray(payload?.results) ? payload.results : [];
  return items.map(normalizeJamendoTrack).filter(Boolean).slice(0, limit);
}

export async function getJamendoStreamUrl(trackId) {
  if (!env.JAMENDO_CLIENT_ID) return null;

  const url = new URL(`${JAMENDO_API_BASE}/tracks/`);
  url.searchParams.set('client_id', env.JAMENDO_CLIENT_ID);
  url.searchParams.set('format', 'json');
  url.searchParams.set('id', String(trackId));
  url.searchParams.set('audioformat', 'mp32');

  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) return null;
  const payload = await response.json();
  return payload?.results?.[0]?.audio ?? null;
}
