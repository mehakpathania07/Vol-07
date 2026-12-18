import { execFileSync } from 'node:child_process';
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
  ffmpegVersion: null,
  ffmpegExists: false,
  encryptionReady: false,
  opusBackend: 'unknown',
};

function probeFfmpegBinary(binaryPath) {
  try {
    const out = execFileSync(binaryPath, ['-version'], {
      encoding: 'utf8',
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const firstLine = out.split(/\r?\n/)[0]?.trim() || 'unknown';
    return { ok: true, version: firstLine };
  } catch {
    return { ok: false, version: null };
  }
}

/**
 * Returns deduplicated, runnable FFmpeg binary candidates in preferred order:
 * 1. Explicit `FFMPEG_PATH` env var (if user-configured)
 * 2. System `ffmpeg` on PATH (dynamically linked against container glibc — avoids static SIGSEGV)
 * 3. Bundled `ffmpeg-static` binary
 *
 * @returns {string[]}
 */
export function resolveFfmpegCandidates() {
  const candidates = [];
  const seen = new Set();

  const addCandidate = (bin, mustExist = true) => {
    if (!bin || seen.has(bin)) return;
    if (mustExist && bin !== 'ffmpeg' && !fs.existsSync(bin)) return;
    seen.add(bin);
    candidates.push(bin);
  };

  if (process.env.FFMPEG_PATH) {
    addCandidate(process.env.FFMPEG_PATH, true);
  }
  addCandidate('ffmpeg', false);
  if (ffmpegStatic) {
    addCandidate(ffmpegStatic, true);
  }

  return candidates.filter((bin) => probeFfmpegBinary(bin).ok);
}

/**
 * Configures and verifies all @discordjs/voice runtime dependencies:
 * - Resolves runnable FFmpeg binary (explicit FFMPEG_PATH -> system ffmpeg -> ffmpeg-static)
 * - Initializes libsodium-wrappers for voice packet encryption
 * - Verifies Opus codec availability
 *
 * @param {{ force?: boolean }} [options]
 * @returns {Promise<{ checked: boolean, ready: boolean, ffmpegPath: string | null, ffmpegVersion: string | null, ffmpegExists: boolean, encryptionReady: boolean, opusBackend: string }>}
 */
export async function verifyVoiceDependencies({ force = false } = {}) {
  if (cachedStatus.checked && cachedStatus.ready && !force) {
    return cachedStatus;
  }

  const candidates = resolveFfmpegCandidates();
  const selectedFfmpeg = candidates[0] ?? null;
  const ffmpegProbe = selectedFfmpeg ? probeFfmpegBinary(selectedFfmpeg) : { ok: false, version: null };

  if (selectedFfmpeg && !process.env.FFMPEG_PATH) {
    process.env.FFMPEG_PATH = selectedFfmpeg;
  }

  const ffmpegExists = ffmpegProbe.ok;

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
    ffmpegPath: selectedFfmpeg,
    ffmpegVersion: ffmpegProbe.version,
    ffmpegExists,
    encryptionReady,
    opusBackend,
  };

  if (ready) {
    logger.info(
      'Voice',
      `Voice dependencies ready (encryption: libsodium, codec: ${opusBackend}, ffmpeg: ${selectedFfmpeg}).`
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
  const status = await verifyVoiceDependencies({ force: true });
  console.log('\n--- VOL-07 Voice Dependency Report ---');
  console.log(`Selected FFmpeg: ${status.ffmpegPath ?? 'none'} (${status.ffmpegVersion ?? 'unavailable'})`);
  console.log(generateDependencyReport());
}
