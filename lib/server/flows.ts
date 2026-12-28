// Runs the store's custom flows: events from orders, chats and appointments, waits, and the actions.
import { AsyncLocalStorage } from 'async_hooks';
import { randomUUID } from 'crypto';
import { allRows, changeSetting, db, settingRow as readSetting } from '@/lib/server/db';
import { eachUntil } from '@/lib/server/parallel';
import { requestOrgSync } from '@/lib/server/tenant';
import { normalizePhone } from '@/lib/phone';
import { formatMoney } from '@/lib/whatsapp-link';
import { formatWhen, type Appointment } from '@/lib/agenda';
import { fixMixedVars, statusLabel, webhookUrlError, type Flow, type FlowAction, type FlowCondition, type FlowLogItem, type FlowStats } from '@/lib/flows';
import type { OrderItem } from '@/lib/types';
import type { ShipStage } from '@/lib/shipping';
import { orderOrigin } from '@/lib/order-filters';

const FLOWS = 'flows';
const JOB = 'job:'; // each wait has its own row, like the marks below
const OLD_JOBS = 'flow_jobs'; // the single list from before
const DONE = 'flow_done';
const STATS = 'flow_stats';
const LOG = 'flow_log';
const JOBS_BATCH = 200;
const JOBS_AT_ONCE = 6; // customers a store's flows look after at the same time
const IDLE_WINDOW_MS = 6 * 3600000; // a chat counts as idle for 6 h after reaching the flow's hours
const KEYWORD_AGAIN_MS = 24 * 3600000; // the same keyword flow runs at most once a day per chat

async function writeSetting(id: string, data: unknown) {
  const { error } = await (await db()).from('settings').upsert({ id, data });
  if (error) throw new Error(error.message);
}

export async function getFlows(): Promise<Flow[]> {
  return (await readSetting<Flow[]>(FLOWS)) || [];
}
export async function saveFlows(flows: Flow[]) {
  await writeSetting(FLOWS, flows);
  // Jobs of deleted flows go away.
  await moveOldJobs();
  const d = await db();
  const kept = new Set(flows.map((f) => f.id));
  const gone = Object.keys(await pendingJobsCount()).filter((id) => !kept.has(id));
  if (gone.length) await d.from('settings').delete().like('id', `${JOB}%`).in('data->>flowId', gone);
}
export async function getFlowStats(): Promise<Record<string, FlowStats>> {
  const { rev: _rev, ...stats } = (await readSetting<Record<string, any>>(STATS)) || {};
  return stats;
}
export async function getFlowLog(): Promise<FlowLogItem[]> {
  return ((await readSetting<{ items?: FlowLogItem[] }>(LOG))?.items || []).slice(0, 100);
}
export async function pendingJobsCount(): Promise<Record<string, number>> {
  await moveOldJobs();
  const d = await db();
  const jobs = await allRows<{ flowId: string }>((a, b) => d.from('settings').select('flowId:data->>flowId').like('id', `${JOB}%`).order('id').range(a, b));
  const out: Record<string, number> = {};
  for (const j of jobs) out[j.flowId] = (out[j.flowId] || 0) + 1;
  return out;
}

// ---------- events ----------

// What a flow runs about. Loaded fresh again when a wait ends.
export interface FlowSubject {
  orderId?: string;
  apptId?: string;
  phone?: string; // conversation id (E.164 digits)
  name?: string;
}

export type FlowEvent =
  | { type: 'order_created'; order: OrderItem }
  | { type: 'order_status'; order: OrderItem; from?: string }
  | { type: 'shipping_update'; order: OrderItem; stage: ShipStage; key: string } // key: what makes a new notice (a new novelty)
  | { type: 'message'; phone: string; text: string; name?: string }
  | { type: 'appointment_created'; appt: Appointment }
  | { type: 'appointment_status'; appt: Appointment; from?: string };

interface Job {
  id: string;
  flowId: string;
  dueAt: string;
  subject: FlowSubject;
}

