import { currentOrgId, sessionUserId } from '@/lib/server/tenant';
import { fail, failFrom, ok } from '@/lib/server/http';
import { twilioConfig, voiceToken } from '@/lib/server/twilio';

export const dynamic = 'force-dynamic';

// A team member's token to call customers from the browser (Twilio Voice SDK), for the store of the chat.
export async function GET() {
  try {
    const uid = sessionUserId();
    if (!uid) return fail('Inicia sesión.', 401);
    const c = await twilioConfig(await currentOrgId());
    if (!c) return fail('Conecta Twilio en Integraciones → Llamadas para llamar a los clientes.', 400, { code: 'not_connected' });
    const identity = `u_${Buffer.from(uid).toString('hex').slice(0, 120)}`; // Twilio identities: letters, digits and _
    return ok({ token: voiceToken(c, identity), identity, callerId: c.callerId });
  } catch (e) {
    return failFrom(e);
  }
}
