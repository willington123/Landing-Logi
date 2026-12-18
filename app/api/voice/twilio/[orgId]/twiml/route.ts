import { NextRequest, NextResponse } from 'next/server';
import { CALLING_CODES } from '@/lib/phone';
import { dialTwiml, e164, sayTwiml, twilioConfig, twilioSignatureOk } from '@/lib/server/twilio';

export const dynamic = 'force-dynamic';

const xmlRes = (body: string, status = 200) => new NextResponse(body, { status, headers: { 'Content-Type': 'text/xml; charset=utf-8' } });
// Only the countries Konnexa sells in: a stolen token can't be used to call anywhere in the world.
const ALLOWED = Object.values(CALLING_CODES).map((c) => c.code);

// Twilio asks what to do when a team member starts a call from the browser: dial the customer from the store's number.
export async function POST(req: NextRequest, { params }: { params: { orgId: string } }) {
  const c = await twilioConfig(params.orgId).catch(() => null);
  if (!c) return xmlRes(sayTwiml('Twilio no está conectado en Konnexa.'));
  const form = Object.fromEntries(new URLSearchParams(await req.text())) as Record<string, string>;
  if (!twilioSignatureOk(c.authToken, c.voiceUrl, form, req.headers.get('x-twilio-signature'))) return xmlRes('Firma no válida', 403);
  if (form.AccountSid !== c.accountSid || !String(form.From || '').startsWith('client:u_')) return xmlRes('No autorizado', 403);
  const to = e164(form.To || '');
  if (!to || !ALLOWED.some((code) => to.startsWith(`+${code}`))) return xmlRes(sayTwiml('Ese número no se puede llamar desde Konnexa.'));
  const done = `${c.voiceUrl.replace(/\/twiml$/, '/done')}?to=${to.slice(1)}`;
  return xmlRes(dialTwiml(c.callerId, to, done));
}
