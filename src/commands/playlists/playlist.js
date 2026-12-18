import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import {
  addTrackToPlaylist,
  createPlaylist,
  deletePlaylist,
  getPlaylistByName,
  listPlaylists,
  removeTrackFromPlaylist,
} from '../../database/db.js';
import { searchAndMatchTracks } from '../../providers/music/musicProvider.js';
import { musicManager } from '../../services/musicManager.js';
import { createBrandIconAttachment, createVol07Embed } from '../../utils/embedBuilder.js';
import { formatDuration, paginateLines, truncate } from '../../utils/format.js';
import {
  bindQueueNotifications,
  buildExactMatchNotFoundMessage,
  buildNowPlayingMessage,
} from '../../utils/nowPlayingUI.js';
import { validateJoinableVoiceChannel } from '../../utils/voiceGuard.js';

export default {
  category: 'playlists',
  data: new SlashCommandBuilder()
    .setName('playlist')
    .setDescription('Create, manage, and play persistent server playlists saved in SQLite.')
    .addSubcommand((sub) =>
      sub
        .setName('create')
        .setDescription('Create a new server playlist')
        .addStringOption((opt) =>
          opt
            .setName('name')
            .setDescription('Playlist name (max 40 chars)')
            .setRequired(true)
            .setMaxLength(40)
        )
    )
    .addSubcommand((sub) =>
      sub.setName('list').setDescription('List all saved playlists in this server')
    )
    .addSubcommand((sub) =>
      sub
        .setName('view')
        .setDescription('View tracks inside a saved playlist')
        .addStringOption((opt) =>
          opt
            .setName('name')
            .setDescription('Playlist name')
            .setRequired(true)
            .setAutocomplete(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('add')
        .setDescription('Add a track (or the currently playing song) to a playlist')
        .addStringOption((opt) =>
          opt
            .setName('name')
            .setDescription('Playlist name')
            .setRequired(true)
            .setAutocomplete(true)
        )
        .addStringOption((opt) =>
          opt
            .setName('query')
            .setDescription('Song query or direct audio URL (omit to save current track)')
            .setRequired(false)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('remove')
        .setDescription('Remove a track by its position number from a playlist')
        .addStringOption((opt) =>
          opt
            .setName('name')
            .setDescription('Playlist name')
            .setRequired(true)
            .setAutocomplete(true)
        )
        .addIntegerOption((opt) =>
          opt
            .setName('position')
            .setDescription('Track position number shown in /playlist view')
            .setRequired(true)
            .setMinValue(1)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('play')
        .setDescription('Load a saved playlist into the queue and start playing')
        .addStringOption((opt) =>
          opt
            .setName('name')
            .setDescription('Playlist name')
            .setRequired(true)
            .setAutocomplete(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('delete')
        .setDescription('Delete a saved playlist permanently')
        .addStringOption((opt) =>
          opt
            .setName('name')
            .setDescription('Playlist name')
            .setRequired(true)
            .setAutocomplete(true)
        )
    ),

  /**
   * @param {import('discord.js').AutocompleteInteraction} interaction
   */
  async autocomplete(interaction) {
    if (!interaction.inGuild()) {
      await interaction.respond([]);
      return;
    }

    const focused = (interaction.options.getFocused() ?? '').toLowerCase();
    const playlists = listPlaylists(interaction.guildId);
    const choices = playlists
      .filter((p) => p.name.toLowerCase().includes(focused))
      .slice(0, 25)
      .map((p) => ({
        name: truncate(`${p.name} (${p.trackCount} tracks)`, 100),
        value: p.name,
      }));

    await interaction.respond(choices);
  },

  /**
   * @param {import('discord.js').ChatInputCommandInteraction} interaction
   */
  async execute(interaction) {
    if (!interaction.inGuild()) {
      await interaction.reply({
        content: 'Playlists can only be used inside a Discord server.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guildId;

    if (sub === 'create') {
      const name = interaction.options.getString('name', true).trim();
      if (!name) {
        await interaction.reply({
          content: 'Please provide a valid playlist name.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const result = createPlaylist(guildId, interaction.user.id, name);
      if (!result.ok) {
        await interaction.reply({
          content: `A playlist named \`${name}\` already exists in this server.`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const embed = createVol07Embed({ tone: 'lime', includeThumbnail: false })
        .setTitle('Playlist Created')
        .setDescription(`Saved playlist **\`${result.playlist.name}\`** to SQLite.`);
      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (sub === 'list') {
      const playlists = listPlaylists(guildId);
      if (playlists.length === 0) {
        await interaction.reply({
          content: 'No playlists saved yet. Create one with `/playlist create`.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const lines = playlists.map(
        (p) => `• **${truncate(p.name, 40)}** — \`${p.trackCount}\` track(s) (by <@${p.ownerId}>)`
      );
      const icon = createBrandIconAttachment();
      const embed = createVol07Embed({ tone: 'lavender' })
        .setTitle(`Saved Playlists (${playlists.length})`)
        .setDescription(paginateLines(lines, 3800)[0]);

      await interaction.reply({ embeds: [embed], files: icon ? [icon] : [] });
      return;
    }

    if (sub === 'view') {
      const name = interaction.options.getString('name', true).trim();
      const playlist = getPlaylistByName(guildId, name);
      if (!playlist) {
        await interaction.reply({
          content: `Playlist \`${name}\` was not found.`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const lines =
        playlist.tracks.length === 0
          ? ['This playlist is empty. Add songs with `/playlist add`.']
          : playlist.tracks.map(
              (t) =>
                `\`${String(t.position).padStart(2, '0')}.\` **${truncate(t.title, 55)}** — ${truncate(t.artist, 35)} (\`${formatDuration(t.duration)}\`)`
            );

      const icon = createBrandIconAttachment();
      const embed = createVol07Embed({ tone: 'lavender' })
        .setTitle(`Playlist — ${truncate(playlist.name, 60)}`)
        .setDescription(paginateLines(lines, 3800)[0])
        .addFields(
          { name: 'Tracks', value: `\`${playlist.tracks.length}\``, inline: true },
          { name: 'Owner', value: `<@${playlist.ownerId}>`, inline: true }
        );

      await interaction.reply({ embeds: [embed], files: icon ? [icon] : [] });
      return;
    }

    if (sub === 'add') {
      const name = interaction.options.getString('name', true).trim();
      const query = interaction.options.getString('query')?.trim();
      const existing = getPlaylistByName(guildId, name);
      if (!existing) {
        await interaction.reply({
          content: `Playlist \`${name}\` was not found. Create it first with \`/playlist create\`.`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      let track = null;
      if (query) {
        await interaction.deferReply();
        let matchResult;
        try {
          matchResult = await searchAndMatchTracks(query, { maxResults: 5 });
        } catch (error) {
          await interaction.editReply({ content: error.message || 'Could not resolve track.' });
          return;
        }
        track = matchResult.directTrack ?? matchResult.exact[0] ?? matchResult.candidates[0] ?? null;
        if (!track) {
          await interaction.editReply(
            buildExactMatchNotFoundMessage({
              parsed: matchResult.parsed,
              providersSearched: matchResult.providersSearched,
              filteredReasons: matchResult.filteredReasons,
              totalScanned: matchResult.totalScanned,
              allowVariants: false,
            })
          );
          return;
        }
      } else {
        const queue = musicManager.get(guildId);
        track = queue?.currentTrack ?? null;
        if (!track) {
          await interaction.reply({
            content: 'Provide a `query` or start playing a track first.',
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
      }

      const added = addTrackToPlaylist(guildId, existing.name, track, interaction.user.id);
      const embed = createVol07Embed({ tone: 'lime', includeThumbnail: false })
        .setTitle('Track Saved to Playlist')
        .setDescription(
          `Added **${truncate(track.title, 70)}** by *${truncate(track.artist, 50)}* to **\`${added.playlistName}\`** at position \`#${added.position}\`.`
        );

      if (interaction.deferred) {
        await interaction.editReply({ embeds: [embed] });
      } else {
        await interaction.reply({ embeds: [embed] });
      }
      return;
    }

    if (sub === 'remove') {
      const name = interaction.options.getString('name', true).trim();
      const position = interaction.options.getInteger('position', true);
      const result = removeTrackFromPlaylist(guildId, name, position);

      if (!result.ok) {
        const msg =
          result.reason === 'not_found'
            ? `Playlist \`${name}\` was not found.`
            : `No track exists at position \`#${position}\` in \`${name}\`.`;
        await interaction.reply({ content: msg, flags: MessageFlags.Ephemeral });
        return;
      }

      const embed = createVol07Embed({ tone: 'silver', includeThumbnail: false })
        .setTitle('Track Removed')
        .setDescription(
          `Removed **${truncate(result.removed.title, 70)}** from **\`${result.playlistName}\`**.`
        );
      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (sub === 'play') {
      const { voiceChannel, error: voiceError } = validateJoinableVoiceChannel(interaction);
      if (voiceError) {
        await interaction.reply({ content: voiceError, flags: MessageFlags.Ephemeral });
        return;
      }

      const name = interaction.options.getString('name', true).trim();
      const playlist = getPlaylistByName(guildId, name);
      if (!playlist) {
        await interaction.reply({
          content: `Playlist \`${name}\` was not found.`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (playlist.tracks.length === 0) {
        await interaction.reply({
          content: `Playlist \`${playlist.name}\` is empty.`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      await interaction.deferReply();
      const queue = musicManager.getOrCreate(guildId, interaction.channel);
      bindQueueNotifications(queue);

      try {
        await queue.connect(voiceChannel);
      } catch {
        await interaction.editReply({
          content: `Could not connect to <#${voiceChannel.id}>. Check Connect/Speak permissions.`,
        });
        return;
      }

      const queuedTracks = playlist.tracks.map((t) => ({
        provider: t.provider,
        id: t.trackId ?? t.streamUrl,
        title: t.title,
        artist: t.artist,
        album: t.album ?? null,
        duration: t.duration,
        artworkUrl: t.artworkUrl,
        permalink: t.permalink,
        streamUrl: t.streamUrl,
        genre: t.genre,
        requestedById: interaction.user.id,
        requestedByTag: interaction.user.username,
      }));

      const wasIdle = !queue.currentTrack;
      if (wasIdle) {
        const [first, ...rest] = queuedTracks;
        first._announcedInline = true;
        queue.tracks.push(...rest);
        try {
          await queue.playTrack(first);
        } catch (error) {
          await interaction.editReply({
            content: error.message || 'Could not start playlist playback.',
          });
          return;
        }
        const np = buildNowPlayingMessage(queue);
        await interaction.editReply({
          content: `Loaded **${queuedTracks.length}** track(s) from playlist **\`${playlist.name}\`**.`,
          ...np,
        });
        return;
      }

      queue.tracks.push(...queuedTracks);
      const embed = createVol07Embed({ tone: 'lime', includeThumbnail: false })
        .setTitle('Playlist Queued')
        .setDescription(
          `Added **${queuedTracks.length}** track(s) from **\`${playlist.name}\`** to the queue.`
        );
      await interaction.editReply({ embeds: [embed] });
      return;
    }

    if (sub === 'delete') {
      const name = interaction.options.getString('name', true).trim();
      const deleted = deletePlaylist(guildId, name);
      if (!deleted) {
        await interaction.reply({
          content: `Playlist \`${name}\` was not found.`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const embed = createVol07Embed({ tone: 'plum', includeThumbnail: false })
        .setTitle('Playlist Deleted')
        .setDescription(`Deleted playlist **\`${name}\`** and its saved tracks from SQLite.`);
      await interaction.reply({ embeds: [embed] });
    }
  },
};
