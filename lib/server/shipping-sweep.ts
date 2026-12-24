// Once per store: orders whose saved notice Konnexa now reads better ("Admitido" didn't exist; "Centro acopio" and
// "Archivada" weren't understood) stay behind until their next notice, which may never come. This moves them, quietly:
// no flows and no messages, the customer already heard about it.
import { db } from '@/lib/server/db';
import { getConversionSettings, reportSale } from '@/lib/server/conversions';
import { GUIDE_STATES } from '@/lib/server/hoko';
import { closedStage, isClosedText, shipStageOf, STAGE_STATUS, type ShipStage } from '@/lib/shipping';
import type { OrderItem } from '@/lib/types';

const PAGE = 500;
const RECENT_MS = 7 * 86400_000; // Meta and TikTok don't take older sales

function stageOf(o: OrderItem): ShipStage | null {
  const s = o.shipStatus;
  if (!s) return null;
  return s.stage || (isClosedText(s.text) ? closedStage(s.history || []) : shipStageOf(s.text, s.novelty));
}

// The status it should have, or null to leave it as it is.
function target(o: OrderItem, status: string): 'admitted' | 'delivered' | null {
  const stage = stageOf(o);
  if (stage === 'delivered' && isClosedText(o.shipStatus?.text)) return 'delivered';
  const moving = (stage && STAGE_STATUS[stage] === 'admitted') || GUIDE_STATES[Number(o.hoko?.guideState ?? -1)]?.status === 'admitted';
  return moving && status === 'shipped' ? 'admitted' : null;
}

export async function sweepShipped(): Promise<number> {
  const d = await db();
  const tellAds = (await getConversionSettings()).saleEvent === 'delivered';
  let moved = 0;
  let after = '';
  for (;;) {
    const { data, error } = await d.from('orders').select('id, status, data').in('status', ['shipped', 'admitted']).gt('id', after).order('id', { ascending: true }).limit(PAGE);
    if (error) throw new Error(error.message);
    const rows = (data || []) as { id: string; status: string; data: OrderItem }[];
    const ready = rows.map((r) => ({ ...r, to: target(r.data, r.status) })).filter((r) => r.to);
    for (let i = 0; i < ready.length; i += 10) {
      await Promise.all(
        ready.slice(i, i + 10).map(async ({ id, status, data: o, to }) => {
          const at = o.shipStatus?.at || o.hoko?.updatedAt || new Date().toISOString();
          const next: OrderItem = { ...o, status: to!, ...(to === 'admitted' ? { admittedAt: at } : {}), ...(o.shipStatus ? { shipStatus: { ...o.shipStatus, stage: stageOf(o) } } : {}) };
          // Only if nothing moved it meanwhile.
          const { data: done, error: e } = await d.from('orders').update({ status: to, data: next }).eq('id', id).eq('status', status).select('id');
          if (e) throw new Error(e.message);
          if (!done?.length) return;
          moved++;
          // Stores that count the sale when it's delivered.
          if (to === 'delivered' && tellAds && Date.now() - Date.parse(at) < RECENT_MS) await reportSale(next).catch((x) => console.error('Conversions API', x));
        }),
      );
    }
    if (rows.length < PAGE) return moved;
    after = rows[rows.length - 1].id;
  }
}
