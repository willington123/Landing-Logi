// Scheduled work (AI call retries/scheduled calls, WhatsApp fallback templates).
// Woken up by /api/cron/run (Supabase pg_cron, cron-job.org or Vercel Cron) and, as a backup,
// by landing visits and the panel (at most once every few minutes).
import { timingSafeEqual } from 'crypto';
import { waitUntil } from '@vercel/functions';
import { cloudEnabled, db } from '@/lib/server/db';
import { processCallQueue } from '@/lib/server/voice-actions';
import { processWaFallback } from '@/lib/server/wa-actions';
import { processDailySummary } from '@/lib/server/daily-summary';
import { processFollowUps } from '@/lib/server/followup';
import { processAppointmentReminders, processComeBack } from '@/lib/server/agenda-reminders';
import { integrationsOrg, runWithOrg } from '@/lib/server/tenant';
import { rawDb } from '@/lib/server/supabase';
import { orgsWithConnections } from '@/lib/server/integrations';
import { orgsWithFlows, processFlows } from '@/lib/server/flows';
import { processBilling, runBillingNotices } from '@/lib/server/billing';

export type RunSource = 'cron' | 'visita' | 'panel';

export interface SchedulerInfo {
  lastRunAt?: string;
  lastSource?: RunSource;
  lastCronAt?: string; // last run started by the scheduled task itself
  lastDeniedAt?: string; // last call to /api/cron/run with a wrong CRON_SECRET
  lastWa?: { at: string; sent: number; failed: number; error?: string }; // last run that sent (or tried) fallback templates
  shipSweptAt?: string; // lib/server/shipping-sweep.ts ran (once per store)
  lastError?: { at: string; error: string };
}

const BACKUP_EVERY_MS = 3 * 60 * 1000;
const BACKUP_WITH_CRON_MS = 7 * 60 * 1000; // the scheduled task is alive and comes every 5 minutes: only if it's late

export function cronAuthorized(authHeader: string | null, querySecret: string | null): 'ok' | 'missing' | 'denied' {
  const secret = (process.env.CRON_SECRET || '').trim();
  if (!secret) return 'missing';
  const given = (authHeader || '').replace(/^Bearer\s+/i, '') || querySecret || '';
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b) ? 'ok' : 'denied';
}

export async function getSchedulerInfo(): Promise<SchedulerInfo> {
  const { data } = await (await db()).from('settings').select('data').eq('id', 'scheduler').maybeSingle();
  return (data?.data as SchedulerInfo) || {};
}

async function noteRun(source: RunSource): Promise<SchedulerInfo> {
  const now = new Date().toISOString();
  const current = await getSchedulerInfo().catch(() => ({}) as SchedulerInfo);
  await (await db())
    .from('settings')
    .upsert({ id: 'scheduler', data: { ...current, lastRunAt: now, lastSource: source, ...(source === 'cron' ? { lastCronAt: now } : {}) } });
  return current;
}

async function patchInfo(patch: Partial<SchedulerInfo>) {
  const current = await getSchedulerInfo().catch(() => ({}) as SchedulerInfo);
  await (await db()).from('settings').upsert({ id: 'scheduler', data: { ...current, ...patch } });
}

// A call with the wrong secret (e.g. CRON_SECRET changed after the SQL was copied). At most once a minute.
export async function noteDenied() {
  return runWithOrg(integrationsOrg(), noteDeniedForOrg);
}

async function noteDeniedForOrg() {
  try {
    if (!cloudEnabled()) return;
    const info = await getSchedulerInfo();
    if (info.lastDeniedAt && Date.now() - new Date(info.lastDeniedAt).getTime() < 60 * 1000) return;
    await patchInfo({ lastDeniedAt: new Date().toISOString() });
  } catch {
    // diagnostics only
  }
}

const PARALLEL = 5; // stores looked after at the same time
const PER_STORE_MS = 40_000; // one busy store can't use up everybody's time
const JUST_RAN_MS = 60_000; // another run is with this store, or just was
const CRON_MS = 200_000; // the scheduled task may take 300 s (maxDuration); no store starts after this
const VISIT_MS = 40_000; // started by a visit or the panel: short

