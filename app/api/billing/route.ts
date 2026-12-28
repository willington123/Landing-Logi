import { rawDb } from '@/lib/server/supabase';
import { aiAllowance, aiCredits, businessOf, firstStoreOf, getPlans, getSubscription, storesLeaningOn, usage, wompiConfigured } from '@/lib/server/billing';
import { AI_PACK, PREPAY, extraStoreAi } from '@/lib/plans';
import { currentOrgId, currentRole } from '@/lib/server/tenant';
import { failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

// The store's plan, usage this month, available plans and payment history.
export async function GET() {
  try {
    const orgId = await currentOrgId();
    const role = await currentRole();
    const [sub, plans, use, first, firstAgenda, business, leaning, credits, allowance, { data: payments }] = await Promise.all([
      getSubscription(orgId),
      getPlans(),
      usage(orgId),
      firstStoreOf(orgId, 'store'),
      firstStoreOf(orgId, 'agenda'),
      businessOf(orgId),
      storesLeaningOn(orgId),
      aiCredits(orgId),
      aiAllowance(orgId),
      rawDb().from('payments').select('id, plan, amount_cents, currency, reference, status, method, kind, created_at, applied_at, error').eq('org_id', orgId).order('created_at', { ascending: false }).limit(24),
    ]);
    const extra = (kind: string) => (kind === 'agenda' ? firstAgenda : first) !== orgId;
    const pub = (process.env.WOMPI_PUBLIC_KEY || '').trim();
    return ok({
      canManage: role === 'owner' || role === 'admin',
      subscription: {
        plan: sub.plan,
        status: sub.status,
        effective: sub.effective,
        accessEndsAt: sub.accessEndsAt,
        daysLeft: sub.daysLeft,
        panelLocked: sub.panelLocked,
        landingsOff: sub.landingsOff,
        autoRenew: sub.auto_renew,
        card: sub.card_last4 ? { brand: sub.card_brand, last4: sub.card_last4 } : null,
        retries: sub.retries,
      },
      appointments: business.appointments,
      staff: business.staff,
      leaning: leaning[0] || null, // a store of theirs that would start paying the whole price if this one takes an agenda plan
      plans,
      // This store's price: the plan's for the owner's first store, the "tienda extra" one for the others.
      extraStore: firstAgenda !== orgId
        ? { firstStoreName: ((await rawDb().from('organizations').select('name').eq('id', firstAgenda).maybeSingle()).data?.name as string) || 'tu primera tienda' }
        : null,
      prices: plans.map((p) => ({ id: p.id, extra: extra(p.kind), monthly: extra(p.kind) ? p.extraStorePrice : p.price, aiReplies: extra(p.kind) ? extraStoreAi(p) : p.aiReplies })),
      prepay: PREPAY,
      aiPack: AI_PACK,
      ai: { credits, left: allowance.left, saver: { used: allowance.saverUsed, left: allowance.saverLeft } },
      usage: use,
      payments: payments || [],
      wompi: { configured: wompiConfigured(), publicKey: pub || null, sandbox: !pub.startsWith('pub_prod_'), apiUrl: (process.env.WOMPI_API_URL || '').trim() || null },
    });
  } catch (e) {
    return failFrom(e);
  }
}
