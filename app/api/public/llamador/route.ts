import { NextRequest } from 'next/server';
import { getUser, noteFailure, tooManyAttempts } from '@/lib/server/accounts';
import { nextJob, pairPhone, reportJob } from '@/lib/server/caller-app';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

// The Android app «Konnexa Llamadas» (android/). Body: { do: 'pair', code, name } | { do: 'next', ready } |
// { do: 'result', id, ok, error? }; the last two with "Authorization: Bearer <key of the phone>".
export async function POST(req: NextRequest) {
  try {
    const b = await req.json().catch(() => ({}));
    if (b.do === 'pair') {
      const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim();
      if (tooManyAttempts(`llamador:${ip}`)) return fail('Demasiados intentos. Espera unos minutos.', 429);
      const p = await pairPhone(String(b.code || '').replace(/\D/g, ''), String(b.name || ''));
      if (!p) {
        noteFailure(`llamador:${ip}`);
        return fail('El código no es válido o ya venció. Saca uno nuevo en Llamadas.', 400);
      }
      const user = await getUser(p.uid);
      return ok({ key: p.key, user: user?.name || user?.email || '' });
    }
    const key = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (b.do === 'result') return (await reportJob(key, String(b.id || ''), b.ok === true, String(b.error || ''))) ? ok() : fail('Este celular ya no está conectado.', 401);
    const next = await nextJob(key, b.ready === true);
    return next ? ok(next) : fail('Este celular ya no está conectado.', 401);
  } catch (e) {
    return failFrom(e);
  }
}
