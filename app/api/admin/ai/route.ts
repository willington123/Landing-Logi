import { NextRequest } from 'next/server';
import { rawDb } from '@/lib/server/supabase';
import { requirePlatformAdmin } from '@/lib/server/admin';
import { platformClaudeKey, seal, updateIntegrations } from '@/lib/server/integrations';
import { checkAnthropic } from '@/lib/server/integrations-api';
import { forgetAiProblem, getAiHealth, platformSpend, setAiBalance } from '@/lib/server/ai-health';
import { integrationsOrg, runWithOrg } from '@/lib/server/tenant';
import { mask } from '@/lib/server/secrets';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

const problem = (e: any) => (e?.status === 403 ? fail(e.message, 403) : failFrom(e));
const month = () => new Date().toISOString().slice(0, 7);

// The platform's Claude key (never whole), its balance and what each store spends with it.
export async function GET() {
  try {
    await requirePlatformAdmin();
    const [key, health, spend, orgs, used, old] = await Promise.all([
      platformClaudeKey(),
      getAiHealth(integrationsOrg()),
      platformSpend(),
      rawDb().from('organizations').select('id, name'),
      rawDb().from('settings').select('org_id, data').eq('id', 'usage'),
      rawDb().from('settings').select('org_id').eq('id', 'integrations').not('data->anthropic', 'is', null),
    ]);
    const bad = orgs.error || used.error || old.error;
    if (bad) throw new Error(bad.message);
    const replies = Object.fromEntries((used.data || []).map((r: any) => [r.org_id, r.data?.month === month() ? Math.round(r.data.aiReplies || 0) : 0]));
    const saver = Object.fromEntries((used.data || []).map((r: any) => [r.org_id, r.data?.month === month() ? r.data.saver || 0 : 0]));
    const hadKey = new Set((old.data || []).map((r: any) => r.org_id));
    const main = integrationsOrg();
    const stores = (orgs.data || [])
      .map((o: any) => ({ id: o.id, name: o.name, usd: spend.byStore[o.id] || 0, replies: o.id === main ? null : replies[o.id] || 0, saver: saver[o.id] || 0, hadKey: o.id !== main && hadKey.has(o.id) }))
      .filter((s) => s.usd > 0 || s.replies || s.saver || s.hadKey)
      .sort((a, b) => b.usd - a.usd);
    return ok({
      key: key ? { source: key.source, masked: mask(key.key) } : null,
      health: { problem: health.problem === 'plan_used' ? null : health.problem, at: health.at },
      spend: { month: spend.month, balance: spend.balance, balanceAt: spend.balanceAt, left: spend.left },
      stores,
    });
  } catch (e) {
    return problem(e);
  }
}

// { apiKey } = the key every store uses. { balance } = US$ loaded in Anthropic now (0 = stop counting down).
export async function PUT(req: NextRequest) {
  try {
    await requirePlatformAdmin();
    const b = await req.json().catch(() => ({}));
    if (b.apiKey !== undefined) {
      const apiKey = String(b.apiKey || '').trim().slice(0, 300);
      if (!apiKey.startsWith('sk-ant-')) return fail('La clave de Anthropic empieza por sk-ant-. Créala en console.anthropic.com → API Keys.');
      try {
        await checkAnthropic(apiKey);
      } catch (e: any) {
        return fail(e.message);
      }
      await runWithOrg(integrationsOrg(), () => updateIntegrations((s) => ({ ...s, anthropic: { apiKey: seal(apiKey), connectedAt: new Date().toISOString() } })));
      await forgetAiProblem();
      return ok();
    }
    const n = Number(String(b.balance ?? '').replace(',', '.'));
    if (b.balance && !(n > 0 && n <= 100000)) return fail('Escribe cuántos dólares cargaste, por ejemplo 20.');
    await setAiBalance(n > 0 ? n : null);
    return ok();
  } catch (e) {
    return problem(e);
  }
}

// Forget the key saved in the panel (back to the one in Vercel, if any).
export async function DELETE() {
  try {
    await requirePlatformAdmin();
    await runWithOrg(integrationsOrg(), () =>
      updateIntegrations((s) => {
        const next = { ...s };
        delete next.anthropic;
        return next;
      }),
    );
    return ok();
  } catch (e) {
    return problem(e);
  }
}
