// When the order came in, short enough for a list: "Hoy, 3:40 p. m.", "Ayer, 9:05 a. m.", "22 dic, 11:28 a. m."
// (with the year when it isn't this one). In the time zone of whoever is looking.
import React from 'react';

export function orderDate(iso?: string | null, now = new Date()): string {
  const d = new Date(iso || '');
  if (Number.isNaN(d.getTime())) return '';
  const time = d.toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit', hour12: true });
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return `Hoy, ${time}`;
  if (d.toDateString() === yesterday.toDateString()) return `Ayer, ${time}`;
  const month = d.toLocaleDateString('es-CO', { month: 'short' }).replace('.', '');
  return d.getFullYear() === now.getFullYear() ? `${d.getDate()} ${month}, ${time}` : `${d.getDate()} ${month} ${d.getFullYear()}`;
}

export default function OrderDate({ iso, className = '' }: { iso?: string | null; className?: string }) {
  const text = orderDate(iso);
  if (!text) return null;
  return (
    <time dateTime={iso || undefined} title={`Llegó el ${new Date(iso!).toLocaleString('es-CO', { dateStyle: 'full', timeStyle: 'short' })}`} className={`whitespace-nowrap ${className}`}>
      {text}
    </time>
  );
}
