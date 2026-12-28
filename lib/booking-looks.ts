// Ready-made designs by type of business. The booking page (BookingPage), "Tu cita" and the printed QR (qr-poster) share them.

export type LookId = 'simple' | 'barber' | 'dental' | 'vet' | 'beauty' | 'spa' | 'gym' | 'health' | 'tattoo' | 'auto';
export type HeaderId = 'cover' | 'center' | 'hero';
export type ListId = 'list' | 'cards';
export type FontId = 'inter' | 'barlow' | 'manrope' | 'fredoka' | 'playfair' | 'fraunces' | 'exo' | 'cinzel';

export interface Palette {
  bg: string;
  a: string;
  b: string;
  c: string;
}
// A finished poster (public/qr, 3:4) with a blank square for the code. Measures are fractions of its width.
export interface PosterArt {
  src: string;
  code: { x: number; y: number; size: number }; // the blank square
  clear: number; // height of the empty strip on top, for the name
  ink: string; // texts and code
  text: string;
}
export interface BookingLook {
  id: LookId;
  label: string;
  font: FontId;
  upper: boolean; // titles in capitals
  page: { bg: string; card: string; line: string; dark: boolean; radius: number };
  colors: string[]; // buttons of the page; the first one comes with the design
  header: HeaderId;
  list: ListId;
  icons: IconId[];
  palettes: Palette[]; // of the QR; the store's own color is offered too
  headlines: string[];
  art?: PosterArt;
}

