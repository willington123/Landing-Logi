'use client';

// Agenda setup: services, professionals (weekly hours and days off) and reminder settings.
import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, CheckCircle2, Loader2, Plus, Trash2 } from 'lucide-react';
import PhotoInput from '@/components/agenda/PhotoInput';
import { addDays, colombiaHolidays, DAY_NAMES, localParts, newStaffSchedule, type AgendaService, type AgendaSettings, type AgendaStaff } from '@/lib/agenda';
import { TIMEZONES } from '@/lib/crm';

export const card = 'bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)]';
export const input = 'w-full h-9 text-[13px] bg-white border border-slate-200 rounded-lg px-3 outline-none focus:border-brand-navy/40 focus:ring-2 focus:ring-brand-navy/10';
export const primary = 'h-9 px-4 rounded-lg bg-slate-900 text-white text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50';
const ghost = 'h-8 px-2.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1';
const uid = (p: string) => `${p}-${Math.random().toString(36).slice(2, 9)}`;
const WEEK_ORDER = ['1', '2', '3', '4', '5', '6', '0'];

function SaveBar({ busy, msg, onSave, dirty }: { busy: boolean; msg: { ok: boolean; text: string } | null; onSave: () => void; dirty: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <button onClick={onSave} disabled={busy || !dirty} className={primary}>
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Guardar cambios
      </button>
      {msg && <span className={`text-xs ${msg.ok ? 'text-emerald-700' : 'text-red-600'}`}>{msg.text}</span>}
    </div>
  );
}

