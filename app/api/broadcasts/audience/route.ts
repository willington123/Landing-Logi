import { NextRequest } from 'next/server';
import { requireManager } from '@/lib/server/integrations-api';
import { fromChats, fromOrders } from '@/lib/server/broadcast-audience';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const list = (v: unknown) => (Array.isArray(v) ? v.map(String).slice(0, 100) : []);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// Customers for a mass send. Body: { source: 'orders', from, to, statuses, products, city, skipBought, notBought } or { source: 'chats', days, tags, noOrder }
export async function POST(req: NextRequest) {
  try {
    await requireManager('hacer envíos masivos');
    const b = await req.json().catch(() => ({}));
    if (b.source === 'chats') return ok(await fromChats({ days: Math.min(365, Math.max(1, Number(b.days) || 30)), tags: list(b.tags), noOrder: Boolean(b.noOrder) }));
    if (!DATE.test(b.from) || !DATE.test(b.to) || b.from > b.to) return fail('Revisa las fechas.');
    return ok(await fromOrders({ from: b.from, to: b.to, statuses: list(b.statuses), products: list(b.products), city: String(b.city || '').slice(0, 60), skipBought: b.skipBought !== false, notBought: String(b.notBought || '').slice(0, 200) }));
  } catch (e) {
    return failFrom(e);
  }
}
