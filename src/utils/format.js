/**
 * Formatting and text utilities for VOL-07.
 */

export function formatDuration(totalSeconds) {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  if (safe === 0) return 'Live / Unknown';
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const mm = hours > 0 ? String(minutes).padStart(2, '0') : String(minutes);
  const ss = String(seconds).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function buildProgressBar(elapsedSec, totalSec, width = 16) {
  if (!totalSec || totalSec <= 0) {
    return `${'─'.repeat(width)} ◉ LIVE`;
  }
  const ratio = Math.min(Math.max(elapsedSec / totalSec, 0), 1);
  const knobIndex = Math.min(width - 1, Math.floor(ratio * width));
  let bar = '';
  for (let i = 0; i < width; i += 1) {
    bar += i === knobIndex ? '◉' : i < knobIndex ? '━' : '─';
  }
  return bar;
}

export function truncate(text, max = 100) {
  const str = String(text ?? '').trim();
  if (str.length <= max) return str;
  return `${str.slice(0, Math.max(0, max - 1))}…`;
}

export function paginateLines(lines, maxChars = 3500) {
  const pages = [];
  let current = '';

  for (const rawLine of lines) {
    const line = String(rawLine);
    const addition = current ? `\n${line}` : line;
    if (current && current.length + addition.length > maxChars) {
      pages.push(current);
      current = line.slice(0, maxChars);
    } else if (!current && line.length > maxChars) {
      pages.push(line.slice(0, maxChars));
    } else {
      current += addition;
    }
  }

  if (current) {
    pages.push(current);
  }

  return pages.length > 0 ? pages : ['No content available.'];
}

export function formatSyncedLyrics(lrcText) {
  const lines = String(lrcText ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  return lines
    .map((line) => {
      const match = line.match(/^\[(\d{2}:\d{2})(?:\.\d{1,3})?\]\s*(.*)$/);
      if (!match) return line;
      const [, timestamp, text] = match;
      if (!text) return null;
      return `\`${timestamp}\` ${text}`;
    })
    .filter(Boolean);
}

export function parseLrcEntries(lrcText) {
  const entries = [];
  const lines = String(lrcText ?? '').split(/\r?\n/);

  for (const line of lines) {
    const match = line.trim().match(/^\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)$/);
    if (!match) continue;
    const minutes = Number.parseInt(match[1], 10);
    const seconds = Number.parseInt(match[2], 10);
    const msRaw = match[3] ?? '0';
    const ms = Number.parseInt(msRaw.padEnd(3, '0').slice(0, 3), 10);
    const text = match[4].trim();
    if (!text) continue;
    entries.push({
      timeSec: minutes * 60 + seconds + ms / 1000,
      label: `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`,
      text,
    });
  }

  return entries;
}
