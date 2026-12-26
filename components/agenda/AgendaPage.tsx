'use client';

// Agenda for "Negocio con citas": day view by professional, week and month views, blocked time, new appointment, and each appointment's actions.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Skeleton } from '@/components/layout/Loading';
import Link from 'next/link';
import { CalendarDays, Ban, ChevronLeft, ChevronRight, Loader2, MessageSquare, Star, Plus, Timer } from 'lucide-react';
import { Stars } from '@/components/agenda/booking-ui';
import { addDays, canReview, localParts, STATUS_LABEL, time12, toMin, type AgendaBlock, type AgendaSettings, type Appointment, type AppointmentStatus } from '@/lib/agenda';
import { card, input, primary, SaveBar, ServicesEditor, SettingsEditor, StaffEditor } from '@/components/agenda/AgendaSetup';
import { DayView, MonthView, STATUS_STYLE, WeekView } from '@/components/agenda/CalendarViews';
import { call, Modal, NotifyBox } from '@/components/agenda/agenda-ui';
import { LoyaltyBox, WalkInForm } from '@/components/agenda/Loyalty';
import { LateModal, MyDay } from '@/components/agenda/MyDay';
import AgendaReports from '@/components/agenda/AgendaReports';

type Tab = 'calendar' | 'reports' | 'services' | 'staff' | 'settings';
type View = 'day' | 'week' | 'month';

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
// "Lunes, 2 de noviembre"
const dateLabel = (date: string) => cap(new Intl.DateTimeFormat('es-CO', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${date}T12:00:00Z`)));
const monthLabel = (date: string) => cap(new Intl.DateTimeFormat('es-CO', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(`${date}T12:00:00Z`)));
const weekStart = (date: string) => {
  const wd = new Date(`${date}T12:00:00Z`).getUTCDay();
  return addDays(date, -((wd + 6) % 7)); // lunes
};

export default function AgendaPage() {
  const [agenda, setAgenda] = useState<AgendaSettings | null>(null);
  const [draft, setDraft] = useState<AgendaSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('calendar');
  // Links like /agenda?tab=settings open that tab.
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('tab');
    if (t && ['calendar', 'reports', 'services', 'staff', 'settings'].includes(t)) setTab(t as Tab);
  }, []);
  const [view, setView] = useState<View>('day');
  const [date, setDate] = useState('');
  const [staffFilter, setStaffFilter] = useState('');
  const [me, setMe] = useState(''); // the professional using this account
  const [late, setLate] = useState<string | null>(null); // "Voy atrasado", with the professional already chosen or ''
  // Phone: the day view shows one professional at a time.
  const [phone, setPhone] = useState(false);
  const [phoneStaff, setPhoneStaff] = useState('');
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)');
    const on = () => setPhone(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  const [list, setList] = useState<Appointment[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<Appointment | null>(null);
  const [creating, setCreating] = useState<{ time?: string; staffId?: string; block?: boolean } | null>(null);
  const [moving, setMoving] = useState<{ appt: Appointment; time: string; staffId: string } | null>(null); // dragged to a new time
  const [openBlock, setOpenBlock] = useState<AgendaBlock | null>(null);
  const setBlocks = (blocks: AgendaBlock[]) => {
    setAgenda((a) => a && { ...a, blocks });
    setDraft((a) => a && { ...a, blocks });
  };
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    call('/api/agenda/settings')
      .then((d) => {
        setAgenda(d.agenda);
        setDraft(d.agenda);
        const query = new URLSearchParams(window.location.search);
        const wanted = query.get('d') || ''; // from a notice on the phone, with whose appointment it is
        const whose = query.get('p') || d.me;
        if (d.agenda.staff.some((p: { id: string; active: boolean }) => p.id === whose && p.active)) setStaffFilter(whose);
        setMe(d.me);
        setDate(/^\d{4}-\d{2}-\d{2}$/.test(wanted) ? wanted : localParts(new Date(), d.agenda.timezone).date);
        if (d.agenda.businessType === 'appointments' && (!d.agenda.services.length || !d.agenda.staff.length)) setTab(d.agenda.services.length ? 'staff' : 'services');
      })
      .catch((e) => setError(e.message));
  }, []);

  const range = useMemo(() => {
    if (view === 'day' || !date) return { from: date, to: date };
    if (view === 'week') return { from: weekStart(date), to: addDays(weekStart(date), 6) };
    const from = weekStart(`${date.slice(0, 7)}-01`); // six full weeks, Monday first
    return { from, to: addDays(from, 41) };
  }, [view, date]);
  const step = (n: number) => {
    if (view !== 'month') return setDate(addDays(date, view === 'day' ? n : n * 7));
    const d = new Date(`${date.slice(0, 7)}-15T12:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + n);
    setDate(`${d.toISOString().slice(0, 7)}-01`);
  };
  const load = useCallback(async () => {
    if (!date) return;
    setLoading(true);
    try {
      const d = await call(`/api/agenda/appointments?from=${range.from}&to=${range.to}`);
      setList(d.appointments);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [date, range]);
  useEffect(() => {
    if (agenda?.businessType === 'appointments') load();
  }, [agenda?.businessType, load]);
  // Back to the phone after a while: what was booked meanwhile.
  useEffect(() => {
    const back = () => document.visibilityState === 'visible' && agenda?.businessType === 'appointments' && load();
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [agenda?.businessType, load]);

  const save = async (patch?: Partial<AgendaSettings>) => {
    setSaving(true);
    setSaveMsg(null);
    try {
      const d = await call('/api/agenda/settings', 'PUT', patch || draft);
      setAgenda(d.agenda);
      setDraft(d.agenda);
      setSaveMsg({ ok: true, text: 'Guardado.' });
      return d.agenda as AgendaSettings;
    } catch (e: any) {
      setSaveMsg({ ok: false, text: e.message });
      return null;
    } finally {
      setSaving(false);
    }
  };

  if (error && !agenda) return <p className="text-sm text-red-600">{error}</p>;
  if (!agenda || !draft) return <Skeleton shape="table" />;

  if (agenda.businessType !== 'appointments') {
    return (
      <div className={`${card} p-6 max-w-2xl space-y-3`}>
        <CalendarDays className="w-8 h-8 text-[#0A6CF0]" />
        <h2 className="text-lg font-semibold text-slate-900">Agenda para negocios con citas</h2>
        <p className="text-sm text-slate-600">
          Para barberías, consultorios, spas, centros de estética y todo negocio que trabaja con citas. El asistente de WhatsApp agenda, reprograma y cancela citas solo,
          y Konnexa le recuerda la cita al cliente con botones para confirmar o cancelar.
        </p>
        <p className="text-xs text-slate-500">Al activarla, en el menú cambia Pedidos por Agenda y el asistente deja de tomar pedidos y empieza a agendar. Puedes volver a "tienda" cuando quieras.</p>
        <button
          disabled={saving}
          onClick={async () => {
            if (await save({ businessType: 'appointments' })) window.location.reload();
          }}
          className={primary}
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CalendarDays className="w-4 h-4" />} Activar la agenda
        </button>
        {saveMsg && !saveMsg.ok && <p className="text-xs text-red-600">{saveMsg.text}</p>}
      </div>
    );
  }

  const dirty = JSON.stringify(draft) !== JSON.stringify(agenda);
  const staff = agenda.staff.filter((p) => p.active && (!staffFilter || p.id === staffFilter));
  // Whose day it is: the one chosen, or the only one in view.
  const focus = staffFilter || (staff.length === 1 ? staff[0].id : phone && view === 'day' ? (staff.some((p) => p.id === phoneStaff) ? phoneStaff : staff[0]?.id || '') : '');
  const ready = agenda.services.some((s) => s.active) && agenda.staff.some((p) => p.active);
  const TABS: [Tab, string][] = [
    ['calendar', 'Calendario'],
    ['reports', 'Reportes'],
    ['services', `Servicios (${agenda.services.length})`],
    ['staff', `Profesionales (${agenda.staff.length})`],
    ['settings', 'Ajustes'],
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5">
        {TABS.map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)} className={`h-9 px-4 rounded-full text-[13px] font-medium ${tab === k ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'reports' && <AgendaReports agenda={agenda} />}

      {tab !== 'calendar' && tab !== 'reports' && (
        <div className={`${card} p-5 space-y-4`}>
          {tab === 'services' && <ServicesEditor agenda={draft} onChange={setDraft} />}
          {tab === 'staff' && <StaffEditor agenda={draft} onChange={setDraft} />}
          {tab === 'settings' && (
            <>
              <SettingsEditor agenda={draft} onChange={setDraft} />
              <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                ¿Vendes productos contra entrega en vez de citas?
                <button
                  className="font-semibold text-slate-700 hover:underline"
                  onClick={async () => {
                    if (window.confirm('¿Volver a tienda? El menú muestra Pedidos y el asistente vuelve a tomar pedidos. Tus citas no se borran.') && (await save({ businessType: 'store' })))
                      window.location.reload();
                  }}
                >
                  Cambiar a tienda
                </button>
              </div>
            </>
          )}
          <SaveBar busy={saving} msg={saveMsg} dirty={dirty} onSave={() => save()} />
        </div>
      )}

      {tab === 'calendar' && !ready && (
        <div className={`${card} p-5 space-y-2 text-sm text-slate-700`}>
          <p className="font-semibold text-slate-900">Para empezar a recibir citas:</p>
          <ol className="list-decimal pl-5 space-y-1 text-[13px]">
            <li className={agenda.services.some((s) => s.active) ? 'line-through text-slate-400' : ''}>
              Crea tus servicios en la pestaña <button className="font-semibold text-[#0A6CF0]" onClick={() => setTab('services')}>Servicios</button>.
            </li>
            <li className={agenda.staff.some((p) => p.active) ? 'line-through text-slate-400' : ''}>
              Agrega quién atiende y su horario en <button className="font-semibold text-[#0A6CF0]" onClick={() => setTab('staff')}>Profesionales</button>.
            </li>
            <li>
              Crea la plantilla <strong>Recordatorio de citas</strong> en <Link href="/plantillas" className="font-semibold text-[#0A6CF0]">Plantillas</Link>.
            </li>
            <li>
              Enciende el asistente en <Link href="/automations" className="font-semibold text-[#0A6CF0]">Automatizaciones</Link>: él agenda por WhatsApp.
            </li>
          </ol>
        </div>
      )}

      {tab === 'calendar' && ready && (
        <div className={`${card} p-4 space-y-3`}>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => step(-1)} className="h-9 w-9 rounded-lg border border-slate-200 flex items-center justify-center hover:bg-slate-50" aria-label="Anterior">
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button onClick={() => setDate(localParts(new Date(), agenda.timezone).date)} className="h-9 px-3 rounded-lg border border-slate-200 text-[13px] font-medium hover:bg-slate-50">
              Hoy
            </button>
            <button onClick={() => step(1)} className="h-9 w-9 rounded-lg border border-slate-200 flex items-center justify-center hover:bg-slate-50" aria-label="Siguiente">
              <ChevronRight className="w-4 h-4" />
            </button>
            <input type="date" className="h-9 border border-slate-200 rounded-lg px-2 text-[13px]" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
            <span className="text-[15px] font-semibold text-slate-900">
              {view === 'day' ? dateLabel(date) : view === 'week' ? `Semana del ${dateLabel(range.from).toLowerCase()}` : monthLabel(date)}
            </span>
            {loading && <Loader2 className="w-4 h-4 animate-spin text-slate-400" />}
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <select aria-label="Profesional" className="h-9 bg-white border border-slate-200 rounded-lg px-2 text-[13px]" value={staffFilter} onChange={(e) => setStaffFilter(e.target.value)}>
                <option value="">Todos los profesionales</option>
                {agenda.staff.filter((p) => p.active).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.id === me ? `${p.name} (tú)` : p.name}
                  </option>
                ))}
              </select>
              <div className="flex rounded-lg border border-slate-200 overflow-hidden">
                {(['day', 'week', 'month'] as View[]).map((v) => (
                  <button key={v} onClick={() => setView(v)} className={`h-9 px-3 text-[13px] font-medium ${view === v ? 'bg-slate-900 text-white' : 'bg-white text-slate-600'}`}>
                    {v === 'day' ? 'Día' : v === 'week' ? 'Semana' : 'Mes'}
                  </button>
                ))}
              </div>
              <button onClick={() => setLate(focus)} className="h-9 px-3 rounded-lg border border-slate-200 text-[13px] font-medium text-slate-700 inline-flex items-center gap-1.5 hover:bg-slate-50">
                <Timer className="w-4 h-4" /> Voy atrasado
              </button>
              <button onClick={() => setCreating({ block: true })} className="h-9 px-3 rounded-lg border border-slate-200 text-[13px] font-medium text-slate-700 inline-flex items-center gap-1.5 hover:bg-slate-50">
                <Ban className="w-4 h-4" /> Bloquear
              </button>
              <button onClick={() => setCreating({})} className={primary}>
                <Plus className="w-4 h-4" /> Nueva cita
              </button>
            </div>
          </div>
          {view === 'day' && focus && !agenda.closedDays.includes(date) && <MyDay agenda={agenda} staffId={focus} mine={focus === me} date={date} list={list} onOpen={setOpen} />}
          <Summary list={list.filter((x) => (!staffFilter || x.staffId === staffFilter) && (view !== 'month' || localParts(new Date(x.start), agenda.timezone).date.slice(0, 7) === date.slice(0, 7)))} />
          {view === 'day' ? (
            <>
              {phone && staff.length > 1 && (
                <div className="flex gap-1.5 overflow-x-auto -mx-1 px-1">
                  {staff.map((p) => {
                    const on = (phoneStaff || staff[0].id) === p.id;
                    const n = list.filter((x) => x.staffId === p.id && x.status !== 'cancelled' && localParts(new Date(x.start), agenda.timezone).date === date).length;
                    return (
                      <button key={p.id} onClick={() => setPhoneStaff(p.id)} className={`shrink-0 h-9 px-3.5 rounded-full text-[13px] font-medium ${on ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700'}`}>
                        {p.name} <span className={on ? 'text-white/70' : 'text-slate-400'}>{n}</span>
                      </button>
                    );
                  })}
                </div>
              )}
              <DayView
                agenda={agenda}
                date={date}
                staff={phone && staff.length > 1 ? staff.filter((p) => p.id === (phoneStaff && staff.some((x) => x.id === phoneStaff) ? phoneStaff : staff[0].id)) : staff}
                list={list}
                onOpen={setOpen}
                onNew={(time, staffId) => setCreating({ time, staffId })}
                onMove={(appt, time, staffId) => setMoving({ appt, time, staffId })}
                onBlock={setOpenBlock}
                loading={loading}
              />
            </>
          ) : view === 'month' ? (
            <MonthView agenda={agenda} month={date.slice(0, 7)} from={range.from} list={list.filter((x) => !staffFilter || x.staffId === staffFilter)} onDay={(d) => (setDate(d), setView('day'))} />
          ) : (
            <WeekView agenda={agenda} from={range.from} list={list.filter((x) => !staffFilter || x.staffId === staffFilter)} staffId={staffFilter} onOpen={setOpen} onBlock={setOpenBlock} onDay={(d) => (setDate(d), setView('day'))} />
          )}
        </div>
      )}

      {open && (
        <AppointmentModal
          agenda={agenda}
          appt={open}
          onClose={() => setOpen(null)}
          onChanged={(x) => {
            setOpen(x);
            load();
          }}
        />
      )}
      {creating && (
        <NewAppointmentModal
          agenda={agenda}
          date={date}
          preset={creating}
          focus={focus}
          onClose={() => setCreating(null)}
          list={list}
          onBlocks={(blocks) => {
            setBlocks(blocks);
            setCreating(null);
          }}
          onCreated={() => {
            setCreating(null);
            load();
          }}
        />
      )}
      {late !== null && <LateModal agenda={agenda} staffId={late} onClose={() => setLate(null)} onDone={load} />}
      {moving && (
        <MoveModal
          agenda={agenda}
          {...moving}
          date={date}
          onClose={() => setMoving(null)}
          onMoved={() => {
            setMoving(null);
            load();
          }}
        />
      )}
      {openBlock && (
        <BlockModal
          agenda={agenda}
          block={openBlock}
          onClose={() => setOpenBlock(null)}
          onBlocks={(blocks) => {
            setBlocks(blocks);
            setOpenBlock(null);
          }}
        />
      )}
    </div>
  );
}

