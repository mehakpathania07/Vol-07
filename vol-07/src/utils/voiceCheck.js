import { pathToFileURL } from 'node:url';
import { generateDependencyReport } from '@discordjs/voice';
import ffmpegStatic from 'ffmpeg-static';
import sodium from 'libsodium-wrappers';
import { logger } from './logger.js';

let voiceInitialized = false;
let cachedStatus = {
  ready: false,
  ffmpegPath: null,
  encryptionReady: false,
  opusBackend: 'opusscript',
};

/**
 * Configures and verifies all @discordjs/voice runtime dependencies:
 * - Resolves FFmpeg binary path via ffmpeg-static (unless FFMPEG_PATH is already set)
 * - Initializes libsodium-wrappers for AEAD voice packet encryption
 * - Verifies Opus codec availability
 *
 * @returns {Promise<{ ready: boolean, ffmpegPath: string | null, encryptionReady: boolean, opusBackend: string }>}
 */
export async function verifyVoiceDependencies() {
  if (voiceInitialized) {
    return cachedStatus;
  }

  if (!process.env.FFMPEG_PATH && ffmpegStatic) {
    process.env.FFMPEG_PATH = ffmpegStatic;
  }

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

  const ffmpegPath = process.env.FFMPEG_PATH ?? null;
  const ready = Boolean(ffmpegPath && encryptionReady && opusBackend !== 'unavailable');

  cachedStatus = {
    ready,
    ffmpegPath,
    encryptionReady,
    opusBackend,
  };
  voiceInitialized = true;

  if (ready) {
    logger.info(
      'Voice',
      `Audio pipeline ready (encryption: libsodium, codec: ${opusBackend}, ffmpeg: configured).`
    );
  } else {
    logger.warn('Voice', 'Audio pipeline is missing one or more dependencies.', cachedStatus);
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
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  await verifyVoiceDependencies();
  console.log('\n--- VOL-07 Voice Dependency Report ---');
  console.log(generateDependencyReport());
}
