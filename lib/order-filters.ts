// Pedidos: filters, status tabs and the summary above the table.
import { isShipPlace, shipPlace, type ShipPlace } from '@/lib/ship-place';
import { isVoidStatus, type OrderItem, type OrderStatus } from '@/lib/types';

export type DateRange = 'all' | 'today' | 'yesterday' | '7d' | '30d' | 'month' | 'lastMonth' | 'custom';
export type StatusTab = 'all' | 'pending' | 'review' | 'unanswered' | 'confirmed' | 'shipped' | 'admitted' | 'delivered' | 'returned' | 'cancelled' | 'duplicate' | 'no_coverage';
export type WaFilter = '' | 'sent' | 'failed' | 'waiting' | 'confirmed_wa' | 'none';
export type Origin = 'shopify' | 'shopify_cart' | 'landing' | 'whatsapp_bot' | 'manual';
export type OriginFilter = '' | Origin;

// Where an order came from: a Shopify order is not the same as a Shopify abandoned cart recovered by WhatsApp.
export const ORIGIN_LABEL: Record<Origin, string> = {
  shopify: 'Pedido de Shopify',
  shopify_cart: 'Carrito abandonado',
  landing: 'Landing',
  whatsapp_bot: 'Asistente WhatsApp',
  manual: 'Creado a mano',
};
export const orderOrigin = (o: Pick<OrderItem, 'source'>): Origin => (o.source && o.source in ORIGIN_LABEL ? o.source : 'landing');

export interface OrderFilters {
  date: DateRange;
  from: string; // yyyy-mm-dd (custom range)
  to: string;
  status: StatusTab;
  landing: string; // landing id
  place: string; // "city|department" or "|department"
  wa: WaFilter;
  utm: string; // utmCampaign, "(sin campaña)" for none
  noGuide: boolean;
  ship: '' | ShipPlace; // where the package is; applied after the status tab, like it (matchesShip)
  noDropi: boolean; // confirmed orders not yet in Dropi
  origin: OriginFilter;
  risk: boolean; // may come back (lib/risk.ts); the page applies it, it needs the whole history
}

export const EMPTY_FILTERS: OrderFilters = { date: 'all', from: '', to: '', status: 'all', landing: '', place: '', wa: '', utm: '', noGuide: false, ship: '', noDropi: false, origin: '', risk: false };

export const DATE_LABEL: Record<DateRange, string> = {
  all: 'Todas las fechas',
  today: 'Hoy',
  yesterday: 'Ayer',
  '7d': 'Últimos 7 días',
  '30d': 'Últimos 30 días',
  month: 'Este mes',
  lastMonth: 'Mes pasado',
  custom: 'Rango personalizado',
};

export const STATUS_TABS: { id: StatusTab; label: string; statuses: OrderStatus[] }[] = [
  { id: 'all', label: 'Todos', statuses: [] },
  { id: 'pending', label: 'Pendientes', statuses: ['pending_call', 'retry_scheduled', 'calling'] },
  { id: 'review', label: 'Por revisar', statuses: ['needs_review'] },
  { id: 'unanswered', label: 'No contesta', statuses: ['unanswered'] },
  { id: 'confirmed', label: 'Confirmados', statuses: ['confirmed_by_voice'] },
  { id: 'shipped', label: 'Enviados', statuses: ['shipped'] },
  { id: 'admitted', label: 'Admitidos', statuses: ['admitted'] },
  { id: 'delivered', label: 'Entregados', statuses: ['delivered'] },
  { id: 'returned', label: 'Devueltos', statuses: ['returned'] },
  { id: 'cancelled', label: 'Cancelados', statuses: ['cancelled'] },
  { id: 'duplicate', label: 'Duplicados', statuses: ['duplicate'] },
  { id: 'no_coverage', label: 'Fuera de cobertura', statuses: ['no_coverage'] },
];

export const WA_LABEL: Record<Exclude<WaFilter, ''>, string> = {
  sent: 'Plantilla enviada',
  failed: 'Plantilla falló',
  waiting: 'Esperando que escriba',
  confirmed_wa: 'Confirmó por WhatsApp',
  none: 'Sin WhatsApp',
};

export const NO_CAMPAIGN = '(sin campaña)';
const PENDING: OrderStatus[] = ['pending_call', 'retry_scheduled', 'needs_review', 'unanswered', 'calling'];

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const parseDay = (s: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
};

// [from, to) in the browser's local time; null = no limit.
export function dateBounds(f: Pick<OrderFilters, 'date' | 'from' | 'to'>, now = new Date()): [Date | null, Date | null] {
  const today = startOfDay(now);
  switch (f.date) {
    case 'today':
      return [today, addDays(today, 1)];
    case 'yesterday':
      return [addDays(today, -1), today];
    case '7d':
      return [addDays(today, -6), addDays(today, 1)];
    case '30d':
      return [addDays(today, -29), addDays(today, 1)];
    case 'month':
      return [new Date(today.getFullYear(), today.getMonth(), 1), addDays(today, 1)];
    case 'lastMonth':
      return [new Date(today.getFullYear(), today.getMonth() - 1, 1), new Date(today.getFullYear(), today.getMonth(), 1)];
    case 'custom': {
      const a = parseDay(f.from);
      const b = parseDay(f.to);
      return [a, b ? addDays(b, 1) : null];
    }
    default:
      return [null, null];
  }
}

export const placeKey = (o: OrderItem) => `${(o.city || '').trim()}|${(o.department || '').trim()}`;
const norm = (s: string) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

