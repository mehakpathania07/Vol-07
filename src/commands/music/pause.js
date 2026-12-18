import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { createVol07Embed } from '../../utils/embedBuilder.js';
import { truncate } from '../../utils/format.js';
import { validateActiveQueueControl } from '../../utils/voiceGuard.js';

export default {
  category: 'music',
  data: new SlashCommandBuilder()
    .setName('pause')
    .setDescription('Pause the currently playing track.'),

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
        content: 'There is no active track to pause.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const paused = queue.pause();
    const embed = createVol07Embed({ tone: 'silver', includeThumbnail: false })
      .setTitle(paused ? 'Playback Paused' : 'Already Paused')
      .setDescription(
        paused
          ? `Paused **${truncate(queue.currentTrack.title, 70)}**. Use \`/resume\` to continue.`
          : 'Playback is already paused. Use `/resume` to continue.'
      );

    await interaction.reply({ embeds: [embed] });
  },
};
