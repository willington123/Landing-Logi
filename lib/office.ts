// Oficina: the team and the AI assistant working, as a live isometric office. Shared by the panel and the server.

export interface OfficePerson {
  id: string; // team person id, or u:<userId> for someone signed in who isn't on the team list
  name: string;
  online: boolean; // has the panel open (seen in the last ~90 s)
  available: boolean; // gets new chats from the automatic assignment
  typing: boolean;
  onChat: string | null; // customer whose chat is open on their screen
  assigned: number; // chats assigned with activity in the last 24 h
}

export interface OfficeWaiting {
  id: string;
  name: string;
  since: string | null;
  note: string;
}

export interface OfficeData {
  store: { id: string; name: string };
  bot: { enabled: boolean; name: string };
  ai: { active: number; names: string[] }; // chats the AI is answering right now (customer wrote in the last 30 min)
  people: OfficePerson[];
  waiting: OfficeWaiting[]; // handed to a person, nobody has taken them
  today: { chats: number; orders: number; confirmed: number }; // customers who wrote today, orders created today (Colombia time)
  updatedAt: string;
}

export const ONLINE_MS = 90_000;
// A customer waiting this long is shown in red; more than STALE_MS goes to "Hace días" (usually never taken back).
export const LATE_MS = 60 * 60_000;
export const WARN_MS = 15 * 60_000;
export const STALE_MS = 3 * 86400_000;
export type WaitLevel = 'ok' | 'warn' | 'late' | 'stale';
export const waitLevel = (since: string | null, now: number): WaitLevel => {
  const ms = since ? now - new Date(since).getTime() : 0;
  return ms > STALE_MS ? 'stale' : ms > LATE_MS ? 'late' : ms > WARN_MS ? 'warn' : 'ok';
};
// Midnight in Colombia (UTC-5, no daylight saving).
export const todayStartIso = (now: number) => {
  const d = new Date(now - 5 * 3600_000);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) + 5 * 3600_000).toISOString();
};
export const AI_ACTIVE_MS = 30 * 60_000;
