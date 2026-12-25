'use client';

// The three views of the agenda's calendar: day (a column per professional, appointments can be dragged with the
// mouse), week and month.
import React, { useEffect, useRef, useState } from 'react';
import { addDays, DAY_NAMES, freeSlots, localParts, time12, toMin, type AgendaBlock, type AgendaSettings, type Appointment, type AppointmentStatus } from '@/lib/agenda';

export const STATUS_STYLE: Record<AppointmentStatus, string> = {
  pending: 'bg-amber-50 border-amber-300 text-amber-900',
  confirmed: 'bg-emerald-50 border-emerald-300 text-emerald-900',
  completed: 'bg-sky-50 border-sky-300 text-sky-900',
  no_show: 'bg-red-50 border-red-300 text-red-900',
  cancelled: 'bg-slate-50 border-slate-200 text-slate-400 line-through',
};
const HOUR_PX = 64;
const isActive = (x: Appointment) => x.status === 'pending' || x.status === 'confirmed';
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const hourLabel = (h: number) => `${h % 12 || 12} ${h < 12 ? 'a. m.' : 'p. m.'}`;
const STRIPES = 'repeating-linear-gradient(135deg, #e2e8f0 0 6px, #f1f5f9 6px 12px)';
const allDay = (b: AgendaBlock) => b.start === '00:00' && b.end === '23:59';
export const blocksOf = (a: AgendaSettings, date: string, staffId = '') => a.blocks.filter((b) => b.date === date && (!b.staffId || !staffId || b.staffId === staffId));

interface Drag {
  x: Appointment;
  grab: number; // px between the top of the card and the mouse
  startX: number;
  startY: number;
  on: boolean; // passed the threshold: it's a drag, not a click
  target: { staffId: string; time: string } | null;
}

