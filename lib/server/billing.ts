// Plans, subscriptions, usage limits and payments (Wompi). Server-only. Platform-wide tables, so rawDb().
import { createHash, randomBytes } from 'crypto';
import { rawDb } from '@/lib/server/supabase';
import { changeSetting } from '@/lib/server/db';
import { MAIN_ORG } from '@/lib/server/constants';
import { emailConfigured } from '@/lib/server/email';
import { notifyPaymentApproved, notifyPlanEnding, notifyPlanExpired, notifyRenewalFailed, notifyTrialEnding } from '@/lib/server/notify';
import { AI_PACK, DEFAULT_PLANS, GRACE_DAYS, PREPAY, TRIAL_AI_REPLIES, TRIAL_DAYS, TRIAL_PLAN, carryDays, extraStoreAi, planKind, prepayTotal, saverCap, type Plan, type PlanId, type PlanKind, type SubStatus } from '@/lib/plans';

const env = (k: string) => (process.env[k] || '').trim();
const DAY = 86400000;

// ---------- plans ----------

let plansCache: { plans: Plan[]; until: number } | null = null;
export async function getPlans(): Promise<Plan[]> {
  if (plansCache && plansCache.until > Date.now()) return plansCache.plans;
  const { data } = await rawDb().from('platform_settings').select('data').eq('id', 'plans').maybeSingle();
  const saved = (data?.data as { plans?: Plan[] })?.plans;
  // Plans (or fields) that didn't exist when they were saved come from the defaults.
  const plans = DEFAULT_PLANS.map((d) => ({ ...d, ...(Array.isArray(saved) ? saved.find((p) => p?.id === d.id) : null) }));
  plansCache = { plans, until: Date.now() + 30_000 };
  return plans;
}
export async function savePlans(plans: Plan[]) {
  const { error } = await rawDb().from('platform_settings').upsert({ id: 'plans', data: { plans } });
  if (error) throw new Error(error.message);
  plansCache = null;
}
export async function planById(id: string): Promise<Plan> {
  const plans = await getPlans();
  return plans.find((p) => p.id === id) || plans.find((p) => p.id === TRIAL_PLAN)!;
}

// ---------- subscriptions ----------

export interface SubRow {
  org_id: string;
  plan: PlanId;
  status: SubStatus;
  trial_ends_at: string | null;
  current_period_end: string | null;
  auto_renew: boolean;
  payment_source_id: string | null;
  card_brand: string | null;
  card_last4: string | null;
  customer_email: string | null;
  retries: number;
  next_retry_at: string | null;
  canceled_at: string | null;
}

export interface Subscription extends SubRow {
  effective: SubStatus; // the status right now (a trial or period that ended reads 'expired')
  accessEndsAt: string | null;
  daysLeft: number | null;
  panelLocked: boolean; // only the Plan page works
  landingsOff: boolean; // public landings stop (after the grace days)
  noSales: boolean; // an agenda plan: landings, orders, inventory and shipping are off
  planInfo: Plan;
}

export async function startTrial(orgId: string) {
  const { error } = await rawDb()
    .from('subscriptions')
    .upsert({ org_id: orgId, plan: TRIAL_PLAN, status: 'trialing', trial_ends_at: new Date(Date.now() + TRIAL_DAYS * DAY).toISOString() }, { onConflict: 'org_id', ignoreDuplicates: true });
  if (error) throw new Error(error.message);
}

export function computeSub(row: SubRow, plan: Plan, now = Date.now()): Subscription {
  const ends = row.status === 'trialing' ? row.trial_ends_at : row.current_period_end;
  const endMs = ends ? new Date(ends).getTime() : null;
  let effective: SubStatus = row.status;
  if (row.status !== 'exempt' && (endMs === null || endMs <= now)) effective = 'expired';
  const locked = effective === 'expired';
  return {
    ...row,
    effective,
    accessEndsAt: ends,
    daysLeft: endMs === null ? null : Math.max(0, Math.ceil((endMs - now) / DAY)),
    panelLocked: locked,
    landingsOff: locked && (endMs === null || now > endMs + GRACE_DAYS * DAY),
    noSales: plan.kind === 'agenda' && row.status !== 'exempt',
    planInfo: plan,
  };
}

