import { NextRequest } from 'next/server';
import { cloudEnabled } from '@/lib/server/db';
import { pixelToken } from '@/lib/server/pixels';
import { sendCapiTest } from '@/lib/server/meta-capi';
import { sendTiktokTest } from '@/lib/server/tiktok-events';
import { Forbidden, requireManager } from '@/lib/server/integrations-api';
import { publicBaseUrl } from '@/lib/server/vapi';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

// Sends one test visit to the pixel with the code of the platform's "Test events" screen, so it never counts as a sale.
export async function POST(req: NextRequest) {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    await requireManager('probar los píxeles');
    const b = await req.json().catch(() => ({}));
    const code = String(b.code || '').trim();
    if (!/^[A-Za-z0-9_-]{3,40}$/.test(code)) return fail('Pega el código de prueba (por ejemplo TEST12345).');
    const p = await pixelToken(String(b.id || ''));
    if (!p) return fail('Este píxel no tiene token de acceso. Edítalo y pégalo para poder probar.');
    const url = publicBaseUrl(req.nextUrl.origin);
    const r = await (p.platform === 'meta' ? sendCapiTest : sendTiktokTest)({ pixelId: p.pixelId, token: p.token, code, url, userAgent: req.headers.get('user-agent') || 'Mozilla/5.0' });
    return r.ok ? ok() : fail(`${p.platform === 'meta' ? 'Facebook' : 'TikTok'} no aceptó la prueba: ${r.error}`);
  } catch (e: any) {
    if (e instanceof Forbidden) return fail(e.message, 403);
    return failFrom(e);
  }
}
