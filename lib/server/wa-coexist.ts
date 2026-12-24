// WhatsApp coexistence: the store keeps its number in the WhatsApp Business app (it scanned a QR in "Conectar con
// Facebook") and uses the same number here. Meta then also sends what is written on the phone, the earlier chats,
// the phone's contacts and whether the number was disconnected.
import { randomUUID } from 'crypto';
import { db, settingRow } from '@/lib/server/db';
import { rawDb } from '@/lib/server/supabase';
import { runWithOrg } from '@/lib/server/tenant';
import { graphPost } from '@/lib/server/integrations-api';
import { orgForWhatsAppNumber } from '@/lib/server/integrations';
import { getBotSettings, personAnswered, setBotState } from '@/lib/server/bot';
import { isoTime, messageText } from '@/lib/server/whatsapp';
import { getConversation, preview } from '@/lib/server/wa-store';
import type { CoexistState } from '@/lib/wa-coexist';

const STATE = 'wa_coexist';
const CONTACTS = 'wa_contacts'; // names in the phone's address book (the earlier chats come without names)
const MAX_CONTACTS = 10_000;
export const PHONE_PERSON = { uid: 'phone', name: 'Celular' }; // who "wrote" what was sent from the phone
const DAY = 86400_000;
const DECLINED = 2593109; // the store chose not to share its chats

const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '');
const isPhone = (v: string) => /^\d{7,15}$/.test(v);

export const coexistState = async () => (await settingRow<CoexistState>(STATE)) || {};
async function patchState(fn: (s: CoexistState) => CoexistState) {
  const { error } = await (await db()).from('settings').upsert({ id: STATE, data: fn(await coexistState()) });
  if (error) throw new Error(error.message);
}
export async function forgetCoexist() {
  await (await db()).from('settings').delete().in('id', [STATE, CONTACTS]);
}

// Asks Meta for the phone's contacts and earlier chats. Only within 24 h of connecting, and once each: what was
// already accepted isn't asked again.
export async function requestSync(token: string, phoneNumberId: string, fresh: boolean) {
  const s: CoexistState = fresh ? { since: new Date().toISOString() } : await coexistState();
  if (!fresh && (!s.since || Date.now() - Date.parse(s.since) > DAY)) throw Object.assign(new Error('Meta solo deja traer los chats en las primeras 24 horas después de conectar.'), { userFacing: true });
  const ask = async (type: string) => {
    try {
      await graphPost(`${phoneNumberId}/smb_app_data`, token, { messaging_product: 'whatsapp', sync_type: type });
      return { ok: true };
    } catch (e: any) {
      return { ok: false, error: String(e?.message || e).slice(0, 200) };
    }
  };
  // Saved first: Meta's notices may arrive before the second answer.
  if (fresh) await patchState(() => s);
  const contacts = s.contacts?.ok ? s.contacts : await ask('smb_app_state_sync');
  const history = s.history?.ok ? s.history : await ask('history');
  await patchState((now) => ({ ...now, contacts, history }));
}

// ---------- notices ----------

// Everything Meta sends for coexistence, plus messages edited or deleted by either side. Only for notices signed
// with the platform app's secret. Never throws: a non-200 makes Meta send the whole batch again.
export async function processCoexist(body: any) {
  if (body?.object !== 'whatsapp_business_account') return;
  for (const entry of body.entry || []) {
    for (const change of entry.changes || []) {
      const v = change.value || {};
      try {
        if (change.field === 'account_update') {
          await accountUpdate(entry, v);
          continue;
        }
        const work = FIELDS[change.field as string];
        if (!work || (change.field === 'messages' && !(v.messages || []).some(isChange))) continue;
        const org = await orgForWhatsAppNumber(String(v.metadata?.phone_number_id || ''));
        if (org) await runWithOrg(org, () => work(v));
      } catch (e) {
        console.error('WhatsApp en el celular:', change.field, e);
      }
    }
  }
}

const said = (m: any) => messageText(m).text || String(m.interactive?.body?.text || '') || `[${m.type}]`;
const isChange = (m: any) => m?.type === 'edit' || m?.type === 'revoke';
const FIELDS: Record<string, (v: any) => Promise<void>> = {
  messages: async (v) => {
    for (const m of v.messages || []) if (isChange(m)) await changeMessage(m);
  },
  smb_message_echoes: async (v) => {
    for (const m of v.message_echoes || []) await (isChange(m) ? changeMessage(m) : phoneMessage(m));
  },
  smb_app_state_sync: (v) => saveContacts(v.state_sync || []),
  history: importHistory,
};

// A message edited or deleted in WhatsApp: the chat here shows the same.
async function changeMessage(m: any) {
  const original = m[m.type]?.original_message_id;
  if (!original) return;
  const d = await db();
  const { data: row } = await d.from('wa_messages').select('id, conversation_id, body, payload').eq('wa_message_id', original).maybeSingle();
  if (!row) return;
  const by = (row.payload as any)?.by;
  let next: { type: string; body: string; payload: any };
  if (m.type === 'revoke') next = { type: 'text', body: '🚫 Mensaje eliminado', payload: { revoked: true, ...(by ? { by } : {}) } };
  else {
    const edited = m.edit?.message;
    if (!edited?.type) return;
    next = { type: edited.type, body: messageText(edited).text, payload: { ...edited, ...(by ? { by } : {}) } };
    if (!next.body) return;
  }
  await d.from('wa_messages').update(next).eq('id', row.id);
  await d.from('wa_conversations').update({ last_message: preview(next.body) }).eq('id', row.conversation_id).eq('last_message', preview(String(row.body || '')));
}

