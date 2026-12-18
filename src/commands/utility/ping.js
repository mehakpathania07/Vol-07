import { SlashCommandBuilder } from 'discord.js';
import { BRAND } from '../../config/brand.js';
import { createBrandIconAttachment, createVol07Embed } from '../../utils/embedBuilder.js';
import { getVoiceDependencyStatus, verifyVoiceDependencies } from '../../utils/voiceCheck.js';

function formatUptime(totalSeconds) {
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = Math.floor(totalSeconds % 60);

  const parts = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0) parts.push(`${minutes}m`);
  parts.push(`${seconds}s`);
  return parts.join(' ');
}

export default {
  category: 'utility',
  data: new SlashCommandBuilder()
    .setName('ping')
    .setDescription('Inspect VOL-07 gateway latency, uptime, and voice dependency status.'),

  /**
   * @param {import('discord.js').ChatInputCommandInteraction} interaction
   * @param {import('discord.js').Client} client
   */
  async execute(interaction, client) {
    const startTime = Date.now();
    await interaction.deferReply();

    const roundTripMs = Date.now() - startTime;
    const wsPing = client.ws.ping >= 0 ? `${Math.round(client.ws.ping)} ms` : 'Calibrating...';

    let voiceStatus = getVoiceDependencyStatus();
    if (!voiceStatus.checked || !voiceStatus.ready) {
      voiceStatus = await verifyVoiceDependencies();
    }

    const iconAttachment = createBrandIconAttachment();
    const embed = createVol07Embed({ tone: 'lime' })
      .setTitle(`${BRAND.name}  //  SYSTEM TELEMETRY`)
      .setDescription('```ansi\n\u001b[1;35mSIGNAL LOCKED\u001b[0m  •  Phase 1 core online\n```')
      .addFields(
        {
          name: 'Gateway Heartbeat',
          value: `\`${wsPing}\``,
          inline: true,
        },
        {
          name: 'Interaction RTT',
          value: `\`${roundTripMs} ms\``,
          inline: true,
        },
        {
          name: 'Uptime',
          value: `\`${formatUptime(process.uptime())}\``,
          inline: true,
        },
        {
          name: 'Voice Dependencies',
          value: voiceStatus.ready
            ? `\`READY\` (${voiceStatus.opusBackend} • libsodium • ffmpeg)`
            : '`MISSING` (Run `npm run voice:check`)',
          inline: false,
        }
      );

    await interaction.editReply({
      embeds: [embed],
      files: iconAttachment ? [iconAttachment] : [],
    });
  },
};
