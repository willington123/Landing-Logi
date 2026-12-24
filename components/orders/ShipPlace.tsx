'use client';

// Where the package is, as the carrier tells it: a badge under the order's status and, in the detail, its whole trip.
import React from 'react';
import { MapPin } from 'lucide-react';
import { placeDays, shipPlace } from '@/lib/ship-place';
import type { OrderItem } from '@/lib/types';

const SLOW_DAYS = 3; // this long in the same place: worth a look
const when = (iso: string) => new Date(iso).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' });
const ago = (d: number) => (d === 1 ? '1 día' : `${d} días`);

export function ShipPlaceBadge({ order, className = '' }: { order: OrderItem; className?: string }) {
  const p = shipPlace(order);
  if (!p || p.id === 'none') return null;
  const days = placeDays(p);
  return (
    <span title={[p.hint, p.text && p.text !== p.label ? `La transportadora dice: «${p.text}».` : '', p.at ? `Desde ${when(p.at)}.` : ''].filter(Boolean).join(' ')} className={`inline-flex items-center gap-1 text-[11px] font-medium px-1.5 py-0.5 rounded whitespace-nowrap ${p.cls} ${className}`}>
      <MapPin className="w-3 h-3 shrink-0" />
      {p.label}
      {days > 0 && <span className={days >= SLOW_DAYS ? 'font-bold' : 'opacity-70'}>· {days} d</span>}
    </span>
  );
}

export function ShipTrack({ order }: { order: OrderItem }) {
  const s = order.shipStatus;
  if (!s) return null;
  const p = shipPlace(order);
  const days = p ? placeDays(p) : 0;
  const steps = s.history?.length ? s.history : [s];
  return (
    <div className="p-3 rounded-xl border border-slate-200 space-y-2 text-[13px]">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-xs font-semibold text-slate-700">Seguimiento del envío</span>
        <ShipPlaceBadge order={order} />
      </div>
      {p && p.id !== 'none' && (
        <p className="text-[12.5px] text-slate-600">
          {p.hint}
          {days >= SLOW_DAYS && <strong className="font-semibold text-amber-800"> Lleva {ago(days)} sin cambios.</strong>}
        </p>
      )}
      <ol className="space-y-1.5">
        {steps.map((h, i) => (
          <li key={i} className="flex gap-2">
            <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${i === 0 ? 'bg-sky-600' : 'bg-slate-300'}`} />
            <span className="min-w-0">
              <span className={i === 0 ? 'font-semibold text-slate-900' : 'text-slate-700'}>{h.text}</span>
              {h.novelty && h.novelty !== h.text && <span className="text-amber-800"> · {h.novelty}</span>}
              <span className="block text-[11.5px] text-slate-500">{when(h.at)}</span>
            </span>
          </li>
        ))}
      </ol>
      <p className="text-[11.5px] text-slate-500">La hora es cuando llegó el aviso a Konnexa; puede tardar unas horas.</p>
    </div>
  );
}