// Drawn on a 24 × 24 grid, as lines.
const ICONS = {
  scissors: ['M9 6a3 3 0 1 1-6 0a3 3 0 1 1 6 0Z', 'M9 18a3 3 0 1 1-6 0a3 3 0 1 1 6 0Z', 'M20 4 8.12 15.88', 'M14.8 14.8 20 20', 'M8.12 8.12 12 12'],
  comb: ['M3 6h18v4H3Z', 'M4.5 10v8M7.5 10v8M10.5 10v8M13.5 10v8M16.5 10v8M19.5 10v8'],
  pole: ['M7 2h10v4H7Z', 'M8 6h8v12H8Z', 'M7 18h10v4H7Z', 'M8 11l8-4.5M8 15.5l8-4.5M9.5 18 16 14.5'],
  razor: ['M3 5h12v5H3Z', 'M9 10v3', 'M7.5 13h3v8h-3Z', 'M18 5v5M21 5v5'],
  tooth: ['M12 5.5C10.5 4 8.6 3 6.9 3 4.5 3 3 5 3 7.6c0 2.4 1 3.7 1.6 5.6.7 2.3.8 7.8 2.9 7.8 2.1 0 1.6-5.5 4.5-5.5S14.4 21 16.5 21c2.1 0 2.2-5.5 2.9-7.8.6-1.9 1.6-3.2 1.6-5.6C21 5 19.5 3 17.1 3c-1.7 0-3.6 1-5.1 2.5Z'],
  toothbrush: ['M2 15h20v3H2Z', 'M14 15V9h8v6', 'M16.7 9v6M19.3 9v6'],
  smile: ['M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0Z', 'M7 13.5h10c-.6 2.6-2.5 4-5 4s-4.4-1.4-5-4Z', 'M9 9h.01M15 9h.01'],
  shield: ['M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z', 'm9 12 2 2 4-4'],
  paw: ['M13 4a2 2 0 1 1-4 0a2 2 0 1 1 4 0Z', 'M20 8a2 2 0 1 1-4 0a2 2 0 1 1 4 0Z', 'M22 16a2 2 0 1 1-4 0a2 2 0 1 1 4 0Z', 'M9 10a5 5 0 0 1 5 5v3.5a3.5 3.5 0 0 1-6.84 1.045Q6.52 17.48 4.46 16.84A3.5 3.5 0 0 1 5.5 10Z'],
  bone: ['M17 10c.7-.7 1.69 0 2.5 0a2.5 2.5 0 1 0 0-5 .5.5 0 0 1-.5-.5 2.5 2.5 0 1 0-5 0c0 .81.7 1.8 0 2.5l-7 7c-.7.7-1.69 0-2.5 0a2.5 2.5 0 0 0 0 5c.28 0 .5.22.5.5a2.5 2.5 0 1 0 5 0c0-.81-.7-1.8 0-2.5Z'],
  cat: ['M12 5c.67 0 1.35.09 2 .26 1.78-2 5.03-2.84 6.42-2.26 1.4.58-.42 7-.42 7 .57 1.07 1 2.24 1 3.44C21 17.9 16.97 21 12 21s-9-3-9-7.56c0-1.25.5-2.4 1-3.44 0 0-1.89-6.42-.5-7 1.39-.58 4.72.23 6.5 2.23A9.04 9.04 0 0 1 12 5Z', 'M8 14v.5M16 14v.5', 'M11.25 16.25h1.5L12 17l-.75-.75Z'],
  dog: ['M11.25 16.25h1.5L12 17z', 'M16 14v.5M8 14v.5', 'M4.42 11.247A13.152 13.152 0 0 0 4 14.556C4 18.728 7.582 21 12 21s8-2.272 8-6.444a11.702 11.702 0 0 0-.493-3.309', 'M8.5 8.5c-.384 1.05-1.083 2.028-2.344 2.5-1.931.722-3.576-.297-3.656-1-.113-.994 1.177-6.53 4-7 1.923-.321 3.651.845 3.651 2.235A7.497 7.497 0 0 1 14 5.277c0-1.39 1.844-2.598 3.767-2.277 2.823.47 4.113 6.006 4 7-.08.703-1.725 1.722-3.656 1-1.261-.472-1.855-1.45-2.239-2.5'],
  polish: ['M10 2h4v8h-4Z', 'M8 10h8l1.5 4v6.5a1.5 1.5 0 0 1-1.5 1.5H8a1.5 1.5 0 0 1-1.5-1.5V14Z', 'M6.5 16h11'],
  lipstick: ['M9.5 11V6.5L14.5 3v8', 'M8 11h8v4H8Z', 'M7 15h10v7H7Z'],
  flower: ['M12 5a3 3 0 1 1 3 3m-3-3a3 3 0 1 0-3 3m3-3v1M9 8a3 3 0 1 0 3 3M9 8h1m5 0a3 3 0 1 1-3 3m3-3h-1m-2 3v-1', 'M14 8a2 2 0 1 1-4 0a2 2 0 1 1 4 0Z', 'M12 10v12', 'M12 22c4.2 0 7-1.667 7-5-4.2 0-7 1.667-7 5Z', 'M12 22c-4.2 0-7-1.667-7-5 4.2 0 7 1.667 7 5Z'],
  sparkle: ['M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z', 'M20 3v4M22 5h-4'],
  leaf: ['M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z', 'M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12'],
  drop: ['M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z'],
  candle: ['M8 11h8v11H8Z', 'M12 11V9', 'M12 2c1.6 1.8 2.4 3 2.4 4.4a2.4 2.4 0 0 1-4.8 0C9.6 5 10.4 3.8 12 2Z', 'M5 22h14'],
  dumbbell: ['M9 12h6', 'M6 6h3v12H6Z', 'M15 6h3v12h-3Z', 'M3 9v6M21 9v6'],
  flame: ['M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z'],
  bolt: ['M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z'],
  timer: ['M10 2h4', 'M12 14l3-3', 'M20 14a8 8 0 1 1-16 0a8 8 0 1 1 16 0Z'],
  stethoscope: ['M11 2v2M5 2v2', 'M5 3H4a2 2 0 0 0-2 2v4a6 6 0 0 0 12 0V5a2 2 0 0 0-2-2h-1', 'M8 15a6 6 0 0 0 12 0v-3', 'M22 10a2 2 0 1 1-4 0a2 2 0 1 1 4 0Z'],
  heart: ['M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z', 'M3.22 12H9.5l.5-1 2 4.5 2-7 1.5 3.5h5.27'],
  cross: ['M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z'],
  skull: ['m12.5 17-.5-1-.5 1h1z', 'M15 22a1 1 0 0 0 1-1v-1a2 2 0 0 0 1.56-3.25 8 8 0 1 0-11.12 0A2 2 0 0 0 8 20v1a1 1 0 0 0 1 1z', 'M16 12a1 1 0 1 1-2 0a1 1 0 1 1 2 0Z', 'M10 12a1 1 0 1 1-2 0a1 1 0 1 1 2 0Z'],
  rose: ['M12 12a2 2 0 1 1 2-2', 'M12 14a4.5 4.5 0 1 1 4.5-4.5c0 2.5-2 4.5-4.5 4.5Z', 'M12 14v8', 'M12 20c3.5 0 5.5-1.5 5.5-4-3.5 0-5.5 1.5-5.5 4Z'],
  car: ['M3 17v-4l2.5-6h13L21 13v4Z', 'M3 13h18', 'M5 17v2.5M19 17v2.5', 'M6.5 15h.01M17.5 15h.01'],
  wrench: ['M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z'],
  calendar: ['M8 2v4M16 2v4', 'M5 4h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z', 'M3 10h18', 'm9 16 2 2 4-4'],
  star: ['M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01Z'],
  clock: ['M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0Z', 'M12 6v6l4 2'],
  chat: ['M7.9 20A9 9 0 1 0 4 16.1L2 22Z', 'M8 12h.01M12 12h.01M16 12h.01'],
};
export type IconId = keyof typeof ICONS;
export const iconPaths = (id: IconId): string[] => ICONS[id];

