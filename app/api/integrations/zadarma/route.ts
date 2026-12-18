import { NextRequest } from 'next/server';
import { seal, storedIntegrations, updateIntegrations } from '@/lib/server/integrations';
import { Forbidden, requireManager } from '@/lib/server/integrations-api';
import { currentOrgId, currentRole } from '@/lib/server/tenant';
import { fail, failFrom, ok } from '@/lib/server/http';
import { publicBaseUrl } from '@/lib/server/vapi';
import { ZadarmaError, balance, prepareAccount, sipOptions, zadarmaConfig } from '@/lib/server/zadarma';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const handle = (e: any) => (e instanceof Forbidden ? fail(e.message, 403) : e instanceof ZadarmaError ? fail(e.message, 400) : failFrom(e));
const KEY = /^[0-9a-f]{20}$/i;

// Zadarma of the current store: connected or not, the line that answers, the balance and (managers) the lines to choose.
export async function GET() {
  try {
    const orgId = await currentOrgId();
    const role = await currentRole();
    const canManage = role === 'owner' || role === 'admin';
    const s = (await storedIntegrations(orgId)).zadarma;
    const c = s ? await zadarmaConfig(orgId) : null;
    const [options, money] = c ? await Promise.all([canManage ? sipOptions(c.key, c.secret).catch(() => null) : null, balance(c.key, c.secret)]) : [null, null];
    return ok({
      canManage,
      connected: Boolean(c),
      sip: s?.sip || null,
      sipLabel: s?.sipLabel || null,
      account: s ? `${s.key.slice(0, 4)}…${s.key.slice(-4)}` : null,
      balance: money,
      results: Boolean(s?.notifyUrl),
      options,
      connectedAt: s?.connectedAt || null,
    });
  } catch (e) {
    return handle(e);
  }
}

// Body: { key, secret, sip? }. Without sip: checks the keys and lists the lines. With it: saves the connection.
export async function POST(req: NextRequest) {
  try {
    const orgId = await requireManager();
    const b = await req.json().catch(() => ({}));
    const key = String(b.key || '').trim();
    const secret = String(b.secret || '').trim();
    if (!KEY.test(key) || !KEY.test(secret)) return fail('La clave y el secreto de Zadarma tienen 20 caracteres (my.zadarma.com → Configuración → API).');
    const options = await sipOptions(key, secret);
    const sip = String(b.sip || '').trim();
    if (!sip) return ok({ options, balance: await balance(key, secret) });
    const opt = options.find((o) => o.sip === sip);
    if (!opt) return fail('Esa línea no es de esta cuenta de Zadarma.');
    const base = publicBaseUrl(req.nextUrl.origin);
    const notifyUrl = `${base}/api/voice/zadarma/${orgId}`;
    const hosts = Array.from(new Set([req.nextUrl.host, base.replace(/^https?:\/\//, '')].filter(Boolean)));
    let notify = false;
    for (const host of hosts) notify = (await prepareAccount(key, secret, host, notifyUrl)).notify || notify;
    await updateIntegrations((st) => ({
      ...st,
      zadarma: { key, secret: seal(secret), sip, sipLabel: opt.label, notifyUrl: notify ? notifyUrl : undefined, connectedAt: new Date().toISOString() },
    }));
    return ok({ connected: true, results: notify });
  } catch (e) {
    return handle(e);
  }
}

// Body: { sip } — change the line that answers first.
export async function PUT(req: NextRequest) {
  try {
    const orgId = await requireManager();
    const c = await zadarmaConfig(orgId);
    if (!c) return fail('Zadarma no está conectado.');
    const { sip } = await req.json().catch(() => ({}));
    const opt = (await sipOptions(c.key, c.secret)).find((o) => o.sip === String(sip));
    if (!opt) return fail('Esa línea no es de esta cuenta de Zadarma.');
    await updateIntegrations((st) => (st.zadarma ? { ...st, zadarma: { ...st.zadarma, sip: opt.sip, sipLabel: opt.label } } : st));
    return ok({});
  } catch (e) {
    return handle(e);
  }
}

export async function DELETE() {
  try {
    await requireManager();
    await updateIntegrations((st) => {
      const { zadarma: _drop, ...rest } = st;
      return rest;
    });
    return ok({});
  } catch (e) {
    return handle(e);
  }
}
