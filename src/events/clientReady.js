import { ActivityType, Events } from 'discord.js';
import { BRAND } from '../config/brand.js';
import { env } from '../config/env.js';
import { registerSlashCommands } from '../deploy/registerCommands.js';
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

    const autoRegisterFlag = process.env.AUTO_REGISTER_COMMANDS?.trim().toLowerCase();
    const shouldAutoRegister =
      autoRegisterFlag === 'false'
        ? false
        : autoRegisterFlag === 'true' || Boolean(env.DISCORD_GUILD_ID);

    if (shouldAutoRegister && readyClient.commands.size > 0) {
      const payloads = [...readyClient.commands.values()].map((cmd) => cmd.data.toJSON());
      try {
        await registerSlashCommands(payloads);
      } catch (error) {
        logger.error(
          'Deploy',
          'Automatic slash command registration failed. Run "npm run register" manually after checking env vars.',
          error
        );
      }
    } else if (!env.DISCORD_GUILD_ID) {
      logger.warn(
        'Deploy',
        'DISCORD_GUILD_ID is not set — skipping automatic command registration. Run "npm run register" or set DISCORD_GUILD_ID for instant test-server registration.'
      );
    }
  },
};