// Changes made by a flow don't start other flows (no loops).
const inFlow = new AsyncLocalStorage<boolean>();

const words = (s: string) =>
  ` ${s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9ñ ]+/g, ' ')
    .replace(/\s+/g, ' ')} `;

function matches(flow: Flow, ev: FlowEvent): boolean {
  const t = flow.trigger;
  switch (ev.type) {
    case 'order_created':
      return t.type === 'order_created';
    case 'order_status':
      return t.type === 'order_status' && t.status === ev.order.status && ev.from !== ev.order.status;
    case 'shipping_update':
      return t.type === 'shipping_update' && t.stage === ev.stage;
    case 'appointment_created':
      return t.type === 'appointment_created';
    case 'appointment_status':
      return t.type === 'appointment_status' && t.status === ev.appt.status && ev.from !== ev.appt.status;
    case 'message': {
      if (t.type !== 'message_keyword') return false;
      const text = words(ev.text);
      return t.keywords.some((k) => k && text.includes(words(k)));
    }
  }
}

function subjectOf(ev: FlowEvent): FlowSubject {
  switch (ev.type) {
    case 'order_created':
    case 'order_status':
    case 'shipping_update':
      return { orderId: ev.order.id, name: ev.order.customerName };
    case 'appointment_created':
    case 'appointment_status':
      return { apptId: ev.appt.id, phone: ev.appt.phone, name: ev.appt.customerName };
    case 'message':
      return { phone: ev.phone, name: ev.name };
  }
}

// Once per order/appointment/chat moment for each flow.
function doneKey(flow: Flow, ev: FlowEvent): string {
  switch (ev.type) {
    case 'order_created':
      return `${flow.id}:o:${ev.order.id}`;
    case 'order_status':
      return `${flow.id}:o:${ev.order.id}:${ev.order.status}`;
    case 'shipping_update':
      return `${flow.id}:o:${ev.order.id}:ship:${ev.stage}:${ev.key}`;
    case 'appointment_created':
      return `${flow.id}:a:${ev.appt.id}`;
    case 'appointment_status':
      return `${flow.id}:a:${ev.appt.id}:${ev.appt.status}`;
    case 'message':
      return `${flow.id}:m:${ev.phone}`;
  }
}

// One settings row per mark ("mark:<key>"): the primary key (org_id, id) lets only one of two notices that arrive
// at the same moment have it. (A single shared list was read by both before either one wrote: the message went twice.)
const MARK = 'mark:';
const MARK_DAYS = 90;

async function claim(keys: { key: string; again?: number }[]): Promise<Set<string>> {
  const ok = new Set<string>();
  // Marks from before each one had its own row (that list is no longer written).
  const old = (await readSetting<Record<string, string>>(DONE)) || {};
  const now = Date.now();
  const at = new Date(now).toISOString();
  const open = keys.filter(({ key, again }) => !old[key] || (again && now - new Date(old[key]).getTime() >= again));
  if (!open.length) return ok;
  const d = await db();
  const { data, error } = await d
    .from('settings')
    .upsert(open.map(({ key }) => ({ id: MARK + key, data: { at } })), { onConflict: 'org_id,id', ignoreDuplicates: true })
    .select('id');
  if (error) throw new Error(error.message);
  const fresh = new Set((data || []).map((r: any) => r.id as string));
  for (const { key, again } of open) {
    if (fresh.has(MARK + key)) ok.add(key);
    else if (again) {
      // Taken before: only an expired mark can be taken again, and by one caller.
      const { data: taken, error: e } = await d.from('settings').update({ data: { at } }).eq('id', MARK + key).lte('data->>at', new Date(now - again).toISOString()).select('id');
      if (e) throw new Error(e.message);
      if (taken?.length) ok.add(key);
    }
  }
  return ok;
}

// Frees a mark (the send failed: a later try may send it).
async function unclaim(key: string) {
  await (await db()).from('settings').delete().eq('id', MARK + key);
}

