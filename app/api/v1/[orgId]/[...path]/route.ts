import { NextRequest, NextResponse } from 'next/server';
import { runWithOrg } from '@/lib/server/tenant';
import { rawDb } from '@/lib/server/supabase';
import { access } from '@/lib/server/billing';
import { publicBaseUrl } from '@/lib/server/vapi';
import { ApiInputError, callerOf, chatIdOf, fileOf, listChats, listMessagesOut, oneChatOut, type Caller } from '@/lib/server/chat-api';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// The chats of one store for another program. Read-only; the key goes in Authorization: Bearer <llave>, never in the
// address (addresses end up in logs). What it answers: INSTRUCTIONS in components/integrations/ChatApi.tsx.
//   GET /conversaciones · /conversaciones/<id> · /conversaciones/<id>/mensajes · /mensajes?desde= · /mensajes/<id>/archivo · /mensajes/<id>/enlace

const json = (body: object, status = 200, headers: Record<string, string> = {}) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
const no = (error: string, status: number, headers?: Record<string, string>) => json({ error }, status, headers);

// Per key and server instance: enough to stop a program stuck in a loop.
const PER_MINUTE = 120;
const used = new Map<string, { minute: number; n: number }>();
function tooMany(id: string): boolean {
  const minute = Math.floor(Date.now() / 60_000);
  const u = used.get(id);
  if (u?.minute === minute) return ++u.n > PER_MINUTE;
  if (used.size > 1000) used.clear();
  used.set(id, { minute, n: 1 });
  return false;
}

async function sendFile(c: Caller, id: string) {
  if (!c.key.files) return no('Esta llave no tiene permiso para descargar archivos.', 403);
  const f = await fileOf(id);
  if (!f) return no('Ese mensaje no existe o no tiene archivo.', 404);
  if (f.media.url) return NextResponse.redirect(f.media.url, { status: 302, headers: { 'Cache-Control': 'no-store' } });
  const { readFile, savedFile } = await import('@/lib/server/chat-files');
  const saved = savedFile(f.row.payload);
  const kept = saved && (await readFile(saved.path));
  if (saved && !kept) return no(GONE, 404);
  if (saved && kept) return fileAnswer(kept.stream(), saved.mime);
  const { fetchMedia } = await import('@/lib/server/whatsapp');
  const r = await fetchMedia(f.media.id);
  if (!r.ok) return no(`${GONE} ${r.error}`, 404);
  return fileAnswer(r.res.body, r.mime);
}

// A link that opens on its own, for a viewer: the store's files are public; the customers' get a signed one.
async function sendLink(c: Caller, id: string) {
  if (!c.key.files) return no('Esta llave no tiene permiso para descargar archivos.', 403);
  const f = await fileOf(id);
  if (!f) return no('Ese mensaje no existe o no tiene archivo.', 404);
  if (f.media.url) return json({ url: f.media.url, vence_en: null, formato: f.media.mime || null });
  const { FileError, keepFile, signedLink } = await import('@/lib/server/chat-files');
  try {
    const saved = await keepFile(f.row);
    const link = await signedLink(saved.path);
    return link ? json({ url: link.url, vence_en: link.until, formato: saved.mime }) : no(GONE, 404);
  } catch (e) {
    if (e instanceof FileError) return e.final ? no(e.message, 413) : no(`${GONE} ${e.message}`, 404);
    throw e;
  }
}

const GONE = 'El archivo ya no está disponible.';
function fileAnswer(body: ReadableStream | null, mime: string) {
  return new NextResponse(body, {
    headers: {
      'Content-Type': mime || 'application/octet-stream',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': 'attachment',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  });
}

export async function GET(req: NextRequest, { params }: { params: { orgId: string; path: string[] } }) {
  const org = params.orgId;
  if (!/^[\w-]{1,80}$/.test(org)) return no('Llave no válida.', 401);
  const { data } = await rawDb().from('organizations').select('id').eq('id', org).maybeSingle();
  if (!data) return no('Llave no válida.', 401);
  return runWithOrg(org, async () => {
    try {
      const given = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') || '')?.[1] || '';
      const c = await callerOf(given, `${publicBaseUrl(req.nextUrl.origin)}/api/v1/${org}`);
      if (!c) return no(given ? 'Llave no válida.' : 'Falta la llave: envía el encabezado Authorization: Bearer <llave>.', 401);
      if (tooMany(c.key.id)) return no(`Demasiadas consultas: máximo ${PER_MINUTE} por minuto.`, 429, { 'Retry-After': '60' });
      if ((await access(org)).locked) return no('El plan de la tienda está vencido.', 402);
      const q = req.nextUrl.searchParams;
      const [what, id, more, extra] = params.path;
      if (what === 'conversaciones' && !id) return json(await listChats(c, q));
      if (what === 'conversaciones' && (!more || (more === 'mensajes' && !extra))) {
        const chat = chatIdOf(c.idKey, id);
        const found = chat && (await oneChatOut(c, chat));
        if (!chat || !found) return no('Conversación no encontrada.', 404);
        return json(more ? await listMessagesOut(c, q, chat) : found);
      }
      if (what === 'mensajes' && !id) return json(await listMessagesOut(c, q));
      if (what === 'mensajes' && more === 'archivo' && !extra) return await sendFile(c, id);
      if (what === 'mensajes' && more === 'enlace' && !extra) return await sendLink(c, id);
      return no('Esa dirección no existe en la API.', 404);
    } catch (e) {
      if (e instanceof ApiInputError) return no(e.message, 400);
      console.error('API de conversaciones', e);
      return no('Falla temporal. Intenta de nuevo.', 500);
    }
  });
}