export function DayView({
  agenda,
  date,
  staff,
  list,
  loading,
  onOpen,
  onNew,
  onMove,
  onBlock,
}: {
  agenda: AgendaSettings;
  date: string;
  staff: AgendaSettings['staff'];
  list: Appointment[];
  loading: boolean;
  onOpen: (a: Appointment) => void;
  onNew: (time: string, staffId: string) => void;
  onMove: (a: Appointment, time: string, staffId: string) => void;
  onBlock: (b: AgendaBlock) => void;
}) {
  const [now, setNow] = useState(() => localParts(new Date(), agenda.timezone));
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const columns = useRef<Record<string, HTMLDivElement | null>>({});
  const moved = useRef(false); // the click that ends a drag must not open the appointment
  useEffect(() => {
    const t = setInterval(() => setNow(localParts(new Date(), agenda.timezone)), 60000);
    return () => clearInterval(t);
  }, [agenda.timezone]);

  const today = list.filter((x) => localParts(new Date(x.start), agenda.timezone).date === date);
  const closed = agenda.closedDays.includes(date);
  const wd = String(new Date(`${date}T12:00:00Z`).getUTCDay());
  const works = (p: AgendaSettings['staff'][number]) => (closed || p.daysOff.includes(date) ? [] : p.schedule[wd] || []);
  const ranges = staff.flatMap(works);
  const startOf = (x: Appointment) => toMin(localParts(new Date(x.start), agenda.timezone).hhmm);
  const length = (x: Appointment) => (new Date(x.end).getTime() - new Date(x.start).getTime()) / 60000;
  const partial = blocksOf(agenda, date).filter((b) => !allDay(b));
  const startH = Math.min(8, ...ranges.map((r) => Math.floor(toMin(r.start) / 60)), ...today.map((x) => Math.floor(startOf(x) / 60)), ...partial.map((b) => Math.floor(toMin(b.start) / 60)));
  const endH = Math.min(24, Math.max(18, ...ranges.map((r) => Math.ceil(toMin(r.end) / 60)), ...today.map((x) => Math.ceil((startOf(x) + length(x)) / 60)), ...partial.map((b) => Math.ceil(toMin(b.end) / 60))));
  const hours = Array.from({ length: endH - startH }, (_, i) => startH + i);
  const y = (min: number) => ((min - startH * 60) / 60) * HOUR_PX;

  const begin = (e: React.PointerEvent, x: Appointment) => {
    moved.current = false;
    // Fingers scroll the calendar; on the phone it's moved with "Reprogramar".
    if (e.pointerType === 'touch' || e.button !== 0 || !isActive(x) || loading) return;
    const others = today.filter((o) => o.id !== x.id && isActive(o)).map((o) => ({ staffId: o.staffId, start: o.start, end: o.end }));
    const free = new Map(staff.map((p) => [p.id, freeSlots(agenda, x.serviceId, date, others, { staffId: p.id, panel: true }).map((s) => s.time)]));
    const d: Drag = { x, grab: e.clientY - e.currentTarget.getBoundingClientRect().top, startX: e.clientX, startY: e.clientY, on: false, target: null };
    dragRef.current = d;
    const update = (v: Drag | null) => {
      dragRef.current = v;
      setDrag(v);
    };
    const move = (ev: PointerEvent) => {
      const cur = dragRef.current;
      if (!cur) return;
      if (!cur.on && Math.hypot(ev.clientX - cur.startX, ev.clientY - cur.startY) < 6) return;
      moved.current = true;
      let target: Drag['target'] = null;
      for (const p of staff) {
        const box = columns.current[p.id]?.getBoundingClientRect();
        if (!box || ev.clientX < box.left || ev.clientX > box.right) continue;
        const min = startH * 60 + ((ev.clientY - cur.grab - box.top) / HOUR_PX) * 60;
        const near = (free.get(p.id) || []).reduce<string | null>((best, t) => (best === null || Math.abs(toMin(t) - min) < Math.abs(toMin(best) - min) ? t : best), null);
        if (near && Math.abs(toMin(near) - min) <= 45) target = { staffId: p.id, time: near };
      }
      update({ ...cur, on: true, target });
    };
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', stop);
      window.removeEventListener('keydown', key);
      setTimeout(() => (moved.current = false), 0); // after the click that follows the drop
      update(null);
    };
    const up = () => {
      const t = dragRef.current?.on ? dragRef.current.target : null;
      stop();
      if (t && (t.staffId !== x.staffId || toMin(t.time) !== startOf(x))) onMove(x, t.time, t.staffId);
    };
    const key = (ev: KeyboardEvent) => ev.key === 'Escape' && stop();
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', stop);
    window.addEventListener('keydown', key);
  };

  if (!staff.length) return <p className="text-sm text-slate-500">No hay profesionales activos.</p>;
  return (
    <div className={`overflow-x-auto ${drag?.on ? 'cursor-grabbing select-none' : ''}`}>
      {closed && <p className="mb-3 rounded-lg bg-slate-100 text-slate-700 text-[13px] px-3 py-2">Este día no abres. Lo cambias en Ajustes → Días que no abres.</p>}
      <div className={`grid pt-2 ${staff.length > 1 ? 'min-w-[560px]' : ''}`} style={{ gridTemplateColumns: `60px repeat(${staff.length}, minmax(160px, 1fr))` }}>
        <div />
        {staff.map((p) => {
          const full = blocksOf(agenda, date, p.id).find(allDay);
          const why = closed ? '' : p.daysOff.includes(date) ? 'día libre' : !(p.schedule[wd] || []).length ? 'no atiende' : '';
          return (
            <div key={p.id} className="px-2 pb-2 text-[13px] font-semibold text-slate-800 flex items-center gap-2 min-w-0">
              {p.photo && <img src={p.photo} alt="" className="w-6 h-6 rounded-full object-cover shrink-0" />}
              <span className="truncate">{p.name}</span>
              {why && <span className="text-[11px] font-normal text-slate-500 shrink-0">{why}</span>}
              {full && (
                <button onClick={() => onBlock(full)} className="text-[11px] font-medium text-slate-600 underline shrink-0">
                  bloqueado
                </button>
              )}
            </div>
          );
        })}
        <div className="relative" style={{ height: hours.length * HOUR_PX }}>
          {hours.map((h, i) => (
            <div key={h} className="absolute right-2 text-[11px] text-slate-500 whitespace-nowrap" style={{ top: i * HOUR_PX - 8 }}>
              {hourLabel(h)}
            </div>
          ))}
        </div>
        {staff.map((p) => {
          const busy = today.filter((x) => x.staffId === p.id);
          return (
            <div key={p.id} ref={(el) => void (columns.current[p.id] = el)} className="relative border-l border-slate-200 bg-slate-50" style={{ height: hours.length * HOUR_PX }}>
              {works(p).map((r, i) => (
                <button
                  key={i}
                  onClick={(e) => {
                    // The time under the mouse, on the store's grid (every 15, 30 min…).
                    const min = e.detail ? ((e.clientY - e.currentTarget.getBoundingClientRect().top) / HOUR_PX) * 60 : 0;
                    onNew(hhmm(toMin(r.start) + Math.floor(min / agenda.slotStepMin) * agenda.slotStepMin), p.id);
                  }}
                  title="Agendar o bloquear aquí"
                  aria-label={`Agendar con ${p.name} desde las ${time12(r.start)}`}
                  className="absolute inset-x-0 bg-white hover:bg-[#0A6CF0]/[0.05]"
                  style={{ top: y(toMin(r.start)), height: y(toMin(r.end)) - y(toMin(r.start)) }}
                />
              ))}
              {hours.map((h, i) => (
                <div key={h} className="absolute inset-x-0 border-t border-slate-200/70 pointer-events-none" style={{ top: i * HOUR_PX }} />
              ))}
              {blocksOf(agenda, date, p.id).map((b) => {
                const top = Math.max(0, y(toMin(b.start)));
                const height = Math.min(hours.length * HOUR_PX, y(toMin(b.end))) - top;
                return (
                  <button
                    key={b.id}
                    onClick={() => onBlock(b)}
                    className="absolute inset-x-0 px-2 py-1 text-left text-[12px] text-slate-700 overflow-hidden flex items-start"
                    style={{ top, height, background: STRIPES }}
                    aria-label={`Bloqueado${b.reason ? `: ${b.reason}` : ''}`}
                  >
                    <span className="bg-white/90 rounded px-1.5 py-0.5 truncate">{b.reason || 'Bloqueado'}</span>
                  </button>
                );
              })}
              {busy.map((x) => {
                const service = agenda.services.find((v) => v.id === x.serviceId);
                const height = Math.max(26, (length(x) / 60) * HOUR_PX - 2);
                const dragging = drag?.on && drag.x.id === x.id;
                return (
                  <button
                    key={x.id}
                    onPointerDown={(e) => begin(e, x)}
                    onClick={() => !moved.current && onOpen(x)}
                    onDragStart={(e) => e.preventDefault()}
                    className={`absolute left-1 rounded-lg border px-2 py-1 text-left overflow-hidden flex flex-col justify-start ${STATUS_STYLE[x.status]} ${isActive(x) ? 'cursor-grab' : ''} ${dragging ? 'opacity-40' : ''} ${x.status === 'cancelled' ? 'opacity-50 z-0 right-[45%]' : 'z-10 right-1'}`}
                    style={{ top: y(startOf(x)) + 1, height }}
                  >
                    <p className="w-full text-[12px] leading-tight font-semibold truncate">
                      {time12(localParts(new Date(x.start), agenda.timezone).hhmm)} · {x.customerName}
                    </p>
                    {height > 36 && <p className="w-full text-[11px] truncate">{service?.name || 'Servicio'}</p>}
                  </button>
                );
              })}
              {drag?.on && drag.target?.staffId === p.id && (
                <div
                  className="absolute left-1 right-1 z-20 rounded-lg border-2 border-[#0A6CF0] bg-[#0A6CF0]/10 px-2 py-0.5 text-[12px] font-semibold text-[#0A4FB0] pointer-events-none"
                  style={{ top: y(toMin(drag.target.time)), height: Math.max(26, ((agenda.services.find((s) => s.id === drag.x.serviceId)?.durationMin || 30) / 60) * HOUR_PX) }}
                >
                  {time12(drag.target.time)}
                </div>
              )}
              {now.date === date && toMin(now.hhmm) >= startH * 60 && toMin(now.hhmm) < endH * 60 && (
                <div className="absolute inset-x-0 z-10 border-t-2 border-red-500 pointer-events-none" style={{ top: y(toMin(now.hhmm)) }} />
              )}
            </div>
          );
        })}
      </div>
      {drag?.on && !drag.target && <p className="sticky bottom-0 mt-2 text-[12px] text-slate-600">Suéltala en un horario libre de quien haga este servicio.</p>}
    </div>
  );
}