function Summary({ list }: { list: Appointment[] }) {
  const n = (s: AppointmentStatus) => list.filter((x) => x.status === s).length;
  const items: [string, number, string][] = [
    ['Citas', list.filter((x) => x.status !== 'cancelled').length, 'text-slate-900'],
    ['Por confirmar', n('pending'), 'text-amber-700'],
    ['Confirmadas', n('confirmed'), 'text-emerald-700'],
    ['Asistieron', n('completed'), 'text-sky-700'],
    ['No llegaron', n('no_show'), 'text-red-700'],
    ['Canceladas', n('cancelled'), 'text-slate-500'],
  ];
  return (
    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
      {items.map(([label, v, color]) => (
        <div key={label} className="rounded-xl bg-slate-50 px-3 py-2">
          <p className="text-[11px] text-slate-500">{label}</p>
          <p className={`text-lg font-semibold ${color}`}>{v}</p>
        </div>
      ))}
    </div>
  );
}

function SlotPicker({ agenda, serviceId, staffId, date, except, value, onPick }: { agenda: AgendaSettings; serviceId: string; staffId: string; date: string; except?: string; value: string; onPick: (time: string, staffId: string) => void }) {
  const [slots, setSlots] = useState<{ time: string; staffId: string }[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!serviceId || !date) return;
    setSlots(null);
    setErr(null);
    call(`/api/agenda/availability?serviceId=${encodeURIComponent(serviceId)}&date=${date}${staffId ? `&staffId=${staffId}` : ''}${except ? `&except=${except}` : ''}&panel=1`)
      .then((d) => {
        setSlots(d.slots);
        // The time tapped in the calendar may not fit this service.
        if (value && !d.slots.some((x: { time: string }) => x.time === value)) onPick('', staffId);
      })
      .catch((e) => setErr(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serviceId, staffId, date, except]);
  if (err) return <p className="text-xs text-red-600">{err}</p>;
  if (!slots) return <Loader2 className="w-4 h-4 animate-spin text-slate-400" />;
  if (!slots.length) return <p className="text-xs text-slate-500">No hay horarios libres ese día.</p>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {slots.map((s) => (
        <button
          key={s.time}
          type="button"
          onClick={() => onPick(s.time, s.staffId)}
          className={`h-8 px-2.5 rounded-lg text-xs border ${value === s.time ? 'bg-[#0A6CF0] border-[#0A6CF0] text-white' : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'}`}
          title={agenda.staff.find((p) => p.id === s.staffId)?.name}
        >
          {time12(s.time)}
        </button>
      ))}
    </div>
  );
}

