// Server side of "Negocio con citas": settings, appointments and free slots of the current store.
import { randomUUID, timingSafeEqual } from 'crypto';
import { db, getSettings, settingRow } from '@/lib/server/db';
import { runWithOrg } from '@/lib/server/tenant';
import { waConfig } from '@/lib/server/integrations';
import { rawDb } from '@/lib/server/supabase';
import { access } from '@/lib/server/billing';
import { signText } from '@/lib/server/secrets';
import { publicBaseUrl } from '@/lib/server/vapi';
import { normalizePhone } from '@/lib/phone';
import {
  DEFAULT_AGENDA,
  addDays,
  bookingInfo,
  formatWhen,
  freeSlots,
  loyaltyCard,
  localParts,
  planDelay,
  time12,
  walkInStart,
  zonedToUtc,
  type AgendaSettings,
  type Appointment,
  type BookingInfo,
  type DelayPlan,
  type LoyaltyCard,
  type AppointmentStatus,
  type Slot,
} from '@/lib/agenda';

export class AgendaError extends Error {
  userFacing = true;
}

// ---------- settings ----------

export async function getAgenda(): Promise<AgendaSettings> {
  return { ...DEFAULT_AGENDA, ...((await settingRow<Partial<AgendaSettings>>('agenda').catch(() => null)) || {}) };
}

// For changing it: a failed read must stop the change, never overwrite the agenda with the empty one.
export async function getAgendaToEdit(): Promise<AgendaSettings> {
  return { ...DEFAULT_AGENDA, ...((await settingRow<Partial<AgendaSettings>>('agenda')) || {}) };
}

export async function saveAgenda(a: AgendaSettings) {
  const { error } = await (await db()).from('settings').upsert({ id: 'agenda', data: a });
  if (error) throw new Error(error.message);
}

export async function isAppointmentsBusiness(): Promise<boolean> {
  return (await getAgenda().catch(() => DEFAULT_AGENDA)).businessType === 'appointments';
}

// ---------- appointments ----------

const PAGE = 1000; // the database answers at most this many rows at once
const ACTIVE: AppointmentStatus[] = ['pending', 'confirmed'];

function fromRow(r: any): Appointment {
  const d = (r.data || {}) as any;
  return {
    id: r.id,
    serviceId: r.service_id,
    staffId: r.staff_id,
    start: new Date(r.start_at).toISOString(),
    end: new Date(r.end_at).toISOString(),
    status: r.status,
    customerName: r.customer_name || '',
    phone: r.phone || '',
    notes: d.notes || undefined,
    source: d.source || undefined,
    reminders: d.reminders || undefined,
    createdAt: r.created_at,
    review: d.review || undefined,
    reviewAsked: d.reviewAsked || undefined,
    reward: d.reward || undefined,
  };
}

export async function listAppointments(fromIso: string, toIso: string): Promise<Appointment[]> {
  const rows: any[] = [];
  for (;;) {
    const { data, error } = await (await db()).from('appointments').select('*').gte('start_at', fromIso).lt('start_at', toIso).order('start_at', { ascending: true }).order('id', { ascending: true }).range(rows.length, rows.length + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data || []));
    if ((data || []).length < PAGE) break;
  }
  return rows.map(fromRow);
}

export async function getAppointment(id: string): Promise<Appointment | null> {
  if (!/^[\w-]{1,80}$/.test(id)) return null;
  const { data } = await (await db()).from('appointments').select('*').eq('id', id).maybeSingle();
  return data ? fromRow(data) : null;
}

// Upcoming (and today's) appointments of one customer, by WhatsApp number.
export async function appointmentsForPhone(phone: string, includePast = false): Promise<Appointment[]> {
  const digits = phone.replace(/\D/g, '');
  if (!digits) return [];
  let q = (await db()).from('appointments').select('*').eq('phone', digits);
  if (!includePast) q = q.gte('end_at', new Date().toISOString());
  const { data, error } = await q.order('start_at', { ascending: true }).limit(50);
  if (error) throw new Error(error.message);
  return (data || []).map(fromRow);
}

// Appointments the customer gave an opinion about, newest first.
export async function listReviewed(): Promise<Appointment[]> {
  const { data, error } = await (await db()).from('appointments').select('*').not('data->review', 'is', null).order('start_at', { ascending: false }).limit(PAGE);
  if (error) throw new Error(error.message);
  return (data || []).map(fromRow);
}

