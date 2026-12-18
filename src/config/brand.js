import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const ICON_PATH = fileURLToPath(new URL('../../assets/vol07-icon.jpg', import.meta.url));

/**
 * VOL-07 Visual Identity & Brand Tokens
 * Aesthetic: Premium, futuristic, dreamy, and nostalgic CD jewel-case hardware.
 */
export const BRAND = Object.freeze({
  name: 'VOL-07',
  tagline: 'MUSIC BEYOND SOUND',
  version: '0.1.0-phase1',
  iconFileName: 'vol07-icon.jpg',
  iconAttachmentUrl: 'attachment://vol07-icon.jpg',
  iconPath: ICON_PATH,
  hasLocalIcon: () => fs.existsSync(ICON_PATH),
  colors: Object.freeze({
    midnightPlum: 0x171523,
    icyLavender: 0xAFA3E8,
    acidLime: 0xD8F36A,
    cdSilver: 0xDDE1E9,
  }),
  hex: Object.freeze({
    midnightPlum: '#171523',
    icyLavender: '#AFA3E8',
    acidLime: '#D8F36A',
    cdSilver: '#DDE1E9',
  }),
  footerText: 'VOL-07  •  MUSIC BEYOND SOUND',
});