function NewAppointmentModal(p: { agenda: AgendaSettings; focus: string; date: string; list: Appointment[]; preset: { time?: string; staffId?: string; block?: boolean }; onClose: () => void; onCreated: () => void; onBlocks: (b: AgendaBlock[]) => void }) {
  const [mode, setMode] = useState<'book' | 'now' | 'block'>(p.preset.block ? 'block' : 'book');
  return (
    <Modal title={mode === 'block' ? 'Bloquear horario' : mode === 'now' ? 'Llegó sin cita' : 'Nueva cita'} onClose={p.onClose}>
      <div className="flex rounded-lg border border-slate-200 overflow-hidden">
        {([['book', 'Agendar'], ['now', 'Llegó sin cita'], ['block', 'Bloqueo']] as const).map(([v, label]) => (
          <button key={label} type="button" aria-pressed={mode === v} onClick={() => setMode(v)} className={`flex-1 h-9 text-[13px] font-medium ${mode === v ? 'bg-slate-900 text-white' : 'bg-white text-slate-600'}`}>
            {label}
          </button>
        ))}
      </div>
      {mode === 'block' ? <BlockForm {...p} /> : mode === 'now' ? <WalkInForm agenda={p.agenda} staffId={p.preset.staffId || p.focus} onCreated={p.onCreated} /> : <AppointmentForm {...p} />}
    </Modal>
  );
}

