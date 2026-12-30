// Server-only storage for CRM quick replies and tags (Supabase "settings" table, no extra migration).
import { changeSetting, db, settingRow as readSetting } from '@/lib/server/db';
import { changeChat, findChats, oneChat, theseChats } from '@/lib/server/chat-rows';
import { rawDb } from '@/lib/server/supabase';
import type { AdRef } from '@/lib/ads';
import { DEFAULT_AUTO, DEFAULT_QUICK_REPLIES, DEFAULT_TAGS, cleanRouting, findTag, type Agent, type AutoSettings, type CrmTag, type QuickReply, type RoutingSettings } from '@/lib/crm';
import { currentRole, sessionUserId } from '@/lib/server/tenant';


async function writeSetting(id: string, data: unknown) {
  const { error } = await (await db()).from('settings').upsert({ id, data });
  if (error) throw new Error(error.message);
}

// ---------- quick replies ----------

export async function getQuickReplies(): Promise<QuickReply[]> {
  const d = await readSetting<{ items?: QuickReply[] }>('wa_quick_replies');
  return Array.isArray(d?.items) ? d!.items : DEFAULT_QUICK_REPLIES;
}

export async function saveQuickReplies(items: QuickReply[]) {
  await writeSetting('wa_quick_replies', { items });
}

// ---------- tags ----------

interface TagList {
  items?: CrmTag[];
  made?: string[]; // tags Konnexa created by itself: if the store deletes one, it isn't created again
}

export async function getTags(): Promise<CrmTag[]> {
  const d = await readSetting<{ items?: CrmTag[] }>('wa_tags');
  return Array.isArray(d?.items) ? d!.items : DEFAULT_TAGS;
}

export async function saveTags(items: CrmTag[]) {
  await changeSetting<TagList>('wa_tags', (cur) => ({ ...cur, items }));
}

// Tags of these chats: { "<phone>": ["tagId", …] }.
export const getConversationTags = (ids: string[]) => theseChats<string[]>('tags', ids);
export const tagsOfChat = async (id: string) => (await oneChat<string[]>('tags', id)) || [];
// Every chat with tags (big stores have many: only for lists of customers).
export const allConversationTags = () => findChats<string[]>('tags');

export async function setConversationTags(conversationId: string, tagIds: string[]): Promise<string[]> {
  const valid = new Set((await getTags()).map((t) => t.id));
  const clean = Array.from(new Set(tagIds.filter((id) => valid.has(id))));
  await changeChat<string[]>('tags', conversationId, () => (clean.length ? clean : null));
  return clean;
}

// Adds tags to chats, on top of the ones they have. Returns the chats that changed.
export async function addConversationTags(changes: Record<string, string[]>): Promise<string[]> {
  const valid = new Set((await getTags()).map((t) => t.id));
  const changed = new Set<string>();
  await Promise.all(
    Object.entries(changes).map(([id, add]) =>
      changeChat<string[]>('tags', id, (cur) => {
        const next = Array.from(new Set([...(cur || []), ...add.filter((t) => valid.has(t))]));
        if (next.length <= (cur || []).length) return void changed.delete(id);
        changed.add(id);
        return next;
      }),
    ),
  );
  return Array.from(changed);
}

// ---------- internal notes (only the team sees them) ----------

export interface CrmNote {
  id: string;
  text: string;
  at: string;
}

export const getNotes = async (conversationId: string) => (await oneChat<CrmNote[]>('notes', conversationId)) || [];