async function dropOldMarks(now: Date) {
  await (await db()).from('settings').delete().like('id', `${MARK}%`).lt('data->>at', new Date(now.getTime() - MARK_DAYS * 86400000).toISOString());
}

// Called where things happen. Never throws and never blocks the caller for long.
export async function emitFlowEvent(ev: FlowEvent): Promise<void> {
  try {
    if (inFlow.getStore()) return;
    if (!requestOrgSync()) return;
    const flows = (await getFlows()).filter((f) => f.enabled && matches(f, ev));
    if (!flows.length) return;
    const keys = flows.map((f) => ({ key: doneKey(f, ev), again: ev.type === 'message' ? KEYWORD_AGAIN_MS : undefined }));
    const claimed = await claim(keys);
    const subject = subjectOf(ev);
    const later: Job[] = [];
    for (const f of flows) {
      if (!claimed.has(doneKey(f, ev))) continue;
      if (f.waitMinutes > 0) later.push({ id: randomUUID().slice(0, 12), flowId: f.id, dueAt: new Date(Date.now() + f.waitMinutes * 60000).toISOString(), subject });
      else await runFlow(f, subject);
    }
    await addJobs(later);
  } catch (e) {
    console.error('Flujos:', e);
  }
}

async function addJobs(jobs: Job[]) {
  const d = await db();
  for (let i = 0; i < jobs.length; i += 500) {
    const { error } = await d.from('settings').upsert(jobs.slice(i, i + 500).map((j) => ({ id: JOB + j.id, data: j })), { onConflict: 'org_id,id', ignoreDuplicates: true });
    if (error) throw new Error(error.message);
  }
}
// Takes a wait off the list. False: another run took it first.
async function takeJob(id: string): Promise<boolean> {
  const { data, error } = await (await db()).from('settings').delete().eq('id', JOB + id).select('id');
  if (error) throw new Error(error.message);
  return Boolean(data?.length);
}
// The waits kept in the single list from before get their rows. Only the server that deletes the list adds them.
async function moveOldJobs() {
  if (!(await readSetting(OLD_JOBS))) return;
  const { data } = await (await db()).from('settings').delete().eq('id', OLD_JOBS).select('data');
  const list = data?.[0]?.data;
  if (Array.isArray(list)) await addJobs(list as Job[]);
}

// ---------- context ----------

interface Ctx {
  order?: OrderItem & { currency?: string; country?: string };
  appt?: Appointment & { serviceName?: string; staffName?: string; when?: string };
  phone?: string; // conversation id
  name?: string;
  conv?: { last_inbound_at: string | null; order_id: string | null } | null;
  fromAd: boolean;
}

async function loadOrder(id: string) {
  const { data } = await (await db()).from('orders').select('data, status').eq('id', id).maybeSingle();
  if (!data) return null;
  const order = { ...(data.data as OrderItem), status: data.status as OrderItem['status'] };
  const { data: l } = order.landingPageId ? await (await db()).from('landings').select('data').eq('id', order.landingPageId).maybeSingle() : { data: null };
  const landing = (l?.data || {}) as { currency?: string; country?: string };
  return { ...order, currency: landing.currency || 'COP', country: landing.country };
}