function BlockForm({ agenda, date, preset, list, onBlocks }: { agenda: AgendaSettings; date: string; list: Appointment[]; preset: { time?: string; staffId?: string }; onBlocks: (b: AgendaBlock[]) => void }) {
  const from = preset.time || '12:00';
  const [f, setF] = useState({ staffId: preset.staffId || '', date, start: from, end: `${String(Math.min(23, Number(from.slice(0, 2)) + 1)).padStart(2, '0')}:${from.slice(3)}`, reason: '' });
  const [allDay, setAllDay] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const body = allDay ? { ...f, start: '00:00', end: '23:59' } : f;
  const inside = list.filter((x) => {
    if ((x.status !== 'pending' && x.status !== 'confirmed') || (f.staffId && x.staffId !== f.staffId)) return false;
    const s = localParts(new Date(x.start), agenda.timezone);
    const m = toMin(s.hhmm);
    return s.date === f.date && m < toMin(body.end) && m + (new Date(x.end).getTime() - new Date(x.start).getTime()) / 60000 > toMin(body.start);
  }).length;
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className="text-[11px] text-slate-500">Para</span>
          <select className={input} value={f.staffId} onChange={(e) => setF({ ...f, staffId: e.target.value })}>
            <option value="">Todo el equipo</option>
            {agenda.staff.filter((p) => p.active).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-[11px] text-slate-500">Día</span>
          <input type="date" className={input} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
        </label>
        {!allDay && (
          <>
            <label className="block">
              <span className="text-[11px] text-slate-500">Desde</span>
              <input type="time" className={input} value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} />
            </label>
            <label className="block">
              <span className="text-[11px] text-slate-500">Hasta</span>
              <input type="time" className={input} value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} />
            </label>
          </>
        )}
        <label className="col-span-2 flex items-center gap-2 text-[13px] text-slate-700">
          <input type="checkbox" className="accent-[#0A6CF0]" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} /> Todo el día
        </label>
        <input className={`${input} col-span-2`} placeholder="Motivo (opcional, solo lo ve tu equipo)" maxLength={80} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
      </div>
      {inside > 0 && f.date === date && (
        <p className="text-xs text-amber-900 bg-amber-50 rounded-lg px-3 py-2">
          {inside === 1 ? 'Hay 1 cita en ese horario. Sigue en pie' : `Hay ${inside} citas en ese horario. Siguen en pie`}: muévelas o cancélalas si no se pueden atender.
        </p>
      )}
      {err && <p className="text-xs text-red-600">{err}</p>}
      <button
        disabled={busy || !f.date || !body.start || body.end <= body.start}
        onClick={async () => {
          setBusy(true);
          setErr('');
          try {
            onBlocks((await call('/api/agenda/blocks', 'POST', body)).blocks);
          } catch (e: any) {
            setErr(e.message);
            setBusy(false);
          }
        }}
        className={`${primary} w-full`}
      >
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Ban className="w-4 h-4" />} Bloquear
      </button>
      <p className="text-[11px] text-slate-500">Nadie podrá agendar ahí: ni en tu página, ni con el asistente, ni desde el panel.</p>
    </>
  );
}

