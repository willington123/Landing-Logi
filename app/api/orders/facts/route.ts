import { NextRequest } from 'next/server';
import { cloudEnabled } from '@/lib/server/db';
import { orderFacts, riskHistory } from '@/lib/server/order-facts';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// The figures of the store's orders, without the rest of each order (lib/server/order-facts.ts).
// ?kind=sales|deliveries&since=<ISO>&offset=<n>, or ?kind=risk.
export async function GET(req: NextRequest) {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    const q = req.nextUrl.searchParams;
    const kind = q.get('kind');
    if (kind === 'risk') return ok({ history: await riskHistory() });
    if (kind !== 'sales' && kind !== 'deliveries') return fail('Consulta no válida.', 400);
    const since = q.get('since') ? new Date(q.get('since')!) : null;
    if (since && isNaN(since.getTime())) return fail('Fecha no válida.', 400);
    const offset = Math.min(5_000_000, Math.max(0, Math.floor(Number(q.get('offset')) || 0)));
    return ok(await orderFacts(kind, since ? since.toISOString() : null, offset));
  } catch (e) {
    return failFrom(e);
  }
}
