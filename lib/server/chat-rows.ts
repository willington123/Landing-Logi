// What Konnexa remembers about each chat (tags, notes, who handles it, the assistant's state…): one row of "settings"
// per chat and kind, "chat-<kind>:<chat id>" → { v, rev, at }. It used to be one list per store with every chat inside:
// two changes at the same moment read the same list, and the second one to save erased the first. With its own row,
// changes to different chats never touch each other, and two to the same chat take turns (changeSetting).
import { allRows, changeSetting, db, settingRow, settingRows } from '@/lib/server/db';

// kind → the old list. It is moved to rows the first time it's found (a copy stays in "<list>_old").
const OLD = {
  tags: 'wa_conv_tags',
  notes: 'wa_notes',
  agent: 'wa_conv_assign',
  bot: 'wa_bot_state',
  done: 'wa_conv_done',
  auto: 'wa_auto_log',
  ad: 'wa_conv_ads',
  followup: 'wa_followups',
  social: 'social_chats',
  here: null, // who has the chat open: never had anything worth keeping
} as const;
export type ChatKind = keyof typeof OLD;

interface Row<T> {
  v: T | null; // null = erased
  rev?: number;
  at: string; // last change
}
const prefix = (kind: ChatKind) => `chat-${kind}:`;
const slices = <T>(list: T[], n: number) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

// ---------- the old lists ----------

const checked = new Map<string, number>(); // store|kind → when this server last saw there was no old list
const moving = new Map<string, Promise<void>>();
const CHECK_MS = 5 * 60_000;

async function ready(kind: ChatKind): Promise<void> {
  const old = OLD[kind];
  if (!old) return;
  const { orgId } = await db();
  const key = `${orgId}|${kind}`;
  if (Date.now() - (checked.get(key) || 0) < CHECK_MS) return;
  const busy = moving.get(key);
  if (busy) return busy;
  const work = (async () => {
    const list = await settingRow<Record<string, unknown>>(old);
    if (list) await move(kind, old, list);
    checked.set(key, Date.now());
  })().finally(() => moving.delete(key));
  moving.set(key, work);
  return work;
}

async function move(kind: ChatKind, old: string, list: Record<string, unknown>) {
  const d = await db();
  const at = new Date().toISOString();
  const add = async (rows: { id: string; data: unknown }[]) => {
    const { error } = await d.from('settings').upsert(rows, { onConflict: 'org_id,id', ignoreDuplicates: true });
    if (error) throw new Error(error.message);
  };
  await add([{ id: `${old}_old`, data: list }]);
  // A chat that already has its row keeps it: that one is newer.
  const rows = Object.entries(list)
    .filter(([id, v]) => id && v != null)
    .map(([id, v]) => ({ id: prefix(kind) + id, data: { v, rev: 1, at } }));
  for (const part of slices(rows, 500)) await add(part);
  const { error } = await d.from('settings').delete().eq('id', old);
  if (error) throw new Error(error.message);
}

// ---------- read ----------

export async function oneChat<T>(kind: ChatKind, id: string): Promise<T | null> {
  await ready(kind);
  return (await settingRow<Row<T>>(prefix(kind) + id))?.v ?? null;
}

// Only these chats: what a screen shows.
export async function theseChats<T>(kind: ChatKind, ids: string[]): Promise<Record<string, T>> {
  const list = Array.from(new Set(ids.filter(Boolean)));
  if (!list.length) return {};
  await ready(kind);
  const rows = await settingRows<Row<T>>(list.map((id) => prefix(kind) + id));
  const out: Record<string, T> = {};
  list.forEach((id, i) => {
    const v = rows[i]?.v;
    if (v != null) out[id] = v;
  });
  return out;
}

// Every chat that has it, or the ones the filter keeps (columns: data->v…). A big store has tens of thousands.
export async function findChats<T>(kind: ChatKind, filter: (q: any) => any = (q) => q): Promise<Record<string, T>> {
  await ready(kind);
  const d = await db();
  const rows = await allRows<{ id: string; v: T }>((a, b) =>
    filter(d.from('settings').select('id, v:data->v').like('id', `${prefix(kind)}%`).not('data->>v', 'is', null)).order('id').range(a, b),
  );
  return Object.fromEntries(rows.map((r) => [r.id.slice(prefix(kind).length), r.v]));
}

// ---------- change ----------

// fn gets what the chat has now and returns what it must have: null erases it, undefined leaves it as it is.
// It may run more than once (someone else changed the chat meanwhile), so it must only calculate.
export async function changeChat<T>(kind: ChatKind, id: string, fn: (cur: T | null) => T | null | undefined): Promise<T | null> {
  await ready(kind);
  const row = await changeSetting<Row<T>>(prefix(kind) + id, (cur) => {
    const v = fn(cur?.v ?? null);
    if (v === undefined || (v === null && !cur)) return undefined;
    return { v, at: new Date().toISOString() };
  });
  return row?.v ?? null;
}

// Rows of a kind nobody changed since then.
export async function dropOldChats(kind: ChatKind, before: Date) {
  await (await db()).from('settings').delete().like('id', `${prefix(kind)}%`).lt('data->>at', before.toISOString());
}
