import { allRows, cloudEnabled, db } from '@/lib/server/db';
import { fail, failFrom, ok } from '@/lib/server/http';
import { NOVELTY_COLUMNS, noveltyFromRow, openNovelty, RESOLVED_DAYS, type NoveltyItem } from '@/lib/novelty';
import type { OrderItem } from '@/lib/types';

export const dynamic = 'force-dynamic';

const LOOK_DAYS = 90;
const FIELDS = ['orderNumber', 'customerName', 'phone', 'city', 'department', 'address', 'productName', 'totalAmount', 'trackingNumber', 'trackingUrl', 'carrier', 'whatsapp', 'whatsappFrom'];

// Orders with a delivery problem: the ones nobody has solved (oldest first) and the ones solved lately.
export async function GET() {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    const d = await db();
    const since = new Date(Date.now() - LOOK_DAYS * 86400000).toISOString();
    const rows = await allRows<any>((a, b) =>
      d
        .from('orders')
        .select(`id, created_at, ${NOVELTY_COLUMNS}, ${FIELDS.map((f) => `${f}:data->${f}`).join(', ')}`)
        .gte('created_at', since)
        .or('data->novelty->>at.not.is.null,data->shipStatus->>stage.eq.novelty')
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(a, b),
    );
    const items: NoveltyItem[] = rows.map((r) => {
      const n = noveltyFromRow(r);
      const order = { id: r.id, createdAt: r.created_at, ...Object.fromEntries(FIELDS.map((f) => [f, r[f] ?? undefined])), ...n } as unknown as OrderItem;
      return { order, open: openNovelty(n) };
    });
    const recent = new Date(Date.now() - RESOLVED_DAYS * 86400000).toISOString();
    return ok({
      open: items.filter((x) => x.open).sort((a, b) => a.open!.since.localeCompare(b.open!.since)),
      resolved: items
        .filter((x) => !x.open && (x.order.noveltyResolved?.at || '') >= recent)
        .sort((a, b) => b.order.noveltyResolved!.at.localeCompare(a.order.noveltyResolved!.at)),
    });
  } catch (e) {
    return failFrom(e);
  }
}
