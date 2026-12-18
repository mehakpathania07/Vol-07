import crypto from 'node:crypto';
import { Events, MessageFlags } from 'discord.js';
import { fetchLyrics } from '../providers/lyrics/lrclibProvider.js';
import { musicManager } from '../services/musicManager.js';
import {
  getLyricsSession,
  getSearchResults,
  saveLyricsSession,
} from '../services/sessionCache.js';
import { createVol07Embed } from '../utils/embedBuilder.js';
import { formatDuration, formatSyncedLyrics, paginateLines, truncate } from '../utils/format.js';
import {
  bindQueueNotifications,
  buildLyricsMessage,
  buildNowPlayingMessage,
  buildQueueMessage,
} from '../utils/nowPlayingUI.js';
import { logger } from '../utils/logger.js';
import { validateActiveQueueControl, validateJoinableVoiceChannel } from '../utils/voiceGuard.js';

async function handleButton(interaction) {
  const id = interaction.customId;

  // Queue pagination
  if (id.startsWith('vol07:queue:')) {
    const page = Number.parseInt(id.split(':')[2], 10) || 1;
    const queue = interaction.inGuild() ? musicManager.get(interaction.guildId) : null;
    if (!queue || (!queue.currentTrack && queue.tracks.length === 0)) {
      await interaction.reply({ content: 'The queue is empty.', flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.update(buildQueueMessage(queue, page));
    return;
  }

  // Lyrics pagination
  if (id.startsWith('vol07:lyrics:')) {
    const [, , sessionId, pageStr] = id.split(':');
    const session = getLyricsSession(sessionId);
    if (!session) {
      await interaction.reply({
        content: 'This lyrics session expired. Run `/lyrics` again.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const pageIndex = Number.parseInt(pageStr, 10) || 0;
    await interaction.update(buildLyricsMessage(session, sessionId, pageIndex));
    return;
  }

  // Now Playing player controls
  if (!id.startsWith('vol07:player:')) return;
  const action = id.split(':')[2];

  // Read-only buttons don't require being in the voice channel
  if (action === 'queue') {
    const queue = interaction.inGuild() ? musicManager.get(interaction.guildId) : null;
    if (!queue || (!queue.currentTrack && queue.tracks.length === 0)) {
      await interaction.reply({ content: 'The queue is empty.', flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.reply({ ...buildQueueMessage(queue, 1), flags: MessageFlags.Ephemeral });
    return;
  }

  if (action === 'lyrics') {
    const queue = interaction.inGuild() ? musicManager.get(interaction.guildId) : null;
    if (!queue?.currentTrack) {
      await interaction.reply({
        content: 'Nothing is currently playing.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const result = await fetchLyrics(queue.currentTrack.title, queue.currentTrack.artist);
    if (!result) {
      await interaction.editReply({
        content: `No lyrics found on LRCLIB for **${truncate(queue.currentTrack.title, 70)}**.`,
      });
      return;
    }
    const lines = result.plainLyrics
      ? result.plainLyrics.split(/\r?\n/)
      : formatSyncedLyrics(result.syncedLyrics);
    const sessionId = crypto.randomBytes(6).toString('hex');
    const session = {
      title: result.title,
      artist: result.artist,
      album: result.album,
      source: result.source,
      synced: !result.plainLyrics && Boolean(result.syncedLyrics),
      pages: paginateLines(lines, 3200),
    };
    saveLyricsSession(sessionId, session);
    await interaction.editReply(buildLyricsMessage(session, sessionId, 0));
    return;
  }

  // Mutating controls require same voice channel
  const { queue, error } = validateActiveQueueControl(interaction);
  if (error) {
    await interaction.reply({ content: error, flags: MessageFlags.Ephemeral });
    return;
  }

  if (action === 'toggle') {
    if (!queue.currentTrack) {
      await interaction.reply({ content: 'Nothing is playing.', flags: MessageFlags.Ephemeral });
      return;
    }
    if (queue.isPaused()) {
      queue.resume();
    } else {
      queue.pause();
    }
    await interaction.update(buildNowPlayingMessage(queue));
    return;
  }

  if (action === 'skip') {
    const skipped = queue.skip();
    await interaction.reply({
      content: skipped ? `Skipped **${truncate(skipped.title, 70)}**.` : 'Nothing to skip.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (action === 'stop') {
    musicManager.destroy(interaction.guildId);
    const embed = createVol07Embed({ tone: 'plum', includeThumbnail: false })
      .setTitle('Playback Stopped')
      .setDescription('Cleared the queue and disconnected from the voice channel.');
    await interaction.update({ embeds: [embed], components: [], files: [] });
    return;
  }

  if (action === 'shuffle') {
    if (queue.tracks.length < 2) {
      await interaction.reply({
        content: 'Add at least 2 upcoming tracks to shuffle.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    queue.shuffle();
    await interaction.update(buildNowPlayingMessage(queue));
    return;
  }

  if (action === 'repeat') {
    queue.cycleRepeatMode();
    await interaction.update(buildNowPlayingMessage(queue));
    return;
  }

  if (action === 'autoplay') {
    queue.setAutoplay(!queue.autoplay);
    await interaction.update(buildNowPlayingMessage(queue));
    return;
  }

  if (action === 'voldown') {
    queue.setVolume(queue.volume - 10);
    await interaction.update(buildNowPlayingMessage(queue));
    return;
  }

  if (action === 'volup') {
    queue.setVolume(queue.volume + 10);
    await interaction.update(buildNowPlayingMessage(queue));
  }
}

async function handleSelectMenu(interaction) {
  if (!interaction.customId.startsWith('vol07:search:')) return;

  const [, , sessionId, ownerId] = interaction.customId.split(':');
  if (ownerId && interaction.user.id !== ownerId) {
    await interaction.reply({
      content: 'Only the user who ran `/search` can pick from this menu.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const tracks = getSearchResults(sessionId);
  if (!tracks) {
    await interaction.reply({
      content: 'These search results expired. Run `/search` again.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const { voiceChannel, error: voiceError } = validateJoinableVoiceChannel(interaction);
  if (voiceError) {
    await interaction.reply({ content: voiceError, flags: MessageFlags.Ephemeral });
    return;
  }

  const index = Number.parseInt(interaction.values[0], 10);
  const selected = tracks[index];
  if (!selected) {
    await interaction.reply({ content: 'Invalid track selection.', flags: MessageFlags.Ephemeral });
    return;
  }

  const track = {
    ...selected,
    requestedById: interaction.user.id,
    requestedByTag: interaction.user.username,
  };

  await interaction.deferUpdate();

  const queue = musicManager.getOrCreate(interaction.guildId, interaction.channel);
  bindQueueNotifications(queue);

  try {
    await queue.connect(voiceChannel);
  } catch {
    await interaction.editReply({
      content: `Could not connect to <#${voiceChannel.id}>. Check Connect/Speak permissions.`,
      components: [],
    });
    return;
  }

  if (!queue.currentTrack) {
    track._announcedInline = true;
    try {
      await queue.playTrack(track);
    } catch (error) {
      await interaction.editReply({
        content: error.message || 'Could not start audio stream.',
        components: [],
      });
      return;
    }
    await interaction.editReply(buildNowPlayingMessage(queue));
    return;
  }

  queue.tracks.push(track);
  const embed = createVol07Embed({ tone: 'lime', includeThumbnail: false })
    .setTitle('Added to Queue')
    .setDescription(
      `**${truncate(track.title, 70)}** — *${truncate(track.artist, 50)}* (\`${formatDuration(track.duration)}\`)\nPosition: \`#${queue.tracks.length}\``
    );
  await interaction.editReply({ embeds: [embed], components: [], files: [] });
}

export default {
  name: Events.InteractionCreate,
  once: false,
  /**
   * Central router for Slash Commands, Autocomplete, Buttons, and Select Menus.
   *
   * @param {import('discord.js').Interaction} interaction
   * @param {import('discord.js').Client} client
   */
  async execute(interaction, client) {
    try {
      if (interaction.isAutocomplete()) {
        const command = client.commands.get(interaction.commandName);
        if (!command || typeof command.autocomplete !== 'function') return;
        await command.autocomplete(interaction, client);
        return;
      }

      if (interaction.isButton()) {
        await handleButton(interaction);
        return;
      }

      if (interaction.isStringSelectMenu()) {
        await handleSelectMenu(interaction);
        return;
      }

      if (!interaction.isChatInputCommand()) return;

      const command = client.commands.get(interaction.commandName);
      if (!command) {
        logger.warn('Interaction', `Received unregistered command: /${interaction.commandName}`);
        await interaction
          .reply({
            content: `Command \`/${interaction.commandName}\` is not loaded in this runtime.`,
            flags: MessageFlags.Ephemeral,
          })
          .catch(() => {});
        return;
      }

      await command.execute(interaction, client);
    } catch (error) {
      logger.error('Interaction', 'Interaction handling failed.', error);

      const errorEmbed = createVol07Embed({ tone: 'plum', includeThumbnail: false })
        .setTitle('Signal Interrupted')
        .setDescription('An unexpected error occurred while processing that action. Please try again.');

      const payload = {
        embeds: [errorEmbed],
        flags: MessageFlags.Ephemeral,
      };

      if (interaction.isRepliable()) {
        if (interaction.replied || interaction.deferred) {
          await interaction.followUp(payload).catch(() => {});
        } else {
          await interaction.reply(payload).catch(() => {});
        }
      }
    }
  },
};
