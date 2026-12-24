// Once per store: orders the carrier already had when the status "Admitido" was born stay as "Enviado" until their
// next notice. This moves them, quietly (no flows, no messages: the customer already heard about it).
import { db } from '@/lib/server/db';
import { GUIDE_STATES } from '@/lib/server/hoko';
import { shipStageOf, STAGE_STATUS, type ShipStage } from '@/lib/shipping';
import type { OrderItem } from '@/lib/types';

const PAGE = 500;
// Notices saved before their words were known have no stage ("Centro acopio", "Ingreso a bodega"): read them again.
const stageOf = (o: OrderItem): ShipStage | null => o.shipStatus?.stage || (o.shipStatus ? shipStageOf(o.shipStatus.text, o.shipStatus.novelty) : null);

export async function sweepAdmitted(): Promise<number> {
  const d = await db();
  let moved = 0;
  let after = '';
  for (;;) {
    const { data, error } = await d.from('orders').select('id, data').eq('status', 'shipped').gt('id', after).order('id', { ascending: true }).limit(PAGE);
    if (error) throw new Error(error.message);
    const rows = (data || []) as { id: string; data: OrderItem }[];
    const ready = rows.filter(({ data: o }) => {
      const stage = stageOf(o);
      return (stage && STAGE_STATUS[stage] === 'admitted') || GUIDE_STATES[Number(o.hoko?.guideState ?? -1)]?.status === 'admitted';
    });
    for (let i = 0; i < ready.length; i += 10) {
      await Promise.all(
        ready.slice(i, i + 10).map(async ({ id, data: o }) => {
          const admittedAt = o.shipStatus?.at || o.hoko?.updatedAt || new Date().toISOString();
          // Only if it's still "Enviado": a notice may have moved it meanwhile.
          const { error: e } = await d.from('orders').update({ status: 'admitted', data: { ...o, status: 'admitted', admittedAt, ...(o.shipStatus ? { shipStatus: { ...o.shipStatus, stage: stageOf(o) } } : {}) } }).eq('id', id).eq('status', 'shipped');
          if (e) throw new Error(e.message);
          moved++;
        }),
      );
    }
    if (rows.length < PAGE) return moved;
    after = rows[rows.length - 1].id;
  }
}
