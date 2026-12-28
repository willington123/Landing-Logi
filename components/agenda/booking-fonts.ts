// Title fonts of the booking designs. preload: false → the phone downloads only the one the page uses.
import localFont from 'next/font/local';
import type { FontId } from '@/lib/booking-looks';

const barlow = localFont({ src: [{ path: '../../app/fonts/barlow-700.woff2', weight: '700' }, { path: '../../app/fonts/barlow-800.woff2', weight: '800' }], display: 'swap', preload: false });
const manrope = localFont({ src: '../../app/fonts/manrope.woff2', weight: '600 800', display: 'swap', preload: false });
const fredoka = localFont({ src: '../../app/fonts/fredoka.woff2', weight: '300 700', display: 'swap', preload: false });
const playfair = localFont({ src: '../../app/fonts/playfair.woff2', weight: '600 700', display: 'swap', preload: false });
const fraunces = localFont({ src: '../../app/fonts/fraunces.woff2', weight: '600 700', display: 'swap', preload: false });
const exo = localFont({ src: '../../app/fonts/exo2-italic.woff2', weight: '600 800', style: 'italic', display: 'swap', preload: false });
const cinzel = localFont({ src: '../../app/fonts/cinzel.woff2', weight: '600 800', display: 'swap', preload: false });

const family = (f: { style: { fontFamily: string } }) => f.style.fontFamily;
export const TITLE_FONTS: Record<FontId, { family: string; italic?: boolean }> = {
  inter: { family: 'var(--font-inter)' },
  barlow: { family: family(barlow) },
  manrope: { family: family(manrope) },
  fredoka: { family: family(fredoka) },
  playfair: { family: family(playfair) },
  fraunces: { family: family(fraunces) },
  exo: { family: family(exo), italic: true },
  cinzel: { family: family(cinzel) },
};
