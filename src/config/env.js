import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';

const ENV_FILE_PATH = fileURLToPath(new URL('../../.env', import.meta.url));
dotenv.config({ path: ENV_FILE_PATH });

const REQUIRED_KEYS = ['DISCORD_TOKEN', 'DISCORD_CLIENT_ID'];
const SNOWFLAKE_REGEX = /^\d{17,20}$/;

function cleanEnvValue(value) {
  let trimmed = value?.trim() ?? '';
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  if (!trimmed || trimmed.startsWith('your_')) {
    return null;
  }
  return trimmed;
}

function cleanTokenValue(value) {
  const cleaned = cleanEnvValue(value);
  if (!cleaned) return null;
  const withoutPrefix = cleaned.replace(/^Bot\s+/i, '').trim();
  return withoutPrefix || null;
}

/**
 * Returns a descriptive validation error message, or null when required env vars are valid.
 * @returns {string | null}
 */
export function getEnvValidationError() {
  const missing = REQUIRED_KEYS.filter((key) =>
    key === 'DISCORD_TOKEN'
      ? !cleanTokenValue(process.env[key])
      : !cleanEnvValue(process.env[key])
  );

  if (missing.length > 0) {
    return (
      `[VOL-07 ENV] Missing or placeholder required environment variables: ${missing.join(', ')}.\n` +
      'Copy ".env.example" to ".env" and enter your Discord bot credentials before starting.'
    );
  }

  const clientId = cleanEnvValue(process.env.DISCORD_CLIENT_ID);
  if (!SNOWFLAKE_REGEX.test(clientId)) {
    return '[VOL-07 ENV] DISCORD_CLIENT_ID must be a valid Discord numeric snowflake (17-20 digits).';
  }

  const guildId = cleanEnvValue(process.env.DISCORD_GUILD_ID);
  if (guildId && !SNOWFLAKE_REGEX.test(guildId)) {
    return '[VOL-07 ENV] DISCORD_GUILD_ID must be a valid Discord numeric snowflake (17-20 digits), or left empty for global command deployment.';
  }

  return null;
}

/**
 * Validates that required environment variables are configured and well-formed.
 * Fails fast with clear instructions to prevent silent runtime misconfiguration.
 */
export function validateEnv() {
  const errorMessage = getEnvValidationError();
  if (errorMessage) {
    throw new Error(errorMessage);
  }
}

const rawLogLevel = (process.env.LOG_LEVEL?.trim() || 'info').toLowerCase();
const validLogLevels = new Set(['debug', 'info', 'warn', 'error']);
const parsedPort = Number.parseInt(process.env.PORT ?? '', 10);
const parsedVolume = Number.parseInt(process.env.DEFAULT_VOLUME ?? '75', 10);

export const env = Object.freeze({
  DISCORD_TOKEN: cleanTokenValue(process.env.DISCORD_TOKEN) ?? '',
  DISCORD_CLIENT_ID: cleanEnvValue(process.env.DISCORD_CLIENT_ID) ?? '',
  DISCORD_GUILD_ID: cleanEnvValue(process.env.DISCORD_GUILD_ID),
  NODE_ENV: process.env.NODE_ENV?.trim() || 'development',
  LOG_LEVEL: validLogLevels.has(rawLogLevel) ? rawLogLevel : 'info',
  PORT: Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : null,
  DEFAULT_VOLUME: Number.isFinite(parsedVolume)
    ? Math.min(Math.max(parsedVolume, 0), 150)
    : 75,
  SQLITE_DB_PATH: process.env.SQLITE_DB_PATH?.trim() || './data/vol07.sqlite',
  AUDIUS_APP_NAME: process.env.AUDIUS_APP_NAME?.trim() || 'VOL-07',
  JAMENDO_CLIENT_ID: cleanEnvValue(process.env.JAMENDO_CLIENT_ID),
  LRCLIB_USER_AGENT:
    process.env.LRCLIB_USER_AGENT?.trim() ||
    'VOL-07/1.0.0 (https://github.com/mehakpathania07/Vol-07)',
});
