import { NextRequest } from 'next/server';
import { currentOrgId, sessionUserId } from '@/lib/server/tenant';
import { fail, failFrom, ok } from '@/lib/server/http';
import { myPhones, pushCall } from '@/lib/server/push';
import { sendJob } from '@/lib/server/caller-app';

export const dynamic = 'force-dynamic';

// How many phones this person has connected (a phone with "Avisos en este dispositivo" on).
export async function GET() {
  try {
    await currentOrgId();
    const uid = sessionUserId();
    if (!uid) return fail('Inicia sesión.', 401);
    return ok({ phones: (await myPhones(uid)).length });
  } catch (e) {
    return failFrom(e);
  }
}

// "Llamar" on the computer: the number goes to the person's own phone. With the app «Konnexa Llamadas» ready it dials by
// itself (returns `app`, see /api/calls/app for how it goes); else, or with notice: true, as a notice to tap.
// Body: { to, name?, orderId?, notice? }
export async function POST(req: NextRequest) {
  try {
    const org = await currentOrgId();
    const uid = sessionUserId();
    if (!uid) return fail('Inicia sesión.', 401);
    const b = await req.json().catch(() => ({}));
    const tel = String(b.to || '').replace(/\D/g, '');
    if (tel.length < 8 || tel.length > 15) return fail('Número no válido.');
    const order = /^[\w-]{1,80}$/.test(String(b.orderId || '')) ? String(b.orderId) : '';
    const name = String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const app = b.notice === true ? null : await sendJob(uid, { tel, name });
    if (app) return ok({ app });
    return ok(await pushCall(uid, { tel, name, org, order }));
  } catch (e) {
    return failFrom(e);
  }
}
