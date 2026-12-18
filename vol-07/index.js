import { validateEnv, env } from './src/config/env.js';
import { BRAND } from './src/config/brand.js';
import { createDiscordClient } from './src/core/client.js';
import { loadCommands } from './src/core/commandLoader.js';
import { loadEvents } from './src/core/eventLoader.js';
import { logger } from './src/utils/logger.js';

let client = null;

async function bootstrap() {
  logger.info('Boot', `Initializing ${BRAND.name} (${BRAND.tagline})...`);

  // 1. Validate required environment secrets before spinning up Gateway connections
  validateEnv();

  // 2. Create Discord client with minimal required intents
  client = createDiscordClient();

  // 3. Load modular commands and gateway events
  await loadCommands(client);
  await loadEvents(client);

  // 4. Authenticate with Discord Gateway
  await client.login(env.DISCORD_TOKEN);
}

async function shutdown(signal) {
  logger.warn('Shutdown', `Received ${signal}. Closing Discord gateway session...`);
  try {
    if (client) {
      await client.destroy();
    }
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
