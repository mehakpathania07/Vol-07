import crypto from 'node:crypto';
import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { searchAndMatchTracks } from '../../providers/music/musicProvider.js';
import { musicManager } from '../../services/musicManager.js';
import { saveSearchResults } from '../../services/sessionCache.js';
import { createBrandIconAttachment, createVol07Embed } from '../../utils/embedBuilder.js';
import { formatDuration, truncate } from '../../utils/format.js';
import {
  bindQueueNotifications,
  buildExactMatchNotFoundMessage,
  buildNowPlayingMessage,
  buildTrackSelectionMessage,
  formatTrackSource,
} from '../../utils/nowPlayingUI.js';
import { validateJoinableVoiceChannel } from '../../utils/voiceGuard.js';

export default {
  category: 'music',
  data: new SlashCommandBuilder()
    .setName('play')
    .setDescription('Play an exact song match (title + artist) or a direct public audio URL.')
    .addStringOption((option) =>
      option
        .setName('query')
        .setDescription('Song title, "Artist - Title", "Title by Artist", or direct audio URL')
        .setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName('artist')
        .setDescription('Artist name for exact matching (recommended)')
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
    const { voiceChannel, error: voiceError } = validateJoinableVoiceChannel(interaction);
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
        maxResults: 8,
      });
    } catch (error) {
      const errEmbed = createVol07Embed({ tone: 'plum', includeThumbnail: false })
        .setTitle('Unable to Resolve Track')
        .setDescription(error.message || 'Search failed. Try a different query.');
      await interaction.editReply({ embeds: [errEmbed] });
      return;
    }

    // 1. Direct public audio URL -> play/queue directly
    let selectedTrack = result.directTrack ?? null;

    if (!selectedTrack) {
      // 2. No clean exact/candidate matches -> refuse to play an unrelated song or variant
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

      // 3. Always show selection menu when multiple matches exist OR match is not a single unambiguous exact match
      const isSingleExact =
        result.exact.length === 1 &&
        result.matches.length === 1 &&
        !allowVariants &&
        (result.exact[0].isVerified || result.parsed.artistExplicit);

      if (!isSingleExact) {
        const sessionId = crypto.randomBytes(6).toString('hex');
        saveSearchResults(sessionId, result.matches);
        await interaction.editReply(
          buildTrackSelectionMessage({
            heading: result.exact.length > 1 ? 'MULTIPLE VERSIONS FOUND' : 'CONFIRM SONG SELECTION',
            parsed: result.parsed,
            tracks: result.matches,
            sessionId,
            userId: interaction.user.id,
            providersSearched: result.providersSearched,
            filteredReasons: result.filteredReasons,
            allowVariants,
          })
        );
        return;
      }

      selectedTrack = result.exact[0];
    }

    const track = {
      ...selectedTrack,
      requestedById: interaction.user.id,
      requestedByTag: interaction.user.username,
    };

    const queue = musicManager.getOrCreate(interaction.guildId, interaction.channel);
    bindQueueNotifications(queue);

    try {
      await queue.connect(voiceChannel);
    } catch (error) {
      const connEmbed = createVol07Embed({ tone: 'plum', includeThumbnail: false })
        .setTitle('Voice Connection Failed')
        .setDescription(
          `Could not connect to <#${voiceChannel.id}>: ${truncate(error.message || 'Check Connect/Speak permissions.', 220)}`
        );
      await interaction.editReply({ embeds: [connEmbed] });
      return;
    }

    if (!queue.currentTrack) {
      track._announcedInline = true;
      try {
        await queue.playTrack(track);
      } catch (error) {
        const playErrEmbed = createVol07Embed({ tone: 'plum', includeThumbnail: false })
          .setTitle('Playback Failed')
          .setDescription(truncate(error.message || 'Could not start audio stream.', 350));
        await interaction.editReply({ embeds: [playErrEmbed] });
        return;
      }
      await interaction.editReply(buildNowPlayingMessage(queue));
      return;
    }

    queue.tracks.push(track);
    const hasArt = Boolean(track.artworkUrl);
    const files = [];
    const embed = createVol07Embed({ tone: 'lime', includeThumbnail: !hasArt })
      .setTitle('Added to Queue')
      .setDescription(
        track.permalink
          ? `**[${truncate(track.title, 80)}](${track.permalink})**\n${truncate(track.artist, 60)}`
          : `**${truncate(track.title, 80)}**\n${truncate(track.artist, 60)}`
      )
      .addFields(
        { name: 'Album', value: track.album ? truncate(track.album, 50) : '`Single / Unlisted`', inline: true },
        { name: 'Position', value: `\`#${queue.tracks.length}\``, inline: true },
        { name: 'Duration', value: `\`${formatDuration(track.duration)}\``, inline: true },
        { name: 'Source', value: `\`${formatTrackSource(track)}\``, inline: true }
      );

    if (hasArt) {
      embed.setThumbnail(track.artworkUrl);
    } else {
      const icon = createBrandIconAttachment();
      if (icon) files.push(icon);
    }

    await interaction.editReply({ embeds: [embed], files });
  },
};