// Stores without a row (created before plans existed): the main store is exempt, others get a trial.
export async function getSubscription(orgId: string): Promise<Subscription> {
  let { data } = await rawDb().from('subscriptions').select('*').eq('org_id', orgId).maybeSingle();
  if (!data) {
    if (orgId === MAIN_ORG) await rawDb().from('subscriptions').upsert({ org_id: orgId, plan: 'escala', status: 'exempt' }, { onConflict: 'org_id', ignoreDuplicates: true });
    else await startTrial(orgId);
    ({ data } = await rawDb().from('subscriptions').select('*').eq('org_id', orgId).maybeSingle());
  }
  const row = data as SubRow;
  return computeSub(row, await planById(row.plan));
}

export async function updateSubscription(orgId: string, patch: Partial<SubRow>) {
  const { error } = await rawDb().from('subscriptions').update({ ...patch, updated_at: new Date().toISOString() }).eq('org_id', orgId);
  if (error) throw new Error(error.message);
  forgetAccess(orgId);
}

// Quick check used on every panel request and public landing (cached briefly).
type Access = { locked: boolean; landingsOff: boolean; noSales: boolean }; // noSales: an agenda plan, without landings or orders
const accessCache = new Map<string, Access & { until: number }>();
const accessAsking = new Map<string, Promise<Access>>(); // requests that arrive together share one check
export function forgetAccess(orgId?: string) {
  accessAsking.clear();
  if (orgId) accessCache.delete(orgId);
  else accessCache.clear();
}
export async function access(orgId: string): Promise<Access> {
  const hit = accessCache.get(orgId);
  if (hit && hit.until > Date.now()) return hit;
  const same = accessAsking.get(orgId);
  if (same) return same;
  const check: Promise<Access> = readAccess(orgId)
    .then((res) => {
      // Not if it was forgotten meanwhile. A locked or limited store is asked again soon: it may have just paid.
      if (accessAsking.get(orgId) === check) accessCache.set(orgId, { ...res, until: Date.now() + (res.locked || res.noSales ? 10_000 : 60_000) });
      return res;
    })
    .finally(() => accessAsking.get(orgId) === check && accessAsking.delete(orgId));
  accessAsking.set(orgId, check);
  return check;
}
async function readAccess(orgId: string): Promise<Access> {
  let res: Access = { locked: false, landingsOff: false, noSales: false };
  try {
    const s = await getSubscription(orgId);
    res = { locked: s.panelLocked, landingsOff: s.landingsOff, noSales: s.noSales };
  } catch (e: any) {
    // Plans not set up yet (migration not run): never lock anyone out.
    if (!/subscriptions|platform_settings|does not exist|schema cache/i.test(String(e?.message))) throw e;
  }
  return res;
}

// ---------- usage and limits ----------

const monthStart = () => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1).toISOString();
};
const monthKey = () => new Date().toISOString().slice(0, 7);

export async function usage(orgId: string) {
  const count = async (table: string, f: (q: any) => any) => {
    const { count: n } = await f(rawDb().from(table).select('*', { count: 'exact', head: true }));
    return n || 0;
  };
  const [landings, orders, members, ai] = await Promise.all([
    count('landings', (q) => q.eq('org_id', orgId)),
    count('orders', (q) => q.eq('org_id', orgId).gte('created_at', monthStart())),
    count('memberships', (q) => q.eq('org_id', orgId)),
    aiUsed(orgId),
  ]);
  return { landings, ordersThisMonth: orders, members, aiReplies: ai };
}

// ---------- first store and extra stores ----------
// The plan's price covers the owner's first store; each other store of the same owner pays the plan's
// "tienda extra" price and gets half the free AI replies.

async function ownerOf(orgId: string): Promise<string | null> {
  const { data } = await rawDb().from('memberships').select('user_id, created_at').eq('org_id', orgId).eq('role', 'owner').order('created_at', { ascending: true }).limit(1);
  return (data?.[0]?.user_id as string) || null;
}

