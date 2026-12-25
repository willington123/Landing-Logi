'use client';

// Day and time picker of the booking page and of "Tu cita": a month calendar where only the days with free times can
// be tapped, and that day's times by part of the day.
import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { addDays, localParts, time12 } from '@/lib/agenda';

export interface Pick {
  date: string;
  time: string;
  staffId: string; // who is free at that time
}

const WEEKDAYS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
export const dayText = (date: string) => new Intl.DateTimeFormat('es-CO', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${date}T12:00:00Z`));
const monthText = (month: string) => new Intl.DateTimeFormat('es-CO', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(`${month}-15T12:00:00Z`));
const nextMonth = (month: string, n: number) => {
  const d = new Date(`${month}-15T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};

async function read(url: string) {
  const r = await fetch(url, { cache: 'no-store' });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.success) throw new Error(d.error || 'No pudimos cargar los horarios.');
  return d;
}

// url('') = the days with free times; url(date) = that day's times. `reload` changes after a time gets taken.
export default function SlotChooser({ url, timezone, maxDaysAhead, value, onPick, reload = 0 }: { url: (date: string) => string; timezone: string; maxDaysAhead: number; value: Pick | null; onPick: (p: Pick | null) => void; reload?: number }) {
  const today = localParts(new Date(), timezone).date;
  const last = addDays(today, maxDaysAhead);
  const [days, setDays] = useState<Set<string> | null>(null);
  const [date, setDate] = useState(value?.date || '');
  const [month, setMonth] = useState((value?.date || today).slice(0, 7));
  const [slots, setSlots] = useState<{ time: string; staffId: string }[] | null>(null);
  const [error, setError] = useState('');
  const [again, setAgain] = useState(0);
  const base = url('');

  useEffect(() => {
    let live = true;
    setDays(null);
    setError('');
    read(base)
      .then((d) => {
        if (!live) return;
        const open: string[] = d.days.map((x: { date: string }) => x.date);
        setDays(new Set(open));
        // The day already chosen, or the first one with free times.
        const start = date && open.includes(date) ? date : open[0] || '';
        setDate(start);
        if (start) setMonth(start.slice(0, 7));
      })
      .catch((e) => live && setError(e.message));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, reload, again]);

  useEffect(() => {
    if (!date || !days) return;
    let live = true;
    setSlots(null);
    read(url(date))
      .then((d) => live && setSlots(d.slots))
      .catch((e) => live && setError(e.message));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days, date]);

  const cells = useMemo(() => {
    const first = `${month}-01`;
    const lead = (new Date(`${first}T12:00:00Z`).getUTCDay() + 6) % 7; // Monday first
    const count = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
    return [...Array.from({ length: lead }, () => ''), ...Array.from({ length: count }, (_, i) => addDays(first, i))];
  }, [month]);

  if (error)
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
        {error}{' '}
        <button type="button" onClick={() => setAgain((n) => n + 1)} className="font-semibold underline">
          Intentar de nuevo
        </button>
      </div>
    );
  if (days && !days.size) return <p className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-600">No hay horarios libres en los próximos {maxDaysAhead} días. Prueba con otro servicio o profesional.</p>;

  const parts = [
    { name: 'Mañana', list: (slots || []).filter((s) => s.time < '12:00') },
    { name: 'Tarde', list: (slots || []).filter((s) => s.time >= '12:00' && s.time < '18:00') },
    { name: 'Noche', list: (slots || []).filter((s) => s.time >= '18:00') },
  ].filter((p) => p.list.length);
  const nav = 'w-10 h-10 rounded-full flex items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-25';

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-200 bg-white p-3">
        <div className="flex items-center justify-between mb-1">
          <button type="button" className={nav} disabled={month <= today.slice(0, 7)} onClick={() => setMonth(nextMonth(month, -1))} aria-label="Mes anterior">
            <ChevronLeft className="w-5 h-5" />
          </button>
          <p className="text-[15px] font-semibold text-slate-900 first-letter:uppercase" aria-live="polite">
            {monthText(month)}
          </p>
          <button type="button" className={nav} disabled={month >= last.slice(0, 7)} onClick={() => setMonth(nextMonth(month, 1))} aria-label="Mes siguiente">
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>
        <div className="grid grid-cols-7 text-center">
          {WEEKDAYS.map((w, i) => (
            <span key={i} className="text-[12px] text-slate-500 py-1" aria-hidden="true">
              {w}
            </span>
          ))}
          {cells.map((d, i) => {
            if (!d) return <span key={`x${i}`} />;
            const open = Boolean(days?.has(d));
            const on = d === date;
            return (
              <button
                key={d}
                type="button"
                disabled={!open}
                aria-pressed={on}
                aria-label={`${dayText(d)}${open ? '' : ', sin horarios'}`}
                onClick={() => (setDate(d), onPick(null))}
                className={`mx-auto my-0.5 w-10 h-10 rounded-full text-[15px] transition-colors ${on && open ? 'bg-[var(--bk)] text-[var(--bk-ink)] font-semibold' : open ? 'font-semibold text-slate-900 bg-[var(--bk-soft)] hover:ring-2 hover:ring-[var(--bk)]' : `text-slate-300 ${days ? '' : 'animate-pulse'}`}`}
              >
                {Number(d.slice(8))}
              </button>
            );
          })}
        </div>
      </div>
      {date && days && (
        <div className="space-y-4">
          <p className="text-[15px] font-semibold text-slate-900 first-letter:uppercase">{dayText(date)}</p>
          {!slots ? (
            <Loader2 className="w-5 h-5 animate-spin text-slate-400" aria-label="Cargando horarios" />
          ) : parts.length ? (
            parts.map((p) => (
              <div key={p.name} className="space-y-2">
                <p className="text-[13px] text-slate-600">{p.name}</p>
                <div className="grid grid-cols-3 gap-2">
                  {p.list.map((s) => {
                    const on = value?.date === date && value.time === s.time;
                    return (
                      <button
                        key={s.time}
                        type="button"
                        aria-pressed={on}
                        onClick={() => onPick({ date, time: s.time, staffId: s.staffId })}
                        className={`h-11 rounded-xl border text-[14px] font-medium transition-colors ${on ? 'bg-[var(--bk)] border-[var(--bk)] text-[var(--bk-ink)]' : 'bg-white border-slate-200 text-slate-800 hover:border-[var(--bk)]'}`}
                      >
                        {time12(s.time)}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          ) : (
            <p className="text-sm text-slate-600">Ese día ya se llenó. Elige otro.</p>
          )}
        </div>
      )}
    </div>
  );
}
