// Where the package is right now, finer than the order's status: "Admitido" covers everything from the carrier's
// warehouse to the door. Read from the last notice each time (nothing saved), so old orders have it too.
import { openNovelty } from '@/lib/novelty';
import { closedUnknown, isClosedText, plainWords, waitsInWarehouse } from '@/lib/shipping';
import type { OrderItem } from '@/lib/types';

export type ShipPlace = 'store' | 'received' | 'origin' | 'warehouse' | 'hub' | 'transit' | 'reship' | 'delivery' | 'office' | 'novelty' | 'closed' | 'other' | 'none';

const CALM = 'bg-sky-50 text-sky-800';
const ACT = 'bg-amber-100 text-amber-900'; // someone has to do something
// In the order a package goes through them.
export const SHIP_PLACES: { id: ShipPlace; label: string; hint: string; cls: string }[] = [
  { id: 'store', label: 'En tu bodega', hint: 'Ya tiene guía, pero la transportadora todavía no lo ha recibido.', cls: ACT },
  { id: 'received', label: 'Recién admitido', hint: 'La transportadora acaba de recibirlo.', cls: CALM },
  { id: 'origin', label: 'En bodega de origen', hint: 'Está en la bodega de la transportadora, en la ciudad de donde sale.', cls: CALM },
  { id: 'hub', label: 'Centro de acopio', hint: 'Está en un centro de acopio de la transportadora.', cls: CALM },
  { id: 'transit', label: 'En tránsito', hint: 'Va en camino a la ciudad del cliente.', cls: CALM },
  { id: 'warehouse', label: 'En bodega de la transportadora', hint: 'Ya viajó o salió a reparto y está en una bodega de la transportadora.', cls: CALM },
  { id: 'reship', label: 'Reexpedición', hint: 'La transportadora lo volvió a enviar, por ejemplo a otra dirección o ciudad.', cls: 'bg-violet-50 text-violet-800' },
  { id: 'delivery', label: 'En reparto', hint: 'Salió a entregarse.', cls: 'bg-emerald-50 text-emerald-800' },
  { id: 'office', label: 'Reclamo en oficina', hint: 'El cliente debe ir a recogerlo a la oficina de la transportadora: avísale.', cls: ACT },
  { id: 'novelty', label: 'En novedad', hint: 'No se pudo entregar: revisa el módulo Novedades.', cls: 'bg-red-50 text-red-700' },
  { id: 'closed', label: 'Archivada: revisar', hint: 'La transportadora archivó la guía sin decir cómo terminó: revisa si se entregó o se devolvió y cambia el estado.', cls: ACT },
  { id: 'other', label: 'Otro estado', hint: 'Un estado que la transportadora escribe con sus palabras.', cls: 'bg-slate-100 text-slate-700' },
  { id: 'none', label: 'Sin avisos', hint: 'La transportadora no ha avisado nada de este pedido.', cls: 'bg-slate-100 text-slate-500' },
];
export const isShipPlace = (v: unknown): v is ShipPlace => SHIP_PLACES.some((p) => p.id === v);
const info = (id: ShipPlace) => SHIP_PLACES.find((p) => p.id === id)!;

function placeOfText(text: string): ShipPlace {
  const t = plainWords(text);
  if (/ (reexpedi|re expedi|reenvi)/.test(t)) return 'reship';
  if (/ (reclam|retir|recoger|disponible)[a-z ]* oficina/.test(t)) return 'office';
  if (/ (reparto|en distribucion|en ruta|para entrega|sale a entrega|zona de entrega)/.test(t)) return 'delivery';
  if (/ acopio /.test(t)) return 'hub';
  if (/ bodega /.test(t)) return / origen /.test(t) ? 'origin' : 'warehouse';
  if (/ (transito|en camino|viajando|despachad|solucionad)/.test(t)) return 'transit';
  if (/ (admitid|admision|recogid|recolectad|recibi)/.test(t)) return 'received';
  return 'other';
}
const TRAVELLED = new Set<ShipPlace>(['hub', 'transit', 'delivery', 'office', 'reship']);

export interface PlaceNow {
  id: ShipPlace;
  label: string;
  hint: string;
  cls: string;
  text: string; // the carrier's own words
  at: string | null; // since when
}

// Only while the package is out (Enviado, Admitido); null otherwise.
export function shipPlace(o: OrderItem): PlaceNow | null {
  if (o.status !== 'shipped' && o.status !== 'admitted') return null;
  const s = o.shipStatus;
  const text = s?.text || o.hoko?.guideStateName || '';
  const at = s?.at || (o.hoko?.guideStateName && o.hoko.updatedAt) || null;
  const as = (id: ShipPlace, more: Partial<PlaceNow> = {}): PlaceNow => ({ ...info(id), text, at, ...more });
  const nov = openNovelty(o);
  if (nov) return as('novelty', { text: nov.text, at: nov.since });
  if (closedUnknown(o)) return as('closed');
  if (waitsInWarehouse(o)) return as('store', { at: at || o.guideAt || null });
  if (!text || isClosedText(text)) return as('none', { at: null });
  let id = placeOfText(text);
  // "Ingreso a bodega" says no city: before travelling it's the one of origin.
  if (id === 'warehouse' && s && !/ destino /.test(plainWords(text)) && !(s.history || []).some((h) => TRAVELLED.has(placeOfText(h.text)))) id = 'origin';
  if (id === 'other' && s?.stage === 'guide') id = 'received'; // marked "Admitido" by hand, no notice since
  return id === 'other' ? as('other', { label: text.slice(0, 40) }) : as(id);
}

export const placeDays = (p: PlaceNow, now = Date.now()) => (p.at ? Math.max(0, Math.floor((now - Date.parse(p.at)) / 86400_000)) : 0);