// The owner's first store (the oldest one that isn't free of charge). For a plan to sell, stores that only pay for
// the agenda don't count: an agenda plan must not halve the price of a sales one.
export async function firstStoreOf(orgId: string, kind: PlanKind): Promise<string> {
  const owner = await ownerOf(orgId);
  if (!owner) return orgId;
  const { data: ms } = await rawDb().from('memberships').select('org_id').eq('user_id', owner).eq('role', 'owner');
  const ids = (ms || []).map((m) => m.org_id as string);
  if (ids.length <= 1) return orgId;
  const [{ data: orgs }, { data: subs }] = await Promise.all([
    rawDb().from('organizations').select('id, created_at').in('id', ids),
    rawDb().from('subscriptions').select('org_id, status, plan').in('org_id', ids),
  ]);
  const exempt = new Set((subs || []).filter((x) => x.status === 'exempt' || (kind === 'store' && x.org_id !== orgId && planKind(x.plan as string) === 'agenda')).map((x) => x.org_id as string));
  const first = (orgs || []).filter((o) => !exempt.has(o.id as string)).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))[0];
  return (first?.id as string) || orgId;
}
export const isExtraStore = async (orgId: string, kind: PlanKind) => (await firstStoreOf(orgId, kind)) !== orgId;

// The owner's stores that pay the "tienda extra" price only because this one has a plan to sell.
export async function storesLeaningOn(orgId: string): Promise<string[]> {
  const owner = await ownerOf(orgId);
  if (!owner || (await firstStoreOf(orgId, 'store')) !== orgId) return [];
  const { data: ms } = await rawDb().from('memberships').select('org_id').eq('user_id', owner).eq('role', 'owner').neq('org_id', orgId);
  const ids = (ms || []).map((m) => m.org_id as string);
  if (!ids.length) return [];
  const { data: subs } = await rawDb().from('subscriptions').select('org_id, plan').in('org_id', ids).in('status', ['active', 'past_due']);
  const paying = (subs || []).filter((x) => planKind(x.plan as string) === 'store').map((x) => x.org_id as string);
  if (!paying.length) return [];
  const { data: orgs } = await rawDb().from('organizations').select('id, name, created_at').in('id', paying).order('created_at', { ascending: true }).limit(1);
  return (orgs || []).map((o) => o.name as string);
}

export const monthlyPrice = (plan: Plan, extra: boolean) => (extra ? plan.extraStorePrice : plan.price);

// Free AI replies this month for this store.
async function includedAi(orgId: string, s?: Subscription): Promise<number> {
  const sub = s || (await getSubscription(orgId));
  if (sub.effective === 'trialing') return TRIAL_AI_REPLIES;
  return (await isExtraStore(orgId, sub.planInfo.kind)) ? extraStoreAi(sub.planInfo) : sub.planInfo.aiReplies;
}

// Bought replies that don't expire (used after the month's free ones).
export async function aiCredits(orgId: string): Promise<number> {
  const { data } = await rawDb().from('settings').select('data').eq('org_id', orgId).eq('id', 'ai_credits').maybeSingle();
  return Math.max(0, Number((data?.data as { balance?: number })?.balance) || 0);
}
// replies < 0 spends them.
export async function addAiCredits(orgId: string, replies: number) {
  await changeSetting<{ balance?: number; at: string }>('ai_credits', (cur) => {
    const had = Math.max(0, Number(cur?.balance) || 0);
    if (replies < 0 && !had) return undefined;
    return { balance: Math.max(0, Math.round((had + replies) * 100) / 100), at: new Date().toISOString() };
  }, orgId);
}

// This month's replies: the plan's (weighed by model) and the ones in "modo económico" (one by one).
async function aiMonth(orgId: string): Promise<{ aiReplies: number; saver: number }> {
  const { data } = await rawDb().from('settings').select('data').eq('org_id', orgId).eq('id', 'usage').maybeSingle();
  return thisMonth(data?.data as AiMonth | undefined);
}
interface AiMonth {
  month?: string;
  aiReplies?: number;
  saver?: number;
}
const thisMonth = (u?: AiMonth | null) => (u?.month === monthKey() ? { aiReplies: u.aiReplies || 0, saver: u.saver || 0 } : { aiReplies: 0, saver: 0 });
// A busy store answers several chats at the same moment: every reply counts.
async function countAi(orgId: string, add: { aiReplies?: number; saver?: number }) {
  const u = await changeSetting<AiMonth>('usage', (cur) => {
    const was = thisMonth(cur);
    return { month: monthKey(), aiReplies: Math.round((was.aiReplies + (add.aiReplies || 0)) * 100) / 100, saver: was.saver + (add.saver || 0) };
  }, orgId);
  return thisMonth(u);
}
const aiUsed = async (orgId: string) => (await aiMonth(orgId)).aiReplies;

