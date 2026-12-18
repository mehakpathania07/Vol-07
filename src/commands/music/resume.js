import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { createVol07Embed } from '../../utils/embedBuilder.js';
import { truncate } from '../../utils/format.js';
import { validateActiveQueueControl } from '../../utils/voiceGuard.js';

export default {
  category: 'music',
  data: new SlashCommandBuilder()
    .setName('resume')
    .setDescription('Resume paused playback.'),

  /**
   * @param {import('discord.js').ChatInputCommandInteraction} interaction
   */
  async execute(interaction) {
    const { queue, error } = validateActiveQueueControl(interaction);
    if (error) {
      await interaction.reply({ content: error, flags: MessageFlags.Ephemeral });
      return;
    }

    if (!queue.currentTrack) {
      await interaction.reply({
        content: 'There is no active track to resume.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const resumed = queue.resume();
    const embed = createVol07Embed({ tone: 'lime', includeThumbnail: false })
      .setTitle(resumed ? 'Playback Resumed' : 'Already Playing')
      .setDescription(
        resumed
          ? `Resumed **${truncate(queue.currentTrack.title, 70)}**.`
          : 'Playback is already active.'
      );

    await interaction.reply({ embeds: [embed] });
  },
};
