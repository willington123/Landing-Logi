// LogiGho's API (Logi Connect → an application with the "consultar" permission), read only: the list of the store's
// orders, to catch up with guides whose notice never reached Konnexa. The person sees first what would change and
// applies it; from then on it also runs by itself every 12 hours.
// It moves orders quietly: no flows and no messages to customers.
// LogiGho doesn't document the fields of each row ("los define LogiGho") nor the words of «Estado»: they are looked
// for by name, and what isn't understood changes nothing and is shown in the card.
import { db } from '@/lib/server/db';
import { decrypt } from '@/lib/server/secrets';
import { storedIntegrations } from '@/lib/server/integrations';
import { currentOrgId } from '@/lib/server/tenant';
import { reportSale } from '@/lib/server/conversions';
import { stockLog } from '@/lib/inventory';
import { noveltySince } from '@/lib/novelty';
import { closedStage, guideKey, isClosedText, shipStageOf, STAGE_STATUS, type ShipStage } from '@/lib/shipping';
import type { OrderItem, OrderStatus } from '@/lib/types';

const API = 'https://api.logigho.com';
const TOKEN_URL = 'https://auth.logigho.com/oauth2/token';
const SETTINGS = 'logigho_sync';
const PAGE = 500;
const MAX_DAYS = 90;
const WINDOW_DAYS = 7;
const DAY = 86400_000;
const EVERY_MS = 12 * 3600_000;
const SETTLED_MS = 10 * 3600_000; // by itself it only applies what was already different this long ago: the notice (up to 4 h late) comes first, with its message

export interface LogiGhoKeys {
  id: string;
  secret: string;
  key: string;
}
export interface SyncChange {
  id: string;
  number: string;
  guide: string;
  from: OrderStatus;
  to: OrderStatus;
  text: string; // LogiGho's words
}
export interface SyncResult {
  at: string;
  applied: boolean;
  auto?: boolean;
  checked: number; // orders on their way, with a guide
  found: number; // of those, the ones in LogiGho's list
  changes: SyncChange[];
  failed: number;
  unknown: string[]; // words that weren't understood
  review: number; // archived, without knowing how they ended
  partial: boolean; // LogiGho didn't answer everything in time
  fields?: string[]; // names of the fields (never their values) when the guide or the state weren't found
}
export interface SyncState {
  approvedAt?: string; // the person applied it once: it may run by itself
  lastAutoAt?: string;
  waiting?: Record<string, { to: string; at: string }>; // seen different in an earlier run
  last?: Omit<SyncResult, 'changes'> & { moved: number };
  error?: { at: string; text: string } | null;
}

export class LogiGhoApiError extends Error {}

export async function getSync(): Promise<SyncState> {
  const { data } = await (await db()).from('settings').select('data').eq('id', SETTINGS).maybeSingle();
  return (data?.data as SyncState) || {};
}
async function saveSync(patch: Partial<SyncState>) {
  const { error } = await (await db()).from('settings').upsert({ id: SETTINGS, data: { ...(await getSync()), ...patch } });
  if (error) throw new Error(error.message);
}
export async function forgetSync() {
  const { error } = await (await db()).from('settings').upsert({ id: SETTINGS, data: {} });
  if (error) throw new Error(error.message);
}

// ---------- calls ----------

async function send(url: string, init: RequestInit, until: number): Promise<Response> {
  const left = Math.min(25_000, until - Date.now());
  if (left < 500) throw new LogiGhoApiError('LogiGho está respondiendo muy lento. Intenta de nuevo en unos minutos.');
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(left), cache: 'no-store', redirect: 'error' });
  } catch (e: any) {
    throw new LogiGhoApiError(e?.name === 'TimeoutError' ? 'LogiGho no respondió a tiempo. Intenta de nuevo.' : 'No pudimos conectar con LogiGho. Intenta de nuevo.');
  }
}

