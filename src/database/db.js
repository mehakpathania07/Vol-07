import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

let dbInstance = null;

function resolveDbPath(customPath = null) {
  const target = customPath ?? env.SQLITE_DB_PATH;
  if (target === ':memory:') return target;
  return path.resolve(process.cwd(), target);
}

/**
 * Initializes the built-in Node.js SQLite database (`node:sqlite`, zero native compilation)
 * and ensures all required tables and indexes exist.
 *
 * @param {string | null} [customPath=null] Optional path override (useful for tests with `:memory:`)
 * @returns {DatabaseSync}
 */
export function initDatabase(customPath = null) {
  if (dbInstance && !customPath) {
    return dbInstance;
  }

  const dbPath = resolveDbPath(customPath);
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS guild_settings (
      guild_id TEXT PRIMARY KEY,
      volume INTEGER NOT NULL DEFAULT 75,
      autoplay INTEGER NOT NULL DEFAULT 0,
      repeat_mode TEXT NOT NULL DEFAULT 'off',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS playlists (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      name TEXT NOT NULL COLLATE NOCASE,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (guild_id, name)
    );

    CREATE TABLE IF NOT EXISTS playlist_tracks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      playlist_id INTEGER NOT NULL,
      position INTEGER NOT NULL,
      provider TEXT NOT NULL,
      track_id TEXT,
      title TEXT NOT NULL,
      artist TEXT NOT NULL,
      album TEXT,
      duration_sec INTEGER NOT NULL DEFAULT 0,
      artwork_url TEXT,
      permalink TEXT,
      stream_url TEXT,
      genre TEXT,
      added_by TEXT NOT NULL,
      added_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (playlist_id) REFERENCES playlists(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_playlists_guild ON playlists (guild_id);
    CREATE INDEX IF NOT EXISTS idx_playlist_tracks_playlist ON playlist_tracks (playlist_id, position);
  `);

  // Non-destructive migration for existing SQLite databases created before album metadata was added
  const cols = db.prepare('PRAGMA table_info(playlist_tracks)').all();
  if (!cols.some((col) => col.name === 'album')) {
    db.exec('ALTER TABLE playlist_tracks ADD COLUMN album TEXT');
  }

  dbInstance = db;
  logger.info('Database', `SQLite initialized (${dbPath === ':memory:' ? 'in-memory' : dbPath}).`);
  return db;
}

export function getDb() {
  if (!dbInstance) {
    return initDatabase();
  }
  return dbInstance;
}

export function closeDatabase() {
  if (dbInstance) {
    try {
      dbInstance.close();
      logger.info('Database', 'SQLite connection closed.');
    } catch (error) {
      logger.warn('Database', 'Failed to close SQLite connection cleanly.', error);
    }
    dbInstance = null;
  }
}

export function getGuildSettings(guildId) {
  const db = getDb();
  const row = db
    .prepare('SELECT guild_id, volume, autoplay, repeat_mode FROM guild_settings WHERE guild_id = ?')
    .get(guildId);

  if (!row) {
    return {
      guildId,
      volume: env.DEFAULT_VOLUME,
      autoplay: false,
      repeatMode: 'off',
    };
  }

  return {
    guildId: row.guild_id,
    volume: Number.isFinite(row.volume) ? Math.min(Math.max(row.volume, 0), 150) : env.DEFAULT_VOLUME,
    autoplay: Boolean(row.autoplay),
    repeatMode: ['off', 'track', 'queue'].includes(row.repeat_mode) ? row.repeat_mode : 'off',
  };
}

export function saveGuildSettings(guildId, partial) {
  const db = getDb();
  const current = getGuildSettings(guildId);
  const nextVolume =
    partial.volume !== undefined
      ? Math.min(Math.max(Math.round(partial.volume), 0), 150)
      : current.volume;
  const nextAutoplay = partial.autoplay !== undefined ? Boolean(partial.autoplay) : current.autoplay;
  const nextRepeat =
    partial.repeatMode && ['off', 'track', 'queue'].includes(partial.repeatMode)
      ? partial.repeatMode
      : current.repeatMode;

  db.prepare(
    `INSERT INTO guild_settings (guild_id, volume, autoplay, repeat_mode, updated_at)
     VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT (guild_id) DO UPDATE SET
       volume = excluded.volume,
       autoplay = excluded.autoplay,
       repeat_mode = excluded.repeat_mode,
       updated_at = CURRENT_TIMESTAMP`
  ).run(guildId, nextVolume, nextAutoplay ? 1 : 0, nextRepeat);

  return {
    guildId,
    volume: nextVolume,
    autoplay: nextAutoplay,
    repeatMode: nextRepeat,
  };
}

export function createPlaylist(guildId, ownerId, name) {
  const db = getDb();
  const cleanName = name.trim();
  const existing = db
    .prepare('SELECT id FROM playlists WHERE guild_id = ? AND name = ?')
    .get(guildId, cleanName);

  if (existing) {
    return { ok: false, reason: 'exists' };
  }

  const result = db
    .prepare('INSERT INTO playlists (guild_id, owner_id, name) VALUES (?, ?, ?)')
    .run(guildId, ownerId, cleanName);

  return {
    ok: true,
    playlist: {
      id: Number(result.lastInsertRowid),
      guildId,
      ownerId,
      name: cleanName,
      trackCount: 0,
    },
  };
}

export function listPlaylists(guildId) {
  const db = getDb();
  return db
    .prepare(
      `SELECT p.id, p.name, p.owner_id AS ownerId, p.created_at AS createdAt,
              COUNT(t.id) AS trackCount
       FROM playlists p
       LEFT JOIN playlist_tracks t ON t.playlist_id = p.id
       WHERE p.guild_id = ?
       GROUP BY p.id
       ORDER BY p.name ASC`
    )
    .all(guildId);
}

export function getPlaylistByName(guildId, name) {
  const db = getDb();
  const playlist = db
    .prepare(
      `SELECT id, guild_id AS guildId, owner_id AS ownerId, name, created_at AS createdAt
       FROM playlists
       WHERE guild_id = ? AND name = ?`
    )
    .get(guildId, name.trim());

  if (!playlist) return null;

  const tracks = db
    .prepare(
      `SELECT id, position, provider, track_id AS trackId, title, artist, album,
              duration_sec AS duration, artwork_url AS artworkUrl,
              permalink, stream_url AS streamUrl, genre, added_by AS addedBy
       FROM playlist_tracks
       WHERE playlist_id = ?
       ORDER BY position ASC, id ASC`
    )
    .all(playlist.id);

  return {
    ...playlist,
    tracks,
  };
}

export function addTrackToPlaylist(guildId, name, track, userId) {
  const db = getDb();
  const playlist = db
    .prepare('SELECT id, name FROM playlists WHERE guild_id = ? AND name = ?')
    .get(guildId, name.trim());

  if (!playlist) {
    return { ok: false, reason: 'not_found' };
  }

  const maxRow = db
    .prepare('SELECT COALESCE(MAX(position), 0) AS maxPos FROM playlist_tracks WHERE playlist_id = ?')
    .get(playlist.id);
  const nextPosition = Number(maxRow?.maxPos ?? 0) + 1;

  db.prepare(
    `INSERT INTO playlist_tracks (
       playlist_id, position, provider, track_id, title, artist, album,
       duration_sec, artwork_url, permalink, stream_url, genre, added_by
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    playlist.id,
    nextPosition,
    track.provider ?? 'audius',
    track.id ?? null,
    track.title,
    track.artist ?? 'Unknown Artist',
    track.album ?? null,
    Math.max(0, Math.round(track.duration ?? 0)),
    track.artworkUrl ?? null,
    track.permalink ?? null,
    track.provider === 'direct' ? (track.streamUrl ?? null) : null,
    track.genre ?? null,
    userId
  );

  return { ok: true, position: nextPosition, playlistName: playlist.name };
}

export function removeTrackFromPlaylist(guildId, name, position) {
  const db = getDb();
  const playlist = db
    .prepare('SELECT id, name FROM playlists WHERE guild_id = ? AND name = ?')
    .get(guildId, name.trim());

  if (!playlist) {
    return { ok: false, reason: 'not_found' };
  }

  const track = db
    .prepare(
      'SELECT id, title, artist FROM playlist_tracks WHERE playlist_id = ? AND position = ?'
    )
    .get(playlist.id, position);

  if (!track) {
    return { ok: false, reason: 'invalid_position' };
  }

  db.prepare('DELETE FROM playlist_tracks WHERE id = ?').run(track.id);

  // Re-index remaining track positions sequentially
  const remaining = db
    .prepare('SELECT id FROM playlist_tracks WHERE playlist_id = ? ORDER BY position ASC, id ASC')
    .all(playlist.id);
  const updateStmt = db.prepare('UPDATE playlist_tracks SET position = ? WHERE id = ?');
  remaining.forEach((row, index) => {
    updateStmt.run(index + 1, row.id);
  });

  return { ok: true, removed: track, playlistName: playlist.name };
}

export function deletePlaylist(guildId, name) {
  const db = getDb();
  const result = db
    .prepare('DELETE FROM playlists WHERE guild_id = ? AND name = ?')
    .run(guildId, name.trim());

  return result.changes > 0;
}