// Appointments that block time (not cancelled) between two instants.
async function busyBetween(fromIso: string, toIso: string, exceptId?: string) {
  const rows: any[] = [];
  for (;;) {
    const { data, error } = await (await db())
      .from('appointments')
      .select('id, staff_id, start_at, end_at, status')
      .lt('start_at', toIso)
      .gt('end_at', fromIso)
      .in('status', ACTIVE)
      .order('id', { ascending: true })
      .range(rows.length, rows.length + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data || []));
    if ((data || []).length < PAGE) break;
  }
  return rows.filter((r: any) => r.id !== exceptId).map((r: any) => ({ staffId: r.staff_id, start: new Date(r.start_at).toISOString(), end: new Date(r.end_at).toISOString() }));
}

// Free slots on a local date ("2026-11-04").
export async function availability(a: AgendaSettings, serviceId: string, date: string, staffId?: string, exceptId?: string, panel = false): Promise<Slot[]> {
  const from = zonedToUtc(date, '00:00', a.timezone).toISOString();
  const to = zonedToUtc(addDays(date, 1), '00:00', a.timezone).toISOString();
  return freeSlots(a, serviceId, date, await busyBetween(from, to, exceptId), { staffId, panel });
}

// Busy times by local day, from now to the last day that can be booked (one read).
async function busyByDay(a: AgendaSettings, exceptId?: string) {
  const today = localParts(new Date(), a.timezone).date;
  const busy = await busyBetween(new Date().toISOString(), zonedToUtc(addDays(today, a.maxDaysAhead + 1), '00:00', a.timezone).toISOString(), exceptId);
  const byDay = new Map<string, typeof busy>();
  for (const b of busy) {
    for (const d of Array.from(new Set([localParts(new Date(b.start), a.timezone).date, localParts(new Date(b.end), a.timezone).date]))) byDay.set(d, [...(byDay.get(d) || []), b]);
  }
  return { today, byDay };
}

// The first free time of every active service.
export async function nextSlots(a: AgendaSettings, staffId?: string): Promise<Record<string, { date: string; time: string }>> {
  const { today, byDay } = await busyByDay(a);
  const out: Record<string, { date: string; time: string }> = {};
  for (const s of a.services.filter((x) => x.active)) {
    for (let i = 0; i <= a.maxDaysAhead && !out[s.id]; i++) {
      const date = addDays(today, i);
      const first = freeSlots(a, s.id, date, byDay.get(date) || [], { staffId })[0];
      if (first) out[s.id] = { date, time: first.time };
    }
  }
  return out;
}

// Every day that still has free times, from today to the last day that can be booked (one read for all).
export async function openDays(a: AgendaSettings, serviceId: string, staffId?: string, exceptId?: string): Promise<{ date: string; free: number }[]> {
  const { today, byDay } = await busyByDay(a, exceptId);
  const out: { date: string; free: number }[] = [];
  for (let i = 0; i <= a.maxDaysAhead; i++) {
    const date = addDays(today, i);
    const free = freeSlots(a, serviceId, date, byDay.get(date) || [], { staffId }).length;
    if (free) out.push({ date, free });
  }
  return out;
}

// The next days that have free slots, starting at a date (default: today), at most `days` days with slots.
export async function nextAvailability(a: AgendaSettings, serviceId: string, opts: { from?: string; staffId?: string; days?: number } = {}) {
  const open = (await openDays(a, serviceId, opts.staffId)).filter((d) => !opts.from || d.date >= opts.from).slice(0, opts.days || 3);
  return (await Promise.all(open.map(async ({ date }) => ({ date, slots: await availability(a, serviceId, date, opts.staffId) })))).filter((d) => d.slots.length);
}

// The slot plus the free time the store wants around each appointment.
const withGap = (a: AgendaSettings, s: Slot): [string, string] => [new Date(new Date(s.start).getTime() - a.bufferMin * 60000).toISOString(), new Date(new Date(s.end).getTime() + a.bufferMin * 60000).toISOString()];

export interface BookInput {
  serviceId: string;
  staffId?: string; // empty = any professional free at that time
  date: string; // local "YYYY-MM-DD"
  time: string; // local "HH:MM"
  customerName: string;
  phone: string;
  notes?: string;
  source: Appointment['source'];
  status?: AppointmentStatus;
  country?: string;
}

