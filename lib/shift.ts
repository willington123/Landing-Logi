// Modo turno: everything that needs a person now, one card at a time, the most urgent first. It adds no rules of its
// own about what is pending: calls come from lib/call-queue.ts and novelties from lib/novelty.ts.
import { queueTab } from '@/lib/call-queue';
import { asksToStop } from '@/lib/broadcast';
import { isClosingMessage } from '@/lib/crm';
import { WINDOW_MS } from '@/lib/home';
import { daysOpen, LATE_DAYS, type NoveltyItem, type OpenNovelty } from '@/lib/novelty';
import { normalizePhone } from '@/lib/phone';
import { plainWords } from '@/lib/shipping';
import type { OrderItem } from '@/lib/types';

export type ShiftKind = 'chat' | 'call' | 'novelty' | 'office';
export const SHIFT_KINDS: Record<ShiftKind, { one: string; many: string }> = {
  chat: { one: 'chat esperando', many: 'chats esperando' },
  call: { one: 'pedido por confirmar', many: 'pedidos por confirmar' },
  novelty: { one: 'novedad de entrega', many: 'novedades de entrega' },
  office: { one: 'paquete en oficina', many: 'paquetes en oficina' },
};

export interface ShiftChat {
  id: string; // phone, or m…/i… (Messenger / Instagram)
  name: string;
  lastInboundAt: string | null;
  since: string; // when it started waiting
  waiting: boolean; // the customer wrote last
  handoff: boolean; // the AI asked for a person
  note: string;
  order: { id: string; number: string; status: string; product: string; total: number } | null;
}
export interface ShiftOffice {
  order: OrderItem; // only the fields the card uses
  since: string;
  canText: boolean; // inside WhatsApp's 24 h window
}

export interface ShiftCard {
  key: string; // the same thing across refreshes
  pin: string; // changes when there is something new about it: then it comes back
  kind: ShiftKind;
  score: number;
  org: string; // '' = the session's store
  store: string;
  name: string;
  chatId: string;
  orderId: string;
  money: number;
  since: string;
  chat?: ShiftChat;
  order?: OrderItem;
  novelty?: OpenNovelty;
  canText?: boolean;
}

// Older than this isn't shown: Oficina keeps those under "Hace más de 3 días".
export const CHAT_DAYS = 3;
// A chat the AI should be answering and hasn't.
export const AI_SLOW_MS = 15 * 60_000;
// A new order gets this long to be confirmed by the customer, by WhatsApp, before asking for a call.
export const ORDER_REST_MS = 15 * 60_000;
// After telling the customer, the package or the novelty comes back if it's still there.
export const OFFICE_AGAIN_MS = 48 * 3600_000;
export const NOVELTY_AGAIN_MS = 24 * 3600_000;

const ms = (iso?: string | null) => (iso ? new Date(iso).getTime() || 0 : 0);

// The carrier left it at one of its offices for the customer to collect.
export const atOffice = (text?: string | null) => / (reclam[a-z]*|disponible|retir[aeo][a-z]*|recoger|recoge|esper[a-z]*)( [a-z]+){0,3} oficina /.test(plainWords(text || '')) && !/ (no|sin) (reclam|retir|recog)/.test(plainWords(text || ''));

// What a store's own automatic greeting says ("Gracias por comunicarte con…"): another business, not a customer asking.
const AUTO_GREETING = / gracias por (comunicar|contactar|escribir)[a-z]* | (en este momento|por el momento) no (podemos|puedo|estamos|nos) .*(responder|atender|disponib)/;

export interface ShiftMsg {
  direction: 'in' | 'out';
  type: string;
  body: string | null;
  status?: string | null;
}
// Of the chat's messages (newest first): what the customer wrote since somebody last answered really asks for an
// answer. An automatic notice (tracking number, mass send) after "ok gracias" doesn't make the chat wait again. null = there is nothing from the customer to judge by.
export function asksSomething(messages: ShiftMsg[]): boolean | null {
  let seen = false;
  let noticed = false; // something of ours went out after it
  for (const m of messages) {
    if (m.direction === 'out') {
      if (seen && m.type !== 'auto' && m.status !== 'failed') break;
      if (m.status !== 'failed') noticed = true;
      continue;
    }
    seen = true;
    const text = m.body || '';
    const button = m.type === 'button' || m.type === 'interactive';
    const nothing =
      m.type === 'reaction' ||
      m.type === 'sticker' ||
      isClosingMessage(text) ||
      asksToStop(text) ||
      AUTO_GREETING.test(plainWords(text)) ||
      (button && noticed && /^ (confirm|cancel)/.test(plainWords(text))); // already done by the button
    if (!nothing) return true;
  }
  return seen ? false : null;
}

export const orderChat = (o: OrderItem) => (o.whatsapp?.to || o.whatsappFrom || normalizePhone(o.phone || '')).replace(/\D/g, '');

