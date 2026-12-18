import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { getGuildSettings, saveGuildSettings } from '../../database/db.js';
import { musicManager } from '../../services/musicManager.js';
import { createVol07Embed } from '../../utils/embedBuilder.js';

export default {
  category: 'music',
  data: new SlashCommandBuilder()
    .setName('autoplay')
    .setDescription('Toggle automatic related track discovery when the queue ends.')
    .addBooleanOption((option) =>
      option
        .setName('enabled')
        .setDescription('Turn autoplay on or off (omit to toggle)')
        .setRequired(false)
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
    if (queue?.voiceChannelId && interaction.member?.voice?.channelId !== queue.voiceChannelId) {
      await interaction.reply({
        content: `Join <#${queue.voiceChannelId}> to toggle autoplay.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const explicit = interaction.options.getBoolean('enabled');
    const current = queue ? queue.autoplay : getGuildSettings(interaction.guildId).autoplay;
    const next = explicit !== null ? explicit : !current;

    const applied = queue
      ? queue.setAutoplay(next)
      : saveGuildSettings(interaction.guildId, { autoplay: next }).autoplay;

    const embed = createVol07Embed({ tone: applied ? 'lime' : 'silver', includeThumbnail: false })
      .setTitle('Autoplay Updated')
      .setDescription(
        applied
          ? 'Autoplay is now **`ON`**. VOL-07 will queue matching tracks from Audius when the queue finishes.'
          : 'Autoplay is now **`OFF`**.'
      );

    await interaction.reply({ embeds: [embed] });
  },
};
