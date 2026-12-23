// Envíos masivos: the store picks an approved template and its customers (orders or chats of Konnexa, a file, a pasted
// list) and the server sends it, now or at a set time, even with the panel closed.
// Saved in "settings": bc:<id> = the send (state and counts), bcr:<id>:<n> = its customers in blocks of 100, so each
// batch rewrites a small block. Only the server holding the "lease" writes the blocks, so nobody gets it twice.
import { randomUUID } from 'crypto';
import { waitUntil } from '@vercel/functions';
import { allRows, db } from '@/lib/server/db';
import { recordOutbound } from '@/lib/server/wa-store';
import { listTemplates, sendTemplate, whatsappEnabled, type WaTemplate } from '@/lib/server/whatsapp';
import { runWithOrg } from '@/lib/server/tenant';
import { optedOut } from '@/lib/server/optout';
import { normalizePhone } from '@/lib/phone';
import { adHoursOpen, nextAdTime } from '@/lib/broadcast-hours';
import { MAX_ROWS, ORDER_DAYS, REPLY_DAYS, cleanCell, fillBody, rowVars, tally, type Broadcast, type BroadcastMeta, type BroadcastRow, type BroadcastStats, type RowResult, type TemplateOption, type VarSource } from '@/lib/broadcast';
import { VOID_STATUS_FILTER } from '@/lib/types';

const OLD_ROW = 'wa_broadcasts'; // before: every send in one row
const KEEP = 100;
const BLOCK = 100;
const BATCH = 5; // messages at the same time
const BATCH_MS = 1000; // at most one batch per second
const LEASE_MS = 90_000;
const STOP_AFTER = 5; // failures in a row: the template or the number has a problem

export class BroadcastError extends Error {}
const metaId = (id: string) => `bc:${id}`;
const blockId = (id: string, n: number) => `bcr:${id}:${String(n).padStart(3, '0')}`;
const pub = ({ lease: _l, ...m }: BroadcastMeta) => m;

// ---------- saved data ----------