// The main store first (its lastRunAt tells everyone that a run started), then those that have waited longest: if the
// time runs out, the stores left behind are the first ones next time.
async function storesInOrder(): Promise<string[]> {
  const main = integrationsOrg();
  const [connected, flows, runs] = await Promise.all([
    orgsWithConnections().catch(() => [main]),
    orgsWithFlows().catch(() => [] as string[]),
    rawDb()
      .from('settings')
      .select('org_id, at:data->>lastRunAt')
      .eq('id', 'scheduler')
      .then((r: any) => new Map<string, string>((r.data || []).map((x: any) => [x.org_id, x.at || '']))),
  ]);
  const last = (org: string) => runs.get(org) || '';
  const fresh = new Date(Date.now() - JUST_RAN_MS).toISOString();
  const rest = Array.from(new Set([...connected, ...flows])).filter((o) => o !== main && last(o) < fresh);
  return [main, ...rest.sort((a, b) => (last(a) < last(b) ? -1 : last(a) > last(b) ? 1 : 0))];
}

// Runs the pending work of every store with WhatsApp or Vapi connected (each inside its own store), a few at a time.
// Returns the main store's result plus how many stores ran.
export async function runScheduled(origin?: string, source: RunSource = 'cron') {
  const orgs = cloudEnabled() ? await storesInOrder() : [integrationsOrg()];
  const started = Date.now();
  const end = started + (source === 'cron' ? CRON_MS : VISIT_MS);
  let main: Awaited<ReturnType<typeof runScheduledForOrg>> = { calls: null, whatsapp: null, followUps: null, reminders: null, comeBack: null };
  let next = 0;
  const worker = async () => {
    while (next < orgs.length && Date.now() < end) {
      const org = orgs[next++];
      // Mass sends go on after the answer, within what is left of the function's 300 s.
      const sendMs = source === 'cron' ? Math.min(240_000, started + 280_000 - Date.now()) : 40_000;
      const r = await runWithOrg(org, () => runScheduledForOrg(origin, source, Math.min(end, Date.now() + PER_STORE_MS), sendMs)).catch((e) => {
        console.error('Tareas programadas:', org, e);
        return null;
      });
      if (r && org === integrationsOrg()) main = r;
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, orgs.length) }, worker));
  const waiting = orgs.length - next;
  if (waiting) console.warn(`Tareas programadas: ${waiting} de ${orgs.length} tiendas quedan de primeras en la próxima revisión`);
  // Plans: automatic monthly charges and payments Wompi hasn't confirmed yet (platform-wide).
  const billing = cloudEnabled() ? await processBilling().catch((e) => ({ error: String(e?.message || e) })) : null;
  const notices = cloudEnabled() ? await runBillingNotices().catch((e) => ({ error: String(e?.message || e) })) : null;
  return { ...main, stores: next, waiting, ms: Date.now() - started, billing, notices };
}