// Written on the phone (or on WhatsApp Web linked to it): saved as a person's answer.
async function phoneMessage(m: any) {
  const to = digits(m?.to);
  if (!m?.id || !isPhone(to) || m.type === 'reaction') return;
  const at = isoTime(m.timestamp);
  const text = said(m);
  const d = await db();
  const existing = await getConversation(to);
  if (!existing) {
    const { error } = await d.from('wa_conversations').upsert({ id: to, name: (await contactNames())[to] || null, unread_count: 0 }, { onConflict: 'org_id,id', ignoreDuplicates: true });
    if (error) throw new Error(error.message);
  }
  const { data, error } = await d
    .from('wa_messages')
    .upsert(
      { id: randomUUID(), conversation_id: to, wa_message_id: m.id, direction: 'out', type: m.type, body: text, status: 'sent', order_id: existing?.order_id || null, payload: { ...m, by: PHONE_PERSON }, created_at: at },
      { onConflict: 'wa_message_id', ignoreDuplicates: true },
    )
    .select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) return; // already delivered
  const lastIn = existing?.last_inbound_at ? Date.parse(existing.last_inbound_at) : 0;
  const t = Date.parse(at);
  if (!existing?.last_message_at || t >= Date.parse(existing.last_message_at)) {
    const { error: e2 } = await d.from('wa_conversations').update({ last_message: preview(text), last_message_at: at, ...(t >= lastIn ? { unread_count: 0 } : {}), updated_at: new Date().toISOString() }).eq('id', to);
    if (e2) throw new Error(e2.message);
  }
  // The WhatsApp Business app's own greeting or away message goes out right after the customer writes: that isn't a
  // person, so the assistant keeps answering.
  if (lastIn && t - lastIn >= 0 && t - lastIn <= 3000) return;
  await personAnswered(to).catch(() => {});
  if ((await getBotSettings().catch(() => null))?.enabled) await setBotState(to, { paused: true, pausedAt: new Date().toISOString(), reason: 'human', note: undefined }).catch(() => {});
}

// ---------- contacts ----------

const contactNames = async () => (await settingRow<Record<string, string>>(CONTACTS)) || {};

