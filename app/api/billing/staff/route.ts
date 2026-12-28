import { NextRequest } from 'next/server';
import { keepStaff } from '@/lib/server/billing';
import { requireBillingManager } from '@/lib/server/billing-api';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

// Which professionals stay when paying for a smaller plan (also with the panel locked). Body: { keep: [ids] }.
export async function POST(req: NextRequest) {
  try {
    const orgId = await requireBillingManager();
    const { keep } = await req.json().catch(() => ({}));
    if (!Array.isArray(keep) || !keep.length) return fail('Elige al menos un profesional.');
    await keepStaff(orgId, keep.map(String));
    return ok();
  } catch (e) {
    return failFrom(e);
  }
}
