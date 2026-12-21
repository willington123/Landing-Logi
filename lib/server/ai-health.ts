// Claude (Anthropic) credits: Anthropic doesn't tell an API key its balance, so Konnexa (1) notices the moment
// Claude refuses for lack of credit (or a bad key) and shows a red bar in the whole panel, and (2) adds up what each
// reply costs (list prices) so the store sees how much of the balance it loaded is left.
// Kept per store in "settings": ai_health (the last problem, cleared by the next good answer) and ai_spend.
import { rawDb } from '@/lib/server/supabase';
import { requestOrgSync } from '@/lib/server/tenant';
import { BOT_MODELS } from '@/lib/bot';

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
  balance?: number; // what the store says it loaded in Anthropic (US$)…
  balanceAt?: string; // …when…
  balanceStart?: number; // …and `total` at that moment (left = balance - (total - balanceStart))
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

// Problems already known per store in this server instance, so a good answer only writes when something changes.
const known = new Map<string, AiProblem | null>();

export async function noteAiProblem(problem: AiProblem, message = '', org = requestOrgSync()) {
  if (!org) return;
  try {
    const cur = (await read<AiHealth>(org, 'ai_health')) || { problem: null };
    known.set(org, problem);
    if (cur.problem === problem && cur.notifiedAt && Date.now() - Date.parse(cur.notifiedAt) < 6 * 3600_000) return;
    const now = new Date().toISOString();
    await write(org, 'ai_health', { problem, at: cur.problem === problem && cur.at ? cur.at : now, message: message.slice(0, 300), notifiedAt: now });
    const { pushToStore } = await import('@/lib/server/push');
    await pushToStore(
      {
        kind: 'alert',
        chatId: 'ai',
        title: problem === 'no_credit' ? '⚠️ Claude se quedó sin créditos' : problem === 'bad_key' ? '⚠️ La clave de Claude no funciona' : '⚠️ Se acabaron las respuestas de IA del plan',
        body: problem === 'no_credit' ? 'El asistente no está respondiendo. Recarga saldo en console.anthropic.com → Billing.' : 'El asistente no está respondiendo. Revísalo en Konnexa.',
      },
      org,
    );
  } catch (e) {
    console.error('Aviso de créditos de Claude', e);
  }
}

export async function noteAiOk(org = requestOrgSync()) {
  if (!org || known.get(org) === null) return;
  try {
    const cur = await read<AiHealth>(org, 'ai_health');
    if (cur?.problem) await write(org, 'ai_health', { problem: null });
    known.set(org, null);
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

// The store loaded `balance` US$ in Anthropic now: the bar counts down from it.
export async function setAiBalance(org: string, balance: number | null) {
  const cur = await getAiSpend(org);
  const next: AiSpend = { total: cur.total, month: cur.month, monthUsd: cur.monthUsd };
  if (balance && balance > 0) Object.assign(next, { balance: Math.round(balance * 100) / 100, balanceAt: new Date().toISOString(), balanceStart: cur.total });
  await write(org, 'ai_spend', next);
  // A new balance usually means the credits are back.
  if (balance && balance > 0) await noteAiOk(org);
  return next;
}

// fetch for the Anthropic SDK: reads each answer's cost and Claude's credit errors, without touching the answer.
export function watchedFetch(): typeof fetch {
  return async (input: any, init?: any) => {
    const res = await fetch(input, init);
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