async function buildCtx(s: FlowSubject): Promise<Ctx | null> {
  const { getConversation } = await import('@/lib/server/wa-store');
  const { adOfChat } = await import('@/lib/server/crm-store');
  const ctx: Ctx = { fromAd: false, name: s.name };
  if (s.orderId) {
    const order = await loadOrder(s.orderId);
    if (!order) return null;
    ctx.order = order;
    ctx.name = order.customerName;
    ctx.phone = order.whatsappFrom || order.whatsapp?.to || normalizePhone(order.phone, order.country);
    ctx.fromAd = Boolean(order.adId);
  }
  if (s.apptId) {
    const { getAgenda, getAppointment } = await import('@/lib/server/agenda');
    const [appt, agenda] = await Promise.all([getAppointment(s.apptId), getAgenda()]);
    if (!appt) return null;
    ctx.appt = {
      ...appt,
      serviceName: agenda.services.find((x) => x.id === appt.serviceId)?.name,
      staffName: agenda.staff.find((x) => x.id === appt.staffId)?.name,
      when: formatWhen(appt.start, agenda.timezone),
    };
    ctx.name = appt.customerName;
    ctx.phone = appt.phone;
  }
  if (s.phone && !ctx.phone) ctx.phone = s.phone;
  if (ctx.phone) {
    const conv = await getConversation(ctx.phone).catch(() => null);
    ctx.conv = conv ? { last_inbound_at: conv.last_inbound_at, order_id: conv.order_id } : null;
    if (conv?.name && !ctx.name) ctx.name = conv.name;
    // A chat linked to an order works with that order.
    if (!ctx.order && conv?.order_id) ctx.order = (await loadOrder(conv.order_id)) || undefined;
    if (!ctx.fromAd) ctx.fromAd = Boolean(await adOfChat(ctx.phone).catch(() => null));
  }
  return ctx;
}

// "ana ruiz" → "Ana" (customers often type their name in lowercase).
const firstName = (n?: string) => ((n || '').trim().split(/\s+/)[0] || '').replace(/^./, (c) => c.toLocaleUpperCase('es'));

export function fill(text: string, ctx: Ctx): string {
  const o = ctx.order;
  const a = ctx.appt;
  const vals: Record<string, string> = {
    nombre: firstName(ctx.name),
    pedido: o?.orderNumber || '',
    producto: o ? [o.productName, o.comboName].filter(Boolean).join(' · ') : '',
    total: o ? formatMoney(Number(o.totalAmount) || 0, o.currency) : '',
    ciudad: o?.city || '',
    direccion: o?.address || '',
    guia: o?.trackingNumber || '',
    link_guia: o?.trackingUrl || '',
    transportadora: o?.carrier || '',
    estado: statusLabel(a?.status || o?.status || ''),
    estado_envio: o?.shipStatus?.text || '',
    novedad: o?.shipStatus?.novelty || o?.novelty?.text || '',
    telefono: ctx.phone ? `+${ctx.phone}` : '',
    servicio: a?.serviceName || '',
    fecha_cita: a?.when || '',
    profesional: a?.staffName || '',
  };
  return text.replace(/\{([a-z_]+)\}/g, (m, k) => (k in vals ? vals[k] : m));
}

function conditionOk(c: FlowCondition, ctx: Ctx): boolean {
  const o = ctx.order;
  let actual: string | number | boolean;
  switch (c.field) {
    case 'status':
      actual = ctx.appt?.status || o?.status || '';
      break;
    case 'pending':
      actual = Boolean(o && ['pending_call', 'retry_scheduled', 'calling', 'needs_review', 'unanswered'].includes(o.status));
      break;
    case 'origin':
      actual = o ? orderOrigin(o) : '';
      break;
    case 'product':
      actual = o ? `${o.productName} ${o.comboName || ''}` : '';
      break;
    case 'total':
      actual = Number(o?.totalAmount) || 0;
      break;
    case 'city':
      actual = o?.city || '';
      break;
    case 'department':
      actual = o?.department || '';
      break;
    case 'service':
      actual = ctx.appt?.serviceName || '';
      break;
    case 'fromAd':
      actual = ctx.fromAd;
      break;
  }
  if (typeof actual === 'boolean') {
    const want = c.value === 'si' || c.value === 'true';
    return c.op === 'is_not' ? actual !== want : actual === want;
  }
  if (typeof actual === 'number') {
    const v = Number(String(c.value).replace(/[^\d.]/g, ''));
    if (c.op === 'gt') return actual > v;
    if (c.op === 'lt') return actual < v;
    return c.op === 'is_not' ? actual !== v : actual === v;
  }
  const a = words(actual).trim();
  const v = words(c.value).trim();
  if (c.op === 'contains') return a.includes(v);
  if (c.op === 'is_not') return a !== v;
  return a === v;
}