// Books a slot if it's still free. Throws AgendaError with a message for the person otherwise.
export async function bookAppointment(input: BookInput, a?: AgendaSettings): Promise<Appointment> {
  const agenda = a || (await getAgenda());
  const service = agenda.services.find((s) => s.id === input.serviceId && s.active);
  if (!service) throw new AgendaError('Ese servicio no existe o no está activo.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || !/^\d{2}:\d{2}$/.test(input.time)) throw new AgendaError('Fecha u hora inválida.');
  const name = String(input.customerName || '').trim().slice(0, 80);
  if (name.length < 2) throw new AgendaError('Falta el nombre del cliente.');
  const phone = normalizePhone(input.phone, input.country);
  if (phone.length < 8) throw new AgendaError('Falta un celular válido del cliente.');
  const slots = await availability(agenda, service.id, input.date, input.staffId || undefined, undefined, input.source === 'panel');
  const slot = slots.find((s) => s.time === input.time);
  if (!slot) {
    const near = slots.slice(0, 6).map((s) => time12(s.time));
    throw new AgendaError(near.length ? `Ese horario ya no está libre. Horarios libres ese día: ${near.join(', ')}.` : 'Ese día ya no hay horarios libres para ese servicio.');
  }
  const now = new Date().toISOString();
  const row = {
    id: `apt-${randomUUID().slice(0, 12)}`,
    service_id: service.id,
    staff_id: slot.staffId,
    start_at: slot.start,
    end_at: slot.end,
    status: input.status || 'pending',
    customer_name: name,
    phone,
    data: { notes: String(input.notes || '').trim().slice(0, 500) || undefined, source: input.source },
    created_at: now,
    updated_at: now,
  };
  await insertKeepingFirst(row, agenda, slot);
  const appt = fromRow(row);
  await (await import('@/lib/server/flows')).emitFlowEvent({ type: 'appointment_created', appt });
  if (input.source !== 'panel') await tellTeam('📅 Nueva cita', appt, agenda);
  return appt;
}

async function insertKeepingFirst(row: { id: string } & Record<string, unknown>, agenda: AgendaSettings, slot: Slot) {
  const { error } = await (await db()).from('appointments').insert(row);
  if (error) throw new Error(error.message);
  // Two people booking the same minute: keep the first one.
  const clash = (await busyBetween(...withGap(agenda, slot), row.id)).filter((b) => b.staffId === slot.staffId);
  if (clash.length) {
    await (await db()).from('appointments').delete().eq('id', row.id);
    throw new AgendaError('Ese horario se acaba de ocupar. Elige otro, por favor.');
  }
}

// Somebody came in without an appointment: when each professional can take them today.
export async function walkInOptions(serviceId: string, a?: AgendaSettings): Promise<{ staffId: string; start: string }[]> {
  const agenda = a || (await getAgenda());
  const now = new Date();
  const { date } = localParts(now, agenda.timezone);
  const busy = await busyBetween(zonedToUtc(date, '00:00', agenda.timezone).toISOString(), zonedToUtc(addDays(date, 1), '00:00', agenda.timezone).toISOString());
  return agenda.staff.flatMap((p) => {
    const start = walkInStart(agenda, serviceId, p.id, busy, now);
    return start ? [{ staffId: p.id, start }] : [];
  });
}

// Adds them to the agenda, confirmed. The phone is optional and no message goes out: the customer is standing there.
export async function addWalkIn(input: { serviceId: string; staffId: string; start: string; customerName: string; phone: string }): Promise<Appointment> {
  const agenda = await getAgenda();
  const service = agenda.services.find((s) => s.id === input.serviceId && s.active);
  if (!service) throw new AgendaError('Ese servicio no existe o no está activo.');
  const phone = input.phone.trim() ? normalizePhone(input.phone) : '';
  if (phone && phone.length < 8) throw new AgendaError('Revisa el celular, o déjalo vacío.');
  const start = (await walkInOptions(service.id, agenda)).find((o) => o.staffId === input.staffId)?.start;
  // A few minutes may have gone by since they saw the time; more than that means someone took it.
  if (!start || new Date(start).getTime() - new Date(input.start).getTime() > 10 * 60000 || !(new Date(input.start).getTime() > 0)) throw new AgendaError('Ese espacio se acaba de ocupar. Mira los horarios otra vez.');
  const slot = { start, end: new Date(new Date(start).getTime() + service.durationMin * 60000).toISOString(), staffId: input.staffId, time: '' };
  const now = new Date().toISOString();
  const row = {
    id: `apt-${randomUUID().slice(0, 12)}`,
    service_id: service.id,
    staff_id: slot.staffId,
    start_at: slot.start,
    end_at: slot.end,
    status: 'confirmed',
    customer_name: input.customerName.trim().slice(0, 80) || 'Cliente sin cita',
    phone,
    data: { source: 'walkin', reminders: { r24: now, r2: now } },
    created_at: now,
    updated_at: now,
  };
  await insertKeepingFirst(row, agenda, slot);
  return fromRow(row);
}

// ---------- frequent customers ----------

const cardAppointments = async (a: AgendaSettings, phone?: string): Promise<Appointment[]> => {
  const rows: any[] = [];
  for (;;) {
    let q = (await db()).from('appointments').select('*').in('status', ['pending', 'confirmed', 'completed']);
    q = phone ? q.eq('phone', phone) : q.neq('phone', '');
    if (a.loyalty.from) q = q.gte('start_at', zonedToUtc(a.loyalty.from, '00:00', a.timezone).toISOString());
    const { data, error } = await q.order('start_at', { ascending: true }).order('id', { ascending: true }).range(rows.length, rows.length + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data || []));
    if ((data || []).length < PAGE) return rows.map(fromRow);
  }
};

