import { NextRequest, NextResponse } from 'next/server';
import { cloudEnabled } from '@/lib/server/db';
import { getConversationWithOrder, recordOutbound } from '@/lib/server/wa-store';
import { sendTemplate, whatsappEnabled } from '@/lib/server/whatsapp';
import { templateOptions } from '@/lib/server/broadcasts';
import { assertCanSeeChat, getAgents, myAgent } from '@/lib/server/crm-store';
import { sessionUserId } from '@/lib/server/tenant';
import { getUser } from '@/lib/server/accounts';
import { fillBody, guessVars } from '@/lib/broadcast';
import { formatMoney } from '@/lib/whatsapp-link';
import { CHAT_ID_RE, isSocialChat } from '@/lib/social';

export const dynamic = 'force-dynamic';

const fail = (error: string, status: number) => NextResponse.json({ success: false, error }, { status });
const errStatus = (e: any) => ([401, 402, 403].includes(e?.status) ? e.status : 500);

async function whoAmI(): Promise<{ uid: string; name: string } | undefined> {
  const uid = sessionUserId();
  if (!uid) return undefined;
  const agent = await myAgent(await getAgents()).catch(() => null);
  if (agent) return { uid, name: agent.name };
  const user = await getUser(uid).catch(() => null);
  return { uid, name: (user?.name || user?.email?.split('@')[0] || 'Equipo').slice(0, 60) };
}

// Templates the inbox can send by hand: approved, without a photo or variable link/title.
const usable = (t: Awaited<ReturnType<typeof templateOptions>>[number]) => t.supported && !t.imageHeader;

// Admin: approved templates for this chat, each with its variables filled from the customer and their order.
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  if (!CHAT_ID_RE.test(params.id) || isSocialChat(params.id)) return fail('Las plantillas son solo para chats de WhatsApp.', 400);
  if (!(await whatsappEnabled())) return fail('WhatsApp no está configurado.', 503);
  try {
    await assertCanSeeChat(params.id);
    const c = await getConversationWithOrder(params.id);
    if (!c) return fail('Conversación no encontrada.', 404);
    const o = c.order;
    const name = String(o?.customerName || c.name || '').trim().split(/\s+/)[0] || '';
    // Same guesses as mass sends: "Hola {{1}}" = name, "de {{n}}" = product, "por {{n}}" = total, "en {{n}}" = city.
    const columns = ['Producto', 'Total', 'Ciudad', 'Dirección', 'Transportadora', 'Guía', 'Pedido'];
    const cells = [o?.comboName || o?.productName || '', o?.totalAmount ? formatMoney(o.totalAmount) : '', o?.city || '', o?.address || '', o?.carrier || '', o?.trackingNumber || '', o?.orderNumber || ''];
    const list = await templateOptions();
    const templates = list.map((t) => {
      const ok = usable(t);
      const values = ok
        ? guessVars(t.body, t.vars, columns).map((v) => (v.kind === 'name' ? name : v.kind === 'col' ? cells[v.col] || '' : v.text))
        : [];
      return { name: t.name, lang: t.lang, category: t.category, body: t.body, vars: t.vars, buttons: t.buttons, values, ok, why: ok ? undefined : t.imageHeader ? 'Lleva una foto arriba: envíala desde Envíos masivos.' : t.why };
    });
    return NextResponse.json({ success: true, templates });
  } catch (e: any) {
    return fail(e.message, errStatus(e));
  }
}

// Admin: send one approved template to this chat (works outside the 24 h window). Body: { name, lang, vars }.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  if (!CHAT_ID_RE.test(params.id) || isSocialChat(params.id)) return fail('Las plantillas son solo para chats de WhatsApp.', 400);
  if (!(await whatsappEnabled())) return fail('WhatsApp no está configurado.', 503);
  try {
    await assertCanSeeChat(params.id);
    const b = await req.json().catch(() => ({}));
    const t = (await templateOptions()).find((x) => x.name === String(b.name || '') && x.lang === String(b.lang || ''));
    if (!t || !usable(t)) return fail('Esa plantilla no está aprobada o no se puede enviar desde aquí.', 400);
    const vars = (Array.isArray(b.vars) ? b.vars : []).slice(0, t.vars).map((v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 300));
    if (vars.length < t.vars || vars.some((v: string) => !v)) return fail('Completa todos los datos de la plantilla.', 400);
    const c = await getConversationWithOrder(params.id);
    const result = await sendTemplate(params.id, { name: t.name, lang: t.lang }, vars);
    const body = fillBody(t.body, vars) + (t.buttons.length ? `\n\n${t.buttons.map((x) => `[${x}]`).join(' ')}` : '');
    await recordOutbound({ phone: params.id, name: c?.name || undefined, orderId: c?.order_id || undefined, type: 'template', body, result, by: await whoAmI(), template: t.name });
    if (!result.ok) return fail(`WhatsApp no la envió: ${result.error}`, 502);
    return NextResponse.json({ success: true });
  } catch (e: any) {
    return fail(e.message, errStatus(e));
  }
}
