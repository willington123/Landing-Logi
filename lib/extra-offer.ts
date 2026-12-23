// "Oferta extra": a box in the landing's order form, right before the button, to add more units of the same product at
// a special price. Never ticked beforehand. Shared by the form, the editor and /api/public/orders (which decides).
import type { LandingPageConfig, OrderItem, ProductCombo } from '@/lib/types';

export interface ExtraOffer {
  enabled: boolean;
  units: number;
  price: number; // total for those units
  text?: string; // replaces "Agrega 1 unidad más"
}
export interface ExtraShown {
  units: number;
  price: number;
  save: number; // against buying them at the price of the smallest offer
}

export const MAX_EXTRA_UNITS = 20;
const unitsLabel = (n: number) => `${n} ${n === 1 ? 'unidad' : 'unidades'}`;
export const extraTitle = (x: { units: number }, text?: string) => text?.trim().slice(0, 80) || `Agrega ${unitsLabel(x.units)} más`;

/** What the box offers with the chosen offer. Null: off, incomplete, or another offer already gives as many units for the same or less. */
export function extraFor(config: Pick<LandingPageConfig, 'extraOffer' | 'combos'>, combo: Pick<ProductCombo, 'units' | 'promoPrice'>): ExtraShown | null {
  const e = config.extraOffer;
  const units = Math.round(Number(e?.units) || 0);
  const price = Math.round(Number(e?.price) || 0);
  if (!e?.enabled || units < 1 || units > MAX_EXTRA_UNITS || price < 1) return null;
  const combos = config.combos || [];
  if (combos.some((c) => c.units >= combo.units + units && c.promoPrice <= combo.promoPrice + price)) return null;
  const single = combos.reduce<{ units: number; promoPrice: number } | null>((a, c) => (!a || c.units < a.units ? c : a), null) || combo;
  return { units, price, save: Math.max(0, Math.round((single.promoPrice / (single.units || 1)) * units - price)) };
}

/** The order's offer, units, total and record of the box. */
export function withExtra(combo: Pick<ProductCombo, 'name' | 'units' | 'promoPrice'>, x: ExtraShown | null, taken: boolean): Pick<OrderItem, 'comboName' | 'units' | 'totalAmount' | 'extraOffer'> {
  const base = { comboName: combo.name, units: combo.units, totalAmount: combo.promoPrice };
  if (!x) return base;
  const extraOffer = { units: x.units, price: x.price, taken };
  if (!taken) return { ...base, extraOffer };
  return { comboName: `${combo.name} + ${unitsLabel(x.units)} extra`, units: combo.units + x.units, totalAmount: combo.promoPrice + x.price, extraOffer };
}