export function WeekView({ agenda, from, staffId, list, onOpen, onDay, onBlock }: { agenda: AgendaSettings; from: string; staffId: string; list: Appointment[]; onOpen: (a: Appointment) => void; onDay: (d: string) => void; onBlock: (b: AgendaBlock) => void }) {
  const today = localParts(new Date(), agenda.timezone).date;
  return (
    <div className="grid grid-cols-1 sm:grid-cols-7 gap-2">
      {Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((d) => {
        const items = list.filter((x) => localParts(new Date(x.start), agenda.timezone).date === d);
        const blocks = blocksOf(agenda, d, staffId);
        return (
          <div key={d} className={`rounded-xl border p-2 sm:min-h-[120px] ${d === today ? 'border-[#0A6CF0] bg-white' : 'border-slate-200 bg-slate-50/60'}`}>
            <button onClick={() => onDay(d)} className="text-[13px] font-semibold text-slate-800 hover:text-[#0A6CF0]">
              {DAY_NAMES[new Date(`${d}T12:00:00Z`).getUTCDay()].slice(0, 3)} {Number(d.slice(8))}
            </button>
            <div className="mt-1.5 space-y-1">
              {agenda.closedDays.includes(d) && <p className="text-[12px] text-slate-600">Cerrado</p>}
              {blocks.map((b) => (
                <button key={b.id} onClick={() => onBlock(b)} className="w-full rounded-lg px-1.5 py-1 text-left text-[11px] text-slate-700" style={{ background: STRIPES }}>
                  <span className="block bg-white/90 rounded px-1 truncate">
                    {allDay(b) ? 'Todo el día' : time12(b.start)} · {b.reason || 'Bloqueado'}
                  </span>
                </button>
              ))}
              {items.map((x) => (
                <button key={x.id} onClick={() => onOpen(x)} className={`w-full rounded-lg border px-1.5 py-1 text-left ${STATUS_STYLE[x.status]}`}>
                  <p className="text-[12px] font-semibold truncate">{time12(localParts(new Date(x.start), agenda.timezone).hhmm)}</p>
                  <p className="text-[12px] truncate">{x.customerName}</p>
                  <p className="text-[11px] truncate">{agenda.services.find((v) => v.id === x.serviceId)?.name}</p>
                </button>
              ))}
              {!items.length && !blocks.length && !agenda.closedDays.includes(d) && <p className="text-[12px] text-slate-500">Sin citas</p>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function MonthView({ agenda, month, from, list, onDay }: { agenda: AgendaSettings; month: string; from: string; list: Appointment[]; onDay: (d: string) => void }) {
  const today = localParts(new Date(), agenda.timezone).date;
  const byDay = new Map<string, Appointment[]>();
  for (const x of list) {
    if (x.status === 'cancelled') continue;
    const d = localParts(new Date(x.start), agenda.timezone).date;
    byDay.set(d, [...(byDay.get(d) || []), x]);
  }
  const days = Array.from({ length: 42 }, (_, i) => addDays(from, i));
  const weeks = days[35].startsWith(month) ? 42 : days[28].startsWith(month) ? 35 : 28;
  return (
    <div className="grid grid-cols-7 border-l border-t border-slate-200 rounded-lg overflow-hidden">
      {['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map((d) => (
        <div key={d} className="border-r border-b border-slate-200 bg-slate-50 px-1.5 py-1.5 text-[12px] text-slate-600 text-center sm:text-left">
          {d}
        </div>
      ))}
      {days.slice(0, weeks).map((d) => {
        const items = byDay.get(d) || [];
        const pending = items.filter((x) => x.status === 'pending').length;
        const closed = agenda.closedDays.includes(d);
        const inMonth = d.startsWith(month);
        return (
          <button
            key={d}
            onClick={() => onDay(d)}
            aria-label={`${Number(d.slice(8))}: ${closed ? 'cerrado, ' : ''}${items.length} ${items.length === 1 ? 'cita' : 'citas'}`}
            className={`border-r border-b border-slate-200 min-h-[68px] sm:min-h-[104px] p-1.5 flex flex-col items-center sm:items-stretch text-left hover:bg-slate-50 ${closed ? 'bg-slate-100' : 'bg-white'} ${inMonth ? '' : 'opacity-45'}`}
          >
            <span className={`w-7 h-7 rounded-full flex items-center justify-center text-[13px] font-medium ${d === today ? 'bg-[#0A6CF0] text-white' : 'text-slate-800'}`}>{Number(d.slice(8))}</span>
            {closed && <span className="hidden sm:block text-[12px] text-slate-600">Cerrado</span>}
            {items.length > 0 && (
              <>
                <span className={`sm:hidden mt-0.5 min-w-6 px-1.5 rounded-full text-[12px] font-semibold text-center ${pending ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-900'}`}>{items.length}</span>
                <span className="hidden sm:block mt-1 space-y-0.5">
                  {items.slice(0, items.length > 3 ? 2 : 3).map((x) => (
                    <span key={x.id} className={`block rounded border px-1 text-[11px] leading-[18px] truncate ${STATUS_STYLE[x.status]}`}>
                      {time12(localParts(new Date(x.start), agenda.timezone).hhmm).replace(/ [ap]\. m\./, '')} {x.customerName}
                    </span>
                  ))}
                  {items.length > 3 && <span className="block text-[12px] text-slate-600 px-1">{items.length - 2} más</span>}
                </span>
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}
