// Announcements from the platform admin to the people who use Konnexa, by email (Resend).
// Each one is a row of platform_settings ("mail:<id>") with its fixed list of recipients and how far it got. It goes out in
// batches the panel asks for one by one; a stopped one continues where it was. Every batch carries the same idempotency
// key each time, so asking twice for a batch does not send it twice (Resend remembers the key for 24 hours).
import { createHmac, timingSafeEqual } from 'crypto';
import { rawDb } from '@/lib/server/supabase';
import { emailLayout, esc, postEmail, type EmailMessage } from '@/lib/server/email';
import { NO_MAIL } from '@/lib/server/platform-users';
import { publicBaseUrl } from '@/lib/server/vapi';
import type { Audience, MailDraft, MailSummary, PlatformUser } from '@/lib/platform-users';

const ROW = 'mail:';
const BATCH = 50;

interface MailRow extends MailDraft {
  audience: Audience;
  createdAt: string;
  by: string;
  base: string; // site address for the links, fixed so a repeated batch is identical
  to: { id: string; email: string; name: string | null }[];
  done: number;
  failed: string[];
  pausedBy: string | null;
}

// ---------- "No quiero recibir comunicados" (signed link, no sign-in) ----------

const secret = () =>
  (process.env.AUTH_SECRET || process.env.ADMIN_PASSWORD || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '').trim();
const sign = (uid: string) => createHmac('sha256', `lp-nomail:${secret()}`).update(uid).digest('base64url');
const stopUrl = (base: string, uid: string) => `${base}/api/auth/comunicados?u=${encodeURIComponent(uid)}&s=${sign(uid)}`;

