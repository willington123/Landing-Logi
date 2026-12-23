// "Konnexa Llamadas" (android/): a small Android app that dials by itself the number sent from the computer, with the
// person's own SIM. It is linked with a one-time code and asks the server for work every few seconds.
//
// Rows of platform_settings, one writer each so nothing is lost when two requests meet:
//   callapp:<phone>   { uid, hash, name, at }     the linked phone (only the hash of its key)
//   callseen:<phone>  { at, ready }               last time it asked, and whether it can dial
//   calljob:<phone>   { id, tel, name, at, state } the last number sent: waiting → taken → dialing | failed
//   callpair:<hash>   { uid, until }              a code to link a phone, 10 minutes, once
//   callon:<user>     { until }                   the person is calling: the app asks more often
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'crypto';
import { rawDb } from '@/lib/server/supabase';

const JOB_SECONDS = 25; // a number not picked up by then is never dialed
const ALIVE_SECONDS = 75;
const table = () => rawDb().from('platform_settings');
const sha = (v: string) => createHash('sha256').update(v).digest('hex');
const PHONE_ID = /^[a-f0-9]{16}$/;

export interface CallerPhone {
  id: string;
  name: string;
  alive: boolean; // asking for work right now and allowed to dial
}
export type JobState = 'waiting' | 'taken' | 'dialing' | 'failed' | 'expired';
interface Job {
  id: string;
  tel: string;
  name: string;
  at: string;
  state: Exclude<JobState, 'expired'>;
  error?: string;
}

const check = (r: { error: { message: string } | null }) => {
  if (r.error) throw new Error(r.error.message);
};
async function rows(ids: string[]): Promise<Record<string, any>> {
  const { data, error } = await table().select('id, data').in('id', ids);
  if (error) throw new Error(error.message);
  return Object.fromEntries((data || []).map((r: any) => [r.id, r.data]));
}

// ---------- the computer's side (signed-in person) ----------

export async function newPairCode(uid: string): Promise<string> {
  await table().delete().like('id', 'callpair:%').lt('data->>until', new Date().toISOString());
  const code = String(randomInt(0, 1e8)).padStart(8, '0');
  check(await table().insert({ id: `callpair:${sha(code)}`, data: { uid, until: new Date(Date.now() + 600_000).toISOString() } }));
  return code;
}

export async function callerPhones(uid: string): Promise<CallerPhone[]> {
  const { data, error } = await table().select('id, data').like('id', 'callapp:%').eq('data->>uid', uid);
  if (error) throw new Error(error.message);
  if (!data?.length) return [];
  const seen = await rows(data.map((r: any) => r.id.replace('callapp:', 'callseen:')));
  return data
    .map((r: any) => {
      const id = r.id.slice(8);
      const s = seen[`callseen:${id}`];
      const at = s ? Date.parse(s.at) : 0;
      return { id, name: r.data.name, alive: Boolean(s?.ready) && Date.now() - at < ALIVE_SECONDS * 1000, at };
    })
    .sort((a: any, b: any) => b.at - a.at)
    .map(({ at, ...p }: any) => p as CallerPhone);
}

export async function unlinkPhone(uid: string, id: string) {
  if (!PHONE_ID.test(id)) return;
  const { data, error } = await table().delete().eq('id', `callapp:${id}`).eq('data->>uid', uid).select('id');
  if (error) throw new Error(error.message);
  if (data?.length) check(await table().delete().in('id', [`callseen:${id}`, `calljob:${id}`]));
}

// The person has Llamadas open (or just called): their app asks every 3 seconds instead of every 12.
export async function callingNow(uid: string) {
  check(await table().upsert({ id: `callon:${uid}`, data: { until: new Date(Date.now() + 5 * 60_000).toISOString() } }));
}

// Sends the number to the person's phone that is ready. Null: no app ready.
export async function sendJob(uid: string, call: { tel: string; name: string }): Promise<{ phone: string; job: string } | null> {
  const phone = (await callerPhones(uid)).find((p) => p.alive);
  if (!phone) return null;
  const job: Job = { id: randomBytes(8).toString('hex'), tel: call.tel, name: call.name, at: new Date().toISOString(), state: 'waiting' };
  check(await table().upsert({ id: `calljob:${phone.id}`, data: job }));
  await callingNow(uid);
  return { phone: phone.id, job: job.id };
}

const late = (j: Job) => Date.now() - Date.parse(j.at) > JOB_SECONDS * 1000;