// exceptId: the card as it is without that appointment, to know if it can be paid with a reward.
export async function customerCard(a: AgendaSettings, phone: string, exceptId?: string): Promise<LoyaltyCard | null> {
  if (!a.loyalty.enabled || !phone) return null;
  return loyaltyCard(a.loyalty, a.timezone, (await cardAppointments(a, phone)).filter((x) => x.id !== exceptId));
}

// Everybody with visits, the ones with rewards waiting first.
export async function frequentCustomers(a: AgendaSettings) {
  const by = new Map<string, Appointment[]>();
  for (const x of await cardAppointments(a)) by.set(x.phone, [...(by.get(x.phone) || []), x]);
  return Array.from(by.entries())
    .map(([phone, list]) => ({ phone, name: list[list.length - 1].customerName, attended: list.filter((x) => x.status === 'completed').length, card: loyaltyCard(a.loyalty, a.timezone, list) }))
    .filter((c) => c.attended)
    .sort((x, y) => y.card.available - x.card.available || y.attended - x.attended);
}

// Uses a reward in an appointment, or takes it back.
export async function setReward(id: string, on: boolean): Promise<Appointment> {
  const a = await getAgenda();
  const x = await getAppointment(id);
  if (!x) throw new AgendaError('Cita no encontrada.');
  if (!on) {
    await patchAppointmentData(id, { reward: null });
    return { ...x, reward: undefined };
  }
  if (x.reward) return x;
  if (x.status === 'cancelled' || x.status === 'no_show') throw new AgendaError('Esa cita no se atendió.');
  if (!(await customerCard(a, x.phone, id))?.available) throw new AgendaError('Este cliente no tiene bonos por usar.');
  const reward = { text: a.loyalty.reward, discount: a.loyalty.discount, cost: a.loyalty.every, at: new Date().toISOString() };
  await patchAppointmentData(id, { reward });
  // The same reward used in two appointments at once: neither keeps it, and they try again.
  const all = await cardAppointments(a, x.phone);
  const spent = all.reduce((n, y) => n + (y.reward?.cost || 0), 0);
  if (spent > all.filter((y) => y.status === 'completed' && !y.reward).length) {
    await patchAppointmentData(id, { reward: null });
    throw new AgendaError('Ese bono se acaba de usar en otra cita.');
  }
  return { ...x, reward };
}

// Notice on the team's phones: something changed in the agenda without them. Never throws.
export async function tellTeam(title: string, x: Appointment, a: AgendaSettings) {
  const service = a.services.find((s) => s.id === x.serviceId)?.name || 'Cita';
  const staff = a.staff.find((p) => p.id === x.staffId)?.name;
  await (await import('@/lib/server/push')).pushToStore({
    kind: 'order',
    chatId: x.phone,
    title,
    body: `${x.customerName} · ${service}${staff ? ` con ${staff}` : ''} · ${formatWhen(x.start, a.timezone)}`,
    url: `/agenda?d=${localParts(new Date(x.start), a.timezone).date}&p=${encodeURIComponent(x.staffId)}`,
  });
}

export async function setAppointmentStatus(id: string, status: AppointmentStatus): Promise<Appointment | null> {
  const cur = await getAppointment(id);
  if (!cur) return null;
  const { error } = await (await db()).from('appointments').update({ status, updated_at: new Date().toISOString() }).eq('id', id);
  if (error) throw new Error(error.message);
  const appt = { ...cur, status };
  if (appt.phone) await (await import('@/lib/server/flows')).emitFlowEvent({ type: 'appointment_status', appt, from: cur.status });
  return appt;
}

