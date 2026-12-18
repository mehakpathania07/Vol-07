import { PermissionFlagsBits } from 'discord.js';
import { musicManager } from '../services/musicManager.js';

/**
 * Ensures the user is inside a voice channel the bot can join and speak in.
 * Returns `{ voiceChannel, error: null }` or `{ voiceChannel: null, error: string }`.
 */
export function validateJoinableVoiceChannel(interaction) {
  if (!interaction.inGuild()) {
    return { voiceChannel: null, error: 'Music commands can only be used inside a Discord server.' };
  }

  const voiceChannel = interaction.member?.voice?.channel ?? null;
  if (!voiceChannel) {
    return { voiceChannel: null, error: 'Join a voice channel first before running this command.' };
  }

  const botMember = interaction.guild?.members?.me ?? null;
  if (botMember) {
    const permissions = voiceChannel.permissionsFor(botMember);
    if (!permissions?.has(PermissionFlagsBits.Connect)) {
      return {
        voiceChannel: null,
        error: `I don't have permission to **Connect** to <#${voiceChannel.id}>.`,
      };
    }
    if (!permissions?.has(PermissionFlagsBits.Speak)) {
      return {
        voiceChannel: null,
        error: `I don't have permission to **Speak** in <#${voiceChannel.id}>.`,
      };
    }
  }

  return { voiceChannel, error: null };
}

/**
 * Ensures there is an active guild queue and the user is in the same voice channel as VOL-07.
 */
export function validateActiveQueueControl(interaction) {
  if (!interaction.inGuild()) {
    return { queue: null, error: 'This control can only be used inside a Discord server.' };
  }

  const queue = musicManager.get(interaction.guildId);
  if (!queue || (!queue.currentTrack && queue.tracks.length === 0)) {
    return { queue: null, error: 'Nothing is currently playing in this server.' };
  }

  const userVoiceId = interaction.member?.voice?.channelId ?? null;
  if (!userVoiceId) {
    return { queue: null, error: 'Join the voice channel to control playback.' };
  }

  if (queue.voiceChannelId && userVoiceId !== queue.voiceChannelId) {
    return {
      queue: null,
      error: `Join <#${queue.voiceChannelId}> to control the active VOL-07 player.`,
    };
  }

  return { queue, error: null };
}
