import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { BRAND } from '../config/brand.js';
import { createBrandIconAttachment, createVol07Embed } from './embedBuilder.js';
import { buildProgressBar, formatDuration, paginateLines, truncate } from './format.js';

const REPEAT_LABELS = Object.freeze({
  off: 'Off',
  track: 'Track',
  queue: 'Queue',
});

const PROVIDER_LABELS = Object.freeze({
  audius: 'Audius',
  jamendo: 'Jamendo',
  direct: 'Direct Audio',
});

export function buildNowPlayingMessage(queue) {
  const track = queue.currentTrack;
  const elapsed = queue.getElapsedSeconds();
  const hasArtwork = Boolean(track.artworkUrl);
  const files = [];

  const embed = createVol07Embed({
    tone: queue.isPaused() ? 'silver' : 'lavender',
    includeThumbnail: !hasArtwork,
  });

  if (hasArtwork) {
    embed.setThumbnail(track.artworkUrl);
  } else {
    const icon = createBrandIconAttachment();
    if (icon) files.push(icon);
  }

  const titleLine = track.permalink
    ? `[${truncate(track.title, 80)}](${track.permalink})`
    : truncate(track.title, 80);

  const progress = buildProgressBar(elapsed, track.duration, 16);
  const statusTag = queue.isPaused() ? 'PAUSED' : track.isAutoplay ? 'AUTOPLAY' : 'NOW PLAYING';
  const nextTrack = queue.tracks[0];

  const warningLines = [];
  if (track._voiceWarning) {
    warningLines.push(`> **Audio Notice:** ${track._voiceWarning}`);
  } else if (queue.volume === 0) {
    warningLines.push('> **Audio Notice:** Volume is set to `0%`. Use `/volume` or `Vol +10` to turn it up.');
  }

  embed
    .setTitle(`${BRAND.name}  //  ${statusTag}`)
    .setDescription(
      `**${titleLine}**\n` +
        `${truncate(track.artist, 80)}\n\n` +
        `\`${formatDuration(elapsed)}\` ${progress} \`${formatDuration(track.duration)}\`` +
        (warningLines.length > 0 ? `\n\n${warningLines.join('\n')}` : '')
    )
    .addFields(
      { name: 'Volume', value: `\`${queue.volume}%\``, inline: true },
      { name: 'Repeat', value: `\`${REPEAT_LABELS[queue.repeatMode] ?? 'Off'}\``, inline: true },
      { name: 'Autoplay', value: `\`${queue.autoplay ? 'On' : 'Off'}\``, inline: true },
      { name: 'Source', value: `\`${PROVIDER_LABELS[track.provider] ?? track.provider}\``, inline: true },
      {
        name: 'Requested By',
        value: track.requestedById ? `<@${track.requestedById}>` : (track.requestedByTag ?? 'Autoplay'),
        inline: true,
      },
      {
        name: 'Up Next',
        value: nextTrack ? truncate(nextTrack.title, 40) : '`Queue empty`',
        inline: true,
      }
    );

  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('vol07:player:toggle')
      .setLabel(queue.isPaused() ? 'Resume' : 'Pause')
      .setStyle(queue.isPaused() ? ButtonStyle.Success : ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('vol07:player:skip')
      .setLabel('Skip')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('vol07:player:stop')
      .setLabel('Stop')
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId('vol07:player:shuffle')
      .setLabel('Shuffle')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(queue.tracks.length < 2),
    new ButtonBuilder()
      .setCustomId('vol07:player:repeat')
      .setLabel(`Repeat: ${REPEAT_LABELS[queue.repeatMode]}`)
      .setStyle(queue.repeatMode === 'off' ? ButtonStyle.Secondary : ButtonStyle.Primary)
  );

  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('vol07:player:lyrics')
      .setLabel('Lyrics')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('vol07:player:queue')
      .setLabel(`Queue (${queue.tracks.length})`)
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('vol07:player:autoplay')
      .setLabel(`Autoplay: ${queue.autoplay ? 'On' : 'Off'}`)
      .setStyle(queue.autoplay ? ButtonStyle.Success : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('vol07:player:voldown')
      .setLabel('Vol −10')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('vol07:player:volup')
      .setLabel('Vol +10')
      .setStyle(ButtonStyle.Secondary)
  );

  return { embeds: [embed], components: [row1, row2], files };
}