const light = (bg: string, line: string, radius = 16) => ({ bg, card: '#ffffff', line, dark: false, radius });

export const LOOKS: BookingLook[] = [
  {
    id: 'simple',
    label: 'Clásico',
    font: 'inter',
    upper: false,
    page: light('#f8fafc', '#e2e8f0'),
    colors: [],
    header: 'cover',
    list: 'list',
    icons: ['calendar', 'star', 'clock', 'chat'],
    palettes: [
      { bg: '#0B1F3A', a: '#FF6B4A', b: '#FFC845', c: '#2EC4B6' },
      { bg: '#5B2A86', a: '#E6397A', b: '#FF9F1C', c: '#FFE066' },
      { bg: '#F7F3EA', a: '#1F3A5F', b: '#E4572E', c: '#F3A712' },
    ],
    headlines: ['Escanea y reserva tu cita', '¡Escanéame!', 'Agenda aquí, sin filas'],
  },
  {
    id: 'barber',
    label: 'Barbería',
    font: 'barlow',
    upper: true,
    page: { bg: '#14161B', card: '#1E2128', line: '#343946', dark: true, radius: 6 },
    colors: ['#D0393E', '#D69A4A', '#3F78C9', '#F2EBDD'],
    header: 'hero',
    list: 'list',
    icons: ['scissors', 'pole', 'comb', 'razor'],
    palettes: [
      { bg: '#15181F', a: '#C1272D', b: '#F2EBDD', c: '#2B5C9E' },
      { bg: '#3A2418', a: '#D69A4A', b: '#F3E4CC', c: '#8C3B2A' },
      { bg: '#F2EBDD', a: '#15181F', b: '#C1272D', c: '#2B5C9E' },
    ],
    headlines: ['Escanea y agenda tu corte', '¡Escanéame!', 'Tu corte, sin hacer fila'],
    art: { src: '/qr/barber.webp', code: { x: 0.2238, y: 0.6106, size: 0.5506 }, clear: 0.298, ink: '#1A1214', text: '#FFFFFF' },
  },
  {
    id: 'dental',
    label: 'Odontología',
    font: 'manrope',
    upper: false,
    page: light('#EFF8FB', '#D3E8EF', 20),
    colors: ['#0E7FA6', '#0B5C8A', '#12857A', '#4B6BD6'],
    header: 'cover',
    list: 'list',
    icons: ['tooth', 'smile', 'toothbrush', 'sparkle'],
    palettes: [
      { bg: '#0E5A8A', a: '#3CC8E0', b: '#E4F7FB', c: '#8DE3C8' },
      { bg: '#E6F7FA', a: '#1597BB', b: '#0B4F71', c: '#7FDCCB' },
      { bg: '#12756B', a: '#8DE3C8', b: '#F4FBFA', c: '#FFC36B' },
    ],
    headlines: ['Escanea y agenda tu valoración', 'Tu sonrisa empieza aquí', '¡Escanéame!'],
    art: { src: '/qr/dental.webp', code: { x: 0.2624, y: 0.6971, size: 0.4742 }, clear: 0.3, ink: '#0B4F71', text: '#0B4F71' },
  },
  {
    id: 'vet',
    label: 'Veterinaria',
    font: 'fredoka',
    upper: false,
    page: light('#FFF7E8', '#F3E2C2', 26),
    colors: ['#E8602C', '#1B7F79', '#5F5AA2', '#D6336C'],
    header: 'center',
    list: 'cards',
    icons: ['paw', 'dog', 'bone', 'cat'],
    palettes: [
      { bg: '#FFC93C', a: '#FF7A48', b: '#FFFFFF', c: '#1B9C85' },
      { bg: '#FFE3EC', a: '#FF5D8F', b: '#FF9F43', c: '#5F5AA2' },
      { bg: '#1B7F79', a: '#FFC93C', b: '#FFF4DC', c: '#FF7A48' },
    ],
    headlines: ['Escanea y agenda la cita de tu mascota', '¡Escanéame y ven a consentirlo!', '¡Escanéame!'],
    art: { src: '/qr/vet.webp', code: { x: 0.2799, y: 0.5861, size: 0.4632 }, clear: 0.34, ink: '#3A2410', text: '#3A2410' },
  },
  {
    id: 'beauty',
    label: 'Belleza y uñas',
    font: 'playfair',
    upper: false,
    page: light('#FFF4F6', '#F6DCE3', 22),
    colors: ['#C2366B', '#7A1F46', '#8A4FBF', '#B5654A'],
    header: 'center',
    list: 'cards',
    icons: ['polish', 'lipstick', 'flower', 'sparkle'],
    palettes: [
      { bg: '#F9D5DE', a: '#D6336C', b: '#FFFFFF', c: '#7A1F46' },
      { bg: '#7A1F46', a: '#F7A8B8', b: '#FCE8EC', c: '#E2A35B' },
      { bg: '#EADCF8', a: '#8A4FBF', b: '#FFFFFF', c: '#F08FB0' },
    ],
    headlines: ['Escanea y reserva tu momento', 'Tu próxima cita está aquí', '¡Escanéame!'],
    art: { src: '/qr/beauty.webp', code: { x: 0.2403, y: 0.5718, size: 0.5193 }, clear: 0.3, ink: '#6B1838', text: '#6B1838' },
  },
  {
    id: 'spa',
    label: 'Spa y masajes',
    font: 'fraunces',
    upper: false,
    page: light('#F5F2EA', '#E3DCCB', 12),
    colors: ['#4C7358', '#8A5A35', '#3F6F86', '#2F4A3E'],
    header: 'hero',
    list: 'list',
    icons: ['leaf', 'candle', 'drop', 'flower'],
    palettes: [
      { bg: '#E9E3D5', a: '#6B8F71', b: '#FBF9F4', c: '#C08552' },
      { bg: '#2F4A3E', a: '#A8C3A0', b: '#EFE9DC', c: '#D9A66C' },
      { bg: '#DDE8E4', a: '#4E8098', b: '#FFFFFF', c: '#90C2A5' },
    ],
    headlines: ['Escanea y regálate un descanso', 'Reserva tu momento de calma', '¡Escanéame!'],
    art: { src: '/qr/spa.webp', code: { x: 0.2467, y: 0.5958, size: 0.5028 }, clear: 0.42, ink: '#2F4A3E', text: '#2F4A3E' },
  },
  {
    id: 'gym',
    label: 'Gimnasio y deporte',
    font: 'exo',
    upper: true,
    page: { bg: '#0F1013', card: '#1A1C21', line: '#30343C', dark: true, radius: 4 },
    colors: ['#E9FF3F', '#FF4D2E', '#5CE1E6', '#FFFFFF'],
    header: 'hero',
    list: 'list',
    icons: ['dumbbell', 'flame', 'bolt', 'timer'],
    palettes: [
      { bg: '#101114', a: '#E9FF3F', b: '#FFFFFF', c: '#FF4D2E' },
      { bg: '#D93A1C', a: '#101114', b: '#FFFFFF', c: '#FFC845' },
      { bg: '#1B2CC1', a: '#E9FF3F', b: '#FFFFFF', c: '#5CE1E6' },
    ],
    headlines: ['Escanea y reserva tu clase', 'Tu entreno empieza aquí', '¡Escanéame!'],
    art: { src: '/qr/gym.webp', code: { x: 0.2523, y: 0.6713, size: 0.4926 }, clear: 0.262, ink: '#0B0B0C', text: '#FFFFFF' },
  },
  {
    id: 'health',
    label: 'Salud y psicología',
    font: 'manrope',
    upper: false,
    page: light('#F3F6F3', '#DCE5DD', 14),
    colors: ['#2F6B4F', '#1F5D8C', '#6C5AA6', '#A5532F'],
    header: 'cover',
    list: 'list',
    icons: ['heart', 'stethoscope', 'cross', 'shield'],
    palettes: [
      { bg: '#1F5D8C', a: '#7CC6E6', b: '#F1F8FB', c: '#F4A259' },
      { bg: '#E3EEE6', a: '#3C7A5C', b: '#FFFFFF', c: '#A3CBB0' },
      { bg: '#E6E0F3', a: '#6C5AA6', b: '#FFFFFF', c: '#F2B5A7' },
    ],
    headlines: ['Escanea y agenda tu consulta', 'Tu cita en un minuto', '¡Escanéame!'],
  },
  {
    id: 'tattoo',
    label: 'Tatuajes',
    font: 'cinzel',
    upper: false,
    page: { bg: '#0C0C0D', card: '#18181A', line: '#333336', dark: true, radius: 2 },
    colors: ['#EDE6DA', '#C93442', '#D4A24C', '#9AA7B5'],
    header: 'hero',
    list: 'cards',
    icons: ['skull', 'rose', 'bolt', 'flame'],
    palettes: [
      { bg: '#0C0C0D', a: '#B3202C', b: '#EDE6DA', c: '#6B6B70' },
      { bg: '#EDE6DA', a: '#0C0C0D', b: '#B3202C', c: '#A89F90' },
      { bg: '#26303B', a: '#D4A24C', b: '#EDE6DA', c: '#8D3B3B' },
    ],
    headlines: ['Escanea y agenda tu próximo tatuaje', 'Tu idea, en tu piel', '¡Escanéame!'],
  },
  {
    id: 'auto',
    label: 'Taller y autolavado',
    font: 'barlow',
    upper: true,
    page: light('#F2F4F7', '#D7DCE3', 8),
    colors: ['#0D4C92', '#C8102E', '#14171C', '#B45309'],
    header: 'hero',
    list: 'list',
    icons: ['car', 'wrench', 'drop', 'clock'],
    palettes: [
      { bg: '#0D2C54', a: '#FFB400', b: '#FFFFFF', c: '#00A6ED' },
      { bg: '#FFB400', a: '#14171C', b: '#FFFFFF', c: '#D7263D' },
      { bg: '#14171C', a: '#D7263D', b: '#FFFFFF', c: '#8A94A3' },
    ],
    headlines: ['Escanea y aparta tu turno', 'Tu carro, sin esperas', '¡Escanéame!'],
  },
];