function BlockModal({ agenda, block, onClose, onBlocks }: { agenda: AgendaSettings; block: AgendaBlock; onClose: () => void; onBlocks: (b: AgendaBlock[]) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  return (
    <Modal title={block.reason || 'Horario bloqueado'} onClose={onClose}>
      <p className="text-[13px] text-slate-700">
        {dateLabel(block.date)}, {block.start === '00:00' && block.end === '23:59' ? 'todo el día' : `${time12(block.start)} a ${time12(block.end)}`} · {agenda.staff.find((p) => p.id === block.staffId)?.name || 'Todo el equipo'}
      </p>
      {err && <p className="text-xs text-red-600">{err}</p>}
      <button
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            onBlocks((await call(`/api/agenda/blocks?id=${encodeURIComponent(block.id)}`, 'DELETE')).blocks);
          } catch (e: any) {
            setErr(e.message);
            setBusy(false);
          }
        }}
        className={`${primary} w-full`}
      >
        {busy && <Loader2 className="w-4 h-4 animate-spin" />} Quitar bloqueo
      </button>
    </Modal>
  );
}

// Asks before moving a dragged appointment, and tells the customer.
function MoveModal({ agenda, appt, date, time, staffId, onClose, onMoved }: { agenda: AgendaSettings; appt: Appointment; date: string; time: string; staffId: string; onClose: () => void; onMoved: () => void }) {
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [failed, setFailed] = useState('');
  const from = localParts(new Date(appt.start), agenda.timezone).hhmm;
  const name = (id: string) => agenda.staff.find((p) => p.id === id)?.name || '';
  if (failed)
    return (
      <Modal title="Cita movida" onClose={onMoved}>
        <NoticeFailed phone={appt.phone} reason={failed} />
      </Modal>
    );
  return (
    <Modal title={`Mover la cita de ${appt.customerName}`} onClose={onClose}>
      <p className="text-[14px] text-slate-700">
        De {time12(from)}
        {staffId !== appt.staffId && ` con ${name(appt.staffId)}`} a <strong>{time12(time)}</strong>
        {staffId !== appt.staffId && (
          <>
            {' '}
            con <strong>{name(staffId)}</strong>
          </>
        )}
        .
      </p>
      {appt.phone && <NotifyBox checked={notify} onChange={setNotify} />}
      {err && <p className="text-xs text-red-600">{err}</p>}
      <button
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setErr('');
          try {
            const d = await call(`/api/agenda/appointments/${appt.id}`, 'PATCH', { date, time, staffId, notify: notify && Boolean(appt.phone) });
            if (d.notice && !d.notice.ok) setFailed(d.notice.error);
            else onMoved();
          } catch (e: any) {
            setErr(e.message);
            setBusy(false);
          }
        }}
        className={`${primary} w-full`}
      >
        {busy && <Loader2 className="w-4 h-4 animate-spin" />} Mover cita
      </button>
    </Modal>
  );
}