// ---------- actions ----------

async function doAction(a: FlowAction, ctx: Ctx, flow: Flow): Promise<{ ok: boolean; error?: string; skipped?: string }> {
  const { sendTemplate, sendText, templateText } = await import('@/lib/server/whatsapp');
  const { recordOutbound } = await import('@/lib/server/wa-store');
  switch (a.type) {
    case 'send_template': {
      if (!ctx.phone) return { ok: false, error: 'No hay celular del cliente.' };
      // The customer wrote in the last 24 h: the free text goes instead of the (paid) template.
      const lastIn = ctx.conv?.last_inbound_at ? new Date(ctx.conv.last_inbound_at).getTime() : 0;
      const { alreadySent } = await import('@/lib/server/wa-store');
      // Another flow (or the LogiGho / Pregona notice) already sent this to the customer: not twice. The mark
      // (once per order and template) also stops two notices arriving at the same moment.
      // Same with the guide: a customer with two orders on one guide hears about it once.
      const guide = ctx.order?.trackingNumber;
      const marks = [`tpl:${a.template}:${ctx.order?.id || ctx.phone}`, ...(guide ? [`tpl:${a.template}:${ctx.phone}:guia:${guide}`] : [])];
      const again = (ctx.order ? 3 * 24 : 24) * 3600000;
      const free = async () => {
        for (const k of marks) await unclaim(k);
      };
      if ((await alreadySent(ctx.phone, { template: a.template, orderId: ctx.order?.id })) || (await claim(marks.map((key) => ({ key, again })))).size < marks.length)
        return { ok: true, skipped: `La plantilla «${a.template}» ya se le había enviado a este cliente.` };
      if (a.textIfOpen && Date.now() - lastIn < 24 * 3600000 - 5 * 60000) {
        const body = fill(a.textIfOpen, ctx);
        if (await alreadySent(ctx.phone, { text: body })) return { ok: true, skipped: 'Ese mensaje ya se le había enviado a este cliente.' };
        const result = await sendText(ctx.phone, body);
        await recordOutbound({ phone: ctx.phone, name: ctx.name, orderId: ctx.order?.id, type: 'text', body, result, auto: true, template: a.template }).catch(() => {});
        if (!result.ok) await free();
        return result.ok ? { ok: true } : { ok: false, error: result.error };
      }
      // «{{1}}» stays as it is, to read the template's own words.
      const words = await templateText({ name: a.template, lang: a.lang }, a.vars.map((_, k) => `{{${k + 1}}}`)).catch(() => null);
      const vars = (words ? fixMixedVars(words, a.vars) : a.vars).map((v) => fill(v, ctx));
      const result = await sendTemplate(ctx.phone, { name: a.template, lang: a.lang }, vars);
      // The chat shows the template as the customer reads it (the bare name and values only if Meta can't be read).
      const shown = (await templateText({ name: a.template, lang: a.lang }, vars).catch(() => null)) || `[${a.template}] ${vars.join(' · ')}`;
      await recordOutbound({ phone: ctx.phone, name: ctx.name, orderId: ctx.order?.id, type: 'template', body: shown, result, auto: true, template: a.template }).catch(() => {});
      if (!result.ok) await free();
      return result.ok ? { ok: true } : { ok: false, error: result.error };
    }
    case 'send_text': {
      if (!ctx.phone) return { ok: false, error: 'No hay celular del cliente.' };
      const last = ctx.conv?.last_inbound_at ? new Date(ctx.conv.last_inbound_at).getTime() : 0;
      if (Date.now() - last > 24 * 3600000) return { ok: false, error: 'El cliente no ha escrito en las últimas 24 h: WhatsApp solo deja mandar plantillas.' };
      const body = fill(a.text, ctx);
      if (await (await import('@/lib/server/wa-store')).alreadySent(ctx.phone, { text: body })) return { ok: true, skipped: 'Ese mensaje ya se le había enviado a este cliente.' };
      const result = await sendText(ctx.phone, body);
      await recordOutbound({ phone: ctx.phone, name: ctx.name, orderId: ctx.order?.id, type: 'text', body, result, auto: true }).catch(() => {});
      return result.ok ? { ok: true } : { ok: false, error: result.error };
    }
    case 'ai_call': {
      if (!ctx.order) return { ok: false, error: 'Este chat no tiene un pedido.' };
      const { startOrderCall } = await import('@/lib/server/voice-actions');
      const r = await startOrderCall(ctx.order.id, { manual: true });
      return r.ok ? { ok: true } : { ok: false, error: r.error };
    }
    case 'set_status': {
      if (!ctx.order) return { ok: false, error: 'Este chat no tiene un pedido.' };
      const { updateOrderStatus } = await import('@/lib/server/db');
      await updateOrderStatus(ctx.order.id, a.status);
      return { ok: true };
    }
    case 'tag_chat': {
      if (!ctx.phone) return { ok: false, error: 'No hay chat.' };
      const { addConversationTags, getTags } = await import('@/lib/server/crm-store');
      if (!(await getTags()).some((t) => t.id === a.tagId)) return { ok: false, error: 'La etiqueta ya no existe.' };
      await addConversationTags({ [ctx.phone]: [a.tagId] });
      return { ok: true };
    }
    case 'assign_chat': {
      if (!ctx.phone) return { ok: false, error: 'No hay chat.' };
      const { setAssignment } = await import('@/lib/server/crm-store');
      const r = await setAssignment(ctx.phone, a.agentId);
      return r ? { ok: true } : { ok: false, error: 'El asesor ya no existe.' };
    }
    case 'notify_team': {
      const org = requestOrgSync();
      if (!org) return { ok: false, error: 'Sin tienda.' };
      const { ownerEmails } = await import('@/lib/server/notify');
      const { emailLayout, esc, sendEmail } = await import('@/lib/server/email');
      const to = await ownerEmails(org);
      if (!to.length) return { ok: false, error: 'La tienda no tiene correo del dueño.' };
      const text = fill(a.text, ctx);
      const { html, text: plain } = emailLayout({ title: esc(flow.name), paragraphs: [esc(text)] });
      const r = await sendEmail({ to, subject: `Konnexa · ${flow.name}`, html, text: plain });
      return r.ok ? { ok: true } : { ok: false, error: r.skipped ? 'El envío de correos no está configurado.' : r.error };
    }
    case 'webhook': {
      const err = webhookUrlError(a.url);
      if (err) return { ok: false, error: err };
      const o = ctx.order;
      const ap = ctx.appt;
      const payload = {
        flow: flow.name,
        trigger: flow.trigger.type,
        at: new Date().toISOString(),
        customer: { name: ctx.name || null, phone: ctx.phone ? `+${ctx.phone}` : null, fromAd: ctx.fromAd },
        order: o
          ? {
              id: o.id,
              number: o.orderNumber,
              status: statusLabel(o.status),
              product: o.productName,
              combo: o.comboName,
              units: o.units,
              total: o.totalAmount,
              currency: o.currency,
              city: o.city,
              department: o.department,
              address: o.address,
              carrier: o.carrier || null,
              trackingNumber: o.trackingNumber || null,
              createdAt: o.createdAt,
              adId: o.adId || null,
            }
          : null,
        appointment: ap ? { id: ap.id, status: statusLabel(ap.status), service: ap.serviceName || null, staff: ap.staffName || null, start: ap.start, when: ap.when || null } : null,
      };
      try {
        const res = await fetch(a.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(8000), cache: 'no-store', redirect: 'manual' });
        return res.ok ? { ok: true } : { ok: false, error: `La otra app respondió ${res.status}` };
      } catch (e: any) {
        return { ok: false, error: e?.name === 'TimeoutError' ? 'La otra app no respondió a tiempo.' : e?.message || String(e) };
      }
    }
  }
}