// A reply in "modo económico". Returns how many go this month (1 = it just started).
export async function addSaverReply(orgId: string): Promise<number> {
  return (await countAi(orgId, { saver: 1 })).saver;
}

// count > 1 for heavier jobs (a whole landing page counts as several replies).
// count can be fractional: replies weigh by model (see MODEL_WEIGHT).
export async function addAiReply(orgId: string, count = 1) {
  const next = (await countAi(orgId, { aiReplies: count })).aiReplies;
  const used = Math.max(0, next - count);
  // Past the free ones: take it from the bought replies.
  const inc = await includedAi(orgId).catch(() => Infinity);
  const over = Math.max(0, next - inc) - Math.max(0, used - inc);
  if (over > 0) await addAiCredits(orgId, -over);
}

// Replies the store may still send this month with the platform's Claude key.
export const aiRepliesLeft = async (orgId: string) => (await aiAllowance(orgId)).left;

// left = the plan's and the bought ones. saverLeft = the ones in "modo económico" for when those run out.
export async function aiAllowance(orgId: string): Promise<{ left: number; saverLeft: number; saverUsed: number }> {
  const s = await getSubscription(orgId).catch(() => null);
  if (!s || s.panelLocked) return { left: 0, saverLeft: 0, saverUsed: 0 };
  // Stores without charge (the platform owner's own businesses) use the platform's Claude key without a monthly cap.
  if (s.effective === 'exempt') return { left: UNLIMITED_AI, saverLeft: 0, saverUsed: 0 };
  const [included, used, credits] = await Promise.all([includedAi(orgId, s), aiMonth(orgId), aiCredits(orgId)]);
  return {
    left: Math.max(0, included - used.aiReplies) + credits,
    saverLeft: s.effective === 'trialing' ? 0 : Math.max(0, saverCap(s.planInfo) - used.saver),
    saverUsed: used.saver,
  };
}

export const UNLIMITED_AI = 1_000_000_000;

export class LimitError extends Error {
  status = 402;
}

export const NO_SALES = 'Tu plan es solo para agendar: no incluye landings, pedidos, inventario ni envíos. Cambia a un plan para vender en Plan y pagos.';

export async function assertCanAddLanding(orgId: string) {
  const s = await getSubscription(orgId);
  if (s.noSales) throw new LimitError(NO_SALES);
  if (s.effective === 'exempt' || s.planInfo.landings === null) return;
  const { landings } = await usage(orgId);
  if (landings >= s.planInfo.landings) throw new LimitError(`Tu plan ${s.planInfo.name} permite ${s.planInfo.landings} landings. Mejora tu plan en Plan y pagos para crear más.`);
}

export async function assertCanAddMember(orgId: string) {
  const s = await getSubscription(orgId);
  if (s.effective === 'exempt' || s.planInfo.members === null) return;
  const { members } = await usage(orgId);
  if (members >= s.planInfo.members) throw new LimitError(`Tu plan ${s.planInfo.name} permite ${s.planInfo.members} personas. Mejora tu plan en Plan y pagos para agregar más.`);
}

// ---------- agenda plans ----------

interface SavedAgenda {
  businessType?: string;
  staff?: { id: string; name: string; active: boolean }[];
}
async function savedAgenda(orgId: string): Promise<SavedAgenda> {
  const { data, error } = await rawDb().from('settings').select('data').eq('org_id', orgId).eq('id', 'agenda').maybeSingle();
  if (error) throw new Error(error.message); // it may be saved again: never on top of a failed read
  return (data?.data as SavedAgenda) || {};
}
const writeAgenda = async (orgId: string, a: SavedAgenda) => {
  const { error } = await rawDb().from('settings').upsert({ org_id: orgId, id: 'agenda', data: a });
  if (error) throw new Error(error.message);
};
export async function businessOf(orgId: string) {
  const a = await savedAgenda(orgId);
  return { appointments: a.businessType === 'appointments', staff: (a.staff || []).filter((p) => p.active !== false).map((p) => ({ id: p.id, name: p.name })) };
}
export async function setAppointments(orgId: string) {
  const a = await savedAgenda(orgId);
  if (a.businessType !== 'appointments') await writeAgenda(orgId, { ...a, businessType: 'appointments' });
}

