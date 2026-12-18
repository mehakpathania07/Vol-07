import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { musicManager } from '../../services/musicManager.js';
import { buildNowPlayingMessage } from '../../utils/nowPlayingUI.js';

export default {
  category: 'music',
  data: new SlashCommandBuilder()
    .setName('nowplaying')
    .setDescription('Show the currently playing track with artwork and interactive controls.'),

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
    if (!queue || !queue.currentTrack) {
      await interaction.reply({
        content: 'Nothing is currently playing. Use `/play` or `/search` to start.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.reply(buildNowPlayingMessage(queue));
  },
};
