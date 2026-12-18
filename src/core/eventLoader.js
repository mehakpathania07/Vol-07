import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { logger } from '../utils/logger.js';

const EVENTS_ROOT = fileURLToPath(new URL('../events', import.meta.url));

/**
 * Discovers and attaches Discord client event listeners from `src/events/`.
 *
 * @param {import('discord.js').Client} client
 * @returns {Promise<number>} Count of bound event listeners
 */
export async function loadEvents(client) {
  const entries = await fs.readdir(EVENTS_ROOT, { withFileTypes: true });
  const eventFiles = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.js'))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((entry) => path.join(EVENTS_ROOT, entry.name));

  let boundCount = 0;

  for (const filePath of eventFiles) {
    const fileUrl = pathToFileURL(filePath).href;
    const imported = await import(fileUrl);
    const event = imported.default ?? imported;

    if (!event?.name || typeof event.execute !== 'function') {
      logger.warn(
        'Events',
        `Skipped "${path.basename(filePath)}" — missing "name" or "execute".`
      );
      continue;
    }

    const handler = (...args) => event.execute(...args, client);

    if (event.once) {
      client.once(event.name, handler);
    } else {
      client.on(event.name, handler);
    }

    boundCount += 1;
    logger.debug('Events', `Registered ${event.once ? 'once' : 'on'}:${event.name}`);
  }

  logger.info('Events', `Registered ${boundCount} gateway event listener(s).`);
  return boundCount;
}
