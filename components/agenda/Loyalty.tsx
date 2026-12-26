'use client';

// People who come in without an appointment, and the card of frequent customers.
import React, { useEffect, useState } from 'react';
import { Gift, Loader2 } from 'lucide-react';
import { call } from '@/components/agenda/agenda-ui';
import { input, primary } from '@/components/agenda/AgendaSetup';
import { localParts, staffForService, time12, type AgendaSettings, type Appointment, type LoyaltyCard } from '@/lib/agenda';

export function WalkInForm({ agenda, staffId, onCreated }: { agenda: AgendaSettings; staffId: string; onCreated: () => void }) {
  const active = agenda.services.filter((s) => s.active);
  const [serviceId, setServiceId] = useState((active.find((s) => staffForService(agenda, s.id).some((p) => p.id === staffId)) || active[0])?.id || '');
  const [options, setOptions] = useState<{ staffId: string; start: string }[] | null>(null);
  const [who, setWho] = useState(staffId);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let old = false;
    setOptions(null);
    call(`/api/agenda/walkin?serviceId=${encodeURIComponent(serviceId)}`)
      .then((d) => {
        if (old) return;
        const list: { staffId: string; start: string }[] = [...d.options].sort((x, y) => x.start.localeCompare(y.start));
        setOptions(list);
        // Whoever was chosen, or the first one free.
        setWho((w) => (list.some((o) => o.staffId === w) ? w : list[0]?.staffId || ''));
      })
      .catch((e) => !old && setErr(e.message));
    return () => {
      old = true;
    };
  }, [serviceId, again]);
  const chosen = options?.find((o) => o.staffId === who);
  const soon = (iso: string) => new Date(iso).getTime() <= Date.now();
  const at = (iso: string) => time12(localParts(new Date(iso), agenda.timezone).hhmm);
  return (
    <>
      <label className="block">
        <span className="text-[12px] text-slate-600">Qué se va a hacer</span>
        <select className={`${input} !h-11`} value={serviceId} onChange={(e) => (setServiceId(e.target.value), setErr(''))}>
          {active.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} · {s.durationMin} min
            </option>
          ))}
        </select>
      </label>
      <div>
        <p className="text-[12px] text-slate-600 mb-1">Quién lo puede atender hoy</p>
        {!options && !err && <Loader2 className="w-5 h-5 animate-spin text-slate-400" />}
        {options && !options.length && <p className="text-[14px] text-slate-700">Hoy no queda un espacio donde quepa este servicio. Puedes agendarle otro día.</p>}
        {options && options.length > 0 && (
          <div className="space-y-2">
            {options.map((o) => (
              <button
                key={o.staffId}
                type="button"
                aria-pressed={who === o.staffId}
                onClick={() => setWho(o.staffId)}
                className={`w-full min-h-11 px-3 rounded-lg border text-[14px] flex items-center justify-between gap-3 ${who === o.staffId ? 'bg-slate-900 border-slate-900 text-white' : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50'}`}
              >
                <span className="min-w-0 truncate font-medium">{agenda.staff.find((p) => p.id === o.staffId)?.name}</span>
                <span className="shrink-0">{soon(o.start) ? 'Ahora mismo' : `Desde las ${at(o.start)}`}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <input className={`${input} !h-11`} placeholder="Nombre (opcional)" aria-label="Nombre" value={name} onChange={(e) => setName(e.target.value)} />
        <input className={`${input} !h-11`} placeholder="Celular (opcional)" aria-label="Celular" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
      </div>
      {agenda.loyalty.enabled && <p className="text-[12px] text-slate-600">Con el celular, esta visita le suma para su bono.</p>}
      {err && <p className="text-[13px] text-red-600">{err}</p>}
      <button
        disabled={busy || !chosen}
        onClick={async () => {
          setBusy(true);
          setErr('');
          try {
            await call('/api/agenda/walkin', 'POST', { serviceId, staffId: who, start: chosen!.start, customerName: name, phone });
            onCreated();
          } catch (e: any) {
            setErr(e.message);
            setAgain((n) => n + 1);
            setBusy(false);
          }
        }}
        className={`${primary} w-full !h-11`}
      >
        {busy && <Loader2 className="w-4 h-4 animate-spin" />} {chosen && !soon(chosen.start) ? `Anotar a las ${at(chosen.start)}` : 'Atender ahora'}
      </button>
    </>
  );
}

// In an appointment: how the customer's card is, and using a reward.
export function LoyaltyBox({ appt, onChanged }: { appt: Appointment; onChanged: (x: Appointment) => void }) {
  const [card, setCard] = useState<LoyaltyCard | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    call(`/api/agenda/appointments/${appt.id}`)
      .then((d) => setCard(d.card))
      .catch((e) => setErr(e.message));
  }, [appt.id, appt.reward]);
  const set = async (reward: boolean) => {
    setBusy(true);
    setErr('');
    try {
      onChanged((await call(`/api/agenda/appointments/${appt.id}`, 'PATCH', { reward })).appointment);
    } catch (e: any) {
      setErr(e.message);
    }
    setBusy(false);
  };
  const attended = appt.status !== 'cancelled' && appt.status !== 'no_show';
  if (!card && !err) return null;
  const counts = appt.status === 'completed' && !appt.reward ? 1 : 0; // the card comes without this appointment
  const total = card ? card.available * card.every + card.visits + counts : 0;
  return (
    <div className="rounded-xl bg-slate-50 px-3 py-2.5 text-[13px] text-slate-700 space-y-2">
      {appt.reward ? (
        <>
          <p className="font-semibold text-slate-900 flex items-center gap-1.5">
            <Gift className="w-4 h-4" /> Bono usado en esta cita: {appt.reward.text}
          </p>
          <button disabled={busy} onClick={() => set(false)} className="font-semibold text-slate-600 hover:text-red-600">
            Quitar el bono
          </button>
        </>
      ) : (
        card && (
          <>
            <p>
              {card.available > 0 && attended ? `Tiene ${card.available === 1 ? '1 bono' : `${card.available} bonos`} por usar. ` : 'Cliente frecuente. '}
              Lleva {total % card.every} de {card.every} visitas para el {card.available > 0 ? 'siguiente' : 'bono'}.
              {counts > 0 && total % card.every === 0 && <strong> Con esta ganó: {card.reward}.</strong>}
            </p>
            {card.available > 0 && attended && (
              <button disabled={busy} onClick={() => set(true)} className={`${primary} w-full !h-11`}>
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Gift className="w-4 h-4" />} Usar bono: {card.reward}
              </button>
            )}
          </>
        )
      )}
      {err && <p className="text-red-600">{err}</p>}
    </div>
  );
}