export async function listBroadcasts() {
  const d = await db();
  const old = await d.from('settings').select('data').eq('id', OLD_ROW).maybeSingle();
  if (old.error) throw new Error(old.error.message);
  if (old.data) await bringOld(((old.data.data as { items?: Broadcast[] })?.items || []) as Broadcast[]);
  const { data, error } = await d.from('settings').select('data').like('id', 'bc:%');
  if (error) throw new Error(error.message);
  return (data || []).map((r) => pub(r.data as BroadcastMeta)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

// The sends made before this format, once. Rows already moved are left as they are.
async function bringOld(items: Broadcast[]) {
  const d = await db();
  for (const { rows, ...b } of items) {
    const t = tally(rows);
    const meta: BroadcastMeta = { ...b, ...t, rev: 1, respectHours: false, state: t.sent + t.failed === 0 ? 'draft' : t.sent + t.failed < t.total ? 'paused' : 'done' };
    const { error } = await d.from('settings').upsert([...blocks(b.id, rows), { id: metaId(b.id), data: meta }], { onConflict: 'org_id,id', ignoreDuplicates: true });
    if (error) throw new Error(error.message);
  }
  await d.from('settings').delete().eq('id', OLD_ROW);
}

const blocks = (id: string, rows: BroadcastRow[]) =>
  Array.from({ length: Math.ceil(rows.length / BLOCK) }, (_, n) => ({ id: blockId(id, n), data: { rows: rows.slice(n * BLOCK, (n + 1) * BLOCK) } }));

async function getMeta(id: string): Promise<BroadcastMeta | null> {
  const { data, error } = await (await db()).from('settings').select('data').eq('id', metaId(id)).maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.data as BroadcastMeta) || null;
}
export async function broadcastMeta(id: string) {
  const m = await getMeta(id);
  return m && pub(m);
}
async function getRows(id: string): Promise<BroadcastRow[]> {
  const { data, error } = await (await db()).from('settings').select('id, data').like('id', `bcr:${id}:%`);
  if (error) throw new Error(error.message);
  return ((data || []) as { id: string; data: { rows: BroadcastRow[] } }[]).sort((a, b) => a.id.localeCompare(b.id)).flatMap((r) => r.data.rows);
}
// Update, never insert: a send deleted meanwhile doesn't come back.
async function saveBlock(id: string, n: number, rows: BroadcastRow[]) {
  const { error } = await (await db()).from('settings').update({ data: { rows: rows.slice(n * BLOCK, (n + 1) * BLOCK) } }).eq('id', blockId(id, n));
  if (error) throw new Error(error.message);
}

// Changes the send starting again if somebody else changed it meanwhile. fn returns null to leave it as it is.
async function change(id: string, fn: (m: BroadcastMeta) => BroadcastMeta | null): Promise<BroadcastMeta | null> {
  for (let i = 0; i < 12; i++) {
    const cur = await getMeta(id);
    const next = cur && fn(cur);
    if (!cur || !next) return null;
    const { data, error } = await (await db()).from('settings').update({ data: { ...next, rev: cur.rev + 1 } }).eq('id', metaId(id)).eq('data->>rev', String(cur.rev)).select('id');
    if (error) throw new Error(error.message);
    if (data?.length) return next;
  }
  throw new Error('El envío está cambiando en este momento. Intenta de nuevo.');
}
const busy = (m: BroadcastMeta) => Boolean(m.lease && m.lease.until > Date.now());
const newLease = () => ({ token: randomUUID(), until: Date.now() + LEASE_MS });

export async function deleteBroadcast(id: string) {
  const d = await db();
  await d.from('settings').delete().eq('id', metaId(id)); // first: the server sending it stops
  await d.from('settings').delete().like('id', `bcr:${id}:%`);
}

// ---------- templates ----------

// Approved templates and whether a mass send can fill them (body variables, optional photo on top, quick replies).
export function templateOption(t: WaTemplate): TemplateOption {
  const comps = t.components || [];
  const body = String(comps.find((x: any) => x.type === 'BODY')?.text || '');
  const nums = Array.from(body.matchAll(/\{\{(\d+)\}\}/g)).map((m) => Number(m[1]));
  const header = comps.find((x: any) => x.type === 'HEADER');
  const buttons: any[] = comps.find((x: any) => x.type === 'BUTTONS')?.buttons || [];
  let why: string | undefined;
  if (header && header.format && !['TEXT', 'IMAGE'].includes(header.format)) why = 'Lleva video o documento arriba.';
  else if (header?.format === 'TEXT' && /\{\{\d+\}\}/.test(header.text || '')) why = 'El título tiene datos variables.';
  else if (buttons.some((b) => b.type === 'URL' && /\{\{\d+\}\}/.test(b.url || ''))) why = 'Un botón lleva un enlace variable.';
  else if (buttons.some((b) => !['QUICK_REPLY', 'URL', 'PHONE_NUMBER'].includes(b.type))) why = 'Tiene botones que este envío no maneja.';
  return {
    name: t.name,
    lang: t.language || 'es',
    category: t.category,
    body,
    vars: nums.length ? Math.max(...nums) : 0,
    imageHeader: header?.format === 'IMAGE',
    buttons: buttons.map((b) => String(b.text || '')),
    supported: !why,
    why,
  };
}

export async function templateOptions(): Promise<TemplateOption[]> {
  const list = await listTemplates();
  return list.filter((t) => t.status === 'APPROVED').map(templateOption);
}

export async function createBroadcast(
  input: { name: string; template: TemplateOption; vars: VarSource[]; image?: string; columns: string[]; rows: BroadcastRow[]; respectHours: boolean },
  by: string | null,
): Promise<BroadcastMeta> {
  const all = await listBroadcasts();
  const id = `bc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const t = input.template;
  const rows = input.rows.slice(0, MAX_ROWS);
  const meta: BroadcastMeta = {
    id,
    name: cleanCell(input.name) || `Envío ${new Date().toLocaleDateString('es-CO', { timeZone: 'America/Bogota' })}`,
    template: { name: t.name, lang: t.lang, category: t.category, body: t.body, vars: t.vars, imageHeader: t.imageHeader },
    vars: input.vars,
    image: input.image,
    columns: input.columns,
    createdAt: new Date().toISOString(),
    by,
    rev: 1,
    state: 'draft',
    respectHours: input.respectHours,
    ...tally(rows),
  };
  const { error } = await (await db()).from('settings').insert([...blocks(id, rows), { id: metaId(id), data: meta }]);
  if (error) throw new Error(error.message);
  for (const old of all.filter((b) => b.state !== 'running' && b.state !== 'scheduled').slice(KEEP - 1)) await deleteBroadcast(old.id);
  return meta;
}

// ---------- start, pause, retry ----------

export async function startBroadcast(id: string, at?: string | null) {
  const when = at ? Date.parse(at) : 0;
  if (at && !Number.isFinite(when)) throw new BroadcastError('La fecha no es válida.');
  if (when > Date.now() + 90 * 86400_000) throw new BroadcastError('Programa el envío para los próximos 90 días.');
  const later = when > Date.now();
  if (!(await whatsappEnabled())) throw new BroadcastError('WhatsApp no está conectado.');
  const m = await change(id, (cur) =>
    cur.state === 'running' || cur.sent + cur.failed + cur.skipped >= cur.total ? null : { ...cur, state: later ? 'scheduled' : 'running', at: later ? new Date(when).toISOString() : null, why: null },
  );
  if (!m) throw new BroadcastError('Ese envío ya está en marcha o no tiene clientes pendientes.');
  // Inside the store, not the session: it goes on even if whoever started it signs out.
  const { orgId } = await db();
  if (!later) waitUntil(runWithOrg(orgId, () => runBroadcast(id)).catch((e) => console.error('Envío masivo', id, e)));
}

export async function pauseBroadcast(id: string) {
  const m = await change(id, (cur) => (cur.state === 'running' || cur.state === 'scheduled' ? { ...cur, state: cur.sent + cur.failed + cur.skipped ? 'paused' : 'draft', at: null, why: null } : null));
  if (!m) throw new BroadcastError('Ese envío no está en marcha.');
}

// The ones that failed when sending go back to pending. Not the ones that may have gone out.
export async function retryFailed(id: string) {
  await hold(id, async (rows) => {
    const n = new Set<number>();
    rows.forEach((r, i) => {
      if (r.status !== 'failed' || r.unsure) return;
      rows[i] = { ...r, status: 'pending', error: undefined };
      n.add(Math.floor(i / BLOCK));
    });
    if (!n.size) throw new BroadcastError('No hay errores que se puedan reintentar.');
    for (const b of Array.from(n)) await saveBlock(id, b, rows);
  });
  await startBroadcast(id);
}

// Takes the send for a short change (one customer, a retry) while nobody is sending it.
async function hold(id: string, fn: (rows: BroadcastRow[], m: BroadcastMeta) => Promise<void>) {
  const lease = newLease();
  const m = await change(id, (cur) => (busy(cur) || cur.state === 'running' ? null : { ...cur, lease }));
  if (!m) throw new BroadcastError((await getMeta(id)) ? 'Se está enviando en este momento. Pausa el envío e intenta de nuevo.' : 'Ese envío ya no existe.');
  let rows: BroadcastRow[] | null = null;
  try {
    rows = await getRows(id);
    await fn(rows, m);
  } finally {
    const t = rows && tally(rows);
    await change(id, (cur) => {
      if (cur.lease?.token !== lease.token) return null;
      const next = { ...cur, ...(t || {}), lease: null };
      const done = next.sent + next.failed + next.skipped >= next.total;
      return { ...next, state: done ? 'done' : next.state === 'done' ? 'paused' : next.state };
    });
  }
}

// One customer, by hand ("Enviar" / "Reintentar" on its row).
export async function sendRow(id: string, index: number, by?: string): Promise<BroadcastRow> {
  if (!(await whatsappEnabled())) throw new BroadcastError('WhatsApp no está conectado.');
  let out: BroadcastRow | null = null;
  await hold(id, async (rows, m) => {
    const r = rows[index];
    if (!r) throw new BroadcastError('Ese contacto no está en la lista.');
    if (r.status === 'sent') return void (out = r);
    if ((await optedOut())[r.phone]) throw new BroadcastError('Ese cliente pidió no recibir envíos masivos.');
    const n = Math.floor(index / BLOCK);
    rows[index] = { ...r, status: 'sending', error: undefined, unsure: undefined };
    await saveBlock(id, n, rows);
    rows[index] = out = await deliver(m, rows[index], by);
    await saveBlock(id, n, rows);
  });
  return out!;
}

async function deliver(m: BroadcastMeta, r: BroadcastRow, by?: string | null): Promise<BroadcastRow> {
  const vars = rowVars(m, r);
  const image = m.template.imageHeader ? m.image : undefined;
  const result = await sendTemplate(r.phone, { name: m.template.name, lang: m.template.lang }, vars, image);
  const text = fillBody(m.template.body, vars);
  // An automatic notice (auto): it doesn't lift the chat to the top nor count as an answer of the team.
  await recordOutbound({
    phone: r.phone,
    name: r.name || undefined,
    type: 'template',
    body: image ? `📷 ${text}` : text,
    result,
    auto: true,
    template: m.template.name,
    payload: { broadcast: m.id, ...(by ? { sentBy: by } : {}), ...(image ? { type: 'image', image: { link: image } } : {}) },
  }).catch((e) => console.error('Envío masivo: no se guardó en el chat', e));
  const { error: _e, unsure: _u, ...clean } = r;
  return result.ok ? { ...clean, status: 'sent', sentAt: new Date().toISOString() } : { ...clean, status: 'failed', error: result.error || 'Error de WhatsApp' };
}

// Customers left halfway by a server that stopped: the chat tells whether the message went out.
async function settle(id: string, rows: BroadcastRow[]) {
  const stuck = rows.map((r, i) => (r.status === 'sending' ? i : -1)).filter((i) => i >= 0);
  if (!stuck.length) return;
  const { data, error } = await (await db()).from('wa_messages').select('conversation_id, status, created_at').eq('payload->>broadcast', id).in('conversation_id', stuck.map((i) => rows[i].phone));
  if (error) throw new Error(error.message);
  for (const i of stuck) {
    const m = (data || []).filter((x) => x.conversation_id === rows[i].phone).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0];
    rows[i] =
      m && m.status !== 'failed'
        ? { ...rows[i], status: 'sent', sentAt: m.created_at as string }
        : { ...rows[i], status: 'failed', unsure: !m, error: m ? 'Error de WhatsApp' : 'El envío se cortó justo aquí y no se sabe si alcanzó a salir. Revisa el chat antes de reintentar.' };
  }
  for (const n of Array.from(new Set(stuck.map((i) => Math.floor(i / BLOCK))))) await saveBlock(id, n, rows);
}

// Sends what is pending until it ends, somebody pauses it, the time for ads closes or this server's time is up (the
// scheduled task goes on from there).
export async function runBroadcast(id: string, budgetMs = 240_000) {
  const deadline = Date.now() + budgetMs;
  const lease = newLease();
  const first = await change(id, (m) => {
    const due = m.state === 'running' || (m.state === 'scheduled' && Date.parse(m.at || '') <= Date.now());
    if (!due || busy(m)) return null;
    if (m.respectHours && !adHoursOpen(Date.now())) return { ...m, state: 'scheduled', at: new Date(nextAdTime(Date.now())).toISOString(), why: 'hours', lease: null };
    return { ...m, state: 'running', at: null, why: null, lease, startedAt: m.startedAt || new Date().toISOString() };
  });
  if (first?.lease?.token !== lease.token) return;
  let rows: BroadcastRow[] = [];
  // Saves the counts and keeps the lease; false = paused, deleted or taken by another server.
  const keep = async (patch: Partial<BroadcastMeta> = {}) => {
    const m = await change(id, (cur) => (cur.lease?.token !== lease.token ? null : { ...cur, ...(rows.length ? tally(rows) : {}), lease: { ...lease, until: Date.now() + LEASE_MS }, ...(cur.state === 'running' ? patch : { lease: null }) }));
    return m?.state === 'running' && m.lease?.token === lease.token;
  };
  try {
    rows = await getRows(id);
    await settle(id, rows);
    const out = await optedOut();
    let failedInRow = 0;
    for (let n = 0; n * BLOCK < rows.length; n++) {
      const todo = rows.slice(n * BLOCK, (n + 1) * BLOCK).map((r, k) => (r.status === 'pending' ? n * BLOCK + k : -1)).filter((i) => i >= 0);
      const stop = todo.filter((i) => out[rows[i].phone]);
      for (const i of stop) rows[i] = { ...rows[i], status: 'skipped', error: 'Pidió no recibir envíos masivos.' };
      if (stop.length) await saveBlock(id, n, rows);
      const send = todo.filter((i) => !out[rows[i].phone]);
      for (let k = 0; k < send.length; k += BATCH) {
        const started = Date.now();
        if (first.respectHours && !adHoursOpen(started)) return void (await keep({ state: 'scheduled', at: new Date(nextAdTime(started)).toISOString(), why: 'hours', lease: null }));
        if (started > deadline) return void (await keep({ lease: null }));
        if (!(await keep())) return;
        const now = send.slice(k, k + BATCH);
        for (const i of now) rows[i] = { ...rows[i], status: 'sending' };
        await saveBlock(id, n, rows);
        await Promise.all(now.map(async (i) => void (rows[i] = await deliver(first, rows[i], first.by))));
        await saveBlock(id, n, rows);
        for (const i of now) failedInRow = rows[i].status === 'failed' ? failedInRow + 1 : 0;
        if (failedInRow >= STOP_AFTER) return void (await keep({ state: 'paused', why: rows[now[now.length - 1]].error || 'Varios envíos seguidos fallaron.', lease: null }));
        await new Promise((r) => setTimeout(r, Math.max(0, BATCH_MS - (Date.now() - started))));
      }
    }
    await keep({ state: 'done', finishedAt: new Date().toISOString(), lease: null });
  } catch (e) {
    console.error('Envío masivo', id, e);
    await change(id, (cur) => (cur.lease?.token === lease.token ? { ...cur, lease: null } : null)).catch(() => {}); // the scheduled task tries again
  }
}

// Scheduled task (every 5 minutes): sends whose time came and those left halfway.
export async function processBroadcasts(budgetMs: number) {
  const { data, error } = await (await db()).from('settings').select('data').like('id', 'bc:%').in('data->>state', ['scheduled', 'running']);
  if (error) throw new Error(error.message);
  const due = (data || []).map((r) => r.data as BroadcastMeta).filter((m) => !busy(m) && (m.state === 'running' || Date.parse(m.at || '') <= Date.now()));
  if (due.length) waitUntil(Promise.all(due.map((m) => runBroadcast(m.id, budgetMs).catch((e) => console.error('Envío masivo', m.id, e)))));
}

// ---------- results ----------

const inGroups = async <T>(phones: string[], fn: (group: string[]) => Promise<T[]>) => {
  const groups = Array.from({ length: Math.ceil(phones.length / 150) }, (_, i) => phones.slice(i * 150, (i + 1) * 150));
  return (await Promise.all(groups.map(fn))).flat();
};

export async function broadcastDetail(id: string) {
  const [m, rows] = await Promise.all([getMeta(id), getRows(id)]);
  if (!m) return null;
  const results = await rowResults(id, rows);
  const list = Object.values(results);
  const stats: BroadcastStats = {
    delivered: list.filter((r) => r.delivered).length,
    read: list.filter((r) => r.read).length,
    replied: list.filter((r) => r.replied).length,
    orders: list.filter((r) => r.order).length,
    revenue: list.reduce((a, r) => a + (r.order?.total || 0), 0),
    undelivered: list.filter((r) => r.undelivered).length,
    at: new Date().toISOString(),
  };
  const same = (a?: BroadcastStats) => JSON.stringify({ ...a, at: 0 }) === JSON.stringify({ ...stats, at: 0 });
  if (list.length && !same(m.stats)) await change(id, (cur) => ({ ...cur, stats })).catch(() => null); // kept for the list of sends
  return { ...pub(m), ...tally(rows), stats, rows, results };
}

// By phone: delivered, read, answered (3 days) and new orders (7 days).
async function rowResults(id: string, rows: BroadcastRow[]): Promise<Record<string, RowResult>> {
  const sent = new Map(rows.filter((r) => r.status === 'sent' && r.sentAt).map((r) => [r.phone, Date.parse(r.sentAt!)]));
  if (!sent.size) return {};
  const times = Array.from(sent.values());
  const from = Math.min(...times);
  const to = Math.max(...times);
  const phones = Array.from(sent.keys());
  const d = await db();
  const iso = (t: number) => new Date(t).toISOString();
  type Msg = { conversation_id: string; status: string | null; error: string | null; created_at: string };
  const [mine, answers, orders] = await Promise.all([
    inGroups(phones, (g) =>
      allRows<Msg>((a, b) =>
        d.from('wa_messages').select('conversation_id, status, error, created_at').in('conversation_id', g).eq('direction', 'out').eq('type', 'template')
          .gte('created_at', iso(from - 60_000)).lte('created_at', iso(to + 60_000)).order('created_at', { ascending: true }).order('id').range(a, b),
      ),
    ),
    inGroups(phones, (g) =>
      allRows<Msg>((a, b) =>
        d.from('wa_messages').select('conversation_id, created_at').in('conversation_id', g).eq('direction', 'in')
          .gte('created_at', iso(from)).lte('created_at', iso(to + REPLY_DAYS * 86400_000)).order('created_at', { ascending: true }).order('id').range(a, b),
      ),
    ),
    allRows<{ number: string; total: number; phone: string | null; to: string | null; wa: string | null; created_at: string }>((a, b) =>
      d.from('orders').select('number:data->>orderNumber, total:data->totalAmount, phone:data->>phone, to:data->whatsapp->>to, wa:data->>whatsappFrom, created_at')
        .gte('created_at', iso(from)).lte('created_at', iso(to + ORDER_DAYS * 86400_000)).not('status', 'in', VOID_STATUS_FILTER).order('created_at', { ascending: true }).order('id').range(a, b),
    ),
  ]);
  const out: Record<string, RowResult> = Object.fromEntries(phones.map((p) => [p, {}]));
  // The message of this send: the one saved closest to when it went out (a failed try or another template may be near).
  const own = new Map<string, Msg>();
  const far = (x: Msg) => Math.abs(Date.parse(x.created_at) - sent.get(x.conversation_id)!);
  for (const x of mine) {
    const have = own.get(x.conversation_id);
    if (far(x) <= 60_000 && (!have || far(x) <= far(have))) own.set(x.conversation_id, x);
  }
  for (const x of Array.from(own.values())) {
    const r = out[x.conversation_id];
    if (x.status === 'failed') r.undelivered = x.error || 'WhatsApp no lo entregó.';
    if (x.status === 'read' || x.status === 'delivered') r.delivered = true;
    if (x.status === 'read') r.read = true;
  }
  for (const x of answers) {
    const after = Date.parse(x.created_at) - sent.get(x.conversation_id)!;
    // Whoever answers got it and read it, even with the read receipts off.
    if (after >= 0 && after <= REPLY_DAYS * 86400_000) Object.assign(out[x.conversation_id], { replied: true, delivered: true, read: true });
  }
  for (const o of orders)
    for (const p of Array.from(new Set([o.to || '', o.wa || '', normalizePhone(o.phone || '')]))) {
      const at = sent.get(p);
      const after = at === undefined ? -1 : Date.parse(o.created_at) - at;
      if (after < 0 || after > ORDER_DAYS * 86400_000) continue;
      const have = out[p].order;
      out[p].order = { number: have?.number || o.number, total: (have?.total || 0) + (Number(o.total) || 0) };
      break;
    }
  return out;
}
