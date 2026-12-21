import { NextRequest } from 'next/server';
import { anthropicKey } from '@/lib/server/integrations';
import { UNLIMITED_AI, aiRepliesLeft, usage } from '@/lib/server/billing';
import { getAiHealth, getAiSpend, setAiBalance } from '@/lib/server/ai-health';
import { Forbidden, requireManager } from '@/lib/server/integrations-api';
import { currentOrgId } from '@/lib/server/tenant';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

// Claude for this store: a problem right now (no credits, bad key, plan replies used up), what it spent, and how
// much of the balance the store loaded is left. own = the store pays Anthropic directly (its key or the Vercel one).
export async function GET() {
  try {
    const org = await currentOrgId();
    const [health, spend, key] = await Promise.all([getAiHealth(org), getAiSpend(org), anthropicKey(org).catch(() => null)]);
    const own = key?.source === 'store' || key?.source === 'env' || (key?.source === 'plan' && (key.left || 0) >= UNLIMITED_AI / 2);
    let plan: { used: number; left: number } | null = null;
    if (!own && process.env.ANTHROPIC_API_KEY) {
      const [u, left] = await Promise.all([usage(org).catch(() => null), aiRepliesLeft(org).catch(() => 0)]);
      plan = { used: Math.round(u?.aiReplies || 0), left: Math.floor(left) };
    }
    const left = spend.balance ? Math.max(0, spend.balance - (spend.total - (spend.balanceStart || 0))) : null;
    return ok({ connected: Boolean(key), own, health, spend: { month: spend.monthUsd, balance: spend.balance ?? null, balanceAt: spend.balanceAt ?? null, left }, plan });
  } catch (e) {
    return failFrom(e);
  }
}

// { balance } = US$ the store just loaded in Anthropic (0 / null = stop counting down).
export async function PUT(req: NextRequest) {
  try {
    await requireManager();
    const org = await currentOrgId();
    const b = await req.json().catch(() => ({}));
    const n = Number(String(b.balance ?? '').replace(',', '.'));
    if (b.balance && !(n > 0 && n <= 100000)) return fail('Escribe cuántos dólares cargaste, por ejemplo 20.', 400);
    await setAiBalance(org, n > 0 ? n : null);
    return ok();
  } catch (e) {
    return e instanceof Forbidden ? fail(e.message, 403) : failFrom(e);
  }
}