const NoticeFailed = ({ phone, reason }: { phone: string; reason: string }) => (
  <p className="text-xs text-amber-900 bg-amber-50 rounded-lg px-3 py-2">
    La cita se movió, pero no pudimos avisarle al cliente: {reason}{' '}
    <Link href={`/crm?c=${phone}`} className="font-semibold underline">
      Abrir chat
    </Link>
  </p>
);

function AppointmentForm({ agenda, date, preset, onCreated }: { agenda: AgendaSettings; date: string; preset: { time?: string; staffId?: string }; onCreated: () => void }) {
  // A tap on someone's column: only what that person does.
  const person = agenda.staff.find((p) => p.id === preset.staffId);
  const services = agenda.services.filter((s) => s.active && (!person?.serviceIds.length || person.serviceIds.includes(s.id)));
  const [f, setF] = useState({ serviceId: services[0]?.id || '', staffId: preset.staffId || '', date, time: preset.time || '', customerName: '', phone: '', notes: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const staff = agenda.staff.filter((p) => p.active && (!p.serviceIds.length || p.serviceIds.includes(f.serviceId)));
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <label className="block col-span-2">
          <span className="text-[11px] text-slate-500">Servicio</span>
          <select className={input} value={f.serviceId} onChange={(e) => setF({ ...f, serviceId: e.target.value, time: '' })}>
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · {s.durationMin} min
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-[11px] text-slate-500">Profesional</span>
          <select className={input} value={f.staffId} onChange={(e) => setF({ ...f, staffId: e.target.value, time: '' })}>
            <option value="">Cualquiera</option>
            {staff.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-[11px] text-slate-500">Día</span>
          <input type="date" className={input} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value, time: '' })} />
        </label>
      </div>
      <div>
        <p className="text-[11px] text-slate-500 mb-1">Hora libre</p>
        <SlotPicker agenda={agenda} serviceId={f.serviceId} staffId={f.staffId} date={f.date} value={f.time} onPick={(time, staffId) => setF({ ...f, time, staffId: f.staffId || staffId })} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <input className={input} placeholder="Nombre del cliente" value={f.customerName} onChange={(e) => setF({ ...f, customerName: e.target.value })} />
        <input className={input} placeholder="Celular / WhatsApp" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        <input className={`${input} col-span-2`} placeholder="Notas (opcional)" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
      </div>
      {err && <p className="text-xs text-red-600">{err}</p>}
      <button
        disabled={busy || !f.time || !f.customerName || !f.phone}
        onClick={async () => {
          setBusy(true);
          setErr(null);
          try {
            await call('/api/agenda/appointments', 'POST', f);
            onCreated();
          } catch (e: any) {
            setErr(e.message);
          } finally {
            setBusy(false);
          }
        }}
        className={`${primary} w-full`}
      >
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />} Agendar
      </button>
      <p className="text-[11px] text-slate-500">El cliente recibe el recordatorio por WhatsApp antes de la cita, con botones para confirmar o cancelar.</p>
    </>
  );
}

