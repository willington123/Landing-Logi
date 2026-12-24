import { NextRequest } from 'next/server';
import { seal, storedIntegrations, updateIntegrations } from '@/lib/server/integrations';
import { Forbidden, requireManager } from '@/lib/server/integrations-api';
import { currentOrgId, currentRole } from '@/lib/server/tenant';
import { fail, failFrom, ok } from '@/lib/server/http';
import { publicBaseUrl } from '@/lib/server/vapi';
import { SECRET_RE } from '@/lib/server/logigho';
import { forgetSync, getSync } from '@/lib/server/logigho-api';

export const dynamic = 'force-dynamic';

const syncView = async () => {
  const { approvedAt, last, error } = await getSync();
  return { auto: Boolean(approvedAt), last: last || null, error: error || null };
};

const handle = (e: any) => (e instanceof Forbidden ? fail(e.message, 403) : failFrom(e));

// LogiGho of the current store: the address to paste in LogiGho, whether the key is saved and the last notices.
export async function GET(req: NextRequest) {
  try {
    const orgId = await currentOrgId();
    const role = await currentRole();
    const s = (await storedIntegrations(orgId)).logigho;
    return ok({
      canManage: role === 'owner' || role === 'admin',
      active: Boolean(s),
      hasSecret: Boolean(s?.secret),
      url: `${publicBaseUrl(req.nextUrl.origin)}/api/logigho/webhook/${orgId}`,
      log: s?.log || [],
      api: s?.api ? { stores: s.api.stores || [], at: s.api.at, ...(await syncView()) } : null,
    });
  } catch (e) {
    return handle(e);
  }
}

// Body: {} to turn it on (so LogiGho's test is received), or { secret: "whsec_…" } to save the key.
export async function POST(req: NextRequest) {
  try {
    await requireManager();
    const b = await req.json().catch(() => ({}));
    const secret = String(b.secret || '').trim();
    if (secret && !SECRET_RE.test(secret)) return fail('La clave de LogiGho empieza por «whsec_». Cópiala completa del aviso que creaste.');
    await updateIntegrations((st) => ({
      ...st,
      logigho: { ...(st.logigho || { connectedAt: new Date().toISOString() }), ...(secret ? { secret: seal(secret) } : {}) },
    }));
    return ok({});
  } catch (e) {
    return handle(e);
  }
}

export async function DELETE() {
  try {
    await requireManager();
    await updateIntegrations((st) => {
      const { logigho: _drop, ...rest } = st;
      return rest;
    });
    await forgetSync();
    return ok({});
  } catch (e) {
    return handle(e);
  }
}
