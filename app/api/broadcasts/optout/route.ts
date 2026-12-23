import { NextRequest } from 'next/server';
import { requireManager } from '@/lib/server/integrations-api';
import { addOptOut, optedOut, removeOptOut } from '@/lib/server/optout';
import { normalizePhone } from '@/lib/phone';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

const items = async () => Object.entries(await optedOut()).map(([phone, o]) => ({ phone, ...o })).sort((a, b) => b.at.localeCompare(a.at));

// "No molestar": customers left out of every mass send.
export async function GET() {
  try {
    await requireManager('ver esta lista');
    return ok({ items: await items() });
  } catch (e) {
    return failFrom(e);
  }
}
// { phone, remove? }
export async function POST(req: NextRequest) {
  try {
    await requireManager('cambiar esta lista');
    const b = await req.json().catch(() => ({}));
    const phone = normalizePhone(String(b.phone || ''));
    if (phone.length < 10 || phone.length > 15) return fail('Escribe un celular válido.');
    if (b.remove) await removeOptOut(phone);
    else await addOptOut(phone, 'manual');
    return ok({ items: await items() });
  } catch (e) {
    return failFrom(e);
  }
}