async function saveContacts(list: any[]) {
  const all = await contactNames();
  const added: Record<string, string> = {};
  for (const x of list) {
    const phone = digits(x?.contact?.phone_number);
    if (x?.type !== 'contact' || !isPhone(phone)) continue;
    const name = String(x.contact.full_name || x.contact.first_name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (x.action === 'remove') delete all[phone];
    else if (name) added[phone] = all[phone] = name;
  }
  const d = await db();
  const { error } = await d.from('settings').upsert({ id: CONTACTS, data: Object.fromEntries(Object.entries(all).slice(-MAX_CONTACTS)) });
  if (error) throw new Error(error.message);
  // Chats that only show a number get the name.
  const phones = Object.keys(added);
  for (let i = 0; i < phones.length; i += 200) {
    const { data } = await d.from('wa_conversations').select('id').is('name', null).in('id', phones.slice(i, i + 200));
    for (const c of data || []) await d.from('wa_conversations').update({ name: added[c.id as string] }).eq('id', c.id).is('name', null);
  }
}

// ---------- earlier chats ----------

const STATUS: Record<string, string> = { ERROR: 'failed', PENDING: 'sent', SENT: 'sent', DELIVERED: 'delivered', READ: 'read', PLAYED: 'read' };
const PLACEHOLDER = 'media_placeholder'; // the file itself comes later in another notice (last 14 days only)

type Row = { id: string; conversation_id: string; wa_message_id: string; direction: 'in' | 'out'; type: string; body: string; status: string; payload: any; created_at: string };

function historyRow(m: any, customer: string, out: boolean): Row {
  return {
    id: randomUUID(),
    conversation_id: customer,
    wa_message_id: m.id,
    direction: out ? 'out' : 'in',
    type: m.type === PLACEHOLDER ? 'text' : m.type || 'text',
    body: (m.type === PLACEHOLDER ? '📎 Archivo (está en el celular)' : said(m)).slice(0, 8000),
    status: out ? STATUS[m.history_context?.status] || 'sent' : 'received',
    payload: { ...m, imported: true, ...(out ? { by: PHONE_PERSON } : {}) },
    created_at: isoTime(m.timestamp),
  };
}

// Earlier chats are only for reading: they don't count as unread, start no flow nor the assistant, and don't set
// last_inbound_at (what they wrote before connecting doesn't open the 24 h window, and follow-ups read that date).
async function importHistory(v: any) {
  const rows: Row[] = [];
  let progress = 0;
  for (const h of v.history || []) {
    if ((h.errors || []).some((e: any) => Number(e?.code) === DECLINED)) {
      await patchState((s) => ({ ...s, declined: true }));
      continue;
    }
    progress = Math.max(progress, Number(h.metadata?.progress) || 0);
    for (const t of h.threads || []) {
      const customer = digits(t.context?.wa_id || t.id);
      if (!isPhone(customer)) continue;
      for (const m of t.messages || []) if (m?.id && m.type !== 'reaction' && !isChange(m)) rows.push(historyRow(m, customer, Boolean(m.from) && digits(m.from) !== customer));
    }
  }
  await saveHistory(rows);
  await saveHistoryFiles(v.messages || [], digits(v.metadata?.display_phone_number));
  if (rows.length || progress) await patchState((s) => ({ ...s, progress: Math.max(s.progress || 0, progress), lastAt: new Date().toISOString() }));
}

async function saveHistory(rows: Row[]) {
  if (!rows.length) return;
  const d = await db();
  const newest = new Map<string, Row>();
  for (const r of rows) if (!newest.has(r.conversation_id) || newest.get(r.conversation_id)!.created_at < r.created_at) newest.set(r.conversation_id, r);
  const names = await contactNames();
  const chats = Array.from(newest.values());
  for (let i = 0; i < chats.length; i += 200) {
    const part = chats.slice(i, i + 200);
    const { data: made, error } = await d
      .from('wa_conversations')
      .upsert(
        part.map((r) => ({ id: r.conversation_id, name: names[r.conversation_id] || null, unread_count: 0, last_message: preview(r.body), last_message_at: r.created_at })),
        { onConflict: 'org_id,id', ignoreDuplicates: true },
      )
      .select('id');
    if (error) throw new Error(error.message);
    const isNew = new Set((made || []).map((c: any) => c.id));
    // Chats that were already here: only if this message is newer than what they show.
    const old = part.filter((r) => !isNew.has(r.conversation_id));
    if (!old.length) continue;
    const { data: now } = await d.from('wa_conversations').select('id, last_message_at').in('id', old.map((r) => r.conversation_id));
    const shown = new Map((now || []).map((c: any) => [c.id as string, c.last_message_at as string | null]));
    for (const r of old) {
      const at = shown.get(r.conversation_id);
      if (!at || Date.parse(at) < Date.parse(r.created_at)) await d.from('wa_conversations').update({ last_message: preview(r.body), last_message_at: r.created_at }).eq('id', r.conversation_id);
    }
  }
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await d.from('wa_messages').upsert(rows.slice(i, i + 500), { onConflict: 'wa_message_id', ignoreDuplicates: true });
    if (error) throw new Error(error.message);
  }
}

// The photo, audio or document of a message that came as a placeholder.
async function saveHistoryFiles(list: any[], store: string) {
  const d = await db();
  for (const m of list) {
    if (!m?.id || !m.type) continue;
    const { data: row } = await d.from('wa_messages').select('id, payload').eq('wa_message_id', m.id).maybeSingle();
    if (row) {
      const old = row.payload as any;
      if (old?.type !== PLACEHOLDER) continue;
      await d.from('wa_messages').update({ type: m.type, body: messageText(m).text, payload: { ...m, imported: true, ...(old.by ? { by: old.by } : {}) } }).eq('id', row.id);
      continue;
    }
    // It arrived before its chat: saved whole, and the placeholder is ignored later.
    const from = digits(m.from);
    const customer = from && from !== store ? from : digits(m.to);
    if (isPhone(customer) && customer !== store) await saveHistory([historyRow(m, customer, from === store)]);
  }
}

// ---------- connection ----------

// The number stopped being shared with Konnexa (unlinked on the phone, app not opened for days…), or came back.
async function accountUpdate(entry: any, v: any) {
  const gone = (v.event === 'PARTNER_REMOVED' && v.disconnection_info) || v.event === 'ACCOUNT_OFFBOARDED';
  if (!gone && v.event !== 'ACCOUNT_RECONNECTED') return;
  const waba = digits(v.waba_info?.waba_id || entry.id);
  if (!waba) return;
  const at = Number(entry.time) ? new Date(Number(entry.time) * (Number(entry.time) > 1e12 ? 1 : 1000)).toISOString() : new Date().toISOString();
  const { data } = await rawDb().from('settings').select('org_id, data').eq('id', 'integrations').eq('data->whatsapp->>wabaId', waba);
  for (const r of data || []) {
    const wa = (r.data as any)?.whatsapp;
    if (!wa?.coexist || wa.connectedAt > at) continue; // a late notice of a connection from before
    await runWithOrg(r.org_id as string, async () => {
      await patchState((s) => ({ ...s, disconnected: gone ? { at, reason: String(v.disconnection_info?.reason || '') } : null }));
      if (gone)
        await (await import('@/lib/server/push')).pushToStore({ kind: 'alert', chatId: 'whatsapp', title: '⚠️ WhatsApp se desconectó de Konnexa', body: 'Los mensajes ya no llegan al panel. Vuelve a conectarlo en Integraciones.', url: '/integrations' });
    });
  }
}
