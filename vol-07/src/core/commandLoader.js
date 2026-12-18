import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { logger } from '../utils/logger.js';

const COMMANDS_ROOT = fileURLToPath(new URL('../commands', import.meta.url));

/**
 * Recursively collects all `.js` files inside a directory.
 *
 * @param {string} dirPath
 * @returns {Promise<string[]>}
 */
async function collectCommandFiles(dirPath) {
  const entries = await fs.readdir(dirPath, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectCommandFiles(fullPath)));
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      files.push(fullPath);
    }
  }

  return files;
}

/**
 * Loads all slash command modules from `src/commands/`.
 * Optionally binds them to a Discord Client's `commands` Collection.
 *
 * @param {import('discord.js').Client | null} [client]
 * @returns {Promise<Array<Record<string, unknown>>>} Serialized JSON payloads for Discord REST registration
 */
export async function loadCommands(client = null) {
  const commandFiles = await collectCommandFiles(COMMANDS_ROOT);
  const commandPayloads = [];

  if (client) {
    client.commands.clear();
  }

  for (const filePath of commandFiles) {
    const category = path.basename(path.dirname(filePath));
    const fileUrl = pathToFileURL(filePath).href;
    const imported = await import(fileUrl);
    const command = imported.default ?? imported;

    if (!command?.data || typeof command.execute !== 'function') {
      logger.warn(
        'Commands',
        `Skipped "${path.relative(COMMANDS_ROOT, filePath)}" — missing "data" or "execute".`
      );
      continue;
    }

    const commandName = command.data.name;
    const enrichedCommand = {
      ...command,
      category: command.category ?? category,
    };

    if (client) {
      client.commands.set(commandName, enrichedCommand);
    }

    commandPayloads.push(command.data.toJSON());
    logger.debug('Commands', `Loaded /${commandName} (${enrichedCommand.category})`);
  }

  logger.info('Commands', `Loaded ${commandPayloads.length} slash command(s).`);
  return commandPayloads;
}
