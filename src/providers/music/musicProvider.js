import { logger } from '../../utils/logger.js';
import {
  getAudiusTrending,
  resolveVerifiedAudiusStreamUrl,
  searchAudiusTracks,
} from './audiusProvider.js';
import { tryParseDirectAudioUrl } from './directUrlProvider.js';
import {
  getJamendoStreamUrl,
  isJamendoEnabled,
  searchJamendoTracks,
} from './jamendoProvider.js';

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
 * Resolves a playable HTTP audio stream URL for a normalized track object.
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
    if (track.id) return resolveVerifiedAudiusStreamUrl(track.id);
    return track.streamUrl ?? null;
  }
  if (track.provider === 'jamendo') {
    if (track.streamUrl) return track.streamUrl;
    if (track.id) return getJamendoStreamUrl(track.id);
  }
  return track.streamUrl ?? null;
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
