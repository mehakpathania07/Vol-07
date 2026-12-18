import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { fetchLyrics } from '../../providers/lyrics/lrclibProvider.js';
import {
  buildInstrumentalEmbed,
  buildLyricsErrorEmbed,
  buildLyricsNotFoundEmbed,
  buildTrackSyncKey,
  createLyricsSession,
} from '../../services/lyricsPresenter.js';
import { musicManager } from '../../services/musicManager.js';
import { logger } from '../../utils/logger.js';
import { buildLyricsMessage } from '../../utils/nowPlayingUI.js';

export default {
  category: 'lyrics',
  data: new SlashCommandBuilder()
    .setName('lyrics')
    .setDescription('Fetch synced LRC or plain lyric excerpts via LRCLIB for a song or current track.')
    .addStringOption((option) =>
      option
        .setName('query')
        .setDescription('Song title or "Artist - Title" (leave empty for currently playing track)')
        .setRequired(false)
    )
    .addStringOption((option) =>
      option
        .setName('artist')
        .setDescription('Exact artist name to match accurately')
        .setRequired(false)
    )
    .addBooleanOption((option) =>
      option
        .setName('synced')
        .setDescription('Prefer timestamped LRC lyrics when available (auto-enabled by default)')
        .setRequired(false)
    ),

  /**
   * @param {import('discord.js').ChatInputCommandInteraction} interaction
   */
  async execute(interaction) {
    const queryInput = interaction.options.getString('query')?.trim() || null;
    const artistInput = interaction.options.getString('artist')?.trim() || null;
    const syncedOption = interaction.options.getBoolean('synced'); // null = auto-prefer synced LRC

    const queue = interaction.inGuild() ? musicManager.get(interaction.guildId) : null;
    const currentTrack = queue?.currentTrack ?? null;
    const usingCurrentTrack = !queryInput && Boolean(currentTrack);

    const searchQuery = queryInput || currentTrack?.title || null;
    const artistHint = artistInput || (usingCurrentTrack ? currentTrack?.artist ?? null : null);
    const albumHint = usingCurrentTrack ? currentTrack?.album ?? null : null;
    const durationHint = usingCurrentTrack ? currentTrack?.duration ?? 0 : 0;

    if (!searchQuery) {
      await interaction.reply({
        content: 'Provide a song title (and optional `artist`), or play a track first to look up lyrics.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply();

    let result;
    try {
      result = await fetchLyrics(searchQuery, {
        artist: artistHint,
        album: albumHint,
        duration: durationHint,
      });
    } catch (error) {
      logger.warn('Lyrics', `LRCLIB lookup failed for "${searchQuery}" (${artistHint ?? 'no artist'}): ${error.message}`);
      await interaction.editReply({ embeds: [buildLyricsErrorEmbed(error)] });
      return;
    }

    if (!result) {
      await interaction.editReply({ embeds: [buildLyricsNotFoundEmbed(searchQuery, artistHint)] });
      return;
    }

    if (result.instrumental && !result.hasPlain && !result.hasSynced) {
      await interaction.editReply({ embeds: [buildInstrumentalEmbed(result)] });
      return;
    }

    const elapsedSec = usingCurrentTrack ? queue?.getElapsedSeconds() ?? null : null;
    const { sessionId, session } = createLyricsSession(result, {
      preferSynced: syncedOption,
      guildId: usingCurrentTrack ? interaction.guildId : null,
      trackKey: usingCurrentTrack ? buildTrackSyncKey(currentTrack) : null,
      elapsedSec,
    });

    await interaction.editReply(buildLyricsMessage(session, sessionId));
  },
};
