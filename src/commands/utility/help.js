import { SlashCommandBuilder } from 'discord.js';
import { BRAND } from '../../config/brand.js';
import { createBrandIconAttachment, createVol07Embed } from '../../utils/embedBuilder.js';

const CATEGORY_LABELS = Object.freeze({
  utility: 'Core & Diagnostics',
  music: 'Playback & Queue',
  lyrics: 'Lyrics & Karaoke',
  playlists: 'Saved Playlists',
});

export default {
  category: 'utility',
  data: new SlashCommandBuilder()
    .setName('help')
    .setDescription('Browse active VOL-07 commands and planned modules.')
    .addStringOption((option) =>
      option
        .setName('command')
        .setDescription('Inspect a specific slash command')
        .setRequired(false)
        .setAutocomplete(true)
    ),

  /**
   * @param {import('discord.js').AutocompleteInteraction} interaction
   * @param {import('discord.js').Client} client
   */
  async autocomplete(interaction, client) {
    const focused = (interaction.options.getFocused() ?? '').toLowerCase();
    const choices = [...client.commands.values()]
      .map((cmd) => cmd.data.name)
      .sort((a, b) => a.localeCompare(b))
      .filter((name) => name.toLowerCase().includes(focused))
      .slice(0, 25)
      .map((name) => ({ name: `/${name}`, value: name }));

    await interaction.respond(choices);
  },

  /**
   * @param {import('discord.js').ChatInputCommandInteraction} interaction
   * @param {import('discord.js').Client} client
   */
  async execute(interaction, client) {
    const requestedName = interaction.options.getString('command')?.toLowerCase().trim();
    const iconAttachment = createBrandIconAttachment();

    if (requestedName) {
      const command = client.commands.get(requestedName);
      if (!command) {
        const notFoundEmbed = createVol07Embed({ tone: 'plum' })
          .setTitle(`${BRAND.name}  //  COMMAND NOT FOUND`)
          .setDescription(
            `No active command matches \`/${requestedName}\`.\nRun \`/help\` without arguments to view the active index.`
          );

        await interaction.reply({
          embeds: [notFoundEmbed],
          files: iconAttachment ? [iconAttachment] : [],
        });
        return;
      }

      const categoryLabel = CATEGORY_LABELS[command.category] ?? 'General';
      const detailEmbed = createVol07Embed({ tone: 'lavender' })
        .setTitle(`/${command.data.name}`)
        .setDescription(command.data.description)
        .addFields(
          { name: 'Module', value: `\`${categoryLabel}\``, inline: true },
          { name: 'Invocation', value: `\`/${command.data.name}\``, inline: true }
        );

      await interaction.reply({
        embeds: [detailEmbed],
        files: iconAttachment ? [iconAttachment] : [],
      });
      return;
    }

    const grouped = new Map();
    for (const command of client.commands.values()) {
      const category = command.category ?? 'utility';
      if (!grouped.has(category)) {
        grouped.set(category, []);
      }
      grouped.get(category).push(command);
    }

    const embed = createVol07Embed({ tone: 'lavender' })
      .setTitle(`${BRAND.name}  —  ${BRAND.tagline}`)
      .setDescription(
        'Phase 1 core foundation is active.\n' +
          'Music playback, lyrics, and playlists are **not implemented yet**.'
      );

    if (grouped.size === 0) {
      embed.addFields({
        name: 'Active Commands',
        value: 'No commands are currently loaded.',
        inline: false,
      });
    } else {
      const sortedCategories = [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b));
      for (const [category, commands] of sortedCategories) {
        const label = CATEGORY_LABELS[category] ?? category;
        const list = commands
          .sort((a, b) => a.data.name.localeCompare(b.data.name))
          .map((cmd) => `**\`/${cmd.data.name}\`** — ${cmd.data.description}`)
          .join('\n');

        embed.addFields({ name: label, value: list, inline: false });
      }
    }

    embed.addFields({
      name: 'Planned Modules (Not Yet Implemented)',
      value:
        '• **Playback & Queue** — `/play`, `/search`, `/pause`, `/resume`, `/skip`, `/stop`, `/queue`, `/volume`, `/shuffle`, `/repeat`, `/autoplay`, `/nowplaying`\n' +
        '• **Lyrics & Karaoke** — `/lyrics`, `/karaoke`\n' +
        '• **Playlists** — `/playlist` (SQLite persistence)',
      inline: false,
    });

    await interaction.reply({
      embeds: [embed],
      files: iconAttachment ? [iconAttachment] : [],
    });
  },
};