async function runScheduledForOrg(origin: string | undefined, source: RunSource, deadline: number, sendMs: number) {
  if (!cloudEnabled()) return { calls: null, whatsapp: null, followUps: null, reminders: null, comeBack: null };
  const info = await noteRun(source).catch(() => null);
  if (info && !info.shipSweptAt)
    await (await import('@/lib/server/shipping-sweep'))
      .sweepShipped()
      .then(() => patchInfo({ shipSweptAt: new Date().toISOString() }))
      .catch((e) => console.error('Estados de envío:', e));
  const [calls, whatsapp, followUps, reminders, comeBack] = await Promise.all([
    processCallQueue(origin).catch((e) => ({ error: String(e?.message || e) })),
    processWaFallback(deadline).catch((e) => ({ sent: 0, failed: 0, error: String(e?.message || e) })),
    processFollowUps(new Date(), deadline).catch((e) => ({ sent: 0, skipped: 0, error: String(e?.message || e) })),
    processAppointmentReminders(new Date(), deadline).catch((e) => ({ sent: 0, failed: 0, error: String(e?.message || e) })),
    processComeBack(new Date(), deadline).catch((e) => ({ sent: 0, failed: 0, error: String(e?.message || e) })),
  ]);
  // The owner's summary of the day.
  await processDailySummary().catch((e) => console.error('Resumen diario:', e));
  // Once a day: what no longer matters about old chats («No necesita respuesta», automatic replies, who had them open).
  const today = new Date();
  if (today.getUTCHours() === 8 && today.getUTCMinutes() < 5) {
    const { dropOldChats } = await import('@/lib/server/chat-rows');
    const ago = (days: number) => new Date(today.getTime() - days * 86400_000);
    await Promise.all([dropOldChats('done', ago(60)), dropOldChats('auto', ago(8)), dropOldChats('here', ago(1)), dropOldChats('followup', ago(60)), (await import('@/lib/server/shopify-carts')).dropOldCarts(), (await import('@/lib/server/chat-files')).dropOldFiles()]).catch((e) => console.error('Chats antiguos:', e));
  }
  // The store's own flows: waits that ended and chats that went quiet.
  await processFlows(new Date(), deadline).catch((e) => console.error('Flujos:', e));
  // Mass sends whose time came, or left halfway: they go on after this run answers.
  await (await import('@/lib/server/broadcasts')).processBroadcasts(sendMs).catch((e) => console.error('Envíos masivos:', e));
  // Shopify abandoned carts whose wait ended.
  await (await import('@/lib/server/shopify-carts')).processCarts(new Date(), deadline).catch((e) => console.error('Carritos Shopify:', e));
  // Products running out.
  await (await import('@/lib/server/inventory')).processStockAlerts().catch((e) => console.error('Inventario:', e));
  // Guides whose notice from LogiGho never came (every 12 hours, only stores that saved its API keys).
  if (source === 'cron') await (await import('@/lib/server/logigho-api')).processLogiGhoSync().catch((e) => console.error('LogiGho:', e));
  // Guide and status of the orders sent to Dropi (every hour).
  if (source === 'cron') await (await import('@/lib/server/dropi-sync')).processDropiSync().catch((e) => console.error('Dropi:', e));
  // Files of the chats, before WhatsApp drops them (stores whose API key may read files).
  await (await import('@/lib/server/chat-files')).saveChatFiles(deadline).catch((e) => console.error('Archivos de los chats:', e));
  // Keep what happened so the panel can explain it.
  const now = new Date().toISOString();
  const patch: Partial<SchedulerInfo> = {};
  if (whatsapp.sent || whatsapp.failed) patch.lastWa = { at: now, sent: whatsapp.sent, failed: whatsapp.failed, error: whatsapp.error };
  const err = (whatsapp.error && !whatsapp.sent && !whatsapp.failed ? whatsapp.error : '') || ('error' in (calls || {}) ? String((calls as any).error) : '');
  if (err) patch.lastError = { at: now, error: err };
  if (Object.keys(patch).length) await patchInfo(patch).catch(() => {});
  return { calls, whatsapp, followUps, reminders, comeBack };
}

// Backup trigger: runs the scheduled work if nobody did in the last few minutes. Never throws.
// It goes on after the answer: whoever opened the panel used to wait for it, up to 40 seconds with several stores.
export function maybeRunScheduled(origin: string | undefined, source: RunSource): void {
  waitUntil(runWithOrg(integrationsOrg(), () => maybeRunScheduledForOrg(origin, source)));
}

let looked = 0; // this server asked a moment ago: with many visits there's no need to ask on each one
async function maybeRunScheduledForOrg(origin: string | undefined, source: RunSource) {
  try {
    if (!cloudEnabled() || Date.now() - looked < 30_000) return;
    looked = Date.now();
    const info = await getSchedulerInfo();
    const cronAlive = info.lastCronAt && Date.now() - new Date(info.lastCronAt).getTime() < 3 * BACKUP_WITH_CRON_MS;
    if (info.lastRunAt && Date.now() - new Date(info.lastRunAt).getTime() < (cronAlive ? BACKUP_WITH_CRON_MS : BACKUP_EVERY_MS)) return;
    await runScheduled(origin, source);
  } catch (e) {
    console.error('Tareas programadas (respaldo):', e);
  }
}

// SQL for Supabase (pg_cron + pg_net) that calls /api/cron/run every 5 minutes.
export function supabaseCronSql(baseUrl: string): string | null {
  const secret = (process.env.CRON_SECRET || '').trim();
  if (!secret || !baseUrl) return null;
  const q = (s: string) => s.replace(/'/g, "''");
  return `-- Konnexa: revisión automática cada 5 minutos (llamadas IA y plantillas de WhatsApp de respaldo).
-- Pégalo en Supabase → SQL Editor → New query → Run. Se puede volver a ejecutar sin problema.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

select cron.schedule(
  'logipages-tareas',
  '*/5 * * * *',
  $job$
    select net.http_get(
      url := '${q(baseUrl)}/api/cron/run',
      headers := jsonb_build_object('Authorization', 'Bearer ${q(secret)}'),
      timeout_milliseconds := 30000
    );
  $job$
);`;
}
