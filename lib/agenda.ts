// "Negocio con citas": services, professionals with schedules, appointments and free slots.
// Shared by the panel and the server (no database access here).

import { lookOf, type HeaderId, type ListId, type LookId } from '@/lib/booking-looks';

export type BusinessType = 'store' | 'appointments';

export interface AgendaService {
  id: string;
  name: string; // "Corte + barba"
  durationMin: number; // 45
  price: number; // 35000 (0 = a consultar)
  description?: string;
  category?: string; // groups the services in the booking page ("Uñas", "Cabello")
  photo?: string;
  active: boolean;
  returnAfterDays?: number; // "vuelve pronto": write to the customer this many days after an attended appointment (0 = never)
}

export interface TimeRange {
  start: string; // "09:00"
  end: string; // "13:00"
}

export interface AgendaStaff {
  id: string;
  name: string;
  role?: string; // "Barbero", "Odontóloga"
  photo?: string;
  serviceIds: string[]; // empty = all services
  schedule: Record<string, TimeRange[]>; // "0" (domingo) … "6" (sábado)
  daysOff: string[]; // "2026-12-24"
  active: boolean;
  userId?: string; // the team member who is this professional: their agenda opens on their own day
}

// Time nobody can book: lunch, an errand, a meeting.
export interface AgendaBlock {
  id: string;
  staffId: string; // '' = everybody
  date: string;
  start: string; // local "HH:MM"
  end: string;
  reason: string;
}

export interface AgendaSettings {
  businessType: BusinessType;
  timezone: string;
  address: string; // where the appointment is
  policies: string; // cancellations, arrival, payment… (the assistant tells customers)
  slotStepMin: number; // 15 | 30 | 60: how often a slot can start
  minNoticeMin: number; // book at least this long in advance
  maxDaysAhead: number;
  reminder24h: boolean;
  reminder2h: boolean;
  reminderTemplate: string; // approved WhatsApp template with "Confirmar cita" / "Cancelar cita"
  templateLang: string;
  services: AgendaService[];
  staff: AgendaStaff[];
  bookingEnabled: boolean; // public booking page konnexa.lat/citas/<bookingSlug>
  bookingSlug: string;
  bookingTitle: string; // "" = the store's name
  bookingIntro: string; // "Agenda tu cita en un minuto."
  bookingColor: string; // #RRGGBB
  bookingLook: LookId; // design by type of business (lib/booking-looks.ts)
  bookingHeader: HeaderId | ''; // '' = the design's own
  bookingList: ListId | '';
  bookingCover: string; // photo URL for the header ("" = color gradient)
  bookingShowPrices: boolean;
  bookingShowReviews: boolean;
  askReview: boolean; // ask for an opinion on WhatsApp when the team marks "Asistió"
  bookingLogo: string;
  bookingPhotos: string[]; // the place, the work…
  bookingInstagram: string; // without @
  selfManage: boolean; // the customer can move or cancel with the appointment's private link
  cancelNoticeMin: number; // …until this long before it starts
  bufferMin: number; // free time between two appointments of the same professional
  closedDays: string[]; // "2026-12-25": the whole business is closed
  blocks: AgendaBlock[]; // written only by /api/agenda/blocks
  comeBackEnabled: boolean; // "vuelve pronto" messages (marketing template)
  comeBackTemplate: string;
  loyalty: Loyalty;
}

// Card for frequent customers: every so many attended appointments they win something.
export interface Loyalty {
  enabled: boolean;
  every: number; // attended appointments per reward
  reward: string; // "Corte gratis"
  discount: number; // % taken off the appointment where it's used (100 = free), for the income in Reportes
  from: string; // count from this local date; '' = all of them
  tell: boolean; // free message when it's won
}

export type AppointmentStatus = 'pending' | 'confirmed' | 'cancelled' | 'completed' | 'no_show';
export const APPOINTMENT_STATUSES: AppointmentStatus[] = ['pending', 'confirmed', 'cancelled', 'completed', 'no_show'];
export const STATUS_LABEL: Record<AppointmentStatus, string> = {
  pending: 'Agendada',
  confirmed: 'Confirmada',
  cancelled: 'Cancelada',
  completed: 'Asistió',
  no_show: 'No llegó',
};

