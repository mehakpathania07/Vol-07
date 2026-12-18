import { AttachmentBuilder, EmbedBuilder } from 'discord.js';
import { BRAND } from '../config/brand.js';

/**
 * Returns a Discord AttachmentBuilder for the VOL-07 CD jewel-case icon if present.
 *
 * @returns {AttachmentBuilder | null}
 */
export function createBrandIconAttachment() {
  if (!BRAND.hasLocalIcon()) {
    return null;
  }

  return new AttachmentBuilder(BRAND.iconPath, {
    name: BRAND.iconFileName,
  });
}

/**
 * Builds a VOL-07 branded EmbedBuilder with consistent typography, footer, and color tokens.
 *
 * @param {object} [options]
 * @param {'lavender' | 'lime' | 'silver' | 'plum'} [options.tone='lavender']
 * @param {boolean} [options.includeThumbnail=true]
 * @returns {EmbedBuilder}
 */
export function createVol07Embed({ tone = 'lavender', includeThumbnail = true } = {}) {
  const paletteMap = {
    lavender: BRAND.colors.icyLavender,
    lime: BRAND.colors.acidLime,
    silver: BRAND.colors.cdSilver,
    plum: BRAND.colors.midnightPlum,
  };

  const embed = new EmbedBuilder()
    .setColor(paletteMap[tone] ?? BRAND.colors.icyLavender)
    .setFooter({
      text: BRAND.footerText,
      iconURL: BRAND.hasLocalIcon() ? BRAND.iconAttachmentUrl : undefined,
    })
    .setTimestamp();

  if (includeThumbnail && BRAND.hasLocalIcon()) {
    embed.setThumbnail(BRAND.iconAttachmentUrl);
  }

  return embed;
}
