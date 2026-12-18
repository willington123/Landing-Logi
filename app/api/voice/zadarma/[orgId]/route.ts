import { NextRequest, NextResponse } from 'next/server';
import { CALLING_CODES } from '@/lib/phone';
import { runWithOrg } from '@/lib/server/tenant';
import { addNote } from '@/lib/server/crm-store';
import { notifySignatureOk, resultNote, zadarmaConfig } from '@/lib/server/zadarma';

export const dynamic = 'force-dynamic';

const ALLOWED = Object.values(CALLING_CODES).map((c) => String(c.code));
const text = (body: string, status = 200) => new NextResponse(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
// Zadarma checks the address by sending ?zd_echo=<code> and expecting the code back.
const echo = (v: string | null) => (v ? text(v.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64)) : null);

export async function GET(req: NextRequest) {
  return echo(req.nextUrl.searchParams.get('zd_echo')) || text('ok');
}

// Zadarma, when an outgoing call ends (NOTIFY_OUT_END, with its PBX): note the result in the customer's chat.
export async function POST(req: NextRequest, { params }: { params: { orgId: string } }) {
  const form = Object.fromEntries(new URLSearchParams(await req.text())) as Record<string, string>;
  const e = echo(req.nextUrl.searchParams.get('zd_echo') || form.zd_echo || null);
  if (e) return e;
  if (form.event !== 'NOTIFY_OUT_END') return text('ok');
  const c = await zadarmaConfig(params.orgId).catch(() => null);
  if (!c) return text('ok');
  if (!notifySignatureOk(c.secret, `${form.internal || ''}${form.destination || ''}${form.call_start || ''}`, req.headers.get('signature'))) return text('Firma no válida', 403);
  const chat = String(form.destination || '').replace(/\D/g, '');
  // The first leg rings the team's own line: only calls to a customer number are noted.
  if (chat.length >= 10 && ALLOWED.some((code) => chat.startsWith(code))) {
    await runWithOrg(params.orgId, () => addNote(chat, resultNote(String(form.disposition || ''), Number(form.duration) || 0))).catch((err) =>
      console.error('Zadarma: no se pudo anotar el resultado', err),
    );
  }
  return text('ok');
}