async function tokenFor(k: LogiGhoKeys, until: number): Promise<string> {
  const res = await send(
    TOKEN_URL,
    {
      method: 'POST',
      headers: { Authorization: `Basic ${Buffer.from(`${k.id}:${k.secret}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: 'grant_type=client_credentials',
    },
    until,
  );
  const d: any = await res.json().catch(() => null);
  if (res.ok && d?.access_token) return String(d.access_token);
  throw new LogiGhoApiError(
    res.status === 400 || res.status === 401 ? 'LogiGho no aceptó el CLIENT_ID o el CLIENT_SECRET. Cópialos completos del archivo de llaves.' : `LogiGho no dio el acceso (HTTP ${res.status}). Intenta de nuevo.`,
  );
}

const slow = (e: unknown) => e instanceof LogiGhoApiError && e.message.startsWith('CONSULTA_DEMORADA');

async function get(k: LogiGhoKeys, token: string, path: string, until: number): Promise<any> {
  const res = await send(`${API}${path}`, { headers: { Authorization: `Bearer ${token}`, 'x-api-key': k.key, Accept: 'application/json' } }, until);
  const d: any = await res.json().catch(() => null);
  if (res.ok && d) return d;
  const code = String(d?.codigo || d?.error?.codigo || '').slice(0, 60);
  if (res.status === 503) throw new LogiGhoApiError('CONSULTA_DEMORADA: LogiGho está demorado. Intenta de nuevo en unos minutos.');
  if (code === 'SCOPE_INSUFICIENTE') throw new LogiGhoApiError('A la aplicación de LogiGho le falta el permiso para consultar guías (guias:leer). Actívalo en Logi Connect.');
  if (res.status === 403 && !code) throw new LogiGhoApiError('LogiGho no aceptó la API_KEY. Cópiala completa del archivo de llaves.');
  throw new LogiGhoApiError(`LogiGho no dejó consultar los pedidos (${code || `HTTP ${res.status}`}).`);
}

// Checks the three keys; returns the names of the stores they open.
export async function checkKeys(k: LogiGhoKeys): Promise<string[]> {
  const until = Date.now() + 40_000;
  const d = await get(k, await tokenFor(k, until), '/v1/tiendas', until);
  return (Array.isArray(d?.tiendas) ? d.tiendas : []).map((t: any) => String(t?.nombre || '').trim().slice(0, 80)).filter(Boolean).slice(0, 30);
}

export async function savedKeys(orgId: string): Promise<LogiGhoKeys | null> {
  const a = (await storedIntegrations(orgId)).logigho?.api;
  const k = a ? { id: decrypt(a.id), secret: decrypt(a.secret), key: decrypt(a.key) } : null;
  return k && k.id && k.secret && k.key ? (k as LogiGhoKeys) : null;
}

// ---------- reading the list ----------

const flat = (s: string) => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
const STATE_KEY = /^estado(de|del|dela)?(actual|guia|envio|transportadora|pedido)?$/; // not «EstadoPago», «EstadoRecaudo»…

export function readRow(row: any): { guides: string[]; text: string } {
  const all = Object.entries(row || {}).filter(([, v]) => typeof v === 'string' || typeof v === 'number').map(([k, v]) => [flat(k), String(v).trim()] as const);
  const guides = all.filter(([k, v]) => k.includes('guia') && /^[A-Za-z0-9 -]{6,40}$/.test(v) && /\d{5}/.test(v)).map(([, v]) => guideKey(v));
  // «Estado» first; another state field only when «Estado» doesn't say where the package is.
  const states = all.filter(([k, v]) => STATE_KEY.test(k) && v).sort(([a], [b]) => a.length - b.length).map(([, v]) => v.replace(/\s+/g, ' ').slice(0, 120));
  const says = states.find((s) => isClosedText(s) || !['guide', null].includes(shipStageOf(s)));
  return { guides, text: says || states[0] || '' };
}

const ymd = (t: number) => new Date(t - 5 * 3600_000).toISOString().slice(0, 10); // Colombia

// guide → LogiGho's words. A guide with two different states is left out.
async function readList(k: LogiGhoKeys, since: number, wanted: Set<string>, until: number) {
  const token = await tokenFor(k, until);
  const texts = new Map<string, string | null>();
  const fields = new Set<string>();
  let rows = 0;
  let guides = 0;
  let states = 0;
  let partial = false;
  const page = async (a: string, b: string, n: number) => {
    const d = await get(k, token, `/v1/pedidos?page=${n}&pageSize=${PAGE}&fechaDesde=${a}&fechaHasta=${b}`, until);
    if (d.Error) throw new LogiGhoApiError('LogiGho devolvió un error al listar los pedidos. Intenta de nuevo.');
    for (const row of Array.isArray(d.Resultado) ? d.Resultado : []) {
      const r = readRow(row);
      rows++;
      if (r.guides.length) guides++;
      if (r.text) states++;
      if (fields.size < 60) Object.keys(row || {}).forEach((x) => fields.add(x.slice(0, 40)));
      for (const g of r.guides) if (r.text && wanted.has(g)) texts.set(g, texts.has(g) && texts.get(g) !== r.text ? null : r.text);
    }
    const pages = Number(d.NumeroPaginas) || 1;
    if (pages > 20) partial = true;
    return Math.min(20, pages);
  };
  const days = async (from: number, to: number) => {
    const pages = await page(ymd(from), ymd(to), 1);
    for (let n = 2; n <= pages; n++) await page(ymd(from), ymd(to), n);
  };
  const windows: [number, number][] = [];
  for (let t = Date.now(); t >= since; t -= WINDOW_DAYS * DAY) windows.push([Math.max(since, t - (WINDOW_DAYS - 1) * DAY), t]);
  let firstError: unknown = null;
  // Three at a time. Too many orders in a week: day by day.
  await Promise.all(
    [0, 1, 2].map(async () => {
      for (let w = windows.shift(); w; w = windows.shift()) {
        try {
          await days(w[0], w[1]).catch(async (e) => {
            if (!slow(e)) throw e;
            for (let t = w![1]; t >= w![0]; t -= DAY) await days(t, t);
          });
        } catch (e) {
          firstError = firstError || e;
          partial = true;
          if (!slow(e)) windows.length = 0; // no access, or no time left
        }
      }
    }),
  );
  if (firstError && !rows) throw firstError;
  return { texts, partial, fields: rows && (!guides || !states) ? Array.from(fields) : undefined };
}

// ---------- what each order becomes ----------

const RANK: Partial<Record<OrderStatus, number>> = { shipped: 1, admitted: 2, delivered: 3, returned: 3 };

function decide(o: OrderItem, text: string): { to: OrderStatus; stage: ShipStage | null; write: boolean; unknown?: boolean; review?: boolean } {
  const prev = o.shipStatus;
  const same = { to: o.status, stage: null, write: false };
  if (isClosedText(text)) {
    const ended = closedStage(prev ? [prev, ...(prev.history || [])] : []);
    // Nobody knows how it ended: the order shows «Archivada: revisar».
    if (!ended) return { ...same, write: !isClosedText(prev?.text), review: true };
    return { to: STAGE_STATUS[ended], stage: ended, write: true };
  }
  const stage = shipStageOf(text);
  if (!stage) return { ...same, unknown: true };
  if (stage === 'guide') return same;
  const to = STAGE_STATUS[stage];
  if ((RANK[to] || 0) > (RANK[o.status] || 0)) return { to, stage, write: true };
  // Same status: only what the notices didn't tell (none arrived, or a novelty was missed).
  return { to: o.status, stage, write: !prev || (stage === 'novelty' && prev.stage !== 'novelty') };
}

async function onTheWay(): Promise<{ id: string; status: OrderStatus; data: OrderItem; created_at: string }[]> {
  const d = await db();
  const out: any[] = [];
  for (let after = ''; ; ) {
    const { data, error } = await d.from('orders').select('id, status, created_at, data').in('status', ['shipped', 'admitted']).gt('id', after).order('id', { ascending: true }).limit(500);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if ((data || []).length < 500) return out;
    after = out[out.length - 1].id;
  }
}

async function apply(id: string, text: string, now: string): Promise<boolean> {
  const d = await db();
  const { data: row, error } = await d.from('orders').select('status, data').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  const from = row?.status as OrderStatus;
  if (from !== 'shipped' && from !== 'admitted') return false; // moved meanwhile
  const o = { ...(row!.data as OrderItem), status: from };
  const x = decide(o, text);
  if (!x.write) return false;
  const next: OrderItem = {
    ...o,
    status: x.to,
    shipStatus: { stage: x.stage, text, novelty: null, at: now, source: 'logigho', history: [{ at: now, text, stage: x.stage, novelty: null }, ...(o.shipStatus?.history || [])].slice(0, 20) },
    ...(x.to === 'admitted' && from !== 'admitted' ? { admittedAt: now } : {}),
    ...(x.stage === 'novelty' ? { novelty: { reason: 'carrier', text, at: now, since: noveltySince(o, now), by: 'LogiGho', sent: false, fields: { novelty: text, guide: o.trackingNumber || '', carrier: o.carrier || '' } } } : {}),
    ...(from !== x.to ? stockLog(o.stock, from, x.to, now) : {}),
  };
  const { data: done, error: e } = await d.from('orders').update({ status: x.to, data: next }).eq('id', id).eq('status', from).select('id');
  if (e) throw new Error(e.message);
  if (!done?.length) return false;
  // Stores that count the sale when it's delivered.
  if (x.to === 'delivered') await reportSale(next).catch((err) => console.error('Conversions API', err));
  return true;
}

// Compares every order on its way with LogiGho's list. mode: look (changes nothing), apply (the person said yes) or
// auto (only what was already different in an earlier run).
export async function syncWithLogiGho(k: LogiGhoKeys, mode: 'look' | 'apply' | 'auto', ms = 45_000): Promise<SyncResult> {
  const until = Date.now() + ms;
  const now = new Date().toISOString();
  const oldest = Date.now() - MAX_DAYS * DAY;
  const orders = (await onTheWay()).filter((r) => guideKey(r.data.trackingNumber).length >= 6 && Date.parse(r.created_at) >= oldest);
  const out: SyncResult = { at: now, applied: mode !== 'look', ...(mode === 'auto' ? { auto: true } : {}), checked: orders.length, found: 0, changes: [], failed: 0, unknown: [], review: 0, partial: false };
  const state = await getSync();
  const waiting: NonNullable<SyncState['waiting']> = {};
  if (orders.length) {
    const since = Math.max(oldest, Math.min(...orders.map((r) => Date.parse(r.created_at))) - DAY);
    const list = await readList(k, since, new Set(orders.map((r) => guideKey(r.data.trackingNumber))), until);
    out.partial = list.partial;
    out.fields = list.fields;
    const todo: { r: (typeof orders)[number]; text: string; to: OrderStatus }[] = [];
    const unknown = new Set<string>();
    for (const r of orders) {
      const text = list.texts.get(guideKey(r.data.trackingNumber));
      if (!text) continue;
      out.found++;
      const x = decide({ ...r.data, status: r.status }, text);
      if (x.unknown) unknown.add(text);
      if (x.review) out.review++;
      if (!x.write) continue;
      const seen = state.waiting?.[r.id];
      if (mode === 'auto' && !(seen && seen.to === text && Date.now() - Date.parse(seen.at) >= SETTLED_MS)) {
        waiting[r.id] = seen && seen.to === text ? seen : { to: text, at: now };
        continue;
      }
      todo.push({ r, text, to: x.to });
    }
    out.unknown = Array.from(unknown).slice(0, 12);
    for (let i = 0; i < todo.length; i += 10)
      await Promise.all(
        todo.slice(i, i + 10).map(async ({ r, text, to }) => {
          try {
            if (mode !== 'look' && !(await apply(r.id, text, now))) return;
            out.changes.push({ id: r.id, number: r.data.orderNumber, guide: r.data.trackingNumber || '', from: r.status, to, text });
          } catch (e) {
            out.failed++;
            console.error('LogiGho, pedido', r.id, e);
          }
        }),
      );
  }
  if (mode !== 'look') {
    const { changes, ...rest } = out;
    await saveSync({ last: { ...rest, moved: changes.length }, error: null, waiting, ...(mode === 'apply' ? { approvedAt: state.approvedAt || now, lastAutoAt: now } : {}) });
  }
  return out;
}

// From the 5-minute check: every 12 hours, once the person applied it the first time.
export async function processLogiGhoSync() {
  const org = await currentOrgId();
  if (!(await storedIntegrations(org)).logigho?.api) return;
  const s = await getSync();
  if (!s.approvedAt || (s.lastAutoAt && Date.now() - Date.parse(s.lastAutoAt) < EVERY_MS)) return;
  const k = await savedKeys(org);
  if (!k) return;
  await saveSync({ lastAutoAt: new Date().toISOString() });
  await syncWithLogiGho(k, 'auto', 25_000).catch((e) => saveSync({ error: { at: new Date().toISOString(), text: e instanceof LogiGhoApiError ? e.message : 'No se pudo revisar con LogiGho.' } }));
}
