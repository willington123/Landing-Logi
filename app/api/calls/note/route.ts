import { NextRequest } from 'next/server';
import { sessionUserId } from '@/lib/server/tenant';
import { fail, failFrom, ok } from '@/lib/server/http';
import { getUser } from '@/lib/server/accounts';
import { addNote } from '@/lib/server/crm-store';

export const dynamic = 'force-dynamic';

const OUTCOME: Record<string, string> = {
  answered: 'contestó',
  no_answer: 'no contestó',
  busy: 'ocupado o lo colgó',
  wrong: 'número equivocado o no existe',
};

// Body: { to, outcome } — a team member called the customer from their own phone and says how it went.
// Noted in the customer's chat: "📞 Ana llamó desde su celular: contestó."
export async function POST(req: NextRequest) {
  try {
    const uid = sessionUserId();
    if (!uid) return fail('Inicia sesión.', 401);
    const { to, outcome } = await req.json().catch(() => ({}));
    const chat = String(to || '').replace(/\D/g, '');
    if (chat.length < 8 || chat.length > 15) return fail('Número no válido.');
    const out = OUTCOME[String(outcome)];
    if (!out) return fail('Elige cómo te fue.');
    const user: any = await getUser(uid).catch(() => null);
    const agent = user ? String(user.name || user.email || '').split('@')[0].slice(0, 60) : '';
    await addNote(chat, `📞 ${agent || 'Un asesor'} llamó desde su celular: ${out}.`);
    return ok({});
  } catch (e) {
    return failFrom(e);
  }
}