export async function jobState(uid: string, phone: string, job: string): Promise<{ state: JobState; error?: string }> {
  if (!PHONE_ID.test(phone)) return { state: 'expired' };
  const r = await rows([`callapp:${phone}`, `calljob:${phone}`]);
  const j = r[`calljob:${phone}`] as Job | undefined;
  if (r[`callapp:${phone}`]?.uid !== uid || !j || j.id !== job) return { state: 'expired' };
  return j.state === 'waiting' && late(j) ? { state: 'expired' } : { state: j.state, ...(j.error ? { error: j.error } : {}) };
}

// Gives up on a number the phone hasn't picked up, so it isn't dialed later. False: the phone already has it.
export async function cancelJob(uid: string, phone: string, job: string): Promise<boolean> {
  if ((await jobState(uid, phone, job)).state !== 'waiting') return false;
  const { data, error } = await table().delete().eq('id', `calljob:${phone}`).eq('data->>id', job).eq('data->>state', 'waiting').select('id');
  if (error) throw new Error(error.message);
  return Boolean(data?.length);
}

// ---------- the app's side (its own key: "<phone>.<secret>") ----------

export async function pairPhone(code: string, name: string): Promise<{ key: string; uid: string } | null> {
  if (!/^\d{8}$/.test(code)) return null;
  const { data, error } = await table().delete().eq('id', `callpair:${sha(code)}`).select('data'); // once
  if (error) throw new Error(error.message);
  const pair = data?.[0]?.data as { uid: string; until: string } | undefined;
  if (!pair || pair.until < new Date().toISOString()) return null;
  const id = randomBytes(8).toString('hex');
  const secret = randomBytes(32).toString('hex');
  check(await table().insert({ id: `callapp:${id}`, data: { uid: pair.uid, hash: sha(secret), name: name.replace(/\s+/g, ' ').trim().slice(0, 40) || 'Android', at: new Date().toISOString() } }));
  await callingNow(pair.uid);
  return { key: `${id}.${secret}`, uid: pair.uid };
}

const split = (key: string) => {
  const [id, secret] = key.split('.');
  return PHONE_ID.test(id || '') && /^[a-f0-9]{64}$/.test(secret || '') ? { id, secret } : null;
};
const valid = (app: any, secret: string) => typeof app?.hash === 'string' && timingSafeEqual(Buffer.from(app.hash), Buffer.from(sha(secret)));

const ownerOf = new Map<string, string>(); // phone → person
// The app asks for work. Null: this phone isn't linked any more.
export async function nextJob(key: string, ready: boolean): Promise<{ call: { id: string; tel: string; name: string } | null; wait: number } | null> {
  const k = split(key);
  if (!k) return null;
  const uid = ownerOf.get(k.id); // known after the first time: then everything comes in one query
  const r = await rows([`callapp:${k.id}`, `callseen:${k.id}`, `calljob:${k.id}`, ...(uid ? [`callon:${uid}`] : [])]);
  const app = r[`callapp:${k.id}`];
  if (!valid(app, k.secret)) return null;
  const seen = r[`callseen:${k.id}`];
  if (!seen || seen.ready !== ready || Date.now() - Date.parse(seen.at) > 40_000) check(await table().upsert({ id: `callseen:${k.id}`, data: { at: new Date().toISOString(), ready } }));
  const on = (uid === app.uid ? r : await rows([`callon:${app.uid}`]))[`callon:${app.uid}`];
  if (ownerOf.size > 5000) ownerOf.clear();
  ownerOf.set(k.id, app.uid);
  const wait = on && Date.parse(on.until) > Date.now() ? 3 : 12;
  const job = r[`calljob:${k.id}`] as Job | undefined;
  if (!ready || !job || job.state !== 'waiting' || late(job)) return { call: null, wait };
  // Only one request takes it, and only if it is still the same number.
  const { data, error } = await table().update({ data: { ...job, state: 'taken' } }).eq('id', `calljob:${k.id}`).eq('data->>id', job.id).eq('data->>state', 'waiting').select('id');
  if (error) throw new Error(error.message);
  return { call: data?.length ? { id: job.id, tel: job.tel, name: job.name } : null, wait };
}

export async function reportJob(key: string, id: string, ok: boolean, why: string): Promise<boolean> {
  const k = split(key);
  if (!k) return false;
  const r = await rows([`callapp:${k.id}`, `calljob:${k.id}`]);
  if (!valid(r[`callapp:${k.id}`], k.secret)) return false;
  const job = r[`calljob:${k.id}`] as Job | undefined;
  if (job?.id === id && job.state === 'taken') check(await table().update({ data: { ...job, state: ok ? 'dialing' : 'failed', ...(ok ? {} : { error: why.slice(0, 120) }) } }).eq('id', `calljob:${k.id}`).eq('data->>id', id));
  return true;
}
