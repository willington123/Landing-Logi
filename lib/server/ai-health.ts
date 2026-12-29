// Claude (Anthropic) credits: Anthropic doesn't tell an API key its balance, so Konnexa (1) notices the moment
// Claude refuses for lack of credit (or a bad key) and shows a red bar in the whole panel, and (2) adds up what each
// reply costs (list prices) so the platform admin sees how much of the balance is left.
// One key for every store (the platform's): "no credits" and "bad key" are kept once, in the main store's ai_health;
// each store's own ai_health only says its plan's replies ran out. ai_spend is per store; the balance is the platform's.
// All in "settings"; the next good answer clears ai_health.
import { rawDb } from '@/lib/server/supabase';
import { integrationsOrg, requestOrgSync } from '@/lib/server/tenant';
import { BOT_MODELS } from '@/lib/bot';
import { soundJson } from '@/lib/server/sound-json';

export type AiProblem = 'no_credit' | 'bad_key' | 'plan_used';
export interface AiHealth {
  problem: AiProblem | null;
  at?: string; // when it started
  message?: string;
  notifiedAt?: string;
}
export interface AiSpend {
  total: number; // US$ since Konnexa started counting
  month: string; // yyyy-mm
  monthUsd: number;
  balance?: number; // main store only: what the admin says is loaded in Anthropic (US$)…
  balanceAt?: string; // …when…
  balanceStart?: number; // …and the total of ALL the stores at that moment (left = balance - (total - balanceStart))
  balanceAll?: boolean; // false in balances from before, which only counted the main store
}

const monthKey = () => new Date().toISOString().slice(0, 7);
const read = async <T>(org: string, id: string): Promise<T | null> => {
  const { data } = await rawDb().from('settings').select('data').eq('org_id', org).eq('id', id).maybeSingle();
  return (data?.data as T) ?? null;
};
const write = (org: string, id: string, data: unknown) => rawDb().from('settings').upsert({ org_id: org, id, data });

// What Claude's error means for the store (null = a passing error: overloaded, rate limit, bad request…).
export function aiProblemOf(status: number, message: string): AiProblem | null {
  if (/credit balance is too low|insufficient.?credit|billing/i.test(message)) return 'no_credit';
  if (status === 401 || /invalid x-api-key|authentication_error|invalid api key/i.test(message)) return 'bad_key';
  return null;
}

// Stores known to be fine in this server instance (until when), so a good answer rarely reads the database.
const fine = new Map<string, number>();
const FINE_MS = 5 * 60_000;

export async function noteAiProblem(problem: AiProblem, message = '', store = requestOrgSync()) {
  if (!store) return;
  const org = problem === 'plan_used' ? store : integrationsOrg();
  try {
    const cur = (await read<AiHealth>(org, 'ai_health')) || { problem: null };
    fine.delete(org);
    if (cur.problem === problem && cur.notifiedAt && Date.now() - Date.parse(cur.notifiedAt) < 6 * 3600_000) return;
    const now = new Date().toISOString();
    await write(org, 'ai_health', { problem, at: cur.problem === problem && cur.at ? cur.at : now, message: message.slice(0, 300), notifiedAt: now });
    const { pushToStore } = await import('@/lib/server/push');
    await pushToStore(
      {
        kind: 'alert',
        chatId: 'ai',
        title: problem === 'no_credit' ? '⚠️ Claude se quedó sin créditos' : problem === 'bad_key' ? '⚠️ La clave de Claude no funciona' : '⚠️ Se acabaron las respuestas de IA del plan',
        body: problem === 'no_credit' ? 'El asistente no está respondiendo en ninguna tienda. Recarga saldo en console.anthropic.com → Billing.' : problem === 'bad_key' ? 'El asistente no está respondiendo en ninguna tienda. Cambia la clave en Admin plataforma → IA.' : 'El asistente no está respondiendo. Revísalo en Konnexa.',
        ...(problem === 'plan_used' ? {} : { url: '/admin#ia' }),
      },
      org,
    );
  } catch (e) {
    console.error('Aviso de créditos de Claude', e);
  }
}

// The plan's replies ran out and the assistant goes on with the cheapest model: said once a month to the team.
export async function tellSaverStarted(org: string) {
  const { pushToStore } = await import('@/lib/server/push');
  await pushToStore(
    { kind: 'alert', chatId: 'ai', title: 'Tu asistente pasó a modo económico', body: 'Se acabaron las respuestas de IA de tu plan este mes. Sigue contestando con una IA más sencilla. Puedes sumar respuestas en Mi plan.', url: '/plan' },
    org,
  );
}