export function shiftCards(store: { org: string; name: string }, data: { chats: ShiftChat[]; office: ShiftOffice[]; novelties: NoveltyItem[]; orders: OrderItem[] }, now: number): ShiftCard[] {
  const out: ShiftCard[] = [];
  const mark = (o: OrderItem): OrderItem => ({ ...o, ...(store.org ? { _org: store.org } : {}), ...(store.name ? { _store: store.name } : {}) });
  const add = (c: Omit<ShiftCard, 'org' | 'store' | 'key' | 'pin'>, id: string, stamp: string) => {
    const key = `${store.org}:${c.kind}:${id}`;
    out.push({ ...c, org: store.org, store: store.name, key, pin: `${key}|${stamp}` });
  };
  for (const c of data.chats) {
    const waited = now - ms(c.lastInboundAt);
    const left = WINDOW_MS - waited;
    const score = !c.waiting ? 60 : left <= 0 ? 55 : left < 2 * 3600_000 ? 100 : 90 + Math.min(9, waited / 3600_000);
    add({ kind: 'chat', score, name: c.name, chatId: c.id, orderId: c.order?.id || '', money: c.order && !['delivered', 'returned'].includes(c.order.status) ? c.order.total : 0, since: c.since, chat: c }, c.id, c.waiting ? c.lastInboundAt || '' : c.since);
  }
  // One card per customer at a time: answering the chat comes before calling about the order.
  const talking = new Set(out.map((c) => c.chatId));
  for (const { order: o, open } of data.novelties) {
    if (!open) continue;
    if (o.novelty?.sent && ms(o.novelty.at) >= ms(open.at) && now - ms(o.novelty.at) < NOVELTY_AGAIN_MS) continue;
    const days = daysOpen(open.since, now);
    add({ kind: 'novelty', score: days >= LATE_DAYS ? 75 : 65, name: o.customerName || 'Cliente', chatId: orderChat(o), orderId: o.id, money: Number(o.totalAmount) || 0, since: open.since, order: mark(o), novelty: open }, o.id, `${open.since}|${o.shipStatus?.at || ''}`);
  }
  const withNovelty = new Set(data.novelties.filter((x) => x.open).map((x) => x.order.id));
  for (const x of data.office) {
    if (withNovelty.has(x.order.id)) continue;
    add({ kind: 'office', score: 70 + Math.min(4, daysOpen(x.since, now)), name: x.order.customerName || 'Cliente', chatId: orderChat(x.order), orderId: x.order.id, money: Number(x.order.totalAmount) || 0, since: x.since, order: mark(x.order), canText: x.canText }, x.order.id, x.order.officeTold?.at || '');
  }
  for (const o of data.orders) {
    if (queueTab(o, now) !== 'now' || talking.has(orderChat(o))) continue;
    const age = now - ms(o.createdAt);
    const last = o.teamCalls?.[0];
    if (!last && age < ORDER_REST_MS) continue;
    const score = last ? (last.outcome === 'later' ? 85 : 50 - Math.min(9, o.teamCalls!.length)) : age < 2 * 3600_000 ? 80 : age < 24 * 3600_000 ? 62 : 58;
    add({ kind: 'call', score, name: o.customerName || 'Cliente', chatId: orderChat(o), orderId: o.id, money: Number(o.totalAmount) || 0, since: o.createdAt, order: mark(o) }, o.id, last?.at || '');
  }
  return out;
}
export const sortShift = (list: ShiftCard[]) => [...list].sort((a, b) => b.score - a.score || b.money - a.money || a.key.localeCompare(b.key));

// What was done today, in this browser.
export interface ShiftTally {
  day: string;
  done: Record<ShiftKind, number>;
  confirmed: number;
  orders: Record<string, number>; // order → value, so one order attended twice counts once
}
export const newTally = (day: string): ShiftTally => ({ day, done: { chat: 0, call: 0, novelty: 0, office: 0 }, confirmed: 0, orders: {} });
export const tallyDone = (t: ShiftTally) => Object.values(t.done).reduce((n, x) => n + x, 0);
export const tallyMoney = (t: ShiftTally) => Object.values(t.orders).reduce((n, x) => n + x, 0);

export function officeMessage(o: OrderItem): string {
  const first = (o.customerName || '').trim().split(/\s+/)[0] || '';
  const name = first ? ` ${first[0].toUpperCase()}${first.slice(1).toLowerCase()}` : '';
  return `Hola${name} 👋 Tu pedido${o.productName ? ` de ${o.productName}` : ''} ya está en la oficina${o.carrier ? ` de ${o.carrier}` : ' de la transportadora'}, listo para que lo recojas.${o.trackingNumber ? ` Tu número de guía es ${o.trackingNumber}.` : ''} Lleva tu cédula. ¿Qué día puedes pasar por él?`;
}
