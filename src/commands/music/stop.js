import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { musicManager } from '../../services/musicManager.js';
import { createVol07Embed } from '../../utils/embedBuilder.js';
import { validateActiveQueueControl } from '../../utils/voiceGuard.js';

export default {
  category: 'music',
  data: new SlashCommandBuilder()
    .setName('stop')
    .setDescription('Stop playback, clear the queue, and disconnect from voice.'),

  /**
   * @param {import('discord.js').ChatInputCommandInteraction} interaction
   */
  async execute(interaction) {
    const { error } = validateActiveQueueControl(interaction);
    if (error) {
      await interaction.reply({ content: error, flags: MessageFlags.Ephemeral });
      return;
    }

    musicManager.destroy(interaction.guildId);

    const embed = createVol07Embed({ tone: 'plum', includeThumbnail: false })
      .setTitle('Playback Stopped')
      .setDescription('Cleared the queue and disconnected from the voice channel.');

    await interaction.reply({ embeds: [embed] });
  },
};
