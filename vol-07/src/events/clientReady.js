import { ActivityType, Events } from 'discord.js';
import { BRAND } from '../config/brand.js';
import { logger } from '../utils/logger.js';
import { verifyVoiceDependencies } from '../utils/voiceCheck.js';

export default {
  name: Events.ClientReady,
  once: true,
  /**
   * @param {import('discord.js').Client<true>} readyClient
   */
  async execute(readyClient) {
    logger.info('Gateway', `Authenticated as ${readyClient.user.tag} (${readyClient.user.id})`);
    logger.info('Gateway', `Serving ${readyClient.guilds.cache.size} guild(s) | ${BRAND.tagline}`);

    readyClient.user.setPresence({
      status: 'online',
      activities: [
        {
          name: BRAND.tagline,
          type: ActivityType.Listening,
        },
      ],
    });

    await verifyVoiceDependencies();
  },
};
