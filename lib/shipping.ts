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

const plain = (s: string) =>
  ` ${String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `;

// The carrier's words → a stage. A novelty text wins over "in transit" (the package is stuck), not over
// "delivered" or "returned"; unknown words → null.
export function shipStageOf(estado: string, novelty?: string | null): ShipStage | null {
  const t = plain(estado);
  if (/ (devuel|devolucion|retorn|regres)/.test(t)) return 'returned';
  if (/ (no entregad|sin entregar|novedad)/.test(t)) return 'novelty';
  if (/ entregad/.test(t)) return 'delivered';
  if (novelty && novelty.trim()) return 'novelty';
  // Still with the store: the carrier hasn't taken it yet.
  if (/ (pendiente (de |por )?(recog|recolec|admi)|(por|sin|no) (recog|recolec|admiti)|(recogida|recoleccion) (programad|solicitad|pendiente)|solicitud de reco|en preparacion|alistamiento)/.test(t)) return 'guide';
  if (/ (reparto|en distribucion|en ruta|para entrega|sale a entrega|zona de entrega)/.test(t)) return 'delivery';
  if (/ (transito|en camino|despachad|enviad|recogid|recolectad|admitid|admision|en bodega|ingres[a-z]* a (la )?bodega|centro (de )?acopio|reclam[a-z]* en oficina|viajando|origen|destino)/.test(t)) return 'transit';
  if (/ (guia|generad|cread[ao])/.test(t)) return 'guide';
  return null;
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
