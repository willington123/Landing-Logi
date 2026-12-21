import { NextRequest } from 'next/server';
import { storedIntegrations, updateIntegrations } from '@/lib/server/integrations';
import { Forbidden, requireManager } from '@/lib/server/integrations-api';
import { currentOrgId, currentRole } from '@/lib/server/tenant';
import { fail, failFrom, ok } from '@/lib/server/http';
import { publicBaseUrl } from '@/lib/server/vapi';
import { newMcpKey } from '@/lib/server/mcp';

export const dynamic = 'force-dynamic';

const handle = (e: any) => (e instanceof Forbidden ? fail(e.message, 403) : failFrom(e));

// Konnexa MCP of the current store. Only managers see the address: its key opens the store's orders.
export async function GET(req: NextRequest) {
  try {
    const orgId = await currentOrgId();
    const role = await currentRole();
    const canManage = role === 'owner' || role === 'admin';
    const s = (await storedIntegrations(orgId)).mcp;
    const base = `${publicBaseUrl(req.nextUrl.origin)}/api/mcp/${orgId}`;
    return ok({
      canManage,
      active: Boolean(s?.key),
      url: canManage && s?.key ? `${base}?k=${s.key}` : null,
      baseUrl: canManage ? base : null,
      key: canManage ? s?.key || null : null,
      lastUsedAt: s?.lastUsedAt || null,
      log: canManage ? s?.log || [] : [],
    });
  } catch (e) {
    return handle(e);
  }
}

// Turns it on, or makes a new key (the old address stops working).
export async function POST() {
  try {
    await requireManager();
    await updateIntegrations((st) => ({ ...st, mcp: { key: newMcpKey(), connectedAt: new Date().toISOString() } }));
    return ok({});
  } catch (e) {
    return handle(e);
  }
}

export async function DELETE() {
  try {
    await requireManager();
    await updateIntegrations((st) => {
      const { mcp: _drop, ...rest } = st;
      return rest;
    });
    return ok({});
  } catch (e) {
    return handle(e);
  }
}
