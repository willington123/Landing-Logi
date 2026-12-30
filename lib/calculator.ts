// Product calculator (Rentabilidad → Calculadora): is a product worth selling, before spending on it?
// Two ways, both the owner's: «landing» is their cost model per sale (an Excel with a Goal and an Actual column) and
// «drop» follows a batch of orders until they are paid. Shared by the page and the server; only maths here.

export type CalcKind = 'landing' | 'drop';

export interface LandingSide {
  returns: number; // % that comes back
  price: number;
  unitCost: number;
  units: number; // units in the offer (a duo = 2)
  cpa: number; // ad cost of each order placed
  rejects: number; // % cancelled before shipping
  shipping: number;
  fulfillment: number;
  tracking: number; // CRM and messages
}
export interface LandingCalc {
  goal: LandingSide;
  actual: LandingSide;
}
export interface DropCalc {
  cost: number;
  price: number;
  cpa: number;
  extra: number; // packaging, gifts: per delivery
  handling: number; // per shipped order
  shipping: number; // per shipped order
  returnCost: number; // per returned order
  orders: number;
  delivered: number; // % of the shipped ones
  cancelled: number; // % before shipping
  target: number; // margin wanted, %
}
export interface SavedCalc {
  id: string;
  kind: CalcKind;
  name: string;
  data: LandingCalc | DropCalc;
  at: string;
}
export const MAX_CALCS = 200;

export const EMPTY_SIDE: LandingSide = { returns: 30, price: 0, unitCost: 0, units: 1, cpa: 0, rejects: 15, shipping: 0, fulfillment: 0, tracking: 0 };
export const EMPTY_LANDING: LandingCalc = { goal: EMPTY_SIDE, actual: EMPTY_SIDE };
export const EMPTY_DROP: DropCalc = { cost: 0, price: 0, cpa: 0, extra: 0, handling: 0, shipping: 0, returnCost: 0, orders: 20, delivered: 60, cancelled: 0, target: 20 };

// ---------- landing: the owner's Excel, line by line ----------

export function landingResult(s: LandingSide) {
  const product = s.unitCost * s.units;
  const cpa = s.cpa * (1 + s.rejects / 100);
  const shipping = s.shipping * (1 + s.returns / 100);
  const others = (s.fulfillment + s.tracking) * (1 + s.returns / 100);
  const total = product + cpa + shipping + others;
  const margin = s.price - total;
  return { product, cpa, shipping, others, total, margin, pct: s.price > 0 ? margin / s.price : null, delivered: perDelivered(s) };
}

// The same numbers spread over the orders that are really paid. Adding the percentage falls short: with half the orders
// coming back, each delivery pays for two freights, not one and a half; and the ads of the returned ones are lost too.
function perDelivered(s: LandingSide) {
  const paid = (1 - s.rejects / 100) * (1 - s.returns / 100);
  if (paid <= 0) return null;
  const cost = s.unitCost * s.units + s.cpa / paid + (s.shipping + s.fulfillment + s.tracking) / (1 - s.returns / 100);
  const margin = s.price - cost;
  return { cost, margin, pct: s.price > 0 ? margin / s.price : null };
}

// ---------- dropshipping ----------

