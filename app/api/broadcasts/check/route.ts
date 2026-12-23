import { NextRequest } from 'next/server';
import { requireManager } from '@/lib/server/integrations-api';
import { checkPhones } from '@/lib/server/broadcast-audience';
import { MAX_ROWS } from '@/lib/broadcast';
import { failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

// Who of the list asked not to be written, got a mass send in the last days or has an order on its way. Body: { phones, recentDays }
export async function POST(req: NextRequest) {
  try {
    await requireManager('hacer envíos masivos');
    const b = await req.json().catch(() => ({}));
    const phones = (Array.isArray(b.phones) ? b.phones : []).map(String).slice(0, MAX_ROWS);
    return ok(await checkPhones(phones, Math.min(60, Math.max(0, Number(b.recentDays) || 0))));
  } catch (e) {
    return failFrom(e);
  }
}
