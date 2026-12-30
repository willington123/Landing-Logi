// "Riesgo de devolución": before an order leaves, what in the store's own history or in the order itself suggests it
// may come back. Only a warning for the team: it never stops or cancels anything. Each reason is a fact they can check.
import { CO_DEPARTMENTS } from '@/lib/co-departments';
import { plainText } from '@/lib/global-search';
import type { OrderItem, OrderStatus } from '@/lib/types';

export type RiskId = 'change' | 'returned' | 'cancelled' | 'address' | 'city' | 'hand';
export interface RiskReason {
  id: RiskId;
  text: string;
  points: number;
}
export interface Risk {
  level: 'high' | 'some';
  reasons: RiskReason[];
}

const MIN_POINTS = 2; // a weak sign alone (one old cancellation, confirmed by hand) isn't worth a warning
const HIGH_POINTS = 4;
const CITY_MIN = 10; // finished orders before a city's rate means something
const CITY_RATE = 0.3;
const CITY_TIMES = 1.5; // and clearly worse than the store's own rate
export const BEFORE_LEAVING: OrderStatus[] = ['pending_call', 'retry_scheduled', 'calling', 'needs_review', 'unanswered', 'confirmed_by_voice'];

export const riskKey = (o: Pick<OrderItem, 'id' | '_org'>) => `${o._org || ''}|${o.id}`;
export const beforeLeaving = (o: Pick<OrderItem, 'status' | 'trackingNumber'>) => BEFORE_LEAVING.includes(o.status) && !o.trackingNumber;

export const phoneKey = (phone?: string) => {
  const d = (phone || '').replace(/\D/g, '').slice(-10);
  return d.length >= 7 && !/^(\d)\1+$/.test(d) ? d : '';
};
// The customer asked in the chat for something a person has to change (quantity, product…) and nobody has done it yet.
export const pendingChange = (o: Pick<OrderItem, 'askedChange' | 'riskReviewed'>) => {
  const c = o.askedChange;
  return c?.text && !(o.riskReviewed?.reasons.includes('change') && o.riskReviewed.at >= c.at) ? c.text : null;
};
const words = (t?: string) => plainText(t || '').replace(/[^a-z0-9]+/g, ' ').trim();
export const cityKey = (o: Pick<OrderItem, 'city'>) => words(o.city).replace(/ d ?c$/, '');
const DEPARTMENTS = new Set([...CO_DEPARTMENTS.map(words), 'bogota', 'valle', 'guajira']);

// What the address clearly lacks (null = nothing evident). Picking it up at the carrier's office needs no number.
export function addressGap(o: Pick<OrderItem, 'address' | 'department'>): string | null {
  const a = words(o.address);
  const numbers = (a.match(/\d+/g) || []).length;
  if (!a) return 'No tiene dirección';
  if (numbers >= 2 || /\b(oficina|reclam\w*|recog\w*)\b/.test(a)) return null;
  if (!numbers) return /\b(vereda|finca|corregimiento|caserio|parcela)\b/.test(a) ? 'Dirección rural: confirma un punto de referencia' : 'La dirección no tiene número';
  // "Calle 45" and nothing else: in Colombia the house number is missing.
  if (DEPARTMENTS.has(words(o.department)) && /^(calle|cll?|carrera|cra|cr|kra?|avenida|av|diagonal|diag|dg|transversal|transv|tv)\b/.test(a)) return 'La dirección parece incompleta: falta el número de la casa';
  return null;
}

export interface Past {
  returned: number;
  delivered: number;
  cancelled: number;
}
// How a big store's finished orders ended, added up by the server: its panel doesn't hold them all.
export interface RiskHistory {
  customers: Record<string, Past>; // by phoneKey
  cities: Record<string, Past>; // by cityKey
  store: Past;
}
export const addPast = (m: Map<string, Past>, key: string, s: OrderStatus) => {
  if (!key) return;
  const p = m.get(key) || { returned: 0, delivered: 0, cancelled: 0 };
  if (s === 'returned' || s === 'delivered' || s === 'cancelled') p[s]++;
  m.set(key, p);
};
const finished = (p: Past) => p.returned + p.delivered;
const times = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

// The orders at risk, by riskKey. Each store is judged with its own history: the one given for it (by _org, '' = this
// one), or else the orders themselves.
export function orderRisks(orders: OrderItem[], history: Record<string, RiskHistory> = {}): Map<string, Risk> {
  const customers = new Map<string, Past>();
  const cities = new Map<string, Past>();
  const stores = new Map<string, Past>();
  for (const [org, h] of Object.entries(history)) {
    for (const [k, p] of Object.entries(h.customers)) customers.set(`${org}|${k}`, p);
    for (const [k, p] of Object.entries(h.cities)) cities.set(`${org}|${k}`, p);
    stores.set(`${org}|`, h.store);
  }
  for (const o of orders) {
    const org = o._org || '';
    if (history[org]) continue;
    const phone = phoneKey(o.phone);
    const city = cityKey(o);
    addPast(customers, phone && `${org}|${phone}`, o.status);
    addPast(cities, city && `${org}|${city}`, o.status);
    addPast(stores, `${org}|`, o.status);
  }
  const out = new Map<string, Risk>();
  for (const o of orders) {
    if (!beforeLeaving(o)) continue;
    const org = o._org || '';
    const reasons: RiskReason[] = [];
    const asked = pendingChange(o);
    if (asked) reasons.push({ id: 'change', text: `Pidió en el chat: ${asked}`, points: HIGH_POINTS });
    const past = customers.get(`${org}|${phoneKey(o.phone)}`);
    const goodCustomer = Boolean(past && past.delivered && !past.returned);
    if (past?.returned)
      reasons.push({ id: 'returned', text: `Este cliente ya devolvió ${times(past.returned, 'pedido', 'pedidos')}${past.delivered ? ` y recibió ${past.delivered}` : ''}`, points: past.returned >= past.delivered ? 3 : 2 });
    if (past?.cancelled && !goodCustomer) reasons.push({ id: 'cancelled', text: `Este cliente ya canceló ${times(past.cancelled, 'pedido', 'pedidos')}`, points: past.cancelled > 1 ? 2 : 1 });
    const gap = addressGap(o);
    if (gap) reasons.push({ id: 'address', text: gap, points: 2 });
    if (!goodCustomer) {
      const city = cities.get(`${org}|${cityKey(o)}`);
      const store = stores.get(`${org}|`)!;
      if (city && finished(city) >= CITY_MIN) {
        const rate = city.returned / finished(city);
        if (rate >= CITY_RATE && rate >= CITY_TIMES * (store.returned / finished(store)))
          reasons.push({ id: 'city', text: `En ${o.city.trim()} se devolvieron ${city.returned} de ${finished(city)} pedidos terminados`, points: 2 });
      }
      // Neither the WhatsApp button, the assistant nor the AI call: someone changed the status.
      if (o.status === 'confirmed_by_voice' && !o.confirmedVia && !o.callNotes) reasons.push({ id: 'hand', text: 'Se confirmó a mano: no quedó registrada una respuesta del cliente', points: 1 });
    }
    // What the team already checked doesn't count again; something new and clear does.
    const seen = (o.riskReviewed?.reasons || []).filter((x) => !(asked && x === 'change'));
    const points = reasons.reduce((n, r) => n + r.points, 0);
    if (points < MIN_POINTS || (seen.length && reasons.every((r) => seen.includes(r.id) || r.points < MIN_POINTS))) continue;
    out.set(riskKey(o), { level: points >= HIGH_POINTS ? 'high' : 'some', reasons: reasons.sort((a, b) => b.points - a.points) });
  }
  return out;
}