export interface Appointment {
  id: string;
  serviceId: string;
  staffId: string;
  start: string; // ISO (UTC)
  end: string;
  status: AppointmentStatus;
  customerName: string;
  phone: string;
  notes?: string;
  source?: 'whatsapp_bot' | 'panel' | 'page' | 'walkin'; // walkin: came in without an appointment
  reminders?: { r24?: string; r2?: string }; // when each reminder went out
  createdAt?: string;
  review?: Review;
  reviewAsked?: string;
  reward?: { text: string; discount: number; cost: number; at: string }; // reward used here, and the visits it cost
}

// The customer's opinion, given from the private link of an appointment they attended.
export interface Review {
  stars: number; // 1–5
  text: string;
  at: string;
  hidden?: boolean; // the store took the text off the page; the stars still count
}

export const REVIEW_DAYS = 60; // how long after the appointment they can give it
export const canReview = (x: Pick<Appointment, 'status' | 'start'>, now = Date.now()) => x.status === 'completed' && now - new Date(x.start).getTime() < REVIEW_DAYS * 86400000;

export interface PublicReviews {
  average: number;
  count: number;
  list: { name: string; stars: number; text: string; service: string; at: string }[]; // first name only
}
export function publicReviews(a: AgendaSettings, reviewed: Appointment[]): PublicReviews | null {
  const all = reviewed.filter((x) => x.review);
  if (!a.bookingShowReviews || !all.length) return null;
  return {
    average: Math.round((all.reduce((n, x) => n + x.review!.stars, 0) / all.length) * 10) / 10,
    count: all.length,
    list: all
      .filter((x) => x.review!.text && !x.review!.hidden)
      .slice(0, 30)
      .map((x) => ({ name: x.customerName.trim().split(/\s+/)[0], stars: x.review!.stars, text: x.review!.text, service: a.services.find((s) => s.id === x.serviceId)?.name || '', at: x.review!.at })),
  };
}

const WEEK: Record<string, TimeRange[]> = {
  '1': [{ start: '09:00', end: '18:00' }],
  '2': [{ start: '09:00', end: '18:00' }],
  '3': [{ start: '09:00', end: '18:00' }],
  '4': [{ start: '09:00', end: '18:00' }],
  '5': [{ start: '09:00', end: '18:00' }],
  '6': [{ start: '09:00', end: '14:00' }],
};

export const DEFAULT_AGENDA: AgendaSettings = {
  businessType: 'store',
  timezone: 'America/Bogota',
  address: '',
  policies: 'Si no puedes asistir, avísanos con al menos 3 horas de anticipación para darle el espacio a otra persona.',
  slotStepMin: 30,
  minNoticeMin: 60,
  maxDaysAhead: 30,
  reminder24h: true,
  reminder2h: true,
  reminderTemplate: 'recordatorio_cita',
  templateLang: 'es',
  services: [],
  staff: [],
  bookingEnabled: false,
  bookingSlug: '',
  bookingTitle: '',
  bookingIntro: 'Agenda tu cita en un minuto.',
  bookingColor: '#0A6CF0',
  bookingLook: 'simple',
  bookingHeader: '',
  bookingList: '',
  bookingCover: '',
  bookingShowPrices: true,
  bookingShowReviews: true,
  askReview: false,
  bookingLogo: '',
  bookingPhotos: [],
  bookingInstagram: '',
  selfManage: true,
  cancelNoticeMin: 180,
  bufferMin: 0,
  closedDays: [],
  blocks: [],
  comeBackEnabled: false,
  comeBackTemplate: 'volver_cita',
  loyalty: { enabled: false, every: 10, reward: '', discount: 100, from: '', tell: true },
};