// Before paying for a plan: the professionals must fit in it.
export async function assertPlanFits(orgId: string, plan: Plan) {
  if (plan.staff === null) return;
  const n = (await businessOf(orgId)).staff.length;
  if (n > plan.staff) throw new LimitError(`Tienes ${n} profesionales activos y el plan ${plan.name} permite ${plan.staff}. Elige quiénes siguen o toma un plan más grande.`);
}

// The professionals who stay, chosen while paying for a smaller plan. The others are only turned off.
export async function keepStaff(orgId: string, keep: string[]) {
  const a = await savedAgenda(orgId);
  await writeAgenda(orgId, { ...a, staff: (a.staff || []).map((p) => (keep.includes(p.id) ? p : { ...p, active: false })) });
}

// ---------- Wompi ----------

export function wompiConfigured() {
  return Boolean(env('WOMPI_PUBLIC_KEY') && env('WOMPI_PRIVATE_KEY') && env('WOMPI_INTEGRITY_SECRET') && env('WOMPI_EVENTS_SECRET'));
}
const wompiApi = () => env('WOMPI_API_URL') || (env('WOMPI_PUBLIC_KEY').startsWith('pub_prod_') ? 'https://production.wompi.co/v1' : 'https://sandbox.wompi.co/v1');

export class WompiError extends Error {
  constructor(message: string, public httpStatus: number) {
    super(message);
  }
}

async function wompi(path: string, init: RequestInit & { auth?: 'public' | 'private' } = {}) {
  const key = init.auth === 'public' ? env('WOMPI_PUBLIC_KEY') : env('WOMPI_PRIVATE_KEY');
  const res = await fetch(`${wompiApi()}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}`, ...(init.headers || {}) },
    signal: AbortSignal.timeout(15000),
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Logged in full (Vercel → Logs) so a failed payment can be diagnosed; no card data is ever sent here.
    console.error('Wompi error', res.status, path.replace(/\/merchants\/.*/, '/merchants/…'), JSON.stringify(data));
    const flat = (v: unknown): string[] => (v && typeof v === 'object' ? Object.entries(v as object).flatMap(([k, x]) => (typeof x === 'object' ? flat(x).map((m) => (/^\d+$/.test(k) ? m : `${k}: ${m}`)) : [/^\d+$/.test(k) ? String(x) : `${k}: ${x}`])) : v ? [String(v)] : []);
    const detail = [data?.error?.type, ...flat(data?.error?.messages), data?.error?.reason].filter(Boolean).join(' · ');
    throw new WompiError(`Wompi: ${detail || 'sin detalle'} (HTTP ${res.status})`, res.status);
  }
  return data;
}

// Integrity signature Wompi requires on every payment: SHA256(reference + amount + currency + integrity secret).
export const integrity = (reference: string, amountCents: number, currency = 'COP') =>
  createHash('sha256').update(`${reference}${amountCents}${currency}${env('WOMPI_INTEGRITY_SECRET')}`).digest('hex');

// Hosted checkout (card, PSE, Nequi, Bancolombia). Wompi sends the customer back to redirectUrl?id=<transaction>.
export function checkoutUrl(p: { reference: string; amountCents: number; email?: string | null; redirectUrl: string }) {
  const q = new URLSearchParams({
    'public-key': env('WOMPI_PUBLIC_KEY'),
    currency: 'COP',
    'amount-in-cents': String(p.amountCents),
    reference: p.reference,
    'signature:integrity': integrity(p.reference, p.amountCents),
    'redirect-url': p.redirectUrl,
  });
  if (p.email) q.set('customer-data:email', p.email);
  return `${env('WOMPI_CHECKOUT_URL') || 'https://checkout.wompi.co/p/'}?${q.toString()}`;
}

export async function acceptanceTokens() {
  const d = await wompi(`/merchants/${env('WOMPI_PUBLIC_KEY')}`, { auth: 'public' });
  return {
    acceptance: d?.data?.presigned_acceptance as { acceptance_token: string; permalink: string } | undefined,
    personal: d?.data?.presigned_personal_data_auth as { acceptance_token: string; permalink: string } | undefined,
  };
}

// Wompi's transaction lookup is a public endpoint; the private key is only a fallback.
export async function getTransaction(id: string) {
  const path = `/transactions/${encodeURIComponent(id)}`;
  const d = await wompi(path, { auth: 'public' }).catch(() => wompi(path));
  return d.data as WompiTx;
}