export function ServicesEditor({ agenda, onChange }: { agenda: AgendaSettings; onChange: (a: AgendaSettings) => void }) {
  const set = (i: number, patch: Partial<AgendaService>) => onChange({ ...agenda, services: agenda.services.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const move = (i: number, by: number) => {
    const services = [...agenda.services];
    services.splice(i + by, 0, ...services.splice(i, 1));
    onChange({ ...agenda, services });
  };
  const categories = Array.from(new Set(agenda.services.map((s) => s.category).filter(Boolean)));
  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-500">Lo que ofreces, con su duración y precio. El asistente solo ofrece estos servicios y estos precios. Con precio 0 sale «Precio a consultar». La foto, la categoría y el orden se ven en tu página de reservas.</p>
      <datalist id="categorias-servicios">
        {categories.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      {agenda.services.map((s, i) => (
        <div key={s.id} className="rounded-xl border border-slate-200 p-3 grid sm:grid-cols-[1fr_100px_120px_120px_auto] gap-2 items-start">
          <div className="flex gap-3">
            <PhotoInput label="Foto del servicio" value={s.photo || ''} onChange={(photo) => set(i, { photo })} />
            <div className="space-y-1.5 flex-1 min-w-0">
              <input className={input} placeholder="Nombre (ej. Corte + barba)" value={s.name} onChange={(e) => set(i, { name: e.target.value })} />
              <input className={input} placeholder="Descripción corta (opcional)" value={s.description || ''} onChange={(e) => set(i, { description: e.target.value })} />
              <input className={input} placeholder="Categoría (opcional, ej. Uñas)" list="categorias-servicios" value={s.category || ''} onChange={(e) => set(i, { category: e.target.value })} />
            </div>
          </div>
          <label className="block">
            <span className="text-[11px] text-slate-500">Duración (min)</span>
            <input className={input} type="number" min={5} step={5} value={s.durationMin} onChange={(e) => set(i, { durationMin: Number(e.target.value) })} />
          </label>
          <label className="block" title="Déjalo en 0 para mostrar «Precio a consultar».">
            <span className="text-[11px] text-slate-500">Precio</span>
            <input className={input} type="number" min={0} step={1000} value={s.price} onChange={(e) => set(i, { price: Number(e.target.value) })} />
          </label>
          <label className="block" title="Para el mensaje 'vuelve pronto': cuántos días después de la cita suele volver el cliente. 0 = no enviar.">
            <span className="text-[11px] text-slate-500">Vuelve cada (días)</span>
            <input className={input} type="number" min={0} max={365} value={s.returnAfterDays || 0} onChange={(e) => set(i, { returnAfterDays: Number(e.target.value) })} />
          </label>
          <div className="flex sm:flex-col items-center sm:items-start gap-3 sm:gap-1.5 sm:pt-4">
            <label className="flex items-center gap-1.5 text-xs text-slate-600">
              <input type="checkbox" className="accent-[#0A6CF0]" checked={s.active} onChange={(e) => set(i, { active: e.target.checked })} /> Activo
            </label>
            <button onClick={() => onChange({ ...agenda, services: agenda.services.filter((_, j) => j !== i) })} className="text-xs text-slate-400 hover:text-red-600 inline-flex items-center gap-1">
              <Trash2 className="w-3.5 h-3.5" /> Quitar
            </button>
            <span className="flex gap-1">
              {([[-1, 'Subir', ArrowUp], [1, 'Bajar', ArrowDown]] as const).map(([by, label, Icon]) => (
                <button key={label} type="button" disabled={by < 0 ? i === 0 : i === agenda.services.length - 1} onClick={() => move(i, by)} className="w-8 h-8 rounded-lg border border-slate-200 text-slate-600 flex items-center justify-center hover:bg-slate-50 disabled:opacity-30" aria-label={`${label} ${s.name || 'servicio'}`}>
                  <Icon className="w-3.5 h-3.5" />
                </button>
              ))}
            </span>
          </div>
        </div>
      ))}
      <button onClick={() => onChange({ ...agenda, services: [...agenda.services, { id: uid('srv'), name: '', durationMin: 30, price: 0, active: true }] })} className={ghost}>
        <Plus className="w-3.5 h-3.5" /> Agregar servicio
      </button>
    </div>
  );
}

interface Member {
  userId: string;
  name: string;
  email: string;
}

function StaffCard({ p, agenda, team, onChange, onRemove }: { p: AgendaStaff; agenda: AgendaSettings; team: Member[]; onChange: (p: AgendaStaff) => void; onRemove: () => void }) {
  const [off, setOff] = useState('');
  const setDay = (d: string, ranges: AgendaStaff['schedule'][string]) => {
    const schedule = { ...p.schedule };
    if (ranges.length) schedule[d] = ranges;
    else delete schedule[d];
    onChange({ ...p, schedule });
  };
  return (
    <div className="rounded-xl border border-slate-200 p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <PhotoInput label="Foto del profesional" shape="w-14 h-14 rounded-full" value={p.photo || ''} onChange={(photo) => onChange({ ...p, photo })} />
        <div className="space-y-1.5 w-[220px] max-w-[60vw]">
          <input className={input} placeholder="Nombre (ej. Juan)" value={p.name} onChange={(e) => onChange({ ...p, name: e.target.value })} />
          <input className={input} placeholder="Qué hace (ej. Barbero)" value={p.role || ''} onChange={(e) => onChange({ ...p, role: e.target.value })} />
        </div>
        <label className="flex items-center gap-1.5 text-xs text-slate-600">
          <input type="checkbox" className="accent-[#0A6CF0]" checked={p.active} onChange={(e) => onChange({ ...p, active: e.target.checked })} /> Atiende
        </label>
        <button onClick={onRemove} className="ml-auto text-xs text-slate-400 hover:text-red-600 inline-flex items-center gap-1">
          <Trash2 className="w-3.5 h-3.5" /> Quitar
        </button>
      </div>
      <label className="block max-w-sm">
        <span className="text-[11px] font-medium text-slate-500">Su usuario de Konnexa</span>
        <select className={input} value={p.userId || ''} onChange={(e) => onChange({ ...p, userId: e.target.value || undefined })}>
          <option value="">Sin conectar</option>
          {p.userId && !team.some((m) => m.userId === p.userId) && <option value={p.userId}>Ya no está en el equipo</option>}
          {team.map((m) => (
            <option key={m.userId} value={m.userId}>
              {m.name || m.email}
            </option>
          ))}
        </select>
        <span className="block text-[11px] text-slate-500 mt-1">Al entrar a la Agenda ve primero su propio día. Si no está en la lista, invítalo en Equipo.</span>
      </label>
      <div>
        <p className="text-[11px] font-medium text-slate-500 mb-1">Servicios que hace (sin marcar = todos)</p>
        <div className="flex flex-wrap gap-1.5">
          {agenda.services.map((s) => {
            const on = p.serviceIds.includes(s.id);
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onChange({ ...p, serviceIds: on ? p.serviceIds.filter((x) => x !== s.id) : [...p.serviceIds, s.id] })}
                className={`h-7 px-2.5 rounded-full text-xs border ${on ? 'bg-[#0A6CF0] border-[#0A6CF0] text-white' : 'bg-white border-slate-200 text-slate-600'}`}
              >
                {s.name || 'Sin nombre'}
              </button>
            );
          })}
          {!agenda.services.length && <span className="text-xs text-slate-400">Primero crea servicios.</span>}
        </div>
      </div>
      <div>
        <p className="text-[11px] font-medium text-slate-500 mb-1">Horario de cada semana</p>
        <div className="space-y-1">
          {WEEK_ORDER.map((d) => {
            const ranges = p.schedule[d] || [];
            return (
              <div key={d} className="flex flex-wrap items-center gap-2 text-xs">
                <label className="w-28 flex items-center gap-1.5 text-slate-700">
                  <input
                    type="checkbox"
                    className="accent-[#0A6CF0]"
                    checked={ranges.length > 0}
                    onChange={(e) => setDay(d, e.target.checked ? [{ start: '09:00', end: '18:00' }] : [])}
                  />
                  {DAY_NAMES[Number(d)]}
                </label>
                {ranges.map((r, k) => (
                  <span key={k} className="inline-flex items-center gap-1">
                    <input type="time" className="h-8 border border-slate-200 rounded-lg px-1.5" value={r.start} onChange={(e) => setDay(d, ranges.map((x, j) => (j === k ? { ...x, start: e.target.value } : x)))} />
                    <span className="text-slate-400">a</span>
                    <input type="time" className="h-8 border border-slate-200 rounded-lg px-1.5" value={r.end} onChange={(e) => setDay(d, ranges.map((x, j) => (j === k ? { ...x, end: e.target.value } : x)))} />
                    {ranges.length > 1 && (
                      <button onClick={() => setDay(d, ranges.filter((_, j) => j !== k))} className="text-slate-400 hover:text-red-600" aria-label="Quitar franja">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </span>
                ))}
                {ranges.length > 0 && ranges.length < 3 && (
                  <button onClick={() => setDay(d, [...ranges, { start: '14:00', end: '18:00' }])} className="text-[#0A6CF0] font-medium">
                    + franja
                  </button>
                )}
                {!ranges.length && <span className="text-slate-400">No atiende</span>}
              </div>
            );
          })}
        </div>
      </div>
      <div>
        <p className="text-[11px] font-medium text-slate-500 mb-1">Días libres (vacaciones, festivos)</p>
        <div className="flex flex-wrap items-center gap-1.5">
          {p.daysOff.map((d) => (
            <span key={d} className="h-7 px-2.5 rounded-full bg-slate-100 text-xs text-slate-700 inline-flex items-center gap-1">
              {d}
              <button onClick={() => onChange({ ...p, daysOff: p.daysOff.filter((x) => x !== d) })} className="text-slate-400 hover:text-red-600" aria-label="Quitar día">
                ×
              </button>
            </span>
          ))}
          <input type="date" className="h-8 border border-slate-200 rounded-lg px-1.5 text-xs" value={off} onChange={(e) => setOff(e.target.value)} />
          <button
            disabled={!off}
            onClick={() => {
              if (off && !p.daysOff.includes(off)) onChange({ ...p, daysOff: [...p.daysOff, off].sort() });
              setOff('');
            }}
            className={ghost}
          >
            Agregar
          </button>
        </div>
      </div>
    </div>
  );
}

export function StaffEditor({ agenda, onChange }: { agenda: AgendaSettings; onChange: (a: AgendaSettings) => void }) {
  const [team, setTeam] = useState<Member[]>([]);
  useEffect(() => {
    fetch('/api/team', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => setTeam(d.members || []))
      .catch(() => {});
  }, []);
  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-500">Quién atiende y en qué horario. Si solo eres tú, agrégate a ti. El asistente solo ofrece horas libres dentro de estos horarios.</p>
      {agenda.staff.map((p, i) => (
        <StaffCard
          key={p.id}
          p={p}
          agenda={agenda}
          team={team}
          // One person, one professional: connecting them here disconnects them from another.
          onChange={(np) => onChange({ ...agenda, staff: agenda.staff.map((x, j) => (j === i ? np : np.userId && x.userId === np.userId ? { ...x, userId: undefined } : x)) })}
          onRemove={() => onChange({ ...agenda, staff: agenda.staff.filter((_, j) => j !== i) })}
        />
      ))}
      <button
        onClick={() => onChange({ ...agenda, staff: [...agenda.staff, { id: uid('stf'), name: '', serviceIds: [], schedule: newStaffSchedule(), daysOff: [], active: true }] })}
        className={ghost}
      >
        <Plus className="w-3.5 h-3.5" /> Agregar profesional
      </button>
    </div>
  );
}

const dayLabel = (d: string) => new Intl.DateTimeFormat('es-CO', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(`${d}T12:00:00Z`));

// Days the whole business is closed. In Colombia, the public holidays of the next twelve months with one tap.
function ClosedDays({ agenda, onChange }: { agenda: AgendaSettings; onChange: (a: AgendaSettings) => void }) {
  const [day, setDay] = useState('');
  const today = localParts(new Date(), agenda.timezone).date;
  const year = Number(today.slice(0, 4));
  const all = [year - 1, year, year + 1].flatMap(colombiaHolidays);
  const missing = all.filter((h) => h.date >= today && h.date <= addDays(today, 365) && !agenda.closedDays.includes(h.date));
  const set = (days: string[]) => onChange({ ...agenda, closedDays: Array.from(new Set(days)).sort() });
  const shown = agenda.closedDays.filter((d) => d >= today);
  return (
    <div className="md:col-span-2 rounded-xl border border-slate-200 p-3 space-y-2">
      <p className="text-[13px] font-semibold text-slate-900">Días que no abres</p>
      <p className="text-[11px] text-slate-600">Cierran la agenda de todo el equipo. Las vacaciones de una sola persona van en Profesionales.</p>
      <div className="flex flex-wrap items-center gap-1.5">
        {shown.map((d) => (
          <span key={d} className="min-h-7 px-2.5 py-1 rounded-full bg-slate-100 text-xs text-slate-700 inline-flex items-center gap-1.5">
            {dayLabel(d)}
            {agenda.timezone === 'America/Bogota' && all.some((h) => h.date === d) && <span className="text-slate-500">{all.find((h) => h.date === d)!.name}</span>}
            <button type="button" onClick={() => set(agenda.closedDays.filter((x) => x !== d))} className="text-slate-500 hover:text-red-600 px-1" aria-label={`Quitar ${dayLabel(d)}`}>
              ×
            </button>
          </span>
        ))}
        {!shown.length && <span className="text-xs text-slate-500">Todavía no has marcado ninguno.</span>}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <input type="date" min={today} className="h-8 border border-slate-200 rounded-lg px-1.5 text-xs" value={day} onChange={(e) => setDay(e.target.value)} aria-label="Día que no abres" />
        <button type="button" disabled={!day} onClick={() => (set([...agenda.closedDays, day]), setDay(''))} className={`${ghost} disabled:opacity-40`}>
          Agregar
        </button>
        {agenda.timezone === 'America/Bogota' && missing.length > 0 && (
          <button type="button" onClick={() => set([...agenda.closedDays, ...missing.map((h) => h.date)])} className={ghost}>
            <Plus className="w-3.5 h-3.5" /> Festivos de Colombia (próximos 12 meses)
          </button>
        )}
      </div>
    </div>
  );
}

function LoyaltySettings({ agenda, onChange }: { agenda: AgendaSettings; onChange: (l: AgendaSettings['loyalty']) => void }) {
  const l = agenda.loyalty;
  const set = (patch: Partial<AgendaSettings['loyalty']>) => onChange({ ...l, ...patch });
  return (
    <div className="md:col-span-2 rounded-xl border border-slate-200 p-3 space-y-3">
      <label className="flex items-center gap-2 text-[13px] font-semibold text-slate-900">
        <input
          type="checkbox"
          className="accent-[#0A6CF0]"
          checked={l.enabled}
          onChange={(e) => set({ enabled: e.target.checked, ...(e.target.checked && !l.reward ? { from: localParts(new Date(), agenda.timezone).date } : {}) })}
        />{' '}
        Bonos para clientes frecuentes
      </label>
      <p className="text-[12px] text-slate-600">Cada cita marcada como «Asistió» suma una visita, por el celular del cliente. Al completar las visitas gana un bono, y el equipo lo aplica desde la cita.</p>
      {l.enabled && (
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="block">
            <span className="text-xs font-medium text-slate-600">Qué gana</span>
            <input className={input} maxLength={60} placeholder="Corte gratis" value={l.reward} onChange={(e) => set({ reward: e.target.value })} />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-slate-600">Cada cuántas visitas</span>
            <input className={input} type="number" min={2} max={50} value={l.every || ''} onChange={(e) => set({ every: Number(e.target.value) })} />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-slate-600">Cuánto le descuentas (%)</span>
            <input className={input} type="number" min={1} max={100} value={l.discount || ''} onChange={(e) => set({ discount: Number(e.target.value) })} />
            <span className="text-[11px] text-slate-500">100 = gratis. Es lo que se resta de tus ingresos en Reportes.</span>
          </label>
          <label className="block">
            <span className="text-xs font-medium text-slate-600">Contar visitas desde</span>
            <input className={input} type="date" value={l.from} onChange={(e) => set({ from: e.target.value })} />
            <span className="text-[11px] text-slate-500">Vacío cuenta todas las citas anteriores.</span>
          </label>
          <label className="sm:col-span-2 flex items-center gap-2 text-[13px] text-slate-700">
            <input type="checkbox" className="accent-[#0A6CF0]" checked={l.tell} onChange={(e) => set({ tell: e.target.checked })} /> Avisarle por WhatsApp cuando lo gane (solo si escribió en las últimas 24 horas, gratis)
          </label>
        </div>
      )}
    </div>
  );
}

export function SettingsEditor({ agenda, onChange }: { agenda: AgendaSettings; onChange: (a: AgendaSettings) => void }) {
  const set = (patch: Partial<AgendaSettings>) => onChange({ ...agenda, ...patch });
  return (
    <div className="grid md:grid-cols-2 gap-4">
      <label className="block md:col-span-2">
        <span className="text-xs font-medium text-slate-600">Dirección del negocio</span>
        <input className={input} placeholder="Calle 10 # 20-30, local 4, Medellín" value={agenda.address} onChange={(e) => set({ address: e.target.value })} />
      </label>
      <label className="block md:col-span-2">
        <span className="text-xs font-medium text-slate-600">Políticas (cancelación, llegada, pagos…)</span>
        <textarea className={`${input} h-20 py-2`} value={agenda.policies} onChange={(e) => set({ policies: e.target.value })} />
      </label>
      <label className="block">
        <span className="text-xs font-medium text-slate-600">Las citas pueden empezar cada</span>
        <select className={input} value={agenda.slotStepMin} onChange={(e) => set({ slotStepMin: Number(e.target.value) })}>
          {[10, 15, 20, 30, 60].map((m) => (
            <option key={m} value={m}>
              {m} minutos
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="text-xs font-medium text-slate-600">Descanso entre una cita y otra</span>
        <select className={input} value={agenda.bufferMin} onChange={(e) => set({ bufferMin: Number(e.target.value) })}>
          {[0, 5, 10, 15, 20, 30, 45, 60].map((m) => (
            <option key={m} value={m}>
              {m === 0 ? 'Sin descanso' : m === 60 ? '1 hora' : `${m} minutos`}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="text-xs font-medium text-slate-600">Anticipación mínima para agendar</span>
        <select className={input} value={agenda.minNoticeMin} onChange={(e) => set({ minNoticeMin: Number(e.target.value) })}>
          {[0, 30, 60, 120, 240, 720, 1440].map((m) => (
            <option key={m} value={m}>
              {m === 0 ? 'Sin mínimo' : m < 60 ? `${m} minutos` : m < 1440 ? `${m / 60} ${m === 60 ? 'hora' : 'horas'}` : '1 día'}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="text-xs font-medium text-slate-600">Se puede agendar hasta</span>
        <select className={input} value={agenda.maxDaysAhead} onChange={(e) => set({ maxDaysAhead: Number(e.target.value) })}>
          {[7, 14, 30, 60, 90].map((d) => (
            <option key={d} value={d}>
              {d} días adelante
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="text-xs font-medium text-slate-600">Zona horaria</span>
        <select className={input} value={agenda.timezone} onChange={(e) => set({ timezone: e.target.value })}>
          {TIMEZONES.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="text-xs font-medium text-slate-600">El cliente cambia o cancela su cita</span>
        <select className={input} value={agenda.selfManage ? agenda.cancelNoticeMin : -1} onChange={(e) => set(Number(e.target.value) < 0 ? { selfManage: false } : { selfManage: true, cancelNoticeMin: Number(e.target.value) })}>
          {[0, 60, 120, 180, 360, 720, 1440, 2880].map((m) => (
            <option key={m} value={m}>
              {m === 0 ? 'Hasta que empiece' : m < 1440 ? `Hasta ${m / 60} ${m === 60 ? 'hora' : 'horas'} antes` : `Hasta ${m / 1440} ${m === 1440 ? 'día' : 'días'} antes`}
            </option>
          ))}
          <option value={-1}>No, solo escribiéndome</option>
        </select>
        <span className="text-[11px] text-slate-500">Lo hace con el enlace privado de su cita. Necesita tu página de reservas publicada.</span>
      </label>
      <ClosedDays agenda={agenda} onChange={onChange} />
      <a href="/reservas" className="md:col-span-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 block hover:border-emerald-300">
        <p className="text-[13px] font-semibold text-slate-900">Página de reservas →</p>
        <p className="text-[11px] text-slate-600">Se edita, publica y comparte en el menú <strong>Página de reservas</strong>.</p>
      </a>
      <LoyaltySettings agenda={agenda} onChange={(loyalty) => set({ loyalty })} />
      <div className="md:col-span-2 rounded-xl border border-violet-200 bg-violet-50/40 p-3 space-y-2">
        <label className="flex items-center gap-2 text-[13px] font-semibold text-slate-900">
          <input type="checkbox" className="accent-[#0A6CF0]" checked={agenda.comeBackEnabled} onChange={(e) => set({ comeBackEnabled: e.target.checked })} /> Mensaje "vuelve pronto"
        </label>
        <p className="text-[11px] text-slate-600">
          Si un cliente asistió y ya pasaron los días que pusiste en el servicio ("Vuelve cada"), y no tiene otra cita, le escribimos para que agende. Usa una plantilla de marketing (Plantillas → Vuelve pronto); envíala solo a clientes que te autorizaron a escribirles.
        </p>
        <label className="block">
          <span className="text-[11px] text-slate-500">Plantilla</span>
          <input className={input} value={agenda.comeBackTemplate} onChange={(e) => set({ comeBackTemplate: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_') })} />
        </label>
      </div>
      <div className="md:col-span-2 rounded-xl border border-sky-200 bg-sky-50/50 p-3 space-y-2">
        <p className="text-[13px] font-semibold text-slate-900">Recordatorios por WhatsApp</p>
        <label className="flex items-center gap-2 text-xs text-slate-700">
          <input type="checkbox" className="accent-[#0A6CF0]" checked={agenda.reminder24h} onChange={(e) => set({ reminder24h: e.target.checked })} /> 24 horas antes, con botones Confirmar cita / Cancelar cita
        </label>
        <label className="flex items-center gap-2 text-xs text-slate-700">
          <input type="checkbox" className="accent-[#0A6CF0]" checked={agenda.reminder2h} onChange={(e) => set({ reminder2h: e.target.checked })} /> 2 horas antes
        </label>
        <label className="block">
          <span className="text-[11px] text-slate-500">Plantilla de recordatorio (para clientes que no han escrito en las últimas 24 h)</span>
          <input className={input} value={agenda.reminderTemplate} onChange={(e) => set({ reminderTemplate: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_') })} />
        </label>
        <p className="text-[11px] text-slate-500">
          Créala con un clic en <strong>Plantillas → Nueva plantilla → Recordatorio de citas</strong>. Si el cliente escribió en las últimas 24 horas, el recordatorio sale gratis sin plantilla. Necesita la revisión automática cada 5 minutos.
        </p>
      </div>
    </div>
  );
}

export { SaveBar };