export const newStaffSchedule = (): Record<string, TimeRange[]> => JSON.parse(JSON.stringify(WEEK));
export const DAY_NAMES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const str = (v: unknown, n: number) => String(v ?? '').trim().slice(0, n);
const int = (v: unknown, min: number, max: number, d: number) => {
  const x = Math.round(Number(v));
  return Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : d;
};
const IMAGE = /^https:\/\/[^\s"'<>()\\]{8,600}$/;
const image = (v: unknown) => (IMAGE.test(String(v || '')) ? String(v) : '');
const id = (v: unknown, prefix: string) => (/^[\w-]{1,40}$/.test(String(v || '')) ? String(v) : `${prefix}-${Math.random().toString(36).slice(2, 9)}`);
export const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const fromMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

function cleanRanges(v: unknown): TimeRange[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((r: any) => ({ start: str(r?.start, 5), end: str(r?.end, 5) }))
    .filter((r) => HHMM.test(r.start) && HHMM.test(r.end) && toMin(r.start) < toMin(r.end))
    .sort((a, b) => toMin(a.start) - toMin(b.start))
    .slice(0, 6);
}

// Validates what the panel sends. Returns an error message for the person, or the clean settings.
export function cleanBlock(b: any): AgendaBlock | null {
  const time = /^([01]\d|2[0-3]):[0-5]\d$/;
  const start = String(b?.start || '');
  const end = String(b?.end || '');
  if (!DATE.test(String(b?.date || '')) || !time.test(start) || !time.test(end) || end <= start) return null;
  return { id: id(b?.id, 'blk'), staffId: str(b?.staffId, 60), date: String(b.date), start, end, reason: str(b?.reason, 80) };
}

export function cleanAgenda(input: any): AgendaSettings | string {
  const services: AgendaService[] = (Array.isArray(input?.services) ? input.services : []).slice(0, 60).map((s: any) => ({
    id: id(s?.id, 'srv'),
    name: str(s?.name, 80),
    durationMin: int(s?.durationMin, 5, 600, 30),
    price: Math.max(0, Math.round(Number(s?.price) || 0)),
    description: str(s?.description, 300) || undefined,
    category: str(s?.category, 40) || undefined,
    photo: image(s?.photo) || undefined,
    active: s?.active !== false,
    returnAfterDays: int(s?.returnAfterDays, 0, 365, 0) || undefined,
  }));
  if (services.some((s) => !s.name)) return 'Cada servicio necesita un nombre.';
  const serviceIds = new Set(services.map((s) => s.id));
  const staff: AgendaStaff[] = (Array.isArray(input?.staff) ? input.staff : []).slice(0, 40).map((p: any) => {
    const schedule: Record<string, TimeRange[]> = {};
    for (let d = 0; d < 7; d++) {
      const r = cleanRanges(p?.schedule?.[String(d)]);
      if (r.length) schedule[String(d)] = r;
    }
    return {
      id: id(p?.id, 'stf'),
      name: str(p?.name, 60),
      role: str(p?.role, 60) || undefined,
      photo: image(p?.photo) || undefined,
      serviceIds: (Array.isArray(p?.serviceIds) ? p.serviceIds : []).map(String).filter((x: string) => serviceIds.has(x)),
      schedule,
      daysOff: (Array.isArray(p?.daysOff) ? p.daysOff : []).map(String).filter((x: string) => DATE.test(x)).slice(0, 200),
      active: p?.active !== false,
      userId: str(p?.userId, 60) || undefined,
    };
  });
  if (staff.some((p) => !p.name)) return 'Cada profesional necesita un nombre.';
  if (input?.loyalty?.enabled && !str(input.loyalty.reward, 60)) return 'Escribe qué gana el cliente frecuente.';
  if (input?.bookingEnabled && slugify(str(input?.bookingSlug, 60)).length < 3) return 'Elige la dirección de tu página de reservas (mínimo 3 letras).';
  const tz = str(input?.timezone, 60) || DEFAULT_AGENDA.timezone;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
  } catch {
    return 'Zona horaria inválida.';
  }
  return {
    businessType: input?.businessType === 'appointments' ? 'appointments' : 'store',
    timezone: tz,
    address: str(input?.address, 300),
    policies: str(input?.policies, 2000),
    slotStepMin: [10, 15, 20, 30, 60].includes(Number(input?.slotStepMin)) ? Number(input.slotStepMin) : DEFAULT_AGENDA.slotStepMin,
    minNoticeMin: int(input?.minNoticeMin, 0, 7 * 1440, DEFAULT_AGENDA.minNoticeMin),
    maxDaysAhead: int(input?.maxDaysAhead, 1, 180, DEFAULT_AGENDA.maxDaysAhead),
    reminder24h: input?.reminder24h !== false,
    reminder2h: input?.reminder2h !== false,
    reminderTemplate: str(input?.reminderTemplate, 120).replace(/[^a-z0-9_]/g, '') || DEFAULT_AGENDA.reminderTemplate,
    templateLang: str(input?.templateLang, 10) || 'es',
    services,
    staff,
    bookingEnabled: Boolean(input?.bookingEnabled),
    bookingSlug: slugify(str(input?.bookingSlug, 60)),
    bookingTitle: str(input?.bookingTitle, 80),
    bookingIntro: str(input?.bookingIntro, 200),
    bookingColor: /^#[0-9a-f]{6}$/i.test(String(input?.bookingColor || '')) ? String(input.bookingColor) : DEFAULT_AGENDA.bookingColor,
    bookingLook: lookOf(input?.bookingLook).id,
    bookingHeader: ['cover', 'center', 'hero'].includes(input?.bookingHeader) ? input.bookingHeader : '',
    bookingList: ['list', 'cards'].includes(input?.bookingList) ? input.bookingList : '',
    bookingCover: image(input?.bookingCover),
    bookingLogo: image(input?.bookingLogo),
    bookingPhotos: (Array.isArray(input?.bookingPhotos) ? input.bookingPhotos : []).map(image).filter(Boolean).slice(0, 8),
    bookingInstagram: instagramUser(input?.bookingInstagram),
    selfManage: input?.selfManage !== false,
    cancelNoticeMin: int(input?.cancelNoticeMin, 0, 7 * 1440, DEFAULT_AGENDA.cancelNoticeMin),
    bufferMin: int(input?.bufferMin, 0, 120, 0),
    closedDays: Array.from(new Set<string>((Array.isArray(input?.closedDays) ? input.closedDays : []).map(String).filter((x: string) => DATE.test(x)))).sort().slice(-200),
    blocks: (Array.isArray(input?.blocks) ? input.blocks : []).map(cleanBlock).filter((b: AgendaBlock | null): b is AgendaBlock => Boolean(b && (!b.staffId || staff.some((p) => p.id === b.staffId)))).slice(-1000),
    bookingShowPrices: input?.bookingShowPrices !== false,
    bookingShowReviews: input?.bookingShowReviews !== false,
    askReview: Boolean(input?.askReview),
    comeBackEnabled: Boolean(input?.comeBackEnabled),
    comeBackTemplate: str(input?.comeBackTemplate, 120).replace(/[^a-z0-9_]/g, '') || DEFAULT_AGENDA.comeBackTemplate,
    loyalty: {
      enabled: Boolean(input?.loyalty?.enabled),
      every: int(input?.loyalty?.every, 2, 50, 10),
      reward: str(input?.loyalty?.reward, 60),
      discount: int(input?.loyalty?.discount, 1, 100, 100),
      from: DATE.test(String(input?.loyalty?.from || '')) ? String(input.loyalty.from) : '',
      tell: input?.loyalty?.tell !== false,
    },
  };
}

