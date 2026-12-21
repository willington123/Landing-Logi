// WhatsApp AI assistant (Claude): settings shared by the panel and the server.

export interface BotSettings {
  enabled: boolean;
  mode: 'always' | 'away'; // always, or only outside working hours (the hours set in Automatizaciones)
  name: string; // how the assistant introduces itself, e.g. "Sofía"
  formal: boolean; // usted instead of tú
  businessInfo: string; // shipping, payment, guarantee, returns, hours… written by the owner
  maxRepliesPerDay: number; // per customer; after that the chat goes to a person
  takeOrders: boolean; // close the sale in the chat (creates the order) instead of sending the customer to the landing
  followUp: FollowUpSettings; // one message to customers who stopped answering without ordering
  model: BotModel; // which Claude model answers the chats
  social: boolean; // also answer Messenger and Instagram chats
  handoffRules: string; // extra cases, written by the store, when the assistant passes the chat to a person (one per line)
  resumeAfterHours: number; // a chat a person took over goes back to the assistant after this many hours without a person writing (0 = never)
  productIds: string[] | null; // the products (landing / WhatsApp product ids) the assistant sells; null = all of them
  assistants: BotAssistant[]; // one assistant per product line (relojes, parlantes, ollas…); the general one above answers
  // while it isn't clear which product the customer wants
}

// An assistant for some of the store's products: its own products and information, the rest from the general one.
export interface BotAssistant {
  id: string;
  label: string; // for the team: "Parlantes"
  name: string; // how it introduces itself ('' = the general assistant's name)
  businessInfo: string; // information only about these products (added to the general information)
  productIds: string[];
  keywords: string; // other words customers use for these products ("bafle, bocina"), comma separated
}
export const MAX_ASSISTANTS = 10;

// The store's own instructions and information (about 20 pages). The assistant reads them on every reply (cached).
export const MAX_BUSINESS_INFO = 60_000;

export type BotModel = 'quality' | 'balanced' | 'economy';
export const BOT_MODELS: { id: BotModel; label: string; hint: string; price: { input: number; output: number; cacheRead: number; cacheWrite: number } }[] = [
  { id: 'quality', label: 'Máxima calidad (Opus)', hint: 'El más inteligente. Para productos caros o clientes difíciles. Cuesta el doble que Equilibrado.', price: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 } },
  { id: 'balanced', label: 'Equilibrado (Sonnet)', hint: 'Recomendado. Vende y agenda muy bien a la mitad del costo de Opus.', price: { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 } },
  { id: 'economy', label: 'Económico (Haiku)', hint: 'Muy barato y rápido. Bien para preguntas simples; menos hábil cerrando ventas.', price: { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 } },
];

export interface FollowUpSettings {
  enabled: boolean;
  afterHours: number; // hours of silence before the message (inside WhatsApp's free 24 h window)
  onlyAds: boolean; // only chats that came from a WhatsApp ad
}
export const FOLLOW_UP_HOURS = [1, 2, 3, 4, 6, 12, 20];
export const RESUME_HOURS = [0, 2, 4, 8, 12, 24, 48];
export const DEFAULT_FOLLOW_UP: FollowUpSettings = { enabled: false, afterHours: 3, onlyAds: true };

export const DEFAULT_BOT: BotSettings = {
  enabled: false,
  mode: 'always',
  name: 'Sofía',
  formal: false,
  businessInfo: [
    'Envíos: a toda Colombia, gratis. Llega en 2 a 5 días hábiles según la ciudad.',
    'Pago: contraentrega, en efectivo al recibir el producto. No pedimos pagos por adelantado.',
    'Garantía: si el producto llega dañado o con defectos, lo cambiamos. El cliente envía una foto por este chat.',
    'Cambios de dirección: se pueden hacer antes de que el pedido sea despachado.',
    'Horario de atención de personas: lunes a sábado de 8 a. m. a 6 p. m.',
  ].join('\n'),
  maxRepliesPerDay: 30,
  takeOrders: true,
  followUp: DEFAULT_FOLLOW_UP,
  model: 'balanced',
  social: true,
  handoffRules: '',
  resumeAfterHours: 12,
  productIds: null,
  assistants: [],
};

