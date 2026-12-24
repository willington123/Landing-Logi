import { NextRequest, NextResponse } from 'next/server';
import { cloudEnabled } from '@/lib/server/db';
import { fixTemplateSummaries, getConversation, getConversationWithOrder, restoreMissingChats, listMessages, recordOutbound, restoreConfirmation } from '@/lib/server/wa-store';
import { insideServiceWindow, sendText, whatsappEnabled } from '@/lib/server/whatsapp';
import { getBotSettings, setBotState } from '@/lib/server/bot';
import { assertCanSeeChat, getAgents, myAgent, othersOnChat, touchPresence } from '@/lib/server/crm-store';
import { sessionUserId } from '@/lib/server/tenant';
import { getUser } from '@/lib/server/accounts';
import { chatName } from '@/lib/server/who';
import { CHAT_ID_RE, isSocialChat } from '@/lib/social';

export const dynamic = 'force-dynamic';

const validId = (id: string) => CHAT_ID_RE.test(id);

// The team member writing: their name in the team list, else their account name or email.
async function whoAmI(): Promise<{ uid: string; name: string } | undefined> {
  const uid = sessionUserId();
  if (!uid) return undefined;
  const agent = await myAgent(await getAgents()).catch(() => null);
  if (agent) return { uid, name: agent.name };
  const user = await getUser(uid).catch(() => null);
  return { uid, name: (user?.name || user?.email?.split('@')[0] || 'Equipo').slice(0, 60) };
}

// Admin: messages of one conversation (oldest first) plus the conversation itself.
// ?here=0|1 (the chat stays open; 1 = the person is writing): only what may have changed, and notes that they are on it.
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  if (!cloudEnabled()) return NextResponse.json({ success: false, error: 'La base de datos no está configurada.' }, { status: 503 });
  if (!validId(params.id)) return NextResponse.json({ success: false, error: 'Conversación no válida.' }, { status: 400 });
  try {
    // Pedidos, with the mouse on an order: the last messages, to read only (it isn't marked as read nor as open).
    if (req.nextUrl.searchParams.get('peek')) {
      await assertCanSeeChat(params.id);
      const [conversation, messages] = await Promise.all([getConversation(params.id), listMessages(params.id, 15)]);
      if (!conversation) return NextResponse.json({ success: false, error: 'Conversación no encontrada.' }, { status: 404 });
      return NextResponse.json({ success: true, messages, lastIn: conversation.last_inbound_at || null });
    }
    const here = req.nextUrl.searchParams.get('here');
    if (here !== null) {
      const allowed = assertCanSeeChat(params.id);
      const [, conversation, messages, others] = await Promise.all([
        allowed,
        getConversationWithOrder(params.id),
        listMessages(params.id),
        touchPresence(params.id, here === '1', chatName, allowed).catch(() => []),
      ]);
      if (conversation) return NextResponse.json({ success: true, conversation, messages, canReply: insideServiceWindow(conversation.last_inbound_at), others });
    }
    await assertCanSeeChat(params.id);
    let conversation = await getConversationWithOrder(params.id);
    // Opened from an order whose confirmation went out but whose chat wasn't saved: create it now.
    if (!conversation && (await restoreMissingChats([params.id]).catch(() => 0))) conversation = await getConversationWithOrder(params.id);
    if (!conversation) return NextResponse.json({ success: false, error: 'Conversación no encontrada.' }, { status: 404 });
    let messages = await listMessages(params.id);
    if (await restoreConfirmation(params.id, conversation.order_id, messages).catch(() => false)) messages = await listMessages(params.id);
    messages = await fixTemplateSummaries(params.id, messages, conversation.last_message).catch(() => messages);
    const others = await othersOnChat(params.id).catch(() => []);
    return NextResponse.json({ success: true, conversation, messages, canReply: insideServiceWindow(conversation.last_inbound_at), others });
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message }, { status: [401, 402, 403].includes((e as any)?.status) ? (e as any).status : 500 });
  }
}

// Admin: free-text reply. Only allowed within 24 h of the customer's last message.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  if (!cloudEnabled()) return NextResponse.json({ success: false, error: 'La base de datos no está configurada.' }, { status: 503 });
  if (!validId(params.id)) return NextResponse.json({ success: false, error: 'Conversación no válida.' }, { status: 400 });
  if (!isSocialChat(params.id) && !(await whatsappEnabled())) return NextResponse.json({ success: false, error: 'WhatsApp no está configurado.' }, { status: 503 });
  try {
    await assertCanSeeChat(params.id);
    const { text } = await req.json().catch(() => ({}));
    const body = String(text ?? '').trim().slice(0, 4096);
    if (!body) return NextResponse.json({ success: false, error: 'Escribe un mensaje.' }, { status: 400 });

    const conversation = await getConversationWithOrder(params.id);
    if (!conversation) return NextResponse.json({ success: false, error: 'Conversación no encontrada.' }, { status: 404 });
    if (!insideServiceWindow(conversation.last_inbound_at)) {
      return NextResponse.json(
        {
          success: false,
          code: 'outside_window',
          error: isSocialChat(params.id)
            ? 'Han pasado más de 24 horas desde el último mensaje del cliente: Messenger e Instagram no dejan escribirle hasta que vuelva a escribir.'
            : 'Han pasado más de 24 horas desde el último mensaje del cliente. WhatsApp solo permite escribirle con una plantilla aprobada.',
        },
        { status: 409 },
      );
    }
    const result = await sendText(params.id, body);
    await recordOutbound({ phone: params.id, type: 'text', body, result, by: await whoAmI() });
    if (!result.ok) return NextResponse.json({ success: false, error: `WhatsApp rechazó el mensaje: ${result.error}` }, { status: 502 });
    // A person answered: the AI assistant stops answering this chat until it's handed back.
    if ((await getBotSettings().catch(() => null))?.enabled) {
      await setBotState(params.id, { paused: true, pausedAt: new Date().toISOString(), reason: 'human', note: undefined }).catch(() => {});
    }
    return NextResponse.json({ success: true, messageId: result.messageId });
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message }, { status: [401, 402, 403].includes((e as any)?.status) ? (e as any).status : 500 });
  }
}
