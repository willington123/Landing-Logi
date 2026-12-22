// "Resumen diario por WhatsApp": settings and the message, shared by the panel and the server.
import { TIMEZONES } from '@/lib/crm';
import { isConfirmedStatus, summarize } from '@/lib/order-filters';
import { normalizePhone } from '@/lib/phone';
import type { OrderItem, OrderStatus } from '@/lib/types';
import { formatMoney } from '@/lib/whatsapp-link';

export interface DailySummarySettings {
  enabled: boolean;
  phones: string[]; // with country code
  time: string; // "20:00", store time
  timezone: string;
}
export interface DailySummaryResult {
  phone: string;
  ok: boolean;
  error?: string;
  messageId?: string;
}
// What happened (its own row, so sending never overwrites the settings).
export interface DailySummaryState {
  lastDay: string; // store date of the last automatic summary ('' = never)
  last?: { at: string; results: DailySummaryResult[] };
}

export const MAX_PHONES = 3;
export const DEFAULT_DAILY: DailySummarySettings = { enabled: false, phones: [], time: '20:00', timezone: 'America/Bogota' };
export const SUMMARY_TIMES = Array.from({ length: 18 }, (_, i) => `${String(i + 6).padStart(2, '0')}:00`);

// Sent in the morning, it tells the whole day before; from noon on, the day so far.
export const tellsYesterday = (time: string) => time < '12:00';

export function cleanDaily(raw: unknown): DailySummarySettings | string {
  const r = (raw || {}) as Partial<DailySummarySettings>;
  const phones = Array.from(new Set((Array.isArray(r.phones) ? r.phones : []).map((p) => normalizePhone(String(p || ''))).filter(Boolean)));
  if (phones.length > MAX_PHONES) return `Máximo ${MAX_PHONES} celulares.`;
  const bad = phones.find((p) => p.length < 10 || p.length > 15 || (p.startsWith('57') && !/^573\d{9}$/.test(p)));
  if (bad) return `Revisa el celular ${bad}: debe tener 10 dígitos (o el código del país adelante).`;
  if (r.enabled && !phones.length) return 'Escribe al menos un celular.';
  return {
    enabled: Boolean(r.enabled),
    phones,
    time: SUMMARY_TIMES.includes(String(r.time)) ? String(r.time) : DEFAULT_DAILY.time,
    timezone: TIMEZONES.some((t) => t.id === r.timezone) ? String(r.timezone) : DEFAULT_DAILY.timezone,
  };
}

// Order fields the summary reads.
export interface SummaryOrder {
  status: OrderStatus;
  createdAt: string;
  totalAmount: number;
  tracked: boolean; // the carrier has reported something about it, or the team noted it
  novelty: boolean; // a delivery problem nobody has solved (lib/novelty.ts)
}

// {{1}} store, {{2}} day, {{3}} orders, {{4}} confirmed, {{5}} not going out, {{6}} to confirm, {{7}} to ship, {{8}} delivery problems.
// day: the orders of that day. recent: the last 30 days, for what is still waiting now.
export function summaryVars(p: { store: string; dayLabel: string; day: SummaryOrder[]; recent: SummaryOrder[]; currency?: string }): string[] {
  const money = (v: number) => formatMoney(v, p.currency || 'COP').replace(/ COP$/, '');
  const s = summarize(p.day as unknown as OrderItem[]);
  const sold = p.day.filter((o) => isConfirmedStatus(o.status)).reduce((n, o) => n + (o.totalAmount || 0), 0);
  const now = summarize(p.recent as unknown as OrderItem[]);
  const tracked = p.recent.some((o) => o.tracked);
  return [
    p.store,
    p.dayLabel,
    `${s.total}${s.value ? ` por ${money(s.value)}` : ''}`,
    `${s.confirmed}${s.confirmed ? ` por ${money(sold)}` : ''}${s.confirmRate === null ? '' : ` (${Math.round(s.confirmRate * 100)}% de confirmación)`}`,
    String(s.cancelled),
    String(now.pending),
    String(p.recent.filter((o) => o.status === 'confirmed_by_voice').length),
    tracked ? String(p.recent.filter((o) => o.novelty).length) : 'sin datos de la transportadora',
  ].map((v) => v.replace(/\s+/g, ' ').trim() || '-');
}