// "@barberia", "instagram.com/barberia/" → "barberia"
export function instagramUser(v: unknown): string {
  const m = /^(?:https?:\/\/)?(?:www\.)?(?:instagram\.com\/)?@?([A-Za-z0-9._]{1,30})(?:[/?].*)?$/.exec(String(v ?? '').trim());
  return m ? m[1] : '';
}

// "Barbería El Parche" → "barberia-el-parche"
export function slugify(v: string): string {
  return v
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

// ---------- time zones ----------

const offsetFormats = new Map<string, Intl.DateTimeFormat>(); // building one is slow, and a month of slots needs thousands

// Minutes the zone is ahead of UTC at that instant (Bogotá = -300).
function tzOffsetMin(date: Date, timeZone: string): number {
  let f = offsetFormats.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    offsetFormats.set(timeZone, f);
  }
  const p = f.formatToParts(date);
  const g = (t: string) => Number(p.find((x) => x.type === t)?.value);
  const asUtc = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') === 24 ? 0 : g('hour'), g('minute'), g('second'));
  return Math.round((asUtc - date.getTime()) / 60000);
}

// "2026-11-04" + "15:30" in the store's zone → the exact instant.
export function zonedToUtc(date: string, hhmm: string, timeZone: string): Date {
  const guess = new Date(`${date}T${hhmm}:00Z`);
  const off = tzOffsetMin(guess, timeZone);
  const first = new Date(guess.getTime() - off * 60000);
  const off2 = tzOffsetMin(first, timeZone); // daylight-saving edge
  return off2 === off ? first : new Date(guess.getTime() - off2 * 60000);
}