export interface WompiTx {
  id: string;
  reference: string;
  status: string; // PENDING | APPROVED | DECLINED | VOIDED | ERROR
  amount_in_cents: number;
  currency: string;
  payment_method_type?: string;
  status_message?: string;
}

// Webhook check: SHA256 of the values listed in signature.properties + timestamp + events secret.
export function validEvent(body: any): boolean {
  const props: string[] = body?.signature?.properties || [];
  const checksum = String(body?.signature?.checksum || '');
  if (!props.length || !checksum || !env('WOMPI_EVENTS_SECRET')) return false;
  const value = (path: string) => path.split('.').reduce((o: any, k) => (o == null ? o : o[k]), body?.data);
  const raw = props.map((p) => String(value(p) ?? '')).join('') + String(body?.timestamp ?? '') + env('WOMPI_EVENTS_SECRET');
  return createHash('sha256').update(raw).digest('hex').toUpperCase() === checksum.toUpperCase();
}

// ---------- payments ----------

const newRef = (orgId: string) => `LP-${orgId.replace(/^org_/, '').slice(0, 10)}-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`.toUpperCase();

export async function createPayment(orgId: string, planId: PlanId, kind: 'checkout' | 'auto' | 'manual', months = 1) {
  const plan = await planById(planId);
  if (!PREPAY.some((p) => p.months === months)) months = 1;
  const monthly = monthlyPrice(plan, await isExtraStore(orgId, plan.kind));
  const row = {
    id: `pay_${randomBytes(9).toString('base64url')}`,
    org_id: orgId,
    plan: plan.id,
    amount_cents: prepayTotal(monthly, months) * 100,
    currency: 'COP',
    reference: newRef(orgId),
    status: 'PENDING',
    kind,
    months,
  };
  const { error } = await rawDb().from('payments').insert(row);
  if (error) throw new Error(error.message);
  return row;
}

// A pack of extra AI replies (plan "aipack": approving it adds replies, it doesn't change the plan).
export const AI_PACK_PLAN = 'aipack';
export async function createAiPackPayment(orgId: string) {
  const row = {
    id: `pay_${randomBytes(9).toString('base64url')}`,
    org_id: orgId,
    plan: AI_PACK_PLAN,
    amount_cents: AI_PACK.price * 100,
    currency: 'COP',
    reference: newRef(orgId),
    status: 'PENDING',
    kind: 'checkout',
    months: 0,
  };
  const { error } = await rawDb().from('payments').insert(row);
  if (error) throw new Error(error.message);
  return row;
}

// Records a Wompi transaction on its payment and, when approved, extends the subscription (only once).
export async function applyTransaction(tx: WompiTx): Promise<{ applied: boolean; status: string; orgId?: string }> {
  const { data: pay } = await rawDb().from('payments').select('*').eq('reference', tx.reference).maybeSingle();
  if (!pay) return { applied: false, status: 'unknown_reference' };
  if (Number(tx.amount_in_cents) !== Number(pay.amount_cents) || (tx.currency || 'COP') !== pay.currency) {
    await rawDb().from('payments').update({ status: 'ERROR', error: 'El monto no coincide.', wompi_id: tx.id, updated_at: new Date().toISOString() }).eq('id', pay.id);
    return { applied: false, status: 'amount_mismatch', orgId: pay.org_id };
  }
  // Already applied: a late or repeated notice never changes it again.
  if (pay.applied_at) return { applied: false, status: pay.status, orgId: pay.org_id };
  const now = new Date().toISOString();
  await rawDb()
    .from('payments')
    .update({ status: tx.status, wompi_id: tx.id, method: tx.payment_method_type || null, error: tx.status === 'APPROVED' ? null : tx.status_message || null, updated_at: now })
    .eq('id', pay.id);

  if (tx.status === 'APPROVED' && !pay.applied_at) {
    // Claim the payment first so a webhook and a redirect can't both extend the subscription.
    const { data: claimed } = await rawDb().from('payments').update({ applied_at: now }).eq('id', pay.id).is('applied_at', null).select('id');
    if (!claimed?.length) return { applied: false, status: tx.status, orgId: pay.org_id };
    if (pay.plan === AI_PACK_PLAN) {
      await addAiCredits(pay.org_id, AI_PACK.replies);
      return { applied: true, status: tx.status, orgId: pay.org_id };
    }
    await extendPeriod(pay.org_id, pay.plan, pay.months || 1);
    const after = await getSubscription(pay.org_id).catch(() => null);
    await notifyPaymentApproved(pay.org_id, { planName: after?.planInfo.name || pay.plan, amountCents: Number(pay.amount_cents), periodEnd: after?.current_period_end || null }).catch(() => {});
    return { applied: true, status: tx.status, orgId: pay.org_id };
  }
  if (['DECLINED', 'ERROR', 'VOIDED'].includes(tx.status) && pay.kind === 'auto') {
    const sub = await getSubscription(pay.org_id);
    // A first charge that fails (e.g. during the trial) only turns the automatic charge off.
    if (!['active', 'past_due'].includes(sub.status)) {
      await updateSubscription(pay.org_id, { auto_renew: false });
      return { applied: false, status: tx.status, orgId: pay.org_id };
    }
    const retries = (sub.retries || 0) + 1;
    await updateSubscription(pay.org_id, { status: 'past_due', retries, next_retry_at: retries >= 3 ? null : new Date(Date.now() + DAY).toISOString(), ...(retries >= 3 ? { auto_renew: false } : {}) });
    await notifyRenewalFailed(pay.org_id, { planName: sub.planInfo.name, reason: tx.status_message || null, lastTry: retries >= 3, periodEnd: sub.current_period_end }).catch(() => {});
  }
  return { applied: false, status: tx.status, orgId: pay.org_id };
}

