import { Events } from 'discord.js';
import { musicManager } from '../services/musicManager.js';
import { logger } from '../utils/logger.js';

export default {
  name: Events.VoiceStateUpdate,
  once: false,
  /**
   * Cleans up guild audio players when VOL-07 is disconnected or left alone in a voice channel.
   *
   * @param {import('discord.js').VoiceState} oldState
   * @param {import('discord.js').VoiceState} newState
   * @param {import('discord.js').Client} client
   */
  execute(oldState, newState, client) {
    const guildId = oldState.guild.id;
    const queue = musicManager.get(guildId);
    if (!queue) return;

    // Bot itself was disconnected/moved
    if (oldState.id === client.user?.id) {
      if (!newState.channelId) {
        logger.info('Voice', `Bot disconnected from voice in guild ${guildId}; clearing queue.`);
        musicManager.destroy(guildId);
      } else if (newState.channelId !== queue.voiceChannelId) {
        queue.voiceChannelId = newState.channelId;
      }
      return;
    }

    // Check if VOL-07 is now alone in its voice channel
    const botChannel = queue.voiceChannelId
      ? oldState.guild.channels.cache.get(queue.voiceChannelId)
      : null;

    if (!botChannel?.members) return;

    const humanCount = botChannel.members.filter((member) => !member.user.bot).size;
    if (humanCount === 0) {
      queue.scheduleEmptyDisconnect(() => musicManager.destroy(guildId));
    } else {
      queue.clearEmptyTimer();
    }
  },
};