export function dropResult(d: DropCalc) {
  const cancelled = d.orders * (d.cancelled / 100);
  const shipped = d.orders - cancelled;
  const delivered = shipped * (d.delivered / 100);
  const returned = shipped - delivered;
  const costs = {
    product: delivered * d.cost,
    ads: d.orders * d.cpa,
    extra: delivered * d.extra,
    handling: shipped * d.handling,
    shipping: shipped * d.shipping,
    returns: returned * d.returnCost,
  };
  const total = Object.values(costs).reduce((a, b) => a + b, 0);
  const income = delivered * d.price;
  const margin = income - total;
  const per = (v: number) => (delivered > 0 ? v / delivered : null);
  const evenPrice = per(total);
  const targetPrice = evenPrice === null ? null : evenPrice / (1 - d.target / 100);
  // Selling at the recommended price: how far ads and deliveries can get worse before losing.
  let atTarget: { profitEach: number; maxCpa: number; minDelivered: number | null } | null = null;
  if (targetPrice !== null && evenPrice !== null) {
    const unit = targetPrice - d.cost - d.extra + d.returnCost;
    atTarget = {
      profitEach: targetPrice - evenPrice,
      maxCpa: (costs.ads + (targetPrice - evenPrice) * delivered) / d.orders,
      minDelivered: unit > 0 ? Math.min(1, (shipped * (d.handling + d.shipping + d.returnCost) + costs.ads) / unit / shipped) : null,
    };
  }
  return {
    cancelled,
    shipped,
    delivered,
    returned,
    costs,
    total,
    income,
    margin,
    pct: income > 0 ? margin / income : null,
    adsPerDelivery: per(costs.ads),
    finalCpa: per(total - costs.product), // everything but the product, per order paid
    roas: costs.ads > 0 ? income / costs.ads : null,
    adsShare: income > 0 ? costs.ads / income : null,
    lostInReturns: returned * (d.shipping + d.returnCost),
    lostInCancelled: cancelled * d.cpa,
    evenPrice,
    targetPrice,
    atTarget,
  };
}

export interface Swing {
  price: number;
  costs: number;
  delivered: number; // percentage points
  cancelled: number;
}
export const DEFAULT_SWING: Swing = { price: 10, costs: 10, delivered: 10, cancelled: 5 };
export function scenario(d: DropCalc, w: Swing, sign: -1 | 0 | 1): DropCalc {
  const up = (v: number, p: number) => Math.round(v * (1 + p / 100));
  const range = (v: number) => Math.min(100, Math.max(0, v));
  return {
    ...d,
    price: up(d.price, sign * w.price),
    cost: up(d.cost, -sign * w.costs),
    cpa: up(d.cpa, -sign * w.costs),
    shipping: up(d.shipping, -sign * w.costs),
    handling: up(d.handling, -sign * w.costs),
    delivered: range(d.delivered + sign * w.delivered),
    cancelled: range(d.cancelled - sign * w.cancelled),
  };
}

export type Level = 'bad' | 'fair' | 'good';
export const level = (pct: number | null): Level | null => (pct === null ? null : pct < 0.1 ? 'bad' : pct <= 0.2 ? 'fair' : 'good');

// ---------- saved ----------

const num = (v: unknown, max: number) => Math.min(max, Math.max(0, Number(v) || 0));
const money = (v: unknown) => Math.round(num(v, 1e10));
const pct = (v: unknown, max = 100) => num(v, max);
const side = (s: any): LandingSide => ({
  returns: pct(s?.returns),
  price: money(s?.price),
  unitCost: money(s?.unitCost),
  units: Math.max(1, Math.round(num(s?.units, 1000))),
  cpa: money(s?.cpa),
  rejects: pct(s?.rejects),
  shipping: money(s?.shipping),
  fulfillment: money(s?.fulfillment),
  tracking: money(s?.tracking),
});
export const cleanLanding = (d: any): LandingCalc => ({ goal: side(d?.goal), actual: side(d?.actual) });
export const cleanDrop = (d: any): DropCalc => ({
  cost: money(d?.cost),
  price: money(d?.price),
  cpa: money(d?.cpa),
  extra: money(d?.extra),
  handling: money(d?.handling),
  shipping: money(d?.shipping),
  returnCost: money(d?.returnCost),
  orders: Math.max(1, Math.round(num(d?.orders, 1e6))),
  delivered: pct(d?.delivered),
  cancelled: pct(d?.cancelled),
  target: Math.max(1, pct(d?.target, 80)),
});
export function cleanCalc(input: any): SavedCalc | string {
  const name = String(input?.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!name) return 'Escribe el nombre del producto.';
  const kind: CalcKind = input?.kind === 'drop' ? 'drop' : 'landing';
  return {
    id: /^cal-\w{4,30}$/.test(String(input?.id || '')) ? String(input.id) : `cal-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    kind,
    name,
    data: kind === 'drop' ? cleanDrop(input?.data) : cleanLanding(input?.data),
    at: new Date().toISOString(),
  };
}
