// Where a shipment is, as the carrier tells it (through Pregona's webhook, for now). Shared by the panel and the server.
import type { OrderStatus } from '@/lib/types';

export type ShipStage = 'guide' | 'transit' | 'delivery' | 'novelty' | 'delivered' | 'returned';

export const SHIP_STAGES: { id: ShipStage; label: string; hint: string }[] = [
  { id: 'guide', label: 'Guía generada', hint: 'La transportadora ya tiene el pedido con número de guía.' },
  { id: 'transit', label: 'En tránsito', hint: 'El paquete va en camino a la ciudad del cliente.' },
  { id: 'delivery', label: 'En reparto', hint: 'Sale hoy a entregarse.' },
  { id: 'novelty', label: 'Novedad', hint: 'La transportadora no pudo entregar (dirección, cliente ausente…).' },
  { id: 'delivered', label: 'Entregado', hint: 'El cliente lo recibió.' },
  { id: 'returned', label: 'Devuelto', hint: 'Vuelve a la bodega.' },
];
export const shipStageLabel = (s: string) => SHIP_STAGES.find((x) => x.id === s)?.label || s;
// The guide is made and the carrier's notices don't say it took the package: it's waiting in the warehouse.
export const waitsInWarehouse = (o: { status: OrderStatus; shipStatus?: { stage: ShipStage | null }; hoko?: { guideState?: number | null } | null }) =>
  o.status === 'shipped' && (o.shipStatus?.stage === 'guide' || (!o.shipStatus && o.hoko?.guideState === 5));
export const isShipStage = (s: unknown): s is ShipStage => SHIP_STAGES.some((x) => x.id === s);

export const plainWords = (s: string) =>
  ` ${String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `;

// After a novelty, it's on its way again: "SOLUCIONADA EN MALLA EN IBAGUE" (Envía), "Reenvio".
export const againMoving = (estado: string) => {
  const t = plainWords(estado);
  return / (solucionad[ao]|reenvi[oa]|reenviad[ao]) /.test(t) && !/ (no|sin|por) (ser )?(solucionad|reenvi)/.test(t);
};

// LogiGho's own word for a guide whose money was already paid to the store: it was delivered (confirmed by the owner).
export const isPaidGuide = (estado: string) => / pagad[ao] $/.test(plainWords(estado)) && !/ (no|sin|por) /.test(plainWords(estado));

// The carrier's words → a stage. A novelty text wins over "in transit" (the package is stuck), not over
// "delivered" or "returned"; unknown words → null.
export function shipStageOf(estado: string, novelty?: string | null): ShipStage | null {
  const t = plainWords(estado);
  if (/ (devuel|devolucion|retorn|regres)/.test(t)) return 'returned';
  if (againMoving(estado)) return 'transit';
  if (/ (no entregad|sin entregar|novedad)/.test(t)) return 'novelty';
  if (/ entregad[ao] (a|en) (la )?(transportadora|mensajeria)/.test(t)) return 'transit'; // the store gave it to the carrier
  if (/ entregad/.test(t)) return 'delivered';
  if (novelty && novelty.trim()) return 'novelty';
  // Still with the store: the carrier hasn't taken it yet.
  if (/ (pendiente (de |por )?(recog|recolec|admi)|(por|sin|no) (recog|recolec|admiti)|(recogida|recoleccion) (programad|solicitad|pendiente)|solicitud de reco|en preparacion|alistamiento)/.test(t)) return 'guide';
  if (/ (reparto|en distribucion|en ruta|para entrega|sale a entrega|zona de entrega)/.test(t)) return 'delivery';
  if (/ (transito|en camino|despachad|enviad|recogid|recolectad|admitid|admision|en bodega|ingres[a-z]* a (la )?bodega|centro (de )?acopio|reclam[a-z]* en oficina|reexpedi|viajando|origen|destino)/.test(t)) return 'transit';
  if (/ (guia|generad|cread[ao])/.test(t)) return 'guide';
  return null;
}

// Dropi's words. Its own warehouse comes before the carrier; "pendiente", "cancelado" and "rechazado" say nothing about a
// shipment. newGuide: the guide wasn't known until now, so at least that is news.
export function dropiStage(status: string, newGuide: boolean): ShipStage | null {
  const t = plainWords(status);
  if (/ (cancelad[ao]|rechazad[ao]|anulad[ao]) /.test(t)) return null;
  const early = / (pendiente|bodega dropi|preparado para|procesamiento|por recolectar) /.test(t);
  return (early ? null : shipStageOf(status)) || (newGuide ? 'guide' : null);
}

// "Archivada", "Digitalizada" (Interrapidísimo): the carrier closed the guide's papers. It comes after "Entregada", but
// also after a return, and says nothing by itself.
// ("Entregada digitalizada", Envía, does say it: that's delivered.)
export const isClosedText = (estado?: string | null) => / (archivad|digitalizad)[ao] /.test(plainWords(estado || '')) && !['delivered', 'returned'].includes(shipStageOf(estado || '') || '');

// How a closed guide ended, by the last thing known before: returned → returned; a novelty → unknown (null, the team
// decides); on its way → delivered. With nothing known before → null.
export function closedStage(before: { text: string; stage: ShipStage | null; novelty?: string | null }[]): ShipStage | null {
  for (const h of before) {
    if (isClosedText(h.text)) continue;
    const s = h.stage || shipStageOf(h.text, h.novelty);
    if (s) return s === 'returned' ? 'returned' : s === 'novelty' ? null : 'delivered';
  }
  return null;
}

// Closed by the carrier and Konnexa can't tell whether it was delivered or came back.
export const closedUnknown = (o: { status: OrderStatus; shipStatus?: { stage: ShipStage | null; text: string } }) =>
  (o.status === 'shipped' || o.status === 'admitted') && !o.shipStatus?.stage && isClosedText(o.shipStatus?.text);

// The same guide written in two ways: Envía prints "034060227525" and LogiGho may send "34060227525"; people type spaces.
export const guideKey = (g?: string | null) => String(g || '').replace(/[^a-z0-9]/gi, '').replace(/^0+/, '').toUpperCase();
export const sameGuide = (a?: string | null, b?: string | null) => Boolean(guideKey(a)) && guideKey(a) === guideKey(b);
export function guideForms(g: string): string[] {
  const k = guideKey(g);
  return Array.from(new Set([g, ...(k.length >= 6 ? [k, `0${k}`, `00${k}`, `000${k}`] : [])]));
}

// What the order's status becomes (it only moves forward).
export const STAGE_STATUS: Record<ShipStage, OrderStatus> = {
  guide: 'shipped',
  transit: 'admitted',
  delivery: 'admitted',
  novelty: 'admitted',
  delivered: 'delivered',
  returned: 'returned',
};