const ACTION_NAME: Record<FlowAction['type'], string> = {
  send_template: 'Plantilla',
  send_text: 'Mensaje',
  ai_call: 'Llamada IA',
  set_status: 'Estado',
  tag_chat: 'Etiqueta',
  assign_chat: 'Asignar',
  notify_team: 'Correo al equipo',
  webhook: 'Webhook',
};

async function runFlow(flow: Flow, subject: FlowSubject): Promise<void> {
  const item: FlowLogItem = { at: new Date().toISOString(), flowId: flow.id, flowName: flow.name, subject: '', ok: true, steps: [] };
  try {
    const ctx = await buildCtx(subject);
    if (!ctx) {
      item.skipped = 'El pedido o la cita ya no existe.';
    } else {
      item.subject = ctx.order ? `Pedido ${ctx.order.orderNumber} · ${ctx.name || ''}` : ctx.appt ? `Cita · ${ctx.name || ''}` : `Chat +${ctx.phone} · ${ctx.name || ''}`;
      const failed = flow.conditions.find((c) => !conditionOk(c, ctx));
      if (failed) item.skipped = 'No cumplió las condiciones.';
      else
        await inFlow.run(true, async () => {
          for (const a of flow.actions) {
            const r = await doAction(a, ctx, flow).catch((e: any) => ({ ok: false, error: String(e?.message || e) }));
            item.steps.push({ action: ACTION_NAME[a.type], ok: r.ok, ...(r.ok ? ('skipped' in r && r.skipped ? { note: r.skipped } : {}) : { error: String(r.error || 'falló').slice(0, 200) }) });
            if (!r.ok) item.ok = false;
          }
        });
    }
  } catch (e: any) {
    item.ok = false;
    item.steps.push({ action: 'Flujo', ok: false, error: String(e?.message || e).slice(0, 200) });
  }
  await record(flow, item).catch(() => {});
}

