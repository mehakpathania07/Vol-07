import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { REST, Routes } from 'discord.js';
import { env, validateEnv } from '../config/env.js';
import { loadCommands } from '../core/commandLoader.js';
import { logger } from '../utils/logger.js';

/**
 * Registers all VOL-07 slash commands with Discord's REST API.
 * - Uses Guild-scoped registration when DISCORD_GUILD_ID is set (instant updates).
 * - Uses Global registration when DISCORD_GUILD_ID is omitted (up to 1 hour propagation).
 *
 * @returns {Promise<number>} Number of registered commands
 */
export async function registerSlashCommands() {
  validateEnv();

  const commandPayloads = await loadCommands();
  if (commandPayloads.length === 0) {
    throw new Error('[VOL-07 Deploy] No slash commands were found to register.');
  }

  const rest = new REST({ version: '10' }).setToken(env.DISCORD_TOKEN);

  if (env.DISCORD_GUILD_ID) {
    logger.info(
      'Deploy',
      `Deploying ${commandPayloads.length} command(s) to development guild ${env.DISCORD_GUILD_ID}...`
    );

    const data = await rest.put(
      Routes.applicationGuildCommands(env.DISCORD_CLIENT_ID, env.DISCORD_GUILD_ID),
      { body: commandPayloads }
    );

    logger.info('Deploy', `Successfully registered ${data.length} guild command(s).`);
    return data.length;
  }

  logger.info(
    'Deploy',
    `Deploying ${commandPayloads.length} command(s) globally across all guilds...`
  );

  const data = await rest.put(Routes.applicationCommands(env.DISCORD_CLIENT_ID), {
    body: commandPayloads,
  });

  logger.info('Deploy', `Successfully registered ${data.length} global command(s).`);
  return data.length;
}

const isDirectRun =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  registerSlashCommands()
    .then(() => {
      process.exit(0);
    })
    .catch((error) => {
      logger.error('Deploy', 'Slash command registration failed.', error);
      process.exit(1);
    });
}
