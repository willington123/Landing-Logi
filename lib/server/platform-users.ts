// Every person with an account, their stores and when they last opened the panel. Only for the platform admin.
import { rawDb } from '@/lib/server/supabase';
import { allRows } from '@/lib/server/db';
import { computeSub, getPlans, type SubRow } from '@/lib/server/billing';
import type { PlatformUser } from '@/lib/platform-users';

const SEEN = 'seen:'; // platform_settings: "seen:<user>" → { at }
export const NO_MAIL = 'nomail:'; // platform_settings: "nomail:<user>" → { at }

// Called when the panel opens. At most one write per person every 30 minutes (per server instance).
const noted = new Map<string, number>();
export async function noteSeen(uid: string) {
  if (Date.now() - (noted.get(uid) || 0) < 30 * 60000) return;
  if (noted.size > 5000) noted.clear();
  noted.set(uid, Date.now());
  const { error } = await rawDb().from('platform_settings').upsert({ id: SEEN + uid, data: { at: new Date().toISOString() } });
  if (error) noted.delete(uid);
}

const settingsRows = (prefix: string) =>
  allRows<{ id: string; data: { at?: string } }>((a, b) => rawDb().from('platform_settings').select('id, data').like('id', `${prefix}%`).order('id', { ascending: true }).range(a, b));

export async function listPlatformUsers(): Promise<PlatformUser[]> {
  const [users, members, orgs, subs, seen, noMail, plans] = await Promise.all([
    allRows<any>((a, b) => rawDb().from('app_users').select('id, email, name, created_at').order('created_at', { ascending: false }).order('id', { ascending: true }).range(a, b)),
    allRows<any>((a, b) => rawDb().from('memberships').select('org_id, user_id, role').order('user_id', { ascending: true }).order('org_id', { ascending: true }).range(a, b)),
    allRows<any>((a, b) => rawDb().from('organizations').select('id, name').order('id', { ascending: true }).range(a, b)),
    allRows<SubRow>((a, b) => rawDb().from('subscriptions').select('*').order('org_id', { ascending: true }).range(a, b)),
    settingsRows(SEEN),
    settingsRows(NO_MAIL),
    getPlans(),
  ]);
  const orgName = new Map(orgs.map((o) => [o.id, o.name as string]));
  const status = new Map(subs.map((s) => [s.org_id, computeSub(s, plans.find((p) => p.id === s.plan) || plans[0]).effective]));
  const seenAt = new Map(seen.map((r) => [r.id.slice(SEEN.length), r.data?.at || null]));
  const off = new Set(noMail.map((r) => r.id.slice(NO_MAIL.length)));
  const stores = new Map<string, PlatformUser['stores']>();
  for (const m of members) {
    const list = stores.get(m.user_id) || [];
    list.push({ id: m.org_id, name: orgName.get(m.org_id) || 'Tienda', role: m.role, status: status.get(m.org_id) || null });
    stores.set(m.user_id, list);
  }
  return users.map((u) => ({
    id: u.id,
    email: u.email,
    name: u.name,
    createdAt: u.created_at,
    lastSeen: seenAt.get(u.id) || null,
    noMail: off.has(u.id),
    stores: stores.get(u.id) || [],
  }));
}
