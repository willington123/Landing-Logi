// Published landings as visitors open them, and their visit counters.
import { revalidateTag, unstable_cache } from 'next/cache';
import { db } from '@/lib/server/db';
import { rawDb } from '@/lib/server/supabase';
import { access } from '@/lib/server/billing';
import type { LandingPageConfig } from '@/lib/types';
import type { VslStats } from '@/lib/vsl';

// ---------- the page, kept ready ----------

const tag = (slugOrId: string) => `landing:${slugOrId.toLowerCase()}`;
class Missing extends Error {}

// Kept in Vercel's shared cache until the landing is saved or deleted (or a minute, just in case), so a campaign with
// many visits doesn't read the whole landing from the database each time. Orders always read the database (prices).
export async function cachedPublicLanding(slugOrId: string): Promise<{ landing: LandingPageConfig; orgId: string } | null> {
  if (!/^[a-z0-9-]{1,120}$/i.test(slugOrId)) return null; // only slug-like values reach the filter
  const read = unstable_cache(
    async () => {
      const { data, error } = await rawDb().from('landings').select('data, org_id').or(`slug.eq.${slugOrId},id.eq.${slugOrId}`).eq('published', true).limit(1).maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) throw new Missing('missing'); // errors aren't kept: a landing published now opens right away
      return { landing: data.data as LandingPageConfig, orgId: data.org_id as string };
    },
    ['public-landing', slugOrId],
    { tags: [tag(slugOrId)], revalidate: 60 },
  );
  const found = await read().catch((e) => {
    if (e instanceof Missing) return null;
    throw e;
  });
  // A store whose plan ended more than a few days ago stops selling.
  if (!found) return null;
  const a = await access(found.orgId);
  return a.landingsOff || a.noSales ? null : found;
}

export function forgetLanding(...keys: (string | undefined)[]) {
  for (const k of keys) {
    if (!k) continue;
    try {
      revalidateTag(tag(k));
    } catch (e) {
      console.error('Landing en caché:', e); // it expires by itself in a minute
    }
  }
}

// ---------- visits ----------
// Row "visits:<landing>" of settings: { rev, views, vsl } with the totals. They used to live inside the landing, where
// two visits at once lost one and a visit could undo a change being saved. The first count starts from the old number.

const ROW = 'visits:';
type Visits = { rev: number; views: number; vsl: VslStats };
type Field = 'visit' | keyof VslStats;

export function withVisits(l: LandingPageConfig, v?: Visits): LandingPageConfig {
  if (!v) return l;
  const top = (k: keyof VslStats) => Math.max(l.vslStats?.[k] || 0, v.vsl?.[k] || 0);
  return { ...l, viewsCount: Math.max(l.viewsCount || 0, v.views || 0), vslStats: { views: top('views'), shown: top('shown'), clicks: top('clicks') } };
}

// Totals of every landing of the current store.
export async function landingVisits(): Promise<Record<string, Visits>> {
  const { data, error } = await (await db()).from('settings').select('id, data').like('id', `${ROW}%`);
  if (error) throw new Error(error.message);
  return Object.fromEntries((data || []).map((r: any) => [String(r.id).slice(ROW.length), r.data as Visits]));
}
export async function forgetVisits(landingId: string) {
  await (await db()).from('settings').delete().eq('id', ROW + landingId);
}

type Batch = { add: Partial<Record<Field, number>>; done: Promise<void> };
const batches = new Map<string, Batch>(); // waiting to be written
const writing = new Map<string, Promise<void>>();

// Visits that arrive while another one is being saved are added together and saved in one go.
export async function countVisit(slugOrId: string, field: Field): Promise<void> {
  const found = await cachedPublicLanding(slugOrId);
  if (!found || (field !== 'visit' && !found.landing.vsl?.enabled)) return;
  const key = `${found.orgId}|${found.landing.id}`;
  let b = batches.get(key);
  if (!b) {
    const add: Batch['add'] = {};
    const before = writing.get(key) || Promise.resolve();
    const done = before
      .catch(() => {})
      .then(() => {
        batches.delete(key); // from here on, new visits go in the next one
        return save(found.orgId, found.landing.id, add);
      })
      .finally(() => writing.get(key) === done && writing.delete(key));
    writing.set(key, done);
    b = { add, done };
    batches.set(key, b);
  }
  b.add[field] = (b.add[field] || 0) + 1;
  return b.done;
}

async function save(org: string, landingId: string, add: Batch['add']) {
  const id = ROW + landingId;
  const rows = () => rawDb().from('settings');
  for (let i = 0; i < 12; i++) {
    const { data: row, error } = await rows().select('data').eq('org_id', org).eq('id', id).maybeSingle();
    if (error) throw new Error(error.message);
    let cur = row?.data as Visits | undefined;
    if (!cur) {
      const { data: l } = await rawDb().from('landings').select('views:data->viewsCount, vsl:data->vslStats').eq('org_id', org).eq('id', landingId).maybeSingle();
      if (!l) return;
      cur = { rev: 0, views: Number((l as any).views) || 0, vsl: ((l as any).vsl as VslStats) || {} };
    }
    const plus = (k: keyof VslStats) => (cur!.vsl?.[k] || 0) + (add[k] || 0);
    const next: Visits = { rev: cur.rev + 1, views: cur.views + (add.visit || 0), vsl: { views: plus('views'), shown: plus('shown'), clicks: plus('clicks') } };
    // Only if nobody else counted meanwhile (another server); otherwise read again.
    const saved = row
      ? await rows().update({ data: next }).eq('org_id', org).eq('id', id).eq('data->>rev', String(cur.rev)).select('id')
      : await rows().upsert({ org_id: org, id, data: next }, { onConflict: 'org_id,id', ignoreDuplicates: true }).select('id');
    if (saved.error) throw new Error(saved.error.message);
    if (saved.data?.length) return;
    await new Promise((r) => setTimeout(r, 20 + Math.random() * 60 * (i + 1)));
  }
  throw new Error('No se pudo contar la visita.');
}