async function record(flow: Flow, item: FlowLogItem) {
  if (!item.skipped)
    await changeSetting<Record<string, any>>(STATS, (cur) => {
      const was: FlowStats = cur?.[flow.id] || { runs: 0, failed: 0 };
      const bad = item.ok ? {} : { failed: was.failed + 1, lastError: item.steps.find((x) => !x.ok)?.error };
      return { ...cur, [flow.id]: { ...was, runs: was.runs + 1, lastAt: item.at, ...bad } };
    });
  await changeSetting<{ items?: FlowLogItem[] }>(LOG, (cur) => ({ items: [item, ...(cur?.items || [])].slice(0, 100) }));
}

// ---------- scheduled (every 5 minutes) ----------

export async function processFlows(now = new Date(), deadline = Date.now() + 40000): Promise<{ ran: number; idle: number }> {
  const out = { ran: 0, idle: 0 };
  const flows = (await getFlows()).filter((f) => f.enabled);
  if (!flows.length) return out;
  if (now.getUTCHours() === 8 && now.getUTCMinutes() < 5) await dropOldMarks(now).catch(() => {}); // once a day

  // Chats that went quiet: we answered last and the customer hasn't written for the flow's hours.
  for (const f of flows) {
    if (f.trigger.type !== 'chat_idle') continue;
    const to = new Date(now.getTime() - f.trigger.hours * 3600000).toISOString();
    const from = new Date(now.getTime() - f.trigger.hours * 3600000 - IDLE_WINDOW_MS).toISOString();
    const d = await db();
    const chats = await allRows<any>((a, b) =>
      d.from('wa_conversations').select('id, name, last_message_at, last_inbound_at').gte('last_inbound_at', from).lte('last_inbound_at', to).order('last_inbound_at').order('id').range(a, b),
    );
    const quiet = chats.filter((c: any) => c.last_message_at && c.last_inbound_at && c.last_message_at > c.last_inbound_at);
    if (!quiet.length) continue;
    // Each one becomes a wait (already over when the flow has none) in the same step it's taken: if this server stops,
    // the next run still finds it. The part below runs them.
    for (let i = 0; i < quiet.length; i += 200) {
      const part = quiet.slice(i, i + 200);
      const key = (c: any) => `${f.id}:i:${c.id}:${c.last_inbound_at}`;
      const claimed = await claim(part.map((c: any) => ({ key: key(c) })));
      const mine = part.filter((c: any) => claimed.has(key(c)));
      out.idle += mine.length;
      await addJobs(
        mine.map((c: any) => ({
          id: randomUUID().slice(0, 12),
          flowId: f.id,
          dueAt: new Date(now.getTime() + Math.max(0, f.waitMinutes) * 60000).toISOString(),
          subject: { phone: c.id, name: c.name || undefined },
        })),
      );
    }
  }

  // Waits that ended, the oldest first. Each one is taken off the list before running, so an overlapping run never
  // repeats it; the ones there was no time for stay for the next run.
  await moveOldJobs();
  const byId = new Map(flows.map((f) => [f.id, f]));
  const one = async (j: Job) => {
    if (!(await takeJob(j.id))) return;
    const f = byId.get(j.flowId);
    if (!f) return; // the flow was turned off or deleted
    await runFlow(f, j.subject);
    out.ran++;
  };
  while (Date.now() < deadline) {
    const { data: due, error } = await (await db()).from('settings').select('data').like('id', `${JOB}%`).lte('data->>dueAt', now.toISOString()).order('data->>dueAt').order('id').limit(JOBS_BATCH);
    if (error) throw new Error(error.message);
    // Several customers at the same time, but what belongs to the same one goes in order.
    const bySubject = new Map<string, Job[]>();
    for (const { data } of due || []) {
      const j = data as Job;
      const who = JSON.stringify([j.subject.orderId, j.subject.apptId, j.subject.phone]);
      bySubject.set(who, [...(bySubject.get(who) || []), j]);
    }
    await eachUntil(Array.from(bySubject.values()), JOBS_AT_ONCE, deadline, async (list) => {
      for (const j of list) await one(j);
    });
    if ((due || []).length < JOBS_BATCH) break;
  }
  return out;
}

