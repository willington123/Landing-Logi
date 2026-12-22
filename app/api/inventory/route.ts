import { NextRequest } from 'next/server';
import { cloudEnabled } from '@/lib/server/db';
import { fail, failFrom, ok } from '@/lib/server/http';
import { requireManager } from '@/lib/server/integrations-api';
import { currentRole, sessionUserId } from '@/lib/server/tenant';
import { getUser } from '@/lib/server/accounts';
import { StockError, moveItem, removeItem, saveItem, sourceOptions, stockRows } from '@/lib/server/inventory';

export const dynamic = 'force-dynamic';

const failed = (e: unknown) => (e instanceof StockError ? fail(e.message) : failFrom(e));

async function whoAmI(): Promise<string | null> {
  const uid = sessionUserId();
  const user = uid ? await getUser(uid).catch(() => null) : null;
  return (user?.name || user?.email?.split('@')[0] || null)?.slice(0, 60) || null;
}

// The whole team sees it. ?sources=1: what can be linked to a product (only for the form).
export async function GET(req: NextRequest) {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    if (req.nextUrl.searchParams.get('sources')) return ok({ sources: await sourceOptions() });
    return ok({ items: await stockRows(), canManage: ['owner', 'admin'].includes((await currentRole()) || '') });
  } catch (e) {
    return failed(e);
  }
}

async function edit(fn: () => Promise<unknown>) {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    await requireManager('cambiar el inventario');
    await fn();
    return ok({ items: await stockRows() });
  } catch (e) {
    return failed(e);
  }
}

// Add or edit a product: { id?, name, sources: [{ key, per }], min, count (only new) }
export async function PUT(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  return edit(async () => saveItem(body, await whoAmI()));
}
// Units that came in, went out, or a new count: { id, kind: 'in'|'out'|'count', qty, note? }
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  return edit(async () => moveItem(String(body.id || ''), body, await whoAmI()));
}
export async function DELETE(req: NextRequest) {
  return edit(() => removeItem(req.nextUrl.searchParams.get('id') || ''));
}
