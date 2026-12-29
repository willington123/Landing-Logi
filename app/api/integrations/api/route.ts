import { NextRequest } from 'next/server';
import { requireManager } from '@/lib/server/integrations-api';
import { currentOrgId, currentRole } from '@/lib/server/tenant';
import { fail, failFrom, ok } from '@/lib/server/http';
import { publicBaseUrl } from '@/lib/server/vapi';
import { ApiInputError, MAX_KEYS, apiKeys, createApiKey, deleteApiKey } from '@/lib/server/chat-api';

export const dynamic = 'force-dynamic';

const handle = (e: any) => (e instanceof ApiInputError ? fail(e.message, 400) : failFrom(e));

export async function GET(req: NextRequest) {
  try {
    const orgId = await currentOrgId();
    const role = await currentRole();
    const canManage = role === 'owner' || role === 'admin';
    return ok({ canManage, max: MAX_KEYS, base: `${publicBaseUrl(req.nextUrl.origin)}/api/v1/${orgId}`, keys: canManage ? (await apiKeys()).map(({ hash: _never, ...k }) => k) : [] });
  } catch (e) {
    return handle(e);
  }
}

// Body: { name, phones?, files? }. The key comes back only this time.
export async function POST(req: NextRequest) {
  try {
    await requireManager();
    const b = await req.json().catch(() => ({}));
    const name = String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!name) return fail('Escribe quién va a usar la llave.');
    return ok({ key: await createApiKey({ name, phones: b.phones === true, files: b.files === true }) });
  } catch (e) {
    return handle(e);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    await requireManager();
    await deleteApiKey(req.nextUrl.searchParams.get('id') || '');
    return ok({});
  } catch (e) {
    return handle(e);
  }
}
