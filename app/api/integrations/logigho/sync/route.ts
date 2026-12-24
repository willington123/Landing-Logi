import { NextRequest } from 'next/server';
import { seal, updateIntegrations } from '@/lib/server/integrations';
import { Forbidden, requireManager } from '@/lib/server/integrations-api';
import { currentOrgId } from '@/lib/server/tenant';
import { fail, failFrom, ok } from '@/lib/server/http';
import { checkKeys, forgetSync, LogiGhoApiError, savedKeys, syncWithLogiGho } from '@/lib/server/logigho-api';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const handle = (e: any) => (e instanceof Forbidden ? fail(e.message, 403) : e instanceof LogiGhoApiError ? fail(e.message.replace(/^CONSULTA_DEMORADA: /, ''), 400) : failFrom(e));

// Saves the API keys, after checking them with LogiGho. They are never sent back.
export async function PUT(req: NextRequest) {
  try {
    await requireManager();
    const b = await req.json().catch(() => ({}));
    const [id, secret, key] = [b.id, b.secret, b.key].map((v) => String(v || '').trim());
    if (![id, secret, key].every((v) => /^[\x21-\x7e]{6,500}$/.test(v))) return fail('Faltan llaves: pega el CLIENT_ID, el CLIENT_SECRET y la API_KEY completos.');
    const stores = await checkKeys({ id, secret, key });
    await forgetSync(); // other keys may be another account: it's looked at again before anything runs by itself
    const at = new Date().toISOString();
    await updateIntegrations((st) => ({ ...st, logigho: { ...(st.logigho || { connectedAt: at }), api: { id: seal(id), secret: seal(secret), key: seal(key), stores, at } } }));
    return ok({ stores });
  } catch (e) {
    return handle(e);
  }
}

// { apply: false } only says what would change; { apply: true } changes it, without messages to customers.
export async function POST(req: NextRequest) {
  try {
    await requireManager();
    const b = await req.json().catch(() => ({}));
    const keys = await savedKeys(await currentOrgId());
    if (!keys) return fail('Primero pega las llaves de LogiGho.');
    return ok({ result: await syncWithLogiGho(keys, b.apply === true ? 'apply' : 'look') });
  } catch (e) {
    return handle(e);
  }
}

export async function DELETE() {
  try {
    await requireManager();
    await updateIntegrations((st) => {
      if (!st.logigho) return st;
      const { api: _drop, ...rest } = st.logigho;
      return { ...st, logigho: rest };
    });
    await forgetSync();
    return ok({});
  } catch (e) {
    return handle(e);
  }
}
