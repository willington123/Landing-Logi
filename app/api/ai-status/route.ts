import { platformClaudeKey } from '@/lib/server/integrations';
import { UNLIMITED_AI, aiAllowance, isPlatformAdmin, usage } from '@/lib/server/billing';
import { getAiHealth, platformSpend } from '@/lib/server/ai-health';
import { getUser } from '@/lib/server/accounts';
import { currentOrgId, integrationsOrg, sessionUserId } from '@/lib/server/tenant';
import { failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

// Claude for this store: a problem right now and the plan's replies left. Only the platform admin also gets the
// reason (no credits, bad key) and the balance; a store just learns that the AI is paused on Konnexa's side.
export async function GET() {
  try {
    const org = await currentOrgId();
    const main = integrationsOrg();
    const uid = sessionUserId();
    const [key, user, platform] = await Promise.all([platformClaudeKey(), uid ? getUser(uid) : null, getAiHealth(main)]);
    const admin = isPlatformAdmin(user?.email);
    let plan: { used: number; left: number; saver: { used: number; left: number } } | null = null;
    let usedUp = false;
    if (key && org !== main) {
      const a = await aiAllowance(org).catch(() => null);
      if (a && a.left < UNLIMITED_AI / 2) {
        plan = { used: Math.round((await usage(org).catch(() => null))?.aiReplies || 0), left: a.left > 0 ? Math.max(1, Math.floor(a.left)) : 0, saver: { used: a.saverUsed, left: a.saverLeft } };
        usedUp = a.left <= 0 && a.saverLeft <= 0;
      }
    }
    const down = platform.problem === 'no_credit' || platform.problem === 'bad_key';
    // "Used up" only when a customer was left without an answer (not to every store without replies).
    const own = !down && usedUp ? await getAiHealth(org) : null;
    const health = down ? { problem: admin ? platform.problem : 'paused', at: platform.at } : own?.problem === 'plan_used' ? { problem: 'plan_used', at: own.at } : { problem: null };
    const spend = admin ? await platformSpend().catch(() => null) : null;
    return ok({ connected: Boolean(key), admin, health, plan, spend: spend && { balance: spend.balance, left: spend.left } });
  } catch (e) {
    return failFrom(e);
  }
}
