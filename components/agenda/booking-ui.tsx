'use client';

// Small pieces the booking page and "Tu cita" share.
import React from 'react';
import { CalendarPlus, Download, Star } from 'lucide-react';
import { contrast, lookOf, luminance, mix } from '@/lib/booking-looks';
import { TITLE_FONTS } from '@/components/agenda/booking-fonts';
import './booking-looks.css';

export const money = (v: number) => (v > 0 ? `$${Math.round(v).toLocaleString('es-CO')}` : 'Precio a consultar');
export const duration = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`);
export const mapsLink = (address: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;

// What the page's root needs: the business color (with readable text on top and a soft tint) and its design.
export function theme(b: { color: string; look?: string }): React.HTMLAttributes<HTMLElement> {
  const look = lookOf(b.look);
  const { bg, card, line, dark, radius } = look.page;
  // A dark color would disappear on a dark page: it gets lighter until its buttons stand out.
  let color = b.color;
  for (let i = 0; dark && contrast(color, card) < 2.2 && i < 12; i++) color = mix(color, '#ffffff', 0.12);
  const vars: Record<string, string> = { '--bk': color, '--bk-ink': luminance(color) > 0.4 ? '#0f172a' : '#ffffff', '--bk-soft': `${color}${dark ? '33' : '1a'}` };
  if (look.id === 'simple') return { style: vars };
  const font = TITLE_FONTS[look.font];
  Object.assign(vars, {
    '--bk-bg': bg,
    '--bk-card': card,
    '--bk-line': line,
    '--bk-r': `${radius}px`,
    '--bk-t1': dark ? '#f4f4f2' : '#17212b',
    '--bk-t2': dark ? '#b7bcc6' : '#4a5663',
    '--bk-t3': dark ? '#626875' : '#a3acb7',
    '--bk-font': font.family,
    '--bk-style': font.italic ? 'italic' : 'normal',
    '--bk-case': look.upper ? 'uppercase' : 'none',
  });
  return { style: vars, ...{ 'data-look': look.id, ...(dark ? { 'data-dark': '' } : {}) } };
}

export function Avatar({ name, photo, size = 'w-12 h-12 text-base' }: { name: string; photo?: string; size?: string }) {
  if (photo) return <img src={photo} alt="" className={`${size} rounded-full object-cover shrink-0 bg-slate-100`} />;
  return <span className={`${size} rounded-full shrink-0 bg-[var(--bk-soft)] text-slate-800 font-semibold flex items-center justify-center`}>{name.trim().charAt(0).toUpperCase()}</span>;
}

export const Stars = ({ value, size = 'w-4 h-4' }: { value: number; size?: string }) => (
  <span className="inline-flex" role="img" aria-label={`${value} de 5 estrellas`}>
    {[1, 2, 3, 4, 5].map((n) => (
      <Star key={n} className={`${size} ${n <= Math.round(value) ? 'fill-amber-400 text-amber-400' : 'fill-slate-200 text-slate-200'}`} />
    ))}
  </span>
);

const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]|\.\d{3}/g, '');
const btn = 'h-11 px-4 rounded-xl border border-slate-200 bg-white text-[14px] font-semibold text-slate-800 inline-flex items-center justify-center gap-2 hover:bg-slate-50';

export function CalendarButtons({ title, start, end, address, link, icsUrl }: { title: string; start: string; end: string; address: string; link: string; icsUrl: string }) {
  const q = new URLSearchParams({ action: 'TEMPLATE', text: title, dates: `${stamp(start)}/${stamp(end)}`, location: address, details: link ? `Cambiar o cancelar: ${link}` : '' });
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
      <a className={btn} href={`https://calendar.google.com/calendar/render?${q}`} target="_blank" rel="noreferrer">
        <CalendarPlus className="w-4 h-4" /> Google Calendar
      </a>
      <a className={btn} href={icsUrl}>
        <Download className="w-4 h-4" /> iPhone u otro calendario
      </a>
    </div>
  );
}
