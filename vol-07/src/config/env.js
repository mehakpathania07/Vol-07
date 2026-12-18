import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';

const ENV_FILE_PATH = fileURLToPath(new URL('../../.env', import.meta.url));
dotenv.config({ path: ENV_FILE_PATH });

const REQUIRED_KEYS = ['DISCORD_TOKEN', 'DISCORD_CLIENT_ID'];

/**
 * Validates that required environment variables are configured and non-placeholder.
 * Fails fast with clear instructions to prevent silent runtime misconfiguration.
 */
export function validateEnv() {
  const missing = REQUIRED_KEYS.filter((key) => {
    const val = process.env[key]?.trim();
    return !val || val.startsWith('your_');
  });

  if (missing.length > 0) {
    throw new Error(
      `[VOL-07 ENV] Missing or placeholder required environment variables: ${missing.join(', ')}.\n` +
        'Copy ".env.example" to ".env" and enter your Discord bot credentials before starting.'
    );
  }
}

const parsedVolume = Number.parseInt(process.env.DEFAULT_VOLUME ?? '75', 10);

export const env = Object.freeze({
  DISCORD_TOKEN: process.env.DISCORD_TOKEN?.trim() ?? '',
  DISCORD_CLIENT_ID: process.env.DISCORD_CLIENT_ID?.trim() ?? '',
  DISCORD_GUILD_ID: process.env.DISCORD_GUILD_ID?.trim() || null,
  NODE_ENV: process.env.NODE_ENV?.trim() || 'development',
  LOG_LEVEL: (process.env.LOG_LEVEL?.trim() || 'info').toLowerCase(),
  DEFAULT_VOLUME: Number.isFinite(parsedVolume)
    ? Math.min(Math.max(parsedVolume, 1), 150)
    : 75,
  SQLITE_DB_PATH: process.env.SQLITE_DB_PATH?.trim() || './data/vol07.sqlite',
  MUSIC_PROVIDER: process.env.MUSIC_PROVIDER?.trim() || 'none',
  LYRICS_API_KEY: process.env.LYRICS_API_KEY?.trim() || null,
});