export function cleanFollowUp(f: any): FollowUpSettings {
  const h = Number(f?.afterHours);
  return {
    enabled: Boolean(f?.enabled),
    afterHours: FOLLOW_UP_HOURS.includes(h) ? h : DEFAULT_FOLLOW_UP.afterHours,
    onlyAds: f?.onlyAds === undefined ? DEFAULT_FOLLOW_UP.onlyAds : Boolean(f.onlyAds),
  };
}

const ids = (v: unknown) =>
  Array.isArray(v) ? (Array.from(new Set(v.map((x: unknown) => String(x)).filter((x: string) => /^[\w-]{1,80}$/.test(x)))).slice(0, 100) as string[]) : [];

export function cleanAssistants(input: unknown): BotAssistant[] | string {
  const out: BotAssistant[] = [];
  for (const a of Array.isArray(input) ? input.slice(0, MAX_ASSISTANTS) : []) {
    const label = String(a?.label ?? '').trim().slice(0, 40);
    const productIds = ids(a?.productIds);
    if (!label) return 'Ponle un nombre a cada asistente de productos (ej. «Parlantes»).';
    if (!productIds.length) return `Marca los productos que atiende el asistente «${label}».`;
    out.push({
      id: /^as-[\w-]{1,40}$/.test(String(a?.id ?? '')) ? String(a.id) : `as-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      label,
      name: String(a?.name ?? '').trim().slice(0, 40),
      businessInfo: String(a?.businessInfo ?? '').trim().slice(0, MAX_BUSINESS_INFO),
      productIds,
      keywords: String(a?.keywords ?? '').replace(/\s+/g, ' ').trim().slice(0, 300),
    });
  }
  return out;
}

// The general settings as this assistant: its name, its products and the general information plus its own.
export function assistantSettings(s: BotSettings, a: BotAssistant | null | undefined): BotSettings {
  if (!a) return s;
  return {
    ...s,
    name: a.name || s.name,
    businessInfo: a.businessInfo ? `${s.businessInfo}\n\nInformación de estos productos:\n${a.businessInfo}` : s.businessInfo,
    productIds: a.productIds,
    assistants: [],
  };
}

// ---- which assistant answers a chat ----
const norm = (t: string) =>
  ` ${t
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9ñ]+/g, ' ')
    .trim()} `;
// Plural or singular: "parlantes" = "parlante", "relojes" = "reloj".
const stem = (w: string) => (w.length > 5 && w.endsWith('es') ? w.slice(0, -2) : w.length > 4 && w.endsWith('s') ? w.slice(0, -1) : w);
const GENERIC = new Set(['para', 'con', 'sin', 'por', 'del', 'los', 'las', 'una', 'unidad', 'unidades', 'combo', 'promo', 'oferta', 'kit', 'pack', 'nuevo', 'nueva', 'original', 'premium', 'producto', 'tiktok', 'facebook', 'instagram', 'meta', 'shopify', 'pregona', 'anuncio', 'grande', 'pequeno', 'mediano', 'mini', 'max', 'pro', 'plus', 'x2', 'x3']);
const words = (t: string) => norm(t).trim().split(' ').filter((w) => w.length >= 4 && !GENERIC.has(w) && !/^\d+$/.test(w)).map(stem);

// The assistant whose products the text talks about (ad, order, customer's messages), or null when it isn't clear.
// names: id → the product's names (its own and the "same product" ones). Words shared by two assistants' products
// don't count; the store's keywords and a full product name count more.
export function pickAssistant(assistants: BotAssistant[], names: Map<string, string[]>, text: string): { id: string; score: number } | null {
  if (!assistants.length || !text.trim()) return null;
  const t = norm(text);
  const tw = new Set(t.trim().split(' ').map(stem));
  const own = assistants.map((a) => {
    const n = a.productIds.flatMap((id) => names.get(id) || []);
    return { a, names: n, words: new Set(n.flatMap(words)), keys: a.keywords.split(',').map((k) => norm(k)).filter((k) => k.trim().length >= 3) };
  });
  const count = new Map<string, number>();
  for (const o of own) for (const w of Array.from(o.words)) count.set(w, (count.get(w) || 0) + 1);
  const scored = own
    .map((o) => {
      let score = 0;
      for (const k of o.keys) {
        const kw = k.trim().split(' ');
        if (t.includes(k) || (kw.length === 1 && kw[0].length >= 4 && tw.has(stem(kw[0])))) score += 3;
      }
      for (const n of o.names) if (norm(n).trim().length >= 4 && t.includes(norm(n))) score += 2;
      for (const w of Array.from(o.words)) if (count.get(w) === 1 && tw.has(w)) score += 1;
      return { id: o.a.id, score };
    })
    .sort((x, y) => y.score - x.score);
  return scored[0].score > 0 && scored[0].score > (scored[1]?.score ?? 0) ? scored[0] : null;
}

export function cleanBot(input: any): BotSettings | string {
  const name = String(input?.name ?? '').trim().slice(0, 40);
  const businessInfo = String(input?.businessInfo ?? '').trim().slice(0, MAX_BUSINESS_INFO);
  const max = Math.round(Number(input?.maxRepliesPerDay));
  if (!name) return 'Ponle un nombre al asistente.';
  const assistants = cleanAssistants(input?.assistants);
  if (typeof assistants === 'string') return assistants;
  if (input?.enabled && businessInfo.length < 20) return 'Escribe la información de tu negocio: el asistente solo responde con lo que está ahí y en tus landings.';
  return {
    enabled: Boolean(input?.enabled),
    mode: input?.mode === 'away' ? 'away' : 'always',
    name,
    formal: Boolean(input?.formal),
    businessInfo,
    maxRepliesPerDay: Number.isFinite(max) ? Math.min(100, Math.max(5, max)) : DEFAULT_BOT.maxRepliesPerDay,
    takeOrders: input?.takeOrders === undefined ? DEFAULT_BOT.takeOrders : Boolean(input.takeOrders),
    followUp: cleanFollowUp(input?.followUp),
    model: BOT_MODELS.some((m) => m.id === input?.model) ? input.model : DEFAULT_BOT.model,
    social: input?.social === undefined ? DEFAULT_BOT.social : Boolean(input.social),
    handoffRules: String(input?.handoffRules ?? '')
      .split('\n')
      .map((l) => l.replace(/^[\s\-•*\d.)]+/, '').trim().slice(0, 200))
      .filter(Boolean)
      .slice(0, 15)
      .join('\n'),
    resumeAfterHours: RESUME_HOURS.includes(Number(input?.resumeAfterHours)) ? Number(input.resumeAfterHours) : DEFAULT_BOT.resumeAfterHours,
    productIds: Array.isArray(input?.productIds) ? ids(input.productIds) : null,
    assistants,
  };
}

// Per-conversation state: paused when a person takes over.
export interface BotChatState {
  paused?: boolean;
  pausedAt?: string;
  reason?: 'human' | 'handoff' | 'limit' | 'error';
  note?: string; // why it handed over (shown in the chat)
  day?: string; // yyyy-mm-dd of the counter below
  replies?: number; // bot replies that day
  mediaSent?: Record<string, { photos?: string; audio?: string; images?: Record<string, string>; videos?: Record<string, string> }>; // product id → when its photos (each one by link) / voice note were sent here
  infoHash?: string; // fingerprint of the store's instructions + products the last time the assistant answered here
  infoChangedAt?: string; // when they changed after the assistant had already answered in this chat
  assistantId?: string; // the product assistant answering this chat (BotSettings.assistants)
}

// A paused chat goes back to the assistant: a person took it (or the assistant handed it over) and no person
// has written in it for the hours the store chose. Limit and error pauses are not resumed here.
export function shouldResume(state: BotChatState, s: Pick<BotSettings, 'resumeAfterHours'>, now = Date.now()): boolean {
  if (!state.paused || !s.resumeAfterHours || (state.reason !== 'handoff' && state.reason !== 'human')) return false;
  const at = state.pausedAt ? new Date(state.pausedAt).getTime() : NaN;
  return Number.isFinite(at) && now - at >= s.resumeAfterHours * 3600_000;
}

// The store's own handoff cases, as lines for the assistant's instructions.
export const handoffRulesText = (s: Pick<BotSettings, 'handoffRules'>) =>
  s.handoffRules
    ? `\n- La tienda también pide usar pasar_a_humano en estos casos:\n${s.handoffRules
        .split('\n')
        .filter(Boolean)
        .map((l) => `  • ${l}`)
        .join('\n')}`
    : '';

export const PAUSE_REASON: Record<NonNullable<BotChatState['reason']>, string> = {
  human: 'Respondiste tú',
  handoff: 'El asistente lo pasó a una persona',
  limit: 'Llegó al límite de respuestas del día',
  error: 'El asistente tuvo un error',
};
