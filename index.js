import { getEnvValidationError, env } from './src/config/env.js';
import { BRAND } from './src/config/brand.js';
import { createDiscordClient } from './src/core/client.js';
import { loadCommands } from './src/core/commandLoader.js';
import { loadEvents } from './src/core/eventLoader.js';
import { closeDatabase, initDatabase } from './src/database/db.js';
import { musicManager } from './src/services/musicManager.js';
import { startHealthServer } from './src/utils/healthServer.js';
import { logger } from './src/utils/logger.js';
import { getVoiceDependencyStatus, verifyVoiceDependencies } from './src/utils/voiceCheck.js';

let client = null;
let healthServer = null;
let loadedCommandNames = [];
let discordError = null;

const withHealthServer =
  process.argv.includes('--with-health-server') || env.PORT !== null;
const portArg = process.argv.find((arg) => arg.startsWith('--port='));
const parsedPortArg = portArg ? Number.parseInt(portArg.slice('--port='.length), 10) : null;
const healthPort =
  parsedPortArg && Number.isInteger(parsedPortArg) && parsedPortArg > 0 && parsedPortArg <= 65535
    ? parsedPortArg
    : (env.PORT ?? 3000);

function describeLoginError(error) {
  const code = error?.code ?? '';
  if (code === 'TokenInvalid') {
    return 'Invalid DISCORD_TOKEN. Paste the current Bot Token from Discord Developer Portal (Bot -> Reset Token, not the Client Secret) into AI Studio Secrets or Railway Variables.';
  }
  if (code === 'DisallowedIntents') {
    return 'Discord rejected the bot intents (DisallowedIntents). Check the Bot settings in the Discord Developer Portal.';
  }
  return `Discord login failed (${code || 'error'}). Check your bot credentials and network connectivity.`;
}

async function bootstrap() {
  logger.info('Boot', `Initializing ${BRAND.name} (${BRAND.tagline})...`);

  // Initialize persistent SQLite database (built-in node:sqlite)
  initDatabase();

  const envError = getEnvValidationError();

  // Start built-in HTTP health server when running with --with-health-server or PORT
  if (withHealthServer) {
    healthServer = await startHealthServer(healthPort, () => {
      const voice = getVoiceDependencyStatus();
      return {
        discordConnected: Boolean(client?.isReady()),
        botTag: client?.user?.tag ?? null,
        credentialsConfigured: envError === null,
        discordError,
        voiceChecked: voice.checked,
        voiceReady: voice.ready,
        opusBackend: voice.opusBackend,
        commands: loadedCommandNames,
        uptimeSeconds: process.uptime(),
      };
    });
  }

  // Create Discord client with minimal required intents and load modular handlers
  client = createDiscordClient();
  const payloads = await loadCommands(client);
  loadedCommandNames = payloads.map((cmd) => cmd.name).sort((a, b) => a.localeCompare(b));
  await loadEvents(client);

  // Check voice dependencies early so status is accurate even before Gateway login
  await verifyVoiceDependencies();

  // Validate Discord credentials before connecting to the Gateway
  if (envError) {
    if (withHealthServer) {
      discordError = 'Missing or placeholder DISCORD_TOKEN / DISCORD_CLIENT_ID.';
      logger.warn(
        'Boot',
        `${envError}\nHealth server remains active on port ${healthPort}; Discord login skipped until credentials are set.`
      );
      return;
    }
    throw new Error(envError);
  }

  try {
    await client.login(env.DISCORD_TOKEN);
    discordError = null;
  } catch (error) {
    if (withHealthServer) {
      discordError = describeLoginError(error);
      logger.error(
        'Gateway',
        `${discordError}\nHealth server remains active on port ${healthPort}.`
      );
      return;
    }
    throw error;
  }
}

async function shutdown(signal) {
  logger.warn('Shutdown', `Received ${signal}. Closing services...`);
  try {
    musicManager.destroyAll();
    if (healthServer) {
      await new Promise((resolve) => healthServer.close(() => resolve()));
    }
    if (client) {
      await client.destroy();
    }
    closeDatabase();
    logger.info('Shutdown', `${BRAND.name} exited cleanly.`);
    process.exit(0);
  } catch (error) {
    logger.error('Shutdown', 'Error during graceful shutdown.', error);
    process.exit(1);
  }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

process.on('unhandledRejection', (reason) => {
  logger.error('Process', 'Unhandled Promise Rejection detected.', reason);
});

process.on('uncaughtException', (error) => {
  logger.error('Process', 'Uncaught Exception detected.', error);
  process.exit(1);
});

bootstrap().catch((error) => {
  logger.error('Boot', 'VOL-07 failed to start.', error);
  process.exit(1);
});
