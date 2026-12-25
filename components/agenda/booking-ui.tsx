'use client';

// Small pieces the booking page and "Tu cita" share.
import React from 'react';
import { CalendarPlus, Download, Star } from 'lucide-react';

export const money = (v: number) => (v > 0 ? `$${Math.round(v).toLocaleString('es-CO')}` : 'Precio a consultar');
export const duration = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`);
export const mapsLink = (address: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;

// The business color, readable text on top of it, and a soft tint.
export function theme(color: string): React.CSSProperties {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const light = 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4;
  return { ['--bk' as any]: color, ['--bk-ink' as any]: light ? '#0f172a' : '#ffffff', ['--bk-soft' as any]: `${color}1a` };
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
