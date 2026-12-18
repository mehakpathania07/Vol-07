import crypto from 'node:crypto';
import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { fetchLyrics } from '../../providers/lyrics/lrclibProvider.js';
import { musicManager } from '../../services/musicManager.js';
import { saveLyricsSession } from '../../services/sessionCache.js';
import { createVol07Embed } from '../../utils/embedBuilder.js';
import { formatSyncedLyrics, paginateLines, truncate } from '../../utils/format.js';
import { buildLyricsMessage } from '../../utils/nowPlayingUI.js';

export default {
  category: 'lyrics',
  data: new SlashCommandBuilder()
    .setName('lyrics')
    .setDescription('Fetch plain or time-synced lyrics via LRCLIB for a song or the current track.')
    .addStringOption((option) =>
      option
        .setName('query')
        .setDescription('Song title / artist (leave empty to use the currently playing track)')
        .setRequired(false)
    )
    .addBooleanOption((option) =>
      option
        .setName('synced')
        .setDescription('Show timestamped LRC lyrics when available')
        .setRequired(false)
    ),

  /**
   * @param {import('discord.js').ChatInputCommandInteraction} interaction
   */
  async execute(interaction) {
    const queryInput = interaction.options.getString('query')?.trim();
    const preferSynced = interaction.options.getBoolean('synced') ?? false;
    const queue = interaction.inGuild() ? musicManager.get(interaction.guildId) : null;
    const currentTrack = queue?.currentTrack ?? null;

    const searchQuery = queryInput || currentTrack?.title;
    const artistHint = queryInput ? null : currentTrack?.artist ?? null;

    if (!searchQuery) {
      await interaction.reply({
        content: 'Provide a song name or play a track first to fetch lyrics.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply();

    let result;
    try {
      result = await fetchLyrics(searchQuery, artistHint);
    } catch (error) {
      const errEmbed = createVol07Embed({ tone: 'plum', includeThumbnail: false })
        .setTitle('Lyrics Unavailable')
        .setDescription('Could not reach LRCLIB right now. Please try again in a moment.');
      await interaction.editReply({ embeds: [errEmbed] });
      return;
    }

    if (!result) {
      const notFoundEmbed = createVol07Embed({ tone: 'plum', includeThumbnail: false })
        .setTitle('Lyrics Not Found')
        .setDescription(`No lyrics were found on LRCLIB for \`${truncate(searchQuery, 80)}\`.`);
      await interaction.editReply({ embeds: [notFoundEmbed] });
      return;
    }

    if (result.instrumental && !result.plainLyrics && !result.syncedLyrics) {
      const instEmbed = createVol07Embed({ tone: 'silver', includeThumbnail: false })
        .setTitle(`${truncate(result.title, 70)} — Instrumental`)
        .setDescription(`*${truncate(result.artist, 60)}* — This track is marked as instrumental on LRCLIB.`);
      await interaction.editReply({ embeds: [instEmbed] });
      return;
    }

    const useSynced = Boolean(preferSynced && result.syncedLyrics);
    const lines = useSynced
      ? formatSyncedLyrics(result.syncedLyrics)
      : result.plainLyrics
        ? result.plainLyrics.split(/\r?\n/)
        : formatSyncedLyrics(result.syncedLyrics);

    const pages = paginateLines(lines, 3200);
    const sessionId = crypto.randomBytes(6).toString('hex');
    const session = {
      title: result.title,
      artist: result.artist,
      album: result.album,
      source: result.source,
      synced: useSynced || (!result.plainLyrics && Boolean(result.syncedLyrics)),
      pages,
    };
    saveLyricsSession(sessionId, session);

    await interaction.editReply(buildLyricsMessage(session, sessionId, 0));
  },
};
