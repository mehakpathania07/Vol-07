import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { getGuildSettings, saveGuildSettings } from '../../database/db.js';
import { musicManager } from '../../services/musicManager.js';
import { createVol07Embed } from '../../utils/embedBuilder.js';

export default {
  category: 'music',
  data: new SlashCommandBuilder()
    .setName('volume')
    .setDescription('View or adjust playback volume (0–150%). Saved per server in SQLite.')
    .addIntegerOption((option) =>
      option
        .setName('level')
        .setDescription('Volume percentage (0 to 150)')
        .setRequired(false)
        .setMinValue(0)
        .setMaxValue(150)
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

    const level = interaction.options.getInteger('level');
    const queue = musicManager.get(interaction.guildId);

    if (level === null) {
      const current = queue ? queue.volume : getGuildSettings(interaction.guildId).volume;
      const embed = createVol07Embed({ tone: 'lavender', includeThumbnail: false })
        .setTitle('Server Volume')
        .setDescription(`Current volume is **\`${current}%\`**.`);
      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (queue?.voiceChannelId && interaction.member?.voice?.channelId !== queue.voiceChannelId) {
      await interaction.reply({
        content: `Join <#${queue.voiceChannelId}> to change the active player's volume.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const applied = queue
      ? queue.setVolume(level)
      : saveGuildSettings(interaction.guildId, { volume: level }).volume;

    const embed = createVol07Embed({ tone: 'lime', includeThumbnail: false })
      .setTitle('Volume Updated')
      .setDescription(`Playback volume set to **\`${applied}%\`** (saved for this server).`);

    await interaction.reply({ embeds: [embed] });
  },
};