// The store's local date ("2026-11-04"), weekday (0 = domingo) and "HH:MM" for an instant.
export function localParts(d: Date, timeZone: string) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)?.value || '';
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' }).format(d));
  return { date: `${g('year')}-${g('month')}-${g('day')}`, weekday: wd, hhmm: `${g('hour')}:${g('minute')}` };
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// "martes 4 de noviembre, 3:30 p. m."
export function formatWhen(iso: string, timeZone: string): string {
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat('es-CO', { timeZone, weekday: 'long', day: 'numeric', month: 'long' }).format(d);
  const time = new Intl.DateTimeFormat('es-CO', { timeZone, hour: 'numeric', minute: '2-digit', hour12: true }).format(d);
  return `${day}, ${time}`;
}

// "15:30" → "3:30 p. m."
export function time12(hhmm: string): string {
  const h = Number(hhmm.slice(0, 2));
  return `${h % 12 || 12}:${hhmm.slice(3, 5)} ${h < 12 ? 'a. m.' : 'p. m.'}`;
}

// ---------- what the booking page shows (no customer data) ----------

export interface BookingInfo {
  business: {
    name: string;
    intro: string;
    address: string;
    policies: string;
    whatsapp: string | null;
    instagram: string;
    color: string;
    look: LookId;
    header: HeaderId;
    list: ListId;
    cover: string;
    logo: string;
    photos: string[];
    showPrices: boolean;
    timezone: string;
    maxDaysAhead: number;
    hours: Record<string, TimeRange[]>; // when someone attends, by weekday
    closedDates: string[]; // days nobody attends
    selfManage: boolean;
    cancelNoticeMin: number;
    loyalty: string; // "Cada 10 visitas: Corte gratis"
  };
  services: { id: string; name: string; durationMin: number; price: number; description: string; category: string; photo: string }[];
  staff: { id: string; name: string; role: string; photo: string; serviceIds: string[] }[];
  reviews: PublicReviews | null;
}

export function bookingInfo(a: AgendaSettings, storeName: string, whatsapp: string | null, reviewed: Appointment[] = []): BookingInfo {
  const staff = a.staff.filter((p) => p.active);
  const today = localParts(new Date(), a.timezone).date;
  const hours: Record<string, TimeRange[]> = {};
  for (let d = 0; d < 7; d++) {
    const all = staff.flatMap((p) => p.schedule[String(d)] || []).sort((x, y) => toMin(x.start) - toMin(y.start));
    const merged: TimeRange[] = [];
    for (const r of all) {
      const last = merged[merged.length - 1];
      if (last && toMin(r.start) <= toMin(last.end)) last.end = toMin(r.end) > toMin(last.end) ? r.end : last.end;
      else merged.push({ ...r });
    }
    if (merged.length) hours[String(d)] = merged;
  }
  return {
    business: {
      name: a.bookingTitle || storeName || 'Reserva tu cita',
      intro: a.bookingIntro,
      address: a.address,
      policies: a.policies,
      whatsapp,
      instagram: a.bookingInstagram,
      color: a.bookingColor,
      look: a.bookingLook || 'simple',
      header: a.bookingHeader || lookOf(a.bookingLook).header,
      list: a.bookingList || lookOf(a.bookingLook).list,
      cover: a.bookingCover,
      logo: a.bookingLogo,
      photos: a.bookingPhotos,
      showPrices: a.bookingShowPrices,
      timezone: a.timezone,
      maxDaysAhead: a.maxDaysAhead,
      hours,
      closedDates: Array.from(new Set([...a.closedDays.filter((d) => d >= today), ...(staff[0]?.daysOff || []).filter((d) => d >= today && staff.every((p) => p.daysOff.includes(d)))])),
      selfManage: a.selfManage,
      cancelNoticeMin: a.cancelNoticeMin,
      loyalty: a.loyalty.enabled ? `Cada ${a.loyalty.every} visitas: ${a.loyalty.reward}` : '',
    },
    services: a.services.filter((s) => s.active).map((s) => ({ id: s.id, name: s.name, durationMin: s.durationMin, price: s.price, description: s.description || '', category: s.category || '', photo: s.photo || '' })),
    staff: staff.map((p) => ({ id: p.id, name: p.name, role: p.role || '', photo: p.photo || '', serviceIds: p.serviceIds })),
    reviews: publicReviews(a, reviewed),
  };
}

