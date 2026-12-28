import { NextRequest } from 'next/server';
import { cloudEnabled, db } from '@/lib/server/db';
import { chatScope, getAssignments } from '@/lib/server/crm-store';
import { fail, failFrom, ok } from '@/lib/server/http';
import { findOrders, matcher } from '@/lib/server/order-facts';
import { parseSearch, type ChatHit, type OrderHit } from '@/lib/global-search';
import { normalizePhone } from '@/lib/phone';

export const dynamic = 'force-dynamic';

const LOOK = 60; // rows read before the exact comparison
const MAX = 8;

// The search of every page: orders by number, customer, phone or guide, and chats by name or phone, in one store
// (x-kx-org picks another). Members who only see their chats get only those.
export async function GET(req: NextRequest) {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    const { text, digits, valid } = parseSearch(req.nextUrl.searchParams.get('q') || '');
    if (!valid) return ok({ orders: [], chats: [] });
    const { like, phoneLike, hasWords, hasDigits } = matcher(text, digits);
    const d = await db();
    const chatFields = [`name.ilike.${like}`];
    if (phoneLike) chatFields.push(`id.ilike.${phoneLike}`);
    const [found, convs, scope] = await Promise.all([
      findOrders(text, MAX),
      d.from('wa_conversations').select('id, name, last_message, last_message_at').or(chatFields.join(',')).order('last_message_at', { ascending: false }).limit(LOOK),
      chatScope(),
    ]);
    if (convs.error) throw new Error(convs.error.message);

    const orders: OrderHit[] = found.map(({ order: o, at }) => ({
      id: o.id,
      orderNumber: String(o.orderNumber || ''),
      status: o.status,
      createdAt: o.createdAt || at,
      customerName: o.customerName || '',
      phone: o.phone || '',
      city: o.city || '',
      productName: o.productName || '',
      trackingNumber: o.trackingNumber || '',
      totalAmount: Number(o.totalAmount) || 0,
    }));

    // The chats of the customers found too: an order number also leads to its conversation.
    let chats: any[] = (convs.data || []).filter((c: any) => hasWords(c.name) || hasDigits(c.id));
    const phones = Array.from(new Set(found.map(({ order: o }) => normalizePhone(o.phone || '', (o as { country?: string }).country)).filter((p) => p && !chats.some((c) => c.id === p))));
    if (phones.length) {
      const { data } = await d.from('wa_conversations').select('id, name, last_message, last_message_at').in('id', phones);
      chats = [...chats, ...(data || [])];
    }
    if (scope.restricted) {
      const assign = await getAssignments(chats.map((c) => c.id));
      chats = chats.filter((c) => assign[c.id] === scope.agentId);
    }
    const chatHits: ChatHit[] = chats.slice(0, MAX).map((c) => ({ id: c.id, name: c.name || null, lastMessage: c.last_message || null, at: c.last_message_at || null }));
    return ok({ orders, chats: chatHits });
  } catch (e: any) {
    return failFrom(e);
  }
}
