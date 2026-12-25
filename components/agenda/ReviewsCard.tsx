'use client';

// Opinions customers gave after their appointments, in the editor of the booking page.
import React, { useState } from 'react';
import { formatWhen, publicReviews, type AgendaSettings, type Appointment } from '@/lib/agenda';
import { card } from '@/components/agenda/AgendaSetup';
import { Stars } from '@/components/agenda/booking-ui';

export default function ReviewsCard({ agenda, list, onChange }: { agenda: AgendaSettings; list: Appointment[]; onChange: (l: Appointment[]) => void }) {
  const [error, setError] = useState('');
  const [all, setAll] = useState(false);
  const sum = publicReviews({ ...agenda, bookingShowReviews: true }, list);
  const hide = async (x: Appointment) => {
    const hidden = !x.review!.hidden;
    setError('');
    try {
      const r = await fetch('/api/agenda/reviews', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: x.id, hidden }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.success) throw new Error(d.error || 'No se pudo guardar.');
      onChange(list.map((y) => (y.id === x.id ? { ...y, review: { ...y.review!, hidden } } : y)));
    } catch (e: any) {
      setError(e.message);
    }
  };
  return (
    <div className={`${card} p-5 space-y-3`}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[15px] font-semibold text-slate-900">Opiniones de tus clientes</h3>
        {sum && (
          <span className="text-[13px] text-slate-700 inline-flex items-center gap-1.5">
            <Stars value={sum.average} /> {sum.average.toLocaleString('es-CO', { minimumFractionDigits: 1 })} ({sum.count})
          </span>
        )}
      </div>
      {!list.length ? (
        <p className="text-[13px] text-slate-600">Aún no tienes opiniones. En la agenda, marca una cita como «Asistió» y toca «Pedirle su opinión por WhatsApp». Solo pueden opinar los clientes que asistieron.</p>
      ) : (
        <>
          <p className="text-xs text-slate-500">Si ocultas una, su texto sale de tu página, pero la calificación sigue contando en el promedio.</p>
          <ul className="divide-y divide-slate-100">
            {list.slice(0, all ? undefined : 5).map((x) => (
              <li key={x.id} className="py-2.5 flex items-start gap-3">
                <div className={`min-w-0 flex-1 space-y-0.5 ${x.review!.hidden ? 'opacity-50' : ''}`}>
                  <p className="text-[13px] font-medium text-slate-900 flex flex-wrap items-center gap-2">
                    {x.customerName} <Stars value={x.review!.stars} size="w-3.5 h-3.5" />
                  </p>
                  {x.review!.text && <p className="text-[13px] text-slate-700 break-words">{x.review!.text}</p>}
                  <p className="text-[11px] text-slate-500">
                    {agenda.services.find((s) => s.id === x.serviceId)?.name || 'Cita'} · {formatWhen(x.start, agenda.timezone)}
                  </p>
                </div>
                {x.review!.text && (
                  <button onClick={() => hide(x)} className="text-xs font-semibold text-slate-600 hover:text-slate-900 h-8 px-1 shrink-0">
                    {x.review!.hidden ? 'Mostrar' : 'Ocultar'}
                  </button>
                )}
              </li>
            ))}
          </ul>
          {!all && list.length > 5 && (
            <button onClick={() => setAll(true)} className="text-[13px] font-semibold text-[#0A6CF0]">
              Ver las {list.length}
            </button>
          )}
          {error && <p className="text-xs text-red-600">{error}</p>}
        </>
      )}
    </div>
  );
}