// ---------- free slots ----------

export interface Slot {
  start: string; // ISO
  end: string;
  staffId: string;
  time: string; // local "HH:MM"
}

export const staffForService = (a: AgendaSettings, serviceId: string) =>
  a.staff.filter((p) => p.active && (!p.serviceIds.length || p.serviceIds.includes(serviceId)));

// Free start times on one local date for a service (optionally one professional). With several professionals,
// each time shows once, with the first one free at that time.
export function freeSlots(
  a: AgendaSettings,
  serviceId: string,
  date: string,
  busy: { staffId: string; start: string; end: string }[],
  opts: { staffId?: string; now?: Date; panel?: boolean } = {}, // panel: the team books without minimum notice, up to a year ahead
): Slot[] {
  const service = a.services.find((s) => s.id === serviceId && s.active);
  if (!service) return [];
  const now = opts.now || new Date();
  const earliest = now.getTime() + (opts.panel ? 0 : a.minNoticeMin * 60000);
  const today = localParts(now, a.timezone).date;
  if (date < today || date > addDays(today, opts.panel ? 365 : a.maxDaysAhead) || a.closedDays.includes(date)) return [];
  const gap = a.bufferMin * 60000;
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  const people = staffForService(a, serviceId).filter((p) => !opts.staffId || p.id === opts.staffId);
  const byTime = new Map<string, Slot>();
  for (const p of people) {
    if (p.daysOff.includes(date)) continue;
    const mine = busy.filter((b) => b.staffId === p.id).map((b) => [new Date(b.start).getTime(), new Date(b.end).getTime()]);
    const blocked = a.blocks.filter((b) => b.date === date && (!b.staffId || b.staffId === p.id)).map((b) => [toMin(b.start), toMin(b.end)]);
    for (const r of p.schedule[String(weekday)] || []) {
      for (let m = toMin(r.start); m + service.durationMin <= toMin(r.end); m += a.slotStepMin) {
        const time = fromMin(m);
        if (byTime.has(time)) continue;
        const s = zonedToUtc(date, time, a.timezone).getTime();
        const e = s + service.durationMin * 60000;
        if (s < earliest) continue;
        if (blocked.some(([bs, be]) => m < be && m + service.durationMin > bs)) continue;
        if (mine.some(([bs, be]) => s < be + gap && e + gap > bs)) continue;
        byTime.set(time, { start: new Date(s).toISOString(), end: new Date(e).toISOString(), staffId: p.id, time });
      }
    }
  }
  return Array.from(byTime.values()).sort((x, y) => x.start.localeCompare(y.start));
}

// ---------- frequent customers ----------

export interface LoyaltyCard {
  visits: number; // toward the next reward
  every: number;
  available: number; // rewards won and not used
  reward: string;
}

// The card comes from one customer's appointments, nothing is stored: attended ones add a visit, and one with a reward
// takes away what it cost instead. A cancelled appointment gives its reward back.
export function loyaltyCard(l: Loyalty, tz: string, appts: Appointment[]): LoyaltyCard {
  let points = 0;
  for (const x of appts) {
    if (l.from && localParts(new Date(x.start), tz).date < l.from) continue;
    if (x.reward) points -= x.status === 'cancelled' || x.status === 'no_show' ? 0 : x.reward.cost;
    else if (x.status === 'completed') points++;
  }
  points = Math.max(0, points);
  return { visits: points % l.every, every: l.every, available: Math.floor(points / l.every), reward: l.reward };
}

// What an appointment brings in, with its reward taken off.
export const chargedFor = (a: AgendaSettings, x: Appointment) => ((a.services.find((s) => s.id === x.serviceId)?.price || 0) * (100 - (x.reward?.discount || 0))) / 100;

// ---------- without an appointment ----------

