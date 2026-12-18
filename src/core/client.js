import { Client, Collection, GatewayIntentBits, Partials } from 'discord.js';

/**
 * Creates and configures the VOL-07 Discord.js Client.
 *
 * Intents are intentionally minimal and non-privileged:
 * - Guilds: Required for slash commands, guild context, and channel metadata.
 * - GuildVoiceStates: Required by @discordjs/voice to track voice channel state
 *   and receive voice server connection updates.
 *
 * @returns {import('discord.js').Client}
 */
export function createDiscordClient() {
  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildVoiceStates,
    ],
    partials: [Partials.Channel],
  });

  client.commands = new Collection();
  client.cooldowns = new Collection();

  return client;
}
