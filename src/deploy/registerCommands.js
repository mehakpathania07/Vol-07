import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { REST, Routes } from 'discord.js';
import { env, validateEnv } from '../config/env.js';
import { loadCommands } from '../core/commandLoader.js';
import { logger } from '../utils/logger.js';

function getDiscordApiHint(error) {
  const code = error?.code;
  const status = error?.status;

  if (status === 401) {
    return 'Check that DISCORD_TOKEN is valid and has not been reset in the Discord Developer Portal.';
  }
  if (code === 10002) {
    return 'Check that DISCORD_CLIENT_ID matches your bot Application ID in the Discord Developer Portal.';
  }
  if (code === 50001) {
    return 'Missing Access: verify DISCORD_GUILD_ID is correct and re-invite VOL-07 using both "bot" and "applications.commands" OAuth2 scopes.';
  }
  if (code === 10004) {
    return 'Unknown Guild: the bot is not a member of DISCORD_GUILD_ID, or the server ID is incorrect.';
  }
  return null;
}

/**
 * Registers all VOL-07 slash commands with Discord's REST API.
 * - Uses Guild-scoped registration when DISCORD_GUILD_ID is set (instant updates).
 * - Uses Global registration when DISCORD_GUILD_ID is omitted (up to 1 hour propagation).
 *
 * @param {Array<Record<string, unknown>> | null} [existingPayloads=null]
 * @returns {Promise<number>} Number of registered commands
 */
export async function registerSlashCommands(existingPayloads = null) {
  validateEnv();

  const commandPayloads = existingPayloads ?? (await loadCommands());
  if (commandPayloads.length === 0) {
    throw new Error('[VOL-07 Deploy] No slash commands were found to register.');
  }

  const commandNames = commandPayloads
    .map((cmd) => `/${cmd.name}`)
    .sort((a, b) => a.localeCompare(b))
    .join(', ');

  const rest = new REST({ version: '10' }).setToken(env.DISCORD_TOKEN);

  try {
    if (env.DISCORD_GUILD_ID) {
      logger.info(
        'Deploy',
        `Registering ${commandPayloads.length} guild command(s) (${commandNames}) in guild ${env.DISCORD_GUILD_ID}...`
      );

      const data = await rest.put(
        Routes.applicationGuildCommands(env.DISCORD_CLIENT_ID, env.DISCORD_GUILD_ID),
        { body: commandPayloads }
      );

      logger.info(
        'Deploy',
        `Successfully registered ${data.length} guild command(s) for instant use: ${commandNames}`
      );
      return data.length;
    }

    logger.info(
      'Deploy',
      `Registering ${commandPayloads.length} global command(s) (${commandNames})...`
    );

    const data = await rest.put(Routes.applicationCommands(env.DISCORD_CLIENT_ID), {
      body: commandPayloads,
    });

    logger.info(
      'Deploy',
      `Successfully registered ${data.length} global command(s) (Discord may take up to 1 hour to display them).`
    );
    return data.length;
  } catch (error) {
    const hint = getDiscordApiHint(error);
    if (hint) {
      logger.error('Deploy', hint);
    }
    throw error;
  }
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
