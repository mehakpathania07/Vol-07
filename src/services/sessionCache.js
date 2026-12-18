/**
 * Lightweight in-memory TTL cache for interactive /search select menus and /lyrics pagination.
 */
const DEFAULT_TTL_MS = 5 * 60 * 1000;

const searchCache = new Map();
const lyricsCache = new Map();

function pruneExpired(map) {
  const now = Date.now();
  for (const [key, entry] of map.entries()) {
    if (entry.expiresAt <= now) {
      map.delete(key);
    }
  }
}

export function saveSearchResults(key, tracks) {
  pruneExpired(searchCache);
  searchCache.set(key, {
    tracks,
    expiresAt: Date.now() + DEFAULT_TTL_MS,
  });
}

export function getSearchResults(key) {
  const entry = searchCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    searchCache.delete(key);
    return null;
  }
  return entry.tracks;
}

export function saveLyricsSession(key, session) {
  pruneExpired(lyricsCache);
  lyricsCache.set(key, {
    ...session,
    expiresAt: Date.now() + DEFAULT_TTL_MS,
  });
}

export function getLyricsSession(key) {
  const entry = lyricsCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    lyricsCache.delete(key);
    return null;
  }
  return entry;
}
