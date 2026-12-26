import { cloudEnabled } from '@/lib/server/db';
import { frequentCustomers, getAgenda } from '@/lib/server/agenda';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

// Frequent customers for Reportes: the first 50, those with a reward waiting first.
export async function GET() {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    const a = await getAgenda();
    return ok({ customers: a.loyalty.enabled ? (await frequentCustomers(a)).slice(0, 50) : [] });
  } catch (e) {
    return failFrom(e);
  }
}
