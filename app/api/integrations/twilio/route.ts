import { NextRequest } from 'next/server';
import { seal, storedIntegrations, updateIntegrations } from '@/lib/server/integrations';
import { Forbidden, requireManager } from '@/lib/server/integrations-api';
import { currentOrgId, currentRole } from '@/lib/server/tenant';
import { fail, failFrom, ok } from '@/lib/server/http';
import { publicBaseUrl } from '@/lib/server/vapi';
import { TwilioError, callerOptions, createVoiceSetup, twilioConfig, updateVoiceUrl } from '@/lib/server/twilio';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const handle = (e: any) => (e instanceof Forbidden ? fail(e.message, 403) : e instanceof TwilioError ? fail(e.message, 400) : failFrom(e));
const SID = /^AC[0-9a-f]{32}$/i;
const voiceUrlFor = (req: NextRequest, orgId: string) => `${publicBaseUrl(req.nextUrl.origin)}/api/voice/twilio/${orgId}/twiml`;

// Twilio of the current store: connected or not, the number customers see and (managers) the numbers to choose from.
export async function GET() {
  try {
    const orgId = await currentOrgId();
    const role = await currentRole();
    const canManage = role === 'owner' || role === 'admin';
    const s = (await storedIntegrations(orgId)).twilio;
    const c = s ? await twilioConfig(orgId) : null;
    const options = canManage && c ? await callerOptions(c.accountSid, c.authToken).catch(() => null) : null;
    return ok({ canManage, connected: Boolean(c), callerId: s?.callerId || null, account: s ? `${s.accountSid.slice(0, 6)}…${s.accountSid.slice(-4)}` : null, options, connectedAt: s?.connectedAt || null });
  } catch (e) {
    return handle(e);
  }
}

// Body: { accountSid, authToken, callerId? }. Without callerId: checks the keys and lists the numbers to choose from.
// With it: creates the API key and the TwiML App in the account and saves the connection.
export async function POST(req: NextRequest) {
  try {
    const orgId = await requireManager();
    const b = await req.json().catch(() => ({}));
    const accountSid = String(b.accountSid || '').trim();
    const authToken = String(b.authToken || '').trim();
    if (!SID.test(accountSid)) return fail('El Account SID empieza por «AC» y tiene 34 caracteres (console.twilio.com → Account Info).');
    if (!/^[0-9a-f]{32}$/i.test(authToken)) return fail('El Auth Token tiene 32 caracteres (console.twilio.com → Account Info → Auth Token).');
    const options = await callerOptions(accountSid, authToken);
    const callerId = String(b.callerId || '').trim();
    if (!callerId) return ok({ options });
    if (!options.some((o) => o.number === callerId)) return fail('Ese número no es de esta cuenta de Twilio ni está verificado en ella.');
    const voiceUrl = voiceUrlFor(req, orgId);
    if (!/^https:\/\//.test(voiceUrl)) return fail('Konnexa necesita su dirección pública (https) para que Twilio pueda avisarle.');
    const setup = await createVoiceSetup(accountSid, authToken, voiceUrl);
    await updateIntegrations((st) => ({
      ...st,
      twilio: {
        accountSid,
        authToken: seal(authToken),
        apiKeySid: setup.apiKeySid,
        apiKeySecret: seal(setup.apiKeySecret),
        appSid: setup.appSid,
        callerId,
        voiceUrl,
        connectedAt: new Date().toISOString(),
      },
    }));
    return ok({ connected: true });
  } catch (e) {
    return handle(e);
  }
}

// Body: { callerId } — change the number customers see.
export async function PUT(req: NextRequest) {
  try {
    const orgId = await requireManager();
    const c = await twilioConfig(orgId);
    if (!c) return fail('Twilio no está conectado.');
    const { callerId } = await req.json().catch(() => ({}));
    const options = await callerOptions(c.accountSid, c.authToken);
    if (!options.some((o) => o.number === callerId)) return fail('Ese número no es de esta cuenta de Twilio ni está verificado en ella.');
    // Keep the TwiML App pointing here (e.g. if Konnexa's address changed).
    const voiceUrl = voiceUrlFor(req, orgId);
    if (voiceUrl !== c.voiceUrl) await updateVoiceUrl(c, voiceUrl);
    await updateIntegrations((st) => (st.twilio ? { ...st, twilio: { ...st.twilio, callerId: String(callerId), voiceUrl } } : st));
    return ok({});
  } catch (e) {
    return handle(e);
  }
}

export async function DELETE() {
  try {
    await requireManager();
    await updateIntegrations((st) => {
      const { twilio: _drop, ...rest } = st;
      return rest;
    });
    return ok({});
  } catch (e) {
    return handle(e);
  }
}