export async function noteAiOk(store = requestOrgSync()) {
  if (store) await Promise.all(Array.from(new Set([store, integrationsOrg()])).map(clearHealth));
}
async function clearHealth(org: string) {
  if ((fine.get(org) || 0) > Date.now()) return;
  try {
    const cur = await read<AiHealth>(org, 'ai_health');
    if (cur?.problem) await write(org, 'ai_health', { problem: null });
    fine.set(org, Date.now() + FINE_MS);
  } catch {}
}

// List price of a call (US$), by the model family in its name.
export function callUsd(model: string, u: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null }) {
  const id = /opus/i.test(model) ? 'quality' : /haiku/i.test(model) ? 'economy' : 'balanced';
  const p = BOT_MODELS.find((m) => m.id === id)!.price;
  return ((u.input_tokens || 0) * p.input + (u.output_tokens || 0) * p.output + (u.cache_read_input_tokens || 0) * p.cacheRead + (u.cache_creation_input_tokens || 0) * p.cacheWrite) / 1_000_000;
}

export async function addAiSpend(usd: number, org = requestOrgSync()) {
  if (!org || !(usd > 0)) return;
  try {
    const cur = (await read<AiSpend>(org, 'ai_spend')) || { total: 0, month: monthKey(), monthUsd: 0 };
    const month = monthKey();
    await write(org, 'ai_spend', { ...cur, total: round(cur.total + usd), month, monthUsd: round((cur.month === month ? cur.monthUsd : 0) + usd) });
  } catch {}
}
const round = (n: number) => Math.round(n * 10000) / 10000;

export async function getAiSpend(org: string): Promise<AiSpend> {
  const s = (await read<AiSpend>(org, 'ai_spend')) || { total: 0, month: monthKey(), monthUsd: 0 };
  return s.month === monthKey() ? s : { ...s, month: monthKey(), monthUsd: 0 };
}
export const getAiHealth = async (org: string) => (await read<AiHealth>(org, 'ai_health')) || { problem: null };

// What every store spent with the platform's key, and what is left of the balance the admin loaded.
export async function platformSpend() {
  const { data, error } = await rawDb().from('settings').select('org_id, data').eq('id', 'ai_spend');
  if (error) throw new Error(error.message);
  const rows = (data || []) as { org_id: string; data: AiSpend }[];
  const total = round(rows.reduce((n, r) => n + (r.data?.total || 0), 0));
  const byStore = Object.fromEntries(rows.map((r) => [r.org_id, r.data?.month === monthKey() ? r.data.monthUsd || 0 : 0]));
  const main = rows.find((r) => r.org_id === integrationsOrg())?.data;
  const spent = (main?.balanceAll ? total : main?.total || 0) - (main?.balanceStart || 0);
  return {
    total,
    byStore,
    month: round(Object.values(byStore).reduce((n, x) => n + x, 0)),
    balance: main?.balance ?? null,
    balanceAt: main?.balanceAt ?? null,
    left: main?.balance ? Math.max(0, main.balance - spent) : null,
  };
}

// The admin loaded `balance` US$ in Anthropic now: the bar counts down from it.
export async function setAiBalance(balance: number | null) {
  const org = integrationsOrg();
  const [cur, all] = await Promise.all([getAiSpend(org), platformSpend()]);
  const next: AiSpend = { total: cur.total, month: cur.month, monthUsd: cur.monthUsd };
  if (balance && balance > 0) Object.assign(next, { balance: Math.round(balance * 100) / 100, balanceAt: new Date().toISOString(), balanceStart: all.total, balanceAll: true });
  await write(org, 'ai_spend', next);
  // A new balance usually means the credits are back.
  if (balance && balance > 0) await forgetAiProblem();
}
export async function forgetAiProblem() {
  fine.delete(integrationsOrg());
  await clearHealth(integrationsOrg());
}

// fetch for the Anthropic SDK: reads each answer's cost and Claude's credit errors, without touching the answer.
export function watchedFetch(): typeof fetch {
  return async (input: any, init?: any) => {
    const res = await fetch(input, init?.body ? { ...init, body: soundJson(init.body) } : init);
    const org = requestOrgSync();
    if (!org) return res;
    try {
      if (!res.ok) {
        const body = await res.clone().text().catch(() => '');
        const problem = aiProblemOf(res.status, body);
        if (problem) await noteAiProblem(problem, body.replace(/\s+/g, ' ').slice(0, 300), org);
      } else if (/json/i.test(res.headers.get('content-type') || '')) {
        const d = await res.clone().json().catch(() => null);
        if (d?.usage && d?.model) await addAiSpend(callUsd(String(d.model), d.usage), org);
        await noteAiOk(org);
      } else await noteAiOk(org); // a stream: its cost is added by whoever reads it (finalMessage)
    } catch {}
    return res;
  };
}