export async function addNote(conversationId: string, text: string): Promise<CrmNote[]> {
  const note: CrmNote = { id: `n-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, text, at: new Date().toISOString() };
  return (await changeChat<CrmNote[]>('notes', conversationId, (cur) => [note, ...(cur || [])].slice(0, 100))) || [];
}

export async function deleteNote(conversationId: string, noteId: string): Promise<CrmNote[]> {
  return (
    (await changeChat<CrmNote[]>('notes', conversationId, (cur) => {
      const left = (cur || []).filter((n) => n.id !== noteId);
      return left.length ? left : null;
    })) || []
  );
}

// ---------- team: people who handle chats ----------


export async function getAgents(): Promise<Agent[]> {
  const d = await readSetting<{ items?: Agent[] }>('wa_agents');
  return Array.isArray(d?.items) ? d!.items : [];
}

export async function saveAgents(items: Agent[]) {
  await writeSetting('wa_agents', { items });
}

// Who handles these chats: { "<phone>": "<agentId>" }.
export const getAssignments = (ids: string[]) => theseChats<string>('agent', ids);
export const agentOfChat = (id: string) => oneChat<string>('agent', id);

// The chats given to someone, newest first (a person's list; the older ones appear when the customer writes).
export async function latestChatsOf(agentId: string, limit = 400): Promise<string[]> {
  await agentOfChat('-'); // moves the old list to rows, if it's still there
  const { data, error } = await (await db()).from('settings').select('id').like('id', 'chat-agent:%').eq('data->>v', agentId).order('data->>at', { ascending: false }).limit(limit);
  if (error) throw new Error(error.message);
  return (data || []).map((r: any) => String(r.id).slice('chat-agent:'.length));
}

export async function setAssignment(conversationId: string, agentId: string | null): Promise<string | null> {
  const valid = agentId && (await getAgents()).some((a) => a.id === agentId) ? agentId : null;
  await changeChat<string>('agent', conversationId, () => valid);
  return valid;
}

// ---------- team: who is signed in, what they can see, automatic assignment ----------

export class ChatForbidden extends Error {
  status = 403;
}

// The team person linked to the account that's signed in (null if not linked).
export async function myAgent(agents?: Agent[]): Promise<Agent | null> {
  const uid = sessionUserId();
  if (!uid) return null;
  return (agents || (await getAgents())).find((a) => a.userId === uid) || null;
}

// Members marked "solo sus chats" see only the chats assigned to them. Owners and admins see everything.
export async function chatScope(): Promise<{ restricted: boolean; agentId: string | null }> {
  const agents = await getAgents();
  const me = await myAgent(agents);
  if (!me?.onlyAssigned) return { restricted: false, agentId: me?.id || null };
  const role = await currentRole();
  return { restricted: role === 'member', agentId: me.id };
}

export async function assertCanSeeChat(conversationId: string) {
  const scope = await chatScope();
  if (!scope.restricted) return;
  if ((await agentOfChat(conversationId)) !== scope.agentId) throw new ChatForbidden('Este chat está asignado a otra persona del equipo.');
}

export async function getRouting(): Promise<RoutingSettings & { last?: string }> {
  const r = await readSetting<RoutingSettings & { last?: string }>('wa_routing');
  return { ...cleanRouting(r), last: r?.last };
}
export async function saveRouting(r: RoutingSettings) {
  const cur = await getRouting();
  await writeSetting('wa_routing', { ...cleanRouting(r), last: cur.last });
}

// Gives an unassigned chat to the next available person, in turns. Returns who got it (or null).
export async function autoAssign(conversationId: string, moment: 'new' | 'handoff'): Promise<Agent | null> {
  const routing = await getRouting();
  if (!routing.enabled) return null;
  if (routing.when === 'handoff' && moment !== 'handoff') return null;
  if (await agentOfChat(conversationId)) return null;
  const pool = (await getAgents()).filter((a) => a.available !== false);
  if (!pool.length) return null;
  // The turn has its own row: two chats arriving together go to two people, and the store's choices aren't rewritten.
  const after = (last?: string) => pool[(pool.findIndex((a) => a.id === last) + 1) % pool.length];
  const turn = await changeSetting<{ last?: string }>('wa_turn', (cur) => ({ last: after(cur?.last || routing.last).id }));
  const next = pool.find((a) => a.id === turn?.last) || pool[0];
  const got = await changeChat<string>('agent', conversationId, (cur) => (cur ? undefined : next.id));
  return got === next.id ? next : null; // someone else was given the chat meanwhile
}

// Each person says if they're taking chats now.
export async function setMyAvailability(available: boolean): Promise<Agent | null> {
  const agents = await getAgents();
  const me = await myAgent(agents);
  if (!me) return null;
  const next = agents.map((a) => (a.id === me.id ? { ...a, available } : a));
  await saveAgents(next);
  return { ...me, available };
}

// ---------- who has a chat open (so two people don't answer at once) ----------

export interface Presence {
  uid: string;
  name: string;
  typing: boolean;
  at: string;
}
const PRESENCE_MS = 30_000;

const REFRESH_MS = 15_000; // the open chat asks every 10 s: written every other time, unless they start or stop writing
type Watcher = { name: string; typing: boolean };
const others = (list: Presence[] | undefined, uid: string | null): Watcher[] =>
  (list || []).filter((x) => x.uid !== uid && Date.now() - new Date(x.at).getTime() < PRESENCE_MS).map((x) => ({ name: x.name, typing: x.typing }));

// Notes that the person has the chat open and returns who else does. Nothing is written until "allowed" resolves.
export async function touchPresence(conversationId: string, typing: boolean, name: () => Promise<string>, allowed?: Promise<unknown>): Promise<Watcher[]> {
  const uid = sessionUserId();
  const cur = (await oneChat<Presence[]>('here', conversationId)) || [];
  await allowed;
  const mine = cur.find((x) => x.uid === uid);
  if (!uid || (mine && mine.typing === typing && Date.now() - new Date(mine.at).getTime() < REFRESH_MS)) return others(cur, uid);
  const label = (await name()).slice(0, 60);
  const now = Date.now();
  const me: Presence = { uid, name: label, typing, at: new Date(now).toISOString() };
  const list = await changeChat<Presence[]>('here', conversationId, (was) => [...(was || []).filter((x) => x.uid !== uid && now - new Date(x.at).getTime() < PRESENCE_MS), me]);
  return others(list || [], uid);
}

// Other people on this chat in the last 30 seconds.
export async function othersOnChat(conversationId: string): Promise<Watcher[]> {
  return others((await oneChat<Presence[]>('here', conversationId)) || [], sessionUserId());
}

// ---------- who on the team has the panel open (for Oficina) ----------
// The menu asks for unread messages every 20 s; that request notes the person as seen (at most once a minute per server).

const seenWrites = new Map<string, number>();
export async function noteSeen() {
  const uid = sessionUserId();
  if (!uid) return;
  const d = await db();
  const key = `${d.orgId}|${uid}`;
  if (Date.now() - (seenWrites.get(key) || 0) < 60_000) return;
  seenWrites.set(key, Date.now());
  await writeSetting(`seen:${uid}`, { at: new Date().toISOString() });
}
export async function getSeen(): Promise<Record<string, string>> {
  const { data } = await (await db()).from('settings').select('id, at:data->>at').like('id', 'seen:%').limit(1000);
  return Object.fromEntries((data || []).map((r: any) => [String(r.id).slice(5), String(r.at || '')]));
}
export const getPresence = () => findChats<Presence[]>('here', (q) => q.gte('data->>at', new Date(Date.now() - PRESENCE_MS).toISOString()));

// ---------- chats that need no reply ----------
// "No necesita respuesta": the person marks the customer's last message as handled. Kept per chat with the time;
// a newer customer message makes the chat wait again.

export const getDoneChats = (ids: string[]) => theseChats<string>('done', ids);
export async function markChatDone(conversationId: string, done: boolean): Promise<string | null> {
  const at = done ? new Date().toISOString() : null;
  await changeChat<string>('done', conversationId, () => at);
  return at;
}

// ---------- automatic replies ----------

export async function getAutoSettings(): Promise<AutoSettings> {
  const d = await readSetting<AutoSettings>('wa_auto');
  if (!d) return DEFAULT_AUTO;
  return { ...DEFAULT_AUTO, ...d, away: { ...DEFAULT_AUTO.away, ...(d.away || {}) }, rules: Array.isArray(d.rules) ? d.rules : [] };
}

export async function saveAutoSettings(s: AutoSettings) {
  await writeSetting('wa_auto', s);
}

// When each automatic reply last went to each customer, so they aren't repeated: { key: iso } per chat.
const WEEK = 7 * 24 * 3600 * 1000;

export async function autoSentRecently(conversationId: string, key: string, withinMs: number): Promise<boolean> {
  const at = (await oneChat<Record<string, string>>('auto', conversationId))?.[key];
  return Boolean(at && Date.now() - new Date(at).getTime() < withinMs);
}

export async function noteAutoSent(conversationId: string, keys: string[]) {
  const now = Date.now();
  const at = new Date(now).toISOString();
  // Entries older than a week no longer matter.
  await changeChat<Record<string, string>>('auto', conversationId, (cur) => ({
    ...Object.fromEntries(Object.entries(cur || {}).filter(([, t]) => now - new Date(t).getTime() <= WEEK)),
    ...Object.fromEntries(keys.map((k) => [k, at])),
  }));
}

// ---------- ad each chat came from (click-to-WhatsApp ads) ----------

export const getConversationAds = (ids: string[]) => theseChats<AdRef>('ad', ids);
export const adOfChat = (id: string) => oneChat<AdRef>('ad', id);
// Chats that ads brought between two moments (for the ads report).
export const adChatsBetween = (from: string, to: string) => findChats<AdRef>('ad', (q) => q.gte('data->v->>at', from).lte('data->v->>at', to));

// Last ad wins (the one that brought the customer back).
export async function setConversationAd(conversationId: string, ad: AdRef) {
  await changeChat<AdRef>('ad', conversationId, () => ad);
}

// ---------- chats that came from TikTok ----------
// TikTok's messaging ads don't tell WhatsApp where the chat came from (Meta ads do). The store sets the ad's
// greeting to mention TikTok ("Hola, lo vi en TikTok…"), and that chat gets the "TikTok" tag.
export const TIKTOK_TAG: CrmTag = { id: 'tiktok', name: 'TikTok', color: 'slate' };
export const mentionsTiktok = (text?: string | null) => /tik\s*-?\s*tok/i.test(text || '');

async function tiktokTag(): Promise<CrmTag> {
  const tags = await getTags();
  const found = findTag(tags, TIKTOK_TAG.id, ['tiktok', 'tik tok']);
  if (found) return found;
  await saveTags([...tags, TIKTOK_TAG]);
  return TIKTOK_TAG;
}

export async function markTiktokChat(conversationId: string) {
  const tag = await tiktokTag();
  await addConversationTags({ [conversationId]: [tag.id] });
}

export async function isTiktokChat(conversationId: string): Promise<boolean> {
  const tag = findTag(await getTags(), TIKTOK_TAG.id, ['tiktok', 'tik tok']);
  return Boolean(tag && (await tagsOfChat(conversationId)).includes(tag.id));
}

// ---------- chats where the customer changed the order ----------
const DATA_CHANGE_TAG: CrmTag = { id: 'cambio-datos', name: 'Cambio de datos', color: 'violet' };
const dataChangeTag = (tags: CrmTag[]) => findTag(tags, DATA_CHANGE_TAG.id, ['Cambio de datos', 'Cambio de pedido', 'Cambio de datos del pedido']);

// "Cambio de datos" on the chat (created the first time): address, name, quantity…, done or asked for.
export async function tagDataChange(conversationId: string) {
  let tag = dataChangeTag(await getTags());
  if (!tag) {
    const saved = await changeSetting<TagList>('wa_tags', (cur) => {
      const items = Array.isArray(cur?.items) ? cur!.items! : DEFAULT_TAGS;
      if (dataChangeTag(items) || cur?.made?.includes(DATA_CHANGE_TAG.id) || items.length >= 30) return undefined;
      return { ...cur, items: [...items, DATA_CHANGE_TAG], made: [...(cur?.made || []), DATA_CHANGE_TAG.id] };
    });
    tag = dataChangeTag(saved?.items || []);
  }
  if (tag) await addConversationTags({ [conversationId]: [tag.id] });
}

// ---------- team members as advisors ----------
// Someone who joins the store shows up in Mensajes → Equipo already linked to their account, so "Míos",
// automatic assignment and their notices work from day one. Works for any store (not only the current one).
const AGENT_COLORS: Agent['color'][] = ['blue', 'green', 'violet', 'amber', 'pink', 'sky', 'red', 'slate'];

async function agentsOf(orgId: string): Promise<Agent[]> {
  const { data } = await rawDb().from('settings').select('data').eq('org_id', orgId).eq('id', 'wa_agents').maybeSingle();
  const items = (data?.data as { items?: Agent[] } | null)?.items;
  return Array.isArray(items) ? items : [];
}
async function writeAgentsOf(orgId: string, items: Agent[]) {
  const { error } = await rawDb().from('settings').upsert({ org_id: orgId, id: 'wa_agents', data: { items } });
  if (error) throw new Error(error.message);
}

// Each person is added only once: if the store deletes their advisor on purpose, it doesn't come back.
async function autoAdded(orgId: string): Promise<string[]> {
  const { data } = await rawDb().from('settings').select('data').eq('org_id', orgId).eq('id', 'wa_agents_auto').maybeSingle();
  return Array.isArray((data?.data as any)?.users) ? (data!.data as any).users : [];
}

export async function ensureAgentFor(orgId: string, user: { id: string; name?: string | null; email: string }, opts: { again?: boolean } = {}): Promise<Agent | null> {
  const items = await agentsOf(orgId);
  if (items.some((a) => a.userId === user.id)) return null;
  const done = await autoAdded(orgId);
  if (done.includes(user.id) && !opts.again) return null;
  if (items.length >= 30) return null;
  const base = (user.name || user.email.split('@')[0] || 'Asesor').trim().slice(0, 30);
  // Came back to the store: their old advisor (unlinked when they left) is theirs again.
  const prev = items.find((a) => !a.userId && a.name.toLowerCase() === base.toLowerCase());
  if (prev) {
    const back = { ...prev, userId: user.id, available: true };
    await writeAgentsOf(orgId, items.map((a) => (a.id === prev.id ? back : a)));
    return back;
  }
  let name = base;
  for (let i = 2; items.some((a) => a.name.toLowerCase() === name.toLowerCase()); i++) name = `${base.slice(0, 27)} ${i}`;
  const agent: Agent = {
    id: `${base.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'asesor'}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    color: AGENT_COLORS[items.length % AGENT_COLORS.length],
    userId: user.id,
    onlyAssigned: false,
    available: true,
  };
  await writeAgentsOf(orgId, [...items, agent]);
  await rawDb().from('settings').upsert({ org_id: orgId, id: 'wa_agents_auto', data: { users: [...done.filter((u) => u !== user.id), user.id].slice(-500) } });
  return agent;
}

// Someone left the store: their advisor stays (old chats keep the name) but is unlinked and gets no new chats.
export async function releaseAgentOf(orgId: string, userId: string) {
  const items = await agentsOf(orgId);
  if (!items.some((a) => a.userId === userId)) return;
  await writeAgentsOf(orgId, items.map((a) => (a.userId === userId ? { ...a, userId: null, available: false, onlyAssigned: false } : a)));
}