function waState(o: OrderItem): Exclude<WaFilter, ''> {
  if (o.confirmedVia === 'whatsapp') return 'confirmed_wa';
  if (o.waFallbackAt && !o.whatsapp && PENDING.includes(o.status)) return 'waiting';
  if (o.whatsapp) return o.whatsapp.ok ? 'sent' : 'failed';
  return 'none';
}

export function matchesWa(o: OrderItem, wa: WaFilter) {
  if (!wa) return true;
  if (wa === 'sent') return Boolean(o.whatsapp?.ok); // a template went out (whatever happened next)
  return waState(o) === wa;
}

// Everything except the status tab (so the tab counts reflect the other filters).
export function matchesBase(o: OrderItem, f: OrderFilters, search: string, bounds: [Date | null, Date | null]) {
  const t = new Date(o.createdAt).getTime();
  if (bounds[0] && t < bounds[0].getTime()) return false;
  if (bounds[1] && t >= bounds[1].getTime()) return false;
  if (f.landing && o.landingPageId !== f.landing) return false;
  if (f.place) {
    const [city, dep] = f.place.split('|');
    if (city ? placeKey(o) !== f.place : (o.department || '').trim() !== dep) return false;
  }
  if (!matchesWa(o, f.wa)) return false;
  if (f.origin && orderOrigin(o) !== f.origin) return false;
  if (f.utm && (o.utmCampaign || NO_CAMPAIGN) !== f.utm) return false;
  if (f.noGuide && (o.trackingNumber || !['confirmed_by_voice', 'shipped', 'admitted'].includes(o.status))) return false;
  if (f.noDropi && (o.inDropi || o.dropi?.orderId || o.status !== 'confirmed_by_voice')) return false;
  const q = norm(search.trim());
  if (q) {
    const hay = [o.orderNumber, o.customerName, o.city, o.department, o.address, o.productName, o.trackingNumber || ''].map(norm);
    if (!hay.some((h) => h.includes(q)) && !(o.phone || '').replace(/\D/g, '').includes(q.replace(/\D/g, '') || '\u0000')) return false;
  }
  return true;
}

export const inTab = (o: OrderItem, tab: StatusTab) => tab === 'all' || (STATUS_TABS.find((t) => t.id === tab)?.statuses || []).includes(o.status);

export const matchesShip = (o: OrderItem, ship: OrderFilters['ship']) => !ship || shipPlace(o)?.id === ship;

const CONFIRMED: OrderStatus[] = ['confirmed_by_voice', 'shipped', 'admitted', 'delivered', 'returned'];
export const isConfirmedStatus = (s: OrderStatus) => CONFIRMED.includes(s);

// The one confirmation rate of Konnexa (Pedidos, Analíticas, Inicio, Rentabilidad, MCP): over orders already decided
// (confirmed or void), so new pending orders don't drag it down. null = nothing decided yet.
export function confirmationRate(list: Pick<OrderItem, 'status'>[]): number | null {
  const yes = list.filter((o) => isConfirmedStatus(o.status)).length;
  const no = list.filter((o) => isVoidStatus(o.status)).length;
  return yes + no ? yes / (yes + no) : null;
}

export function summarize(list: OrderItem[]) {
  const total = list.length;
  const cancelled = list.filter((o) => isVoidStatus(o.status)).length;
  const confirmed = list.filter((o) => isConfirmedStatus(o.status)).length;
  const delivered = list.filter((o) => o.status === 'delivered');
  const pending = list.filter((o) => PENDING.includes(o.status)).length;
  return {
    total,
    value: list.filter((o) => !isVoidStatus(o.status)).reduce((n, o) => n + (o.totalAmount || 0), 0),
    deliveredValue: delivered.reduce((n, o) => n + (o.totalAmount || 0), 0),
    delivered: delivered.length,
    pending,
    confirmed,
    cancelled,
    confirmRate: confirmationRate(list),
    cancelRate: confirmed + cancelled ? cancelled / (confirmed + cancelled) : null,
  };
}

export function activeFilterCount(f: OrderFilters) {
  return (f.date !== 'all' ? 1 : 0) + (f.landing ? 1 : 0) + (f.place ? 1 : 0) + (f.wa ? 1 : 0) + (f.utm ? 1 : 0) + (f.noGuide ? 1 : 0) + (f.ship ? 1 : 0) + (f.noDropi ? 1 : 0) + (f.origin ? 1 : 0) + (f.risk ? 1 : 0);
}

export function cleanSavedFilters(raw: unknown): OrderFilters {
  const r = (raw || {}) as Partial<OrderFilters>;
  const f = { ...EMPTY_FILTERS };
  if (r.date && r.date in DATE_LABEL) f.date = r.date;
  if (typeof r.from === 'string') f.from = r.from;
  if (typeof r.to === 'string') f.to = r.to;
  if (r.status && STATUS_TABS.some((t) => t.id === r.status)) f.status = r.status;
  if (typeof r.landing === 'string') f.landing = r.landing;
  if (typeof r.place === 'string') f.place = r.place;
  if (r.wa && r.wa in WA_LABEL) f.wa = r.wa;
  if (typeof r.utm === 'string') f.utm = r.utm;
  f.noGuide = Boolean(r.noGuide);
  if (isShipPlace(r.ship)) f.ship = r.ship;
  f.noDropi = Boolean(r.noDropi);
  f.risk = Boolean(r.risk);
  if (r.origin && r.origin in ORIGIN_LABEL) f.origin = r.origin;
  return f;
}
