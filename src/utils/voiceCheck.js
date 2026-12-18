import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { generateDependencyReport } from '@discordjs/voice';
import ffmpegStatic from 'ffmpeg-static';
import sodium from 'libsodium-wrappers';
import { logger } from './logger.js';

let cachedStatus = {
  checked: false,
  ready: false,
  ffmpegPath: null,
  ffmpegExists: false,
  encryptionReady: false,
  opusBackend: 'unknown',
};

/**
 * Configures and verifies all @discordjs/voice runtime dependencies:
 * - Resolves FFmpeg binary path via ffmpeg-static (unless FFMPEG_PATH is already set)
 * - Initializes libsodium-wrappers for voice packet encryption
 * - Verifies Opus codec availability
 *
 * Note: This verifies installed dependencies only — music playback is not yet implemented.
 *
 * @param {{ force?: boolean }} [options]
 * @returns {Promise<{ checked: boolean, ready: boolean, ffmpegPath: string | null, ffmpegExists: boolean, encryptionReady: boolean, opusBackend: string }>}
 */
export async function verifyVoiceDependencies({ force = false } = {}) {
  if (cachedStatus.checked && cachedStatus.ready && !force) {
    return cachedStatus;
  }

  if (!process.env.FFMPEG_PATH && ffmpegStatic) {
    process.env.FFMPEG_PATH = ffmpegStatic;
  }

  const ffmpegPath = process.env.FFMPEG_PATH ?? null;
  const ffmpegExists = Boolean(ffmpegPath && fs.existsSync(ffmpegPath));

  let encryptionReady = false;
  try {
    await sodium.ready;
    encryptionReady = true;
  } catch (error) {
    logger.warn('Voice', 'Failed to initialize libsodium-wrappers.', error);
  }

  let opusBackend = 'unavailable';
  try {
    await import('opusscript');
    opusBackend = 'opusscript';
  } catch {
    try {
      await import('@discordjs/opus');
      opusBackend = '@discordjs/opus';
    } catch {
      logger.warn('Voice', 'No Opus encoder package found (expected opusscript or @discordjs/opus).');
    }
  }

  const ready = Boolean(ffmpegExists && encryptionReady && opusBackend !== 'unavailable');

  cachedStatus = {
    checked: true,
    ready,
    ffmpegPath,
    ffmpegExists,
    encryptionReady,
    opusBackend,
  };

  if (ready) {
    logger.info(
      'Voice',
      `Voice dependencies ready (encryption: libsodium, codec: ${opusBackend}, ffmpeg: verified).`
    );
  } else {
    logger.warn('Voice', 'One or more voice dependencies are missing or unavailable.', {
      ffmpegExists,
      encryptionReady,
      opusBackend,
    });
  }

  return cachedStatus;
}

/**
 * Returns the most recent voice dependency check snapshot.
 */
export function getVoiceDependencyStatus() {
  return cachedStatus;
}

/**
 * Prints the full @discordjs/voice dependency diagnostic table when executed directly:
 * `npm run voice:check`
 */
const isDirectRun =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  await verifyVoiceDependencies({ force: true });
  console.log('\n--- VOL-07 Voice Dependency Report ---');
  console.log(generateDependencyReport());
}
