import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { searchTracks } from '../../providers/music/musicProvider.js';
import { musicManager } from '../../services/musicManager.js';
import { createBrandIconAttachment, createVol07Embed } from '../../utils/embedBuilder.js';
import { formatDuration, truncate } from '../../utils/format.js';
import { bindQueueNotifications, buildNowPlayingMessage } from '../../utils/nowPlayingUI.js';
import { validateJoinableVoiceChannel } from '../../utils/voiceGuard.js';

export default {
  category: 'music',
  data: new SlashCommandBuilder()
    .setName('play')
    .setDescription('Play or queue a track via Audius/Jamendo or a direct public audio URL.')
    .addStringOption((option) =>
      option
        .setName('query')
        .setDescription('Song title, artist, or direct public audio URL (.mp3, .ogg, .wav, .flac)')
        .setRequired(true)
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
    await interaction.deferReply();

    let results;
    try {
      results = await searchTracks(query, 1);
    } catch (error) {
      const errEmbed = createVol07Embed({ tone: 'plum', includeThumbnail: false })
        .setTitle('Unable to Resolve Track')
        .setDescription(error.message || 'Search failed. Try a different query.');
      await interaction.editReply({ embeds: [errEmbed] });
      return;
    }

    const track = results[0];
    if (!track) {
      const notFoundEmbed = createVol07Embed({ tone: 'plum', includeThumbnail: false })
        .setTitle('No Track Found')
        .setDescription(`No playable tracks matched \`${truncate(query, 80)}\`.`);
      await interaction.editReply({ embeds: [notFoundEmbed] });
      return;
    }

    track.requestedById = interaction.user.id;
    track.requestedByTag = interaction.user.username;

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
        { name: 'Position', value: `\`#${queue.tracks.length}\``, inline: true },
        { name: 'Duration', value: `\`${formatDuration(track.duration)}\``, inline: true },
        { name: 'Source', value: `\`${track.provider}\``, inline: true }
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