// When a professional can take someone who has just come in: now (to the last five minutes) or their first gap today
// where the service fits. Doesn't use the grid of freeSlots(): the customer is already here.
export function walkInStart(a: AgendaSettings, serviceId: string, staffId: string, busy: { staffId: string; start: string; end: string }[], now: Date): string | null {
  const service = a.services.find((s) => s.id === serviceId && s.active);
  const p = staffForService(a, serviceId).find((x) => x.id === staffId);
  if (!service || !p) return null;
  const { date, hhmm } = localParts(now, a.timezone);
  const midnight = zonedToUtc(date, '00:00', a.timezone).getTime();
  const min = (iso: string) => (new Date(iso).getTime() - midnight) / MIN_MS;
  const taken = [
    ...busy.filter((b) => b.staffId === staffId).map((b) => [min(b.start) - a.bufferMin, min(b.end) + a.bufferMin]),
    ...a.blocks.filter((b) => b.date === date && (!b.staffId || b.staffId === staffId)).map((b) => [toMin(b.start), toMin(b.end)]),
  ].sort((x, y) => x[0] - y[0]);
  for (const r of workRanges(a, p, date)) {
    let at = Math.max(Math.floor(toMin(hhmm) / 5) * 5, toMin(r.start));
    for (const [s, e] of taken) if (at + service.durationMin > s && at < e) at = Math.ceil(e / 5) * 5;
    if (at + service.durationMin <= toMin(r.end)) return zonedToUtc(date, fromMin(at), a.timezone).toISOString();
  }
  return null;
}

// ---------- "Voy atrasado" ----------

const MIN_MS = 60000;
const live = (x: Appointment) => x.status === 'pending' || x.status === 'confirmed';
const workRanges = (a: AgendaSettings, p: AgendaStaff, date: string) =>
  a.closedDays.includes(date) || p.daysOff.includes(date) ? [] : p.schedule[String(new Date(`${date}T12:00:00Z`).getUTCDay())] || [];

export interface DelayMove {
  id: string;
  name: string;
  from: string; // ISO
  to: string;
  end: string; // the new end
  note?: string; // "Termina después de tu hora de salida"
}
export interface DelayPlan {
  now: string;
  current: { id: string; name: string; until: string } | null; // with the customer until then
  ended: string; // name of someone whose time is over but isn't closed: are they still in the chair?
  moves: DelayMove[];
}

// What a delay does to a professional's day. The customer being served ends `minutes` later than planned; with nobody
// in the chair, the next one starts `minutes` later. The rest move only as much as they would overlap, so a free gap
// absorbs the delay. Lunch and closing time don't stop anybody: they come as a note and the professional decides.
export function planDelay(a: AgendaSettings, staffId: string, minutes: number, appts: Appointment[], now: Date, still = true): DelayPlan {
  const t = now.getTime();
  const ms = (iso: string) => new Date(iso).getTime();
  const date = localParts(now, a.timezone).date;
  const day = appts.filter((x) => x.staffId === staffId && live(x) && localParts(new Date(x.start), a.timezone).date === date).sort((x, y) => x.start.localeCompare(y.start));
  const started = day.filter((x) => ms(x.start) <= t).pop();
  const inTime = started && ms(started.end) > t;
  const ended = started && !inTime && t - ms(started.end) <= 2 * 60 * MIN_MS ? started : undefined;
  const current = inTime ? started : ended && still ? ended : undefined;
  const rest = day.filter((x) => ms(x.start) > t);

  // Past their time, the minutes count from now (on the next multiple of five).
  const until = current ? (inTime ? ms(current.end) : Math.ceil(t / (5 * MIN_MS)) * 5 * MIN_MS) + minutes * MIN_MS : 0;
  let oldEnd = current ? ms(current.end) : 0;
  let newEnd = current ? until : rest.length ? ms(rest[0].start) + minutes * MIN_MS : 0;
  const p = a.staff.find((x) => x.id === staffId);
  const ranges = p ? workRanges(a, p, date).map((r) => [toMin(r.start), toMin(r.end)]) : [];
  const closing = Math.max(0, ...ranges.map((r) => r[1]));
  const blocks = a.blocks.filter((b) => b.date === date && (!b.staffId || b.staffId === staffId));
  const note = (start: number, end: number) => {
    const s = toMin(localParts(new Date(start), a.timezone).hhmm);
    const e = s + (end - start) / MIN_MS;
    if (closing && e > closing) return `Termina después de la hora de salida (${time12(fromMin(closing))})`;
    const block = blocks.find((b) => s < toMin(b.end) && e > toMin(b.start));
    if (block) return `Se cruza con ${block.reason ? `«${block.reason}»` : 'un horario bloqueado'}`;
    return ranges.length && !ranges.some((r) => s >= r[0] && e <= r[1]) ? 'Se cruza con el descanso' : undefined;
  };

  const moves: DelayMove[] = [];
  for (const x of rest) {
    const start = ms(x.start);
    // The time between appointments is kept, unless they were already closer than that.
    const gap = current || moves.length ? Math.min(a.bufferMin * MIN_MS, Math.max(0, start - oldEnd)) : 0;
    const to = Math.max(start, newEnd + gap);
    if (to === start) break;
    const end = to + ms(x.end) - start;
    moves.push({ id: x.id, name: x.customerName, from: x.start, to: new Date(to).toISOString(), end: new Date(end).toISOString(), note: note(to, end) });
    oldEnd = ms(x.end);
    newEnd = end;
  }
  return {
    now: now.toISOString(),
    current: current ? { id: current.id, name: current.customerName, until: new Date(until).toISOString() } : null,
    ended: ended?.customerName || '',
    moves,
  };
}

