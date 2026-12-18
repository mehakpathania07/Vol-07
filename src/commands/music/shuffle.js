import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { createVol07Embed } from '../../utils/embedBuilder.js';
import { validateActiveQueueControl } from '../../utils/voiceGuard.js';

export default {
  category: 'music',
  data: new SlashCommandBuilder()
    .setName('shuffle')
    .setDescription('Shuffle upcoming tracks in the queue.'),

  /**
   * @param {import('discord.js').ChatInputCommandInteraction} interaction
   */
  async execute(interaction) {
    const { queue, error } = validateActiveQueueControl(interaction);
    if (error) {
      await interaction.reply({ content: error, flags: MessageFlags.Ephemeral });
      return;
    }

    if (queue.tracks.length < 2) {
      await interaction.reply({
        content: 'Add at least 2 upcoming tracks to shuffle the queue.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const count = queue.shuffle();
    const embed = createVol07Embed({ tone: 'lime', includeThumbnail: false })
      .setTitle('Queue Shuffled')
      .setDescription(`Shuffled **${count}** upcoming track(s).`);

    await interaction.reply({ embeds: [embed] });
  },
};
