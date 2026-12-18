import { NextRequest, NextResponse } from 'next/server';
import { runWithOrg } from '@/lib/server/tenant';
import { addNote } from '@/lib/server/crm-store';
import { getUser } from '@/lib/server/accounts';
import { callNote, twiml, twilioConfig, twilioSignatureOk } from '@/lib/server/twilio';

export const dynamic = 'force-dynamic';

const xmlRes = (body: string, status = 200) => new NextResponse(body, { status, headers: { 'Content-Type': 'text/xml; charset=utf-8' } });

// Twilio, when the call ends: note it in the customer's chat (who called, whether they answered and for how long).
export async function POST(req: NextRequest, { params }: { params: { orgId: string } }) {
  const c = await twilioConfig(params.orgId).catch(() => null);
  if (!c) return xmlRes(twiml(''));
  const form = Object.fromEntries(new URLSearchParams(await req.text())) as Record<string, string>;
  const url = `${c.voiceUrl.replace(/\/twiml$/, '/done')}${req.nextUrl.search}`;
  if (!twilioSignatureOk(c.authToken, url, form, req.headers.get('x-twilio-signature'))) return xmlRes('Firma no válida', 403);
  const chat = (req.nextUrl.searchParams.get('to') || '').replace(/\D/g, '');
  const hex = String(form.From || '').replace(/^client:u_/, '');
  const uid = /^[0-9a-f]+$/i.test(hex) ? Buffer.from(hex, 'hex').toString() : '';
  const user: any = uid ? await getUser(uid).catch(() => null) : null;
  const agent = user ? String(user.name || user.email || '').split('@')[0].slice(0, 60) : '';
  if (chat) {
    await runWithOrg(params.orgId, () => addNote(chat, callNote(agent, String(form.DialCallStatus || ''), Number(form.DialCallDuration) || 0))).catch((e) =>
      console.error('Twilio: no se pudo anotar la llamada', e),
    );
  }
  return xmlRes(twiml(''));
}
