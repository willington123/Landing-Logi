// Notices on the phone or computer with Konnexa closed (Web Push). The keys that sign them are created once and
// kept in platform_settings ("push_keys"); each person's devices in "push_subs" ({ userId: [device, …] }).
// A notice goes to the person the chat is assigned to, or else to everyone in the store who may see it.
import webpush from 'web-push';
import { rawDb } from '@/lib/server/supabase';
import { listMembers } from '@/lib/server/accounts';
import { getAgents, getAssignments } from '@/lib/server/crm-store';
import { requestOrgSync } from '@/lib/server/tenant';
import { callLinkUrl, type PhoneCallLink } from '@/lib/call-queue';
import { prettyPhone } from '@/lib/phone';

export type PushMode = 'all' | 'handoff'; // every message a person must answer, or only "esperan asesor"
export interface PushDevice {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  mode: PushMode;
  orders?: boolean; // new orders too (on unless turned off)
  ua: string;
  at: string;
}
const MAX_DEVICES = 6;

async function readRow<T>(id: string): Promise<T | null> {
  const { data, error } = await rawDb().from('platform_settings').select('data').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.data as T) ?? null;
}
async function writeRow(id: string, data: unknown) {
  const { error } = await rawDb().from('platform_settings').upsert({ id, data });
  if (error) throw new Error(error.message);
}

let keys: { publicKey: string; privateKey: string } | null = null;
async function vapid() {
  if (keys) return keys;
  const env = { publicKey: (process.env.VAPID_PUBLIC_KEY || '').trim(), privateKey: (process.env.VAPID_PRIVATE_KEY || '').trim() };
  if (env.publicKey && env.privateKey) return (keys = env);
  let saved = await readRow<{ publicKey: string; privateKey: string }>('push_keys');
  if (!saved?.publicKey) {
    saved = webpush.generateVAPIDKeys();
    await writeRow('push_keys', saved);
    // Two servers may create keys at once: everyone uses the pair that ended up saved.
    saved = (await readRow<{ publicKey: string; privateKey: string }>('push_keys')) || saved;
  }
  return (keys = saved);
}
export const pushPublicKey = async () => (await vapid()).publicKey;

type Subs = Record<string, PushDevice[]>;
const readSubs = async () => (await readRow<Subs>('push_subs')) || {};

const validSub = (s: any) =>
  typeof s?.endpoint === 'string' && /^https:\/\/[\w.-]+\//.test(s.endpoint) && s.endpoint.length < 1000 && typeof s?.keys?.p256dh === 'string' && typeof s?.keys?.auth === 'string' && s.keys.p256dh.length < 200 && s.keys.auth.length < 100;

export async function saveDevice(userId: string, sub: any, mode: PushMode, ua: string, orders = true) {
  if (!validSub(sub)) throw Object.assign(new Error('Este navegador no entregó una suscripción válida.'), { status: 400 });
  const all = await readSubs();
  // A device belongs to whoever signed in on it last.
  for (const uid of Object.keys(all)) {
    all[uid] = all[uid].filter((d) => d.endpoint !== sub.endpoint);
    if (!all[uid].length) delete all[uid];
  }
  const mine = all[userId] || [];
  mine.push({ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth }, mode: mode === 'handoff' ? 'handoff' : 'all', orders, ua: ua.slice(0, 120), at: new Date().toISOString() });
  all[userId] = mine.slice(-MAX_DEVICES);
  await writeRow('push_subs', all);
}
export async function removeDevice(userId: string, endpoint: string) {
  const all = await readSubs();
  if (!all[userId]) return;
  all[userId] = all[userId].filter((d) => d.endpoint !== endpoint);
  if (!all[userId].length) delete all[userId];
  await writeRow('push_subs', all);
}
export async function deviceState(userId: string, endpoint: string | null) {
  const mine = (await readSubs())[userId] || [];
  const d = endpoint ? mine.find((x) => x.endpoint === endpoint) : null;
  return { subscribed: Boolean(d), mode: d?.mode || 'all', orders: d?.orders !== false, devices: mine.length };
}

export interface PushNotice {
  url?: string; // page it opens, when it isn't the usual one for its kind
  kind: 'handoff' | 'message' | 'order' | 'alert'; // alert = the store's AI stopped (no Claude credits…)
  chatId: string;
  title: string;
  body: string;
}

// Who should hear about this chat: its assignee (if that person has an account), else everyone in the store
// except members who only see their own chats.
async function recipients(orgId: string, chatId: string): Promise<string[]> {
  const [members, agents, assign] = await Promise.all([listMembers(orgId), getAgents().catch(() => []), getAssignments().catch(() => ({}) as Record<string, string>)]);
  const inStore = new Set(members.map((m) => m.userId));
  const assignee = agents.find((a) => a.id === assign[chatId]);
  if (assignee?.userId && inStore.has(assignee.userId)) return [assignee.userId];
  const restricted = new Set(agents.filter((a) => a.onlyAssigned && a.userId).map((a) => a.userId as string));
  return members.filter((m) => m.role !== 'member' || !restricted.has(m.userId)).map((m) => m.userId);
}

