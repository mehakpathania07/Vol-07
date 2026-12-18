import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { musicManager } from '../../services/musicManager.js';
import { buildQueueMessage } from '../../utils/nowPlayingUI.js';

export default {
  category: 'music',
  data: new SlashCommandBuilder()
    .setName('queue')
    .setDescription('View the current song and upcoming queue.')
    .addIntegerOption((option) =>
      option
        .setName('page')
        .setDescription('Queue page number')
        .setRequired(false)
        .setMinValue(1)
    ),

  /**
   * @param {import('discord.js').ChatInputCommandInteraction} interaction
   */
  async execute(interaction) {
    if (!interaction.inGuild()) {
      await interaction.reply({
        content: 'This command can only be used inside a Discord server.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const queue = musicManager.get(interaction.guildId);
    if (!queue || (!queue.currentTrack && queue.tracks.length === 0)) {
      await interaction.reply({
        content: 'The queue is empty. Use `/play` or `/search` to add a track.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const page = interaction.options.getInteger('page') ?? 1;
    await interaction.reply(buildQueueMessage(queue, page));
  },
};
