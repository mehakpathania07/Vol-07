import path from 'node:path';

const ALLOWED_AUDIO_EXTENSIONS = new Set([
  '.mp3',
  '.ogg',
  '.opus',
  '.wav',
  '.flac',
  '.m4a',
  '.aac',
  '.webm',
]);

export function isPrivateOrLocalHostname(hostname) {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    lower === 'localhost' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  if (/^127\./.test(lower)) return true;
  if (/^10\./.test(lower)) return true;
  if (/^192\.168\./.test(lower)) return true;
  if (/^169\.254\./.test(lower)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(lower)) return true;
  if (/^fc00:|^fd[0-9a-f]{2}:|^fe80:/i.test(lower)) return true;
  return false;
}

/**
 * Checks if a user input looks like a public direct audio URL (blocking private IPs / SSRF).
 *
 * @param {string} input
 * @returns {object | null}
 */
export function tryParseDirectAudioUrl(input) {
  const trimmed = String(input ?? '').trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  if (isPrivateOrLocalHostname(parsed.hostname)) {
    throw new Error('Private, loopback, or internal audio URLs are not allowed.');
  }

  const ext = path.extname(parsed.pathname).toLowerCase();
  if (!ALLOWED_AUDIO_EXTENSIONS.has(ext)) {
    // Reject web pages (such as YouTube/Spotify links) cleanly instead of attempting to scrape them
    throw new Error(
      'Unsupported URL. VOL-07 supports song search (via Audius/Jamendo) or direct public audio links (.mp3, .ogg, .wav, .flac, .m4a, .aac, .opus) and does not scrape YouTube or Spotify.'
    );
  }

  const rawFile = decodeURIComponent(path.basename(parsed.pathname, ext))
    .replace(/[-_]+/g, ' ')
    .trim();

  return {
    provider: 'direct',
    id: trimmed,
    title: rawFile || 'Direct Audio Stream',
    artist: parsed.hostname,
    duration: 0,
    artworkUrl: null,
    permalink: trimmed,
    genre: null,
    streamUrl: trimmed,
  };
}