// The customer has just chosen or been told this time: a reminder minutes later would be noise.
export function remindersCovered(start: string): NonNullable<Appointment['reminders']> {
  const left = new Date(start).getTime() - Date.now();
  const now = new Date().toISOString();
  return { ...(left <= 24 * 3600000 ? { r24: now } : {}), ...(left <= 2 * 3600000 ? { r2: now } : {}) };
}

// Moves an appointment to another free slot (same service).
export async function rescheduleAppointment(id: string, date: string, time: string, staffId?: string, panel = false): Promise<Appointment> {
  const cur = await getAppointment(id);
  if (!cur || !ACTIVE.includes(cur.status)) throw new AgendaError('Esa cita no existe o ya no está activa.');
  const agenda = await getAgenda();
  const slots = await availability(agenda, cur.serviceId, date, staffId || undefined, cur.id, panel);
  const slot = slots.find((s) => s.time === time);
  if (!slot) {
    const near = slots.slice(0, 6).map((s) => time12(s.time));
    throw new AgendaError(near.length ? `Ese horario no está libre. Horarios libres ese día: ${near.join(', ')}.` : 'Ese día no hay horarios libres para ese servicio.');
  }
  const { data: row } = await (await db()).from('appointments').select('data').eq('id', id).maybeSingle();
  const reminders = panel ? {} : remindersCovered(slot.start); // new time: reminders go out again
  const data = { ...((row?.data as object) || {}), reminders };
  const { error } = await (await db())
    .from('appointments')
    .update({ start_at: slot.start, end_at: slot.end, staff_id: slot.staffId, status: 'pending', data, updated_at: new Date().toISOString() })
    .eq('id', id);
  if (error) throw new Error(error.message);
  // Someone booked that time in the same instant: put it back where it was.
  const clash = (await busyBetween(...withGap(agenda, slot), id)).some((b) => b.staffId === slot.staffId);
  if (clash) {
    await (await db()).from('appointments').update({ start_at: cur.start, end_at: cur.end, staff_id: cur.staffId, status: cur.status, data: row?.data || {} }).eq('id', id);
    throw new AgendaError('Ese horario se acaba de ocupar. Elige otro, por favor.');
  }
  return { ...cur, start: slot.start, end: slot.end, staffId: slot.staffId, status: 'pending', reminders };
}

// "Voy atrasado": today's plan for one professional.
export async function delayPlan(staffId: string, minutes: number, still: boolean, at = new Date()): Promise<{ plan: DelayPlan; list: Appointment[] }> {
  const a = await getAgenda();
  if (!a.staff.some((p) => p.id === staffId)) throw new AgendaError('Elige quién va atrasado.');
  if (!Number.isInteger(minutes) || minutes < 5 || minutes > 120) throw new AgendaError('El atraso debe ser de 5 a 120 minutos.');
  const { date } = localParts(at, a.timezone);
  const list = await listAppointments(zonedToUtc(date, '00:00', a.timezone).toISOString(), zonedToUtc(addDays(date, 1), '00:00', a.timezone).toISOString());
  return { plan: planDelay(a, staffId, minutes, list, at, still), list };
}

const samePlan = (x: DelayPlan, seen: any) =>
  (x.current?.id || '') === String(seen?.current?.id || '') && (x.current?.until || '') === String(seen?.current?.until || '') && x.moves.map((m) => m.id + m.to).join() === (Array.isArray(seen?.moves) ? seen.moves : []).map((m: any) => `${m?.id}${m?.to}`).join();

// Moves the day as the professional saw it in the preview; if the agenda changed meanwhile, nothing moves.
// From the last one back, so a failure halfway never leaves two appointments on top of each other.
export async function applyDelay(staffId: string, minutes: number, still: boolean, seen: any): Promise<{ plan: DelayPlan; moved: Appointment[] }> {
  const at = new Date(String(seen?.now || ''));
  const age = Date.now() - at.getTime();
  const { plan, list } = await delayPlan(staffId, minutes, still, age >= -60000 && age < 10 * 60000 ? at : new Date());
  if (!samePlan(plan, seen)) throw new AgendaError('La agenda cambió mientras revisabas. Mira cómo quedaría ahora y confirma otra vez.');
  const changes = [...(plan.current ? [{ id: plan.current.id, to: '', end: plan.current.until }] : []), ...plan.moves].reverse();
  const moved: Appointment[] = [];
  for (const c of changes) {
    const x = list.find((l) => l.id === c.id)!;
    const start = c.to || x.start;
    const { data, error } = await (await db())
      .from('appointments')
      .update({ start_at: start, end_at: c.end, updated_at: new Date().toISOString() })
      .eq('id', x.id)
      .eq('staff_id', staffId)
      .in('status', ACTIVE)
      .select('id');
    if (error) throw new Error(error.message);
    if (c.to && data?.length) moved.unshift({ ...x, start, end: c.end });
  }
  return { plan, moved };
}

