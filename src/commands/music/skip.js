import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { createVol07Embed } from '../../utils/embedBuilder.js';
import { truncate } from '../../utils/format.js';
import { validateActiveQueueControl } from '../../utils/voiceGuard.js';

export default {
  category: 'music',
  data: new SlashCommandBuilder()
    .setName('skip')
    .setDescription('Skip the currently playing track.'),

  /**
   * @param {import('discord.js').ChatInputCommandInteraction} interaction
   */
  async execute(interaction) {
    const { queue, error } = validateActiveQueueControl(interaction);
    if (error) {
      await interaction.reply({ content: error, flags: MessageFlags.Ephemeral });
      return;
    }

    const skipped = queue.skip();
    if (!skipped) {
      await interaction.reply({
        content: 'There is no active track to skip.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const embed = createVol07Embed({ tone: 'lavender', includeThumbnail: false })
      .setTitle('Track Skipped')
      .setDescription(`Skipped **${truncate(skipped.title, 70)}**.`);

    await interaction.reply({ embeds: [embed] });
  },
};