// The professional's day from now on: who is in the chair, who is next and the free time left (15 minutes or more).
export function dayAhead(a: AgendaSettings, staffId: string, appts: Appointment[], now: Date) {
  const { date, hhmm } = localParts(now, a.timezone);
  const from = toMin(hhmm);
  const min = (iso: string) => toMin(localParts(new Date(iso), a.timezone).hhmm);
  const day = appts.filter((x) => x.staffId === staffId && live(x) && localParts(new Date(x.start), a.timezone).date === date).sort((x, y) => x.start.localeCompare(y.start));
  const current = day.filter((x) => new Date(x.start) <= now && new Date(x.end) > now).pop() || null;
  const next = day.filter((x) => new Date(x.start) > now);
  const p = a.staff.find((x) => x.id === staffId);
  const busy = [
    ...day.map((x) => [min(x.start), min(x.start) + (new Date(x.end).getTime() - new Date(x.start).getTime()) / MIN_MS]),
    ...a.blocks.filter((b) => b.date === date && (!b.staffId || b.staffId === staffId)).map((b) => [toMin(b.start), toMin(b.end)]),
  ].sort((x, y) => x[0] - y[0]);
  const free: { start: string; end: string }[] = [];
  for (const r of p ? workRanges(a, p, date) : []) {
    let at = Math.max(from, toMin(r.start));
    for (const [s, e] of [...busy, [toMin(r.end), toMin(r.end)]]) {
      const stop = Math.min(s, toMin(r.end));
      if (stop - at >= 15) free.push({ start: fromMin(at), end: fromMin(stop) });
      at = Math.max(at, e);
    }
  }
  return { current, next: next[0] || null, left: next.length, free };
}

// ---------- Colombian public holidays ----------

// Those of one year, by law: fixed ones, those that move to the next Monday, and those that depend on Easter.
export function colombiaHolidays(year: number): { date: string; name: string }[] {
  const at = (m: number, d: number) => `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const monday = (date: string) => addDays(date, (8 - new Date(`${date}T12:00:00Z`).getUTCDay()) % 7);
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  const easter = at(Math.floor(n / 31), (n % 31) + 1);
  return [
    { date: at(1, 1), name: 'Año Nuevo' },
    { date: monday(at(1, 6)), name: 'Reyes Magos' },
    { date: monday(at(3, 19)), name: 'San José' },
    { date: addDays(easter, -3), name: 'Jueves Santo' },
    { date: addDays(easter, -2), name: 'Viernes Santo' },
    { date: at(5, 1), name: 'Día del Trabajo' },
    { date: addDays(easter, 43), name: 'Ascensión' },
    { date: addDays(easter, 64), name: 'Corpus Christi' },
    { date: addDays(easter, 71), name: 'Sagrado Corazón' },
    { date: monday(at(6, 29)), name: 'San Pedro y San Pablo' },
    { date: at(7, 20), name: 'Independencia' },
    { date: at(8, 7), name: 'Batalla de Boyacá' },
    { date: monday(at(8, 15)), name: 'Asunción' },
    { date: monday(at(10, 12)), name: 'Día de la Raza' },
    { date: monday(at(11, 1)), name: 'Todos los Santos' },
    { date: monday(at(11, 11)), name: 'Independencia de Cartagena' },
    { date: at(12, 8), name: 'Inmaculada Concepción' },
    { date: at(12, 25), name: 'Navidad' },
  ].sort((x, y) => x.date.localeCompare(y.date));
}
