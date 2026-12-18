import crypto from 'node:crypto';
import { LyricsApiError } from '../providers/lyrics/lrclibProvider.js';
import { saveLyricsSession } from './sessionCache.js';
import { createVol07Embed } from '../utils/embedBuilder.js';
import { parseLrcEntries, truncate } from '../utils/format.js';

/**
 * Copyright-respecting excerpt limits.
 * VOL-07 displays short attributed excerpts rather than reproducing entire copyrighted songs.
 */
export const MAX_EXCERPT_LINES = 10;
export const MAX_EXCERPT_CHARS = 700;

/**
 * Builds a short, copyright-safe plain excerpt from full plain lyrics text.
 *
 * @param {string} plainLyrics
 * @returns {{ text: string, omittedLines: number, totalLines: number }}
 */
export function buildPlainExcerpt(plainLyrics) {
  const allNonEmpty = String(plainLyrics ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (allNonEmpty.length === 0) {
    return { text: 'No plain lyrics text available.', omittedLines: 0, totalLines: 0 };
  }

  const selected = [];
  let charCount = 0;

  for (const line of allNonEmpty) {
    if (selected.length >= MAX_EXCERPT_LINES) break;
    const additionLen = selected.length > 0 ? line.length + 1 : line.length;
    if (selected.length > 0 && charCount + additionLen > MAX_EXCERPT_CHARS) break;
    const safeLine = line.length > MAX_EXCERPT_CHARS ? truncate(line, MAX_EXCERPT_CHARS) : line;
    selected.push(safeLine);
    charCount += selected.length > 1 ? safeLine.length + 1 : safeLine.length;
  }

  const omittedLines = Math.max(0, allNonEmpty.length - selected.length);
  let text = selected.join('\n');
  if (omittedLines > 0) {
    text += `\n\n*… Excerpt capped (${omittedLines} more lines omitted to respect copyright).*`;
  }

  return { text, omittedLines, totalLines: allNonEmpty.length };
}

/**
 * Builds a short, copyright-safe synchronized LRC excerpt.
 * When `elapsedSec` is provided (from live playback), centers the window around
 * the active line so users see live timestamped lyrics without dumping the full song.
 *
 * @param {string} syncedLyrics
 * @param {number | null} [elapsedSec=null]
 * @returns {{ text: string, omittedLines: number, totalLines: number, windowStart: number, windowEnd: number, activeIndex: number }}
 */
export function buildSyncedExcerpt(syncedLyrics, elapsedSec = null) {
  const entries = parseLrcEntries(syncedLyrics);
  if (entries.length === 0) {
    return {
      text: 'No timestamped LRC lines available.',
      omittedLines: 0,
      totalLines: 0,
      windowStart: 0,
      windowEnd: 0,
      activeIndex: -1,
    };
  }

  let activeIndex = -1;
  let start = 0;

  if (typeof elapsedSec === 'number' && Number.isFinite(elapsedSec) && elapsedSec >= 0) {
    for (let i = 0; i < entries.length; i += 1) {
      if (entries[i].timeSec <= elapsedSec + 0.5) {
        activeIndex = i;
      } else {
        break;
      }
    }
    const anchor = activeIndex >= 0 ? activeIndex : 0;
    start = Math.max(0, anchor - 2);
    if (start + MAX_EXCERPT_LINES > entries.length) {
      start = Math.max(0, entries.length - MAX_EXCERPT_LINES);
    }
  }

  const selected = [];
  let charCount = 0;
  let end = start;

  for (let i = start; i < entries.length && selected.length < MAX_EXCERPT_LINES; i += 1) {
    const entry = entries[i];
    const isActive = i === activeIndex;
    const formatted = isActive
      ? `▶ \`${entry.label}\` **${entry.text}**`
      : `\`${entry.label}\` ${entry.text}`;
    const addLen = selected.length > 0 ? formatted.length + 1 : formatted.length;
    if (selected.length > 0 && charCount + addLen > MAX_EXCERPT_CHARS) break;
    selected.push(formatted);
    charCount += addLen;
    end = i + 1;
  }

  const omittedLines = Math.max(0, entries.length - selected.length);
  let text = selected.join('\n');
  if (omittedLines > 0) {
    text += `\n\n*… Excerpt capped (${omittedLines} more lines omitted to respect copyright).*`;
  }

  return {
    text,
    omittedLines,
    totalLines: entries.length,
    windowStart: start,
    windowEnd: end,
    activeIndex,
  };
}

/**
 * Renders the current excerpt text for a cached lyrics session.
 */
export function renderLyricsSessionExcerpt(session, elapsedSec = null) {
  if (session.mode === 'synced' && session.syncedLyrics) {
    return buildSyncedExcerpt(session.syncedLyrics, elapsedSec);
  }
  if (session.plainLyrics) {
    return buildPlainExcerpt(session.plainLyrics);
  }
  if (session.syncedLyrics) {
    return buildSyncedExcerpt(session.syncedLyrics, elapsedSec);
  }
  return { text: 'No lyrics content available.', omittedLines: 0, totalLines: 0 };
}

/**
 * Creates and caches an interactive lyrics session shared by `/lyrics` and the Now Playing button.
 *
 * @param {object} result Result from `fetchLyrics()`
 * @param {object} [options]
 * @param {boolean | null} [options.preferSynced=null] null = auto-prefer synced LRC when available
 * @param {string | null} [options.guildId=null]
 * @param {string | null} [options.trackKey=null] Used to keep live sync bound to the same track
 * @param {number | null} [options.elapsedSec=null]
 */
export function createLyricsSession(result, options = {}) {
  const { preferSynced = null, guildId = null, trackKey = null, elapsedSec = null } = options;

  let mode = 'plain';
  let fallbackNote = null;

  if (preferSynced === false) {
    mode = result.hasPlain ? 'plain' : 'synced';
    if (!result.hasPlain && result.hasSynced) {
      fallbackNote = 'Plain lyrics are unavailable on LRCLIB; showing synchronized LRC excerpt instead.';
    }
  } else {
    // Auto-prefer synced LRC when available; fall back cleanly to plain lyrics
    mode = result.hasSynced ? 'synced' : 'plain';
    if (preferSynced === true && !result.hasSynced && result.hasPlain) {
      fallbackNote = 'Synchronized LRC timestamps are unavailable for this track; showing plain excerpt.';
    }
  }

  const sessionId = crypto.randomBytes(6).toString('hex');
  const session = {
    id: sessionId,
    title: result.title,
    artist: result.artist,
    album: result.album,
    duration: result.duration,
    source: result.source,
    sourceUrl: result.sourceUrl || 'https://lrclib.net',
    plainLyrics: result.plainLyrics,
    syncedLyrics: result.syncedLyrics,
    hasPlain: result.hasPlain,
    hasSynced: result.hasSynced,
    mode,
    fallbackNote,
    guildId,
    trackKey,
  };

  session.excerpt = renderLyricsSessionExcerpt(session, mode === 'synced' ? elapsedSec : null);
  saveLyricsSession(sessionId, session);
  return { sessionId, session };
}

/**
 * Generates a stable key representing a currently playing track for live sync checks.
 */
export function buildTrackSyncKey(track) {
  if (!track) return null;
  return `${track.provider ?? 'unknown'}:${track.trackId ?? track.id ?? track.title}:${track.artist ?? ''}`;
}

export function buildLyricsNotFoundEmbed(query, artist = null) {
  const label = artist
    ? `**${truncate(query, 65)}** by **${truncate(artist, 50)}**`
    : `**${truncate(query, 80)}**`;

  return createVol07Embed({ tone: 'plum', includeThumbnail: false })
    .setTitle('Lyrics Not Found')
    .setDescription(
      `No matching lyrics were found on **LRCLIB** for ${label}.\n\n` +
        'VOL-07 strictly checks both song title and artist so it never shows lyrics from an unrelated song or cover.\n\n' +
        '**Tips:**\n' +
        '• Try specifying both options: `/lyrics query:"Song Title" artist:"Artist Name"`\n' +
        '• Remove extra labels like *(Remix)*, *(Official Video)*, or *(Slowed)*'
    );
}

export function buildLyricsErrorEmbed(error) {
  const isTyped = error instanceof LyricsApiError;
  const message = isTyped
    ? error.message
    : 'Could not reach LRCLIB right now. Please try again in a moment.';

  const title =
    isTyped && error.code === 'TIMEOUT'
      ? 'Lyrics Request Timed Out'
      : isTyped && error.code === 'RATE_LIMITED'
        ? 'Lyrics Temporarily Rate-Limited'
        : 'Lyrics Service Unavailable';

  return createVol07Embed({ tone: 'plum', includeThumbnail: false })
    .setTitle(title)
    .setDescription(message);
}

export function buildInstrumentalEmbed(result) {
  return createVol07Embed({ tone: 'silver', includeThumbnail: false })
    .setTitle(`${truncate(result.title, 70)} — Instrumental`)
    .setDescription(
      `*${truncate(result.artist, 60)}*\n\nThis track is marked as **instrumental** on LRCLIB — there are no vocal lyrics to display.`
    )
    .addFields(
      { name: 'Artist', value: truncate(result.artist, 60), inline: true },
      ...(result.album ? [{ name: 'Album', value: truncate(result.album, 60), inline: true }] : []),
      { name: 'Source', value: '`LRCLIB`', inline: true }
    );
}