// In Reportes: who comes most and who has a reward waiting.
export function FrequentCustomers({ box }: { box: string }) {
  const [list, setList] = useState<{ phone: string; name: string; attended: number; card: LoyaltyCard }[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    call('/api/agenda/loyalty')
      .then((d) => setList(d.customers))
      .catch((e) => setErr(e.message));
  }, []);
  return (
    <div className={`${box} p-4 space-y-2`}>
      <p className="text-[13px] font-semibold text-slate-900">Clientes frecuentes</p>
      {err && <p className="text-[13px] text-red-600">{err}</p>}
      {!list && !err && <Loader2 className="w-4 h-4 animate-spin text-slate-400" />}
      {list && !list.length && <p className="text-[13px] text-slate-600">Aún no hay visitas marcadas como «Asistió» con celular.</p>}
      {list && list.length > 0 && (
        <ul className="divide-y divide-slate-100">
          {list.map((c) => (
            <li key={c.phone} className="py-2 flex items-center justify-between gap-3 text-[13px]">
              <a href={`/crm?c=${c.phone}`} className="min-w-0 truncate text-slate-900 hover:underline">
                {c.name || `+${c.phone}`}
              </a>
              <span className="shrink-0 text-right text-slate-600">
                {c.card.available > 0 && (
                  <strong className="text-emerald-700">
                    {c.card.available} {c.card.available === 1 ? 'bono' : 'bonos'} por usar ·{' '}
                  </strong>
                )}
                {c.card.visits} de {c.card.every}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
