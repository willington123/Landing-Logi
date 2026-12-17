import { cloudEnabled } from '@/lib/server/db';
import { currentOrgId, sessionUserId } from '@/lib/server/tenant';
import { pushTest } from '@/lib/server/push';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

// "Probar aviso": sends a sample order notice to the devices of the person signed in.
export async function POST() {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    await currentOrgId();
    const uid = sessionUserId();
    if (!uid) return fail('Inicia sesión.', 401);
    const sent = await pushTest(uid);
    return sent ? ok({ sent }) : fail('Este dispositivo no tiene los avisos activados.', 400);
  } catch (e: any) {
    return e?.status === 401 ? fail(e.message, 401) : failFrom(e);
  }
}