export async function extendPeriod(orgId: string, planId: string, months = 1) {
  const sub = await getSubscription(orgId);
  // Paid time left (or trial days left) is kept: the new month starts when it ends.
  const left = ['active', 'past_due', 'trialing'].includes(sub.effective) && sub.accessEndsAt ? new Date(sub.accessEndsAt) : null;
  const next = await planById(planId);
  let base = left && left.getTime() > Date.now() ? left : new Date();
  // From the agenda to selling: what was paid buys fewer days of the dearer plan.
  if (sub.noSales && next.kind === 'store' && sub.effective !== 'trialing') {
    const [from, to] = [monthlyPrice(sub.planInfo, await isExtraStore(orgId, 'agenda')), monthlyPrice(next, await isExtraStore(orgId, 'store'))];
    base = new Date(Date.now() + carryDays(base.getTime() - Date.now(), from, to));
  }
  if (next.kind === 'agenda') await setAppointments(orgId);
  const end = new Date(base);
  end.setMonth(end.getMonth() + months);
  await updateSubscription(orgId, { plan: planId as PlanId, status: sub.status === 'exempt' ? 'exempt' : 'active', current_period_end: end.toISOString(), retries: 0, next_retry_at: null });
}

// Monthly automatic charges with the saved card (and a check of payments still pending). Runs with the scheduled tasks.
export async function processBilling() {
  const out = { charged: 0, checked: 0, errors: [] as string[] };
  if (!wompiConfigured()) return out;
  const soon = new Date(Date.now() + DAY).toISOString();
  const { data: due } = await rawDb()
    .from('subscriptions')
    .select('*')
    .eq('auto_renew', true)
    .in('status', ['active', 'past_due'])
    .lte('current_period_end', soon)
    .limit(100);
  for (const s of (due || []) as SubRow[]) {
    if (!s.payment_source_id || (s.next_retry_at && new Date(s.next_retry_at).getTime() > Date.now())) continue;
    // Never two automatic charges in flight for the same store.
    const { data: pending } = await rawDb().from('payments').select('id').eq('org_id', s.org_id).eq('kind', 'auto').eq('status', 'PENDING').limit(1);
    if (pending?.length) continue;
    try {
      const pay = await createPayment(s.org_id, s.plan, 'auto');
      const tx = await chargeCard({ sourceId: s.payment_source_id, amountCents: pay.amount_cents, reference: pay.reference, email: s.customer_email || '' });
      await applyTransaction(tx);
      out.charged++;
    } catch (e: any) {
      out.errors.push(`${s.org_id}: ${e?.message || e}`);
      await updateSubscription(s.org_id, { status: 'past_due', retries: (s.retries || 0) + 1, next_retry_at: new Date(Date.now() + DAY).toISOString() }).catch(() => {});
    }
  }
  // Payments Wompi hasn't confirmed by webhook: ask for them (older than 2 minutes, last 3 days).
  const { data: pend } = await rawDb()
    .from('payments')
    .select('id, wompi_id')
    .eq('status', 'PENDING')
    .lte('created_at', new Date(Date.now() - 120000).toISOString())
    .gte('created_at', new Date(Date.now() - 3 * DAY).toISOString())
    .limit(50);
  for (const p of pend || []) {
    if (!p.wompi_id) continue;
    try {
      await applyTransaction(await getTransaction(p.wompi_id));
      out.checked++;
    } catch (e: any) {
      out.errors.push(`${p.id}: ${e?.message || e}`);
    }
  }
  return out;
}

