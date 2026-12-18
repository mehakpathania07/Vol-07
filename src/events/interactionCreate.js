import { Events, MessageFlags } from 'discord.js';
import { createVol07Embed } from '../utils/embedBuilder.js';
import { logger } from '../utils/logger.js';

export default {
  name: Events.InteractionCreate,
  once: false,
  /**
   * Central router for Discord Interactions (Slash Commands & Autocomplete).
   *
   * @param {import('discord.js').Interaction} interaction
   * @param {import('discord.js').Client} client
   */
  async execute(interaction, client) {
    if (interaction.isAutocomplete()) {
      const command = client.commands.get(interaction.commandName);
      if (!command || typeof command.autocomplete !== 'function') return;

      try {
        await command.autocomplete(interaction, client);
      } catch (error) {
        logger.error(
          'Autocomplete',
          `Error in autocomplete for /${interaction.commandName}`,
          error
        );
      }
      return;
    }

    if (!interaction.isChatInputCommand()) return;

    const command = client.commands.get(interaction.commandName);
    if (!command) {
      logger.warn('Interaction', `Received unregistered command: /${interaction.commandName}`);
      await interaction
        .reply({
          content: `Command \`/${interaction.commandName}\` is not loaded in this runtime.`,
          flags: MessageFlags.Ephemeral,
        })
        .catch(() => {});
      return;
    }

    try {
      await command.execute(interaction, client);
    } catch (error) {
      logger.error('Command', `Execution failed for /${interaction.commandName}`, error);

      const errorEmbed = createVol07Embed({ tone: 'plum', includeThumbnail: false })
        .setTitle('Signal Interrupted')
        .setDescription(
          `An unexpected error occurred while executing \`/${interaction.commandName}\`.\n` +
            'Please try again in a moment.'
        );

      const payload = {
        embeds: [errorEmbed],
        flags: MessageFlags.Ephemeral,
      };

      if (interaction.replied || interaction.deferred) {
        await interaction.followUp(payload).catch(() => {});
      } else {
        await interaction.reply(payload).catch(() => {});
      }
    }
  },
};
