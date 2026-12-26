import { NextRequest } from 'next/server';
import { cloudEnabled } from '@/lib/server/db';
import { addWalkIn, AgendaError, walkInOptions } from '@/lib/server/agenda';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

// Somebody came in without an appointment. ?serviceId=: who can take them today and when.
export async function GET(req: NextRequest) {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    return ok({ options: await walkInOptions(req.nextUrl.searchParams.get('serviceId') || '') });
  } catch (e) {
    return failFrom(e);
  }
}

// Body: { serviceId, staffId, start (as it came in options), customerName?, phone? }.
export async function POST(req: NextRequest) {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    const b = await req.json().catch(() => ({}));
    const text = (v: unknown) => String(v ?? '');
    return ok({ appointment: await addWalkIn({ serviceId: text(b.serviceId), staffId: text(b.staffId), start: text(b.start), customerName: text(b.customerName), phone: text(b.phone) }) });
  } catch (e) {
    if (e instanceof AgendaError) return fail(e.message);
    return failFrom(e);
  }
}
