// Files customers send (photos, voice notes, stickers, documents), kept by Konnexa: WhatsApp only promises them for
// 7 days. Only for stores with an API key that may read files, in a private bucket: they open with a signed link that
// expires, never with a public one. The message says where its file is in payload.save.
import { currentOrgId } from '@/lib/server/tenant';
import { rawDb } from '@/lib/server/supabase';
import { db } from '@/lib/server/db';
import { eachUntil } from '@/lib/server/parallel';
import { mediaFromPayload } from '@/lib/server/wa-store';
import { fetchMedia } from '@/lib/server/whatsapp';

const BUCKET = 'chat-files';
const MAX_BYTES = 50 * 1024 * 1024;
export const KEEP_MONTHS = 12;
export const LINK_SECONDS = 3600;
const DAY = 86400_000;

type Save = { path: string; mime: string } | { tries: number; next?: string; lost?: string };
export const savedFile = (payload: any): { path: string; mime: string } | null => (typeof payload?.save?.path === 'string' ? payload.save : null);

const bucket = () => rawDb().storage.from(BUCKET);

async function upload(path: string, data: Buffer, mime: string) {
  const put = () => bucket().upload(path, data, { contentType: mime, upsert: true });
  let { error } = await put();
  if (error && /bucket/i.test(error.message)) {
    // The first file of all: the space is made then (private).
    const made = await rawDb().storage.createBucket(BUCKET, { public: false });
    if (made.error && !/exist/i.test(made.error.message)) throw new Error(made.error.message);
    ({ error } = await put());
  }
  if (error) throw new Error(error.message);
}

interface Row {
  id: string;
  created_at: string;
  payload: any;
}
// The payload is read again right before: the voice note's text may have been added meanwhile.
async function note(id: string, save: Save) {
  const d = await db();
  const { data } = await d.from('wa_messages').select('payload').eq('id', id).maybeSingle();
  if (!data) return;
  const { error } = await d.from('wa_messages').update({ payload: { ...((data.payload as object) || {}), save } }).eq('id', id);
  if (error) throw new Error(error.message);
}

export class FileError extends Error {
  constructor(message: string, readonly final = false) {
    super(message);
  }
}

// Brings one file from WhatsApp and keeps it.
export async function keepFile(m: Row): Promise<{ path: string; mime: string }> {
  const have = savedFile(m.payload);
  if (have) return have;
  const media = mediaFromPayload(m.payload);
  if (!media?.id) throw new FileError('El mensaje no tiene archivo.', true);
  const r = await fetchMedia(media.id);
  if (!r.ok) throw new FileError(r.error);
  const big = () => new FileError('El archivo pesa más de 50 MB.', true);
  if (Number(r.res.headers.get('content-length') || 0) > MAX_BYTES) {
    await r.res.body?.cancel().catch(() => {});
    throw big();
  }
  const data = Buffer.from(await r.res.arrayBuffer());
  if (data.length > MAX_BYTES) throw big();
  const mime = r.mime.split(';')[0].trim() || 'application/octet-stream';
  const save = { path: `${await currentOrgId()}/${m.created_at.slice(0, 7)}/${m.id}`, mime };
  await upload(save.path, data, mime);
  await note(m.id, save);
  return save;
}

export async function signedLink(path: string): Promise<{ url: string; until: string } | null> {
  const until = new Date(Date.now() + LINK_SECONDS * 1000).toISOString();
  const { data, error } = await bucket().createSignedUrl(path, LINK_SECONDS);
  if (error && !/not.?found/i.test(error.message)) throw new Error(error.message);
  return data?.signedUrl ? { url: data.signedUrl, until } : null;
}

export async function readFile(path: string): Promise<Blob | null> {
  const { data } = await bucket().download(path);
  return data || null;
}

// ---------- every 5 minutes ----------

const TRIES = 6; // after 1, 2, 4, 8 and 16 hours
const BATCH = 60;
// The last 30 days, oldest first (they're the ones about to be lost): the new files and, the first time, what is left.
export async function saveChatFiles(deadline: number): Promise<{ saved: number; failed: number }> {
  const out = { saved: 0, failed: 0 };
  const { apiKeys } = await import('@/lib/server/chat-api');
  if (!(await apiKeys()).some((k) => k.files)) return out;
  const d = await db();
  while (Date.now() < deadline) {
    const { data, error } = await d
      .from('wa_messages')
      .select('id, created_at, payload')
      .eq('direction', 'in')
      .in('type', ['image', 'audio', 'video', 'document', 'sticker'])
      .gte('created_at', new Date(Date.now() - 30 * DAY).toISOString())
      .or(`payload->save.is.null,payload->save->>next.lt."${new Date().toISOString()}"`)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .limit(BATCH);
    if (error) throw new Error(error.message);
    const rows = (data || []) as Row[];
    await eachUntil(rows, 4, deadline, async (m) => {
      try {
        await keepFile(m);
        out.saved++;
      } catch (e: any) {
        out.failed++;
        const tries = (Number(m.payload?.save?.tries) || 0) + 1;
        const lost = (e instanceof FileError && e.final) || tries >= TRIES;
        const why = String(e?.message || e).slice(0, 150);
        await note(m.id, lost ? { tries, lost: why } : { tries, next: new Date(Date.now() + 2 ** (tries - 1) * 3600_000).toISOString() }).catch((x) => console.error('Archivos de los chats', x));
      }
    });
    if (rows.length < BATCH) break;
  }
  return out;
}

// Once a day: the months past KEEP_MONTHS.
export async function dropOldFiles(now = new Date()) {
  const org = await currentOrgId();
  const limit = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - KEEP_MONTHS, 1)).toISOString().slice(0, 7);
  const { data: months } = await bucket().list(org, { limit: 1000 });
  for (const m of months || []) {
    if (!/^\d{4}-\d{2}$/.test(m.name) || m.name >= limit) continue;
    for (let i = 0; i < 100; i++) {
      const { data: files } = await bucket().list(`${org}/${m.name}`, { limit: 1000 });
      if (!files?.length) break;
      const { error } = await bucket().remove(files.map((f) => `${org}/${m.name}/${f.name}`));
      if (error) throw new Error(error.message);
    }
  }
}