interface Payload {
  kind: PushNotice['kind'] | 'test' | 'call';
  title: string;
  body: string;
  url: string;
  tag: string;
}

// Sends one notice to the given devices; forgets the ones the phone unsubscribed. Returns how many got it.
async function deliver(targets: PushDevice[], p: Payload, ttl = 3600): Promise<number> {
  if (!targets.length) return 0;
  const k = await vapid();
  const payload = JSON.stringify({ ...p, title: p.title.slice(0, 80), body: p.body.replace(/\s+/g, ' ').slice(0, 160) });
  const gone: string[] = [];
  let sent = 0;
  await Promise.all(
    targets.map(async (d) => {
      try {
        await webpush.sendNotification({ endpoint: d.endpoint, keys: d.keys }, payload, {
          vapidDetails: { subject: 'mailto:soporte@konnexa.lat', publicKey: k.publicKey, privateKey: k.privateKey },
          TTL: ttl,
          urgency: 'high',
          timeout: 8000,
        });
        sent++;
      } catch (e: any) {
        if (e?.statusCode === 404 || e?.statusCode === 410) gone.push(d.endpoint); // the device unsubscribed
        else console.error('Aviso push: no se pudo enviar', e?.statusCode || e?.message || e);
      }
    }),
  );
  if (gone.length) {
    const fresh = await readSubs();
    for (const uid of Object.keys(fresh)) {
      fresh[uid] = fresh[uid].filter((d) => !gone.includes(d.endpoint));
      if (!fresh[uid].length) delete fresh[uid];
    }
    await writeRow('push_subs', fresh);
  }
  return sent;
}

// Never throws: a notice that can't be sent must not break the reply to the customer.
export async function pushToStore(n: PushNotice, orgId = requestOrgSync()): Promise<number> {
  try {
    if (!orgId) return 0;
    const all = await readSubs();
    if (!Object.keys(all).length) return 0;
    const users = (await recipients(orgId, n.chatId)).filter((u) => all[u]?.length);
    const targets = users.flatMap((u) => all[u].filter((d) => (n.kind === 'order' ? d.orders !== false : n.kind === 'handoff' || n.kind === 'alert' || d.mode === 'all')));
    const url = n.url ? n.url : n.kind === 'alert' ? '/automations#asistente' : n.kind === 'order' ? `/orders?q=${encodeURIComponent(n.chatId)}` : `/crm?c=${encodeURIComponent(n.chatId)}`;
    return await deliver(targets, { kind: n.kind, title: n.title, body: n.body, url, tag: `${n.kind === 'order' ? 'order' : n.kind === 'alert' ? 'alert' : 'chat'}-${n.chatId}` });
  } catch (e) {
    console.error('Aviso push', e);
    return 0;
  }
}

// A new order (landing, Shopify, the assistant…): "💰 ¡Nuevo pedido! $129.900". Orders typed by the team don't
// notify. Waits at most 4 s so the customer's checkout never hangs on it.
export async function pushNewOrder(order: { orderNumber: string; customerName: string; productName: string; comboName?: string; totalAmount: number; city?: string; source?: string }) {
  if (order.source === 'manual') return 0;
  const money = '$' + new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 }).format(Number(order.totalAmount) || 0);
  const product = order.comboName && order.comboName.includes(order.productName) ? order.comboName : [order.productName, order.comboName].filter(Boolean).join(' · ');
  const from = order.source === 'shopify' ? ' (Shopify)' : order.source === 'whatsapp_bot' ? ' (WhatsApp)' : '';
  const send = pushToStore({ kind: 'order', chatId: order.orderNumber, title: `💰 ¡Nuevo pedido! ${money}`, body: `${order.customerName || 'Cliente'} · ${product}${order.city ? ` · ${order.city}` : ''}${from}` });
  return Promise.race([send, new Promise<number>((r) => setTimeout(() => r(0), 4000))]);
}

// "Llamar" on the computer: the number appears on this person's own phone, ready to dial (Llamadas). A web page can't
// start a call by itself: the person taps the notice and then "Llamar". Not delivered after 2 minutes.
const isPhone = (d: PushDevice) => /android|iphone/i.test(d.ua);
export const myPhones = async (userId: string) => ((await readSubs())[userId] || []).filter(isPhone);
export async function pushCall(userId: string, l: PhoneCallLink): Promise<{ phones: number; sent: number }> {
  const phones = await myPhones(userId);
  const sent = await deliver(phones, { kind: 'call', title: `📞 Llamar a ${l.name || prettyPhone(l.tel)}`, body: `${prettyPhone(l.tel)} · Toca para llamar con tu SIM`, url: callLinkUrl(l), tag: 'call' }, 120);
  return { phones: phones.length, sent };
}

// "Probar aviso": a sample order notice to this person's own devices.
export async function pushTest(userId: string): Promise<number> {
  const mine = (await readSubs())[userId] || [];
  return deliver(mine, { kind: 'test', title: '💰 ¡Nuevo pedido! $129.900', body: 'Así te llegan los pedidos: Laura Gómez · Crema facial x2 · Medellín', url: '/orders', tag: 'konnexa-test' });
}
