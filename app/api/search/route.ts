import { NextRequest } from 'next/server';
import { cloudEnabled, db } from '@/lib/server/db';
import { chatScope, getAssignments } from '@/lib/server/crm-store';
import { fail, failFrom, ok } from '@/lib/server/http';
import { parseSearch, plainText, type ChatHit, type OrderHit } from '@/lib/global-search';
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
    // Vowels, ñ and signs match any one letter in the database (accents, and nothing typed can alter the query);
    // the exact comparison without accents is done here.
    const words = plainText(text).split(' ').filter(Boolean);
    const like = (t: string) => `"%${plainText(t).split(' ').filter(Boolean).map((w) => w.replace(/[^a-z0-9]|[aeioun]/g, '_')).join('%')}%"`;
    const hasWords = (v: unknown) => words.every((w) => plainText(String(v || '')).includes(w));
    const hasDigits = (v: unknown) => Boolean(digits) && String(v || '').replace(/\D/g, '').includes(digits);
    // A phone may be saved with spaces: 300 123 4567.
    const phoneLike = digits.length >= 6 ? `"%${digits.slice(0, 3)}%${digits.slice(3, 6)}%${digits.slice(6)}%"` : digits ? `"%${digits}%"` : '';

    const d = await db();
    const fields = [`order_number.ilike.${like(text)}`, `data->>customerName.ilike.${like(text)}`, `data->>trackingNumber.ilike.${like(text)}`];
    if (phoneLike) fields.push(`data->>phone.ilike.${phoneLike}`, `data->>trackingNumber.ilike.${phoneLike}`);
    const chatFields = [`name.ilike.${like(text)}`];
    if (phoneLike) chatFields.push(`id.ilike.${phoneLike}`);
    const [found, convs, scope] = await Promise.all([
      d.from('orders').select('data, status, created_at').or(fields.join(',')).order('created_at', { ascending: false }).limit(LOOK),
      d.from('wa_conversations').select('id, name, last_message, last_message_at').or(chatFields.join(',')).order('last_message_at', { ascending: false }).limit(LOOK),
      chatScope(),
    ]);
    if (found.error) throw new Error(found.error.message);
    if (convs.error) throw new Error(convs.error.message);

    const rows = (found.data || [])
      .map((r: any) => ({ o: r.data || {}, status: r.status, at: r.created_at }))
      .filter(({ o }) => hasWords(o.orderNumber) || hasWords(o.customerName) || hasWords(o.trackingNumber) || hasDigits(o.phone) || hasDigits(o.trackingNumber))
      .slice(0, MAX);
    const orders: OrderHit[] = rows.map(({ o, status, at }) => ({
      id: o.id,
      orderNumber: String(o.orderNumber || ''),
      status,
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
    const phones = Array.from(new Set(rows.map(({ o }) => normalizePhone(o.phone || '', o.country)).filter((p) => p && !chats.some((c) => c.id === p))));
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
