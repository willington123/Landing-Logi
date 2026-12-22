import { NextRequest } from 'next/server';
import { requirePlatformAdmin } from '@/lib/server/admin';
import { emailConfigured, postEmail } from '@/lib/server/email';
import { fail, failFrom, ok } from '@/lib/server/http';
import { announcement, createMail, listMails, mailProblem, sendNextBatch, validMailId } from '@/lib/server/platform-mail';
import { listPlatformUsers } from '@/lib/server/platform-users';
import { publicBaseUrl } from '@/lib/server/vapi';
import { AUDIENCE_ROLE, AUDIENCE_STORE, audienceUsers, cleanDraft, type Audience } from '@/lib/platform-users';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// The last announcements and how far each one got.
export async function GET() {
  try {
    await requirePlatformAdmin();
    return ok({ mails: await listMails() });
  } catch (e) {
    return failFrom(e);
  }
}

// Body: { action: 'test' | 'create' (id, audience, expected), subject, message, buttonLabel?, buttonUrl? } | { action: 'next', id }.
export async function POST(req: NextRequest) {
  try {
    const admin = await requirePlatformAdmin();
    if (!emailConfigured()) return fail('Los correos están apagados: falta RESEND_API_KEY en Vercel.', 503);
    const b = await req.json().catch(() => ({}));
    const id = String(b.id || '');

    if (b.action === 'next') {
      const mail = validMailId(id) ? await sendNextBatch(id) : null;
      return mail ? ok({ mail }) : fail('No se encontró ese comunicado.', 404);
    }
    if (b.action !== 'test' && b.action !== 'create') return fail('Acción no válida.');
    const draft = cleanDraft(b);
    if (typeof draft === 'string') return fail(draft);

    if (b.action === 'test') {
      const r = await postEmail(announcement({ ...draft, subject: `[Prueba] ${draft.subject}` }, admin, publicBaseUrl(req.nextUrl.origin)));
      return r.ok ? ok({ email: admin.email }) : fail(mailProblem(r.status, r.name, r.message), 502);
    }

    if (!validMailId(id)) return fail('Falta el número del comunicado. Recarga la página.');
    const audience = b.audience as Audience;
    if (!audience || !(audience.role in AUDIENCE_ROLE) || !(audience.store in AUDIENCE_STORE)) return fail('Elige a quién se lo envía.');
    const { to } = audienceUsers(await listPlatformUsers(), audience);
    if (!to.length) return fail('Nadie cumple con ese filtro.');
    // The admin confirmed a number: if the list changed meanwhile, ask again.
    if (to.length !== Number(b.expected)) return fail(`La lista cambió: ahora son ${to.length}. Revisa y vuelve a confirmar.`, 409);
    return ok({ mail: await createMail(id, draft, audience, to, admin.id, req.nextUrl.origin) });
  } catch (e) {
    return failFrom(e);
  }
}
