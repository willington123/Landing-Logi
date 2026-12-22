import { NextRequest } from 'next/server';
import { requirePlatformAdmin } from '@/lib/server/admin';
import { getUser } from '@/lib/server/accounts';
import { emailConfigured } from '@/lib/server/email';
import { fail, failFrom, ok } from '@/lib/server/http';
import { sendPasswordReset } from '@/lib/server/notify';
import { resetToken } from '@/lib/server/password-reset';
import { listPlatformUsers } from '@/lib/server/platform-users';
import { publicBaseUrl } from '@/lib/server/vapi';

export const dynamic = 'force-dynamic';

// Everyone with an account, their stores and when they last came in.
export async function GET() {
  try {
    await requirePlatformAdmin();
    return ok({ users: await listPlatformUsers(), emailEnabled: emailConfigured(), emailFrom: Boolean((process.env.EMAIL_FROM || '').trim()) });
  } catch (e) {
    return failFrom(e);
  }
}

// Help someone who can't get in. Body: { userId, action: 'link' (to share by hand) | 'email' (sent to their address) }.
// Either way it is a single-use link, valid 24 hours; the current password keeps working until they change it.
export async function POST(req: NextRequest) {
  try {
    await requirePlatformAdmin();
    const b = await req.json().catch(() => ({}));
    if (b.action !== 'link' && b.action !== 'email') return fail('Acción no válida.');
    const user = await getUser(String(b.userId || ''));
    if (!user) return fail('Esa persona ya no tiene cuenta.', 404);
    const url = `${publicBaseUrl(req.nextUrl.origin)}/restablecer?t=${encodeURIComponent(resetToken(user, 24 * 3600000))}`;
    if (b.action === 'link') return ok({ url });
    if (!emailConfigured()) return fail('Los correos están apagados: falta RESEND_API_KEY en Vercel. Usa «Copiar enlace».', 503);
    const sent = await sendPasswordReset({ email: user.email, name: user.name, url, byAdmin: true });
    if (!sent.ok) return fail(`El correo no salió (${sent.error || 'sin respuesta'}). Usa «Copiar enlace».`, 502);
    return ok();
  } catch (e) {
    return failFrom(e);
  }
}