// Reminder emails (trial ending, plan ending without automatic charge, plan expired). Each one is sent once.
export async function runBillingNotices() {
  const out = { sent: 0 };
  if (!emailConfigured()) return out;
  const { data } = await rawDb().from('subscriptions').select('*').in('status', ['trialing', 'active', 'past_due']).limit(1000);
  const plans = await getPlans();
  for (const row of (data || []) as SubRow[]) {
    const s = computeSub(row, plans.find((p) => p.id === row.plan) || plans[1]);
    const endMs = s.accessEndsAt ? new Date(s.accessEndsAt).getTime() : null;
    if (!endMs) continue;
    let key: string | null = null;
    let send: (() => Promise<unknown>) | null = null;
    if (s.effective === 'trialing' && s.daysLeft !== null && s.daysLeft <= 2) {
      key = `trial:${s.accessEndsAt}`;
      send = () => notifyTrialEnding(row.org_id, { endsAt: s.accessEndsAt!, daysLeft: s.daysLeft! });
    } else if (s.effective === 'active' && !row.auto_renew && s.daysLeft !== null && s.daysLeft <= 3) {
      key = `ending:${s.accessEndsAt}`;
      send = () => notifyPlanEnding(row.org_id, { planName: s.planInfo.name, endsAt: s.accessEndsAt!, daysLeft: s.daysLeft! });
    } else if (s.effective === 'expired' && Date.now() - endMs < GRACE_DAYS * DAY) {
      key = `expired:${s.accessEndsAt}`;
      send = () => notifyPlanExpired(row.org_id, { graceUntil: new Date(endMs + GRACE_DAYS * DAY).toISOString() });
    }
    if (!key || !send) continue;
    const { data: n } = await rawDb().from('settings').select('data').eq('org_id', row.org_id).eq('id', 'notices').maybeSingle();
    const sent: string[] = Array.isArray((n?.data as any)?.sent) ? (n!.data as any).sent : [];
    if (sent.includes(key)) continue;
    const r = (await send().catch(() => ({ ok: false }))) as { ok: boolean; skipped?: boolean };
    if (r.ok || r.skipped) {
      await rawDb().from('settings').upsert({ org_id: row.org_id, id: 'notices', data: { sent: [...sent, key].slice(-20) } });
      if (r.ok) out.sent++;
    }
  }
  return out;
}

// Saves a card (tokenized in the browser) for automatic monthly charges.
export async function savePaymentSource(p: { token: string; email: string; acceptanceToken: string; personalToken?: string }) {
  const d = await wompi('/payment_sources', {
    method: 'POST',
    body: JSON.stringify({ type: 'CARD', token: p.token, customer_email: p.email, acceptance_token: p.acceptanceToken, ...(p.personalToken ? { accept_personal_auth: p.personalToken } : {}) }),
  });
  return { id: String(d.data.id), brand: d.data?.public_data?.brand || null, last4: d.data?.public_data?.last_four || null };
}

export async function chargeCard(p: { sourceId: string; amountCents: number; reference: string; email: string }): Promise<WompiTx> {
  const d = await wompi('/transactions', {
    method: 'POST',
    body: JSON.stringify({
      amount_in_cents: p.amountCents,
      currency: 'COP',
      signature: integrity(p.reference, p.amountCents),
      customer_email: p.email,
      payment_method: { installments: 1 },
      reference: p.reference,
      payment_source_id: Number(p.sourceId),
      recurrent: true,
    }),
  });
  await rawDb().from('payments').update({ wompi_id: String(d.data.id), updated_at: new Date().toISOString() }).eq('reference', p.reference);
  return d.data as WompiTx;
}

// ---------- platform admin ----------

export function isPlatformAdmin(email: string | null | undefined) {
  const list = env('PLATFORM_ADMIN_EMAILS')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return Boolean(email && list.includes(email.toLowerCase()));
}