// Stores with flows (the scheduled run also visits them, even without WhatsApp or calls connected).
export async function orgsWithFlows(): Promise<string[]> {
  const { rawDb } = await import('@/lib/server/supabase');
  const { data } = await rawDb().from('settings').select('org_id, data').eq('id', FLOWS);
  return (data || []).filter((r: any) => Array.isArray(r.data) && r.data.some((f: Flow) => f.enabled)).map((r: any) => r.org_id as string);
}

// Panel "Probar": runs a flow now with the store's latest order / appointment / chat (no wait, no conditions skipped).
export async function testFlow(flow: Flow): Promise<FlowLogItem> {
  let subject: FlowSubject | null = null;
  if (flow.trigger.type.startsWith('order')) {
    const { data } = await (await db()).from('orders').select('id').order('created_at', { ascending: false }).limit(1);
    if (data?.[0]) subject = { orderId: data[0].id as string };
  } else if (flow.trigger.type.startsWith('appointment')) {
    const { data } = await (await db()).from('appointments').select('id').order('created_at', { ascending: false }).limit(1);
    if (data?.[0]) subject = { apptId: data[0].id as string };
  } else {
    const { data } = await (await db()).from('wa_conversations').select('id, name').order('last_message_at', { ascending: false }).limit(1);
    if (data?.[0]) subject = { phone: data[0].id as string, name: (data[0].name as string) || undefined };
  }
  if (!subject) return { at: new Date().toISOString(), flowId: flow.id, flowName: flow.name, subject: '', ok: false, steps: [{ action: 'Prueba', ok: false, error: 'Todavía no hay un pedido, cita o chat para probarlo.' }] };
  await runFlow({ ...flow, name: `${flow.name} (prueba)` }, subject);
  return (await getFlowLog())[0];
}