export function buildQueueMessage(queue, page = 1) {
  const perPage = 10;
  const totalPages = Math.max(1, Math.ceil(queue.tracks.length / perPage));
  const currentPage = Math.min(Math.max(1, page), totalPages);
  const start = (currentPage - 1) * perPage;
  const slice = queue.tracks.slice(start, start + perPage);

  const lines = [];
  if (queue.currentTrack) {
    lines.push(
      `**Now Playing:** ${truncate(queue.currentTrack.title, 60)} — *${truncate(queue.currentTrack.artist, 40)}* (\`${formatDuration(queue.currentTrack.duration)}\`)`
    );
    lines.push('');
  }

  if (slice.length === 0) {
    lines.push('No upcoming tracks in the queue. Use `/play` or `/search` to add more.');
  } else {
    slice.forEach((track, idx) => {
      const num = start + idx + 1;
      lines.push(
        `\`${String(num).padStart(2, '0')}.\` **${truncate(track.title, 55)}** — ${truncate(track.artist, 35)} (\`${formatDuration(track.duration)}\`)`
      );
    });
  }

  const totalDuration = queue.tracks.reduce((sum, t) => sum + (Number(t.duration) || 0), 0);
  const icon = createBrandIconAttachment();
  const embed = createVol07Embed({ tone: 'lavender' })
    .setTitle(`${BRAND.name}  //  QUEUE (${queue.tracks.length} UPCOMING)`)
    .setDescription(paginateLines(lines, 3800)[0])
    .addFields(
      { name: 'Page', value: `\`${currentPage} / ${totalPages}\``, inline: true },
      { name: 'Repeat', value: `\`${REPEAT_LABELS[queue.repeatMode]}\``, inline: true },
      { name: 'Autoplay', value: `\`${queue.autoplay ? 'On' : 'Off'}\``, inline: true },
      { name: 'Volume', value: `\`${queue.volume}%\``, inline: true },
      { name: 'Upcoming Duration', value: `\`${formatDuration(totalDuration)}\``, inline: true }
    );

  const components = [];
  if (totalPages > 1) {
    components.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`vol07:queue:${currentPage - 1}`)
          .setLabel('Previous')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(currentPage <= 1),
        new ButtonBuilder()
          .setCustomId(`vol07:queue:${currentPage + 1}`)
          .setLabel('Next')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(currentPage >= totalPages)
      )
    );
  }

  return { embeds: [embed], components, files: icon ? [icon] : [] };
}

export function buildLyricsMessage(session, sessionId, pageIndex = 0) {
  const totalPages = session.pages.length;
  const safeIndex = Math.min(Math.max(0, pageIndex), totalPages - 1);
  const icon = createBrandIconAttachment();

  const embed = createVol07Embed({ tone: session.synced ? 'lime' : 'lavender' })
    .setTitle(`Lyrics — ${truncate(session.title, 70)}`)
    .setDescription(session.pages[safeIndex])
    .addFields(
      { name: 'Artist', value: truncate(session.artist, 60), inline: true },
      { name: 'Mode', value: session.synced ? '`Synced (LRC)`' : '`Plain`', inline: true },
      { name: 'Page', value: `\`${safeIndex + 1} / ${totalPages}\``, inline: true }
    );

  if (session.album) {
    embed.addFields({ name: 'Album', value: truncate(session.album, 60), inline: true });
  }
  embed.addFields({ name: 'Source', value: `\`${session.source}\``, inline: true });

  const components = [];
  if (totalPages > 1) {
    components.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`vol07:lyrics:${sessionId}:${safeIndex - 1}`)
          .setLabel('Previous')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(safeIndex <= 0),
        new ButtonBuilder()
          .setCustomId(`vol07:lyrics:${sessionId}:${safeIndex + 1}`)
          .setLabel('Next')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(safeIndex >= totalPages - 1)
      )
    );
  }

  return { embeds: [embed], components, files: icon ? [icon] : [] };
}

/**
 * Shared helper that ensures queue callbacks are wired to post Now Playing & errors to the text channel.
 */
export function bindQueueNotifications(queue) {
  if (queue._notificationsBound) return;
  queue._notificationsBound = true;

  queue.onTrackStart = async (q, track) => {
    if (!q.textChannel?.send || track._announcedInline) return;
    try {
      await q.textChannel.send(buildNowPlayingMessage(q));
    } catch {
      // Ignore missing Send Messages permission
    }
  };

  queue.onTrackError = async (q, track, error) => {
    if (!q.textChannel?.send) return;
    try {
      const embed = createVol07Embed({ tone: 'plum', includeThumbnail: false })
        .setTitle('Playback Error')
        .setDescription(
          `Could not play **${truncate(track.title, 70)}**.\nSkipping to the next track.`
        );
      await q.textChannel.send({ embeds: [embed] });
    } catch {
      // Ignore send errors
    }
  };

  queue.onQueueEmpty = async (q) => {
    if (!q.textChannel?.send) return;
    try {
      const embed = createVol07Embed({ tone: 'silver', includeThumbnail: false })
        .setTitle(`${BRAND.name}  //  QUEUE COMPLETE`)
        .setDescription(
          'Finished playing all tracks in the queue. Use `/play` or `/search` to keep listening.\nI will leave voice after 3 minutes of inactivity.'
        );
      await q.textChannel.send({ embeds: [embed] });
    } catch {
      // Ignore send errors
    }
  };
}
