import crypto from 'node:crypto';
import {
  ActionRowBuilder,
  MessageFlags,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
} from 'discord.js';
import { BRAND } from '../../config/brand.js';
import { searchTracks } from '../../providers/music/musicProvider.js';
import { saveSearchResults } from '../../services/sessionCache.js';
import { createBrandIconAttachment, createVol07Embed } from '../../utils/embedBuilder.js';
import { formatDuration, truncate } from '../../utils/format.js';
import { validateJoinableVoiceChannel } from '../../utils/voiceGuard.js';

export default {
  category: 'music',
  data: new SlashCommandBuilder()
    .setName('search')
    .setDescription('Search tracks and pick which one to play from an interactive menu.')
    .addStringOption((option) =>
      option
        .setName('query')
        .setDescription('Song title or artist to search for')
        .setRequired(true)
    ),

  /**
   * @param {import('discord.js').ChatInputCommandInteraction} interaction
   */
  async execute(interaction) {
    const { error: voiceError } = validateJoinableVoiceChannel(interaction);
    if (voiceError) {
      await interaction.reply({ content: voiceError, flags: MessageFlags.Ephemeral });
      return;
    }

    const query = interaction.options.getString('query', true).trim();
    await interaction.deferReply();

    let tracks;
    try {
      tracks = await searchTracks(query, 8);
    } catch (error) {
      const errEmbed = createVol07Embed({ tone: 'plum', includeThumbnail: false })
        .setTitle('Search Failed')
        .setDescription(error.message || 'Music search is temporarily unavailable.');
      await interaction.editReply({ embeds: [errEmbed] });
      return;
    }

    if (tracks.length === 0) {
      const emptyEmbed = createVol07Embed({ tone: 'plum', includeThumbnail: false })
        .setTitle('No Results')
        .setDescription(`No playable tracks matched \`${truncate(query, 80)}\`.`);
      await interaction.editReply({ embeds: [emptyEmbed] });
      return;
    }

    const sessionId = crypto.randomBytes(6).toString('hex');
    saveSearchResults(sessionId, tracks);

    const lines = tracks.map(
      (track, idx) =>
        `\`${String(idx + 1).padStart(2, '0')}.\` **${truncate(track.title, 60)}** — ${truncate(track.artist, 35)} (\`${formatDuration(track.duration)}\` • \`${track.provider}\`)`
    );

    const icon = createBrandIconAttachment();
    const embed = createVol07Embed({ tone: 'lavender' })
      .setTitle(`${BRAND.name}  //  SEARCH RESULTS`)
      .setDescription(`Query: \`${truncate(query, 70)}\`\n\n${lines.join('\n')}`);

    const menu = new StringSelectMenuBuilder()
      .setCustomId(`vol07:search:${sessionId}:${interaction.user.id}`)
      .setPlaceholder('Select a track to play or queue...')
      .addOptions(
        tracks.map((track, idx) => ({
          label: truncate(`${idx + 1}. ${track.title}`, 100),
          description: truncate(`${track.artist} • ${formatDuration(track.duration)}`, 100),
          value: String(idx),
        }))
      );

    const row = new ActionRowBuilder().addComponents(menu);
    await interaction.editReply({
      embeds: [embed],
      components: [row],
      files: icon ? [icon] : [],
    });
  },
};