export const lookOf = (id: string | undefined): BookingLook => LOOKS.find((l) => l.id === id) || LOOKS[0];

// The design that fits the business, from its name and its services. 'simple' if nothing tells.
const HINTS: [LookId, RegExp][] = [
  ['vet', /veterinari|mascota|canin|felin|perr[oa]s?\b|gat[oa]s?\b|peluditos/],
  ['dental', /odonto|dental|dentist|ortodon|diente|blanqueamiento|endodon/],
  ['tattoo', /tatu|tattoo|piercing/],
  ['barber', /barber|barba|degrad|corte de (cabello|pelo)/],
  ['beauty', /unas\b|manicur|pedicur|pestan|cejas|maquilla|belleza|salon|peluquer|keratina|estetica/],
  ['spa', /\bspa\b|masaje|relaja|sauna/],
  ['gym', /gimnasio|\bgym\b|crossfit|entrena|pilates|yoga|cancha|padel/],
  ['auto', /autolavado|lavadero|taller|mecanic|vehiculo|aceite|moto/],
  ['health', /medic|psicolog|terapia|nutric|consulta|fisio|clinica|salud/],
];
export function guessLook(text: string): LookId {
  const t = text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return HINTS.find(([, re]) => re.test(t))?.[0] || 'simple';
}

// ---------- color ----------

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => v / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function mix(hex: string, other: string, part: number): string {
  const o = rgb(other);
  return `#${rgb(hex).map((v, i) => Math.round(v + (o[i] - v) * part).toString(16).padStart(2, '0')).join('')}`;
}
export const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

// The business's icons as a repeating background, for headers without a photo.
export function patternUrl(look: BookingLook, color: string, opacity: number): string {
  const spots = [[18, 14, -12], [98, 6, 10], [52, 84, 14], [130, 92, -8]];
  const body = spots
    .map(([x, y, turn], i) => `<g transform="translate(${x} ${y}) rotate(${turn} 24 24) scale(2)">${ICONS[look.icons[i % look.icons.length]].map((d) => `<path d="${d}"/>`).join('')}</g>`)
    .join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="184" height="150" fill="none" stroke="${color}" stroke-opacity="${opacity}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
