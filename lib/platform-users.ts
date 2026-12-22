// The people who use Konnexa, for the platform admin (/admin → Usuarios and Comunicados). Shared by the panel and the server.
import type { SubStatus } from '@/lib/plans';

export interface PlatformUser {
  id: string;
  email: string;
  name: string | null;
  createdAt: string;
  lastSeen: string | null; // last time they opened the panel; null = not since this began to be recorded
  noMail: boolean; // asked not to receive announcements
  stores: { id: string; name: string; role: 'owner' | 'admin' | 'member'; status: SubStatus | null }[];
}

export const ROLE_NAME = { owner: 'Dueño', admin: 'Administrador', member: 'Asesor' } as const;

const DAY = 86400000;
export const RECENT_DAYS = 30;
export const seenRecently = (u: PlatformUser, now = Date.now()) => Boolean(u.lastSeen && now - new Date(u.lastSeen).getTime() < RECENT_DAYS * DAY);

export type AudienceRole = 'all' | 'managers' | 'owners';
export type AudienceStore = 'all' | 'working' | 'trialing' | 'expired';
export interface Audience {
  role: AudienceRole;
  store: AudienceStore;
}
export const AUDIENCE_ROLE: Record<AudienceRole, string> = { all: 'Todas las personas', managers: 'Dueños y administradores', owners: 'Solo dueños' };
export const AUDIENCE_STORE: Record<AudienceStore, string> = { all: 'De todas las tiendas', working: 'De tiendas con plan al día', trialing: 'De tiendas en prueba', expired: 'De tiendas con plan vencido' };

const validEmail = (e: string) => /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/.test(e);

// Role and plan are looked at in the same store: "dueños de tiendas vencidas" is who owns a store that expired.
export function audienceUsers(users: PlatformUser[], a: Audience): { to: PlatformUser[]; noMail: number } {
  const match = users.filter(
    (u) =>
      validEmail(u.email) &&
      ((a.role === 'all' && a.store === 'all') ||
        u.stores.some(
          (s) =>
            (a.role === 'all' || s.role === 'owner' || (a.role === 'managers' && s.role === 'admin')) &&
            (a.store === 'all' || (a.store === 'working' ? s.status === 'active' || s.status === 'exempt' : s.status === a.store)),
        )),
  );
  const to = match.filter((u) => !u.noMail);
  return { to, noMail: match.length - to.length };
}

export const MAIL_LIMITS = { subject: 150, message: 6000, button: 40 };
export interface MailDraft {
  subject: string;
  message: string;
  buttonLabel?: string;
  buttonUrl?: string;
}

export function cleanDraft(b: any): MailDraft | string {
  const subject = String(b?.subject || '').replace(/\s+/g, ' ').trim();
  const message = String(b?.message || '').replace(/\r\n/g, '\n').trim();
  const buttonLabel = String(b?.buttonLabel || '').trim();
  const buttonUrl = String(b?.buttonUrl || '').trim();
  if (!subject) return 'Escribe el asunto.';
  if (!message) return 'Escribe el mensaje.';
  if (subject.length > MAIL_LIMITS.subject) return `El asunto es muy largo (máximo ${MAIL_LIMITS.subject} letras).`;
  if (message.length > MAIL_LIMITS.message) return `El mensaje es muy largo (máximo ${MAIL_LIMITS.message} letras).`;
  if (Boolean(buttonLabel) !== Boolean(buttonUrl)) return 'Para poner un botón escribe el texto y el enlace.';
  if (buttonLabel.length > MAIL_LIMITS.button) return `El texto del botón es muy largo (máximo ${MAIL_LIMITS.button} letras).`;
  if (buttonUrl && !/^https:\/\/[^\s/]+\.[^\s]+$/i.test(buttonUrl)) return 'El enlace del botón debe empezar por https://';
  return { subject, message, ...(buttonUrl ? { buttonLabel, buttonUrl } : {}) };
}

export interface MailSummary {
  id: string;
  subject: string;
  audience: Audience;
  createdAt: string;
  total: number;
  done: number; // how many of the list were already handled
  failed: string[]; // addresses the email service refused
  pausedBy: string | null; // why it stopped, when it did
}
