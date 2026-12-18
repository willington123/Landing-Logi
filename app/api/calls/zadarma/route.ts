import { NextRequest } from 'next/server';
import { CALLING_CODES } from '@/lib/phone';
import { currentOrgId, sessionUserId } from '@/lib/server/tenant';
import { fail, failFrom, ok } from '@/lib/server/http';
import { getUser } from '@/lib/server/accounts';
import { addNote } from '@/lib/server/crm-store';
import { ZadarmaError, callback, startNote, webPhoneKey, zadarmaConfig } from '@/lib/server/zadarma';

export const dynamic = 'force-dynamic';

// Only the countries Konnexa sells in.
const ALLOWED = Object.values(CALLING_CODES).map((c) => c.code);
const notConnected = () => fail('Conecta Zadarma en Integraciones → Llamadas para llamar a los clientes.', 400, { code: 'not_connected' });

// Zadarma's web phone for this store's line: the key (72 h) and the line.
export async function GET() {
  try {
    if (!sessionUserId()) return fail('Inicia sesión.', 401);
    const c = await zadarmaConfig(await currentOrgId());
    if (!c) return notConnected();
    return ok({ key: await webPhoneKey(c), sip: c.sip });
  } catch (e) {
    return e instanceof ZadarmaError ? fail(e.message, 400) : failFrom(e);
  }
}

// Body: { to, direct? } (digits with country code). direct: the web phone already dialed, only note it. Otherwise a
// callback: Zadarma rings the team's line, then the customer. Either way it's noted in the chat.
export async function POST(req: NextRequest) {
  try {
    const uid = sessionUserId();
    if (!uid) return fail('Inicia sesión.', 401);
    const c = await zadarmaConfig(await currentOrgId());
    if (!c) return notConnected();
    const { to, direct } = await req.json().catch(() => ({}));
    const digits = String(to || '').replace(/\D/g, '');
    if (digits.length < 8 || digits.length > 15 || !ALLOWED.some((code) => digits.startsWith(String(code)))) return fail('Ese número no se puede llamar desde Konnexa.');
    if (!direct) await callback(c, digits);
    const user: any = await getUser(uid).catch(() => null);
    const agent = user ? String(user.name || user.email || '').split('@')[0].slice(0, 60) : '';
    await addNote(digits, startNote(agent)).catch((e) => console.error('Zadarma: no se pudo anotar la llamada', e));
    return ok({ sip: c.sip });
  } catch (e) {
    return e instanceof ZadarmaError ? fail(e.message, 400) : failFrom(e);
  }
}
