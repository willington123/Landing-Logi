'use client';

// For whoever attends: what comes next in their day, and "Voy atrasado", which moves the appointments a delay would overlap.
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import { call, Modal, NotifyBox } from '@/components/agenda/agenda-ui';
import { input, primary } from '@/components/agenda/AgendaSetup';
import { dayAhead, localParts, time12, type AgendaSettings, type Appointment, type DelayPlan } from '@/lib/agenda';

const clock = (iso: string, tz: string) => time12(localParts(new Date(iso), tz).hhmm);

export function MyDay({ agenda, staffId, mine, date, list, onOpen }: { agenda: AgendaSettings; staffId: string; mine: boolean; date: string; list: Appointment[]; onOpen: (x: Appointment) => void }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(t);
  }, []);
  if (localParts(now, agenda.timezone).date !== date) return null;
  const d = dayAhead(agenda, staffId, list, now);
  const person = (label: string, x: Appointment | null, when: string, none: string) => (
    <div className="min-w-0 rounded-xl border border-slate-200 px-3 py-2.5">
      <p className="text-[12px] text-slate-500">{label}</p>
      {x ? (
        <button onClick={() => onOpen(x)} className="block w-full text-left">
          <span className="block text-[15px] font-semibold text-slate-900 truncate">{x.customerName}</span>
          <span className="block text-[13px] text-slate-600 truncate">
            {when} · {agenda.services.find((s) => s.id === x.serviceId)?.name || 'Servicio'}
          </span>
        </button>
      ) : (
        <p className="text-[14px] text-slate-700">{none}</p>
      )}
    </div>
  );
  return (
    <section aria-label={mine ? 'Mi día' : 'Su día'} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
      {person('Ahora', d.current, d.current ? `Hasta las ${clock(d.current.end, agenda.timezone)}` : '', 'Sin cliente en este momento')}
      {person(d.left > 1 ? `Sigue (quedan ${d.left})` : 'Sigue', d.next, d.next ? clock(d.next.start, agenda.timezone) : '', 'No hay más citas hoy')}
      <div className="min-w-0 rounded-xl border border-slate-200 px-3 py-2.5">
        <p className="text-[12px] text-slate-500">Tiempo libre</p>
        {d.free.length ? (
          <ul className="text-[14px] text-slate-900">
            {d.free.slice(0, 2).map((f) => (
              <li key={f.start}>
                {time12(f.start)} a {time12(f.end)}
              </li>
            ))}
            {d.free.length > 2 && <li className="text-[13px] text-slate-600">y {d.free.length - 2} más</li>}
          </ul>
        ) : (
          <p className="text-[14px] text-slate-700">Sin espacios hoy</p>
        )}
      </div>
    </section>
  );
}

const DELAYS = [10, 15, 20, 30, 45, 60];
const pick = (on: boolean) => `h-11 rounded-lg border text-[14px] font-medium ${on ? 'bg-slate-900 border-slate-900 text-white' : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50'}`;