// After an attended appointment: what the customer said, or ask for it.
function ReviewBox({ appt }: { appt: Appointment }) {
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>(appt.reviewAsked ? 'sent' : 'idle');
  const [failed, setFailed] = useState<{ error: string; link: string } | null>(null);
  const [copied, setCopied] = useState(false);
  if (appt.review)
    return (
      <div className="rounded-xl bg-slate-50 px-3 py-2 text-[13px] text-slate-700 space-y-1">
        <Stars value={appt.review.stars} />
        {appt.review.text && <p className="break-words">{appt.review.text}</p>}
      </div>
    );
  if (!canReview(appt)) return null;
  return (
    <div className="rounded-xl bg-slate-50 px-3 py-2.5 text-[13px] text-slate-700 space-y-2">
      {state === 'sent' ? (
        <p>Ya le pediste su opinión. Aún no responde.</p>
      ) : failed ? (
        <>
          <p>No se pudo enviar por WhatsApp: {failed.error}</p>
          {failed.link && (
            <button
              onClick={() => {
                navigator.clipboard.writeText(failed.link);
                setCopied(true);
              }}
              className="font-semibold text-[#0A6CF0]"
            >
              {copied ? 'Enlace copiado' : 'Copiar el enlace para enviárselo tú'}
            </button>
          )}
        </>
      ) : (
        <button
          disabled={state === 'busy'}
          onClick={async () => {
            setState('busy');
            try {
              const { notice } = await call('/api/agenda/reviews', 'POST', { id: appt.id });
              if (notice.ok) return setState('sent');
              setFailed(notice);
            } catch (e: any) {
              setFailed({ error: e.message, link: '' });
            }
            setState('idle');
          }}
          className="font-semibold text-[#0A6CF0] inline-flex items-center gap-1.5"
        >
          {state === 'busy' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Star className="w-4 h-4" />} Pedirle su opinión por WhatsApp
        </button>
      )}
    </div>
  );
}

