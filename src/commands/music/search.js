import crypto from 'node:crypto';
import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { searchAndMatchTracks } from '../../providers/music/musicProvider.js';
import { saveSearchResults } from '../../services/sessionCache.js';
import { createVol07Embed } from '../../utils/embedBuilder.js';
import {
  buildExactMatchNotFoundMessage,
  buildTrackSelectionMessage,
} from '../../utils/nowPlayingUI.js';
import { validateJoinableVoiceChannel } from '../../utils/voiceGuard.js';

export default {
  category: 'music',
  data: new SlashCommandBuilder()
    .setName('search')
    .setDescription('Search songs accurately (title + artist) and pick from an interactive menu.')
    .addStringOption((option) =>
      option
        .setName('query')
        .setDescription('Song title, "Artist - Title", or "Title by Artist"')
        .setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName('artist')
        .setDescription('Artist name for exact matching')
        .setRequired(false)
    )
    .addBooleanOption((option) =>
      option
        .setName('allow_variants')
        .setDescription('Include remixes, edits, covers, live, and instrumental versions (default: false)')
        .setRequired(false)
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
    const artist = interaction.options.getString('artist')?.trim() || null;
    const allowVariants = interaction.options.getBoolean('allow_variants') ?? false;
    await interaction.deferReply();

    let result;
    try {
      result = await searchAndMatchTracks(query, {
        artist,
        allowVariants,
        maxResults: 10,
      });
    } catch (error) {
      const errEmbed = createVol07Embed({ tone: 'plum', includeThumbnail: false })
        .setTitle('Search Failed')
        .setDescription(error.message || 'Music search is temporarily unavailable.');
      await interaction.editReply({ embeds: [errEmbed] });
      return;
    }

    if (result.matches.length === 0) {
      await interaction.editReply(
        buildExactMatchNotFoundMessage({
          parsed: result.parsed,
          providersSearched: result.providersSearched,
          filteredReasons: result.filteredReasons,
          totalScanned: result.totalScanned,
          allowVariants,
        })
      );
      return;
    }

    const sessionId = crypto.randomBytes(6).toString('hex');
    saveSearchResults(sessionId, result.matches);

    await interaction.editReply(
      buildTrackSelectionMessage({
        heading: 'SEARCH RESULTS',
        parsed: result.parsed,
        tracks: result.matches,
        sessionId,
        userId: interaction.user.id,
        providersSearched: result.providersSearched,
        filteredReasons: result.filteredReasons,
        allowVariants,
      })
    );
  },
};