export async function patchAppointmentData(id: string, patch: Record<string, unknown>) {
  const { data: row } = await (await db()).from('appointments').select('data').eq('id', id).maybeSingle();
  if (!row) return;
  await (await db()).from('appointments').update({ data: { ...(row.data as object), ...patch }, updated_at: new Date().toISOString() }).eq('id', id);
}

// ---------- public booking page ----------

// The store whose booking page is konnexa.lat/citas/<slug> (only if it is on and the store can sell).
export async function findBookingPage(slug: string): Promise<{ orgId: string; agenda: AgendaSettings } | null> {
  if (!/^[a-z0-9-]{3,60}$/.test(slug)) return null;
  const { data, error } = await rawDb().from('settings').select('org_id, data').eq('id', 'agenda').eq('data->>bookingSlug', slug).limit(1);
  if (error) throw new Error(error.message);
  const row = data?.[0];
  if (!row) return null;
  const agenda = { ...DEFAULT_AGENDA, ...(row.data as Partial<AgendaSettings>) };
  if (!agenda.bookingEnabled || agenda.businessType !== 'appointments') return null;
  if ((await access(row.org_id as string)).landingsOff) return null;
  return { orgId: row.org_id as string, agenda };
}

// What the page needs to paint itself.
export function bookingPageInfo(page: { orgId: string; agenda: AgendaSettings }): Promise<BookingInfo> {
  return runWithOrg(page.orgId, async () => {
    const [settings, wa, reviewed] = await Promise.all([getSettings<{ storeName?: string }>().catch(() => null), waConfig().catch(() => null), page.agenda.bookingShowReviews ? listReviewed().catch(() => []) : []]);
    return bookingInfo(page.agenda, settings?.storeName?.trim() || '', (wa?.displayPhone || '').replace(/\D/g, '') || null, reviewed);
  });
}

// The customer's private link to one appointment: konnexa.lat/citas/<slug>/cita?c=<id>.<signature>
const sameText = (x: string, y: string) => x.length === y.length && timingSafeEqual(Buffer.from(x), Buffer.from(y));
export const appointmentToken = (id: string) => `${id}.${signText('appointment', id)}`;
// Where a customer who attended gives their opinion (works even if they can't move appointments by themselves).
export function reviewLink(a: AgendaSettings, id: string): string {
  const base = publicBaseUrl();
  return base && a.bookingEnabled && a.bookingSlug ? `${base}/citas/${a.bookingSlug}/cita?c=${appointmentToken(id)}` : '';
}
export function appointmentLink(a: AgendaSettings, id: string): string {
  const base = publicBaseUrl();
  return base && a.selfManage && a.bookingEnabled && a.bookingSlug ? `${base}/citas/${a.bookingSlug}/cita?c=${appointmentToken(id)}` : '';
}
// The appointment a link opens, in the current store (null = wrong or altered link).
export async function appointmentFromToken(token: string): Promise<Appointment | null> {
  const [id, sig, extra] = String(token || '').split('.');
  if (!id || !sig || extra !== undefined || !/^[\w-]{1,80}$/.test(id) || !/^[\w-]{22}$/.test(sig) || !sameText(sig, signText('appointment', id))) return null;
  return getAppointment(id);
}
// Can the customer still move or cancel it by themselves?
export const canSelfManage = (a: AgendaSettings, x: Appointment) => a.selfManage && ACTIVE.includes(x.status) && new Date(x.start).getTime() - Date.now() >= Math.max(1, a.cancelNoticeMin) * 60000;

// Another store already uses this booking address.
export async function bookingSlugTaken(slug: string, orgId: string): Promise<boolean> {
  if (!slug) return false;
  const { data } = await rawDb().from('settings').select('org_id').eq('id', 'agenda').eq('data->>bookingSlug', slug).limit(5);
  return (data || []).some((r: any) => r.org_id !== orgId);
}
