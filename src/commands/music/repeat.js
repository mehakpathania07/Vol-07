import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { saveGuildSettings } from '../../database/db.js';
import { musicManager } from '../../services/musicManager.js';
import { createVol07Embed } from '../../utils/embedBuilder.js';

const MODE_LABELS = Object.freeze({
  off: 'Off',
  track: 'Repeat Track',
  queue: 'Repeat Queue',
});

export default {
  category: 'music',
  data: new SlashCommandBuilder()
    .setName('repeat')
    .setDescription('Set repeat mode for this server (off, track, or queue).')
    .addStringOption((option) =>
      option
        .setName('mode')
        .setDescription('Repeat mode')
        .setRequired(true)
        .addChoices(
          { name: 'Off', value: 'off' },
          { name: 'Track (loop current song)', value: 'track' },
          { name: 'Queue (loop entire queue)', value: 'queue' }
        )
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

    const mode = interaction.options.getString('mode', true);
    const queue = musicManager.get(interaction.guildId);

    if (queue?.voiceChannelId && interaction.member?.voice?.channelId !== queue.voiceChannelId) {
      await interaction.reply({
        content: `Join <#${queue.voiceChannelId}> to change repeat mode.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const applied = queue
      ? queue.setRepeatMode(mode)
      : saveGuildSettings(interaction.guildId, { repeatMode: mode }).repeatMode;

    const embed = createVol07Embed({ tone: applied === 'off' ? 'silver' : 'lavender', includeThumbnail: false })
      .setTitle('Repeat Mode Updated')
      .setDescription(`Repeat is now set to **\`${MODE_LABELS[applied]}\`** (saved for this server).`);

    await interaction.reply({ embeds: [embed] });
  },
};