function AppointmentModal({ agenda, appt, onClose, onChanged }: { agenda: AgendaSettings; appt: Appointment; onClose: () => void; onChanged: (a: Appointment) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const [notify, setNotify] = useState(true);
  const [failed, setFailed] = useState('');
  const [mv, setMv] = useState({ date: localParts(new Date(appt.start), agenda.timezone).date, time: '', staffId: '' });
  const service = agenda.services.find((s) => s.id === appt.serviceId);
  const staff = agenda.staff.find((p) => p.id === appt.staffId);
  const lp = localParts(new Date(appt.start), agenda.timezone);
  const active = appt.status === 'pending' || appt.status === 'confirmed';
  const act = async (key: string, body: unknown) => {
    setBusy(key);
    setErr(null);
    try {
      const d = await call(`/api/agenda/appointments/${appt.id}`, 'PATCH', body);
      setFailed(d.notice && !d.notice.ok ? d.notice.error : '');
      onChanged(d.appointment);
      setMoving(false);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(null);
    }
  };
  const btn = 'h-9 px-3 rounded-lg border text-[13px] font-medium disabled:opacity-50';
  return (
    <Modal title={appt.customerName || 'Cita'} onClose={onClose}>
      <div className="space-y-1 text-[13px] text-slate-700">
        <p>
          <span className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-semibold ${STATUS_STYLE[appt.status]}`}>{STATUS_LABEL[appt.status]}</span>
        </p>
        <p>
          <strong>{service?.name || 'Servicio'}</strong> · {service?.durationMin} min{service?.price ? ` · $${service.price.toLocaleString('es-CO')}` : ''}
        </p>
        <p>
          {dateLabel(lp.date)}, {time12(lp.hhmm)} {staff && <span>· con {staff.name}</span>}
        </p>
        {appt.phone && <p>+{appt.phone}</p>}
        {appt.notes && <p className="text-slate-500">Notas: {appt.notes}</p>}
        <p className="text-[11px] text-slate-400">
          {appt.source === 'whatsapp_bot' ? 'Agendada por el asistente de WhatsApp' : appt.source === 'panel' ? 'Agendada desde el panel' : appt.source === 'page' ? 'Agendada desde tu página de reservas' : appt.source === 'walkin' ? 'Llegó sin cita' : ''}
          {appt.reminders?.r24 ? ' · Recordatorio de 24 h enviado' : ''}
          {appt.reminders?.r2 ? ' · Recordatorio de 2 h enviado' : ''}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {appt.status === 'pending' && (
          <button disabled={!!busy} onClick={() => act('c', { status: 'confirmed' })} className={`${btn} border-emerald-300 text-emerald-800 hover:bg-emerald-50`}>
            Confirmar
          </button>
        )}
        {active && (
          <>
            <button disabled={!!busy} onClick={() => act('d', { status: 'completed' })} className={`${btn} border-sky-300 text-sky-800 hover:bg-sky-50`}>
              Asistió
            </button>
            <button disabled={!!busy} onClick={() => act('n', { status: 'no_show' })} className={`${btn} border-red-300 text-red-700 hover:bg-red-50`}>
              No llegó
            </button>
            <button disabled={!!busy} onClick={() => setMoving((v) => !v)} className={`${btn} border-slate-200 text-slate-700 hover:bg-slate-50`}>
              Reprogramar
            </button>
            <button
              disabled={!!busy}
              onClick={() => window.confirm('¿Cancelar esta cita? El horario queda libre.') && act('x', { status: 'cancelled' })}
              className={`${btn} border-slate-200 text-slate-500 hover:text-red-600`}
            >
              Cancelar
            </button>
          </>
        )}
        {(appt.status === 'completed' || appt.status === 'no_show') && (
          <button disabled={!!busy} onClick={() => act('p', { status: 'confirmed' })} className={`${btn} border-slate-200 text-slate-600 hover:bg-slate-50`}>
            Corregir: volver a confirmada
          </button>
        )}
        {appt.phone && (
          <Link href={`/crm?c=${appt.phone}`} className={`${btn} border-slate-200 text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5`}>
            <MessageSquare className="w-4 h-4" /> Abrir chat
          </Link>
        )}
      </div>
      {appt.phone && agenda.loyalty.enabled && <LoyaltyBox key={appt.id + appt.status} appt={appt} onChanged={onChanged} />}
      {moving && (
        <div className="rounded-xl border border-slate-200 p-3 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <input type="date" className={input} value={mv.date} onChange={(e) => setMv({ ...mv, date: e.target.value, time: '' })} />
            <select className={input} value={mv.staffId} onChange={(e) => setMv({ ...mv, staffId: e.target.value, time: '' })}>
              <option value="">Cualquier profesional</option>
              {agenda.staff
                .filter((p) => p.active && (!p.serviceIds.length || p.serviceIds.includes(appt.serviceId)))
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </div>
          <SlotPicker agenda={agenda} serviceId={appt.serviceId} staffId={mv.staffId} date={mv.date} except={appt.id} value={mv.time} onPick={(time, staffId) => setMv({ ...mv, time, staffId: mv.staffId || staffId })} />
          {appt.phone && <NotifyBox checked={notify} onChange={setNotify} />}
          <button disabled={!mv.time || !!busy} onClick={() => act('m', { ...mv, notify: notify && Boolean(appt.phone) })} className={primary}>
            {busy === 'm' ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Mover{mv.time ? ` a las ${time12(mv.time)}` : ''}
          </button>
        </div>
      )}
      {appt.status === 'completed' && (appt.phone || appt.review) && <ReviewBox key={appt.id} appt={appt} />}
      {failed && <NoticeFailed phone={appt.phone} reason={failed} />}
      {err && <p className="text-xs text-red-600">{err}</p>}
    </Modal>
  );
}