export function validStop(uid: string, sig: string): boolean {
  if (!secret() || !uid || !sig) return false;
  const a = Buffer.from(sign(uid));
  const b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function setNoMail(uid: string, off: boolean) {
  const t = rawDb().from('platform_settings');
  const { error } = off ? await t.upsert({ id: NO_MAIL + uid, data: { at: new Date().toISOString() } }) : await t.delete().eq('id', NO_MAIL + uid);
  if (error) throw new Error(error.message);
}

// ---------- the email ----------

export function announcement(d: MailDraft, to: { id: string; email: string; name: string | null }, base: string): EmailMessage {
  const links = (s: string) => s.replace(/https:\/\/(?:(?!&(?:quot|#39|lt|gt);)[^\s<])*(?!&)[^\s<.,;:!?)]/g, (u) => `<a href="${u}" style="color:#0A6CF0">${u}</a>`);
  const first = (to.name || '').trim().split(/\s+/)[0];
  const stop = stopUrl(base, to.id);
  const { html, text } = emailLayout({
    title: esc(d.subject),
    paragraphs: [`Hola${first ? ` ${esc(first)}` : ''},`, ...d.message.split(/\n\s*\n/).map((p) => links(esc(p.trim())).replace(/\n/g, '<br>'))],
    cta: d.buttonUrl ? { label: d.buttonLabel || 'Abrir', url: d.buttonUrl } : undefined,
    footer: `Recibes este correo por tu cuenta en Konnexa. <a href="${esc(stop)}" style="color:#94a3b8">No quiero recibir comunicados</a>`,
  });
  return {
    to: to.email,
    subject: d.subject,
    html,
    text: `${text}\n\nNo quiero recibir comunicados: ${stop}`,
    headers: { 'List-Unsubscribe': `<${stop}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  };
}

// ---------- sending ----------

const read = async (id: string): Promise<MailRow | null> => {
  const { data, error } = await rawDb().from('platform_settings').select('data').eq('id', ROW + id).maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.data as MailRow) || null;
};
const summary = (id: string, r: MailRow): MailSummary => ({
  id,
  subject: r.subject,
  audience: r.audience,
  createdAt: r.createdAt,
  total: r.to.length,
  done: r.done,
  failed: r.failed,
  pausedBy: r.pausedBy,
});

export const validMailId = (id: string) => /^[a-z0-9]{8,40}$/.test(id);

// The id comes from the panel: pressing "Enviar" twice creates it once.
export async function createMail(id: string, d: MailDraft, audience: Audience, to: PlatformUser[], by: string, origin: string): Promise<MailSummary> {
  const row: MailRow = {
    ...d,
    audience,
    by,
    base: publicBaseUrl(origin),
    createdAt: new Date().toISOString(),
    to: to.map((u) => ({ id: u.id, email: u.email, name: u.name })),
    done: 0,
    failed: [],
    pausedBy: null,
  };
  const { error } = await rawDb().from('platform_settings').insert({ id: ROW + id, data: row });
  if (error) {
    const saved = await read(id);
    if (saved && saved.subject === row.subject && saved.message === row.message) return summary(id, saved);
    if (saved) throw new Error('Ese comunicado ya se había creado con otro texto. Recarga la página y míralo en «Últimos comunicados».');
    throw new Error(error.message);
  }
  return summary(id, row);
}

export async function listMails(): Promise<MailSummary[]> {
  const { data, error } = await rawDb().from('platform_settings').select('id, data').like('id', `${ROW}%`).order('id', { ascending: false }).limit(10);
  if (error) throw new Error(error.message);
  return (data || []).map((r) => summary(String(r.id).slice(ROW.length), r.data as MailRow));
}

export function mailProblem(status: number, name: string, message: string): string {
  if (name === 'daily_quota_exceeded') return 'Resend llegó al límite de correos de hoy. Sigue mañana con «Seguir enviando».';
  if (name === 'monthly_quota_exceeded') return 'Resend llegó al límite de correos del mes. Sube de plan en Resend y toca «Seguir enviando».';
  if (status === 429 || status === 409 || status >= 500 || status === 0) return 'Resend no respondió a tiempo. Espera un minuto y toca «Seguir enviando».';
  if (/only send testing emails/i.test(message)) return 'Falta verificar tu dominio en Resend y poner EMAIL_FROM en Vercel: sin eso solo deja escribirle al correo de tu cuenta de Resend.';
  if (/not verified/i.test(message)) return 'El dominio de EMAIL_FROM no está verificado en Resend.';
  if (status === 401 || status === 403) return 'Resend no aceptó la clave (RESEND_API_KEY). Revísala en Vercel.';
  return `Resend no aceptó el envío: ${message || status}`;
}

// Sends the next batch and saves how far it got. When one address spoils the batch, that batch goes one by one.
export async function sendNextBatch(id: string): Promise<MailSummary | null> {
  const row = await read(id);
  if (!row) return null;
  const start = row.done;
  const batch = row.to.slice(start, start + BATCH);
  if (!batch.length) return summary(id, row);
  const failed = [...row.failed];
  let pausedBy: string | null = null;

  const all = await postEmail(batch.map((p) => announcement(row, p, row.base)), `${id}-${start}`);
  if (!all.ok) {
    if (all.status === 400 || all.status === 422) {
      for (const p of batch) {
        const one = await postEmail(announcement(row, p, row.base), `${id}-u-${p.id}`);
        if (one.ok) continue;
        if (one.status === 400 || one.status === 422) failed.push(p.email);
        else {
          pausedBy = mailProblem(one.status, one.name, one.message);
          break;
        }
        await new Promise((r) => setTimeout(r, 120)); // Resend takes 10 requests a second
      }
    } else pausedBy = mailProblem(all.status, all.name, all.message);
  }

  // A batch that stopped half way repeats whole next time; the keys keep the ones that went from going again.
  const next: MailRow = pausedBy ? { ...row, pausedBy } : { ...row, done: start + batch.length, failed, pausedBy: null };
  const { error } = await rawDb().from('platform_settings').update({ data: next }).eq('id', ROW + id);
  if (error) throw new Error(error.message);
  return summary(id, next);
}
