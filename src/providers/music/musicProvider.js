import { Readable } from 'node:stream';
import { logger } from '../../utils/logger.js';
import {
  getAudiusTrending,
  resolveAudiusStreamUrl,
  searchAudiusTracks,
} from './audiusProvider.js';
import { isPrivateOrLocalHostname, tryParseDirectAudioUrl } from './directUrlProvider.js';
import {
  getJamendoStreamUrl,
  isJamendoEnabled,
  searchJamendoTracks,
} from './jamendoProvider.js';

const MAX_REDIRECTS = 5;

/**
 * Provider-independent music resolution facade.
 * Legally sourced order:
 * 1. Direct public audio URLs (.mp3, .ogg, .wav, .flac, .m4a, .aac, .opus)
 * 2. Official Audius Public API (free, full tracks, no API key required)
 * 3. Optional Official Jamendo v3 API (Creative Commons tracks when JAMENDO_CLIENT_ID is set)
 */
export async function searchTracks(query, limit = 8) {
  const directTrack = tryParseDirectAudioUrl(query);
  if (directTrack) {
    return [directTrack];
  }

  const results = [];
  const errors = [];

  try {
    const audiusResults = await searchAudiusTracks(query, limit);
    results.push(...audiusResults);
  } catch (error) {
    errors.push(error);
    logger.warn('MusicProvider', 'Audius search failed.', error);
  }

  if (results.length < limit && isJamendoEnabled()) {
    try {
      const jamendoResults = await searchJamendoTracks(query, limit - results.length);
      results.push(...jamendoResults);
    } catch (error) {
      errors.push(error);
      logger.warn('MusicProvider', 'Jamendo search failed.', error);
    }
  }

  if (results.length === 0 && errors.length > 0) {
    throw new Error('Music search is temporarily unavailable. Please try again in a moment.');
  }

  return results.slice(0, limit);
}

/**
 * Resolves the initial playable HTTP audio stream URL for a normalized track object.
 *
 * @param {object} track
 * @returns {Promise<string | null>}
 */
export async function resolveStreamUrl(track) {
  if (!track) return null;
  if (track.provider === 'direct') {
    const validated = tryParseDirectAudioUrl(track.streamUrl || track.id);
    return validated?.streamUrl ?? null;
  }
  if (track.provider === 'audius') {
    if (track.id) return resolveAudiusStreamUrl(track.id);
    return track.streamUrl ?? null;
  }
  if (track.provider === 'jamendo') {
    if (track.streamUrl) return track.streamUrl;
    if (track.id) return getJamendoStreamUrl(track.id);
  }
  return track.streamUrl ?? null;
}

/**
 * Opens an audio stream directly in Node.js (using native fetch/undici) so FFmpeg
 * reads raw audio bytes from stdin (pipe:0) instead of performing HTTPS/TLS/DNS
 * lookups inside a statically linked glibc binary (which causes SIGSEGV on Linux).
 *
 * @param {object} track
 * @param {{ signal?: AbortSignal }} [options]
 * @returns {Promise<{ stream: import('node:stream').Readable, finalUrl: string, host: string, status: number, contentType: string, contentLength: number | null }>}
 */
export async function openAudioStream(track, { signal } = {}) {
  const initialUrl = await resolveStreamUrl(track);
  if (!initialUrl) {
    throw new Error(`Could not resolve a playable audio stream for "${track?.title ?? 'track'}".`);
  }

  let currentUrl = initialUrl;
  const checkSsrf = track?.provider === 'direct';

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    let parsed;
    try {
      parsed = new URL(currentUrl);
    } catch {
      throw new Error('Resolved audio stream URL is invalid.');
    }

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error(`Unsupported audio stream protocol: ${parsed.protocol}`);
    }

    if (checkSsrf && isPrivateOrLocalHostname(parsed.hostname)) {
      throw new Error('Redirect to a private, loopback, or internal audio URL was blocked.');
    }

    const response = await fetch(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        Accept: 'audio/*,*/*;q=0.8',
        'User-Agent': 'VOL-07/1.0.0',
      },
      signal,
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      await response.body?.cancel().catch(() => {});
      if (!location) {
        throw new Error(`Audio stream redirect (HTTP ${response.status}) was missing a Location header.`);
      }
      if (hop === MAX_REDIRECTS) {
        throw new Error('Audio stream exceeded maximum redirect hops.');
      }
      currentUrl = new URL(location, currentUrl).href;
      continue;
    }

    if (!response.ok && response.status !== 206) {
      await response.body?.cancel().catch(() => {});
      throw new Error(`Audio stream returned HTTP ${response.status} from ${parsed.hostname}.`);
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (
      contentType &&
      (contentType.includes('text/html') || contentType.includes('application/json'))
    ) {
      await response.body?.cancel().catch(() => {});
      throw new Error(`Audio stream returned non-audio content (${contentType}).`);
    }

    if (!response.body) {
      throw new Error('Audio stream response contained no readable body.');
    }

    const rawLength = response.headers.get('content-length');
    const contentLength = rawLength ? Number.parseInt(rawLength, 10) : null;

    return {
      stream: Readable.fromWeb(response.body),
      finalUrl: currentUrl,
      host: parsed.hostname,
      status: response.status,
      contentType: contentType || 'unknown',
      contentLength: Number.isFinite(contentLength) ? contentLength : null,
    };
  }

  throw new Error('Could not open audio stream.');
}

/**
 * Discovers a next track for autoplay based on the previous track's genre,
 * avoiding recently played track IDs.
 *
 * @param {object | null} lastTrack
 * @param {Set<string>} [recentIds]
 * @returns {Promise<object | null>}
 */
export async function findAutoplayTrack(lastTrack, recentIds = new Set()) {
  const genre = lastTrack?.genre ?? null;
  let candidates = await getAudiusTrending(genre, 20);

  if (candidates.length === 0 && genre) {
    candidates = await getAudiusTrending(null, 20);
  }

  const fresh = candidates.filter(
    (track) => !recentIds.has(`${track.provider}:${track.id}`)
  );
  const pool = fresh.length > 0 ? fresh : candidates;

  if (pool.length === 0) return null;
  const pickIndex = Math.floor(Math.random() * Math.min(pool.length, 10));
  return pool[pickIndex];
}
