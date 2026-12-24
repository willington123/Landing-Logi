// WhatsApp on the phone and in Konnexa at the same time (settings → wa_coexist). Shared by the server and the panel.
export interface CoexistState {
  since?: string; // connected
  contacts?: { ok: boolean; error?: string }; // was the request accepted by Meta
  history?: { ok: boolean; error?: string };
  progress?: number; // earlier chats received, 0-100
  lastAt?: string; // last piece of them
  declined?: boolean; // the store chose not to share its chats
  disconnected?: { at: string; reason: string } | null;
}

const REASONS: Record<string, string> = {
  PRIMARY_INACTIVITY: 'el celular pasó muchos días sin abrir WhatsApp Business',
  COMPANION_INACTIVITY: 'la conexión pasó muchos días sin uso',
  ACCOUNT_DISCONNECTED: 'se desconectó desde el celular',
  CHANGE_NUMBER: 'el celular cambió de número',
  USER_RE_REGISTERED: 'se volvió a registrar WhatsApp Business en un celular',
  BUSINESS_DOWNGRADE: 'el número pasó de WhatsApp Business a WhatsApp normal',
};
export const whyDisconnected = (reason: string) => REASONS[reason] || 'Meta cortó la conexión';

/** Meta only lets the store ask for its earlier chats during the first 24 hours. */
export const canRetrySync = (s: CoexistState, now = Date.now()) => Boolean(s.since && now - Date.parse(s.since) < 86400_000 && (s.history?.ok === false || s.contacts?.ok === false));