export function LateModal({ agenda, staffId, onClose, onDone }: { agenda: AgendaSettings; staffId: string; onClose: () => void; onDone: () => void }) {
  const people = agenda.staff.filter((p) => p.active);
  const [who, setWho] = useState(staffId || (people.length === 1 ? people[0].id : ''));
  const [minutes, setMinutes] = useState(0);
  const [still, setStill] = useState(true);
  const [plan, setPlan] = useState<DelayPlan | null>(null);
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [again, setAgain] = useState(0);
  const [done, setDone] = useState<{ moved: number; failed: { name: string; phone: string; error: string }[] } | null>(null);
  useEffect(() => {
    if (!who || !minutes) return;
    let old = false;
    setPlan(null);
    call('/api/agenda/delay', 'POST', { staffId: who, minutes, still })
      .then((d) => !old && setPlan(d.plan))
      .catch((e) => !old && setErr(e.message));
    return () => {
      old = true;
    };
  }, [who, minutes, still, again]);
  const at = (iso: string) => clock(iso, agenda.timezone);
  const n = plan?.moves.length || 0;

  if (done)
    return (
      <Modal title="Agenda ajustada" onClose={onClose}>
        <p className="text-[14px] text-slate-700">
          {!done.moved ? 'Tu tiempo quedó ocupado y ninguna cita se movió.' : done.moved === 1 ? 'Se movió 1 cita.' : `Se movieron ${done.moved} citas.`}
          {done.moved > done.failed.length && notify && ` Avisamos por WhatsApp a ${done.moved - done.failed.length === 1 ? '1 cliente' : `${done.moved - done.failed.length} clientes`}.`}
        </p>
        {done.failed.length > 0 && (
          <div className="text-[13px] text-amber-900 bg-amber-50 rounded-lg px-3 py-2 space-y-1">
            <p>No pudimos avisarles. Hazlo tú:</p>
            {done.failed.map((f) => (
              <p key={f.phone + f.name}>
                {f.phone ? (
                  <Link href={`/crm?c=${f.phone}`} className="font-semibold underline">
                    {f.name}
                  </Link>
                ) : (
                  f.name
                )}
                : {f.error}
              </p>
            ))}
          </div>
        )}
        <button onClick={onClose} className={`${primary} w-full !h-11`}>
          Listo
        </button>
      </Modal>
    );

  return (
    <Modal title="Voy atrasado" onClose={onClose}>
      {people.length > 1 && (
        <label className="block">
          <span className="text-[12px] text-slate-600">Quién va atrasado</span>
          <select className={`${input} !h-11`} value={who} onChange={(e) => (setWho(e.target.value), setStill(true), setErr(''))}>
            <option value="">Elige</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div>
        <p className="text-[12px] text-slate-600 mb-1">Cuántos minutos</p>
        <div className="grid grid-cols-3 gap-2">
          {DELAYS.map((m) => (
            <button key={m} type="button" aria-pressed={minutes === m} onClick={() => (setMinutes(m), setErr(''))} className={pick(minutes === m)}>
              +{m} min
            </button>
          ))}
        </div>
      </div>
      {who && minutes > 0 && !plan && !err && <Loader2 className="w-5 h-5 animate-spin text-slate-400" />}
      {plan?.ended && (
        <div className="grid grid-cols-2 gap-2">
          {([[true, `Sigo con ${plan.ended}`], [false, 'Ya terminé']] as const).map(([v, label]) => (
            <button key={label} type="button" aria-pressed={still === v} onClick={() => setStill(v)} className={`${pick(still === v)} px-2 truncate`}>
              {label}
            </button>
          ))}
        </div>
      )}
      {plan && !plan.current && !n && <p className="text-[14px] text-slate-700">No hay más citas hoy, así que no hay nada que mover.</p>}
      {plan && (plan.current || n > 0) && (
        <div className="space-y-2">
          {plan.current && (
            <p className="text-[14px] text-slate-700">
              Terminas con {plan.current.name} a las <strong>{at(plan.current.until)}</strong>{!n && ' Alcanzas a tiempo: ninguna cita se mueve.'}
            </p>
          )}
          {n > 0 && (
            <ul className="rounded-xl border border-slate-200 divide-y divide-slate-100">
              {plan.moves.map((m) => (
                <li key={m.id} className="px-3 py-2 text-[14px]">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate text-slate-900">{m.name}</span>
                    <span className="shrink-0 text-slate-600">
                      {at(m.from)} → <strong className="text-slate-900">{at(m.to)}</strong>
                    </span>
                  </span>
                  {m.note && <span className="block text-[12px] text-amber-800">{m.note}</span>}
                </li>
              ))}
            </ul>
          )}
          {n > 0 && <NotifyBox many={n > 1} checked={notify} onChange={setNotify} />}
        </div>
      )}
      {err && <p className="text-[13px] text-red-600">{err}</p>}
      <button
        disabled={busy || !plan || (!plan.current && !n)}
        onClick={async () => {
          setBusy(true);
          setErr('');
          try {
            setDone(await call('/api/agenda/delay', 'POST', { staffId: who, minutes, still, apply: plan, notify }));
          } catch (e: any) {
            setErr(e.message);
            setAgain((v) => v + 1);
          }
          setBusy(false);
          onDone();
        }}
        className={`${primary} w-full !h-11`}
      >
        {busy && <Loader2 className="w-4 h-4 animate-spin" />} {n > 1 ? `Mover ${n} citas` : n ? 'Mover 1 cita' : 'Ocupar ese tiempo'}
      </button>
    </Modal>
  );
}
